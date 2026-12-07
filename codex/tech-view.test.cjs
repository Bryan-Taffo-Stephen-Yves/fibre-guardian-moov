'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
test('Le technicien arrive sur « Mes missions » et passe par les actions vérifiées du serveur',()=>{
 const context={window:{},React:{createElement(){},useState(){},useEffect(){},useRef(){}}};vm.runInNewContext(read('tech-view.js'),context);
 assert.equal(typeof context.window.FGTech.App,'function');
 const view=read('tech-view.js');assert.match(view,/api\('\/noc\/workspace'\)/);assert.match(view,/'\/noc\/workspace\/action'/);
 for(const label of ['Je pars','Je suis arrivé','C’est réparé'])assert.ok(view.includes(label),label);
 const journey=read('journey.js');assert.match(journey,/user\.role==='technician'&&window\.FGTech&&!LAB/);
 const boot=read('bootstrap.js');assert.ok(boot.indexOf("'tech-view.js'")>0&&boot.indexOf("'tech-view.js'")<boot.indexOf("'journey.js'"));
});
test('Une réparation et une installation suivent le même modèle : une carte, un bouton qui dit la prochaine action',()=>{
 const view=read('tech-view.js');
 // Les deux parcours passent par la même carte et gardent les contrôles du serveur.
 assert.match(view,/function card\(/);assert.match(view,/function repair\(/);assert.match(view,/function installCard\(/);
 assert.match(view,/api\('\/tech\/installations','POST'/);assert.match(view,/confirm:true/);
 for(const label of ['Fibre installée','Ouvrir l’itinéraire','Aucune mission pour l’instant.','Vous serez prévenu ici.'])assert.ok(view.includes(label),label);
 // Un bouton grisé dit toujours pourquoi.
 for(const why of ['Cochez d’abord','Dites d’abord ce que vous avez fait','Ce bouton s’active à votre arrivée chez le client'])assert.ok(view.includes(why),why);
 assert.match(view,/disabled:!!busy\|\|!!why/);
 // Se déconnecter demande une confirmation ; les consignes de navigateur sont repliées.
 assert.ok(view.includes('Vous déconnecter ?'));assert.match(view,/onClick:\(\)=>LV\(true\)/);assert.doesNotMatch(view,/tv-icon-btn',onClick:onLogout/);
 assert.match(view,/h\('details',\{className:'tv-fold'/);
 // Rien d'interdit à l'écran, et l'écran principal n'envoie plus vers une autre interface.
 for(const banned of ['simulé','fictif','Alexa','Vue complète','dBm'])assert.ok(!view.includes(banned),banned);
 const css=read('tech-view.css');assert.match(css,/\.tv-icon-btn\{[^}]*width:48px;height:48px/);assert.match(css,/\.tv-chip-btn\{[^}]*min-height:48px/);assert.match(css,/\.tv-btn\{[^}]*min-height:48px/);
 assert.doesNotMatch(css,/#[0-9a-fA-F]{3,8}\b|rgba?\(/,'couleurs de marque uniquement');
});
