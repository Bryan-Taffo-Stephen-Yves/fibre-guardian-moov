'use strict';
// « Le jury vit la panne » : chaque membre du jury scanne un QR code et devient un abonné anonyme
// de Yopougon (segment YOP-07), avec un prénom et un numéro WhatsApp seulement s'il le veut. La régie (administrateur uniquement)
// déclenche les scènes avec les actions habituelles du NOC : mêmes validations, mêmes droits, rien n'est contourné.
// Réseau de démo (salle ouverte avec un nom de réseau) : le partage de connexion de l'équipe joue la box du quartier.
// Cinq pannes au choix (fibre coupée, vol de câble, chantier, courant coupé, réseau saturé), jouées sur sa copie
// (copie-wifi.cjs), et les inscrits ne sont prévenus qu'après la validation d'un responsable.
const crypto=require('node:crypto');
const {id,token,insist}=require('./pilot-model.cjs');
const O=require('./operator-store.cjs'),noc=require('./noc-store.cjs'),journey=require('./journey-store.cjs'),workspace=require('./noc-workspace.cjs'),CW=require('./copie-wifi.cjs');
const SEGMENT='YOP-07',ZONE='Yopougon · Niangon',TECH='koffi';
const ROOM_MS=4*3600000,MAX_JURORS=60,DEFAULT_SSID='MOOV-FIBRE-DEMO',COPY_MS=12*3600000;
// Pannes du réseau de démo : le scénario du NOC et la même panne rejouée sur la copie du Wi-Fi.
// Vol de câble et chantier coupent la fibre (une équipe part) ; courant coupé et réseau saturé se règlent sans déplacement.
// Réseau saturé : rien n'est coupé, les box restent en ligne mais tout le quartier est lent.
const FAULTS={
 fiber:{scenario:'fiber',copy:'fibre-coupee',cause:'FIBER_CUT_DISTRIBUTION'},
 theft:{scenario:'theft',copy:'fibre-coupee',cause:'CABLE_THEFT'},
 works:{scenario:'works',copy:'fibre-coupee',cause:'ROADWORK_CUT'},
 power:{scenario:'power',copy:'courant',cause:'POWER_OUTAGE'},
 congestion:{scenario:'congestion',copy:'quartier-charge',cause:'UPLINK_CONGESTION'}};
const faultOf=i=>Object.keys(FAULTS).find(k=>FAULTS[k].cause===i?.plan?.cause)||'fiber';
// Tant qu'un responsable n'a pas validé, les inscrits du réseau de démo ne voient rien : pas de fausse alerte.
// On regarde la validation elle-même (événement « plan.approved »), pas l'état du dossier : un dossier refusé ou clôturé
// sans validation reste invisible, et une nouvelle analyse après la validation ne cache pas une alerte déjà reçue.
const validated=i=>!!(i&&(i.events||[]).some(e=>e.kind==='plan.approved'));
// Inscrit d'un réseau de démo : rien avant la validation, et plus rien si le plan est refusé ensuite (fausse alerte levée).
const muted=(network,i)=>!!network&&(!validated(i)||i.status==='rejected');
// Les pannes que la régie sait jouer : la salle n'adopte jamais une autre panne (inondation, équipement central) suivie par l'équipe Moov.
// Salle classique : la coupure fibre seulement.
const DRIVABLE=network=>network?Object.values(FAULTS).map(f=>f.cause):['FIBER_CUT_DISTRIBUTION'];
// Ce qui est confirmé, dit d'après la vraie cause du plan (jamais « coupure fibre » par défaut). Toujours au féminin : « … confirmée ».
const CAUSE_LABEL={FIBER_CUT_DISTRIBUTION:'coupure fibre',CABLE_THEFT:'coupure par vol de câble',ROADWORK_CUT:'coupure par un chantier',POWER_OUTAGE:'coupure de courant',UPLINK_CONGESTION:'saturation du réseau'};
const what=i=>CAUSE_LABEL[i?.plan?.cause]||'panne « '+(i?.plan?.title||'à vérifier')+' »';
// Même diagnostic : même cause et même décision d'envoyer (ou non) une équipe.
const sameFault=(a,b)=>!!(a&&b)&&a.cause===b.cause&&(a.dispatch!==false)===(b.dispatch!==false);
// Pannes réglées sans déplacement : pourquoi personne ne part, et pourquoi il n'y a pas de réparation partielle.
const NO_TECH={POWER_OUTAGE:'Pas de technicien à envoyer : les box repartiront au retour du courant.',UPLINK_CONGESTION:'Pas de technicien à envoyer : rien n’est coupé, Moov ajoute de la capacité à distance.'};
const noTech=i=>NO_TECH[i?.plan?.cause]||'Pas de technicien à envoyer pour cette panne : Moov la règle à distance.';
const NO_PARTIAL={POWER_OUTAGE:'Pas de réparation partielle pour une coupure de courant : toutes les box repartent ensemble au retour du courant.',UPLINK_CONGESTION:'Pas de réparation partielle pour un réseau saturé : rien n’est coupé, le débit revient pour tout le quartier en même temps.'};
const noPartial=i=>NO_PARTIAL[i?.plan?.cause]||'Pas de réparation partielle pour cette panne : personne ne se déplace.';
// Lettres invisibles (remplissages coréens) : refusées, sinon un prénom vide s'afficherait sur le grand écran.
const BLANK_LETTERS=/[\u115F\u1160\u3164\uFFA0]/u;
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans O/0 ni I/1, faciles à confondre à l'oral.

function migrate(s){s.db.exec(`
 CREATE TABLE IF NOT EXISTS jury_rooms(id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,created_by TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL,closed INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS jury_members(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,room TEXT NOT NULL,number INTEGER NOT NULL,joined INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS jury_networks(room TEXT PRIMARY KEY,ssid TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS jury_alerts(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,incident_id TEXT NOT NULL,delivered INTEGER NOT NULL,seen INTEGER,PRIMARY KEY(user_id,incident_id));
 `);
 // Prénom facultatif, montré sur le grand écran de la régie (bases déjà créées : colonne ajoutée une fois).
 if(!s.all('PRAGMA table_info(jury_members)').some(c=>c.name==='first'))s.db.exec('ALTER TABLE jury_members ADD COLUMN first TEXT');
 // Numéro WhatsApp facultatif (quelques places, voir whatsappPlaces) : jamais montré, effacé à la fermeture de la salle.
 // wa_ok : le téléphone a répondu « OUI » (rien d'autre ne lui est envoyé avant). jury_wa_used : empreintes des numéros
 // qui ont déjà reçu un message, pour ne jamais dépasser les discussions gratuites (un « Stop » ne rend pas la place).
 const cols=s.all('PRAGMA table_info(jury_members)').map(c=>c.name);
 if(!cols.includes('whatsapp'))s.db.exec('ALTER TABLE jury_members ADD COLUMN whatsapp TEXT');
 if(!cols.includes('wa_ok'))s.db.exec('ALTER TABLE jury_members ADD COLUMN wa_ok INTEGER');
 s.db.exec('CREATE TABLE IF NOT EXISTS jury_wa_used(hash TEXT PRIMARY KEY,at INTEGER NOT NULL)');
 // Un numéro par inscrit dans une salle, même quand tout le monde scanne en même temps.
 try{s.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS jury_member_number ON jury_members(room,number)');}catch(_){/* ancienne base avec des doublons : le numéro reste attribué dans la transaction */}
}
function requireAdmin(s,uid){insist(O.role(s,uid)==='admin','Régie réservée à l’administrateur.',403);}
const openRoom=s=>s.get('SELECT * FROM jury_rooms WHERE closed=0 AND expires>? ORDER BY created DESC LIMIT 1',Date.now());
const code=()=>Array.from({length:6},()=>ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const networkOf=(s,roomId)=>roomId?s.get('SELECT ssid FROM jury_networks WHERE room=?',roomId)?.ssid||null:null;
// Nom du réseau : celui du partage de connexion (32 octets au plus, comme un vrai nom de Wi-Fi).
// Caractères de contrôle et caractères invisibles (sens d'écriture, espaces sans largeur) retirés.
function cleanSsid(v){const t=String(v??'').replace(/[\p{Cc}\p{Cf}]/gu,'').trim()||DEFAULT_SSID;insist(Buffer.byteLength(t)<=32,'Le nom du réseau est trop long : 32 caractères au plus (un accent compte double).');return t;}
// Prénom : des lettres (accents compris, deux au plus par lettre), un espace, un tiret ou une apostrophe.
// Jamais de chiffres : pas de numéro caché. 30 caractères visibles au plus.
const graphemes=t=>[...new Intl.Segmenter('fr',{granularity:'grapheme'}).segment(t)].length;
function cleanFirst(v){if(v==null)return null;insist(typeof v==='string','Prénom invalide.');const t=v.normalize('NFC').replace(/\s+/g,' ').trim();if(!t)return null;
 insist(graphemes(t)<=30&&!BLANK_LETTERS.test(t)&&/^\p{L}\p{M}{0,2}(?:[\p{L}'’ -]\p{M}{0,2})*$/u.test(t),'Votre prénom : des lettres seulement, 30 au plus.');return t;}
// Numéro WhatsApp : 10 chiffres en Côte d'Ivoire (07 07 12 34 56), ou un numéro international qui commence par + ou 00.
// Gardé au format de WhatsApp (225 puis les 10 chiffres), jamais affiché nulle part.
function cleanWhatsapp(v){if(v==null)return null;insist(typeof v==='string','Numéro WhatsApp invalide.');const t=v.replace(/[\s.()\-\u00a0]/g,'');if(!t)return null;
 const n=/^0\d{9}$/.test(t)?'225'+t:/^(?:\+|00)?225\d{10}$/.test(t)?t.replace(/^(?:\+|00)/,''):/^(?:\+|00)[1-9]\d{7,14}$/.test(t)?t.replace(/^(?:\+|00)/,''):null;
 // Un numéro ivoirien a toujours 10 chiffres après 225 (8 dans l'ancien format) : un chiffre en trop ou en moins est refusé.
 insist(n&&(!/^225/.test(n)||/^225(?:\d{8}|\d{10})$/.test(n)),'Votre numéro WhatsApp : 10 chiffres, par exemple 07 07 12 34 56.');return n;}

// La scène du jury : la dernière panne repérée par Guardian sur les mesures de Yopougon depuis l'ouverture de la salle,
// ou une coupure encore en cours qui l'a précédée (salle rouverte pendant une panne : la régie la reprend).
// Jamais le signalement d'un client. Une panne d'avant la salle n'est reprise que si la régie sait la jouer
// (fibre ; les cinq pannes du choix en réseau de démo) : une inondation suivie par l'équipe Moov reste à l'équipe Moov.
function sceneId(s,room,network){
 if(!room)return null;const causes=DRIVABLE(network);
 return s.get("SELECT id FROM noc_incidents WHERE mode='demo' AND source='telemetry' AND segment_id=? AND (created>=? OR (status NOT IN ('resolved','closed') AND (plan IS NULL OR json_extract(plan,'$.cause') IN ("+causes.map(()=>'?').join(',')+")))) ORDER BY created DESC,rowid DESC LIMIT 1",SEGMENT,room.created,...causes)?.id||null;
}
function at(events,kind){return (events||[]).filter(e=>e.kind===kind).map(e=>e.at).pop()||null;}
// Certificat de réparation : uniquement quand la supervision a vérifié le retour des mesures du segment.
function certificate(s,i){
 if(!i||i.status!=='resolved'||!i.restorationVerified)return null;
 const resolved=s.get("SELECT detail,at FROM noc_events WHERE incident_id=? AND kind='resolved' ORDER BY at DESC,rowid DESC LIMIT 1",i.id),detail=JSON.parse(resolved?.detail||'{}');
 const start=at(i.events,'detected')||i.created,end=resolved?.at||at(i.events,'resolved');
 return {reference:'FG-'+i.id.replace(/[^a-z0-9]/gi,'').slice(0,6).toUpperCase(),zone:ZONE,cause:i.cause||null,technician:i.technician?.name||null,team:i.technician?.team||null,
  detectedAt:start,arrivedAt:at(i.events,'on_site'),repairedAt:at(i.events,'verifying'),restoredAt:end,durationMin:end&&start?Math.max(1,Math.round((end-start)/60000)):null,
  online:Number.isFinite(detail.online)?detail.online:null,total:Number.isFinite(detail.total)?detail.total:null,verifiedBy:'Supervision Moov'};
}

// Rapport de preuves de la scène (recommandation de Codex, 2026-10-23) : chaque chiffre vient des événements
// réellement enregistrés pendant cette démonstration, rien n'est estimé. Les économies en francs restent sur la page Impact.
function report(s,i,room=null){
 if(!i)return null;
 const ev=i.events||[],when=k=>ev.find(e=>e.kind===k)?.at||null,last=k=>at(ev,k),detail=k=>{try{return JSON.parse(ev.filter(e=>e.kind===k).at(-1)?.detail||'{}');}catch{return {};}};
 const cut=s.get("SELECT at FROM noc_events WHERE kind='simulation' AND incident_id IS NULL AND at<=? AND json_extract(detail,'$.segment')=? ORDER BY at DESC,rowid DESC LIMIT 1",i.created,SEGMENT)?.at||null;
 const detected=when('detected')||i.created,approved=when('plan.approved'),departed=when('en_route'),arrived=when('on_site'),repaired=when('verifying'),restored=last('resolved');
 const sec=(a,b)=>a&&b&&b>=a?Math.round((b-a)/1000):null;
 const before=detail('detected'),after=detail('resolved');
 const notified=s.get("SELECT count(DISTINCT n.user_id) AS n,count(DISTINCT CASE WHEN n.read_at IS NOT NULL THEN n.user_id END) AS read FROM noc_notifications n JOIN noc_events e ON e.id=n.event_id WHERE e.incident_id=?",i.id);
 // Réseau saturé : rien n'est coupé, les box restent en ligne mais lentes.
 const slow=i.plan?.cause==='UPLINK_CONGESTION';
 const rows=[
  {key:'detection',label:(slow?'Saturation':'Coupure')+' → détection par Guardian',seconds:sec(cut,detected)},
  {key:'decision',label:'Détection → plan validé par un responsable',seconds:sec(detected,approved)},
  {key:'trajet',label:'Départ → arrivée du technicien',seconds:sec(departed,arrived)},
  {key:'intervention',label:'Arrivée → réparation déclarée',seconds:sec(arrived,repaired)},
  {key:'total',label:'Détection → '+(slow?'débit normal vérifié':'retour du service vérifié'),seconds:sec(detected,restored)}]
  // Coupure de courant ou réseau saturé : personne n'est envoyé, pas de trajet ni de réparation à chronométrer.
  .filter(r=>i.plan?.dispatch!==false||!['trajet','intervention'].includes(r.key));
 const restoredBoxes=Number.isFinite(after.online)&&Number.isFinite(before.online)?after.online-before.online:null;
 return {at:Date.now(),rows,slow,offline:Number.isFinite(before.online)?before.total-before.online:null,total:before.total??null,restored:restoredBoxes,
  // Box en ligne mesurées à la détection et à la vérification (ce que montre la régie pour un réseau saturé).
  online:Number.isFinite(before.online)?before.online:null,onlineAfter:Number.isFinite(after.online)?after.online:null,totalAfter:Number.isFinite(after.total)?after.total:null,
  notified:notified.n,read:notified.read,partial:ev.some(e=>e.kind==='guardian.hold'),verified:i.status==='resolved'&&!!i.restorationVerified,
  // Réseau de démo : l'alerte part à la validation ; sinon dès la détection.
  alert:room?alertStats(s,room,i,room.network?approved:detected):null,
  source:'Événements enregistrés pendant cette démonstration'};
}
// L'alerte sur les téléphones inscrits : reçue (la page l'a affichée), vue (la personne a touché « Suivre »),
// et les appels au service client. Appel évité = prévenu qui n'a pas demandé de conseiller.
// Une alerte compte seulement si elle est arrivée pendant la panne (jury_alerts n'est rempli que tant que le dossier est ouvert).
// Le délai « validation → alerte » ne prend que les inscrits déjà là au moment de la validation : un retardataire ne l'allonge pas.
function alertStats(s,room,i,from){
 const members=s.get('SELECT count(*) AS n FROM jury_members WHERE room=?',room.id).n;
 const a=s.get('SELECT count(*) AS delivered,count(a.seen) AS seen,max(CASE WHEN m.joined<=? THEN a.delivered END) AS last FROM jury_alerts a JOIN jury_members m ON m.user_id=a.user_id WHERE m.room=? AND a.incident_id=?',from||0,room.id,i.id);
 const calls=s.get("SELECT count(CASE WHEN c.outcome='called' THEN 1 END) AS called,count(CASE WHEN c.outcome<>'called' THEN 1 END) AS reassured FROM noc_calls c JOIN jury_members m ON m.user_id=c.user_id WHERE m.room=? AND c.incident_id=?",room.id,i.id);
 return {members,delivered:a.delivered,seen:a.seen,seconds:a.last&&from&&a.last>=from?Math.round((a.last-from)/1000):null,called:calls.called,reassured:calls.reassured,avoided:Math.max(0,a.delivered-calls.called)};
}

const RESTARTING='La démonstration redémarre. Réessayez dans quelques secondes.';
// whatsapp : nombre de places WhatsApp (0 si Guardian ne peut pas écrire sur WhatsApp : le champ est alors ignoré).
// resolve : écrit le numéro comme WhatsApp le connaît (ancien format ivoirien), avant qu'il entre dans la salle.
async function join(s,d,ip,{whatsapp:places=0,resolve=null}={}){
 s.rate('jury-join:'+ip,40,600000);
 insist(!s.juryResetting,RESTARTING,409);
 insist(d.consent===true,'Votre accord est nécessaire pour recevoir les alertes du quartier.');
 const first=cleanFirst(d.firstName);let phone=places>0?cleanWhatsapp(d.whatsapp):null;
 const room=s.get('SELECT * FROM jury_rooms WHERE code=?',String(d.code||'').trim().toUpperCase().slice(0,12));
 insist(room&&!room.closed&&room.expires>Date.now(),'Ce code n’est plus valable. Demandez le nouveau code à l’équipe.',404);
 const full=()=>insist(s.get('SELECT count(*) AS n FROM jury_members WHERE room=?',room.id).n<MAX_JURORS,'La salle du jury est complète.',409);full();
 if(phone&&resolve)phone=await resolve(phone);
 // Compte anonyme d'abonné : aucun rôle opérateur ; le prénom et le numéro WhatsApp seulement si la personne les a écrits.
 // Le numéro d'inscrit est donné dans la transaction : plusieurs personnes qui scannent ensemble ont chacune le leur.
 const {user}=await s.register({email:'jury-'+id()+'@guardian.invalid',name:first||'Membre du jury',password:token()});
 let number;
 try{s.transaction(()=>{
  // Pendant l'attente du compte, la démo a pu être remise à zéro ou la salle fermée : on relit tout ici.
  insist(!s.juryResetting,RESTARTING,409);
  insist(s.get('SELECT id FROM jury_rooms WHERE id=? AND closed=0 AND expires>?',room.id,Date.now()),'Ce code n’est plus valable. Demandez le nouveau code à l’équipe.',404);
  full();number=s.get('SELECT COALESCE(max(number),0)+1 AS n FROM jury_members WHERE room=?',room.id).n;
  if(phone){
   // Places d'abord, puis un message neutre si le numéro est déjà là : la réponse ne dit pas qui est inscrit.
   const known=!!s.get('SELECT 1 AS x FROM jury_wa_used WHERE hash=?',waHash(phone));
   insist(known||s.get('SELECT count(*) AS n FROM jury_wa_used').n<places,'Les places WhatsApp de la démonstration sont prises. Laissez ce champ vide : l’alerte arrivera sur cette page.',409);
   insist(!s.get('SELECT 1 AS x FROM jury_members m WHERE m.room=? AND '+SAME,room.id,phone,phone,phone),'Ce numéro WhatsApp ne peut pas être ajouté. Laissez ce champ vide : l’alerte arrivera sur cette page.',409);
   s.run('INSERT OR IGNORE INTO jury_wa_used VALUES(?,?)',waHash(phone),Date.now());
  }
  if(!first)s.run('UPDATE users SET name=? WHERE id=?','Membre du jury '+number,user.id);
  s.run('INSERT INTO jury_members(user_id,room,number,joined,first,whatsapp) VALUES(?,?,?,?,?,?)',user.id,room.id,number,Date.now(),first,phone);journey.put(s,user.id,journey.seed());noc.join(s,user.id,{segment:SEGMENT,consent:true});});}
 catch(e){s.run('DELETE FROM users WHERE id=?',user.id);throw e;}
 return {...user,name:first||'Membre du jury '+number};
}

function me(s,uid){
 const m=s.get('SELECT m.*,r.code,r.created AS room_created,r.expires,r.closed FROM jury_members m JOIN jury_rooms r ON r.id=m.room WHERE m.user_id=?',uid);insist(m,'Cet espace est réservé aux membres du jury.',404);
 const network=networkOf(s,m.room),sid=sceneId(s,{created:m.room_created},network),seg=s.get('SELECT online,total,alarm FROM noc_segments WHERE id=?',SEGMENT);
 let scene=sid?noc.client(s,uid).incidents.find(i=>i.id===sid)||null:null;
 const plan=sid?s.get('SELECT plan,created FROM noc_incidents WHERE id=?',sid):null;
 // Réseau de démo : la panne existe déjà pour Moov, mais l'abonné ne reçoit rien avant la validation d'un responsable
 // (ni après un refus du plan : un retardataire ne reçoit pas l'alarme d'une fausse alerte).
 if(scene&&muted(network,scene))scene=null;
 // Alerte reçue : seulement pendant la panne (un certificat vu après coup n'est pas une alerte reçue).
 if(scene&&!scene.terminal)s.run('INSERT OR IGNORE INTO jury_alerts(user_id,incident_id,delivered) VALUES(?,?,?)',uid,scene.id,Date.now());
 // Sans alerte validée, les chiffres du quartier ne s'affichent que s'ils sont normaux : rien ne laisse deviner une panne non confirmée.
 const calm=seg.alarm==='NONE'&&seg.online>=seg.total,showSegment=!network||!!scene||calm;
 return {number:m.number,first:m.first||null,whatsapp:m.whatsapp?(m.wa_ok?'on':'pending'):null,zone:ZONE,network,joined:m.joined,room:{open:!m.closed&&m.expires>Date.now()},segment:showSegment?{online:seg.online,total:seg.total,alarm:seg.alarm}:null,
  scene:scene?{...scene,created:plan.created,cause:plan.plan?JSON.parse(plan.plan).cause:null,certificate:certificate(s,scene)}:null};
}
// « Suivre l'intervention » : la personne a vu l'alerte. Ses notifications du quartier passent en lues.
function seen(s,uid,d){
 const m=s.get('SELECT user_id FROM jury_members WHERE user_id=?',uid);insist(m,'Cet espace est réservé aux membres du jury.',404);
 insist(typeof d?.id==='string'&&d.id.length<=100,'Alerte inconnue.');
 const row=s.get('SELECT seen FROM jury_alerts WHERE user_id=? AND incident_id=?',uid,d.id);insist(row,'Alerte inconnue.',404);
 s.run('UPDATE jury_alerts SET seen=COALESCE(seen,?) WHERE user_id=? AND incident_id=?',Date.now(),uid,d.id);
 noc.readNotifications(s,uid,{all:true});
 return {ok:true};
}

// Le serveur vocal suit la même règle que l'app : un inscrit du réseau de démo n'entend parler d'une panne qu'après la validation.
function hidden(s,uid,i){
 if(!s.get("SELECT name FROM sqlite_master WHERE type='table' AND name='jury_networks'"))return false;
 const m=s.get('SELECT n.ssid FROM jury_members m JOIN jury_networks n ON n.room=m.room WHERE m.user_id=?',uid);
 return muted(m?.ssid||null,i);
}

// La copie du réseau de démo : uniquement une copie faite depuis le compte de la régie (jamais celle d'un client, même si
// son Wi-Fi porte le même nom), mesurée, pas en données mobiles, et soit faite depuis l'ouverture du réseau de démo,
// soit dont le Wi-Fi porte son nom. La plus récente gagne (« Refaire la copie »).
function copyFor(s,uid,room,ssid){
 const want=ssid.trim().toLowerCase(),opened=s.get('SELECT created FROM jury_networks WHERE room=?',room.id)?.created||room.created;
 for(const r of s.all('SELECT id,created FROM wifi_copies WHERE user_id IN (?,?) AND created>=? ORDER BY created DESC LIMIT 20',room.created_by,uid,Date.now()-COPY_MS)){
  const c=CW.detail(s,uid,r.id).copy;
  if(!c.measured||c.network==='cellular')continue;
  if(r.created>=opened||String(c.wifi?.ssid||'').trim().toLowerCase()===want)return c;
 }
 return null;
}
const slim=d=>({id:d.id,kind:d.kind,label:d.label,state:d.state||null,stateLabel:d.stateLabel||null,played:!!d.played,added:!!d.added});
const GATEWAY=d=>d.kind==='box'||d.kind==='partage';
// Sans panne : les appareils de la copie tels qu'ils étaient (le téléphone qui partage sa connexion joue la box).
function calm(copy){
 const list=copy.devices.length?copy.devices:[{id:'la-box',kind:'box',label:'Box Wi-Fi'},{id:'cet-appareil',kind:'self',label:'Appareil du test'}];
 return list.map(d=>GATEWAY(d)?{...d,label:d.kind==='partage'?'Box Wi-Fi':d.label,played:d.kind==='partage'||!copy.devices.length,state:'box',stateLabel:CW.STATES.box}:{...d,state:'ok',stateLabel:CW.STATES.ok}).map(slim);
}
function networkView(s,uid,room,ssid,scene){
 const d=copyFor(s,uid,room,ssid);if(!d)return {ssid,copy:null,twin:null};
 const c=d,active=scene&&!['resolved','closed','rejected'].includes(scene.status);
 const copy={id:d.id,label:d.label,created:d.created,network:d.networkLabel,pc:d.pc,downloadMbps:d.metrics.downloadMbps,latencyMs:d.metrics.latencyMs,connected:d.connected,devices:calm(d)};
 if(!active)return {ssid,copy,twin:null};
 const t=CW.teamSimulate(s,uid,{id:c.id,scenario:FAULTS[faultOf(scene)].copy});
 return {ssid,copy,twin:{fault:faultOf(scene),label:t.label,text:t.text,note:t.note,devices:t.devices.map(slim),summary:t.summary}};
}
// L'étape suivante de la régie. Réseau de démo : un responsable valide avant toute alerte ; courant coupé ou réseau saturé : pas de technicien.
function nextOf(i,network){
 const st=i?.status;
 if(!i||['resolved','closed','rejected'].includes(st))return 'cut';
 if(network&&['reported','proposed'].includes(st))return 'validate';
 if(st==='approved'&&i.plan?.dispatch===false)return 'repair';
 if(['reported','proposed','approved','dispatched'].includes(st))return 'send';
 return st==='en_route'?'arrive':'repair';
}

function status(s,uid,origin){
 requireAdmin(s,uid);
 const room=openRoom(s),network=room?networkOf(s,room.id):null,sid=sceneId(s,room,network),scene=sid?noc.overview(s,uid).incidents.find(i=>i.id===sid):null;
 const jurors=room?s.get('SELECT count(*) AS n FROM jury_members WHERE room=?',room.id).n:0;
 const ratings=sid?s.get('SELECT count(*) AS n,avg(f.rating) AS avg FROM noc_feedback f JOIN jury_members m ON m.user_id=f.user_id WHERE f.incident_id=?',sid):{n:0,avg:null};
 const st=scene?.status,step=nextOf(scene,network);
 const seg=s.get('SELECT online,total,alarm FROM noc_segments WHERE id=?',SEGMENT);
 // Les inscrits, pour le grand écran : prénom (ou numéro), alerte reçue, alerte vue. Jamais d'adresse ni de numéro de téléphone.
 // « whatsapp » dit seulement si la personne reçoit l'alerte sur WhatsApp (numéro confirmé), jamais lequel.
 const members=room?s.all('SELECT m.number,m.first,(m.whatsapp IS NOT NULL AND m.wa_ok IS NOT NULL) AS wa,a.delivered,a.seen FROM jury_members m LEFT JOIN jury_alerts a ON a.user_id=m.user_id AND a.incident_id=? WHERE m.room=? ORDER BY m.number LIMIT ?',sid||'',room.id,MAX_JURORS)
  .map(r=>({number:r.number,name:r.first||null,whatsapp:!!r.wa,delivered:r.delivered||null,seen:r.seen||null})):[];
 return {room:room?{code:room.code,url:origin+'/codex/?jury='+room.code,expires:room.expires,created:room.created,jurors,network}:null,
  members,network:network?networkView(s,uid,room,network,scene):null,
  report:scene?report(s,scene,{...room,network}):null,
  scene:scene?{id:scene.id,status:st,cause:scene.plan?.cause||null,dispatch:scene.plan?scene.plan.dispatch!==false:true,hold:scene.hold||null,created:scene.created,technician:scene.technician,position:scene.position,events:scene.events.map(e=>({kind:e.kind,text:e.public_text,at:e.at}))}:null,
  next:room?step:'open',auto:autoView(s),segment:{id:SEGMENT,zone:ZONE,...seg},ratings:{count:ratings.n,average:ratings.avg==null?null:Math.round(ratings.avg*10)/10}};
}

// Une étape de la scène = une suite d'actions NOC habituelles, faites avec les droits de l'administrateur connecté.
function step(s,uid,d,origin){
 requireAdmin(s,uid);
 insist(['open','close','cut','validate','send','arrive','repair','partial','auto','autostop'].includes(d.type),'Étape inconnue.');
 if(d.type==='auto')return autoStart(s,uid,d,origin);
 if(d.type==='autostop'){s.juryAuto=null;return status(s,uid,origin);}
 if(d.type==='open'){
  // Avec un nom de réseau (la régie l'envoie toujours) : réseau de démo, validation d'un responsable avant l'alerte.
  const ssid=typeof d.ssid==='string'?cleanSsid(d.ssid):null;
  s.transaction(()=>{s.run('UPDATE jury_rooms SET closed=1 WHERE closed=0');const rid=id(),now=Date.now();s.run('INSERT INTO jury_rooms VALUES(?,?,?,?,?,0)',rid,code(),uid,now,now+ROOM_MS);if(ssid)s.run('INSERT INTO jury_networks VALUES(?,?,?)',rid,ssid,now);forget(s);});
  return status(s,uid,origin);}
 const room=openRoom(s);insist(room,'Ouvrez d’abord la salle du jury.',409);
 if(d.type==='close'){s.juryAuto=null;s.transaction(()=>{s.run('UPDATE jury_rooms SET closed=1 WHERE id=?',room.id);forget(s);});return status(s,uid,origin);}
 const network=networkOf(s,room.id),where=network?'sur le réseau '+network:'à Niangon';
 const current=()=>{const sid=sceneId(s,room,network);return sid?noc.overview(s,uid).incidents.find(i=>i.id===sid):null;};
 // inTx : l'action fait partie d'une suite « tout ou rien » (validation, affectation, départ).
 const act=(type,extra={},inTx=false)=>{const i=current();noc.operate(s,uid,{type,id:i.id,version:i.version,...extra},{withinTransaction:inTx});return current();};
 const sample=()=>s.get('SELECT sample_at FROM noc_segments WHERE id=?',SEGMENT).sample_at;
 const outdated=i=>!i.plan||i.plan.expiresAt<=Date.now()+60000||i.plan.segmentSample!==sample()||Date.now()-sample()>120000;
 let i=current();
 // Mesures trop anciennes ou plan dépassé : nouvelle collecte puis nouvelle analyse, comme le demande le NOC.
 // La nouvelle collecte renvoie les mêmes mesures que la dernière panne jouée (jamais une autre panne).
 const refresh=()=>{
  if(Date.now()-sample()>120000){const last=s.get("SELECT json_extract(detail,'$.scenario') AS sc FROM noc_events WHERE kind='simulation' AND incident_id IS NULL AND json_extract(detail,'$.segment')=? ORDER BY at DESC,rowid DESC LIMIT 1",SEGMENT)?.sc;
   noc.operate(s,uid,{type:'simulate',segment:SEGMENT,scenario:last||FAULTS[faultOf(i)].scenario});i=current();}
  if(!i.plan||i.plan.expiresAt<=Date.now()+60000||i.plan.segmentSample!==sample())i=act('analyze');
 };
 // Guardian a changé d'avis pendant la nouvelle analyse : la régie ne valide pas à l'aveugle un autre diagnostic.
 const changed=again=>'Guardian a revu son diagnostic : '+what(i)+'. '+again;
 if(d.type==='cut'){
  // Réseau de démo : l'une des cinq pannes du choix. Salle classique : la coupure fibre habituelle.
  insist(d.fault==null||(typeof d.fault==='string'&&Object.hasOwn(FAULTS,d.fault)),'Panne inconnue.');
  const fault=network&&d.fault?d.fault:'fiber';
  insist(!i||i.terminal||i.status==='rejected','Une coupure est déjà en cours '+where+'.',409);
  // Plan refusé par un responsable (fausse alerte) : le quartier revient à la normale et le dossier est clôturé sans déplacement.
  if(i?.status==='rejected')noc.operate(s,uid,{type:'simulate',segment:SEGMENT,scenario:'normal'});
  insist(!s.get("SELECT id FROM noc_incidents WHERE segment_id=? AND source='telemetry' AND status NOT IN ('resolved','closed')",SEGMENT),i&&!i.terminal?'Une coupure est déjà en cours '+where+'.':'Une autre panne est déjà suivie par l’équipe Moov sur ce quartier. Attendez sa clôture ou remettez la démonstration à zéro.',409);
  noc.operate(s,uid,{type:'simulate',segment:SEGMENT,scenario:FAULTS[fault].scenario});
  insist(current(),'La coupure n’a pas été détectée. Vérifiez que la supervision n’est pas suspendue.',409);
 }else if(d.type==='validate'){
  // Un responsable confirme le diagnostic de Guardian : c'est à ce moment que les téléphones inscrits sont prévenus.
  insist(network,'Cette salle n’a pas de réseau de démo : utilisez « Envoyer le technicien ».',409);
  insist(i&&!i.terminal&&['reported','proposed','approved'].includes(i.status),'Aucune panne à valider pour le moment.',409);
  if(i.status!=='approved'){const before=i.plan;refresh();
   insist(!before||sameFault(before,i.plan),changed('Relisez le nouveau plan, puis validez de nouveau.'),409);
   i=act('approve',{note:'Validé par un responsable depuis la régie : '+what(i)+' confirmée sur le réseau '+network+'.'});}
 }else if(d.type==='send'){
  insist(i&&['proposed','approved','dispatched'].includes(i.status),'Aucune coupure à traiter pour le moment.',409);
  insist(!network||i.status!=='proposed','Un responsable doit d’abord valider la panne.',409);
  insist(i.plan?.dispatch!==false,noTech(i),409);
  // Validée depuis un moment (le jury lisait l'alerte) : plan ou mesures dépassés, Guardian réactualise d'abord.
  const before=i.status==='approved'&&!i.technician?i.plan:null;
  if(i.status==='proposed'||(before&&outdated(i)))refresh();
  if(i.status==='proposed'){
   // Diagnostic différent de celui qui a été validé : un responsable doit relire le nouveau plan.
   insist(!before||sameFault(before,i.plan),changed(network?'Validez ce nouveau plan avant le départ de l’équipe.':'Relisez le nouveau plan, puis touchez de nouveau « Envoyer le technicien ».'),409);
   insist(i.plan?.dispatch!==false,noTech(i),409);
  }
  // Validation, affectation et départ : tout ou rien. Si une étape est refusée, rien n'est enregistré.
  s.transaction(()=>{
   if(i.status==='proposed')i=act('approve',{note:before?'Plan actualisé avant le départ de l’équipe : même diagnostic ('+what(i)+'), validation confirmée depuis la régie.':'Validé depuis la régie : '+what(i)+' confirmée à Niangon.'},true);
   if(i.status==='approved'){const free=noc.overview(s,uid).technicians.filter(t=>!t.busy),t=free.find(t=>t.id===TECH)||free.find(t=>t.zone==='Yopougon')||free[0];insist(t,'Toutes les équipes sont déjà en intervention.',409);i=act('dispatch',{technician:t.id,safety:true},true);}
   if(i.status==='dispatched')i=act('advance',{},true);
  });
 }else if(d.type==='arrive'){
  // Le trajet dure 30 s puis le technicien arrive tout seul : un clic tardif ne fait rien de plus.
  if(i&&['on_site','verifying'].includes(i.status))return status(s,uid,origin);
  insist(i&&i.status==='en_route','Le technicien n’est pas en route.',409);act('advance');
 }else if(d.type==='repair'&&i&&i.status==='approved'&&i.plan?.dispatch===false){
  // Courant coupé validé : le courant revient, les box se reconnectent seules. Réseau saturé validé : Moov ajoute de la capacité,
  // le débit revient. Dans les deux cas, les mesures redeviennent normales et la supervision vérifie avant de clôturer.
  noc.operate(s,uid,{type:'simulate',segment:SEGMENT,scenario:'normal'});
  act('verify');
 }else{
  insist(!(d.type==='partial'&&i?.plan?.dispatch===false),noPartial(i),409);
  insist(i&&['on_site','verifying'].includes(i.status),'Le technicien doit être sur place avant la réparation.',409);
  // Les consignes de la checklist terrain sont cochées par l'administrateur, comme dans l'espace Moov.
  const repaired=()=>{const key='incident:'+i.id;for(const c of s.all('SELECT id FROM noc_checklist WHERE case_key=? AND done=0',key)){const w=workspace.overview(s,uid).queue.find(r=>r.key===key);workspace.action(s,uid,{key,type:'check',itemId:c.id,done:true,version:w.version,sourceVersion:w.sourceVersion});}return act('advance');};
  if(d.type==='partial'){
   // Variante du jury : la réparation principale est faite mais 4 foyers restent coupés. Guardian doit refuser la clôture.
   insist(!i.hold,'La réparation partielle est déjà en cours : lancez le contrôle ciblé.',409);
   if(i.status==='on_site')i=repaired();
   noc.operate(s,uid,{type:'simulate',segment:SEGMENT,scenario:'partial',remaining:4});
   return status(s,uid,origin);
  }
  // Après une réparation partielle : contrôle ciblé demandé au technicien, puis nouvelle réparation déclarée.
  if(i.status==='verifying'&&i.hold)i=act('followup');
  if(i.status==='on_site')i=repaired();
  // Le segment réparé renvoie des mesures normales, puis la supervision vérifie avant de clôturer.
  noc.operate(s,uid,{type:'simulate',segment:SEGMENT,scenario:'normal'});
  act('verify');
 }
 return status(s,uid,origin);
}

// Tout remettre à zéro : la démo repart de son état initial, mais les membres du jury restent connectés
// et la personne à la régie aussi. Ses droits sont revérifiés après la remise à zéro.
async function reset(s,uid,options={}){
 requireAdmin(s,uid);s.rate('regie-reset',20,600000);
 insist(!s.juryResetting,'Remise à zéro déjà en cours.',409);
 // Pendant la remise à zéro, personne ne peut s'inscrire : un nouvel inscrit prendrait le numéro d'un inscrit gardé.
 s.juryResetting=true;s.juryAuto=null;
 try{return await resetRoom(s,uid,options);}finally{s.juryResetting=false;}
}
async function resetRoom(s,uid,options){
 const self=s.get('SELECT * FROM users WHERE id=?',uid),demo=require('./seed-demo.cjs'),demoEmails=Object.values(demo.DEMO).map(a=>a.email);
 const keepSelf=!demoEmails.includes(self.email);
 const rows=(sql,...p)=>s.all(sql,...p);
 // Le réseau de démo et la copie de son Wi-Fi restent : la scène se rejoue sur le même réseau.
 const room=openRoom(s),ssid=room?networkOf(s,room.id):null,copy=ssid?copyFor(s,uid,room,ssid):null;
 const kept={
  jury_networks:room?rows('SELECT * FROM jury_networks WHERE room=?',room.id):[],
  wifi_copies:copy?rows('SELECT * FROM wifi_copies WHERE id=?',copy.id):[],
  jury_rooms:rows('SELECT * FROM jury_rooms WHERE closed=0 AND expires>?',Date.now()),
  // Seuls les inscrits de la salle encore ouverte restent : ceux des salles fermées (et leur prénom) sont effacés.
  users:rows('SELECT u.* FROM users u JOIN jury_members m ON m.user_id=u.id JOIN jury_rooms r ON r.id=m.room WHERE r.closed=0 AND r.expires>?',Date.now()).concat(keepSelf?[self]:[]),
  sessions:rows('SELECT s.* FROM sessions s JOIN jury_members m ON m.user_id=s.user_id JOIN jury_rooms r ON r.id=m.room WHERE r.closed=0 AND r.expires>?',Date.now()),
  jury_members:rows('SELECT m.* FROM jury_members m JOIN jury_rooms r ON r.id=m.room WHERE r.closed=0 AND r.expires>?',Date.now()),
  operator_grants:keepSelf?rows('SELECT * FROM operator_grants WHERE user_id=?',uid):[]
 };
 const result=await demo.resetDemo(s,options);
 const insert=(table,list)=>{for(const r of list){const cols=Object.keys(r);s.run('INSERT OR IGNORE INTO "'+table+'"('+cols.map(c=>'"'+c+'"').join(',')+') VALUES('+cols.map(()=>'?').join(',')+')',...cols.map(c=>r[c]));}};
 s.transaction(()=>{
  for(const t of ['users','operator_grants','sessions','jury_rooms','jury_networks','wifi_copies'])insert(t,kept[t]);
  // Chaque inscrit gardé retrouve sa place ; si son numéro est pris malgré tout, il reçoit le suivant (jamais effacé en silence).
  for(const m of kept.jury_members){
   if(s.get('SELECT 1 AS x FROM jury_members WHERE user_id=?',m.user_id))continue;
   const taken=s.get('SELECT 1 AS x FROM jury_members WHERE room=? AND number=?',m.room,m.number),number=taken?s.get('SELECT COALESCE(max(number),0)+1 AS n FROM jury_members WHERE room=?',m.room).n:m.number;
   insert('jury_members',[{...m,number}]);
   if(taken&&!m.first)s.run('UPDATE users SET name=? WHERE id=?','Membre du jury '+number,m.user_id);
  }
  const rooms=new Set(kept.jury_rooms.map(r=>r.id));s.run('DELETE FROM jury_members WHERE room NOT IN ('+(rooms.size?[...rooms].map(()=>'?').join(','):"''")+')',...rooms);
  // Les rooms gardées repartent de zéro : la nouvelle scène commence maintenant.
  s.run('UPDATE jury_rooms SET created=?',Date.now());
  for(const m of s.all('SELECT user_id FROM jury_members')){journey.put(s,m.user_id,journey.seed());noc.join(s,m.user_id,{segment:SEGMENT,consent:true});}
 });
 const admin=s.get('SELECT id,email,name FROM users WHERE email=?',self.email);
 insist(admin&&O.role(s,admin.id)==='admin','Démo remise à zéro. Reconnectez-vous à la régie.',401);
 return {seeded:result.seeded,user:admin};
}

// ——— Démo automatique ———
// La régie lance la scène une fois : elle s'enchaîne seule, avec les mêmes étapes (et les mêmes contrôles) que les boutons.
// Panne, validation par un responsable, technicien envoyé, arrivée, réparation vérifiée. En boucle : une autre panne
// repart après une pause, pour ceux qui entrent dans la salle plus tard. Gardée en mémoire : un redémarrage du site l'arrête.
// Attente avant chaque étape (ms), comptée depuis que la scène est arrivée à cette étape.
const AUTO_WAIT={cut:45000,validate:12000,send:12000,arrive:40000,repair:20000};
// Ordre des pannes en boucle (réseau de démo) : on alterne avec et sans technicien.
const AUTO_ROTATION=['fiber','power','theft','congestion','works'];
const AUTO_LABEL={cut:'Nouvelle panne',validate:'Validation par un responsable',send:'Départ du technicien',arrive:'Arrivée du technicien',repair:'Réparation et vérification'};
function autoStart(s,uid,d,origin){
 const room=openRoom(s);insist(room,'Ouvrez d’abord la salle du jury.',409);
 insist(d.fault==null||(typeof d.fault==='string'&&Object.hasOwn(FAULTS,d.fault)),'Panne inconnue.');
 // since=0 : la première étape part tout de suite (une panne déjà en cours est reprise là où elle en est).
 s.juryAuto={uid,room:room.id,loop:d.loop===true,fault:d.fault||'fiber',round:0,next:null,since:0,started:Date.now(),error:null,done:null};
 autoTick(s,origin);return status(s,uid,origin);
}
// Un passage (toutes les 3 secondes, pilot-server.cjs) : fait l'étape suivante quand son attente est passée.
function autoTick(s,origin=''){
 const a=s.juryAuto;if(!a||a.done||a.error||s.juryResetting||s.demoSeeding)return null;
 const room=openRoom(s);if(!room||room.id!==a.room){s.juryAuto=null;return null;}
 try{
  const network=networkOf(s,room.id),sid=sceneId(s,room,network),scene=sid?noc.overview(s,a.uid).incidents.find(i=>i.id===sid):null,next=nextOf(scene,network),now=Date.now();
  // Scène terminée : sans boucle, la démonstration s'arrête là (le jury note l'intervention).
  if(next==='cut'&&a.round>0&&!a.loop){a.done=now;return a;}
  if(next!==a.next){a.next=next;a.since=a.since===0&&next==='cut'?0:now;}
  if(now-a.since<(AUTO_WAIT[next]||15000))return a;
  const fault=a.loop?AUTO_ROTATION[(AUTO_ROTATION.indexOf(a.fault)+a.round)%AUTO_ROTATION.length]:a.fault;
  step(s,a.uid,next==='cut'?{type:'cut',fault:network?fault:undefined}:{type:next},origin);
  if(next==='cut')a.round++;
  // L'attente de l'étape suivante compte à partir de maintenant.
  const after=sceneId(s,room,network);a.next=nextOf(after?noc.overview(s,a.uid).incidents.find(i=>i.id===after):null,network);a.since=now;
 }catch(e){a.error=e.message||'La démonstration automatique s’est arrêtée.';}
 return a;
}
function autoView(s){
 const a=s.juryAuto;if(!a)return null;
 return {on:!a.done&&!a.error,loop:a.loop,round:a.round,next:a.next,label:AUTO_LABEL[a.next]||null,at:a.next?(a.since||Date.now())+(AUTO_WAIT[a.next]||15000):null,done:a.done,error:a.error};
}
// Alertes du téléphone (push.cjs) pour un membre du jury : seulement tant que sa salle est ouverte, et dans un réseau de démo
// seulement après la validation d'un responsable (même règle que sa page). null : ce compte n'est pas un membre du jury.
function pushFor(s,uid,i){
 let m;try{m=s.get('SELECT m.room,r.code,r.closed,r.expires FROM jury_members m JOIN jury_rooms r ON r.id=m.room WHERE m.user_id=?',uid);}catch(_){return null;}
 if(!m)return null;
 if(m.closed||m.expires<=Date.now()||muted(networkOf(s,m.room),i))return {skip:true};
 return {skip:false,url:'./?jury='+m.code};
}

// ——— WhatsApp du jury ———
// L'offre gratuite de Green API n'écrit qu'à 3 discussions : les numéros déjà réglés dans l'hébergeur (WHATSAPP_CLIENTS,
// WHATSAPP_NUMEROS) en prennent une chacun, le jury a le reste. WHATSAPP_JURY_MAX change ce nombre (offre payante).
// Une place est prise dès le premier message (le bonjour) et n'est pas rendue : sinon on écrirait à plus de discussions.
// Les places repartent à zéro avec « Remettre la démo à zéro » (ou au redémarrage du site sur Render).
const waHash=phone=>crypto.createHash('sha256').update('fibre-guardian-jury|'+phone).digest('hex');
function whatsappPlaces(s,max){if(!openRoom(s)||!(max>0))return 0;return Math.max(0,max-s.get('SELECT count(*) AS n FROM jury_wa_used').n);}
// Même numéro sous ses deux formes ivoiriennes : 225 + 10 chiffres (gardé) ou 225 + 8 chiffres (écrit par WhatsApp).
// Paramètres : le numéro reçu, trois fois.
const SAME="(m.whatsapp=? OR (length(?)=11 AND length(m.whatsapp)=13 AND substr(m.whatsapp,1,3)='225' AND substr(m.whatsapp,6)=substr(?,4)))";
const OPEN_ROOM='JOIN jury_rooms r ON r.id=m.room AND r.closed=0 AND r.expires>?';
const forms=p=>/^225\d{10}$/.test(p)?[p,'225'+p.slice(5)]:[p];
// Numéros des salles fermées ou expirées : effacés, avec ce que le site gardait sur eux (menus, messages reçus, envois, lien de test).
function forget(s){
 const now=Date.now(),gone=s.all('SELECT DISTINCT m.whatsapp AS phone FROM jury_members m JOIN jury_rooms r ON r.id=m.room WHERE m.whatsapp IS NOT NULL AND (r.closed=1 OR r.expires<=?)',now).map(r=>r.phone);
 if(!gone.length)return 0;
 s.run('UPDATE jury_members SET whatsapp=NULL,wa_ok=NULL WHERE whatsapp IS NOT NULL AND room IN (SELECT id FROM jury_rooms WHERE closed=1 OR expires<=?)',now);
 const kept=new Set(s.all('SELECT whatsapp AS phone FROM jury_members WHERE whatsapp IS NOT NULL').map(r=>r.phone));
 // Un numéro qu'un client a aussi relié à son compte (whatsapp-compte.cjs) garde ce que le site sait de lui.
 const C=require('./whatsapp-compte.cjs'),own=C.phones(s);
 wipe(s,gone.filter(p=>!kept.has(p)&&!own.some(o=>C.same(o,p))));return gone.length;
}
// Les envois gardent leur ligne (sans le numéro) : un numéro aussi réglé dans l'hébergeur ne reçoit pas deux fois le même message.
function wipe(s,list){
 const all=[...new Set(list.flatMap(forms))];if(!all.length)return;const q=all.map(()=>'?').join(',');
 for(const sql of ['DELETE FROM wa_menu WHERE phone IN ('+q+')','DELETE FROM wa_inbox WHERE phone IN ('+q+')',"UPDATE noc_whatsapp SET phone='' WHERE role='client' AND phone IN ("+q+')','UPDATE speed_links SET phone=NULL WHERE phone IN ('+q+')'])
  try{s.run(sql,...all);}catch(_){/* table absente sur cette base */}
}
// « Stop » envoyé sur WhatsApp : le numéro est retiré tout de suite (la personne reste inscrite, l'alerte arrive sur la page).
function stopWhatsapp(s,phone){
 const rows=s.all('SELECT m.user_id,m.whatsapp FROM jury_members m WHERE m.whatsapp IS NOT NULL AND '+SAME,phone,phone,phone);if(!rows.length)return false;
 for(const r of rows)s.run('UPDATE jury_members SET whatsapp=NULL,wa_ok=NULL WHERE user_id=?',r.user_id);
 wipe(s,[phone,...rows.map(r=>r.whatsapp)]);return true;
}
// Le membre du jury qui écrit depuis ce numéro : salle ouverte, numéro confirmé par « OUI ».
function byWhatsapp(s,phone){forget(s);return s.get('SELECT u.id,u.name FROM jury_members m JOIN users u ON u.id=m.user_id '+OPEN_ROOM+' WHERE m.wa_ok IS NOT NULL AND '+SAME+' ORDER BY m.joined DESC LIMIT 1',Date.now(),phone,phone,phone)||null;}
// Numéro donné mais pas encore confirmé : seul « OUI » (ou « Stop ») compte, ses autres messages ne vont à personne.
function pendingWhatsapp(s,phone){forget(s);return s.get('SELECT m.user_id,m.first FROM jury_members m '+OPEN_ROOM+' WHERE m.whatsapp IS NOT NULL AND m.wa_ok IS NULL AND '+SAME+' ORDER BY m.joined DESC LIMIT 1',Date.now(),phone,phone,phone)||null;}
// « OUI » : le numéro est gardé tel que WhatsApp l'écrit, et les alertes peuvent partir.
function confirmWhatsapp(s,phone){const p=pendingWhatsapp(s,phone);if(!p)return null;s.run('UPDATE jury_members SET whatsapp=?,wa_ok=? WHERE user_id=?',phone,Date.now(),p.user_id);s.run('INSERT OR IGNORE INTO jury_wa_used VALUES(?,?)',waHash(phone),Date.now());return {first:p.first||null};}
// Toujours inscrit et confirmé dans la salle ouverte (vérifié juste avant chaque envoi).
// Places partagées avec les clients qui relient leur WhatsApp dans « Mon compte » (whatsapp-compte.cjs) : même compte des discussions.
const whatsappUsed=(s,phone)=>!!s.get('SELECT 1 AS x FROM jury_wa_used WHERE hash=?',waHash(phone));
const whatsappCount=s=>s.get('SELECT count(*) AS n FROM jury_wa_used').n;
const useWhatsapp=(s,phone)=>{s.run('INSERT OR IGNORE INTO jury_wa_used VALUES(?,?)',waHash(phone),Date.now());};
const enrolled=(s,phone)=>!!s.get('SELECT 1 AS x FROM jury_members m '+OPEN_ROOM+' WHERE m.wa_ok IS NOT NULL AND m.whatsapp=?',Date.now(),phone);
const whatsappOf=(s,uid)=>{const r=s.get('SELECT whatsapp AS phone,first FROM jury_members WHERE user_id=?',uid);return r?.phone?r:null;};
// À qui écrire sur WhatsApp, et à partir de quand : la panne de la salle ouverte, avec la même règle que l'application.
// Réseau de démo : rien avant la validation d'un responsable, et rien après un refus du plan (fausse alerte).
function whatsappAudience(s){
 forget(s);const room=openRoom(s);if(!room)return null;
 const phones=s.all('SELECT whatsapp AS phone FROM jury_members WHERE room=? AND whatsapp IS NOT NULL AND wa_ok IS NOT NULL ORDER BY number',room.id).map(r=>r.phone);if(!phones.length)return null;
 const network=networkOf(s,room.id),sid=sceneId(s,room,network);if(!sid)return null;
 const status=s.get('SELECT status FROM noc_incidents WHERE id=?',sid).status,approved=s.get("SELECT min(at) AS at FROM noc_events WHERE incident_id=? AND kind='plan.approved'",sid).at;
 return {incident:sid,segment:SEGMENT,phones,from:!network?0:approved&&status!=='rejected'?approved:null};
}

module.exports={autoTick,pushFor,AUTO_WAIT,report,migrate,join,me,seen,hidden,status,step,reset,certificate,whatsappPlaces,whatsappAudience,byWhatsapp,pendingWhatsapp,confirmWhatsapp,stopWhatsapp,enrolled,whatsappOf,cleanWhatsapp,forgetWhatsapp:forget,wipeWhatsapp:wipe,whatsappUsed,whatsappCount,useWhatsapp,SEGMENT,ZONE,DEFAULT_SSID};
