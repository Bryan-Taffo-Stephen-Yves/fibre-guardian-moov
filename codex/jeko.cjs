'use strict';
// Vrai paiement de la facture du mois par Mobile Money, via Jèko (https://jeko.africa) :
// Wave, Orange Money, MTN MoMo ou Moov Money, avec le numéro du client.
// Actif seulement quand les quatre clés sont dans l'environnement (Render) : JEKO_API_KEY, JEKO_API_KEY_ID,
// JEKO_STORE_ID, JEKO_WEBHOOK_SECRET. Sans elles, l'application garde le paiement Moov Money de démonstration.
// GUARDIAN_JEKO_MONTANT (facultatif) : petit montant prélevé à la place de la facture, pour les essais et la démo.
// Le montant vient toujours du serveur ; la facture est marquée payée seulement quand Jèko confirme
// (webhook signé, ou relecture du paiement : Jèko n'envoie rien quand un paiement échoue).
const crypto=require('node:crypto');
const FL=require('./fidelite.cjs');
const {insist,Problem}=require('./pilot-model.cjs');
const API='https://api.jeko.africa/partner_api';
const METHODS={moov:'Moov Money',wave:'Wave',orange:'Orange Money',mtn:'MTN MoMo'};
// Préfixes mobiles en Côte d'Ivoire : 01 Moov, 05 MTN, 07 Orange. Wave accepte tous les numéros.
const PREFIX={moov:'01',mtn:'05',orange:'07'};
const USSD=['moov','mtn'];
const MAX_TRIES=6,GAP=15000,CHECK_GAP=10000;
// Plan B : quand Jèko ferme l'API du compte (réponses ci-dessous), les quatre moyens restent proposés et le paiement
// est joué en démonstration (aucun argent débité, facture marquée payée), puis le vrai paiement revient tout seul
// dès que Jèko rouvre (vérifié toutes les 5 minutes). Expliqué dans « À propos de la démo » (demo.js).
const CLOSED=new Set(['partner_api_disabled','unauthorized','business_not_enabled_for_api_access','store_not_found']);
const PAUSE=10*60000;
let closedUntil=0;
const isOpen=(now=Date.now())=>now>=closedUntil;
function close(why,now=Date.now()){if(isOpen(now))console.warn('Jèko : paiement en ligne fermé ('+why+'), paiements joués en démonstration en attendant.');closedUntil=now+PAUSE;}
function reopen(){if(!isOpen())console.warn('Jèko : paiement en ligne rouvert.');closedUntil=0;}

let transport=(url,init)=>fetch(url,init);
function setTransport(fn){transport=fn||((url,init)=>fetch(url,init));}

function config(env=process.env){
 const amount=Math.round(Number(env.GUARDIAN_JEKO_MONTANT));
 return {key:env.JEKO_API_KEY||'',keyId:env.JEKO_API_KEY_ID||'',store:env.JEKO_STORE_ID||'',secret:env.JEKO_WEBHOOK_SECRET||'',
  amount:Number.isFinite(amount)&&amount>=100?amount:0};
}
const enabled=c=>!!(c&&c.key&&c.keyId&&c.store&&c.secret);
// Ce que l'écran a besoin de savoir : le paiement en ligne est-il ouvert, et quel montant sera prélevé.
const info=(c,bill)=>enabled(c)?{methods:Object.entries(METHODS).map(([id,label])=>({id,label,prefix:PREFIX[id]||null,ussd:USSD.includes(id)})),amount:c.amount||bill.amount}:null;

function migrate(s){s.db.exec(`
 CREATE TABLE IF NOT EXISTS jeko_paiements(ref TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,month TEXT NOT NULL,amount INTEGER NOT NULL,method TEXT NOT NULL,request_id TEXT,status TEXT NOT NULL DEFAULT 'pending',reason TEXT,created INTEGER NOT NULL,checked INTEGER,paid_at INTEGER);
 CREATE INDEX IF NOT EXISTS jeko_paiements_user ON jeko_paiements(user_id,created);
 `);}

// « 07 01 02 03 04 », « 0701020304 », « +225 07… » → « +2250701020304 »
function phoneOf(raw){
 let d=String(raw??'').replace(/\D/g,'');
 if(d.startsWith('225')&&d.length===13)d=d.slice(3);
 return /^(01|05|07)\d{8}$/.test(d)?'+225'+d:null;
}

function friendly(id){
 if(id==='third_party_payment_provider_error')return 'L’opérateur n’a pas pu lancer le paiement. Vérifiez le numéro et l’opérateur, puis réessayez.';
 if(id==='validation_error')return 'Le numéro n’est pas accepté. Vérifiez-le et réessayez.';
 return 'Le paiement en ligne ne répond pas pour le moment. Réessayez dans un instant.';
}
const headers=c=>({'X-API-KEY':c.key,'X-API-KEY-ID':c.keyId,'Content-Type':'application/json'});

// Lance le paiement : la tentative est enregistrée avant l'appel, car le webhook peut arriver avant la réponse.
async function start(s,c,uid,d,{origin,now=Date.now()}={}){
 insist(enabled(c),'Le paiement en ligne n’est pas disponible.',503);
 const method=String(d?.method||'');insist(METHODS[method],'Choisissez votre moyen de paiement.');
 const phone=phoneOf(d.phone);insist(phone,'Entrez un numéro à 10 chiffres qui commence par 01, 05 ou 07.',422);
 insist(!PREFIX[method]||phone.slice(4,6)===PREFIX[method],'Ce numéro n’est pas un numéro '+METHODS[method]+' : il doit commencer par '+PREFIX[method]+'.',422);
 const b=FL.state(s,uid,now).bill;
 insist(!b.paid,'Votre facture de '+b.label+' est déjà payée.',409);
 insist(!b.split,'Votre facture de '+b.label+' se paie déjà en plusieurs fois.',409);
 insist(d.month===b.month,'Cette facture n’est plus à payer. Rechargez la page.',409);
 const tries=s.all('SELECT created FROM jeko_paiements WHERE user_id=? AND month=? ORDER BY created DESC',uid,b.month);
 insist(tries.length<MAX_TRIES,'Trop d’essais pour cette facture. Appelez le service client au 1010.',429);
 insist(!tries.length||now-tries[0].created>=GAP,'Un paiement vient d’être lancé. Attendez quelques secondes.',429);
 const ref='FG-'+crypto.createHash('sha256').update(uid).digest('hex').slice(0,8).toUpperCase()+'-'+b.month.replace('-','')+'-T'+(tries.length+1),amount=c.amount||b.amount;
 s.run('INSERT INTO jeko_paiements(ref,user_id,month,amount,method,created) VALUES(?,?,?,?,?,?)',ref,uid,b.month,amount,method,now);
 // Jèko fermé : paiement de démonstration, confirmé tout de suite (l'écran attend quelques secondes comme pour un vrai).
 const demo=()=>{s.run("UPDATE jeko_paiements SET request_id='demo',status='pending',reason=NULL WHERE ref=?",ref);confirm(s,ref,null,now);return {ref,amount,mode:'ussd',redirectUrl:null,demo:true};};
 if(!isOpen(now))return demo();
 const back=origin+'/codex/?portal=client&section=fidelite&jeko='+encodeURIComponent(ref);
 let res,data={};
 try{
  res=await transport(API+'/payment_requests',{method:'POST',headers:headers(c),signal:AbortSignal.timeout(20000),body:JSON.stringify({storeId:c.store,amountCents:amount*100,currency:'XOF',reference:ref,
   paymentDetails:{type:'redirect',data:{paymentMethod:method,forceProviderDirect:true,payerPhone:phone,successUrl:back+'&issue=ok',errorUrl:back+'&issue=erreur'}}})});
  data=await res.json().catch(()=>({}));
 }catch(e){res=null;console.warn('Jèko : pas de réponse ('+ref+') : '+String(e?.message||e).slice(0,120));}
 if(!res||!res.ok||!data.id){
  const why=String(data?.id||(res?'http_'+res.status:'reseau')).slice(0,60);
  s.run("UPDATE jeko_paiements SET status='error',reason=? WHERE ref=?",why,ref);
  if(CLOSED.has(why)){close(why,now);return demo();}
  // Raison exacte dans les journaux du serveur (jamais la clé ni le numéro du client) : sinon une panne Jèko reste invisible.
  console.warn('Jèko : paiement refusé ('+ref+', '+METHODS[method]+', '+amount+' F) : HTTP '+(res?res.status:'aucune réponse')+' · '+why+(data?.message?' · '+String(data.message).slice(0,200):''));
  throw new Problem(502,friendly(data?.id));
 }
 s.run('UPDATE jeko_paiements SET request_id=? WHERE ref=?',String(data.id),ref);
 // MTN et Moov : une demande de code arrive sur le téléphone. Wave et Orange : on ouvre la page de l'opérateur.
 return {ref,amount,mode:USSD.includes(method)?'ussd':'redirect',redirectUrl:USSD.includes(method)?null:data.redirectUrl||null};
}

// Paiement confirmé par Jèko : contrôle du montant, puis la facture du mois est payée (une seule fois).
function confirm(s,ref,cents,now=Date.now()){
 return s.transaction(()=>{
  const row=s.get('SELECT * FROM jeko_paiements WHERE ref=?',ref);if(!row)return 'inconnu';
  if(row.status==='success')return 'deja';
  if(cents!=null&&Number(cents)!==row.amount*100){s.run("UPDATE jeko_paiements SET status='error',reason='montant' WHERE ref=?",ref);return 'montant';}
  s.run("UPDATE jeko_paiements SET status='success',paid_at=? WHERE ref=?",now,ref);
  const bill=s.get('SELECT paid_at FROM fidelite_factures WHERE user_id=? AND month=?',row.user_id,row.month);
  if(bill&&!bill.paid_at)FL.settle(s,row.user_id,row.month,'jeko',METHODS[row.method],now);
  return 'ok';
 });
}

// L'écran demande où en est le paiement : Jèko est relu au plus toutes les 10 secondes.
async function status(s,c,uid,ref,now=Date.now()){
 const row=s.get('SELECT * FROM jeko_paiements WHERE ref=? AND user_id=?',String(ref||''),uid);insist(row,'Paiement introuvable.',404);
 if(row.status==='pending'&&row.request_id&&enabled(c)&&(!row.checked||now-row.checked>=CHECK_GAP)){
  s.run('UPDATE jeko_paiements SET checked=? WHERE ref=?',now,row.ref);
  try{
   const res=await transport(API+'/payment_requests/'+encodeURIComponent(row.request_id),{headers:headers(c),signal:AbortSignal.timeout(15000)});
   if(!res.ok)console.warn('Jèko : relecture refusée ('+row.ref+') : HTTP '+res.status);
   if(res.ok){const pr=await res.json();
    if(pr.status==='success')confirm(s,row.ref,pr.transaction?.amount?.amount??null,now);
    else if(pr.status==='error'){console.warn('Jèko : paiement échoué ('+row.ref+') : '+String(pr.errorReason||'error').slice(0,120));s.run("UPDATE jeko_paiements SET status='error',reason=? WHERE ref=? AND status='pending'",String(pr.errorReason||'error').slice(0,60),row.ref);}}
  }catch(e){console.warn('Jèko : relecture impossible ('+row.ref+') : '+String(e?.message||e).slice(0,120));}
 }
 const fresh=s.get('SELECT status,amount,method,month FROM jeko_paiements WHERE ref=?',row.ref);
 return {ref:row.ref,status:fresh.status==='success'?'success':fresh.status==='pending'?'pending':'error',amount:fresh.amount,method:METHODS[fresh.method],
  ...(fresh.status==='success'?{fidelite:FL.state(s,uid,now)}:{})};
}

// Webhook Jèko : signature HMAC-SHA256 (hex) du corps brut, comparée en temps constant, avant toute lecture.
function webhook(s,c,raw,sig,now=Date.now()){
 insist(enabled(c),'Paiement en ligne non configuré.',404);
 const want=crypto.createHmac('sha256',c.secret).update(raw).digest('hex'),got=Buffer.from(String(sig||'').trim().toLowerCase());
 insist(got.length===want.length&&crypto.timingSafeEqual(got,Buffer.from(want)),'Signature refusée.',401);
 let d;try{d=JSON.parse(raw.toString('utf8'));}catch{throw new Problem(400,'JSON invalide.');}
 if(d?.status!=='success')return {ok:true,ignored:true};
 const ref=String(d.transactionDetails?.reference||''),row=s.get('SELECT request_id FROM jeko_paiements WHERE ref=?',ref);
 if(!row)return {ok:true,ignored:true};
 if(row.request_id&&d.transactionDetails?.id&&String(d.transactionDetails.id)!==row.request_id)return {ok:true,ignored:true};
 return {ok:true,result:confirm(s,ref,d.amount?.amount??null,now)};
}

// Demande à Jèko si l'API répond encore (lecture d'un paiement qui n'existe pas : seul le code d'erreur compte).
async function probe(c,now=Date.now()){
 if(!enabled(c))return null;
 try{
  const res=await transport(API+'/payment_requests/sonde-fibre-guardian',{headers:headers(c),signal:AbortSignal.timeout(15000)});
  const data=await res.json().catch(()=>({}));
  if(CLOSED.has(data?.id)){close(data.id,now);return false;}
  reopen();return true;
 }catch{return null;}
}
function resetPause(){closedUntil=0;}

module.exports={config,enabled,info,probe,resetPause,isOpen,migrate,start,status,confirm,webhook,phoneOf,setTransport,METHODS};
