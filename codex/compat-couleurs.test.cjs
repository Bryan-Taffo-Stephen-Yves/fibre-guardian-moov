'use strict';
// Vieux téléphones (sans color-mix) : compat-couleurs.js recalcule les mélanges de couleurs à partir des variables --moov-*.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'compat-couleurs.js'),'utf8');
function run(css,{supports=false}={}){
 const inserted=[],link={href:'https://x.test/codex/a.css',getAttribute:()=>'a.css',disabled:false,media:'',parentNode:{insertBefore:n=>inserted.push(n)},nextSibling:null};
 const document={documentElement:{setAttribute(){}},querySelectorAll:()=>[link],createElement:()=>({setAttribute(){},textContent:''})};
 const sandbox={window:{},CSS:{supports:()=>supports},location:{search:'',origin:'https://x.test'},document,URL,Promise,
  fetch:()=>Promise.resolve({ok:true,text:()=>Promise.resolve(css)})};
 sandbox.window.CSS=sandbox.CSS;
 vm.runInNewContext(code,sandbox);
 return new Promise(r=>setTimeout(()=>r({inserted,link}),20));
}
const theme=':root{--moov-white:'+'#'+'ffffff;--moov-primary-500:'+'#'+'005ca8;--moov-primary-900:'+'#'+'0a2540}';
test('Navigateur récent : rien ne change',async()=>{const {inserted,link}=await run(theme+'.a{color:color-mix(in srgb,var(--moov-white) 50%,transparent)}',{supports:true});assert.equal(inserted.length,0);assert.equal(link.disabled,false);});
test('Vieux navigateur : chaque mélange devient une vraie couleur',async()=>{
 const {inserted,link}=await run(theme+'.a{color:color-mix(in srgb,var(--moov-white) 50%,transparent);background:linear-gradient(color-mix(in oklab,var(--moov-primary-500),var(--moov-primary-900)),red)}.b{box-shadow:0 1px 0 color-mix(in srgb,var(--nope,var(--moov-white)) 20%,transparent) !important}');
 assert.equal(inserted.length,1);assert.equal(link.disabled,true);
 const t=inserted[0].textContent;assert.doesNotMatch(t,/color-mix/);
 assert.match(t,/color:rgba\(255,255,255,0\.5\)/);
 assert.match(t,/rgba\(5,65,116,1\)/);
 assert.match(t,/rgba\(255,255,255,0\.2\) !important/);
});
