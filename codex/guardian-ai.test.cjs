'use strict';
// Guardian rédigé par Claude : faux transport (aucun appel réseau), repli silencieux sur le moteur à règles.
const {test,afterEach}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const ai=require('./guardian-ai.cjs'),envFile=require('./env-file.cjs');
const {createGuardianServer}=require('./pilot-server.cjs');
const KEY='sk-ant-test-0000000000000000000000';

afterEach(()=>{ai.setTransport(null);delete process.env.ANTHROPIC_API_KEY;});

async function client(){
 const server=createGuardianServer({db:':memory:',onError:()=>{}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const res=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'ia@example.test',password:'ia-password-1234',name:'Awa Test'})});
 const {user}=await res.json(),cookie=res.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
 const request=async(p,body)=>{const r=await fetch(base+'/api'+p,{method:body?'POST':'GET',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':user.csrf},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()};};
 let state=(await request('/journey/start',{})).data.state;
 const action=async data=>{const r=await request('/journey/action',{version:state.version,...data});if(r.status===200)state=r.data.state;return r;};
 return {server,request,action,get state(){return state;}};
}
const reply=text=>async()=>({ok:true,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text}]})});

test('Sans clé : la réponse du moteur à règles est gardée, sans appel ni avertissement',async()=>{
 let calls=0;ai.setTransport(async()=>{calls++;throw new Error('ne doit pas être appelé');});
 const c=await client();
 try{
  await c.action({type:'scenario',value:'slow'});
  await c.action({type:'chat',text:'Ma connexion est lente'});
  assert.equal(calls,0);assert.equal(c.state.messages.at(-1).action,'reboot');assert.match(c.state.messages.at(-1).text,/redémarrer/);
  assert.equal((await c.request('/health')).data.assistant,'regles');
 }finally{c.server.close();}
});

test('Avec clé : la réponse rédigée remplace le texte, les faits et l’action restent ceux du moteur',async()=>{
 process.env.ANTHROPIC_API_KEY=KEY;let sent;
 ai.setTransport(async(url,init)=>{sent={url,init,body:JSON.parse(init.body)};return reply('Bonjour Awa, votre débit est tombé à 12 Mbps alors que votre forfait prévoit 100 Mbps. Vos appareils ne sont pas en cause. Je vous propose de redémarrer votre box à distance.')();});
 const c=await client();
 try{
  await c.action({type:'scenario',value:'slow'});
  await c.action({type:'chat',text:'Internet rame ce soir'});
  const last=c.state.messages.at(-1);
  assert.match(last.text,/^Bonjour Awa, votre débit est tombé à 12 Mbps/);assert.equal(last.action,'reboot');assert.ok(last.facts.length>0);
  assert.equal(sent.url,'https://api.anthropic.com/v1/messages');
  assert.equal(sent.init.headers['x-api-key'],KEY);assert.equal(sent.init.headers['anthropic-beta'],'server-side-fallback-2026-07-01');
  assert.equal(sent.body.model,'claude-opus-5-5');assert.equal(sent.body.fallbacks,'default');assert.deepEqual(sent.body.output_config,{effort:'low'});
  assert.match(sent.body.messages[0].content,/Internet rame ce soir/);assert.match(sent.body.messages[0].content,/Débit disponible : 12 Mb\/s/);
  assert.ok(!JSON.stringify(c.state).includes(KEY),'la clé ne sort jamais du serveur');
  assert.equal((await c.request('/health')).data.assistant,'claude');
 }finally{c.server.close();}
});

test('Garde-fous : chiffre inventé, refus, erreur ou délai : repli sur le moteur à règles',async()=>{
 process.env.ANTHROPIC_API_KEY=KEY;
 const cases=[
  reply('Votre débit est de 12 Mbps. Je vous offre 5000 FCFA de remise et un redémarrage.'),
  async()=>({ok:true,json:async()=>({stop_reason:'refusal',content:[]})}),
  async()=>({ok:false,status:529,json:async()=>({})}),
  async()=>{const e=new Error('délai');e.name='TimeoutError';throw e;},
  reply('En tant qu’IA, je vous conseille de redémarrer la box.')
 ];
 for(const transport of cases){
  ai.setTransport(transport);const c=await client();
  try{
   await c.action({type:'scenario',value:'slow'});const r=await c.action({type:'chat',text:'Ma connexion est lente'});
   assert.equal(r.status,200);assert.match(c.state.messages.at(-1).text,/^Votre débit est tombé à 12 Mb\/s/);
  }finally{c.server.close();}
 }
});

test('guard : chiffres, longueur, vouvoiement et vocabulaire',()=>{
 const src=['Débit disponible : 12 Mbps','Forfait : 100 Mbps, 25 000 FCFA par mois'];
 assert.ok(ai.guard('Votre forfait de 25 000 FCFA prévoit 100 Mbps, vous recevez 12 Mbps.',src).ok);
 assert.equal(ai.guard('Vous avez 48 Mbps.',src).ok,false);
 assert.equal(ai.guard('Tu devrais redémarrer ta box maintenant.',src).ok,false);
 assert.equal(ai.guard('Voici :\n- redémarrez la box\n- attendez',src).ok,false);
 assert.equal(ai.guard('Phrase une. Phrase deux. Phrase trois. Phrase quatre. Phrase cinq. Phrase six.',src).ok,false);
 assert.equal(ai.guard('Le mode démo est simulé, redémarrez la box.',src).ok,false);
});

test('Budget : au-delà de 20 réponses rédigées en 10 minutes, retour au moteur à règles',async()=>{
 process.env.ANTHROPIC_API_KEY=KEY;let calls=0;
 ai.setTransport(async()=>{calls++;return reply('Bonjour, votre connexion est stable et vos appareils fonctionnent bien.')();});
 const c=await client();
 try{for(let i=0;i<22;i++)await c.action({type:'chat',text:'Comment va ma connexion ?'});assert.equal(calls,20);}
 finally{c.server.close();}
});

test('Fichier .env local : lu sans écraser une variable déjà définie, BOM et CRLF du Bloc-notes acceptés',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fg-env-'));
 try{
  fs.writeFileSync(path.join(dir,'.env'),'﻿# Ma clé\r\nANTHROPIC_API_KEY="sk-ant-local-123"\r\nGUARDIAN_PORT=9000\r\n');
  const env={GUARDIAN_PORT:'8186'},r=envFile.load(dir,env);
  assert.equal(env.ANTHROPIC_API_KEY,'sk-ant-local-123');assert.equal(env.GUARDIAN_PORT,'8186');assert.deepEqual(r.applied,['ANTHROPIC_API_KEY']);
  fs.renameSync(path.join(dir,'.env'),path.join(dir,'.env.txt'));const env2={};envFile.load(dir,env2);assert.equal(env2.ANTHROPIC_API_KEY,'sk-ant-local-123');
  assert.deepEqual(envFile.load(fs.mkdtempSync(path.join(os.tmpdir(),'fg-vide-')),{}),{file:null,applied:[]});
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Le fichier .env est ignoré par git et par l’image Docker',()=>{
 const root=path.resolve(__dirname,'..');
 assert.match(fs.readFileSync(path.join(root,'.gitignore'),'utf8'),/^\.env$/m);
 assert.match(fs.readFileSync(path.join(root,'.dockerignore'),'utf8'),/^\*\*\/\.env$/m);
 assert.ok(!fs.readFileSync(path.join(__dirname,'guardian-ai.cjs'),'utf8').includes('sk-ant-'),'aucune clé dans le code');
});

test('Baoulé : Guardian reconnaît la langue, répond en français et écrit la même réponse en baoulé ; la voix reste en français',async()=>{
 process.env.ANTHROPIC_API_KEY=KEY;const bodies=[];
 ai.setTransport(async(url,init)=>{const b=JSON.parse(init.body);bodies.push(b);
  if(b.output_config?.format?.schema?.properties?.lang)return reply(JSON.stringify({lang:'baoule',french:'Mon internet ne marche plus.'}))();
  return reply(JSON.stringify({reponse:'Votre box reçoit 100 Mb/s et aucune panne n’est signalée. Le souci vient sans doute d’un appareil, mais je ne peux pas encore le prouver. On redémarre la box à distance ?',traduction:'A box’n su nyan 100 Mb/s. Panne fi nun i klɔ’n nun. Ɔ kunngɔ box’n ?'}))();});
 const c=await client();
 try{
  await c.action({type:'chat',text:'N internet’n w’a yo junman'});
  const [q,a]=c.state.messages.slice(-2);
  assert.equal(q.lang,'baoule');assert.equal(q.meaning,'Mon internet ne marche plus.');
  assert.match(a.text,/^Votre box reçoit 100 Mb\/s/);assert.deepEqual(a.local,{lang:'baoule',text:'A box’n su nyan 100 Mb/s. Panne fi nun i klɔ’n nun. Ɔ kunngɔ box’n ?'});
  const last=bodies.at(-1);assert.match(last.system,/a écrit en baoulé/);assert.equal(last.output_config.format.schema.required.join(),'reponse,traduction');
 }finally{c.server.close();}
});

test('Langues locales : une traduction qui invente un chiffre est écartée, la réponse française reste',()=>{
 assert.equal(ai.guardLocal('A box’n su nyan 100 Mb/s.','Votre box reçoit 100 Mb/s.'),'A box’n su nyan 100 Mb/s.');
 assert.equal(ai.guardLocal('A box’n su nyan 300 Mb/s.','Votre box reçoit 100 Mb/s.'),null);
 assert.equal(ai.guardLocal('**gras**','Bonjour.'),null);
 const L=require('./langues.cjs');
 assert.equal(L.frenchish('Mon internet ne marche plus'),true);
 assert.equal(L.frenchish('N internet’n w’a yo junman'),false);
 assert.equal(L.frenchish('Bonjour'),true,'un seul mot : on ne dérange pas Claude');
 assert.equal(L.frenchish('Hello'),false,'un bonjour en anglais part chez Claude');
 assert.equal(L.frenchish('Hi, my internet is not working'),false);
 assert.equal(L.frenchish('Mon wifi est slow'),true,'du français mélangé reste du français');
});

// Dossier d'installation : Guardian regarde les deux photos et rend un verdict fermé {verdict, photo, reason}.
const IMG='data:image/jpeg;base64,'+Buffer.from('photo de test').toString('base64');
const DOUBT={verdict:'doubt',photo:null,reason:'indisponible'};
test('Dossier : sans clé, photo illisible ou IA coupée : « doubt », sans aucun appel',async()=>{
 let calls=0;ai.setTransport(async()=>{calls++;throw new Error('ne doit pas être appelé');});
 assert.deepEqual(await ai.checkDossier(IMG,IMG),DOUBT,'sans clé');
 process.env.ANTHROPIC_API_KEY=KEY;
 assert.deepEqual(await ai.checkDossier('pas une photo',IMG),DOUBT);assert.deepEqual(await ai.checkDossier(IMG,null),DOUBT);
 process.env.GUARDIAN_AI='0';try{assert.deepEqual(await ai.checkDossier(IMG,IMG),DOUBT);}finally{delete process.env.GUARDIAN_AI;}
 assert.equal(calls,0);
});

test('Dossier : les deux photos partent avec la consigne de ne rien lire de la pièce ; verdicts ok et redo (chaque code)',async()=>{
 process.env.ANTHROPIC_API_KEY=KEY;let sent;const answer=o=>{ai.setTransport(async(url,init)=>{sent={url,init,body:JSON.parse(init.body)};return reply(JSON.stringify(o))();});};
 answer({verdict:'ok',photo:'aucune',reason:'conforme'});
 assert.deepEqual(await ai.checkDossier(IMG,IMG),{verdict:'ok',photo:null,reason:'conforme'});
 assert.equal(sent.url,'https://api.anthropic.com/v1/messages');assert.equal(sent.body.model,'claude-opus-5-5');assert.equal(sent.body.fallbacks,'default');assert.equal(sent.init.headers['x-api-key'],KEY);
 assert.equal(sent.body.messages[0].content.filter(b=>b.type==='image').length,2);assert.equal(sent.body.messages[0].content.find(b=>b.type==='image').source.media_type,'image/jpeg');
 assert.deepEqual(sent.body.output_config.format.schema.properties.verdict.enum,['ok','redo','doubt']);assert.equal(sent.body.output_config.format.schema.additionalProperties,false);
 assert.match(sent.body.system,/ne lis pas, ne recopie pas et ne renvoie jamais le nom, le numéro/);assert.match(sent.body.system,/Ne juge pas si la pièce est vraie ou fausse/);assert.match(sent.body.system,/au moindre doute/);
 for(const [photo,codes]of [['id',ai.DOSSIER_REASONS.id],['home',ai.DOSSIER_REASONS.home]])for(const reason of codes){
  answer({verdict:'redo',photo,reason});assert.deepEqual(await ai.checkDossier(IMG,IMG),{verdict:'redo',photo,reason});}
 assert.deepEqual([...ai.DOSSIER_REASONS.id,...ai.DOSSIER_REASONS.home],['id_floue','id_coupee','id_pas_une_piece','facade_floue','facade_absente']);
 answer({verdict:'doubt',photo:'id',reason:'doute'});assert.deepEqual(await ai.checkDossier(IMG,IMG),{verdict:'doubt',photo:'id',reason:'doute'});
});

test('Dossier : réponse mal formée, incohérente, refus, erreur ou délai dépassé : « doubt » ; rien des photos ni de la réponse dans les journaux',async()=>{
 process.env.ANTHROPIC_API_KEY=KEY;const logs=[],log=m=>logs.push(m),SECRET='KOUASSI Awa C0012345678';
 const cases=[
  reply('Les photos sont bonnes. Nom : '+SECRET),
  reply(JSON.stringify({verdict:'ok',photo:'aucune',reason:'conforme',nom:SECRET})),
  reply(JSON.stringify({verdict:'ok',photo:'id',reason:'conforme'})),
  reply(JSON.stringify({verdict:'ok',photo:'aucune',reason:'id_floue'})),
  reply(JSON.stringify({verdict:'redo',photo:'home',reason:'id_coupee'})),
  reply(JSON.stringify({verdict:'redo',photo:'aucune',reason:'id_floue'})),
  reply(JSON.stringify({verdict:'redo',photo:'id',reason:SECRET})),
  reply(JSON.stringify({verdict:'vraie_piece',photo:'aucune',reason:'conforme'})),
  reply(JSON.stringify([{verdict:'ok'}])),
  async()=>({ok:true,json:async()=>({stop_reason:'refusal',content:[]})}),
  async()=>({ok:false,status:529,json:async()=>({error:SECRET})}),
  async()=>{const e=new Error('délai');e.name='TimeoutError';throw e;},
  ()=>new Promise(()=>{})
 ];
 for(const [i,transport]of cases.entries()){
  ai.setTransport(transport);const r=await ai.checkDossier(IMG,IMG,{log,timeoutMs:60});
  if(i===1){assert.deepEqual(r,{verdict:'ok',photo:null,reason:'conforme'},'un champ en trop est jeté, jamais renvoyé');continue;}
  assert.equal(r.verdict,'doubt','cas '+i);assert.deepEqual(Object.keys(r),['verdict','photo','reason']);assert.ok(['doute','indisponible'].includes(r.reason));
 }
 const all=logs.join('\n');assert.ok(logs.length>0);assert.equal(all.includes(SECRET),false);assert.equal(all.includes('base64'),false);assert.equal(all.includes(IMG.slice(-12)),false);
 assert.equal(ai.DOSSIER.includes('simul'),false);
});

test('Dossier : le client qui a refusé l’IA dans « Mes données » n’envoie pas ses photos',async()=>{
 process.env.ANTHROPIC_API_KEY=KEY;let calls=0;ai.setTransport(async()=>{calls++;return reply(JSON.stringify({verdict:'ok',photo:'aucune',reason:'conforme'}))();});
 const {Store}=require('./pilot-store.cjs'),D=require('./donnees.cjs'),s=new Store(':memory:');D.migrate(s);
 const u=(await s.register({email:'refus@example.test',name:'Refus IA',password:'dossier-test-password'})).user;
 assert.equal((await ai.checkDossier(IMG,IMG,{store:s,uid:u.id})).verdict,'ok');
 D.choose(s,u.id,{ia:false});assert.deepEqual(await ai.checkDossier(IMG,IMG,{store:s,uid:u.id}),DOUBT);assert.equal(calls,1);
});
