'use strict';
// Fibre Welcome (thème 1) : de la commande au premier surf. Le client commande son forfait, envoie deux photos
// (pièce d'identité et façade du logement), un conseiller Moov vérifie le dossier sous 24 h, le client choisit son
// rendez-vous, un technicien de sa commune installe, puis Guardian accueille le nouvel abonné dans son espace.
// Les droits sont vérifiés ici : un client ne voit que sa commande, seul un compte Moov vérifie ou fait avancer une installation.
const crypto=require('node:crypto');
const O=require('./operator-store.cjs');
const {insist}=require('./pilot-model.cjs');
const HOUR=3600000,DAY=24*HOUR,CHECK=24*HOUR,MAX_PHOTO=480000;
// Quatre étapes montrées au client (simplification du 7 décembre 2026) : il envoie tout en une fois (forfait, lieu, deux photos, jour souhaité),
// le conseiller valide et le rendez-vous se fixe tout seul au jour souhaité.
const STEPS=[['dossier','Demande'],['verification','Vérification'],['installation','Installation'],['bienvenue','Bienvenue']];
// Statut enregistré → étape affichée au client.
const STEP_OF={dossier:'dossier',a_corriger:'dossier',verification:'verification',rdv:'installation',planifie:'installation',en_route:'installation',installe:'bienvenue'};
const OPEN=['dossier','a_corriger','verification','rdv','planifie','en_route'];
const ZONE=require('./smart-offer.js').ZONE; // les communes de la carte, comme dans « Quel forfait pour moi ? »
// Technicien de la commune quand il y en a un, sinon l'équipe la plus proche.
const NEAR={Abobo:'Cocody',Adjamé:'Cocody',Attécoubé:'Yopougon',Plateau:'Marcory',Koumassi:'Marcory',Treichville:'Marcory','Port-Bouët':'Marcory','Grand-Bassam':'Marcory'};

function migrate(s){s.db.exec(`
 CREATE TABLE IF NOT EXISTS fibre_welcome(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,plan TEXT NOT NULL,commune TEXT NOT NULL,quartier TEXT NOT NULL,status TEXT NOT NULL,id_photo TEXT,home_photo TEXT,note TEXT,deadline INTEGER,slot INTEGER,tech TEXT,checked_by TEXT REFERENCES users(id),rating INTEGER,comment TEXT,events TEXT NOT NULL DEFAULT '[]',created INTEGER NOT NULL,updated INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS fibre_welcome_user ON fibre_welcome(user_id,created);
 `);
 // Heure de départ du technicien : le client suit son trajet sur la carte, comme pour une réparation.
 try{s.db.exec('ALTER TABLE fibre_welcome ADD COLUMN departed INTEGER');}catch{}
 // Jour souhaité par le client dès sa demande : le rendez-vous se fixe à ce jour quand le dossier est validé.
 try{s.db.exec('ALTER TABLE fibre_welcome ADD COLUMN wish INTEGER');}catch{}
 // Vérification des photos par Guardian : nombre de vérifications de la commande, où en est la dernière, et la photo qui le fait hésiter.
 for(const col of ['ai_checks INTEGER NOT NULL DEFAULT 0','ai_state TEXT','ai_photo TEXT'])try{s.db.exec('ALTER TABLE fibre_welcome ADD COLUMN '+col);}catch{}}

// Guardian vérifie les deux photos dès leur envoi (guardian-ai.checkDossier) : il accepte, redemande une photo, ou laisse le dossier
// à un conseiller au moindre doute. Il ne juge que la netteté et le cadrage, jamais si la pièce est vraie.
// ÉTEINT par défaut (décision du 7 décembre 2026 : un conseiller valide chaque dossier). Pour le rallumer : GUARDIAN_DOSSIER_AUTO=on, avec la clé de l'IA,
// et remettre dans « À propos de la démo » (demo.js) et « Mes données » (donnees-view.js, donnees.cjs) la phrase qui dit que Guardian lit ces deux photos. Au plus une vérification par envoi et 3 par commande.
const MAX_AI=3,VERIFY_MS=12000,PENDING_MS=30000;
// Phrases écrites à l'avance, choisies d'après le code du verdict : aucun texte de l'IA n'est montré au client.
const ASKS={id_floue:'La pièce d’identité est floue : reprenez-la à la lumière, bien à plat.',id_coupee:'La pièce d’identité est coupée : on doit voir les quatre coins.',
 id_pas_une_piece:'La première photo ne montre pas une pièce d’identité : prenez votre carte d’identité, votre passeport ou votre permis.',
 facade_absente:'On ne voit pas l’entrée du logement : reprenez la façade avec la porte.',facade_floue:'La photo de la façade est floue : reprenez-la de jour, sans bouger.'};
// Avis court pour l'équipe Moov seulement.
const ADVICE={pending:'Guardian regarde les photos. Vous pouvez aussi décider tout de suite.',doute:{id:'Guardian n’est pas sûr : regardez la pièce d’identité.',home:'Guardian n’est pas sûr : regardez la photo de la façade.',null:'Guardian n’est pas sûr : regardez les deux photos.'},
 indisponible:'Guardian n’a pas pu regarder ces photos : à vous de vérifier.',limit:'Guardian a déjà regardé ce dossier '+MAX_AI+' fois : à vous de décider.'};
const AI=()=>require('./guardian-ai.cjs');
// Le vérificateur se remplace pour les tests (aucun réseau) : setVerifier(fonction), puis setVerifier(null) pour revenir à Guardian.
let verifier=null,verifyMs=VERIFY_MS;const running=new Set();
function setVerifier(fn,{timeoutMs}={}){verifier=typeof fn==='function'?fn:null;verifyMs=verifier&&timeoutMs>0?timeoutMs:VERIFY_MS;}
const idle=()=>Promise.all([...running]);
function auto(s,uid){if(process.env.GUARDIAN_DOSSIER_AUTO!=='on')return false;
 // Le client a refusé les services d'IA dans « Mes données » : ses photos ne partent pas, un conseiller vérifie.
 try{if(!require('./donnees.cjs').iaAllowed(s,uid))return false;}catch{return false;}
 return !!verifier||AI().available();}
const quiet=message=>console.warn(message);
function launch(s,job){
 const check=verifier||((idp,home,ctx)=>AI().checkDossier(idp,home,ctx));let timer;
 const p=(async()=>{let v=null;
  try{v=await Promise.race([new Promise(done=>{timer=setTimeout(()=>done(null),verifyMs);}),Promise.resolve().then(()=>check(job.idp,job.home,{store:s,uid:job.uid,log:quiet}))]);}catch{v=null;}finally{clearTimeout(timer);}
  try{settle(s,job,v);}catch{quiet('Guardian : la vérification d’un dossier n’a pas pu être enregistrée, un conseiller décide.');}
 })();
 running.add(p);p.finally(()=>running.delete(p));}
// Le verdict arrive : on relit le dossier, et on n'agit que s'il attend toujours CE verdict (même envoi, mêmes photos, aucun conseiller passé entre-temps).
function settle(s,job,raw,now=Date.now()){return s.transaction(()=>{
 const row=s.get('SELECT * FROM fibre_welcome WHERE id=?',job.id);
 if(!row||row.user_id!==job.uid||row.status!=='verification'||row.ai_state!=='pending'||row.ai_checks!==job.n||row.id_photo!==job.idp||row.home_photo!==job.home)return false;
 const v=AI().dossierVerdict(raw);
 if(v.verdict==='ok'){
  accept(s,row,'Photos vérifiées par Guardian','ok',null,now);
 }else if(v.verdict==='redo'&&ASKS[v.reason]){
  s.run("UPDATE fibre_welcome SET status='a_corriger',note=?,id_photo=NULL,home_photo=NULL,ai_state='redo',ai_photo=?,events=?,updated=? WHERE id=?",ASKS[v.reason],v.photo,log(row,'Guardian demande une nouvelle photo',now),now,row.id);
  tell(s,row,'photo:'+now,'Une photo à refaire','Guardian vous demande : '+ASKS[v.reason],now);
 }else s.run('UPDATE fibre_welcome SET ai_state=?,ai_photo=?,events=?,updated=? WHERE id=?',v.reason==='doute'?'doute':'indisponible',v.verdict==='doubt'?v.photo:null,log(row,'Un conseiller Moov vérifie votre dossier sous 24 h',now),now,row.id);
 return true;
});}
function advice(row,now){if(row.status!=='verification')return '';const a=row.ai_state;
 if(a==='pending')return now-row.updated<PENDING_MS?ADVICE.pending:ADVICE.indisponible;
 if(a==='doute')return ADVICE.doute[row.ai_photo]||ADVICE.doute.null;
 return a==='indisponible'||a==='limit'?ADVICE[a]:'';}

const plans=()=>require('./journey-store.cjs').PLANS;
const text=(v,label,max)=>{insist(typeof v==='string'&&v.trim().length>=2&&v.trim().length<=max&&!/[\u0000-\u001f<>]/.test(v),label+' à préciser.');return v.trim();};
function photo(v){insist(typeof v==='string'&&v.length<MAX_PHOTO&&/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v),'Photo JPEG ou PNG de moins de 350 Ko requise.');return v;}
const shortName=name=>{const p=String(name||'').trim().split(/\s+/).filter(Boolean);return p.length?p[0]+(p[1]?' '+p[1][0].toUpperCase()+'.':''):'Client';};
function techFor(commune){const T=require('./noc-store.cjs').TECHS;const t=T.find(x=>x.zone===commune)||T.find(x=>x.zone===(NEAR[commune]||'Cocody'))||T[0];return {id:t.id,name:t.name,team:t.team,rating:t.rating,missions:t.missions,zone:t.zone,phone:t.phone,vehicle:t.vehicle};}
// Trajet de démonstration, le même que pour une réparation (noc-store.cjs) ; la carte du quartier de l'agence du technicien.
const TRIP=()=>require('./noc-store.cjs').TRIP_MS,MAP={Yopougon:'YOP-07',Cocody:'COC-03',Marcory:'MAR-02'};
function trip(row,now){if(row.status!=='en_route'||!row.departed)return null;const t=JSON.parse(row.tech||'{}'),full=require('./noc-store.cjs').TECHS.find(x=>x.id===t.id)||{},dur=TRIP();
 return {departedAt:row.departed,durationMs:dur,progress:Math.min(1,Math.max(0,(now-row.departed)/dur)),arrived:now-row.departed>=dur,segment:MAP[t.zone||full.zone]||'YOP-07',distanceKm:2,
  technician:t.name,team:t.team,phone:t.phone||full.phone||'',vehicle:t.vehicle||full.vehicle||'',rating:t.rating,missions:t.missions};}
// Trois jours ouvrés à partir de demain, matin ou après-midi.
function slots(now=Date.now()){const out=[],d=new Date(now);d.setHours(0,0,0,0);while(out.length<6){d.setDate(d.getDate()+1);if(d.getDay()===0)continue;out.push(d.getTime()+8*HOUR,d.getTime()+14*HOUR);}return out;}
const DAYF=new Intl.DateTimeFormat('fr-FR',{timeZone:'Africa/Abidjan',weekday:'long',day:'numeric',month:'long'});
const slotLabel=at=>DAYF.format(at)+(new Date(at).getHours()<12?', le matin':', l’après-midi');
function log(row,what,now){const e=JSON.parse(row.events||'[]');e.push({at:now,what});return JSON.stringify(e.slice(-30));}
const current=(s,uid)=>s.get('SELECT * FROM fibre_welcome WHERE user_id=? ORDER BY created DESC LIMIT 1',uid);

function view(row,now=Date.now()){
 if(!row)return null;const plan=plans().find(p=>p.id===row.plan)||plans()[1],step=STEP_OF[row.status]||'dossier';
 return {id:row.id,status:row.status,step,steps:STEPS.map(([id,label])=>({id,label})),plan,commune:row.commune,quartier:row.quartier,
  photos:{id:!!row.id_photo,home:!!row.home_photo},note:row.note||'',deadline:row.deadline,late:row.status==='verification'&&now>row.deadline,
  slot:row.slot,wish:row.wish||null,tech:row.tech?JSON.parse(row.tech):null,rating:row.rating,events:JSON.parse(row.events||'[]'),created:row.created,
  slots:row.status==='rdv'?slots(now):[],trip:trip(row,now),
  // auto : Guardian regarde les photos en ce moment. by : la dernière décision sur les photos vient de Guardian (et non d'un conseiller).
  auto:row.status==='verification'&&row.ai_state==='pending'&&now-row.updated<PENDING_MS,by:row.ai_state==='ok'||row.ai_state==='redo'?'guardian':''};
}

// Nouvel abonné dont la fibre n'est pas encore en service : son accueil ne montre que son installation (journey-store.snapshotFor).
function pending(s,uid){let row;try{row=current(s,uid);}catch{return false;}if(!row||row.status==='annule')return false;const st=require('./journey-store.cjs').get(s,uid);return !st||st.welcomeId!==row.id;}

// Côté client.
// La zone suit les communes ouvertes depuis par un responsable (eligibilite.cjs) ; « other » : où la fibre n'arrive pas encore.
const EL=()=>require('./eligibilite.cjs');
// guardian : les photos de ce client seront regardées par Guardian dès l'envoi (sinon, par un conseiller).
function state(s,uid,now=Date.now()){return {order:view(current(s,uid),now),slots:slots(now),guardian:auto(s,uid),plans:plans(),zone:EL().zone(s),other:EL().others(s),alerte:EL().state(s,uid,now).mine};}

function act(s,uid,d,now=Date.now()){let job=null;const result=s.transaction(()=>{
 insist(d&&typeof d.action==='string','Action manquante.');
 const row=current(s,uid),open=row&&OPEN.includes(row.status);
 if(d.action==='order'){
  insist(!open,'Vous avez déjà une installation en cours.',409);
  const plan=plans().find(p=>p.id===d.plan);insist(plan,'Choisissez un forfait.');
  insist(EL().covered(s,d.commune),'Cette commune n’est pas encore couverte par la fibre Moov.');
  const quartier=text(d.quartier,'Le quartier',80),id=crypto.randomUUID();
  s.run('INSERT INTO fibre_welcome(id,user_id,plan,commune,quartier,status,events,created,updated) VALUES(?,?,?,?,?,?,?,?,?)',id,uid,plan.id,d.commune,quartier,'dossier',JSON.stringify([{at:now,what:'Commande de la '+plan.name+' enregistrée'}]),now,now);
  return state(s,uid,now);
 }
 // Tout en une fois : forfait, lieu, deux photos et jour souhaité. Le dossier part directement en vérification.
 if(d.action==='demande'){
  insist(!open,'Vous avez déjà une installation en cours.',409);
  const plan=plans().find(p=>p.id===d.plan);insist(plan,'Choisissez un forfait.');
  insist(EL().covered(s,d.commune),'Cette commune n’est pas encore couverte par la fibre Moov.');
  const quartier=text(d.quartier,'Le quartier',80),idp=photo(d.idPhoto),home=photo(d.homePhoto);
  insist(slots(now).includes(d.at),'Choisissez le jour de votre installation.');
  const id=crypto.randomUUID(),go=auto(s,uid);
  s.run('INSERT INTO fibre_welcome(id,user_id,plan,commune,quartier,status,id_photo,home_photo,deadline,wish,ai_state,ai_checks,events,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,uid,plan.id,d.commune,quartier,'verification',idp,home,now+CHECK,d.at,go?'pending':null,go?1:0,
   JSON.stringify([{at:now,what:'Demande de la '+plan.name+' envoyée : '+(go?'Guardian regarde vos photos':'un conseiller la vérifie sous 24 h')}]),now,now);
  if(go)job={id,uid,idp,home,n:1};
  return state(s,uid,now);
 }
 insist(open||(row&&d.action==='rate'),'Aucune installation en cours.',409);
 if(d.action==='photos'){
  insist(['dossier','a_corriger'].includes(row.status),'Votre dossier est déjà envoyé.',409);
  const idp=photo(d.idPhoto),home=photo(d.homePhoto);
  // Guardian regarde les photos tout de suite, sans faire attendre la réponse. Après 3 vérifications, un conseiller décide.
  const n=row.ai_checks||0,guardian=auto(s,uid),go=guardian&&n<MAX_AI;
  s.run("UPDATE fibre_welcome SET id_photo=?,home_photo=?,note=NULL,status='verification',deadline=?,ai_state=?,ai_photo=NULL,ai_checks=?,events=?,updated=? WHERE id=?",idp,home,now+CHECK,go?'pending':guardian?'limit':null,go?n+1:n,log(row,go?'Dossier envoyé : Guardian regarde vos photos':'Dossier envoyé : un conseiller le vérifie sous 24 h',now),now,row.id);
  if(go)job={id:row.id,uid,idp,home,n:n+1};
 }else if(d.action==='slot'){
  insist(row.status==='rdv','Le rendez-vous se choisit après la vérification du dossier.',409);
  insist(slots(now).includes(d.at),'Choisissez un des créneaux proposés.');
  const tech=techFor(row.commune);
  s.run("UPDATE fibre_welcome SET slot=?,tech=?,status='planifie',events=?,updated=? WHERE id=?",d.at,JSON.stringify(tech),log(row,'Rendez-vous choisi, '+tech.name+' viendra installer la fibre',now),now,row.id);
  const name=s.get('SELECT name FROM users WHERE id=?',uid)?.name;
  tellTech(s,{...row,tech:JSON.stringify(tech)},'mission','Nouvelle installation fibre',shortName(name)+' · '+row.commune+', '+row.quartier+' · '+slotLabel(d.at)+'.');
 }else if(d.action==='cancel'){
  insist(['dossier','a_corriger','verification','rdv','planifie'].includes(row.status),'Le technicien est déjà en route : appelez Moov pour annuler.',409);
  s.run("UPDATE fibre_welcome SET status='annule',id_photo=NULL,home_photo=NULL,events=?,updated=? WHERE id=?",log(row,'Commande annulée',now),now,row.id);
 }else if(d.action==='rate'){
  insist(row.status==='installe'&&!row.rating,'Vous pourrez noter l’installation une fois la fibre posée.',409);
  insist(Number.isInteger(d.stars)&&d.stars>=1&&d.stars<=5,'Choisissez une note de 1 à 5.');
  const comment=typeof d.comment==='string'&&d.comment.trim()?text(d.comment,'Le commentaire',300):null;
  s.run('UPDATE fibre_welcome SET rating=?,comment=?,events=?,updated=? WHERE id=?',d.stars,comment,log(row,'Installation notée '+d.stars+'/5',now),now,row.id);
 }else insist(false,'Action inconnue.');
 return state(s,uid,now);
});
 if(job)launch(s,job);
 return result;}

// Le nouvel abonné ouvre son espace : Guardian démarre avec le forfait commandé.
// Un client inscrit avec son numéro a déjà un espace (forfait 100 Mb/s par défaut) : on y met le forfait commandé, une seule fois par installation.
function activate(s,uid){const J=require('./journey-store.cjs'),row=current(s,uid);insist(row&&row.status==='installe','Votre fibre n’est pas encore installée.',409);
 let st=J.get(s,uid)||J.seed();if(st.welcomeId===row.id)return st;
 const plan=plans().find(p=>p.id===row.plan);if(plan){st.plan={...plan};st.capacity=plan.mbps;}st.welcomeId=row.id;st.notifications=st.notifications||[];
 st.notifications.unshift({key:'welcome:'+row.id+':bienvenue',home:'home-1',at:Date.now(),title:'Bienvenue chez Moov',body:'Votre '+(plan?.name||'fibre')+' est installée. Guardian veille sur votre connexion jour et nuit.',read:false});
 st.notifications=st.notifications.slice(0,100);J.put(s,uid,st);
 return st;}

// Chaque étape décidée par Moov arrive aussi dans « Mes messages » du client (et sur son téléphone si les alertes sont activées, push.cjs).
function tell(s,row,step,title,body,now){const J=require('./journey-store.cjs'),st=J.get(s,row.user_id);
 if(!st){push(s,row.user_id,'welcome:'+row.id+':'+step,title,body,'./?section=bienvenue');return;}st.notifications=st.notifications||[];
 const key='welcome:'+row.id+':'+step;if(st.notifications.some(n=>n.key===key))return;
 st.notifications.unshift({key,home:'home-1',at:now,title,body,page:'bienvenue',read:false});st.notifications=st.notifications.slice(0,100);J.put(s,row.user_id,st);}

// Notification sur le téléphone (push.cjs), une seule fois par clé. Rien si les alertes ne sont pas activées.
function push(s,uid,key,title,body,url){try{if(!s.run('INSERT OR IGNORE INTO push_sent VALUES(?,?)','w|'+uid+'|'+key,Date.now()).changes)return;
 require('./push.cjs').toUser(s,uid,{title,body,tag:key,url}).catch(()=>{});}catch{}}
// Le technicien désigné est prévenu sur son téléphone (comptes terrain de noc-workspace.cjs).
function tellTech(s,row,key,title,body){const t=JSON.parse(row.tech||'null');if(!t)return;
 try{for(const f of s.all('SELECT user_id FROM noc_field_accounts WHERE technician_id=?',t.id))push(s,f.user_id,'welcome:'+row.id+':'+key,title,body,'./?portal=moov');}catch{}}

// Dossier accepté (par un conseiller ou par Guardian). Si le client a dit son jour dans sa demande et qu'il est encore à venir,
// le rendez-vous est fixé tout de suite et le technicien prévenu ; sinon le client choisit son jour.
function accept(s,row,by,ai,uid,now){
 const wish=row.wish&&row.wish>now?row.wish:null;
 if(!wish){
  s.run("UPDATE fibre_welcome SET status='rdv',id_photo=NULL,home_photo=NULL,ai_state=?,ai_photo=NULL,checked_by=?,events=?,updated=? WHERE id=?",ai,uid||row.checked_by||null,log(row,by+' : choisissez votre rendez-vous',now),now,row.id);
  tell(s,row,'rdv','Dossier validé','Votre dossier fibre est accepté. Choisissez maintenant le jour de votre installation.',now);return;}
 const tech=techFor(row.commune);
 s.run("UPDATE fibre_welcome SET status='planifie',slot=?,tech=?,id_photo=NULL,home_photo=NULL,ai_state=?,ai_photo=NULL,checked_by=?,events=?,updated=? WHERE id=?",wish,JSON.stringify(tech),ai,uid||row.checked_by||null,log(row,by+' : rendez-vous '+slotLabel(wish)+', '+tech.name+' viendra installer la fibre',now),now,row.id);
 tell(s,row,'planifie','Dossier validé, rendez-vous fixé','Votre dossier fibre est accepté. '+tech.name+' vient installer votre fibre '+slotLabel(wish)+'.',now);
 const name=s.get('SELECT name FROM users WHERE id=?',row.user_id)?.name;
 tellTech(s,{...row,tech:JSON.stringify(tech)},'mission','Nouvelle installation fibre',shortName(name)+' · '+row.commune+', '+row.quartier+' · '+slotLabel(wish)+'.');
}

// Côté équipe Moov : les dossiers à vérifier et les installations à suivre.
function list(s,uid,now=Date.now()){
 const role=O.requireOperator(s,uid);
 const rows=s.all("SELECT w.*,u.name FROM fibre_welcome w JOIN users u ON u.id=w.user_id WHERE w.status IN ('verification','a_corriger','rdv','planifie','en_route') OR (w.status='installe' AND w.updated>=?) ORDER BY CASE w.status WHEN 'verification' THEN 0 WHEN 'en_route' THEN 1 WHEN 'planifie' THEN 2 ELSE 3 END,w.updated DESC LIMIT 30",now-7*DAY);
 const items=rows.map(r=>({...view(r,now),slots:[],client:shortName(r.name),toCheckPhotos:r.status==='verification'&&!!r.id_photo&&!!r.home_photo,comment:r.comment||'',
  // Pour l'équipe seulement : dossier accepté par Guardian, ou son avis sur un dossier laissé au conseiller.
  guardian:{checked:r.ai_state==='ok'&&r.status!=='verification',advice:advice(r,now)}}));
 return {role,toCheck:items.filter(i=>i.status==='verification').length,items,asks:Object.values(ASKS)};
}
// Les deux photos d'un dossier à vérifier : envoyées seulement quand un conseiller ouvre ce dossier, pas à chaque actualisation de la liste (audit du 2026-12-06).
function photos(s,uid,id){O.requireOperator(s,uid);const r=s.get("SELECT id_photo,home_photo FROM fibre_welcome WHERE id=? AND status='verification'",String(id||''));insist(r&&r.id_photo&&r.home_photo,'Photos indisponibles.',404);return {id:r.id_photo,home:r.home_photo};}

function operate(s,uid,d,now=Date.now()){return s.transaction(()=>{
 O.requireOperator(s,uid);
 insist(d&&typeof d.id==='string'&&typeof d.action==='string','Action incomplète.');
 const row=s.get('SELECT * FROM fibre_welcome WHERE id=?',d.id);insist(row,'Installation introuvable.',404);
 const name=s.get('SELECT name FROM users WHERE id=?',uid)?.name||'Un conseiller';
 if(d.action==='validate'){
  insist(row.status==='verification','Ce dossier n’attend pas de vérification.',409);
  accept(s,row,'Dossier validé par '+shortName(name),null,uid,now);
 }else if(d.action==='ask'){
  insist(row.status==='verification','Ce dossier n’attend pas de vérification.',409);
  const note=text(d.note,'Ce qu’il faut refaire',200);
  s.run("UPDATE fibre_welcome SET status='a_corriger',note=?,id_photo=NULL,home_photo=NULL,ai_state=NULL,ai_photo=NULL,checked_by=?,events=?,updated=? WHERE id=?",note,uid,log(row,'Le conseiller demande une nouvelle photo',now),now,row.id);
  tell(s,row,'photo:'+now,'Une photo à refaire','Le conseiller vous demande : '+note,now);
 }else if(d.action==='depart'||d.action==='done')advance(s,row,d.action,now);
 else insist(false,'Action inconnue.');
 return list(s,uid,now);
});}

// Départ et fin d'installation : mêmes règles pour l'équipe Moov (au bureau) et pour le technicien (sur le terrain).
function advance(s,row,action,now){
 const t=JSON.parse(row.tech||'{}');
 if(action==='depart'){
  insist(row.status==='planifie','Le rendez-vous n’est pas encore fixé.',409);
  s.run("UPDATE fibre_welcome SET status='en_route',departed=?,events=?,updated=? WHERE id=?",now,log(row,t.name+' est en route vers chez vous',now),now,row.id);
  tell(s,row,'route','Votre technicien arrive',t.name+' est en route pour installer votre fibre. Suivez son trajet en direct dans l’application.',now);
 }else{
  insist(row.status==='en_route','Le technicien n’est pas encore parti.',409);
  // Les photos du dossier ne servent plus : elles sont effacées une fois la fibre posée.
  s.run("UPDATE fibre_welcome SET status='installe',id_photo=NULL,home_photo=NULL,events=?,updated=? WHERE id=?",log(row,'Fibre installée et testée par '+t.name+' : bienvenue chez Moov',now),now,row.id);
  tell(s,row,'installe','Votre fibre est installée','Bienvenue chez Moov ! Notez l’installation de '+String(t.name||'votre technicien').split(' ')[0]+' et commencez avec Guardian.',now);
 }
}

// Côté technicien : les installations qui lui sont confiées (compte terrain), et seulement celles-là.
function fieldOf(s,uid){const f=s.get('SELECT technician_id FROM noc_field_accounts WHERE user_id=?',uid);insist(f,'Réservé aux techniciens Moov.',403);return f.technician_id;}
// Audit des portails (11 décembre 2026) : le technicien peut joindre le client de son installation.
// Numéro connu seulement si le client a relié son WhatsApp (wa_accounts) ; sinon il le prévient dans ses messages.
function phoneOf(s,uid){try{const r=s.get('SELECT phone FROM wa_accounts WHERE user_id=?',uid);return r?'+'+String(r.phone).replace(/\D/g,''):null;}catch{return null;}}
function knocked(s,row){const st=require('./journey-store.cjs').get(s,row.user_id);return !!st?.notifications?.some(n=>n.key==='welcome:'+row.id+':devant');}
function missions(s,uid,now=Date.now()){
 const tid=fieldOf(s,uid);
 const rows=s.all("SELECT w.*,u.name FROM fibre_welcome w JOIN users u ON u.id=w.user_id WHERE json_extract(w.tech,'$.id')=? AND (w.status IN ('planifie','en_route') OR (w.status='installe' AND w.updated>=?)) ORDER BY CASE w.status WHEN 'en_route' THEN 0 WHEN 'planifie' THEN 1 ELSE 2 END,w.slot",tid,now-DAY);
 return {items:rows.map(r=>{const v=view(r,now);return {id:v.id,status:v.status,plan:v.plan,commune:v.commune,quartier:v.quartier,slot:v.slot,trip:v.trip,rating:v.rating,comment:r.comment||'',client:shortName(r.name),phone:phoneOf(s,r.user_id),told:knocked(s,r),events:v.events.slice(-4)};})};
}
function fieldAct(s,uid,d,now=Date.now()){return s.transaction(()=>{
 const tid=fieldOf(s,uid);
 insist(d&&typeof d.id==='string'&&['depart','done','devant'].includes(d.action),'Action incomplète.');
 const row=s.get('SELECT * FROM fibre_welcome WHERE id=?',d.id);
 insist(row&&JSON.parse(row.tech||'{}').id===tid,'Installation introuvable.',404);
 // Sur le terrain, « Installation terminée » se dit une fois arrivé chez le client.
 if(d.action==='done')insist(row.status!=='en_route'||!row.departed||now-row.departed>=TRIP(),'Vous n’êtes pas encore arrivé chez le client.',409);
 if(d.action==='devant'){insist(row.status==='en_route','Prévenez le client une fois en route vers chez lui.',409);const t=JSON.parse(row.tech||'{}');
  tell(s,row,'devant','Votre technicien est devant chez vous',(t.name||'Votre technicien')+' est arrivé. Ouvrez-lui, s’il vous plaît.',now);push(s,row.user_id,'welcome:'+row.id+':devant','Votre technicien est devant chez vous',(t.name||'Votre technicien')+' est arrivé. Ouvrez-lui, s’il vous plaît.','./?section=bienvenue');return missions(s,uid,now);}
 advance(s,row,d.action,now);
 return missions(s,uid,now);
});}

module.exports={migrate,setVerifier,idle,ASKS,MAX_AI,pending,photos,STEPS,ZONE,slots,techFor,view,state,act,activate,list,operate,missions,fieldAct};
