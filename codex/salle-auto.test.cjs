'use strict';
// Salle du jury en démo automatique : la scène s'enchaîne seule avec les mêmes étapes et les mêmes contrôles que les boutons,
// et chaque inscrit reçoit les alertes sur son téléphone (Web Push), jamais avant la validation d'un responsable.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createGuardianServer}=require('./pilot-server.cjs'),O=require('./operator-store.cjs'),J=require('./jury-store.cjs');

async function setup(){
 const server=createGuardianServer({db:':memory:',onError:()=>{}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,store=server.guardianStore;
 const cookies=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
 async function call(who,p,body){const r=await fetch(base+'/api'+p,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Cookie:who?.cookie||'','X-CSRF-Token':who?.csrf||''},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()};}
 async function account(email,kind='register'){const r=await fetch(base+'/api/auth/'+kind,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:'jury-password-1234',name:'Compte '+email})});const d=await r.json();return {id:d.user.id,csrf:d.user.csrf,cookie:cookies(r)};}
 async function juror(code){const r=await fetch(base+'/api/jury/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,consent:true})});const d=await r.json();return {status:r.status,id:d.user?.id,csrf:d.user?.csrf,cookie:cookies(r)};}
 await account('regie@example.test');O.grant(store,'regie@example.test','admin');const admin=await account('regie@example.test','login');
 return {server,store,base,call,account,juror,admin};
}
const regie=(t,body)=>t.call(t.admin,'/regie',body);
// L'attente avant l'étape suivante est passée (au lieu d'attendre vraiment 12 à 45 secondes).
const later=t=>{t.store.juryAuto.since=Date.now()-60000;J.autoTick(t.store);};
const sceneOf=t=>J.status(t.store,t.store.juryAuto.uid,'').scene;

test('Démo automatique : panne, validation, technicien, arrivée, réparation, puis elle s’arrête toute seule',async()=>{
 const t=await setup();
 try{
  assert.equal((await regie(t,{type:'auto'})).status,409,'salle à ouvrir d’abord');
  const room=(await regie(t,{type:'open',ssid:'MOOV-FIBRE-DEMO'})).data.room,j=await t.juror(room.code);
  let r=(await regie(t,{type:'auto'})).data;
  assert.equal(r.auto.on,true);assert.equal(r.scene.status,'proposed','la panne part tout de suite');assert.equal(r.scene.cause,'FIBER_CUT_DISTRIBUTION');
  assert.equal(r.auto.loop,false);
  // Rien sur le téléphone avant la validation, ni sur la page ni en notification.
  assert.equal((await t.call(j,'/jury/me')).data.scene,null);
  const incident=t.store.get('SELECT id FROM noc_incidents WHERE id=?',r.scene.id),full=()=>({...incident,events:t.store.all('SELECT kind FROM noc_events WHERE incident_id=?',incident.id)});
  assert.deepEqual(J.pushFor(t.store,j.id,full()),{skip:true});
  // Avant la fin de l'attente, rien ne bouge.
  J.autoTick(t.store);assert.equal(sceneOf(t).status,'proposed');
  later(t);assert.equal(sceneOf(t).status,'approved','validée par un responsable');
  assert.equal((await t.call(j,'/jury/me')).data.scene.status,'approved','le juré est prévenu');
  assert.deepEqual(J.pushFor(t.store,j.id,full()),{skip:false,url:'./?jury='+room.code},'la notification ouvre la salle');
  later(t);assert.equal(sceneOf(t).status,'en_route');
  later(t);assert.equal(sceneOf(t).status,'on_site');
  later(t);assert.equal(sceneOf(t).status,'resolved');
  later(t);r=(await regie(t)).data;assert.equal(r.auto.on,false);assert.ok(r.auto.done,'terminée sans boucle');
  assert.equal(r.scene.status,'resolved','pas de nouvelle panne');
  assert.ok((await t.call(j,'/jury/me')).data.scene.certificate,'le juré reçoit son certificat');
  // Un compte qui n'est pas du jury : la règle du jury ne s'applique pas.
  assert.equal(J.pushFor(t.store,t.admin.id,full()),null);
 }finally{t.server.close();}
});

test('Démo automatique en boucle : une autre panne repart, sans technicien pour le courant coupé',async()=>{
 const t=await setup();
 try{
  const room=(await regie(t,{type:'open',ssid:'MOOV-FIBRE-DEMO'})).data.room;await t.juror(room.code);
  await regie(t,{type:'auto',loop:true});
  for(let k=0;k<4;k++)later(t);
  assert.equal(sceneOf(t).status,'resolved');
  later(t);let s=sceneOf(t);assert.equal(s.cause,'POWER_OUTAGE','panne suivante de la rotation');assert.equal(t.store.juryAuto.round,2);
  later(t);assert.equal(sceneOf(t).status,'approved');
  later(t);assert.equal(sceneOf(t).status,'resolved','le courant revient, personne ne se déplace');
  assert.equal((await regie(t)).data.auto.on,true,'la boucle continue');
  // Arrêter : les boutons reprennent la main, plus rien ne bouge seul.
  const r=(await regie(t,{type:'autostop'})).data;assert.equal(r.auto,null);assert.equal(r.next,'cut');
  J.autoTick(t.store);assert.equal((await regie(t)).data.scene.status,'resolved','plus rien ne bouge seul');
 }finally{t.server.close();}
});

test('Démo automatique : réservée à l’administrateur, arrêtée par la fermeture de la salle et la remise à zéro',async()=>{
 const t=await setup();
 try{
  const room=(await regie(t,{type:'open',ssid:'MOOV-FIBRE-DEMO'})).data.room,j=await t.juror(room.code);
  const client=await t.account('abonne@example.test');
  for(const who of [j,client]){assert.equal((await t.call(who,'/regie',{type:'auto'})).status,403);assert.equal((await t.call(who,'/regie',{type:'autostop'})).status,403);}
  assert.equal((await regie(t,{type:'auto',fault:'inconnue'})).status,400);
  await regie(t,{type:'auto',fault:'congestion'});assert.equal(sceneOf(t).cause,'UPLINK_CONGESTION','la panne choisie');
  await regie(t,{type:'close'});assert.equal(t.store.juryAuto,null);
  await regie(t,{type:'open',ssid:'MOOV-FIBRE-DEMO'});await regie(t,{type:'auto'});assert.ok(t.store.juryAuto);
  assert.equal((await regie(t,{type:'reset',confirm:true})).status,200);assert.equal(t.store.juryAuto,null);
  t.admin=await t.account('regie@example.test','login');
  // Le rôle est revérifié à chaque étape : un administrateur retiré n'enchaîne plus rien.
  await regie(t,{type:'auto'});t.store.run('DELETE FROM operator_grants');later(t);
  assert.match(t.store.juryAuto.error,/administrateur/);
 }finally{t.server.close();}
});

test('Icône de l’écran d’accueil : le manifeste rouvre la salle du jury ; un code mal formé garde le manifeste normal',async()=>{
 const t=await setup();
 try{
  const m=await (await fetch(t.base+'/codex/manifest.webmanifest?jury=ABC234')).json();
  assert.equal(m.start_url,'/codex/?jury=ABC234&source=app');assert.equal(m.scope,'/codex/');
  const plain=await (await fetch(t.base+'/codex/manifest.webmanifest?jury=%3Cscript%3E')).json();
  assert.equal(plain.start_url,'/codex/?source=app');
 }finally{t.server.close();}
});

// Un faux téléphone qui lit le message chiffré (RFC 8291), pour vérifier ce qui arrive vraiment sur l'écran du juré.
function phone(endpoint){
 const crypto=require('node:crypto'),W=require('./webpush.cjs'),ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys();const auth=crypto.randomBytes(16);
 const read=body=>{const salt=body.subarray(0,16),idlen=body[20],asPublic=body.subarray(21,21+idlen),data=body.subarray(21+idlen);
  const ikm=Buffer.from(crypto.hkdfSync('sha256',ecdh.computeSecret(asPublic),auth,Buffer.concat([Buffer.from('WebPush: info\0'),ecdh.getPublicKey(),asPublic]),32));
  const cek=Buffer.from(crypto.hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16)),nonce=Buffer.from(crypto.hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12));
  const d=crypto.createDecipheriv('aes-128-gcm',cek,nonce);d.setAuthTag(data.subarray(data.length-16));const plain=Buffer.concat([d.update(data.subarray(0,data.length-16)),d.final()]);return JSON.parse(plain.subarray(0,plain.length-1).toString());};
 return {sub:{endpoint,keys:{p256dh:W.b64u(ecdh.getPublicKey()),auth:W.b64u(auth)}},read};
}

test('Téléphones du jury : la notification arrive après la validation, jamais avant, et ouvre la salle',async()=>{
 const PU=require('./push.cjs'),F=require('./sim-flow.js'),calls=[],phones=new Map();
 const server=createGuardianServer({db:':memory:',env:{VAPID_PRIVATE_KEY:'secret-de-test-salle-auto'},onError:()=>{},pushFetch:async(url,init)=>{calls.push({url,message:phones.get(url)?.read(init.body)});return {status:201};},pushHosts:[/^push\.example\.test$/]});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,store=server.guardianStore;
 const cookies=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
 const call=async(who,p,body)=>{const r=await fetch(base+'/api'+p,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Cookie:who.cookie,'X-CSRF-Token':who.csrf},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()};};
 try{
  await store.register({email:'regie@example.test',password:'jury-password-1234',name:'Régie'});O.grant(store,'regie@example.test','admin');
  let r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'regie@example.test',password:'jury-password-1234'})});const admin={cookie:cookies(r),csrf:(await r.json()).user.csrf};
  const room=(await call(admin,'/regie',{type:'open',ssid:'MOOV-FIBRE-DEMO'})).data.room;
  r=await fetch(base+'/api/jury/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:room.code,consent:true})});const j={cookie:cookies(r),csrf:(await r.json()).user.csrf};
  const p=phone('https://push.example.test/jure');phones.set(p.sub.endpoint,p);assert.equal((await call(j,'/push',p.sub)).status,200);
  await call(admin,'/regie',{type:'auto'});
  calls.length=0;await PU.tick(store,Date.now()+F.THINK+500);await new Promise(r=>setTimeout(r,30));
  assert.equal(calls.length,0,'rien avant la validation d’un responsable');
  store.juryAuto.since=Date.now()-60000;J.autoTick(store);
  await PU.tick(store,Date.now()+F.THINK+500);await new Promise(r=>setTimeout(r,30));
  assert.ok(calls.length>=1,'le juré reçoit l’alerte');
  assert.equal(calls[0].message.url,'./?jury='+room.code,'la notification ouvre la salle du jury');
  assert.ok(calls[0].message.body.length>10);
  // Salle fermée : plus rien sur ce téléphone.
  await call(admin,'/regie',{type:'close'});calls.length=0;
  store.run('DELETE FROM push_sent');await PU.tick(store,Date.now()+F.THINK+500);await new Promise(r=>setTimeout(r,30));
  assert.equal(calls.length,0,'salle fermée : plus d’alerte');
 }finally{server.close();}
});
