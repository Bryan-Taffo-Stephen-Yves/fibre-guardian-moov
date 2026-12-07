'use strict';
// Vrai paiement de la facture par Jèko (jeko.cjs) : fermé sans clés, numéro et opérateur vérifiés, montant venu du serveur,
// facture payée seulement quand Jèko confirme (webhook signé ou relecture), une seule fois, et points comptés comme en ligne.
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {Store}=require('./pilot-store.cjs'),operator=require('./operator-store.cjs'),journey=require('./journey-store.cjs'),noc=require('./noc-store.cjs');
const FL=require('./fidelite.cjs'),JK=require('./jeko.cjs');
const NOW=Date.UTC(2026,10,10,10);
const ENV={JEKO_API_KEY:'cle-test',JEKO_API_KEY_ID:'id-test',JEKO_STORE_ID:'store-test',JEKO_WEBHOOK_SECRET:'secret-test'};

async function setup(env=ENV){
 const s=new Store(':memory:');operator.migrate(s);journey.migrate(s);noc.migrate(s);FL.migrate(s);JK.migrate(s);
 const u=(await s.register({email:'awa@example.test',name:'Awa Koné',password:'jeko-password-1'})).user;journey.put(s,u.id,journey.seed());
 const calls=[];JK.setTransport(async(url,init)=>{calls.push({url,init,body:init.body?JSON.parse(init.body):null});
  if(url.endsWith('/payment_requests'))return {ok:true,status:201,json:async()=>({id:'pr_1',redirectUrl:'https://pay.wave.example/abc'})};
  return {ok:true,status:200,json:async()=>calls.answer||{id:'pr_1',status:'pending'}};});
 return {s,uid:u.id,cfg:JK.config(env),calls,month:FL.state(s,u.id,NOW).bill.month};
}
const sign=(raw,secret='secret-test')=>crypto.createHmac('sha256',secret).update(raw).digest('hex');

test('Sans les quatre clés, le paiement en ligne reste fermé et l’écran garde Moov Money',async()=>{
 const {s,uid,month}=await setup({JEKO_API_KEY:'x'}),cfg=JK.config({JEKO_API_KEY:'x'});
 assert.equal(JK.info(cfg,{amount:20000}),null);
 await assert.rejects(JK.start(s,cfg,uid,{method:'wave',phone:'0701020304',month},{origin:'https://ex.test',now:NOW}),{status:503});
 assert.throws(()=>JK.webhook(s,cfg,Buffer.from('{}'),'x'),{status:404});
});

test('Numéro et opérateur vérifiés avant tout appel à Jèko',async()=>{
 const {s,uid,cfg,calls,month}=await setup();
 await assert.rejects(JK.start(s,cfg,uid,{method:'paypal',phone:'0701020304',month},{origin:'o',now:NOW}),{status:400});
 await assert.rejects(JK.start(s,cfg,uid,{method:'wave',phone:'123',month},{origin:'o',now:NOW}),{status:422});
 await assert.rejects(JK.start(s,cfg,uid,{method:'orange',phone:'0501020304',month},{origin:'o',now:NOW}),/commencer par 07/);
 await assert.rejects(JK.start(s,cfg,uid,{method:'wave',phone:'0701020304',month:'2020-01'},{origin:'o',now:NOW}),{status:409});
 assert.equal(calls.length,0);
 assert.equal(JK.phoneOf('+225 07 01 02 03 04'),'+2250701020304');
});

test('Wave : montant de la facture en centimes, référence unique, retour sur « Ma fidélité »',async()=>{
 const {s,uid,cfg,calls,month}=await setup();
 const r=await JK.start(s,cfg,uid,{method:'wave',phone:'07 01 02 03 04',month},{origin:'https://fg.example',now:NOW});
 assert.equal(r.mode,'redirect');assert.equal(r.redirectUrl,'https://pay.wave.example/abc');
 const b=calls[0].body;assert.equal(b.amountCents,20000*100);assert.equal(b.currency,'XOF');assert.equal(b.storeId,'store-test');
 assert.equal(b.paymentDetails.data.payerPhone,'+2250701020304');assert.equal(b.paymentDetails.data.forceProviderDirect,true);
 assert.match(b.paymentDetails.data.successUrl,/^https:\/\/fg\.example\/codex\/\?portal=client&section=fidelite&jeko=FG-/);
 assert.equal(calls[0].init.headers['X-API-KEY'],'cle-test');
 // Deuxième essai trop tôt refusé ; plus tard, nouvelle référence.
 await assert.rejects(JK.start(s,cfg,uid,{method:'wave',phone:'0701020304',month},{origin:'o',now:NOW+1000}),{status:429});
 const r2=await JK.start(s,cfg,uid,{method:'moov',phone:'0101020304',month},{origin:'o',now:NOW+20000});
 assert.notEqual(r2.ref,r.ref);assert.equal(r2.mode,'ussd');assert.equal(r2.redirectUrl,null);
 assert.equal(FL.state(s,uid,NOW).bill.paid,false,'rien n’est payé avant la confirmation de Jèko');
});

test('Montant d’essai (GUARDIAN_JEKO_MONTANT) : c’est lui qui est prélevé et affiché',async()=>{
 const env={...ENV,GUARDIAN_JEKO_MONTANT:'100'},{s,uid,calls,month}=await setup(env),cfg=JK.config(env);
 assert.equal(JK.info(cfg,{amount:20000}).amount,100);
 await JK.start(s,cfg,uid,{method:'mtn',phone:'0501020304',month},{origin:'o',now:NOW});
 assert.equal(calls[0].body.amountCents,10000);
});

test('Webhook : signature refusée, montant faux refusé, puis facture payée une seule fois avec les points en ligne',async()=>{
 const {s,uid,cfg,month}=await setup();
 const before=FL.state(s,uid,NOW);
 const {ref}=await JK.start(s,cfg,uid,{method:'wave',phone:'0701020304',month},{origin:'o',now:NOW});
 const raw=Buffer.from(JSON.stringify({id:'tx_1',status:'success',amount:{amount:2000000},transactionDetails:{id:'pr_1',reference:ref}}));
 assert.throws(()=>JK.webhook(s,cfg,raw,sign(raw,'autre')),{status:401});
 assert.throws(()=>JK.webhook(s,cfg,raw,''),{status:401});
 const bad=Buffer.from(JSON.stringify({status:'success',amount:{amount:100},transactionDetails:{id:'pr_1',reference:ref}}));
 assert.equal(JK.webhook(s,cfg,bad,sign(bad),NOW).result,'montant');
 assert.equal(FL.state(s,uid,NOW).bill.paid,false);
 // Le premier essai est refusé pour montant faux : un nouvel essai, confirmé par Jèko.
 const {ref:ref2}=await JK.start(s,cfg,uid,{method:'wave',phone:'0701020304',month},{origin:'o',now:NOW+20000});
 const ok=Buffer.from(JSON.stringify({status:'success',amount:{amount:2000000},transactionDetails:{id:'pr_1',reference:ref2}}));
 assert.equal(JK.webhook(s,cfg,ok,sign(ok),NOW+30000).result,'ok');
 assert.equal(JK.webhook(s,cfg,ok,sign(ok),NOW+31000).result,'deja');
 const after=FL.state(s,uid,NOW+30000);
 assert.equal(after.bill.paid,true);assert.equal(after.bill.channel,'jeko');
 assert.equal(after.earned-before.earned,FL.POINTS.online+FL.POINTS.onTime,'points comme un paiement en ligne à temps');
 assert.match(journey.get(s,uid).notifications[0].body,/réglée avec Wave/);
});

test('MTN ou Moov : l’écran relit le paiement, au plus toutes les 10 secondes',async()=>{
 const {s,uid,cfg,calls,month}=await setup();
 const {ref}=await JK.start(s,cfg,uid,{method:'moov',phone:'0101020304',month},{origin:'o',now:NOW});
 assert.equal((await JK.status(s,cfg,uid,ref,NOW+4000)).status,'pending');
 assert.equal((await JK.status(s,cfg,uid,ref,NOW+8000)).status,'pending');
 assert.equal(calls.filter(c=>c.url.includes('/payment_requests/')).length,1,'pas de rafale vers Jèko');
 calls.answer={id:'pr_1',status:'success',transaction:{id:'tx',amount:{amount:2000000}}};
 const r=await JK.status(s,cfg,uid,ref,NOW+15000);
 assert.equal(r.status,'success');assert.equal(r.method,'Moov Money');assert.equal(r.fidelite.bill.paid,true);
 await assert.rejects(JK.status(s,cfg,'autre-client',ref,NOW),{status:404},'un client ne lit pas le paiement d’un autre');
});

test('Échec annoncé par Jèko : la facture reste à payer',async()=>{
 const {s,uid,cfg,calls,month}=await setup();
 const {ref}=await JK.start(s,cfg,uid,{method:'mtn',phone:'0501020304',month},{origin:'o',now:NOW});
 calls.answer={id:'pr_1',status:'error',errorReason:'insufficient_funds'};
 assert.equal((await JK.status(s,cfg,uid,ref,NOW+15000)).status,'error');
 assert.equal(FL.state(s,uid,NOW).bill.paid,false);
});

test('Plan B : Jèko ferme l’API → paiement joué en démonstration, puis le vrai paiement revient tout seul',async()=>{
 const {s,uid,cfg,month}=await setup();JK.resetPause();
 JK.setTransport(async()=>({ok:false,status:503,json:async()=>({id:'partner_api_disabled',message:'The partner API is disabled'})}));
 const r=await JK.start(s,cfg,uid,{method:'wave',phone:'0701020304',month},{origin:'o',now:NOW});
 assert.equal(r.demo,true);assert.equal(r.mode,'ussd');
 assert.equal((await JK.status(s,cfg,uid,r.ref,NOW)).status,'success');
 assert.ok(FL.state(s,uid,NOW).bill.paid);
 assert.ok(JK.info(cfg,{amount:20000}),'les quatre moyens restent proposés');
 assert.equal(await JK.probe(cfg,NOW),false);
 JK.setTransport(async()=>({ok:false,status:404,json:async()=>({id:'not_found'})}));
 assert.equal(await JK.probe(cfg,NOW),true);assert.ok(JK.isOpen(NOW));
 JK.resetPause();
});
