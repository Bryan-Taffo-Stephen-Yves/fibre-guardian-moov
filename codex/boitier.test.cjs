'use strict';
// Boîtier Guardian : jeton par boîtier, état lu dans l'accueil du client, phrases enregistrées pour chaque cas.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createGuardianServer}=require('./pilot-server.cjs'),journey=require('./journey-store.cjs'),BX=require('./boitier.cjs');

const TOKEN='jeton-boitier-essai-0123456789';
async function setup(env={GUARDIAN_BOITIERS:'awa@example.test:'+TOKEN}){
 const server=createGuardianServer({db:':memory:',env,onError:()=>{}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,store=server.guardianStore;
 const r=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'awa@example.test',password:'boitier-password-1234',name:'Awa'})});
 const d=await r.json(),who={id:d.user.id,csrf:d.user.csrf,cookie:r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
 await fetch(base+'/api/journey/start',{method:'POST',headers:{'Content-Type':'application/json',Cookie:who.cookie,'X-CSRF-Token':who.csrf},body:'{}'});
 const box=async(token=TOKEN)=>{const x=await fetch(base+'/api/boitier/etat',{headers:token?{Authorization:'Bearer '+token}:{}});return {status:x.status,data:await x.json()};};
 return {server,store,base,who,box};
}

test('Réglage : seuls les jetons longs et bien écrits sont gardés',()=>{
 const list=BX.config({GUARDIAN_BOITIERS:'a@b.ci:court, pas-un-email:'+TOKEN+', Awa@Example.test:'+TOKEN+',x@y.ci:'+TOKEN+'!'});
 assert.equal(list.length,1);assert.equal(list[0].email,'awa@example.test');
 assert.equal(BX.owner(list,'Bearer '+TOKEN),'awa@example.test');
 assert.equal(BX.owner(list,'Bearer '+TOKEN+'x'),null);assert.equal(BX.owner(list,TOKEN),null);assert.equal(BX.owner([], 'Bearer '+TOKEN),null);
 assert.deepEqual(BX.config({}),[]);
});

test('État : la cause la plus grave passe en premier, avec la bonne phrase',()=>{
 const now=Date.now(),base={metrics:{state:'stable',connected:3},homeZone:{zone:'Yopougon · Niangon'}};
 assert.deepEqual([BX.etat(null).code,BX.etat(null).couleur],['ok','vert']);
 let e=BX.etat({...base,sharedIncident:{status:'proposed',zone:'Yopougon · Niangon'}});
 assert.equal(e.code,'incident_zone');assert.equal(e.couleur,'rouge');assert.equal(e.bips,3);assert.match(e.texte,/Yopougon/);
 e=BX.etat({...base,sharedIncident:{status:'proposed',zone:'Bingerville · Centre'}});
 assert.equal(e.son,10,'commune sans phrase : la phrase générale du quartier');
 assert.equal(BX.etat({...base,sharedIncident:{status:'en_route',technician:'yao',zone:'Cocody · Palmeraie'}}).code,'technicien');
 assert.equal(BX.etat({...base,metrics:{state:'panne'}}).code,'fibre_coupee');
 assert.equal(BX.etat({...base,metrics:{state:'éteinte'}}).code,'courant');
 assert.equal(BX.etat({...base,suspended:{amount:20000}}).code,'suspendue');
 assert.equal(BX.etat({...base,simBusy:{until:now+60000}},{now}).code,'sature');
 const crowd=BX.etat({...base,metrics:{state:'dégradée',connected:8}});assert.equal(crowd.code,'trop_appareils');assert.equal(crowd.couleur,'orange');assert.equal(crowd.bips,1);
 assert.equal(BX.etat({...base,metrics:{state:'dégradée',connected:2}}).code,'lente');
 assert.equal(BX.etat(base).code,'ok');
});

test('Chaque phrase a son numéro unique et son fichier son pour la carte microSD',()=>{
 const ns=BX.PHRASES.map(p=>p.n);
 assert.equal(new Set(ns).size,ns.length);
 for(const p of BX.PHRASES){assert.ok(p.texte.length<=180,'phrase courte : '+p.code);assert.ok(fs.statSync(path.join(__dirname,'boitier','carte-sd','mp3',String(p.n).padStart(4,'0')+'.mp3')).size>1000,'son '+p.n);}
 // Le programme du boîtier joue ces numéros-là : ils doivent y être écrits pareil.
 const ino=fs.readFileSync(path.join(__dirname,'boitier','guardian-boitier','guardian-boitier.ino'),'utf8');
 for(const code of ['bonjour','retour','fibre_coupee','courant','test'])assert.match(ino,new RegExp('SON_'+code.toUpperCase()+'\\s*=\\s*'+BX.PHRASES.find(p=>p.code===code).n+'\\b'));
 assert.doesNotMatch(ino,/const char\s*\*?\s*(WIFI_MOT_DE_PASSE|JETON)\s*\[?\]?\s*=\s*"[^"]{8,}"/,'aucun secret écrit dans le programme');
});

test('Le boîtier lit l’état de son client avec son jeton, et rien sans',async()=>{
 const t=await setup();
 try{
  assert.equal((await t.box(null)).status,401);
  assert.equal((await t.box('mauvais-jeton-0123456789abcdef')).status,401);
  let r=await t.box();
  assert.equal(r.status,200);assert.equal(r.data.code,'ok');assert.equal(r.data.couleur,'vert');assert.ok(r.data.at);
  // La box est éteinte (scène « Box éteinte » de la Régie) : lumière rouge et phrase « coupure de courant ».
  const st=journey.get(t.store,t.who.id);st.simBoxOff={until:Date.now()+60000};journey.put(t.store,t.who.id,st);
  r=await t.box();assert.equal(r.data.code,'courant');assert.equal(r.data.couleur,'rouge');assert.equal(r.data.son,5);
  // Le simulateur du navigateur voit exactement la même chose, avec la session du client.
  const m=await fetch(t.base+'/api/boitier/moi',{headers:{Cookie:t.who.cookie}});const d=await m.json();
  assert.equal(m.status,200);assert.equal(d.code,'courant');
  assert.equal((await fetch(t.base+'/api/boitier/moi')).status,401,'sans session, rien');
  assert.equal((await fetch(t.base+'/api/boitier/etat',{method:'POST',headers:{Authorization:'Bearer '+TOKEN,'Content-Type':'application/json'},body:'{}'})).status,405);
 }finally{t.server.close();}
});

test('Sans réglage GUARDIAN_BOITIERS, aucun boîtier n’est accepté',async()=>{
 const t=await setup({});
 try{assert.equal((await t.box()).status,401);}finally{t.server.close();}
});
