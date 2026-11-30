'use strict';
// Nouveau parcours : laboratoire isolé par compte. Aucune commande réseau réelle.
const crypto=require('node:crypto');
const {id,token,hash,insist,word,paragraph,number}=require('./pilot-model.cjs');
const operator=require('./operator-store.cjs');
const usage=require('./journey-usage.cjs');
const langues=require('./langues.cjs'),boxReading=require('./box-reading.cjs');
const {rebootGate}=require('./ui-model.js');
const forecastLib=require('./forecast.cjs');
// Passage préventif : l'équipe fibre du quartier (fiches de noc-store.cjs).
const PREVENTIVE={'YOP-07':'koffi','COC-03':'yao','MAR-02':'amina'};
function preventiveTech(segment){const t=require('./noc-store.cjs').TECHS.find(x=>x.id===(PREVENTIVE[segment]||'koffi'));return t?{name:t.name,team:t.team,phone:t.phone}:null;}
function optical(st,now=Date.now()){return forecastLib.forecast({fadingSince:st.scenario==='fading'?st.fadingSince||now:null,now,technician:preventiveTech(st.segment)});}
const day=at=>new Date(at).toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})+' à '+new Date(at).getHours()+' h';
const dbm=v=>String(v).replace('.',',').replace('-','−');
const REBOOT_MS=20000; // Durée affichée d’un redémarrage de box à distance.
const STEPS=['reported','confirmed','assigned','en_route','on_site','repairing','verifying','resolved'];
const LABELS=['Signalement reçu','Incident confirmé','Équipe affectée','En route','Sur place','Réparation en cours','Vérification du réseau','Connexion rétablie'];
const TECHS=[{id:'awa',name:'Awa',team:'Équipe fibre Ouest',skill:'fibre',available:true},{id:'yao',name:'Yao',team:'Équipe fibre Centre',skill:'fibre',available:true}];
function migrate(s){s.db.exec(`
 CREATE TABLE IF NOT EXISTS journey_otp(id TEXT PRIMARY KEY,proof TEXT NOT NULL,code TEXT NOT NULL,name TEXT NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,used INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS journey_state(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS citizen_reports(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,created INTEGER NOT NULL,zone TEXT NOT NULL,description TEXT NOT NULL,photo TEXT NOT NULL,lat REAL NOT NULL,lon REAL NOT NULL,status TEXT NOT NULL DEFAULT 'received',response TEXT NOT NULL DEFAULT '');
 `);usage.migrate(s);s.run('DELETE FROM journey_otp WHERE expires<?',Date.now());}
const DEVICE_LIMITS=[5,10,20],MANUAL_LIMIT_MS=30*86400000;
// Grille publique de la fibre Moov (mafibremoov.ci, octobre 2026) : débit et prix par mois, installation offerte.
// Les identifiants « demo-… » restent ceux des parcours déjà enregistrés.
const PLANS=[{id:'demo-50',name:'Fibre 50',mbps:50,price:15000},{id:'demo-100',name:'Fibre 100',mbps:100,price:20000},{id:'demo-200',name:'Fibre 200',mbps:200,price:25000},{id:'demo-300',name:'Fibre 300',mbps:300,price:30000},{id:'demo-500',name:'Fibre 500',mbps:500,price:60000}];
const planOf=id=>PLANS.find(p=>p.id===id)||null;
// Le 1er du mois suivant à minuit (heure d'Abidjan = UTC) : date à laquelle un forfait moins cher prend la place de l'actuel
// et où un forfait plus cher passe à son prix complet. Tout le calcul des mois est en UTC, comme les factures (fidelite.cjs).
function nextMonth(now){const d=new Date(now);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1);}
// Forfait plus cher : on ne paie que la différence de prix pour les jours restants du mois (aujourd'hui compris, 1 jour au moins).
// Exemple : 25 000 → 35 000 F le 21 novembre = 10 000 × 10 ÷ 30 = 3 333 F. Le nouveau prix complet s'applique dès le 1er du mois suivant.
const prorataAmount=(diff,daysLeft,daysInMonth)=>Math.round(diff*daysLeft/daysInMonth);
function prorata(diff,at=Date.now()){const d=new Date(at),daysInMonth=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate(),daysLeft=Math.max(1,daysInMonth-d.getUTCDate()+1);
 return {diff,daysLeft,daysInMonth,amount:prorataAmount(diff,daysLeft,daysInMonth),nextBilling:nextMonth(at)};}
// Devis de passage à un forfait plus cher : tout ce que l'écran affiche est calculé ici, une seule fois.
// Il expire au plus tard à minuit le dernier jour du mois : un devis du mois passé n'est jamais payé.
function upgradeQuote(from,to,now,extra={}){const p=prorata(to.price-from.price,now);return {id:id(),from,to,...p,at:now,expires:Math.min(now+300000,p.nextBilling),...extra};}
// Prix facturé pour le mois en cours : après un passage à un forfait plus cher, l'ancien prix reste dû jusqu'au 1er du mois suivant
// (la différence pour les jours restants a déjà été payée). Utilisé par les factures (fidelite.cjs) et le paiement en plusieurs fois (acces.cjs).
function monthPrice(st,now=Date.now()){const plan=st?.plan||PLANS[1],p=st?.payment;return p&&Number.isFinite(p.fromPrice)&&now<p.nextBilling?p.fromPrice:plan.price;}
const firstOf=at=>new Date(at).toLocaleDateString('fr-FR',{day:'numeric',month:'long',timeZone:'UTC'}).replace(/^1 /,'1er ');
const monthOf=at=>new Date(at).toLocaleDateString('fr-FR',{month:'long',timeZone:'UTC'});
// « les 10 jours restants de novembre », « le dernier jour de novembre » ou, le 1er du mois, « tout le mois de novembre ».
const periodOf=q=>{const m=monthOf(q.nextBilling-1);return q.daysLeft>=q.daysInMonth?'tout le mois de '+m:q.daysLeft>1?'les '+q.daysLeft+' jours restants de '+m:'le dernier jour de '+m;};
const fcfa=n=>n.toLocaleString('fr-FR')+' FCFA';
// Un forfait moins cher choisi plus tôt devient actif quand son mois commence.
function applyNextPlan(st,now=Date.now()){const next=st.nextPlan;if(!next||now<next.at)return;st.plan=next.plan;st.capacity=next.plan.mbps;st.nextPlan=null;}
function seed(){return {version:0,mode:'simulation',created:Date.now(),scenario:'normal',usual:4,capacity:100,plan:{...PLANS[1]},zone:'Yopougon · Niangon',segment:'YOP-07',selectedHome:'home-1',devices:[
 {id:'phone',name:'iPhone de Koffi',demand:5,protected:true,recognized:true},
 {id:'mac',name:'MacBook de Hady',demand:12,protected:true,recognized:true},
 {id:'tv',name:'LG TV du salon',demand:20,recognized:true},
 {id:'ps5',name:'PS5 de Kevin',demand:6,recognized:true}],
 homes:[{id:'home-1',name:'Mon foyer',segment:'YOP-07'},{id:'home-2',name:'Foyer Awa',segment:'YOP-07'},{id:'home-3',name:'Foyer Koné',segment:'YOP-07'},{id:'home-4',name:'Foyer Hady',segment:'YOP-07'},{id:'home-5',name:'Foyer témoin',segment:'YOP-08'}],
 incidents:[],notifications:[],audit:[],messages:[],proposal:null,technicians:TECHS};}
function get(s,uid){const row=s.get('SELECT body FROM journey_state WHERE user_id=?',uid);return row?JSON.parse(row.body):null;}
// Juste avant l'enregistrement : les nouveaux « Mes messages » partent aussi sur le téléphone, application fermée (push.cjs).
function put(s,uid,state){try{require('./push.cjs').fromJourney(s,uid,state);}catch{}s.run('INSERT INTO journey_state VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET body=excluded.body',uid,JSON.stringify(state));}
function audit(st,action,detail){st.audit.unshift({id:id(),at:Date.now(),action,detail});st.audit=st.audit.slice(0,100);}
function notify(st,incident,title){for(const home of st.homes.filter(h=>h.segment===incident.segment)){const key=incident.id+':'+incident.status+':'+home.id;if(!st.notifications.some(n=>n.key===key))st.notifications.unshift({key,home:home.id,at:Date.now(),title,body:'Incident '+incident.reference+' · '+incident.zone,read:false});}st.notifications=st.notifications.slice(0,100);}
function active(st){return st.incidents.find(i=>i.segment===st.segment&&i.status!=='resolved'&&i.status!=='false_alarm');}
function snapshot(st){const now=Date.now(),down=!!active(st),off=!down&&st.simBoxOff?.until>now,rebooting=!down&&!off&&st.rebootUntil>now,cap=down||off||rebooting?0:st.scenario==='slow'?12:st.simBusy?.until>now?Math.round(st.capacity*.3):st.capacity; // simBusy : quartier saturé, joué sur la page Simulations (simulations.cjs)
 const devices=st.devices.map(d=>({...d,limit:d.until>now?d.limit:null,until:d.until>now?d.until:null}));
 const demand=devices.map(d=>d.blocked?0:Math.min(d.demand,d.limit??Infinity)),total=demand.reduce((a,b)=>a+b,0);
 devices.forEach((d,i)=>{d.mbps=Math.round((total>cap?demand[i]*cap/total:demand[i])*10)/10;});
 return {...st,devices,metrics:{at:now,capacity:cap,used:Math.round(devices.reduce((a,d)=>a+d.mbps,0)*10)/10,latency:down||off||rebooting?null:total>cap?85:18,connected:off?0:devices.filter(d=>!d.blocked).length,state:down?'panne':off?'éteinte':rebooting?'redémarrage':total>cap?'dégradée':'stable',rebootUntil:rebooting?st.rebootUntil:null},optical:optical(st,now),prevention:st.prevention||null,incidents:st.incidents.map(i=>({...i,progress:i.status==='en_route'?Math.min(1,(now-i.departed)/120000):STEPS.indexOf(i.status)>3?1:0,eta:i.status==='en_route'?Math.max(0,Math.ceil((120000-(now-i.departed))/1000)):null}))};}
function validatePhoto(value){insist(typeof value==='string'&&value.length<480000,'Photo limitée à 350 Ko.');const m=value.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);insist(m,'Photo PNG ou JPEG requise.');const bytes=Buffer.from(m[2],'base64');insist(bytes.length>12&&bytes.length<=350000,'Taille de photo invalide.');insist(m[1]==='png'?bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a':bytes[0]===255&&bytes[1]===216&&bytes[2]===255,'Format de photo invalide.');return value;}
// Ce que veut l'abonné, d'après ses mots (et le sens en français pour le nouchi ou le dioula).
// Les demandes de forfait, de jeu, de film ou de visio gardent leurs règles plus bas.
const INTENTS=[
 ['resiliation',/resili|(annuler|arreter|stopper) (mon |l')?abonnement|quitter moov/],
 // « Pourquoi ma facture a augmenté ? » : on explique le montant du mois, au lieu de proposer un autre forfait.
 ['hausse',/(factur|prix|abonnement|montant).{0,30}(augment|hausse|plus cher|monte|grimp|change|double)|(augment|hausse|plus cher|monte).{0,30}(factur|prix|abonnement|montant)|pourquoi .{0,25}(paye|payer|paie) plus/],
 ['upgrade',/forfait (plus|superieur)|meilleur forfait|changer de forfait|plus de debit|plus rapide|augmenter (mon )?debit|upgrade|\b\d+ ?(mbps|mb\/s|megabits)/],
 // « Qui consomme le plus ? » : le conseiller conso (forfait-bilan.cjs) répond avec les vrais chiffres de la maison.
 ['conso',/qui (consomme|utilise|prend|bouffe) (le plus|tout|beaucoup)|consomm|combien de (data|donnees|go|mo)\b|\bdata\b|quel appareil (prend|utilise|consomme)/],
 ['prix',/combien|prix|tarif|facture|payer|forfait|abonnement/],
 ['voyants',/voyant|clignot|lumiere (rouge|orange)|\blos\b|\bpon\b|box (est )?(rouge|orange)|\bled\b/],
 ['reboot',/redemarr|reboot|relancer (la|ma) box|rallum|eteindre (la|ma) box|debranch/],
 ['humain',/conseiller|humain|agent|parler a|service client|appeler|telephoner|\b101\b|\b111\b/],
 ['suivi',/technicien|intervention|reparat|quand .*(revient|retour|arrive)|revient quand|ca revient|reseau revient|(heure|delai) de retour/],
 ['wifi',/wi-?fi|sans fil|chambre|etage|signal faible|capte mal|mot de passe/],
 ['coupure',/coupe|coupure|pas d'?internet|plus d'?internet|plus de connexion|pas de connexion|(ne )?(marche|fonctionne) (plus|pas)|rien ne (marche|charge|passe)|hors service|est parti|connexion partie|pas de reseau|aucun reseau|ne capte|plus rien|mais pas (moi|chez moi)/],
 ['lent',/lent|rame|ralenti|lag|saccad|charge (pas|mal|lentement)|bug|debit|connexion|internet|reseau|ma ligne|ca va/],
 ['merci',/^(ok |d'accord |super |parfait )?(merci|c'est bon|c est bon|ok merci|top|parfait|super)\b.{0,25}$/],
 ['salut',/^(bonjour|bonsoir|salut|coucou|hello|allo|yako|on dit quoi|i ni ce|i ni sogoma|i ni wula|a ni ce)\b/],
 ['usage',/jeu|gaming|film|visio|meeting|telecharg|download|develop|bureau|travail|compil|docker|limite|tv|ps5|console/]
];
function intent(text){
 const t=langues.fold(text).replace(/[!?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
 // « Merci » et « Bonjour » seuls : on ne cherche pas d'autre demande dedans.
 if(INTENTS.find(x=>x[0]==='merci')[1].test(t))return 'merci';
 if(/^(bonjour|bonsoir|salut|coucou|hello|allo|yako|on dit quoi|i ni ce|i ni sogoma|i ni wula|a ni ce)( [a-z]+)?$/.test(t))return 'salut';
 const hit=INTENTS.find(([k,re])=>!['merci','salut'].includes(k)&&re.test(t));
 if(hit)return hit[0]==='usage'?'usage':hit[0];
 return INTENTS.find(x=>x[0]==='salut')[1].test(t)?'salut':'inconnu';
}
// Conseiller conso dans la conversation : l'appareil qui prend le plus de données et le forfait qui va, avec les chiffres.
function consoReply(s,uid,st){
 const c=require('./forfait-bilan.cjs').conso(s,uid,{...st,sharedIncident:sharedFault(s,uid)},PLANS,{pc:require('./vrai-test.cjs').pcDevices(s,uid)});
 return {message:c.text,facts:c.devices.map(d=>({label:d.name,value:d.share+' % des données'})),action:'devices'};
}
// Pendant une panne, Guardian dit la même chose que le serveur vocal « Appeler Moov » : lieu, cause, étape, heure de retour.
function faultMessage(fault,st){
 const call=require('./appels.cjs'),r=fault.restore;
 // Réparation partielle : Guardian ne dit pas « c'est réparé » tant que des foyers restent coupés.
 if(fault.partial)return 'La réparation principale est faite dans votre quartier, mais '+fault.partial.remaining+' foyer'+(fault.partial.remaining>1?'s sont':' est')+' encore coupé'+(fault.partial.remaining>1?'s':'')+', peut-être le vôtre. Moov garde le dossier ouvert : un technicien fait un contrôle ciblé. Votre box n’est pas en cause : vous n’avez rien à faire.';
 if(fault.mode!=='demo'||!fault.zone||!call.STAGE)return 'Un incident concerne votre quartier ('+(fault.zone||st.zone||'votre zone')+'). '+({reported:'Votre signalement est reçu, une équipe l’analyse.',confirmed:'L’incident est confirmé ; une équipe va être affectée.',assigned:'Une équipe est affectée. Son départ n’est pas encore confirmé.',proposed:'Une équipe Moov prépare l’intervention.',approved:'L’intervention est validée.',dispatched:'Un technicien est affecté.',en_route:'Le technicien est en route.'+(fault.position?.eta?' Arrivée estimée dans '+Math.ceil(fault.position.eta/60)+' minute'+(Math.ceil(fault.position.eta/60)>1?'s':'')+'.':''),on_site:'Le technicien est actuellement sur place.',verifying:'La réparation est faite, nous vérifions le retour du réseau.'}[fault.status]||'Une équipe Moov s’en occupe.')+' Votre box n’est pas en cause. Suivez l’intervention étape par étape.';
 return call.known(fault.cause,fault.zone)+' '+(call.STAGE[fault.status]||'Une équipe Moov s’en occupe.')+(fault.status==='en_route'&&fault.position?.eta?' Arrivée estimée dans '+Math.ceil(fault.position.eta/60)+' minute'+(Math.ceil(fault.position.eta/60)>1?'s':'')+'.':'')+' '+(r?.power?'Votre box repartira toute seule au retour du courant.':r?.label?call.back(fault.cause,r.label):'Vous aurez l’heure de retour dès que le plan est validé.')+' Votre box n’est pas en cause : vous n’avez rien à faire.';
}
// Preuves de Guardian : ce qu'il a mesuré, ce qu'il suppose seulement, le test qui tranche et ce que chaque résultat voudra dire.
// Devant un doute, Guardian dit qu'il ne peut pas encore conclure au lieu d'affirmer une cause qu'il ne mesure pas.
const hour=at=>{const d=new Date(at);return d.getHours()+' h '+String(d.getMinutes()).padStart(2,'0');};
function measured(snap,st){const m=snap.metrics,plan=st.plan||PLANS[1],o=snap.optical,up=m.state!=='redémarrage'&&m.state!=='panne';
 return [{label:'Débit qui arrive à votre box',value:up?m.capacity+' Mb/s (forfait '+plan.mbps+' Mb/s)':'0 Mb/s : box '+(m.state==='panne'?'coupée':'en redémarrage')},
  {label:'Temps de réponse de la ligne',value:m.latency!=null?m.latency+' ms':'non mesurable pour l’instant'},
  {label:'Lumière de la fibre à la box',value:o&&o.current!=null?dbm(o.current)+' dBm ('+(o.state==='fading'?'en baisse':'normale')+')':'non mesurée'},
  {label:'Débit utilisé chez vous',value:m.used+' Mb/s sur '+m.capacity+' Mb/s'},
  {label:'Panne dans votre quartier',value:'Aucune'},
  {label:'Dernière remontée de la box',value:hour(m.at)},
  {label:'Signal Wi-Fi dans vos pièces',value:'Non mesuré : la box ne le remonte pas'}];}
function proofFor(kind,snap,st,largest){
 const wifi={assumed:['Le Wi-Fi est trop faible dans certaines pièces (murs, distance, étage).','Un seul appareil a du mal à se connecter.'],
  tests:['Mesurez près de la box (1 mètre), puis dans la pièce où ça rame.','Essayez un autre téléphone au même endroit.','Si vous pouvez, branchez un ordinateur à la box avec un câble.'],
  confirms:['Rapide près de la box et lent dans la pièce : c’est bien le Wi-Fi. Placez la box en hauteur, au centre, ou ajoutez un répéteur.','Lent sur un seul appareil : c’est cet appareil. Éteignez son Wi-Fi puis rallumez-le.','Lent partout, même avec le câble : ce n’est pas le Wi-Fi. Signalez la panne, je la transmets à Moov.']};
 const p={wifi,
  lent:{...wifi,assumed:['Le Wi-Fi est trop faible là où vous êtes.','Le site ou l’application que vous utilisez est lent de son côté.']},
  sature:{assumed:[(largest?largest.name:'Un appareil')+' prend presque tout le débit de la maison.'],tests:['Mettez en pause le téléchargement ou la vidéo de '+(largest?largest.name:'cet appareil')+' pendant 2 minutes.','Refaites ce qui ramait.'],confirms:['Ça va mieux : c’est le partage du débit à la maison. Je peux réserver du débit pour ce qui compte.','Ça rame toujours : ce n’est pas le partage. Dites-le-moi, je regarde plus loin.']},
  box:{assumed:['Votre box est bloquée : la ligne reçoit moins que votre forfait.'],tests:['Redémarrez la box à distance avec le bouton ci-dessous.'],confirms:['Le débit revient vers votre forfait : c’était la box.','Le débit reste bas : je transmets la panne à Moov avec ces mesures.']},
  coupure:{assumed:['Un appareil ou le Wi-Fi ne se connecte plus, alors que la ligne marche.'],tests:['Redémarrez la box à distance.','Essayez un autre appareil, ou branchez un câble.'],confirms:['Ça revient : c’était la box ou l’appareil.','Rien ne revient, même avec un câble : signalez la panne, elle part directement à l’équipe Moov.']}}[kind];
 return {measured:measured(snap,st),...p};}
// Réponses de Guardian pendant une simulation de la Régie (simulations.cjs), avant les offres de forfait.
function sceneReply(st,ask,text,hello,facts){
 const t=langues.fold(text);
 // simBoxOff : box éteinte chez le client ; le quartier va bien. Un forfait plus rapide ne la rallumerait pas.
 if(st.simBoxOff?.until>Date.now())return {message:hello+'Votre box ne me répond plus, mais les autres box de votre quartier vont bien : ce n’est pas une panne Moov. Vérifiez qu’elle est branchée, que son bouton est sur marche et que le courant n’est pas coupé chez vous. Je ne peux pas la redémarrer à distance tant qu’elle est éteinte.'+(['upgrade','prix','usage'].includes(ask)?' Un forfait plus rapide ne rallumera pas la box : attendez qu’elle revienne.':''),facts};
 if(st.simScene==='arnaque'&&(/\bcode\b|sms|arnaque|faux|vrai|message|moov money|pin/.test(t)||['salut','inconnu'].includes(ask)))
  return {message:hello+'C’est une arnaque : Moov ne vous demandera jamais votre code Moov Money, ni par SMS, ni par appel, ni sur WhatsApp. Ne répondez pas et supprimez le message. Si vous avez déjà donné votre code, changez-le tout de suite dans Moov Money et appelez le 111.',facts};
 if(st.simScene==='facture'&&(/factur|payer|paie|paye|plusieurs fois|en (2|3|deux|trois) fois/.test(t)||['salut','inconnu'].includes(ask)))
  return {message:hello+'Votre facture du mois se règle avec Moov Money dans « Ma fidélité » : payée à temps, elle vous rapporte des points. Si le mois est difficile, payez-la en 2 ou 3 fois, sans frais, dans « Offres solidaires » : votre fibre reste allumée.',facts};
 if(st.simScene==='chambre'&&(['wifi','lent','coupure','salut','inconnu'].includes(ask)))
  return {message:hello+'Votre fibre va bien : c’est le Wi-Fi qui arrive mal dans la chambre des enfants. Posez la box en hauteur, au centre de la maison, loin des murs épais et du frigo. Si ça ne suffit pas, un répéteur Wi-Fi dans le couloir règle le problème : Moov peut vous le poser.',facts,action:'repeteur'};
 return null;
}
function diagnostic(st,text,context=null){const snap=snapshot(st),fault=context||active(st),connected=snap.devices.filter(d=>!d.blocked),largest=connected.slice().sort((a,b)=>b.mbps-a.mbps)[0];
 const facts=[{label:'Incident du quartier',value:fault?(fault.zone||fault.segment||fault.reference||st.segment):'Aucun incident ouvert'},{label:'Appareils connectés',value:connected.length+' / '+st.usual+' habituels'},{label:'Plus gros usage',value:largest?largest.name+' · '+largest.mbps+' Mb/s':'Aucun appareil actif'}];
 const ask=intent(text),hello=ask==='salut'?'Bonjour ! ':'';
 // Ligne suspendue pour facture impayée (ligne.cjs) : c'est la vraie raison, avant toute panne ou réglage.
 if(st.suspended&&ask!=='merci'){st.proposal=null;st.upgrade=null;const F=Number(st.suspended.amount).toLocaleString('fr-FR')+' F';
  if(st.suspended.kind==='part')return {message:hello+'Votre internet est suspendu car une part de votre facture de '+st.suspended.label+' ('+F+') est en retard. Payez-la dans « Offres solidaires » : internet revient tout de suite.',facts,action:'payer-part'};
  return {message:hello+'Votre internet est suspendu car la facture de '+st.suspended.label+' ('+F+') n’est pas payée. Payez-la avec Moov Money dans « Mon compte » : internet revient tout de suite. Si vous avez déjà payé, dites-le aussi dans « Mon compte ».',facts,action:'payer'};}
 if(fault){st.proposal=null;st.upgrade=null;
  if(ask==='merci')return {message:'Avec plaisir. Je vous préviens dès que votre internet revient.',facts,action:'tracking'};
  return {message:hello+faultMessage(fault,st)+(['upgrade','usage'].includes(ask)?' Un forfait plus rapide ou un partage du débit ne réglerait pas cette coupure.':''),facts,action:'tracking'};}
 if(ask==='merci')return {message:'Avec plaisir. Je reste là si votre connexion fait des siennes.',facts};
 if(ask==='resiliation')return {message:'Je suis désolé que vous en soyez là. Une résiliation se fait en agence Moov ou au service client, pas depuis Guardian. Dites-moi d’abord ce qui ne va pas : je peux peut-être le régler tout de suite.',facts};
 // Une situation jouée depuis la Régie (simulations.cjs) : Guardian reste cohérent avec ce qu'il vient d'écrire au client.
 const scene=sceneReply(st,ask,text,hello,facts);if(scene)return scene;
 const requested=Number(text.match(/(\d+)\s*(?:mbps|mb\/s|mégabits|megabits)/i)?.[1]||0),plan=st.plan||PLANS[1];
 if(ask==='hausse'){const due=monthPrice(st),p=st.payment,next=st.nextPlan,month=monthOf(Date.now());
  const why=p&&Number.isFinite(p.fromPrice)&&Date.now()<p.nextBilling?' Ce mois-ci, vous avez déjà payé '+fcfa(p.amount)+' pour passer à '+plan.mbps+' Mb/s plus tôt : votre facture de '+month+' reste à '+fcfa(due)+'. Le nouveau prix de '+fcfa(plan.price)+' commence le '+firstOf(p.nextBilling)+'.'
   :next?' Vous avez choisi '+next.plan.mbps+' Mb/s pour '+fcfa(next.plan.price)+' à partir du '+firstOf(next.at)+'.':' Votre prix n’a pas changé.';
  return {message:'Votre facture de '+month+' est de '+fcfa(due)+' pour '+plan.mbps+' Mb/s.'+why+' Si vous voyez un autre montant, regardez « Mes paiements » dans « Mon compte » : un paiement en plusieurs fois ou un retard peut changer ce qui reste à payer.',facts};}
 if(ask==='prix'&&!requested)return {message:'Votre forfait actuel vous donne '+plan.mbps+' Mb/s pour '+plan.price.toLocaleString('fr-FR')+' FCFA par mois. Pour en changer, ouvrez « Changer de forfait » dans votre compte : vous y voyez toutes les offres et leur prix.',facts};
 if(ask==='upgrade'||requested>plan.mbps){
  st.proposal=null;st.upgrade=null;
  if(st.scenario==='slow')return {message:'Votre débit est anormalement bas : un forfait plus rapide ne réglerait pas ce souci. Commençons par redémarrer votre box à distance.',facts};
  if(st.declinedUntil>Date.now())return {message:'C’est noté. Je ne vous proposerai pas d’autre offre pendant 24 heures.',facts};
  if(plan.mbps>=200)return {message:'Vous avez déjà '+plan.mbps+' Mb/s. Pour aller plus haut, ouvrez « Changer de forfait » dans votre compte : toutes les offres y sont, avec leur prix.',facts};
  if(requested>200)return {message:'Pour plus de 200 Mb/s, ouvrez « Changer de forfait » dans votre compte : vous y voyez les offres 300 et 500 Mb/s, avec leur prix. Vérifiez d’abord votre Wi-Fi : il limite souvent le débit avant la fibre.',facts};
  if(requested<=plan.mbps&&snap.metrics.used<snap.metrics.capacity*.9)return {message:'Vos mesures ne justifient pas un achat : votre forfait suffit pour l’instant. Dites-moi le débit dont vous avez besoin.',facts};
  const to=planOf('demo-200'),quote=upgradeQuote(plan,to,Date.now());
  st.upgrade=quote;
  return {message:'Pour ce besoin, votre forfait peut passer de '+plan.mbps+' à 200 Mb/s. '+(quote.daysLeft>=quote.daysInMonth?'Vous payez la différence pour '+periodOf(quote):'Ce mois-ci, vous payez seulement '+periodOf(quote))+' : '+fcfa(quote.amount)+'. Puis '+fcfa(to.price)+' par mois à partir du '+firstOf(quote.nextBilling)+'. Le gain réel dépend aussi de votre Wi-Fi.',facts,action:'upgrade'};
 }
 if(st.scenario==='fading'){const f=optical(st);if(f.state==='fading'){const who=(f.technician?.name||'un technicien').split(' ')[0];
  return {message:'Votre connexion marche pour l’instant, mais la lumière qui arrive à votre box baisse un peu chaque jour. Au rythme actuel, internet risque de se couper d’ici '+Math.max(1,Math.round(f.daysLeft))+' jour'+(Math.round(f.daysLeft)>1?'s':'')+'. '+(st.prevention?'C’est prévu : '+who+' passe '+day(st.prevention.slot)+', vous ne serez pas coupé.':'Je vous propose un passage de '+who+' avant la coupure : choisissez le moment sur votre accueil.'),
   facts:[...facts,{label:'Lumière reçue par la box',value:dbm(f.current)+' dBm (coupure vers '+dbm(f.threshold)+' dBm)'},{label:'Baisse mesurée',value:dbm(Math.abs(f.slope))+' dB par jour sur 7 jours'}]};}}
 if(st.simBusy?.until>Date.now())return {message:hello+'Votre débit est bas parce que beaucoup de foyers du quartier utilisent la fibre en même temps. Votre box et vos appareils n’y sont pour rien : ne redémarrez pas la box. L’équipe Moov répartit la charge, le débit revient dans quelques minutes.',facts};
 if(st.scenario==='slow'&&!(st.rebootUntil>Date.now()))return {message:hello+'Votre débit est tombé à '+snap.metrics.capacity+' Mb/s alors que votre offre prévoit '+plan.mbps+' Mb/s. Vos appareils n’en sont pas la cause. Un redémarrage de la box règle souvent ce souci : voulez-vous la redémarrer à distance ?',facts,action:'reboot',proof:proofFor('box',snap,st,largest)};
 if(connected.length>st.usual+1)return {message:'Le nombre d’appareils est inhabituel. Un appareil nouveau n’est pas forcément un intrus : vérifiez ceux auxquels vous avez donné le mot de passe avant de les bloquer.',facts,action:'devices'};
 const line=snap.metrics.state==='redémarrage'?null:snap.metrics.capacity;
 if(ask==='coupure')return line?{message:'J’ai vérifié : de notre côté, votre box est en ligne et reçoit '+line+' Mb/s, et aucune panne n’est signalée dans votre quartier. Le souci vient sans doute d’un appareil ou du Wi-Fi, mais je ne peux pas encore le prouver. Redémarrer la box à distance règle souvent ce souci. Si rien ne revient ensuite, signalez la panne : elle part directement à l’équipe Moov.',facts,action:'reboot',proof:proofFor('coupure',snap,st,largest)}:{message:'Votre box est en train de redémarrer : internet revient dans quelques secondes.',facts};
 if(ask==='reboot')return line?{message:'Je peux redémarrer votre box à distance. Internet sera coupé quelques secondes, le temps qu’elle redémarre. Appuyez sur le bouton ci-dessous pour confirmer.',facts,action:'reboot'}:{message:'Votre box est déjà en train de redémarrer : internet revient dans quelques secondes.',facts};
 if(ask==='wifi')return {message:'La fibre arrive bien jusqu’à votre box'+(line?' : '+line+' Mb/s':'')+'. Je ne mesure pas le Wi-Fi dans vos pièces, donc je ne peux pas encore conclure. Faites ce test : comparez près de la box, puis dans la pièce concernée. Si c’est rapide près de la box et lent dans la pièce, le Wi-Fi passe mal à travers les murs : rapprochez-vous de la box ou placez-la en hauteur, au centre du logement. Si la pièce reste loin de la box, un répéteur Wi-Fi règle le problème : Moov peut vous le poser.',facts,proof:proofFor('wifi',snap,st,largest),action:'repeteur'};
 // « C'est lent » : Guardian dit ce qu'il mesure jusqu'à la box et propose le test qui tranche, sans accuser le Wi-Fi d'office.
 if(ask==='lent'&&line&&/lent|rame|ralenti|\blag|saccad|charge (pas|mal|lentement)/.test(langues.fold(text))&&!['work','developers'].includes(st.usageContext)){const busy=snap.metrics.used>=snap.metrics.capacity*.9;
  return busy?{message:hello+'J’ai mesuré votre ligne : '+line+' Mb/s arrivent à votre box, et la maison en utilise presque tout. '+(largest?largest.name+' utilise actuellement '+largest.mbps+' Mb/s. ':'')+'Je pense que le débit est partagé entre trop d’usages, mais je ne peux pas encore le prouver : mettez ce gros usage en pause 2 minutes et dites-moi si ça va mieux.',facts,action:'usage',proof:proofFor('sature',snap,st,largest)}
   :{message:hello+'J’ai mesuré votre ligne : '+line+' Mb/s arrivent à votre box et le temps de réponse est de '+snap.metrics.latency+' ms, c’est normal. '+(largest?largest.name+' utilise actuellement '+largest.mbps+' Mb/s. ':'')+'Je ne mesure pas le Wi-Fi dans vos pièces, donc je ne peux pas encore conclure. Faites ce test : comparez près de la box, puis là où ça rame.',facts,action:'usage',proof:proofFor('lent',snap,st,largest)};}
 if(ask==='voyants')return {message:'Envoyez-moi une photo de votre box avec le bouton « Photo de ma box ». Je lis les voyants et je les compare aux mesures de votre ligne pour vous dire d’où vient le souci.',facts};
 if(ask==='humain')return {message:'Vous pouvez appeler Moov à tout moment avec le bouton « Appeler Moov ». J’ai déjà vérifié : votre box est en ligne et aucune panne n’est signalée dans votre quartier. Si quelque chose ne marche pas chez vous, signalez la panne : un technicien de Moov la reçoit directement.',facts,action:'report'};
 if(ask==='suivi')return {message:'Aucune intervention n’est en cours chez vous en ce moment : votre ligne fonctionne et aucune panne n’est signalée dans votre quartier. Si quelque chose ne marche pas, dites-le-moi.',facts};
 if(ask==='salut')return {message:'Bonjour ! J’ai vérifié votre ligne : '+(line?'tout va bien, '+line+' Mb/s disponibles.':'votre box redémarre, internet revient dans quelques secondes.')+' Que puis-je faire pour vous ?',facts};
 if(ask==='inconnu')return {message:'Je m’occupe de votre connexion Moov Fibre. Je peux vérifier votre débit, redémarrer votre box, lire ses voyants sur une photo ou suivre une panne dans votre quartier. Que se passe-t-il avec votre internet ?',facts};
 if(/jeu|gaming|film|visio|meeting|télécharg|download|dévelop|bureau|travail|compil|docker|limite/i.test(text)){
  const usageName=/jeu|gaming/i.test(text)?'gaming':/visio|meeting/i.test(text)?'visioconférence':/film/i.test(text)?'film':/dévelop|bureau|travail|compil|docker/i.test(text)?'travail':'téléchargement';
  const target=st.devices.find(d=>d.id===(usageName==='gaming'||usageName==='téléchargement'?'ps5':usageName==='film'?'tv':'mac'));
  let others=st.devices.filter(d=>!d.blocked&&!d.protected&&d.id!==target.id);
  if(['work','developers'].includes(st.usageContext)){
   // Un contexte professionnel n'autorise pas à réduire les autres tâches de l'équipe.
   const normalized=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   const permits=/(limite|limiter|peut attendre|non prioritaire)/.test(normalized)&&!/(ne\b.{0,35}limit|pas\b.{0,35}limit|limit.{0,35}\bpas)/.test(normalized);
   others=permits?others.filter(d=>d.id==='tv'?/\btv\b|television/.test(normalized):d.id==='ps5'?/\bps5\b|console/.test(normalized):normalized.includes(d.name.toLowerCase())):[];
   if(!others.length){st.proposal=null;return {message:'Dans votre contexte '+(st.usageContext==='developers'?'d’équipe de développeurs':'de télétravail')+', les dépôts, sauvegardes et visios peuvent légitimement utiliser beaucoup de débit. Je ne limite aucun appareil sur la seule base de son volume. Indiquez un usage qui peut attendre, par exemple « Pour ma visio, la TV peut attendre », avant une proposition à confirmer. Les appareils protégés restent intouchables.',facts,action:'devices'};}
  }
  const limits=others.map(d=>({id:d.id,name:d.name,mbps:usageName==='film'?8:5}));
  if(!limits.length)return {message:'Les autres appareils actifs sont protégés. Je ne peux pas réduire leur débit. Arrêtez un transfert volontairement ou vérifiez le Wi-Fi.',facts};
  st.proposal={id:id(),usage:usageName,target:target.id,limits,minutes:30,expires:Date.now()+300000};
  return {message:'Pour votre '+usageName+', je propose un partage temporaire pendant 30 minutes. Aucune limite n’est réglée sous 2 Mb/s ; les appareils protégés ne sont pas limités. Le débit obtenu dépend de la capacité partagée. Confirmez avant application.',facts,proposal:st.proposal};
 }
 return {message:hello+(snap.metrics.used>=snap.metrics.capacity*.9?'La connexion est très sollicitée. ': 'J’ai vérifié vos mesures. ')+(largest?largest.name+' utilise actuellement '+largest.mbps+' Mb/s. ':'')+(['work','developers'].includes(st.usageContext)?'Cet usage peut être nécessaire au travail : un gros volume n’est pas une anomalie. Quelle tâche souhaitez-vous préserver, et quels transferts peuvent attendre ?':'Que souhaitez-vous faire : jouer, regarder un film, télécharger ou participer à une visio ?'),facts,action:'usage'};
}
// Un client tape souvent son numéro comme sur sa carte SIM : 07 07 07 07 07, ou 225 07…, ou 00225 07….
// Numéro de connexion : 07 01 02 03 04, 0701020304, 225… ou +225… sont le même numéro. Un numéro ivoirien a toujours
// 10 chiffres (depuis 2021) : l'ancien format à 8 chiffres reçoit une explication, pas un « numéro inexistant ».
function localPhone(v){let p=String(v||'').replace(/[\s().-]/g,'');if(/^00[1-9]/.test(p))p='+'+p.slice(2);else if(/^0\d{9}$/.test(p))p='+225'+p;else if(/^225\d{10}$/.test(p))p='+'+p;return p;}
async function requestOtp(s,d,ip){insist(d.mode==='demo','Connexion par SMS momentanément indisponible. Réessayez plus tard.',503);s.rate('otp-ip:'+ip,8,600000);const phone=localPhone(d.phone);insist(!/^0?\d{8}$/.test(phone),'Depuis 2021, un numéro ivoirien a 10 chiffres. Ajoutez 01 (Moov), 05 (MTN) ou 07 (Orange) devant votre ancien numéro.');insist(/^\+[1-9]\d{7,14}$/.test(phone)&&(!phone.startsWith('+225')||/^\+225\d{10}$/.test(phone)),'Numéro incomplet. Un numéro ivoirien a 10 chiffres, par exemple 07 00 00 00 01 ou +225 07 00 00 00 01.');s.rate('otp-phone:'+hash(phone),3,600000);const name=word(d.name||'Visiteur','Nom',60),cid=id(),proof=token(),code=String(crypto.randomInt(100000,1000000));s.run('DELETE FROM journey_otp WHERE expires<?',Date.now());s.run('INSERT INTO journey_otp(id,proof,code,name,expires) VALUES(?,?,?,?,?)',cid,hash(proof),hash(cid+code),name,Date.now()+300000);return {id:cid,proof,demoCode:code,expires:Date.now()+300000,mode:'demo',notice:'Code envoyé. Il est valable 5 minutes.'};}
async function verifyOtp(s,d,ip){s.rate('otp-verify:'+ip,25,600000);const row=s.get('SELECT * FROM journey_otp WHERE id=?',String(d.id||''));insist(row&&row.proof===hash(String(d.proof||''))&&!row.used&&row.expires>Date.now()&&row.attempts<5,'Code expiré ou trop de tentatives. Demandez un nouveau code.',401);s.run('UPDATE journey_otp SET attempts=attempts+1 WHERE id=?',row.id);insist(hash(row.id+String(d.code||''))===row.code,'Code incorrect.',401);s.run('UPDATE journey_otp SET used=1 WHERE id=?',row.id);const result=await s.register({email:'demo-'+id()+'@guardian.invalid',name:row.name,password:token()});put(s,result.user.id,seed());return result.user;}
// Plusieurs pannes ouvertes autour du client : Guardian parle d'abord de celle où un technicien est affecté, en route ou sur place
// (c'est elle que suit le lien de suivi envoyé sur WhatsApp), sinon de la plus récente.
// Membre du jury d'un réseau de démo : une panne pas encore validée par un responsable reste cachée (même règle que sa page et le 111).
const TRIP=['dispatched','en_route','on_site'];
function sharedFault(s,uid){const noc=require('./noc-store.cjs'),jury=require('./jury-store.cjs');const list=noc.client(s,uid).incidents.filter(i=>noc.isOpen(i)&&!jury.hidden(s,uid,i));return list.find(i=>i.technician&&TRIP.includes(i.status))||list[0]||null;}
// Incident de quartier réparé dans les dernières 24 h : l'accueil le signale au client.
function zoneNews(s,uid,now=Date.now()){const noc=require('./noc-store.cjs');const i=noc.client(s,uid).incidents.filter(x=>x.status==='resolved'&&x.restorationVerified&&x.events?.length).map(x=>({segment:x.segment,zone:x.zone,start:x.events[0].at,end:x.events.at(-1).at})).filter(x=>now-x.end<24*3600000).sort((a,b)=>b.end-a.end)[0];return i||null;}
// Ce que coûterait aujourd'hui chaque forfait plus cher : l'écran « Changer de forfait » l'affiche sans rien recalculer.
function upgradeCosts(st,now=Date.now()){const plan=st.plan||PLANS[1];return Object.fromEntries(PLANS.filter(p=>p.price>plan.price).map(p=>[p.id,prorata(p.price-plan.price,now)]));}
function snapshotFor(s,uid,st){applyNextPlan(st);const result={...snapshot(st),plans:PLANS,upgradeCosts:upgradeCosts(st),usageContext:st.usageContext||'home',sharedIncident:sharedFault(s,uid),zoneNews:zoneNews(s,uid),homeZone:require('./noc-store.cjs').memberZone(s,uid),simulation:require('./simulations.cjs').status(st)};usage.observe(s,uid,result);return result;}
function openIncident(st,now,{zone,description,photo=null,lat,lon,kind,channel='app'}){const incident={id:id(),reference:'FG-'+String(Math.max(st.incidents.length,...st.incidents.map(i=>Number(String(i.reference||'').slice(3))||0))+1).padStart(3,'0'),segment:st.segment,zone,description,photo,lat,lon,status:'reported',created:now,events:[{at:now,label:LABELS[0]}],confirmations:['home-1'],electrical:kind==='pole',kind,channel};st.incidents.unshift(incident);audit(st,'report',incident.reference+(channel==='ussd'?' · code court sans internet':''));return incident;}
// Mode survie : signalement fait depuis le menu USSD (ussd.cjs), sans internet, donc sans photo ni position.
// Mêmes règles que l'application : un seul incident ouvert par tronçon, 15 au plus par parcours.
function reportByCode(s,uid,{kind,description,zone}){return s.transaction(()=>{let st=get(s,uid);if(!st){st=seed();put(s,uid,st);}const now=Date.now();settleBox(s,st);
 insist(!active(st),'Un incident est déjà ouvert sur votre segment.',409);insist(st.incidents.filter(i=>i.channel!=='box').length<15,'Maximum 15 incidents dans ce parcours.');
 const incident=openIncident(st,now,{zone:zone||st.zone,description:paragraph(description,'Description',500),kind,channel:'ussd'});
 require('./noc-store.cjs').importReport(s,uid,incident,{mode:'demo',source:'ussd'});st.version++;put(s,uid,st);return incident;});}
// La box se signale toute seule : le PC branché sur le Wi-Fi du client (veille-wifi.cjs) se tait depuis une minute.
// Guardian ouvre lui-même le dossier, le même que si le client avait signalé la panne : il n'a pas besoin d'appeler.
// Rien n'est ouvert si un dossier est déjà en cours sur sa ligne (panne du quartier ou signalement du client).
// Un dossier ouvert par Guardian puis fermé par l'équipe (ou à son retour) ne bloque plus le parcours du client.
function settleBox(s,st){let n=0;for(const i of st.incidents)if(i.channel==='box'&&!['resolved','false_alarm'].includes(i.status)){const r=s.get('SELECT status FROM noc_incidents WHERE id=?',i.id);if(!r||['resolved','closed'].includes(r.status)){i.status='resolved';n++;}}return n;}
function reportByBox(s,uid,{from=Date.now()}={}){return s.transaction(()=>{let st=get(s,uid);if(!st){st=seed();put(s,uid,st);}
 if(settleBox(s,st))put(s,uid,st);
 if(active(st)||sharedFault(s,uid))return null;
 // Les dossiers de box muette ne comptent pas dans la limite des signalements ; on garde seulement les 5 derniers fermés.
 const shut=st.incidents.filter(i=>i.channel==='box'&&i.status==='resolved');if(shut.length>=5){const drop=new Set(shut.slice(4).map(i=>i.id));st.incidents=st.incidents.filter(i=>!drop.has(i.id));}const zone=require('./noc-store.cjs').memberZone(s,uid)?.zone||st.zone,d=new Date(from);
 const incident=openIncident(st,Date.now(),{zone,description:'Box muette depuis '+d.getUTCHours()+' h '+String(d.getUTCMinutes()).padStart(2,'0')+' : Guardian ne reçoit plus rien du Wi-Fi du client (box coupée ou débranchée, ou ordinateur de surveillance éteint).',kind:'outage',channel:'box'});
 require('./noc-store.cjs').importReport(s,uid,incident,{mode:'demo',source:'box'});st.version++;put(s,uid,st);return incident;});}
function act(s,uid,d){return s.transaction(()=>{let st=get(s,uid);insist(st,'Démarrez votre démonstration.',409);settleBox(s,st);// Marquer des messages comme lus ne dépend d'aucune version et n'en crée pas : ça ne fait jamais échouer une autre action du client.
 insist(d.type==='read'||d.version===st.version,'Le parcours a été actualisé. Réessayez.',409);const now=Date.now();applyNextPlan(st,now);
 usage.observe(s,uid,{...st,sharedIncident:sharedFault(s,uid)},now);
 if(d.type==='scenario'){
  insist(['normal','download','slow','devices','fading'].includes(d.value),'Scénario inconnu.');const changed=st.scenario!==d.value;st.scenario=d.value;
  if(changed){st.fadingSince=d.value==='fading'?now:null;st.prevention=null;}
  if(changed&&d.value==='fading'){const f=optical(st,now);st.notifications.unshift({key:id(),home:'home-1',at:now,title:'Guardian a vu venir une panne',body:'La lumière qui arrive à votre box baisse chaque jour. Un passage du technicien est proposé avant la coupure.',read:false});st.notifications=st.notifications.slice(0,100);audit(st,'forecast.detected',dbm(f.current)+' dBm, '+f.slope+' dB par jour');}
  if(d.value!=='devices')st.devices=st.devices.filter(x=>!x.guest);
  st.devices.find(x=>x.id==='ps5').demand=d.value==='download'?110:6;
  if(changed){st.proposal=null;st.upgrade=null;require('./simulations.cjs').clear(st,{keepScenario:true});} // Un partage proposé sur un autre scénario ne doit plus être validable.
  if(d.value==='devices'){
   for(const guest of [{id:'guest-1',name:'Samsung Galaxy invité',demand:8,guest:true,recognized:false},{id:'guest-2',name:'Smart TV LED 32 pouces',demand:15,guest:true,recognized:false}])if(!st.devices.some(x=>x.id===guest.id))st.devices.push(guest);
   const connected=snapshot(st).metrics.connected;
   if(changed&&connected>st.usual+1)st.notifications.unshift({key:id(),home:'home-1',at:now,title:'Nombre inhabituel d’appareils',body:connected+' appareils au lieu des '+st.usual+' habituels. Vérifiez avant de bloquer.',page:'devices',read:false});
   st.notifications=st.notifications.slice(0,100);
  }
  audit(st,'scenario',d.value);
 }else if(d.type==='prevention'){
  // Le client choisit lui-même le moment du passage ; rien n'est réservé sans son accord.
  const f=optical(st,now);insist(f.state==='fading','Votre ligne n’a pas besoin de visite pour le moment.',409);
  // La coupure estimée bouge un peu à chaque mesure : un moment proposé quelques secondes plus tôt reste valable.
  const slot=f.slots.find(v=>v.id===d.slot)||(f.cutAt&&forecastLib.slots(now,f.cutAt+forecastLib.DAY).find(v=>v.id===d.slot));insist(slot,'Ce moment n’est plus disponible. Choisissez-en un autre.',409);
  st.prevention={slot:slot.at,technician:f.technician,booked:now};
  st.notifications.unshift({key:id(),home:'home-1',at:now,title:'Passage du technicien confirmé',body:(f.technician?.name||'Un technicien')+' passe '+day(slot.at)+'. Vous ne serez pas coupé.',read:false});st.notifications=st.notifications.slice(0,100);
  audit(st,'prevention.booked',day(slot.at));
 }else if(d.type==='chat'){
  // d.meaning est ajouté par le serveur (langues.cjs ou Claude), jamais accepté tel quel du navigateur (voir pilot-server).
  const text=paragraph(d.text,'Message',1200),meaning=d.meaning&&['fr','nouchi','dioula','autre'].includes(d.meaning.lang)?{lang:d.meaning.lang,french:String(d.meaning.french||'').slice(0,300)}:null,fault=sharedFault(s,uid);
  const said=meaning?.french?text+' '+meaning.french:text,reply=intent(said)==='conso'&&!fault?consoReply(s,uid,st):diagnostic(st,said,fault);
  const voice=meaning?.lang==='dioula'?langues.voice(langues.voiceKey({fault,action:reply.action,state:snapshot(st).metrics.state,greeting:/^\s*(bonjour|salut|i ni|a ni)/i.test(text)&&text.length<40})):null;
  st.messages.push({id:id(),role:'user',text,...(meaning&&meaning.lang!=='fr'?{lang:meaning.lang,meaning:meaning.french||null}:{})},{id:id(),role:'assistant',text:reply.message,facts:reply.facts,action:reply.action,...(reply.proof?{proof:reply.proof}:{}),...(voice?{voice}:{})});st.messages=st.messages.slice(-30);
 }else if(d.type==='apply'){
  const p=st.proposal;insist(d.confirm===true&&p&&d.id===p.id&&p.expires>now,'Confirmation valide requise.',409);insist(!active(st)&&!sharedFault(s,uid),'Une panne de zone est en cours : action annulée.',409);
  for(const l of p.limits){const dev=st.devices.find(v=>v.id===l.id);insist(dev&&!dev.protected&&!dev.blocked,'Appareil indisponible ou protégé.',409);insist(l.mbps>=2,'Plancher de sécurité requis.');dev.limit=l.mbps;dev.until=now+p.minutes*60000;}
  audit(st,'qos.confirm',p.usage+' · 30 minutes · simulation');st.proposal=null;
  }else if(d.type==='upgrade-decline'){st.upgrade=null;st.declinedUntil=now+86400000;audit(st,'upgrade.declined','Offres suspendues pendant 24 heures');
 }else if(d.type==='plan-quote'){
  // Le client choisit lui-même un forfait plus rapide dans son compte : le serveur calcule le complément à payer (au prorata du mois).
  const to=planOf(d.to),plan=st.plan||PLANS[1];insist(to,'Forfait inconnu.');
  insist(to.price>plan.price,'Ce forfait n’est pas plus cher que le vôtre : il se choisit sans paiement.',409);
  insist(!active(st)&&!sharedFault(s,uid),'Une panne est en cours dans votre quartier : un forfait plus rapide ne la réglerait pas. Réessayez quand internet sera revenu.',409);
  insist(st.scenario!=='slow','Votre débit est anormalement bas : un forfait plus rapide ne réglerait pas ce souci. Redémarrez d’abord votre box.',409);
  st.proposal=null;st.upgrade=upgradeQuote(plan,to,now,{source:'compte'});
  audit(st,'plan.quote',plan.mbps+' → '+to.mbps+' Mb/s · complément '+st.upgrade.amount+' FCFA ('+st.upgrade.daysLeft+' j sur '+st.upgrade.daysInMonth+')');
 }else if(d.type==='plan-cancel'){if(st.upgrade?.source==='compte')st.upgrade=null; // Le client referme le paiement : l'offre disparaît, sans bloquer Guardian 24 h.
 }else if(d.type==='plan-change'){
  // Forfait moins cher : rien à payer, il commence le mois prochain. Choisir son forfait actuel annule le changement prévu.
  insist(d.confirm===true,'Confirmez le changement de forfait.');
  const to=planOf(d.to),plan=st.plan||PLANS[1];insist(to,'Forfait inconnu.');
  if(to.id===plan.id){insist(st.nextPlan,'C’est déjà votre forfait.',409);st.nextPlan=null;audit(st,'plan.kept',plan.name);}
  else{
   insist(to.price<plan.price,'Pour un forfait plus rapide, payez le complément avec Moov Money.',409);
   st.nextPlan={plan:to,at:nextMonth(now),chosen:now};st.upgrade=null;
   const when=firstOf(st.nextPlan.at);
   st.notifications.unshift({key:id(),home:'home-1',at:now,title:'Changement de forfait enregistré',body:'Vous passerez à '+to.mbps+' Mb/s pour '+to.price.toLocaleString('fr-FR')+' FCFA par mois à partir du '+when+'. D’ici là, vous gardez '+plan.mbps+' Mb/s.',read:false});st.notifications=st.notifications.slice(0,100);
   audit(st,'plan.scheduled',plan.mbps+' → '+to.mbps+' Mb/s le '+when+' · simulation');
  }
 }else if(d.type==='upgrade-pay'){
  // Paiement purement fictif, idempotent. Montant et forfait contrôlés côté serveur.
  insist(d.confirm===true,'Confirmez le paiement pour continuer.');
  if(st.payment?.quoteId!==d.id){
   const q=st.upgrade;insist(q&&q.id===d.id&&q.expires>now,'Offre expirée ou introuvable.',409);
   insist(!active(st)&&!sharedFault(s,uid),'Incident de zone en cours : aucun achat proposé.',409);
   const from=planOf(q.from.id),to=planOf(q.to.id);
   // Le montant est recalculé avec les jours notés dans le devis : un paiement fait juste après minuit garde le prix annoncé.
   insist(Number.isFinite(q.nextBilling)&&now<q.nextBilling,'Le mois a changé : le prix a été recalculé. Réessayez.',409);
   const days=Number.isInteger(q.daysInMonth)&&q.daysInMonth>=28&&q.daysInMonth<=31&&Number.isInteger(q.daysLeft)&&q.daysLeft>=1&&q.daysLeft<=q.daysInMonth;
   insist(st.scenario!=='slow'&&from&&to&&days&&(st.plan?.id||'demo-100')===from.id&&q.to.price===to.price&&q.diff===to.price-from.price&&q.diff>0&&q.amount===prorataAmount(q.diff,q.daysLeft,q.daysInMonth)&&q.amount>0,'Offre modifiée ou devenue inapplicable.',409);
   st.plan={...to};st.capacity=to.mbps;st.nextPlan=null;st.payment={quoteId:q.id,amount:q.amount,at:now,fromPrice:st.payment&&Number.isFinite(st.payment.fromPrice)&&now<st.payment.nextBilling?st.payment.fromPrice:from.price,nextBilling:q.nextBilling,mode:'simulation',ref:require('./paiements.cjs').ref(uid,'forfait',now),mbps:to.mbps};st.upgrade=null;
   // « Mes paiements » garde les 12 derniers passages de forfait, avec leur reçu.
   st.payments=[{at:now,amount:q.amount,mbps:to.mbps,ref:st.payment.ref}].concat(Array.isArray(st.payments)?st.payments:[]).slice(0,12);
   const paid=q.amount.toLocaleString('fr-FR')+' FCFA';
   audit(st,'upgrade.activated','Paiement simulé '+paid+' · '+to.mbps+' Mb/s · aucun débit réel');
   const rest=periodOf(q);
   st.notifications.unshift({key:id(),home:'home-1',at:now,title:'Nouveau forfait actif',body:'Paiement Moov Money de '+paid+' reçu pour '+rest+'. Vous avez maintenant '+to.mbps+' Mb/s. À partir du '+firstOf(q.nextBilling)+', votre forfait coûte '+fcfa(to.price)+' par mois.',read:false});st.notifications=st.notifications.slice(0,100);
   st.messages.push({id:id(),role:'assistant',text:'Paiement confirmé : '+paid+'. Votre forfait '+to.mbps+' Mb/s est actif.'});
  }
 }else if(d.type==='reboot'){
  // Redémarrage à distance demandé par le client : même garde-fou que le laboratoire (rebootGate, 2 fois en 10 minutes).
  insist(d.confirm===true,'Confirmez le redémarrage de votre box.');
  insist(!active(st)&&!sharedFault(s,uid),'Un incident de zone est en cours : redémarrer votre box ne réglera pas la coupure. Suivez plutôt l’intervention.',409);
  insist(!(st.rebootUntil>now),'Votre box est déjà en train de redémarrer.',409);
  insist(!(st.simBoxOff?.until>now),'Votre box est éteinte : Guardian ne peut pas la redémarrer à distance. Vérifiez qu’elle est branchée et allumée.',409);
  const gate=rebootGate(st.reboots||[],now,true);insist(gate.ok,gate.message,429);
  const fixed=st.scenario==='slow';st.reboots=gate.recent.concat(now);st.rebootUntil=now+REBOOT_MS;
  if(fixed){st.scenario='normal';st.proposal=null;st.upgrade=null;}
  st.notifications.unshift({key:id(),home:'home-1',at:now,title:'Redémarrage de votre box',body:fixed?'Votre box redémarre. Le débit habituel revient dans quelques secondes.':'Votre box redémarre. Internet revient dans quelques secondes.',read:false});st.notifications=st.notifications.slice(0,100);
  audit(st,'box.reboot','Redémarrage à distance confirmé par le client');
 }else if(d.type==='cancel-proposal'){st.proposal=null;
 }else if(d.type==='restore'){for(const dev of st.devices){dev.limit=null;dev.until=null;}st.proposal=null;audit(st,'qos.restore','Limites temporaires annulées');
 }else if(d.type==='device'){
  const dev=st.devices.find(v=>v.id===d.id);insist(dev,'Appareil inconnu.',404);insist(['recognize','block','unblock','limit','unlimit','remove'].includes(d.action),'Action inconnue.');
  if(d.action==='recognize'){dev.recognized=true;if(dev.autoBlocked){dev.blocked=false;dev.autoBlocked=false;}} // bloqué par Guardian faute de réponse (simulations.cjs) : « C'est à moi » le rend
  else{insist(!dev.protected||['limit','unlimit'].includes(d.action),'Cet appareil est protégé : vous pouvez réduire son débit, pas le couper ni le retirer.',403);insist(d.confirm===true,'Confirmation obligatoire.');
   // Limite choisie par le client : reste en place jusqu'à ce qu'il l'enlève (plancher de 2 Mb/s conservé).
   if(d.action==='limit'){insist(DEVICE_LIMITS.includes(d.mbps),'Débit proposé : '+DEVICE_LIMITS.join(', ')+' Mb/s.');insist(!dev.blocked,'Débloquez d’abord cet appareil.',409);dev.limit=d.mbps;dev.until=now+MANUAL_LIMIT_MS;dev.manual=true;}
   else if(d.action==='unlimit'){dev.limit=null;dev.until=null;dev.manual=false;}
   else if(d.action==='remove'){st.devices=st.devices.filter(v=>v.id!==dev.id);if(st.proposal&&(st.proposal.target===dev.id||st.proposal.limits.some(l=>l.id===dev.id)))st.proposal=null;}
   else dev.blocked=d.action==='block';}
  audit(st,'device.'+d.action,dev.name+(d.action==='limit'?' · '+d.mbps+' Mb/s':''));
 }else if(d.type==='usage-context'){
  insist(d.confirm===true,'Confirmez le contexte d’usage.');insist(Object.hasOwn(usage.CONTEXTS,d.value),'Contexte inconnu.');st.usageContext=d.value;st.proposal=null;audit(st,'usage.context',usage.CONTEXTS[d.value].label+' · aucune action sur le débit');
 }else if(d.type==='baseline'){st.usual=snapshot(st).metrics.connected;audit(st,'baseline','Nombre habituel confirmé : '+st.usual);
 }else if(d.type==='report'){
  insist(d.consent===true,'Consentement au partage requis.');insist(st.incidents.filter(i=>i.channel!=='box').length<15,'Maximum 15 incidents dans ce parcours.');const description=paragraph(d.description,'Description',500),zone=word(d.zone,'Zone',100);number(d.lat,'Latitude',-90,90,false);number(d.lon,'Longitude',-180,180,false);const photo=d.photo?validatePhoto(d.photo):null;const existing=active(st);
  insist(!existing,'Un incident est déjà ouvert sur votre segment. Utilisez « Je suis aussi touché ».',409);
  openIncident(st,now,{zone,description,photo,lat:d.lat,lon:d.lon,kind:d.kind});
 }else if(d.type==='affected'){
  const i=st.incidents.find(v=>v.id===d.id),home=st.homes.find(v=>v.id===d.home);insist(i&&home&&home.segment===i.segment,'Foyer non concerné.',403);if(!i.confirmations.includes(home.id))i.confirmations.push(home.id);
 }else if(d.type==='assign'){
  const i=st.incidents.find(v=>v.id===d.id),tech=st.technicians.find(v=>v.id===d.technician);insist(i?.status==='confirmed'&&tech,'Confirmez d’abord l’incident.',409);insist(!st.incidents.some(v=>v.id!==i.id&&v.technician?.id===tech.id&&!['resolved','false_alarm'].includes(v.status)),'Technicien déjà en intervention.',409);insist(!i.electrical||d.safety===true,'Confirmez la mise en sécurité par le gestionnaire électrique.');i.technician=tech;i.status='assigned';i.events.push({at:now,label:LABELS[2]});notify(st,i,'Une équipe fibre a été affectée. Départ à venir.');audit(st,'dispatch',i.reference+' · '+tech.name);
 }else if(d.type==='advance'){
  const i=st.incidents.find(v=>v.id===d.id);insist(i,'Incident introuvable.',404);const step=STEPS.indexOf(i.status);insist(step>=0&&step<7&&step!==1,'Assignez une équipe ou choisissez un incident actif.',409);
  if(i.status==='verifying')insist(d.verified===true,'Le contrôle de la ligne doit être confirmé.');
  i.status=STEPS[step+1];if(i.status==='en_route')i.departed=now;if(i.status==='on_site')i.arrived=now;
  if(i.status==='resolved'){i.resolved=now;i.verification={source:'simulateur',at:now,online:true,mbps:100};}
  i.events.push({at:now,label:LABELS[step+1]});notify(st,i,i.status==='en_route'?'L’équipe est en route · arrivée dans environ 2 minutes.':LABELS[step+1]);audit(st,'incident.'+i.status,i.reference);
 }else if(d.type==='confirm-restored'){const i=st.incidents.find(v=>v.id===d.id);insist(i?.status==='resolved','Attendez le contrôle de rétablissement.',409);i.customerConfirmed=now;audit(st,'customer.restored',i.reference);
 }else if(d.type==='read'){
  // Sans service : tous les messages du foyer. Avec service (dossier, appareils, guardian) : seulement ceux de ce service (notif-services.js).
  const svc=require('./notif-services.js');insist(d.service===undefined||d.service===null||svc.SERVICES.includes(d.service),'Service inconnu.');
  for(const n of st.notifications)if(n.home===d.home&&(d.service==null||svc.service(n)===d.service))n.read=true;
 }else if(d.type==='reset'){usage.clear(s,uid);st=seed();st.version=d.version;
 }else insist(false,'Action inconnue.',404);
 if(d.type==='report')require('./noc-store.cjs').importReport(s,uid,st.incidents[0],{mode:'demo'});if(d.type!=='read')st.version++;put(s,uid,st);return snapshotFor(s,uid,st);
 });}
function reportReal(s,uid,d){insist(d.consent===true,'Consentement au partage de la photo et de la position requis.');s.rate('citizen:'+uid,5,86400000);const photo=validatePhoto(d.photo),rid=id();s.run('INSERT INTO citizen_reports(id,user_id,created,zone,description,photo,lat,lon) VALUES(?,?,?,?,?,?,?,?)',rid,uid,Date.now(),word(d.zone,'Zone',100),paragraph(d.description,'Description',500),photo,number(d.lat,'Latitude',-90,90,false),number(d.lon,'Longitude',-180,180,false));require('./noc-store.cjs').importReport(s,uid,s.get('SELECT * FROM citizen_reports WHERE id=?',rid));return {id:rid,notice:'Signalement transmis au support. Vous serez prévenu de sa prise en charge.'};}
function realReports(s,user){const staff=['admin','supervisor','agent'].includes(operator.role(s,user.id));return {reports:staff?s.all('SELECT * FROM citizen_reports ORDER BY created DESC LIMIT 100'):s.all('SELECT * FROM citizen_reports WHERE user_id=? ORDER BY created DESC LIMIT 30',user.id),staff};}
function respondReal(s,user,d,{withinTransaction=false}={}){operator.requireOperator(s,user.id);insist(['received','reviewing','resolved'].includes(d.status),'Statut invalide.');const response=paragraph(d.response,'Réponse',1000);const execute=()=>{const row=s.get('SELECT * FROM citizen_reports WHERE id=?',String(d.id||''));insist(row,'Signalement introuvable.',404);if(row.status===d.status&&row.response===response)return {ok:true};const noc=require('./noc-store.cjs');noc.importReport(s,row.user_id,row);s.run('UPDATE citizen_reports SET status=?,response=? WHERE id=?',d.status,response,row.id);noc.syncLocalReport(s,{...row,status:d.status,response},user.id);s.event(null,user.id,'citizen.response',row.id);return {ok:true};};return withinTransaction?execute():s.transaction(execute);}
// Remplace le texte d'une réponse de Guardian par sa version rédigée (mêmes faits, même action).
// « La photo qui parle » : la lecture des voyants (Claude ou téléphone) est croisée avec les mesures, puis ajoutée à la conversation.
// La photo elle-même n'est jamais conservée.
function boxPhoto(s,uid,d,reading){return s.transaction(()=>{const st=get(s,uid);insist(st,'Démarrez votre démonstration.',409);insist(d.version===st.version,'Le parcours a été actualisé. Réessayez.',409);
 const snap={...snapshot(st),sharedIncident:sharedFault(s,uid)},r=boxReading.interpret(reading,snap);
 const dioula=st.messages.filter(m=>m.role==='user').at(-1)?.lang==='dioula',voice=dioula&&r.verdict?langues.voice(langues.voiceKey({verdict:r.verdict})):null;
 st.messages.push({id:id(),role:'user',text:'Voici une photo de ma box.',photo:true},{id:id(),role:'assistant',text:r.message,facts:r.facts,action:r.action,verdict:r.verdict,concord:r.concord,...(voice?{voice}:{})});st.messages=st.messages.slice(-30);
 audit(st,'photo.read',(reading.source==='claude'?'Lecture Guardian':'Lecture sur le téléphone')+' · '+(r.verdict||'à reprendre')+' · photo non conservée');st.version++;put(s,uid,st);return snapshotFor(s,uid,st);});}
function refine(s,uid,messageId,text){const st=get(s,uid);if(!st)return null;const m=st.messages.find(x=>x.id===messageId&&x.role==='assistant');if(!m)return snapshotFor(s,uid,st);m.text=text;put(s,uid,st);return snapshotFor(s,uid,st);}
module.exports={notify,openIncident,PLANS,applyNextPlan,nextMonth,prorata,upgradeQuote,monthPrice,upgradeCosts,intent,optical,migrate,seed,get,put,snapshot,snapshotFor,active,sharedFault,TRIP,localPhone,reportByCode,reportByBox,settleBox,STEPS,LABELS,refine,boxPhoto,requestOtp,verifyOtp,act,reportReal,realReports,respondReal};
