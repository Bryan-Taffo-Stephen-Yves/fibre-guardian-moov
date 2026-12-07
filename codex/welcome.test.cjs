'use strict';
// Fibre Welcome (thème 1) : le parcours du nouvel abonné, de la commande à l'ouverture de son espace.
const {test}=require('node:test'),assert=require('node:assert/strict'),{Store}=require('./pilot-store.cjs');
const operator=require('./operator-store.cjs'),journey=require('./journey-store.cjs'),W=require('./welcome.cjs');
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const now=Date.UTC(2026,10,9,10);

async function fixture(){const s=new Store(':memory:');operator.migrate(s);journey.migrate(s);W.migrate(s);const ids={};
 for(const [name,role]of [['awa',null],['koffi',null],['nadia','agent']]){const u=(await s.register({email:name+'@example.test',name:name+' Test',password:'welcome-test-password'})).user;ids[name]=u.id;if(role)operator.grant(s,u.email,role);}
 return {s,...ids};}

test('Commande, dossier vérifié, rendez-vous, installation puis espace ouvert avec le forfait commandé',async()=>{
 const {s,awa,nadia}=await fixture();
 let r=W.act(s,awa,{action:'order',plan:'demo-200',commune:'Cocody',quartier:'Riviera 3'},now);
 assert.equal(r.order.step,'dossier');assert.equal(r.order.plan.mbps,200);
 assert.throws(()=>W.act(s,awa,{action:'order',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3'},now),{status:409},'une seule installation à la fois');
 assert.throws(()=>W.act(s,awa,{action:'photos',idPhoto:'pas une photo',homePhoto:PNG},now),/Photo/);
 r=W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);
 assert.equal(r.order.step,'verification');assert.equal(r.order.deadline,now+24*3600000);
 assert.equal(JSON.stringify(r).includes('base64'),false,'le client ne reçoit jamais les photos en retour');
 const l=W.list(s,nadia,now);assert.equal(l.toCheck,1);assert.equal(l.items[0].client,'awa T.');assert.equal(l.items[0].toCheckPhotos,true);assert.ok(!JSON.stringify(l).includes('data:image'),'la liste ne transporte plus les photos');assert.ok(W.photos(s,nadia,l.items[0].id).id.startsWith('data:image'));assert.throws(()=>W.photos(s,awa,l.items[0].id));
 W.operate(s,nadia,{id:r.order.id,action:'validate'},now); assert.equal(s.get('SELECT id_photo FROM fibre_welcome WHERE id=?',r.order.id).id_photo,null,'les photos sont effacées dès la décision du conseiller');
 r=W.state(s,awa,now);assert.equal(r.order.status,'rdv');assert.equal(r.order.step,'installation','le choix du jour fait partie de l’étape Installation');assert.equal(r.order.slots.length,6);
 assert.equal(W.pending(s,awa),true,'tant que la fibre n’est pas en service, l’accueil du client ne montre que son installation');assert.equal(W.pending(s,nadia),false);
 assert.throws(()=>W.act(s,awa,{action:'slot',at:now+1},now),/créneaux/);
 r=W.act(s,awa,{action:'slot',at:r.order.slots[0]},now);
 assert.equal(r.order.status,'planifie');assert.equal(r.order.tech.name,'Yao Konan','technicien de Cocody');
 assert.throws(()=>W.activate(s,awa),{status:409},'pas d’espace avant l’installation');
 W.operate(s,nadia,{id:r.order.id,action:'depart'},now);
 assert.throws(()=>W.act(s,awa,{action:'cancel'},now),{status:409},'technicien en route : on ne peut plus annuler dans l’app');
 W.operate(s,nadia,{id:r.order.id,action:'done'},now);
 r=W.state(s,awa,now);assert.equal(r.order.step,'bienvenue');
 assert.equal(s.get('SELECT id_photo FROM fibre_welcome WHERE id=?',r.order.id).id_photo,null,'photos effacées après l’installation');
 const st=W.activate(s,awa);assert.equal(st.plan.mbps,200);assert.equal(st.notifications[0].title,'Bienvenue chez Moov'); assert.equal(W.pending(s,awa),false,'une fois l’espace ouvert, l’accueil complet revient');
 r=W.act(s,awa,{action:'rate',stars:5,comment:'Rapide et propre'},now);assert.equal(r.order.rating,5);
 assert.throws(()=>W.act(s,awa,{action:'rate',stars:4},now),{status:409},'une seule note');
});

test('Le conseiller peut demander une nouvelle photo ; un client ne voit ni ne touche les dossiers des autres',async()=>{
 const {s,awa,koffi,nadia}=await fixture();
 const o=W.act(s,awa,{action:'order',plan:'demo-100',commune:'Abobo',quartier:'PK 18'},now).order;
 W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);
 assert.throws(()=>W.list(s,koffi,now),{status:403});
 assert.throws(()=>W.operate(s,koffi,{id:o.id,action:'validate'}),{status:403});
 assert.equal(W.state(s,koffi,now).order,null);
 assert.throws(()=>W.operate(s,nadia,{id:o.id,action:'ask',note:''}),/préciser/);
 W.operate(s,nadia,{id:o.id,action:'ask',note:'La pièce d’identité est floue, reprenez-la à la lumière.'},now);
 const r=W.state(s,awa,now);assert.equal(r.order.step,'dossier');assert.match(r.order.note,/floue/);assert.equal(r.order.photos.id,false);
 assert.throws(()=>W.act(s,awa,{action:'order',plan:'demo-100',commune:'Paris',quartier:'Centre'},now),{status:409});
 W.act(s,awa,{action:'cancel'},now);
 assert.throws(()=>W.act(s,awa,{action:'order',plan:'demo-100',commune:'Paris',quartier:'Centre'},now),/couverte/);
 assert.equal(W.techFor('Abobo').name,'Yao Konan','Abobo : l’équipe de Cocody, la plus proche');
});

test('Les créneaux : trois jours à partir de demain, sans dimanche',()=>{
 const sat=Date.UTC(2026,10,7,9),list=W.slots(sat);
 assert.equal(list.length,6);assert.ok(list.every(t=>new Date(t).getDay()!==0));assert.ok(list[0]>sat);
});

test('Un client sans compte Moov reçoit 403 sur la liste des installations',async()=>{
 const {createGuardianServer}=require('./pilot-server.cjs');const srv=createGuardianServer({db:':memory:'});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+srv.address().port;
 try{
  const res=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'fw@example.test',password:'welcome-pass-123',name:'Client FW'})});
  const {user}=await res.json(),cookie=res.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '),H={Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':user.csrf};
  assert.equal((await fetch(base+'/api/noc/welcome',{headers:{Cookie:cookie}})).status,403);
  const r=await (await fetch(base+'/api/welcome',{method:'POST',headers:H,body:JSON.stringify({action:'order',plan:'demo-50',commune:'Yopougon',quartier:'Niangon'})})).json();
  assert.equal(r.order.step,'dossier');
 }finally{srv.close();}
});

test('Client déjà inscrit avec son numéro : le forfait commandé remplace celui par défaut, et chaque étape arrive dans ses messages',async()=>{
 const {s,awa,nadia}=await fixture();
 journey.put(s,awa,journey.seed());assert.equal(journey.get(s,awa).plan.mbps,100,'espace créé à l’inscription, forfait par défaut');
 let r=W.act(s,awa,{action:'order',plan:'demo-50',commune:'Yopougon',quartier:'Niangon sud'},now);
 W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);
 W.operate(s,nadia,{id:r.order.id,action:'validate'},now+1000);
 const titles=()=>journey.get(s,awa).notifications.map(n=>n.title);
 assert.ok(titles().includes('Dossier validé'));
 assert.equal(journey.get(s,awa).notifications.find(n=>n.title==='Dossier validé').page,'bienvenue','le message ouvre le dossier');
 r=W.state(s,awa,now+2000);W.act(s,awa,{action:'slot',at:r.order.slots[0]},now+2000);
 W.operate(s,nadia,{id:r.order.id,action:'depart'},now+3000);W.operate(s,nadia,{id:r.order.id,action:'done'},now+4000);
 assert.ok(titles().includes('Votre technicien arrive'));assert.ok(titles().includes('Votre fibre est installée'));
 let st=W.activate(s,awa);assert.equal(st.plan.mbps,50);assert.equal(st.capacity,50);
 const n=st.notifications.length;st=W.activate(s,awa);assert.equal(st.notifications.length,n,'ouvrir deux fois ne répète pas le message de bienvenue');
});

test('Installation : le technicien désigné voit la mission, part, le client suit son trajet, puis la fibre est posée',async()=>{
 const s=new Store(':memory:');operator.migrate(s);journey.migrate(s);W.migrate(s);
 const N=require('./noc-store.cjs');N.migrate(s);require('./noc-workspace.cjs').migrate(s);
 const reg=async(name)=>(await s.register({email:name+'@example.test',name:name+' Test',password:'welcome-test-password'})).user.id;
 const client=await reg('bintou'),agent=await reg('nadia'),yao=await reg('yao'),koffi=await reg('koffi');
 operator.grant(s,'nadia@example.test','agent');
 s.run('INSERT INTO noc_field_accounts VALUES(?,?,?,?)',yao,'yao',agent,Date.now());
 s.run('INSERT INTO noc_field_accounts VALUES(?,?,?,?)',koffi,'koffi',agent,Date.now());
 const now=Date.now();
 let r=W.act(s,client,{action:'order',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3'},now);
 const img='data:image/jpeg;base64,'+Buffer.from('photo').toString('base64');
 W.act(s,client,{action:'photos',idPhoto:img,homePhoto:img},now);
 W.operate(s,agent,{id:r.order.id,action:'validate'},now);
 r=W.act(s,client,{action:'slot',at:W.slots(now)[0]},now);
 assert.equal(r.order.tech.id,'yao');
 assert.equal(W.missions(s,yao,now).items.length,1,'Yao voit l’installation');
 assert.equal(W.missions(s,yao,now).items[0].client,'bintou T.');
 assert.equal(W.missions(s,koffi,now).items.length,0,'un autre technicien ne la voit pas');
 assert.throws(()=>W.fieldAct(s,koffi,{id:r.order.id,action:'depart'},now),/introuvable/);
 assert.throws(()=>W.missions(s,client,now),/Réservé aux techniciens/);
 W.fieldAct(s,yao,{id:r.order.id,action:'depart'},now);
 const o=W.state(s,client,now+10000).order;
 assert.equal(o.status,'en_route');
 assert.ok(o.trip&&o.trip.progress>0&&o.trip.progress<1,'le client suit le trajet');
 assert.equal(o.trip.technician,'Yao Konan');
 assert.equal(o.trip.segment,'COC-03');
 assert.throws(()=>W.fieldAct(s,yao,{id:r.order.id,action:'done'},now+10000),/pas encore arrivé/);
 const items=W.fieldAct(s,yao,{id:r.order.id,action:'done'},now+N.TRIP_MS+1000).items;
 assert.equal(items[0].status,'installe');
 assert.equal(W.state(s,client).order.status,'installe');
 assert.match(W.list(s,agent,now+N.TRIP_MS+2000).items.find(i=>i.id===r.order.id).events.at(-1).what,/installée et testée par Yao Konan/);
 W.act(s,client,{action:'rate',stars:5,comment:'Très pro'},now+N.TRIP_MS+3000);
 assert.equal(W.missions(s,yao,now+N.TRIP_MS+4000).items[0].rating,5,'le technicien voit sa note');
});

// Guardian vérifie les deux photos dès l'envoi : faux vérificateur, aucun appel réseau.
const {afterEach}=require('node:test');
const {beforeEach}=require('node:test');
// La vérification par Guardian est éteinte par défaut : ces tests l'allument.
beforeEach(()=>{process.env.GUARDIAN_DOSSIER_AUTO='on';});
afterEach(()=>{W.setVerifier(null);delete process.env.GUARDIAN_DOSSIER_AUTO;});
const row=(s,id)=>s.get('SELECT * FROM fibre_welcome WHERE id=?',id);
async function sent(verdict,opts){const f=await fixture();let calls=0;W.setVerifier(typeof verdict==='function'?(...a)=>{calls++;return verdict(...a);}:async()=>{calls++;return verdict;},opts);
 const o=W.act(f.s,f.awa,{action:'order',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3'},now).order;
 const first=W.act(f.s,f.awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);
 return {...f,o,first,calls:()=>calls};}

test('Guardian accepte le dossier : rendez-vous ouvert, photos effacées en base, client prévenu, trace « vérifié par Guardian »',async()=>{
 let got;const {s,awa,koffi,nadia,o,first}=await sent(async(idp,home,ctx)=>{got={idp,home,uid:ctx.uid};return {verdict:'ok',photo:null,reason:'conforme'};});
 journey.put(s,koffi,journey.seed());
 assert.equal(first.order.status,'verification','la réponse au client n’attend pas le verdict');assert.equal(first.order.auto,true,'le client voit que Guardian regarde ses photos');assert.equal(first.guardian,true);
 assert.match(first.order.events.at(-1).what,/Guardian regarde vos photos/);assert.equal(JSON.stringify(first).includes('base64'),false);
 assert.match(W.list(s,nadia,now).items[0].guardian.advice,/Guardian regarde les photos/);assert.match(W.list(s,nadia,now+60000).items[0].guardian.advice,/n’a pas pu regarder/,'vérification interrompue (redémarrage) : le conseiller reprend');assert.equal(W.state(s,awa,now+60000).order.auto,false);
 await W.idle();
 assert.equal(got.idp,PNG);assert.equal(got.uid,awa,'les photos vérifiées sont celles du client qui les a envoyées');
 const r=row(s,o.id);assert.equal(r.status,'rdv');assert.equal(r.id_photo,null,'pièce d’identité effacée');assert.equal(r.home_photo,null,'façade effacée');assert.equal(r.ai_state,'ok');assert.equal(r.checked_by,null,'aucun conseiller n’a décidé');assert.equal(r.ai_checks,1);
 const st=W.state(s,awa).order;assert.equal(st.status,'rdv');assert.equal(st.step,'installation');assert.equal(st.slots.length,6);assert.equal(st.auto,false);assert.match(st.events.at(-1).what,/vérifiées par Guardian/);
 const it=W.list(s,nadia).items.find(i=>i.id===o.id);assert.equal(it.guardian.checked,true,'pastille « Vérifié par Guardian » pour l’équipe');assert.equal(it.guardian.advice,'');
 assert.equal(W.state(s,koffi).order,null,'le dossier d’un autre client n’est pas touché');
 assert.throws(()=>W.photos(s,nadia,o.id),{status:404});
});

test('Guardian accepte : le client déjà inscrit reçoit « Dossier validé » dans ses messages, comme avec un conseiller',async()=>{
 const f=await fixture();journey.put(f.s,f.awa,journey.seed());W.setVerifier(async()=>({verdict:'ok',photo:null,reason:'conforme'}));
 W.act(f.s,f.awa,{action:'order',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3'},now);W.act(f.s,f.awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);await W.idle();
 const n=journey.get(f.s,f.awa).notifications.find(x=>x.title==='Dossier validé');assert.ok(n);assert.equal(n.page,'bienvenue');
});

test('Guardian redemande une photo : une phrase écrite à l’avance par code, jamais le texte du vérificateur',async()=>{
 const AI=require('./guardian-ai.cjs'),codes=[...AI.DOSSIER_REASONS.id.map(c=>['id',c]),...AI.DOSSIER_REASONS.home.map(c=>['home',c])];
 assert.equal(codes.length,5);assert.deepEqual(codes.map(c=>c[1]).sort(),Object.keys(W.ASKS).sort(),'chaque code a sa phrase');
 for(const [photo,reason]of codes){
  const {s,awa,nadia,o}=await sent({verdict:'redo',photo,reason,note:'TEXTE LIBRE DU MODELE',name:'KOUASSI Awa'});journey.put(s,awa,journey.seed());W.setVerifier(async()=>({verdict:'redo',photo,reason,note:'TEXTE LIBRE DU MODELE'}));
  await W.idle();
  let r=row(s,o.id);assert.equal(r.status,'a_corriger',reason);assert.equal(r.note,W.ASKS[reason]);assert.equal(r.id_photo,null);assert.equal(r.home_photo,null);assert.equal(r.ai_state,'redo');
  const st=W.state(s,awa).order;assert.equal(st.step,'dossier');assert.equal(st.note,W.ASKS[reason]);assert.equal(st.by,'guardian');
  assert.equal(JSON.stringify([st,W.list(s,nadia),r]).includes('TEXTE LIBRE'),false,'aucun texte libre ne sort');assert.equal(JSON.stringify(r).includes('KOUASSI'),false);
  // Le client renvoie ses photos : nouvelle vérification, et le message « photo à refaire » est arrivé dans ses messages.
  W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now+1000);await W.idle();
  const n=journey.get(s,awa).notifications.find(x=>x.title==='Une photo à refaire');assert.ok(n,'client prévenu');assert.equal(n.body,'Guardian vous demande : '+W.ASKS[reason]);
 }
});

test('Guardian a un doute : le dossier reste au conseiller, avec un avis visible seulement par l’équipe',async()=>{
 for(const [photo,avis]of [['id',/regardez la pièce d’identité/],['home',/regardez la photo de la façade/],[null,/regardez les deux photos/]]){
  const {s,awa,nadia,o}=await sent({verdict:'doubt',photo,reason:'doute'});await W.idle();
  const r=row(s,o.id);assert.equal(r.status,'verification');assert.equal(r.id_photo,PNG,'les photos restent pour le conseiller');assert.equal(r.ai_state,'doute');
  const st=W.state(s,awa);assert.equal(st.order.auto,false);assert.equal(JSON.stringify(st).includes('pas sûr'),false,'le client ne voit pas l’avis');assert.match(st.order.events.at(-1).what,/Un conseiller Moov vérifie/);
  const l=W.list(s,nadia);assert.equal(l.toCheck,1);assert.match(l.items[0].guardian.advice,/^Guardian n’est pas sûr/);assert.match(l.items[0].guardian.advice,avis);assert.equal(l.items[0].guardian.checked,false);
  W.operate(s,nadia,{id:o.id,action:'validate'});assert.equal(W.list(s,nadia).items[0].guardian.checked,false,'validé par le conseiller : pas de pastille Guardian');assert.equal(row(s,o.id).checked_by,nadia);
 }
});

test('Erreur, délai dépassé ou réponse mal formée : doute, un conseiller décide',async()=>{
 const cases=[async()=>{throw new Error('panne');},()=>new Promise(()=>{}),async()=>null,async()=>'ok',async()=>({verdict:'ok'}),async()=>({verdict:'ok',photo:'id',reason:'conforme'}),async()=>({verdict:'redo',photo:'home',reason:'id_floue'}),async()=>({verdict:'redo',photo:'id',reason:'autre_chose'}),async()=>({verdict:'valide',photo:null,reason:'conforme'})];
 for(const v of cases){
  const {s,nadia,o}=await sent(v,{timeoutMs:40});await W.idle();
  const r=row(s,o.id);assert.equal(r.status,'verification');assert.equal(r.id_photo,PNG);assert.ok(['doute','indisponible'].includes(r.ai_state));
  assert.match(W.list(s,nadia).items[0].guardian.advice,/Guardian n’(est pas sûr|a pas pu regarder)/);
 }
});

test('Sans clé de l’IA, sans GUARDIAN_DOSSIER_AUTO=on ou si le client a refusé l’IA : aucune vérification automatique',async()=>{
 const a=await fixture();assert.equal(W.state(a.s,a.awa,now).guardian,false,'sans clé : inactif par défaut');
 W.act(a.s,a.awa,{action:'order',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3'},now);const r=W.act(a.s,a.awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);await W.idle();
 assert.equal(r.order.auto,false);assert.match(r.order.events.at(-1).what,/un conseiller le vérifie sous 24 h/);assert.equal(W.list(a.s,a.nadia,now).items[0].guardian.advice,'');
 delete process.env.GUARDIAN_DOSSIER_AUTO;
 const b=await sent({verdict:'ok',photo:null,reason:'conforme'});await W.idle();
 assert.equal(b.calls(),0);assert.equal(row(b.s,b.o.id).status,'verification');assert.equal(b.first.guardian,false);
 process.env.GUARDIAN_DOSSIER_AUTO='off';
 const b2=await sent({verdict:'ok',photo:null,reason:'conforme'});await W.idle();
 assert.equal(b2.calls(),0,'« off » coupe aussi');assert.equal(row(b2.s,b2.o.id).status,'verification');
 process.env.GUARDIAN_DOSSIER_AUTO='on';
 const c=await fixture();require('./donnees.cjs').migrate(c.s);require('./donnees.cjs').choose(c.s,c.awa,{ia:false});let calls=0;W.setVerifier(async()=>{calls++;return {verdict:'ok',photo:null,reason:'conforme'};});
 W.act(c.s,c.awa,{action:'order',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3'},now);W.act(c.s,c.awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);await W.idle();
 assert.equal(calls,0,'les photos d’un client qui a refusé l’IA ne partent pas');assert.equal(W.state(c.s,c.awa,now).order.status,'verification');
});

test('Un conseiller décide avant le verdict : le verdict de Guardian n’écrase rien',async()=>{
 for(const [action,verdict,status]of [['validate',{verdict:'redo',photo:'id',reason:'id_floue'},'rdv'],['ask',{verdict:'ok',photo:null,reason:'conforme'},'a_corriger'],['cancel',{verdict:'ok',photo:null,reason:'conforme'},'annule']]){
  let release;const gate=new Promise(r=>{release=r;});
  const {s,awa,nadia,o}=await sent(()=>gate.then(()=>verdict));
  if(action==='cancel')W.act(s,awa,{action:'cancel'},now);else W.operate(s,nadia,{id:o.id,action,note:'La pièce d’identité est coupée : on doit voir les quatre coins.'},now);
  const before=row(s,o.id);release();await W.idle();
  assert.deepEqual(row(s,o.id),before,action+' : rien ne change après le verdict');assert.equal(before.status,status);
  if(action==='validate')assert.equal(W.list(s,nadia).items[0].guardian.checked,false);
 }
 // Photos renvoyées entre-temps : l'ancien verdict ne vaut pas pour le nouvel envoi.
 const gates=[],JPG='data:image/jpeg;base64,'+Buffer.from('autre photo').toString('base64');
 const {s,awa,nadia,o}=await sent(()=>new Promise(r=>gates.push(r)));
 W.operate(s,nadia,{id:o.id,action:'ask',note:'La pièce d’identité est floue : reprenez-la à la lumière, bien à plat.'},now);
 W.act(s,awa,{action:'photos',idPhoto:JPG,homePhoto:JPG},now+1);await new Promise(r=>setImmediate(r));
 assert.equal(gates.length,2);gates[0]({verdict:'ok',photo:null,reason:'conforme'});await new Promise(r=>setTimeout(r,10));
 assert.equal(row(s,o.id).status,'verification','le premier verdict est ignoré');assert.equal(row(s,o.id).id_photo,JPG);
 gates[1]({verdict:'doubt',photo:'id',reason:'doute'});await W.idle();assert.equal(row(s,o.id).ai_state,'doute');
});

test('Au plus une vérification par envoi et 3 par commande : ensuite un conseiller décide',async()=>{
 let hold;const {s,awa,nadia,o,calls}=await sent(()=>new Promise(r=>{hold=r;}).then(()=>({verdict:'redo',photo:'id',reason:'id_floue'})));
 await new Promise(r=>setImmediate(r));
 assert.throws(()=>W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now),{status:409},'pas de second envoi pendant la vérification');assert.equal(calls(),1);
 hold();await W.idle();W.setVerifier(async()=>{hold();return {verdict:'redo',photo:'id',reason:'id_floue'};});let extra=0;hold=()=>{extra++;};
 for(let i=0;i<2;i++){assert.equal(row(s,o.id).status,'a_corriger');W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now+i+1);await W.idle();}
 assert.equal(calls()+extra,3);assert.equal(row(s,o.id).status,'a_corriger');
 const r=W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now+9);await W.idle();
 assert.equal(calls()+extra,3,'pas de quatrième appel');assert.equal(r.order.auto,false);assert.equal(row(s,o.id).status,'verification');assert.equal(row(s,o.id).ai_checks,3);
 assert.match(W.list(s,nadia,now+9).items[0].guardian.advice,/déjà regardé ce dossier 3 fois/);
 W.operate(s,nadia,{id:o.id,action:'validate'},now+10);assert.equal(row(s,o.id).status,'rdv');
});

test('Migration : une base créée avant la vérification par Guardian reçoit les colonnes sans perdre ses dossiers',async()=>{
 const s=new Store(':memory:');operator.migrate(s);journey.migrate(s);
 const u=(await s.register({email:'ancien@example.test',name:'Ancien Client',password:'welcome-test-password'})).user;
 s.db.exec("CREATE TABLE fibre_welcome(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,plan TEXT NOT NULL,commune TEXT NOT NULL,quartier TEXT NOT NULL,status TEXT NOT NULL,id_photo TEXT,home_photo TEXT,note TEXT,deadline INTEGER,slot INTEGER,tech TEXT,checked_by TEXT REFERENCES users(id),rating INTEGER,comment TEXT,events TEXT NOT NULL DEFAULT '[]',created INTEGER NOT NULL,updated INTEGER NOT NULL)");
 s.run("INSERT INTO fibre_welcome(id,user_id,plan,commune,quartier,status,created,updated) VALUES('w1',?,'demo-100','Cocody','Riviera','dossier',?,?)",u.id,now,now);
 W.migrate(s);W.migrate(s);
 assert.equal(row(s,'w1').ai_checks,0);assert.equal(row(s,'w1').ai_state,null);
 W.setVerifier(async()=>({verdict:'ok',photo:null,reason:'conforme'}));W.act(s,u.id,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);await W.idle();assert.equal(row(s,'w1').status,'rdv');
});

// Simplification du 7 décembre 2026 : une seule demande, puis le rendez-vous se fixe tout seul à la validation.
test('Une seule demande (forfait, lieu, deux photos, jour) : le conseiller valide et le rendez-vous est fixé au jour souhaité',async()=>{
 const {s,awa,nadia}=await fixture();journey.put(s,awa,journey.seed());
 const st0=W.state(s,awa,now);assert.equal(st0.slots.length,6,'les jours possibles sont proposés avant la demande');assert.deepEqual(st0.order,null);
 const at=st0.slots[1],body={action:'demande',plan:'demo-200',commune:'Cocody',quartier:'Riviera 3',idPhoto:PNG,homePhoto:PNG,at};
 assert.throws(()=>W.act(s,awa,{...body,at:now+1},now),/jour/);assert.throws(()=>W.act(s,awa,{...body,homePhoto:'x'},now),/Photo/);assert.throws(()=>W.act(s,awa,{...body,quartier:''},now),/quartier/);
 assert.equal(W.state(s,awa,now).order,null,'une demande incomplète n’enregistre rien');
 let r=W.act(s,awa,body,now);
 assert.equal(r.order.status,'verification');assert.equal(r.order.wish,at);assert.deepEqual(r.order.steps.map(x=>x.label),['Demande','Vérification','Installation','Bienvenue']);
 assert.equal(JSON.stringify(r).includes('base64'),false);assert.throws(()=>W.act(s,awa,body,now),{status:409},'une seule installation à la fois');
 const l=W.list(s,nadia,now);assert.equal(l.toCheck,1);assert.equal(l.items[0].wish,at,'le conseiller voit le jour souhaité');
 W.operate(s,nadia,{id:r.order.id,action:'validate'},now);
 r=W.state(s,awa,now);assert.equal(r.order.status,'planifie');assert.equal(r.order.slot,at);assert.equal(r.order.tech.name,'Yao Konan');assert.equal(r.order.step,'installation');
 assert.equal(s.get('SELECT id_photo FROM fibre_welcome WHERE id=?',r.order.id).id_photo,null,'photos effacées dès la décision');
 const n=journey.get(s,awa).notifications[0];assert.equal(n.title,'Dossier validé, rendez-vous fixé');assert.match(n.body,/Yao Konan vient installer votre fibre/);
 W.operate(s,nadia,{id:r.order.id,action:'depart'},now);W.operate(s,nadia,{id:r.order.id,action:'done'},now);assert.equal(W.state(s,awa,now).order.step,'bienvenue');
});
test('Photo redemandée puis renvoyée : le jour souhaité est gardé ; s’il est passé, le client choisit un nouveau jour',async()=>{
 const {s,awa,nadia}=await fixture();const at=W.slots(now)[0];
 let r=W.act(s,awa,{action:'demande',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3',idPhoto:PNG,homePhoto:PNG,at},now);
 W.operate(s,nadia,{id:r.order.id,action:'ask',note:'La pièce d’identité est floue : reprenez-la à la lumière, bien à plat.'},now);
 assert.equal(W.state(s,awa,now).order.step,'dossier');
 W.act(s,awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);
 const late=at+3600000;W.operate(s,nadia,{id:r.order.id,action:'validate'},late);
 r=W.state(s,awa,late);assert.equal(r.order.status,'rdv','jour souhaité dépassé : le client en choisit un autre');assert.equal(r.order.slots.length,6);
 const b=await fixture();let q=W.act(b.s,b.awa,{action:'demande',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3',idPhoto:PNG,homePhoto:PNG,at},now);
 W.operate(b.s,b.nadia,{id:q.order.id,action:'ask',note:'La pièce d’identité est floue : reprenez-la à la lumière, bien à plat.'},now);W.act(b.s,b.awa,{action:'photos',idPhoto:PNG,homePhoto:PNG},now);
 W.operate(b.s,b.nadia,{id:q.order.id,action:'validate'},now);assert.equal(W.state(b.s,b.awa,now).order.slot,at);
});
test('Avec Guardian allumé, une demande complète acceptée fixe aussi le rendez-vous',async()=>{
 const {s,awa}=await fixture();W.setVerifier(async()=>({verdict:'ok',photo:null,reason:'conforme'}));const real=Date.now(),at=W.slots(real)[2]; // le verdict de Guardian arrive à l'heure réelle
 const r=W.act(s,awa,{action:'demande',plan:'demo-100',commune:'Cocody',quartier:'Riviera 3',idPhoto:PNG,homePhoto:PNG,at},real);assert.equal(r.order.auto,true);
 await W.idle();const o=W.state(s,awa,real).order;assert.equal(o.status,'planifie');assert.equal(o.slot,at);assert.equal(row(s,o.id).ai_checks,1);
});
