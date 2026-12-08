(function(){
 'use strict';
 // Page d'accueil publique : ce que l'on voit avant de se connecter. Aucune donnée personnelle, aucun appel au serveur.
 const h=React.createElement,{useState:S,useEffect:E,useRef:R}=React;
 const ICONS={spark:'m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z',chat:'M3 4h18v13H8l-5 4ZM7 9h10M7 13h6',truck:'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4M17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4',radar:'M12 12 19 5M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5',devices:'M3 5h13v10H3zM7 19h5M18 9h3v10h-3z',wallet:'M3 7h16v12H3zM3 7l12-4v4M15 13h4',phone:'M8 2h8v20H8zM11 18h2',shield:'m12 3 8 3v6c0 6-8 9-8 9s-8-3-8-9V6Z',arrow:'M4 12h16m-6-6 6 6-6 6',check:'m5 12 4 4L19 6',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-3a8 8 0 0 1 16 0v3',alert:'M12 8v5M12 17h.01M10 3 2 20h20L14 3Z',star:'m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7Z',menu:'M4 7h16M4 12h16M4 17h16',close:'m6 6 12 12M6 18 18 6'};
 function Icon({name,size=22}){return h('svg',{viewBox:'0 0 24 24',width:size,height:size,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:ICONS[name]||ICONS.spark}));}
 function Face({name,size=44}){const P=window.FGRideMap&&window.FGRideMap.Portrait;return h('span',{className:'lp-face',style:{'--s':size+'px'}},P?h(P,{name,size}):h('b',null,name.slice(0,1)));}
 const FEATURES=[
  ['chat','Guardian vous répond','Décrivez votre souci avec vos mots, en français, en nouchi ou en dioula. Guardian vérifie votre box et vous dit quoi faire.','Assistant'],
  ['truck','Le technicien sur la carte','Comme un chauffeur Yango : sa photo, son fourgon, l’heure d’arrivée. Vous pouvez l’appeler ou lui écrire.','Suivi'],
  ['radar','La panne vue avant vous','Guardian regarde chaque quartier toutes les 5 secondes. L’équipe Moov part souvent avant votre premier appel.','Réseau'],
  ['devices','Vos appareils en main','Voyez qui utilise votre Wi-Fi. Limitez, bloquez ou retirez un appareil en un geste.','Maison'],
  ['wallet','Changer d’offre en 1 minute','Passez à un débit plus rapide et payez avec Moov Money, sans vous déplacer.','Offre'],
  ['phone','Même sans internet','Avec le code *144#, suivez la panne et le technicien depuis n’importe quel téléphone.','Toujours là']
 ];
 const STEPS=[['Vous signalez, ou Guardian voit tout seul','Un bouton, une photo si besoin. Souvent, la panne est déjà repérée.'],['Une personne de Moov valide le plan','Guardian propose, l’équipe décide. Rien ne part sans accord.'],['Le technicien arrive, vous le suivez','Carte en direct, appel, message. Puis vous notez l’intervention.']];
 function Phone(){return h('div',{className:'lp-phone','aria-hidden':true},h('div',{className:'lp-phone-screen'},
  h('div',{className:'lp-phone-status'},h('b',null,'09:41'),h('span',null,'Moov  ●●●')),
  h('p',{className:'lp-phone-hello'},'Bonjour Awa'),h('strong',{className:'lp-phone-title'},'On s’occupe de vous.'),
  h('div',{className:'lp-phone-card'},h('svg',{viewBox:'0 0 220 110',className:'lp-phone-map'},h('rect',{width:220,height:110,rx:12,className:'lp-map-bg'}),h('path',{d:'M0 78 Q60 60 110 70 T220 52',className:'lp-map-road'}),h('path',{d:'M40 0 L58 110M150 0 L136 110',className:'lp-map-road thin'}),h('path',{id:'lp-route',d:'M24 92 C60 70 90 80 118 62 S170 40 196 28',className:'lp-map-route'}),h('circle',{cx:196,cy:28,r:7,className:'lp-map-home'}),h('g',{className:'lp-map-van'},h('rect',{x:-9,y:-6,width:18,height:12,rx:3}),h('animateMotion',{dur:'7s',repeatCount:'indefinite',rotate:'auto',path:'M24 92 C60 70 90 80 118 62 S170 40 196 28'}))),
   h('div',{className:'lp-phone-driver'},h(Face,{name:'Koffi N’Guessan',size:38}),h('div',null,h('b',null,'Koffi arrive'),h('small',null,'Fourgon Moov · 5168 JP 01')),h('em',null,'4 min'))),
  h('div',{className:'lp-phone-bubble'},h('span',{className:'lp-orb'}),h('p',null,'Ce n’est pas votre box : la fibre du quartier est coupée. Koffi est en route.')),
  h('div',{className:'lp-phone-eta'},h('div',null,h('small',null,'Retour prévu'),h('b',null,'14 h 30')),h('span',{className:'lp-phone-bar'},h('i'))),
  h('div',{className:'lp-phone-tabs'},['Accueil','Guardian','Appareils','Compte'].map((t,i)=>h('span',{key:t,className:i===0?'on':''},t)))));}
 function Reveal({children,className='',as='section',...rest}){const ref=R(null),[seen,SEEN]=S(false);E(()=>{const el=ref.current;if(!el||!('IntersectionObserver' in window)){SEEN(true);return;}const io=new IntersectionObserver(([e])=>{if(e.isIntersecting){SEEN(true);io.disconnect();}},{threshold:.15});io.observe(el);return()=>io.disconnect();},[]);return h(as,{ref,className:className+' lp-reveal'+(seen?' lp-in':''),...rest},children);}
 // « La box qui s'ouvre » : au défilement, la box Moov se sépare en couches (Wi-Fi, voyants, signal, fibre),
 // chaque couche dit ce que Guardian surveille, puis la box se referme, voyant vert. Dessin en CSS 3D, sans modèle 3D.
 const BOX_STEPS=[
  ['Voici votre box Moov.','Elle a l’air simple. Faites défiler : on l’ouvre ensemble.'],
  ['Le Wi-Fi','Guardian voit chaque appareil connecté chez vous, et les pièces où le signal faiblit.'],
  ['Les voyants','Rouge, orange, qui clignote ? Guardian les lit pour vous et vous dit quoi faire.'],
  ['Le signal','Toutes les 5 secondes, Guardian mesure la lumière qui arrive dans votre box.'],
  ['La fibre','Si la coupure vient de la rue, Guardian le sait avant vous et prévient l’équipe Moov.'],
  ['Tout est vérifié.','La box se referme, voyant vert. Guardian veille sur votre connexion, jour et nuit.']
 ];
 const sv=(cls,kids)=>h('svg',{viewBox:'0 0 240 156',className:'lp-bx-svg '+cls,'aria-hidden':true},kids);
 const LEDS=[['Power','on',20.9],['PON','on',38.1],['LOS','alarm',52.1],['Upgrade','off',72.5],['Internet','on',100.7],['Phone1','off',127.3],['Phone2','off',150.8],['2.4GHz','on',174.3],['5GHz','on',194.7],['WPS','off',210.3],['USB','off',224.4]];
 const FACES={
  fibre:()=>sv('fibre',[h('rect',{key:'b',x:6,y:6,width:228,height:144,rx:18,className:'bx-base'}),h('rect',{key:'p',x:6,y:64,width:22,height:28,rx:5,className:'bx-port'}),h('path',{key:'l',d:'M28 78 H110 Q126 78 126 64 V40',className:'bx-light'}),h('circle',{key:'c',cx:126,cy:36,r:9,className:'bx-onu'})]),
  carte:()=>sv('carte',[h('rect',{key:'b',x:6,y:6,width:228,height:144,rx:18,className:'bx-pcb'}),h('path',{key:'t',id:'bx-trace',d:'M24 120 H80 V92 H150 V48 H214 M40 30 H96 V70 M170 120 V96 H214',className:'bx-trace'}),h('rect',{key:'k',x:96,y:58,width:56,height:44,rx:7,className:'bx-chip'}),h('circle',{key:'d',r:4,className:'bx-pulse'},h('animateMotion',{dur:'2.6s',repeatCount:'indefinite',path:'M24 120 H80 V92 H150 V48 H214'}))]),
  voyants:()=>sv('voyants',[h('rect',{key:'b',x:6,y:6,width:228,height:144,rx:18,className:'bx-leds'}),h('rect',{key:'g',x:10,y:104,width:220,height:40,rx:10,className:'bx-guide'}),LEDS.map(([n,st,x])=>h('g',{key:n},h('circle',{cx:x,cy:118,r:7,className:'bx-led-halo '+st}),h('circle',{cx:x,cy:118,r:3.2,className:'bx-led '+st}),h('text',{x,y:136,className:'bx-led-name'},n)))]),
  wifi:()=>sv('wifi',[h('rect',{key:'b',x:6,y:6,width:228,height:144,rx:18,className:'bx-glass'}),[34,58,82].map((r,i)=>h('path',{key:r,d:`M${120-r} 120 A${r} ${r} 0 0 1 ${120+r} 120`,className:'bx-wave',style:{'--i':i}})),h('circle',{key:'o',cx:120,cy:120,r:6,className:'bx-ap'}),[[44,46],[196,40],[206,104]].map(([x,y],i)=>h('g',{key:'d'+i,transform:`translate(${x} ${y})`},h('rect',{x:-9,y:-7,width:18,height:14,rx:4,className:'bx-dev'})))]),
  capot:()=>sv('capot',[h('defs',{key:'d'},h('linearGradient',{id:'bx-gloss',x1:0,y1:0,x2:1,y2:1},h('stop',{offset:0,style:{stopColor:'var(--moov-white)'}}),h('stop',{offset:.55,style:{stopColor:'var(--moov-neutral-25)'}}),h('stop',{offset:1,style:{stopColor:'var(--moov-neutral-100)'}}))),
   h('rect',{key:'b',x:6,y:6,width:228,height:144,rx:16,className:'bx-lid'}),h('rect',{key:'e',x:11,y:11,width:218,height:134,rx:12,className:'bx-seam'}),h('path',{key:'s',d:'M60 12 L118 12 L46 144 L-12 144Z',className:'bx-sheen'}),
   LEDS.map(([n,st,x])=>h('g',{key:n},h('circle',{cx:x,cy:118,r:1.9,className:'bx-hole '+st}),h('text',{x,y:132,className:'bx-hole-name'},n))),
   h('g',{key:'m',transform:'translate(150 46)'},h('rect',{width:44,height:44,rx:9,className:'bx-mark'}),h('text',{x:22,y:25,className:'bx-mark-t'},'moov'),h('path',{d:'M10 31 Q22 37 34 31',className:'bx-mark-s'}))]),
 };
 const PLATES=[['fibre',0,4],['carte',72,3],['voyants',144,2],['wifi',216,1],['capot',290,0,32]];
 function BoxOpen(){const ref=R(null);
  E(()=>{const el=ref.current;if(!el)return;
   if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches){el.dataset.static='1';el.dataset.step='all';el.style.setProperty('--o','1');return;}
   let raf=0,last=-1;const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
   const run=()=>{raf=0;const r=el.getBoundingClientRect(),span=r.height-innerHeight,p=Math.min(1,Math.max(0,span>0?-r.top/span:0));
    const o=ease((p-.03)/.13)*(1-ease((p-.84)/.11)),step=p<.16?0:p>=.84?5:Math.min(4,1+Math.floor((p-.16)/.17));
    el.style.setProperty('--p',p.toFixed(4));el.style.setProperty('--o',o.toFixed(4));if(step!==last){last=step;el.dataset.step=step;}};
   const on=()=>{if(!raf)raf=requestAnimationFrame(run);};run();addEventListener('scroll',on,{passive:true});addEventListener('resize',on);
   return()=>{removeEventListener('scroll',on);removeEventListener('resize',on);cancelAnimationFrame(raf);};},[]);
  return h('section',{ref,id:'box',className:'lp-box','data-step':0,'aria-labelledby':'lp-box-title'},
   h('div',{className:'lp-bx-sticky'},
    h('div',{className:'lp-bx-text'},
     h('span',{className:'lp-kicker light'},h('i'),'Dans votre box'),
     h('h2',{id:'lp-box-title'},'Ouvrons votre box. Voici ce que ',h('em',null,'Guardian'),' surveille.'),
     h('ol',{className:'lp-bx-caps'},BOX_STEPS.map(([t,p],i)=>h('li',{key:i,className:'lp-bx-cap','data-i':i},(i>0&&i<5)&&h('small',null,i+' / 4'),h('b',null,t),h('p',null,p))))),
    h('div',{className:'lp-bx-stage','aria-hidden':true},
     h('div',{className:'lp-bx-obj'},h('span',{className:'lp-bx-shadow'}),
      PLATES.map(([k,z,s,z0=0])=>h('div',{key:k,className:'lp-bx-plate','data-k':k,'data-s':s,style:{'--z':z,'--z0':z0}},h('div',{className:'lp-bx-face'},k==='capot'&&[4,8,12,16,20,24,28,32,36,40].map(d=>h('span',{key:d,className:'lp-bx-wall'+(d===8?' seam':''),style:{'--d':d}})),k==='fibre'&&h('span',{className:'lp-bx-cable'},h('i')),FACES[k]())))),
     h('span',{className:'lp-bx-hint'},'Faites défiler')),
    h('span',{className:'lp-bx-bar','aria-hidden':true},h('i'))));}
 // SmartOffer avant l'abonnement : le même questionnaire que dans « Changer de forfait » (plan-view.js).
 // Lien de parrainage « ?parrain=MOOV-XXXXX » : on affiche qui invite, et le code est gardé pour le compte (client-home.js).
 function useInvite(){const [inv,I]=S(null);E(()=>{const code=new URLSearchParams(location.search).get('parrain');if(!code)return;
  fetch('/api/parrainage/code?code='+encodeURIComponent(code),{credentials:'same-origin'}).then(r=>r.ok?r.json():null).then(r=>{if(!r)return;I(r);try{localStorage.setItem('fg-parrain',r.code);}catch{}setTimeout(()=>document.getElementById('offre')?.scrollIntoView({behavior:'smooth',block:'start'}),400);}).catch(()=>{});},[]);return inv;}
 function Offer({onLogin}){const P=window.FGPlans,[form,FM]=S(P?P.FORM:null),inv=useInvite();if(!P)return null;
  return h(Reveal,{id:'offre',className:'lp-section lp-offer'},
   inv&&h('div',{className:'lp-invite',role:'status'},h('span',{className:'lp-float-icon ok'},h(Icon,{name:'check',size:18})),h('p',null,h('b',null,inv.parrain+' vous invite chez Moov Fibre.'),' Avec son code ',h('b',null,inv.code),', vous aurez chacun un mois offert après 3 mois d’abonnement.')),
   h(P.Finder,{form,onForm:FM,withCommune:true,invite:inv,onPick:p=>{try{sessionStorage.setItem('fg-welcome-plan',p.id);sessionStorage.setItem('fg-welcome-commune',form.commune||'');}catch(e){}onLogin('client');},pickLabel:p=>'Choisir la Fibre '+p.mbps}));}
 function Page({onLogin,onAbout}){const [menu,MENU]=S(false);const want=()=>{try{sessionStorage.setItem('fg-welcome-plan','demo-100');}catch(e){}onLogin('client');};const jump=id=>e=>{e.preventDefault();MENU(false);document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});};
  return h('div',{className:'lp'},
   h('header',{className:'lp-nav'},h('a',{className:'lp-brand',href:'#top',onClick:jump('top')},h('span',{className:'lp-brand-icon'},h(Icon,{name:'spark',size:20})),'fibre',h('b',null,'guardian')),
    h('nav',{className:'lp-links','data-open':menu,'aria-label':'Sections de la page'},h('a',{href:'#forces',onClick:jump('forces')},'Ce qu’il fait'),h('a',{href:'#offre',onClick:jump('offre')},'Quel forfait ?'),h('a',{href:'#etapes',onClick:jump('etapes')},'Comment ça marche'),h('a',{href:'#equipe',onClick:jump('equipe')},'Équipe Moov'),h('button',{type:'button',className:'lp-btn ghost',onClick:()=>onLogin('admin')},'Espace pro')),
    h('div',{className:'lp-nav-actions'},onAbout&&h('button',{type:'button',className:'fg-demo-badge',onClick:onAbout,'aria-haspopup':'dialog',title:'À propos de la démo'},'Démo'),h('button',{type:'button',className:'lp-btn primary small',onClick:()=>onLogin('client')},'Se connecter'),h('button',{type:'button',className:'lp-menu',onClick:()=>MENU(!menu),'aria-expanded':menu,'aria-label':menu?'Fermer le menu':'Ouvrir le menu'},h(Icon,{name:menu?'close':'menu'})))),
   h('main',{id:'top'},
    h('section',{className:'lp-hero'},h('div',{className:'lp-hero-text'},h('span',{className:'lp-kicker'},h('i'),'Moov Africa · Fibre'),h('h1',null,'Votre fibre ',h('em',null,'se répare'),' avant même que vous appeliez.'),h('p',null,'Fibre Guardian surveille votre connexion, vous explique les pannes avec des mots simples et vous montre le technicien qui arrive, minute par minute.'),
      h('div',{className:'lp-cta'},h('button',{type:'button',className:'lp-btn primary',onClick:()=>onLogin('client')},'Ouvrir mon espace',h(Icon,{name:'arrow',size:18})),h('button',{type:'button',className:'lp-btn accent',onClick:want},'Je veux la fibre'),h('button',{type:'button',className:'lp-btn ghost',onClick:()=>onLogin('admin')},'Je travaille chez Moov')),
      h('div',{className:'lp-trust'},h('span',{className:'lp-faces'},['Awa Koné','Koffi N’Guessan','Amina Traoré','Yao Konan'].map(n=>h(Face,{key:n,name:n,size:34}))),h('span',null,h('b',null,'Clients, conseillers et techniciens'),h('small',null,'sur la même application')))),
     h('div',{className:'lp-hero-art'},h('span',{className:'lp-glow'}),h(Phone),
      h('div',{className:'lp-float lp-float--a'},h('span',{className:'lp-float-icon warn'},h(Icon,{name:'alert',size:18})),h('div',null,h('b',null,'Panne repérée à Niangon'),h('small',null,'Avant le premier appel'))),
      h('div',{className:'lp-float lp-float--b'},h(Face,{name:'Koffi N’Guessan',size:36}),h('div',null,h('b',null,'Koffi N’Guessan'),h('small',null,h(Icon,{name:'star',size:13}),' 4,9 · 312 interventions'))),
      h('div',{className:'lp-float lp-float--c'},h('span',{className:'lp-float-icon ok'},h(Icon,{name:'check',size:18})),h('div',null,h('b',null,'Internet est revenu'),h('small',null,'Notez votre technicien'))))),
    h(BoxOpen),
    h(Reveal,{className:'lp-band','aria-label':'En bref'},[['5 s','Guardian vérifie chaque quartier'],['3 langues','Français, nouchi, dioula'],['En direct','Le technicien sur la carte'],['*144#','Même sans internet']].map(([v,l])=>h('div',{key:v},h('strong',null,v),h('span',null,l)))),
    h(Reveal,{id:'forces',className:'lp-section'},h('div',{className:'lp-head'},h('span',{className:'lp-kicker'},h('i'),'Ce qu’il fait pour vous'),h('h2',null,'Tout ce qu’il faut quand la connexion fait des siennes.')),
     h('div',{className:'lp-features'},FEATURES.map(([icon,title,text,tag],i)=>h('article',{key:title,className:'lp-feature',style:{'--i':i}},h('span',{className:'lp-feature-icon'},h(Icon,{name:icon})),h('small',null,tag),h('h3',null,title),h('p',null,text))))),
    h(Offer,{onLogin}),
    h(Reveal,{id:'etapes',className:'lp-section lp-steps-wrap'},h('div',{className:'lp-head'},h('span',{className:'lp-kicker'},h('i'),'Comment ça marche'),h('h2',null,'Trois étapes, et vous êtes à nouveau en ligne.')),
     h('ol',{className:'lp-steps'},STEPS.map(([t,p],i)=>h('li',{key:t,style:{'--i':i}},window.FGAvatar&&h(FGAvatar.Sticker,{...[{name:'Awa Koné',pose:'phone'},{name:'Direction technique',pose:'thumbs'},{name:'Koffi N’Guessan',pose:'tools'}][i],size:96,className:'lp-step-sticker'}),h('span',{className:'lp-step-num'},i+1),h('h3',null,t),h('p',null,p))))),
    h(Reveal,{id:'equipe',className:'lp-team'},h('div',{className:'lp-team-text'},h('span',{className:'lp-kicker light'},h('i'),'Pour l’équipe Moov'),h('h2',null,'Un centre d’opérations clair, du premier signal à la remise en service.'),
      h('ul',null,['Les pannes détectées et leur cause probable','Les plans proposés par Guardian, validés par une personne','Les techniciens et leurs trajets en direct','Les chiffres : appels et déplacements évités'].map(t=>h('li',{key:t},h(Icon,{name:'check',size:18}),t))),
      h('div',{className:'lp-cta'},h('button',{type:'button',className:'lp-btn white',onClick:()=>onLogin('admin')},'Ouvrir le centre d’opérations',h(Icon,{name:'arrow',size:18})),h('button',{type:'button',className:'lp-btn outline',onClick:()=>onLogin('tech')},'Je suis technicien'))),
     h('div',{className:'lp-dash','aria-hidden':true},h('div',{className:'lp-dash-top'},h('i'),h('i'),h('i')),h('div',{className:'lp-dash-kpis'},[['3','À prendre'],['1','À valider'],['1','En route'],['95 %','À temps']].map(([v,l],i)=>h('div',{key:l,className:i===0?'on':''},h('b',null,v),h('small',null,l)))),
      h('div',{className:'lp-dash-row'},h('svg',{viewBox:'0 0 260 90',className:'lp-dash-curve'},h('path',{d:'M0 30 L30 26 L55 34 L80 22 L105 28 L130 20 L150 52 L170 24 L200 30 L230 18 L260 70',className:'line'}),h('path',{d:'M0 30 L30 26 L55 34 L80 22 L105 28 L130 20 L150 52 L170 24 L200 30 L230 18 L260 70 V90 H0Z',className:'area'})),h('div',{className:'lp-dash-bars'},[40,64,92,48,70,56,34].map((v,i)=>h('i',{key:i,className:i===2?'on':'',style:{'--h':v+'%','--i':i}})))),
      h('div',{className:'lp-dash-crew'},['Koffi N’Guessan','Awa Kouamé','Yao Konan'].map((n,i)=>h('div',{key:n},h(Face,{name:n,size:30}),h('span',null,n.split(' ')[0]),h('em',{className:i===0?'road':''},i===0?'En route':'Disponible')))))),
    h(Reveal,{className:'lp-final'},h('div',{className:'lp-final-art'},window.FGAvatar&&h(FGAvatar.Sticker,{name:'Awa Koné',pose:'wave',size:110}),h('span',{className:'lp-orb big','aria-hidden':true}),window.FGAvatar&&h(FGAvatar.Sticker,{name:'Koffi N’Guessan',pose:'thumbs',size:110})),h('h2',null,'Prêt à essayer ?'),h('p',null,'Entrez votre numéro Moov : vous recevez un code, et Guardian vous accueille.'),h('div',{className:'lp-cta center'},h('button',{type:'button',className:'lp-btn primary',onClick:()=>onLogin('client')},'Ouvrir mon espace',h(Icon,{name:'arrow',size:18})),h('button',{type:'button',className:'lp-btn accent',onClick:want},'Je veux la fibre'),h('button',{type:'button',className:'lp-btn ghost',onClick:()=>onLogin('admin')},'Espace pro Moov')))),
   h('footer',{className:'lp-footer'},h('span',{className:'lp-brand small'},h('span',{className:'lp-brand-icon'},h(Icon,{name:'spark',size:16})),'fibre',h('b',null,'guardian')),h('p',null,'Moov Africa Côte d’Ivoire × IUGB · Concours MOOV APPLICATION 2026'),h('p',null,'Rien ne change sur votre box sans votre accord.')));}
 window.FGLanding={Page,Icon,Face};
})();
