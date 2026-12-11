'use strict';
// Retouches côté équipe Moov (audit des portails, 11 décembre 2026) : personne n'est oublié.
// Le superviseur est appelé après « C'est réparé », voit le message ou le blocage du technicien et les clients qui attendent ;
// le dossier client dit qui est le client ; la fidélité compte les mêmes clients que « Clients à garder ».
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Store}=require('./pilot-store.cjs'),{createGuardianServer}=require('./pilot-server.cjs');
const {seedDemo,DEMO}=require('./seed-demo.cjs'),N=require('./noc-store.cjs'),S=require('./superviseur.cjs'),W=require('./noc-workspace.cjs');

async function seeded(){
 const store=new Store(':memory:'),server=createGuardianServer({store});
 const saved=process.env[DEMO.admin.env];process.env[DEMO.admin.env]='direction-test-2026';
 try{await seedDemo(store);}finally{if(saved===undefined)delete process.env[DEMO.admin.env];else process.env[DEMO.admin.env]=saved;}
 const uid=email=>store.get('SELECT id FROM users WHERE email=?',email).id;
 return {store,uid,chef:uid(DEMO.admin.email),ibrahim:uid(DEMO.technician.email),kader:uid('kader.diallo@demo.fibre-guardian.ci'),close:()=>server.close()};
}
const incidentOf=(t,seg)=>t.store.get("SELECT * FROM noc_incidents WHERE segment_id=? AND status NOT IN ('resolved','closed') ORDER BY created DESC",seg);
// Panne à Yopougon, plan validé, Ibrahim envoyé : la mission est à lui.
function mission(t){
 N.operate(t.store,t.chef,{type:'simulate',segment:'COC-03',scenario:'normal'});N.operate(t.store,t.chef,{type:'simulate',segment:'YOP-07',scenario:'fiber'});N.scan(t.store);
 let i=incidentOf(t,'YOP-07');N.operate(t.store,t.chef,{type:'approve',id:i.id,version:i.version,note:'ok'});
 i=incidentOf(t,'YOP-07');N.operate(t.store,t.chef,{type:'dispatch',id:i.id,version:i.version,technician:'ibrahim',safety:true});
 i=incidentOf(t,'YOP-07');N.operate(t.store,t.ibrahim,{type:'advance',id:i.id,version:i.version});return incidentOf(t,'YOP-07');
}
const card=(t,key)=>W.overview(t.store,t.chef).queue.find(x=>x.key===key);

test('« Je suis bloqué » du technicien remonte en tête chez le superviseur, avec ses mots',async()=>{
 const t=await seeded();
 try{
  const i=mission(t),c=card(t,'incident:'+i.id);
  W.action(t.store,t.ibrahim,{type:'note',key:c.key,version:c.version,sourceVersion:c.sourceVersion,body:'Bloqué : Il me faut une nacelle.'});
  const f=S.bilan(t.store,t.chef).findings.find(x=>x.key.startsWith('message:'+i.id));
  assert.ok(f,'le blocage est repéré');assert.equal(f.level,'critique');assert.match(f.title,/Ibrahim est bloqué/);assert.match(f.cause,/nacelle/);assert.equal(f.go.incidentId,i.id);
  assert.equal(S.bilan(t.store,t.chef).findings[0].key,f.key,'le blocage passe en premier');
 }finally{t.close();}
});

test('Après « C’est réparé », le superviseur reçoit « Réparation à vérifier » en tête',async()=>{
 const t=await seeded();
 try{
  let i=mission(t);N.operate(t.store,t.ibrahim,{type:'advance',id:i.id,version:i.version});i=incidentOf(t,'YOP-07');
  N.operate(t.store,t.ibrahim,{type:'advance',id:i.id,version:i.version});i=incidentOf(t,'YOP-07');assert.equal(i.status,'verifying');
  const list=S.bilan(t.store,t.chef).findings,f=list.find(x=>x.incidentId===i.id&&/Réparation à vérifier/.test(x.title));
  assert.ok(f,'alerte présente');assert.equal(f.level,'critique');assert.equal(f.go.label,'Vérifier le rétablissement');assert.match(f.cause+f.advice,/Ibrahim/);
  assert.equal(list[0].level,'critique');
 }finally{t.close();}
});

test('Valider le plan depuis la page Superviseur : la carte donne la version pour valider sur place',async()=>{
 const t=await seeded();
 try{
  N.operate(t.store,t.chef,{type:'simulate',segment:'YOP-07',scenario:'fiber'});N.scan(t.store);
  const f=S.bilan(t.store,t.chef).findings.find(x=>x.go.label==='Valider le plan'&&x.segment==='YOP-07'),i=incidentOf(t,'YOP-07');
  assert.equal(f.go.version,i.version);
  N.operate(t.store,t.chef,{type:'approve',id:f.go.incidentId,version:f.go.version,note:'Plan validé depuis la page Superviseur.'});
  assert.equal(incidentOf(t,'YOP-07').status,'approved');
 }finally{t.close();}
});

test('Les clients qui attendent un conseiller se voient chez le superviseur ; le dossier client dit qui est le client',async()=>{
 const t=await seeded();
 try{
  const waiting=t.store.all("SELECT ticket_id FROM support_shares WHERE active=1 AND assignee IS NULL AND status='submitted'");
  const f=S.bilan(t.store,t.chef).findings.find(x=>x.key==='clients:attente');
  if(waiting.length){assert.ok(f);assert.match(f.title,new RegExp('^'+waiting.length+' client'));}else assert.equal(f,undefined);
  const ticket=W.overview(t.store,t.kader).queue.find(x=>x.kind==='ticket'&&/lent/i.test(x.title));
  assert.ok(ticket,'dossier « Internet très lent le soir »');
  assert.equal(ticket.client.name,'Awa Koné');assert.ok(ticket.client.zone);assert.match(ticket.client.advice,/console/);
  assert.doesNotMatch(ticket.suggestion.body,/télémétrie/);
  // Prendre en charge : la prochaine étape dit quoi faire.
  W.action(t.store,t.kader,{type:'claim',key:ticket.key,version:ticket.version,sourceVersion:ticket.sourceVersion,confirm:true});
  assert.match(W.overview(t.store,t.kader).queue.find(x=>x.key===ticket.key).nextStep,/Faire avancer/);
 }finally{t.close();}
});

test('Fidélité et « Clients à garder » comptent les mêmes clients',async()=>{
 const t=await seeded();
 try{
  const a=require('./fidelite.cjs').summary(t.store,t.chef).clients,b=require('./retention.cjs').scores(t.store,t.chef).total;
  assert.equal(a,b);
 }finally{t.close();}
});
