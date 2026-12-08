'use strict';
// Guide « Mon rôle » (audit des portails, 8 décembre 2026) : chaque rôle Moov a un guide complet, en mots simples.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'role-guide.js'),'utf8');
const ctx={window:{},React:{createElement:()=>null,useState:v=>[v,()=>{}],useEffect:()=>{},useRef:()=>({}),Fragment:'f'},localStorage:{getItem:()=>null,setItem:()=>{}},document:{}};
vm.runInNewContext(src,ctx);
const G=ctx.window.FGRoleGuide;
test('Les 4 rôles ont un guide : rôle, gestes, ce qu’ils ne font pas, situations',()=>{
 for(const r of ['agent','supervisor','technician','admin']){const g=G.ROLES[r];assert.ok(g,r);assert.ok(g.role.length>10);assert.ok(g.does.length>=2&&g.does.length<=3,r);assert.ok(g.not.length>=1);assert.ok(g.cases.length>=3,r);}
});
test('Le circuit d’une panne place chaque rôle au moins une fois',()=>{
 for(const r of ['agent','supervisor','technician','admin'])assert.ok(G.CIRCUIT.some(([,,who])=>who.includes(r)),r);
});
test('Aucun mot technique interdit ni nom d’un autre assistant',()=>{
 const text=JSON.stringify([G.ROLES,G.CIRCUIT]);
 for(const w of [/simulé/i,/fictif/i,/LLM/,/Alexa/i,/moteur à règles/i,/SMS envoyé/i])assert.ok(!w.test(text),String(w));
});
test('Le guide est chargé dans l’application et dans les deux portails',()=>{
 assert.match(fs.readFileSync(path.join(__dirname,'bootstrap.js'),'utf8'),/'role-guide\.js'/);
 assert.match(fs.readFileSync(path.join(__dirname,'index.html'),'utf8'),/role-guide\.css/);
 assert.match(fs.readFileSync(path.join(__dirname,'noc-view.js'),'utf8'),/FGRoleGuide\.Button/);
 assert.match(fs.readFileSync(path.join(__dirname,'tech-view.js'),'utf8'),/FGRoleGuide\.Button/);
 assert.ok(!/#[0-9a-f]{3,6}\b/i.test(fs.readFileSync(path.join(__dirname,'role-guide.css'),'utf8')),'couleurs de marque seulement');
});
