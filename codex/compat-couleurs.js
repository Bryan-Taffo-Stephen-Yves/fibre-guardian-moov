/* Couleurs sur les téléphones plus anciens (iPhone avant iOS 16.2, vieux Android).
   Nos feuilles de style mélangent les couleurs Moov avec color-mix(). Un navigateur qui ne connaît pas color-mix()
   ignore la ligne entière : les fonds colorés disparaissent et il reste du texte blanc sur fond clair.
   Ici, seulement sur ces navigateurs, on relit chaque feuille de style, on calcule nous-mêmes chaque mélange
   à partir des variables --moov-* (premier plan, moyenne prémultipliée en sRGB) et on remplace la feuille par sa version calculée.
   Les navigateurs récents ne font rien. Pour vérifier sur un ordinateur récent : ajouter ?compat=couleurs à l'adresse. */
(function(){
 'use strict';
 const forced=/[?&]compat=couleurs\b/.test(location.search);
 const native=!!(window.CSS&&CSS.supports&&CSS.supports('color','color-mix(in srgb, red 50%, blue)'));
 if(native&&!forced)return;
 document.documentElement.setAttribute('data-compat-couleurs','1');

 // ---- Petit lecteur de fonctions CSS (parenthèses équilibrées) ----
 function closeParen(s,open){let d=0;for(let i=open;i<s.length;i++){const c=s[i];if(c==='(')d++;else if(c===')'){d--;if(!d)return i;}}return -1;}
 function splitTop(s){const out=[];let d=0,start=0;for(let i=0;i<s.length;i++){const c=s[i];if(c==='(')d++;else if(c===')')d--;else if(c===','&&!d){out.push(s.slice(start,i));start=i+1;}}out.push(s.slice(start));return out.map(x=>x.trim());}

 // ---- Les variables : la dernière définition sur :root, sinon la première trouvée ailleurs ----
 const rootDefs={},anyDefs={};
 function collect(css){
  const re=/([^{}]+)\{([^{}]*)\}/g;let m;
  while((m=re.exec(css))){const sel=m[1].trim(),body=m[2];const isRoot=/^(:root|html)$/.test(sel);
   const dr=/(--[\w-]+)\s*:\s*([^;]+)/g;let d;
   while((d=dr.exec(body))){const name=d[1],val=d[2].trim();if(isRoot)rootDefs[name]=val;else if(!(name in anyDefs))anyDefs[name]=val;}}
 }
 function lookup(name){return name in rootDefs?rootDefs[name]:anyDefs[name];}

 // ---- Couleurs ----
 const NAMED={transparent:[0,0,0,0],white:[255,255,255,1],black:[0,0,0,1],red:[255,0,0,1],blue:[0,0,255,1]};
 function parseColor(t){
  t=t.trim().toLowerCase();
  if(NAMED[t])return NAMED[t].slice();
  let m=t.match(/^#([0-9a-f]{3,8})$/);
  if(m){let h=m[1];if(h.length<6)h=h.split('').map(c=>c+c).join('');const n=k=>parseInt(h.slice(k,k+2),16);return [n(0),n(2),n(4),h.length>=8?n(6)/255:1];}
  m=t.match(/^rgba?\(([^)]*)\)$/);
  if(m){const p=m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);if(p.length>=3&&p.every(x=>!isNaN(x)))return [p[0],p[1],p[2],p.length>3?p[3]:1];}
  return null;
 }
 function fmt(c){if(c[3]<=0)return 'transparent';const r=c.slice(0,3).map(x=>Math.max(0,Math.min(255,Math.round(x))));return 'rgb'+'a('+r.join(',')+','+(+c[3].toFixed(3))+')';}

 // ---- Remplacer var() et color-mix() par leur valeur ----
 function resolveVars(s,depth){
  if(depth>12)return s;
  let i;
  while((i=s.indexOf('var('))>=0){
   const end=closeParen(s,i+3);if(end<0)break;
   const args=splitTop(s.slice(i+4,end)),name=args[0],fb=args.length>1?args.slice(1).join(','):'';
   let v=lookup(name);if(v==null||v==='')v=fb;
   v=resolveAll(v||'',depth+1);
   s=s.slice(0,i)+v+s.slice(end+1);
  }
  return s;
 }
 function mix(argText,depth){
  const parts=splitTop(argText);if(parts.length!==3)return null;
  const side=t=>{t=resolveAll(t,depth+1).trim();const m=t.match(/^(.*?)\s+(-?[\d.]+)%$/)||t.match(/^(-?[\d.]+)%\s+(.*)$/);
   if(!m)return {c:parseColor(t),p:null};
   return /%$/.test(t)?{c:parseColor(m[1]),p:+m[2]}:{c:parseColor(m[2]),p:+m[1]};};
  const a=side(parts[1]),b=side(parts[2]);if(!a.c||!b.c)return null;
  let p1=a.p,p2=b.p;
  if(p1==null&&p2==null){p1=50;p2=50;}else if(p1==null)p1=100-p2;else if(p2==null)p2=100-p1;
  const sum=p1+p2;if(sum<=0)return null;
  const w1=p1/sum,w2=p2/sum;
  const alpha=a.c[3]*w1+b.c[3]*w2;
  let out;
  if(alpha<=0)out=[0,0,0,0];
  else out=[0,1,2].map(k=>(a.c[k]*a.c[3]*w1+b.c[k]*b.c[3]*w2)/alpha).concat(alpha*(sum<100?sum/100:1));
  return fmt(out);
 }
 function resolveAll(s,depth){
  depth=depth||0;if(depth>12)return s;
  s=resolveVars(s,depth);
  let i;
  while((i=s.indexOf('color-mix('))>=0){
   const end=closeParen(s,i+9);if(end<0)break;
   const v=mix(s.slice(i+10,end),depth);
   s=s.slice(0,i)+(v||'currentColor')+s.slice(end+1);
  }
  return s;
 }

 // ---- Réécrire une feuille : seules les déclarations qui contiennent color-mix() changent ----
 function rewrite(css,href){
  css=css.replace(/\/\*[\s\S]*?\*\//g,'');
  css=css.replace(/url\((['"]?)([^'")]+)\1\)/g,(all,q,u)=>/^(data:|https?:|\/|#)/.test(u)?all:'url('+q+new URL(u,href).href+q+')');
  return css.replace(/([{;]\s*)([-\w]+)\s*:\s*([^;{}]*color-mix\([^;{}]*)/g,(all,pre,prop,val)=>{
   const important=/!important\s*$/.test(val);const v=resolveAll(val.replace(/!important\s*$/,''),0).trim();
   return pre+prop+':'+v+(important?' !important':'');
  });
 }

 const links=[...document.querySelectorAll('link[rel=stylesheet]')].filter(l=>l.href&&new URL(l.href).origin===location.origin);
 Promise.all(links.map(l=>fetch(l.href,{credentials:'same-origin'}).then(r=>r.ok?r.text():'').catch(()=>''))).then(texts=>{
  texts.forEach(t=>collect(t.replace(/\/\*[\s\S]*?\*\//g,'')));
  links.forEach((l,i)=>{
   const t=texts[i];if(!t||t.indexOf('color-mix(')<0)return;
   const st=document.createElement('style');st.setAttribute('data-compat-de',l.getAttribute('href'));
   st.textContent=rewrite(t,l.href);
   l.parentNode.insertBefore(st,l.nextSibling);l.disabled=true;l.media='not all';
  });
 });
})();
