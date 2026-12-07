(function(){
 'use strict';
 const h=React.createElement,{useState:S,useEffect:E,useRef:R}=React;
 const n=v=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(v);
 const volume=v=>v===null||v===undefined?'—':v>=1e9?n(v/1e9)+' Go':v>=1e6?n(v/1e6)+' Mo':n(v/1e3)+' Ko';
 function Icon({name='devices'}){const paths={devices:'M3 4h13v11H3zM7 19h5M9 15v4M18 9h4v12h-4z',phone:'M7 2h10v20H7zM10 18h4',tv:'M2 4h20v13H2zM8 21h8M12 17v4',console:'M7 7h10c4 0 6 10 3 11l-5-4H9l-5 4C1 17 3 7 7 7Zm-1 4h4m-2-2v4m8-2h.01m3 2h.01',pc:'M4 3h16v13H4zM2 20h20M9 16v4m6-4v4',shield:'m12 3 8 3v6c0 6-8 9-8 9s-8-3-8-9V6Zm-4 9 3 3 5-6',activity:'M2 12h5l3-8 4 16 3-8h5',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',arrow:'M5 12h14m-6-6 6 6-6 6',close:'m6 6 12 12M6 18 18 6',gauge:'M4 18a8 8 0 1 1 16 0M12 18l4-6',block:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM5.6 5.6l12.8 12.8',remove:'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',check:'m5 12 5 5 9-10'};return h('svg',{width:20,height:20,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:paths[name]||paths.devices}));}
 const button=(label,onClick,props={})=>h('button',{type:'button',className:'j-button',onClick,...props},label);
 const deviceIcon=d=>/phone|iphone|téléphone/i.test(d.name)?'phone':/TV|télé/i.test(d.name)?'tv':/PS5|console/i.test(d.name)?'console':'pc';
 function Chart({data,window:period,selectedId}){
  const [hover,H]=S(null),items=data?.buckets||[],values=items.map(b=>selectedId?(b.devices?.[selectedId]??null):b.bytes),max=Math.max(1,...values.filter(v=>v!==null)),total=items.length||1;
  const active=hover!==null&&hover<items.length?hover:items.findLastIndex(b=>b.observedMs>0),entry=items[active],value=values[active];
  const time=v=>new Date(v).toLocaleString('fr-FR',period==='7d'?{day:'numeric',month:'short',timeZone:'UTC'}:{hour:'2-digit',minute:'2-digit',timeZone:'UTC'});
  return h('div',{className:'du-chart'},h('div',{className:'du-chart-heading'},h('div',null,h('h2',null,'Le rythme de votre réseau'),h('p',null,selectedId?'Volume observé pour cet appareil':'Volume de données observé · téléchargement')),h('div',{className:'du-chart-value','aria-live':'polite'},h('strong',null,volume(value)),h('small',null,entry?time(entry.at):'En attente de relevés'))),
   h('div',{className:'du-plot'},h('div',{className:'du-y-axis','aria-hidden':true},h('span',null,volume(max)),h('span',null,volume(max/2)),h('span',null,'0')),
    h('div',{className:'du-bars',role:'group','aria-label':'Volumes par intervalle. Sélectionnez une barre pour voir le détail.'},items.map((b,i)=>h('button',{type:'button',key:b.at,className:'du-bar '+(values[i]===null?'missing ':'')+(active===i?'active':''),onFocus:()=>H(i),onMouseEnter:()=>H(i),onClick:()=>H(i),style:{'--level':(values[i]===null?3:Math.max(2,values[i]/max*100))+'%'},'aria-label':time(b.at)+' : '+(values[i]===null?'aucun relevé':volume(values[i]))},h('span'))))),
   h('div',{className:'du-x-axis'},[0,Math.floor(total/2),total-1].map((i,j)=>h('span',{key:j},items[i]?time(items[i].at):''))),
   h('div',{className:'du-chart-legend'},h('span',null,h('i',{className:'observed'}),'Données observées'),h('span',null,h('i',{className:'missing'}),'Sans relevé'),h('span',null,'Heures UTC · périodes absentes non extrapolées')));
 }

 const LIMITS=[[5,'Léger','Messages, réseaux sociaux'],[10,'Moyen','Vidéos en HD'],[20,'Confort','Films 4K, jeux en ligne']];
 const status=(d,actual)=>d.present===false?'Plus présent · historique conservé':d.blocked?'Bloqué · sans accès à Internet':d.protected?(actual.until?'Protégé · limité à '+actual.limit+' Mb/s':'Protégé · activité prioritaire'):!d.recognized?'À reconnaître':actual.until?'Limité à '+actual.limit+' Mb/s':'Appareil reconnu';
 // Fiche « Gérer » : limiter le débit, bloquer ou retirer un appareil. Le blocage et le retrait passent par une confirmation.
 function Manage({device:d,actual,busy,onClose,onAction,onConfirm}){
  const first=R(null);E(()=>{const g=globalThis,prev=g.document?.activeElement;first.current?.focus?.();const k=e=>{if(e.key==='Escape')onClose();};g.addEventListener?.('keydown',k);return()=>{g.removeEventListener?.('keydown',k);prev?.focus?.();};},[]);
  const limit=actual.until?actual.limit:null;
  const confirm=(title,body,action,message)=>{onClose();onConfirm({title,body,run:()=>onAction('device',{id:d.id,action,confirm:true},message)});};
  return h('div',{className:'du-sheet-backdrop',onClick:e=>{if(e.target===e.currentTarget)onClose();}},h('section',{className:'du-sheet',role:'dialog','aria-modal':'true','aria-labelledby':'du-sheet-title'},
   h('span',{className:'du-sheet-grabber','aria-hidden':true}),
   h('header',{className:'du-sheet-head'},h('span',{className:'du-device-icon'},h(Icon,{name:deviceIcon(d)})),h('div',null,h('h2',{id:'du-sheet-title'},d.name),h('small',null,status(d,actual))),button(h(Icon,{name:'close'}),onClose,{className:'du-sheet-close',ref:first,'aria-label':'Fermer'})),
   h('div',{className:'du-sheet-now'},h('strong',null,d.blocked?'0':n(d.currentMbps||0)),h('span',null,'Mb/s utilisés maintenant')),
   h('div',{className:'du-sheet-group'},h('h3',null,h(Icon,{name:'gauge'}),'Limiter le débit'),h('p',null,d.blocked?'Débloquez d’abord cet appareil pour régler son débit.':'Les autres appareils profitent du débit libéré.'),
    h('div',{className:'du-limit-options',role:'group','aria-label':'Débit maximum de '+d.name},
     LIMITS.map(([mbps,label,use])=>button(h(React.Fragment,null,h('strong',null,mbps+' Mb/s'),h('span',null,label),h('small',null,use),limit===mbps&&h('i',{className:'du-limit-check'},h(Icon,{name:'check'}))),()=>onAction('device',{id:d.id,action:'limit',mbps,confirm:true},d.name+' est limité à '+mbps+' Mb/s.'),{key:mbps,className:'du-limit'+(limit===mbps?' active':''),'aria-pressed':limit===mbps,disabled:busy||d.blocked})),
     button(h(React.Fragment,null,h('strong',null,'Sans limite'),h('span',null,'Libre'),h('small',null,'Tout le débit disponible'),!limit&&!d.blocked&&h('i',{className:'du-limit-check'},h(Icon,{name:'check'}))),()=>onAction('device',{id:d.id,action:'unlimit',confirm:true},'Limite retirée pour '+d.name+'.'),{className:'du-limit'+(!limit&&!d.blocked?' active':''),'aria-pressed':!limit&&!d.blocked,disabled:busy||d.blocked||!limit}))),
   d.protected?h('p',{className:'du-sheet-protected'},h(Icon,{name:'shield'}),'Appareil protégé : il ne sera jamais coupé ni retiré. Guardian ne réduit jamais son débit tout seul.'):h('div',{className:'du-sheet-actions'},
    d.blocked?button(h(React.Fragment,null,h(Icon,{name:'check'}),'Débloquer l’accès à Internet'),()=>confirm('Débloquer '+d.name+' ?','Cet appareil retrouvera l’accès à Internet tout de suite.','unblock',d.name+' a de nouveau accès à Internet.'),{className:'j-button primary',disabled:busy})
     :button(h(React.Fragment,null,h(Icon,{name:'block'}),'Bloquer l’accès à Internet'),()=>confirm('Bloquer '+d.name+' ?','Seul cet appareil sera concerné. Il reste connecté au Wi-Fi mais ne peut plus aller sur Internet. Vous pourrez le débloquer à tout moment.','block',d.name+' est bloqué.'),{className:'j-button du-warn',disabled:busy}),
    button(h(React.Fragment,null,h(Icon,{name:'remove'}),'Retirer de mon réseau'),()=>confirm('Retirer '+d.name+' ?','Il sera déconnecté. Pour revenir, il devra saisir à nouveau le mot de passe Wi-Fi. Son historique reste visible.','remove',d.name+' a été retiré de votre réseau.'),{className:'j-button du-danger',disabled:busy}))));
 }
 // Surveillance du Wi-Fi : Guardian prévient sur WhatsApp quand un appareil inconnu se connecte (vu par le PC branché),
 // ou quand un appareil consomme beaucoup. Le propriétaire l'active ; « C'est à moi » rend un appareil habituel.
 const clock=t=>new Date(t).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',timeZone:'UTC'});
 function Watch({api}){
  const [w,W]=S(null),[busy,B]=S(false),[error,X]=S(''),apiRef=R(api);apiRef.current=api;
  E(()=>{let alive=true;const load=()=>apiRef.current('/veille').then(v=>{if(alive){W(v);X('');}}).catch(()=>{});load();const t=setInterval(load,6000);return()=>{alive=false;clearInterval(t);};},[]);
  const send=async body=>{B(true);try{W(await apiRef.current('/veille','POST',body));X('');}catch(e){X(e.message);}finally{B(false);}};
  if(!w)return null;
  const state=!w.on?'Un message WhatsApp quand un appareil inconnu arrive sur votre Wi-Fi, quand Internet coupe ou quand un appareil consomme beaucoup.'
   :!w.pc?'Activée. Pour voir les appareils qui arrivent, laissez un PC Windows allumé sur votre Wi-Fi : « Tester ma connexion », puis « Brancher ce PC ».'
   :w.learning?'Guardian apprend vos appareils habituels… encore '+w.learnLeft+' s.'
   :'Surveillance active · '+w.usual+' appareil'+(w.usual>1?'s':'')+' habituel'+(w.usual>1?'s':'')+'.';
  const last=w.log?.[0];
  return h(React.Fragment,null,h('section',{className:'du-card du-watch','aria-labelledby':'du-watch-title'},
   h('div',{className:'du-watch-head'},h('span',{className:'du-device-icon'},h(Icon,{name:'shield'})),h('div',null,h('h2',{id:'du-watch-title'},'Me prévenir sur WhatsApp'),h('p',null,state)),
    h('button',{type:'button',role:'switch','aria-checked':!!w.on,'aria-labelledby':'du-watch-title',className:'du-switch',disabled:busy,onClick:()=>send({on:!w.on})},h('i'))),
   w.pending?.length>0&&h('ul',{className:'du-watch-list','aria-label':'Nouveaux appareils'},w.pending.slice(0,3).map(p=>h('li',{key:p.id},h('span',null,h('strong',null,p.label),h('small',null,'Arrivé à '+clock(p.at)+(p.night?', en pleine nuit':''))),h('span',{className:'du-watch-actions'},button('C’est à moi',()=>send({mine:p.id}),{disabled:busy}),button('Pas à moi',()=>send({notMine:p.id}),{disabled:busy,'aria-label':'Pas à moi : '+p.label+'. Un conseiller Moov vous appelle.'}))))),
   w.message&&h('p',{className:'du-watch-last',role:'status'},w.message),
   last&&h('p',{className:'du-watch-last'+(['conso','coupure','instable','charge','signal'].includes(last.kind)?' heavy':''),role:'status'},h('strong',null,(last.whatsapp?'Envoyé sur WhatsApp à ':'Alerte de ')+clock(last.at)),' ',last.text.split('\n')[0]),
   w.on&&h(PhoneAlerts),
   error?h('p',{role:'alert',className:'j-error'},error):null,
   h('small',{className:'du-watch-note'},'Guardian ne lit jamais ce que font vos appareils : seulement leur arrivée et la quantité de données.')),
   w.pcDevices&&h(RealUsage,{pc:w.pcDevices}));
 }
 // Données de chaque appareil, comptées pour de vrai par le PC quand les téléphones passent par son partage de connexion
 // (« Point d'accès mobile » de Windows). Sinon, la carte explique comment l'allumer.
 function RealUsage({pc}){
  const hot=pc.medium==='hotspot',on=hot&&pc.counting==='on',list=on?[...pc.devices].sort((a,b)=>((b.down||0)+(b.up||0))-((a.down||0)+(a.up||0))):[];
  const note=!hot?'Pour voir les données de chaque appareil : sur le PC, allumez « Point d’accès mobile » (Paramètres, Réseau et Internet), puis connectez vos téléphones au Wi-Fi du PC.'
   :pc.counting==='admin'?'Le PC partage sa connexion, mais Windows n’a pas donné l’autorisation de compter. Fermez la fenêtre noire, faites un clic droit sur Guardian-Wi-Fi.cmd, « Exécuter en tant qu’administrateur », et répondez Oui.'
   :pc.counting==='error'?'Le PC partage sa connexion, mais il n’a pas réussi à compter les données (le pare-feu ou l’antivirus bloque peut-être Guardian).'
   :!on?'Le PC partage sa connexion. Guardian prépare le compteur…'
   :list.length?'Comptées par le PC depuis le lancement de Guardian. Mises à jour toutes les 2 secondes.':'Aucun appareil connecté au partage du PC pour le moment.';
  return h('section',{className:'du-card du-real','aria-labelledby':'du-real-title'},
   h('div',{className:'du-watch-head'},h('span',{className:'du-device-icon'},h(Icon,{name:'download'})),h('div',null,h('h2',{id:'du-real-title'},'Données de chaque appareil'),h('p',null,note))),
   list.length>0&&h('ul',{className:'du-real-list'},list.map(d=>h('li',{key:d.id},h('span',{className:'du-device-icon'},h(Icon,{name:deviceIcon({name:d.kind==='mobile'?'téléphone':d.label})})),
    h('span',{className:'du-real-name'},h('strong',null,d.label),h('small',null,'Reçu '+volume(d.down||0)+' · envoyé '+volume(d.up||0))),
    h('span',{className:'du-real-rate'+((d.mbps||0)>=1?' busy':'')},h('strong',null,n(d.mbps||0)),h('small',null,'Mb/s'))))));
 }
 // Les alertes Wi-Fi arrivent aussi dans l'application : un bandeau en haut de l'écran (12 secondes), et une notification
 // du téléphone si le client l'a autorisé, tant que l'application est ouverte (même en arrière-plan).
 // Sur iPhone, Safari ne le permet qu'à l'application ajoutée à l'écran d'accueil : la carte le dit simplement.
 const canNotify=()=>typeof window!=='undefined'&&'Notification' in window;
 async function showPhone(n){
  try{if(!canNotify()||Notification.permission!=='granted')return false;
   const opts={body:n.body,tag:n.key,icon:'pwa/icon-192.png',badge:'pwa/icon-192.png',data:{page:n.page||'devices'}};
   const reg=navigator.serviceWorker?await Promise.race([navigator.serviceWorker.getRegistration(),new Promise(r=>setTimeout(()=>r(null),1500))]):null;
   if(reg?.showNotification){await reg.showNotification(n.title,opts);return true;}
   new Notification(n.title,opts);return true;}catch{return false;}
 }
 function PhoneAlerts(){
  const [perm,PM]=S(()=>canNotify()?Notification.permission:'absent');
  if(perm==='granted')return h('p',{className:'du-phone on'},h(Icon,{name:'check'}),'Les alertes s’affichent aussi sur ce téléphone.');
  if(perm==='absent')return h('p',{className:'du-phone'},'Sur iPhone : ajoutez Fibre Guardian à l’écran d’accueil (Partager, puis « Sur l’écran d’accueil ») pour recevoir aussi les alertes sur le téléphone.');
  if(perm==='denied')return h('p',{className:'du-phone'},'Les notifications sont bloquées pour Fibre Guardian. Autorisez-les dans les réglages du téléphone.');
  return h('div',{className:'du-phone ask'},h('span',null,'Recevoir aussi les alertes sur ce téléphone'),button('Activer',async()=>{try{const p=await Notification.requestPermission();PM(p);if(p==='granted')showPhone({key:'wifi-essai',title:'Notifications activées',body:'Guardian vous préviendra ici aussi.'});}catch{}},{className:'j-button primary'}));
 }
 function Banner({alert,onOpen,onClose}){
  const close=R(onClose);close.current=onClose;
  E(()=>{const t=setTimeout(()=>close.current(),12000);return()=>clearTimeout(t);},[alert.key]);
  return h('div',{className:'du-banner',role:'alert'},h('span',{className:'du-device-icon'},h(Icon,{name:'shield'})),
   h('div',{className:'du-banner-text'},h('strong',null,alert.title),h('p',null,alert.body)),
   button('Voir',onOpen,{className:'j-button primary du-banner-open'}),
   button(h(Icon,{name:'close'}),onClose,{className:'du-banner-close','aria-label':'Fermer l’alerte'}));
 }
 // Conseiller conso : l'appareil qui prend le plus de données, et le forfait qui va à la maison (forfait-bilan.cjs).
 function Advice({api,onNavigate}){
  const [c,C]=S(null),apiRef=R(api);apiRef.current=api;
  E(()=>{let alive=true;const load=()=>apiRef.current('/journey/conso').then(v=>{if(alive)C(v);}).catch(()=>{});load();const t=setInterval(load,20000);return()=>{alive=false;clearInterval(t);};},[]);
  if(!c)return null;
  return h('section',{className:'du-card du-advice','aria-labelledby':'du-advice-title'},
   h('div',{className:'du-advice-head'},h('span',{className:'j-chat-avatar du-advice-art','aria-hidden':true},h('i'),h('i'),h('b')),
    h('div',null,h('small',{id:'du-advice-title'},c.title),h('p',null,c.text))),
   c.devices.length>0&&h('ul',{className:'du-advice-bars','aria-label':'Part des données de chaque appareil'},c.devices.map((d,i)=>h('li',{key:i},
    h('span',{className:'du-advice-name'},d.name),h('span',{className:'du-advice-bar','aria-hidden':true},h('i',{style:{width:Math.max(2,d.share)+'%'}})),h('strong',null,d.share+' %')))),
   c.to&&onNavigate&&button(c.verdict==='baisser'?'Voir le forfait '+c.to.mbps+' Mb/s':'Voir le forfait '+c.to.mbps+' Mb/s',()=>onNavigate('forfait'),{className:'j-button primary du-advice-cta'}));
 }
 // Le PC du client est branché (« Brancher ce PC ») : l'écran montre les VRAIS appareils de son Wi-Fi, vus par le PC,
 // à la place de la liste de démonstration. Ni nom ni activité : seulement leur arrivée, et leur débit si le PC le compte.
 const ago=ms=>{const m=Math.round(ms/60000);return m<1?'Arrivé à l’instant':m<60?'Arrivé il y a '+m+' min':'Arrivé il y a '+Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');};
 function RealNow({pc}){
  const counting=pc.medium==='hotspot'&&pc.counting==='on',list=counting?[...pc.devices].sort((a,b)=>(b.mbps||0)-(a.mbps||0)):pc.devices;
  return h(React.Fragment,null,
   h('div',{className:'du-metrics'},
    h('section',{className:'du-metric featured'},h('div',null,h('span',null,'Wi-Fi de votre PC'),h(Icon,{name:'activity'})),h('strong',null,pc.signal==null?'—':pc.signal,h('small',null,pc.signal==null?'':'%')),h('div',{className:'du-capacity','aria-label':'Signal '+(pc.signal??0)+' %'},h('i',{style:{width:(pc.signal||0)+'%'}})),h('p',null,pc.ssid?'Signal reçu de « '+pc.ssid+' »':'Signal reçu par votre PC')),
    h('section',{className:'du-metric'},h('div',null,h('span',null,'Appareils connectés'),h(Icon,{name:'devices'})),h('strong',null,list.length),h('p',null,'Vus par votre PC à l’instant'))),
   h('section',{className:'du-card du-device-section du-real-now','aria-labelledby':'du-real-now-title'},
    h('div',{className:'du-section-heading'},h('div',null,h('h2',{id:'du-real-now-title'},'Vos appareils'),h('p',null,'Vus en direct par votre PC, toutes les 5 secondes.'))),
    list.length?h('ul',{className:'du-real-list'},list.map(d=>h('li',{key:d.id},h('span',{className:'du-device-icon'},h(Icon,{name:deviceIcon({name:d.kind==='mobile'?'téléphone':d.label})})),
     h('span',{className:'du-real-name'},h('strong',null,d.label),h('small',null,d.hot?'Consomme beaucoup en ce moment':d.since==null?'Déjà là quand le PC a été branché':ago(d.since))),
     (counting||d.hot)&&h('span',{className:'du-real-rate'+((d.mbps||0)>=1?' busy':'')},h('strong',null,n(d.mbps||0)),h('small',null,'Mb/s'))))):h('p',{className:'du-empty'},'Aucun autre appareil sur ce Wi-Fi pour le moment.'),
    h('footer',{className:'du-list-footer'},h('small',null,'Votre PC voit qui se connecte, sans lire leur nom ni ce qu’ils font.'))));
 }
 function View({api,state,busy,onAction,onAsk,onConfirm,onNavigate}){
  const [period,P]=S('24h'),[data,D]=S(null),[error,X]=S(''),[loading,L]=S(true),[query,Q]=S(''),[selected,SEL]=S(null),[manage,MG]=S(null),apiRef=R(api);apiRef.current=api;
  E(()=>{let alive=true,pending=false;D(null);L(true);async function fetchUsage(){if(pending)return;pending=true;try{const d=await apiRef.current('/journey/usage?window='+period);if(alive){D(d);X('');}}catch(e){if(alive)X(e.message);}finally{pending=false;if(alive)L(false);}}fetchUsage();const timer=setInterval(fetchUsage,5000);return()=>{alive=false;clearInterval(timer);};},[period,state?.version]);
  const summary=data?.summary||{},devices=(data?.devices||state.devices.map(d=>({...d,currentMbps:d.mbps,bytes:null}))),visible=devices.filter(d=>d.name.toLowerCase().includes(query.toLowerCase())),chosen=devices.find(d=>d.id===selected),current=summary.currentMbps??state.metrics.used,capacity=summary.capacityMbps??state.metrics.capacity,ratio=Math.min(100,Math.round(current/Math.max(capacity,1)*100));
  const detail=d=>state.devices.find(x=>x.id===d.id)||d;
  // Le PC branché sur le Wi-Fi du client : ses vrais appareils remplacent la liste de démonstration.
  const [real,RL]=S(null);E(()=>{let alive=true;const load=()=>apiRef.current('/veille').then(v=>{if(alive)RL(v?.pcDevices||null);}).catch(()=>{});load();const t=setInterval(load,6000);return()=>{alive=false;clearInterval(t);};},[]);
  return h('div',{className:'device-usage'},h('header',{className:'du-heading'},h('div',null,h('h1',null,'Mes appareils'),h('p',null,real?'Qui est sur votre Wi-Fi en ce moment, vu par votre PC.':'Qui utilise votre Wi-Fi en ce moment. Touchez « Gérer » pour limiter ou bloquer un appareil.'))),
   error&&h('p',{role:'alert',className:'j-error'},error),
   real?h(RealNow,{pc:real}):h(React.Fragment,null,h('div',{className:'du-metrics'},[[h(Icon,{name:'activity'}),'Utilisé en ce moment',n(current),'Mb/s','Sur '+capacity+' Mb/s reçus par la box'],[h(Icon,{name:'devices'}),'Appareils connectés',summary.connected??devices.filter(d=>!d.blocked).length,'','D’habitude : '+state.usual]].map(([icon,label,value,unit,note],i)=>h('section',{className:'du-metric '+(i===0?'featured':''),key:label},h('div',null,h('span',null,label),icon),h('strong',null,value,h('small',null,unit)),i===0&&h('div',{className:'du-capacity','aria-label':ratio+' % de capacité utilisée'},h('i',{style:{width:ratio+'%'}})),h('p',null,note)))),
   h('section',{className:'du-card du-device-section'},h('div',{className:'du-section-heading'},h('div',null,h('h2',null,'Vos appareils'),h('p',null,'Le débit de chaque appareil, en ce moment.')),h('label',{className:'du-search'},h('span',{className:'j-sr'},'Rechercher un appareil'),h('input',{type:'search',placeholder:'Rechercher un appareil…',value:query,onChange:e=>Q(e.target.value)}))),
    // Qui utilise la connexion en ce moment : une barre en couleurs, la même couleur que la pastille de chaque appareil.
    (()=>{const live=devices.filter(d=>d.present!==false&&!d.blocked&&d.currentMbps>0),sum=live.reduce((a,d)=>a+d.currentMbps,0);if(!sum)return null;
     return h('div',{className:'dv-share'},h('div',{className:'dv-share-top'},h('span',null,'En ce moment'),h('b',null,n(sum)+' Mb/s sur '+capacity)),
      h('div',{className:'dv-share-bar',role:'img','aria-label':live.map(d=>d.name+' '+Math.round(d.currentMbps/sum*100)+' %').join(', ')},live.map(d=>h('i',{key:d.id,className:'dv-c'+(devices.indexOf(d)%6),style:{flexGrow:d.currentMbps}})),h('i',{className:'dv-free',style:{flexGrow:Math.max(0,capacity-sum)}})),
      h('ul',{className:'dv-legend','aria-hidden':true},live.map(d=>h('li',{key:d.id,className:'dv-c'+(devices.indexOf(d)%6)},h('i'),d.name.split(' ')[0]+' '+Math.round(d.currentMbps/sum*100)+' %'))));})(),
    h('div',{className:'du-list-head','aria-hidden':true},h('span',null,'APPAREIL'),h('span',null,'MAINTENANT'),h('span',null,'SUR LA PÉRIODE'),h('span',null,'GESTION')),
    visible.length?visible.map(d=>{const actual=detail(d);const on=d.present!==false&&!d.blocked&&d.currentMbps>0,mood=d.blocked?' is-blocked':actual.until?' is-limited':d.protected?' is-protected':'';return h('article',{key:d.id,className:'du-device dv-c'+(devices.indexOf(d)%6)+(on?' is-on':'')+mood+(selected===d.id?' selected':'')},button(h(React.Fragment,null,h('span',{className:'du-device-icon'},h(Icon,{name:deviceIcon(d)}),on&&h('i',{className:'du-live-dot','aria-hidden':true})),h('span',null,h('strong',null,d.name),h('small',{className:d.blocked?'du-state-blocked':actual.until?'du-state-limited':undefined},status(d,actual)))),()=>SEL(selected===d.id?null:d.id),{className:'du-device-name','aria-expanded':selected===d.id,'aria-label':'Détails de '+d.name}),h('div',{className:'du-rate'},h('strong',null,d.present===false?'—':n(d.currentMbps)),h('small',null,' Mb/s'),h('span',{className:'du-rate-track'},h('i',{style:{width:Math.min(100,d.currentMbps/Math.max(capacity,1)*100)+'%'}}))),h('div',{className:'du-volume'},h('strong',null,volume(d.bytes)),h('small',null,d.observedMs?n(d.observedMs/60000)+' min observées':'Sans relevé historique')),h('div',{className:'du-device-actions'},d.present!==false&&!d.recognized&&button('Reconnaître',()=>onAction('device',{id:d.id,action:'recognize'}),{disabled:busy}),d.present===false?h('span',{className:'du-protected'},'Historique'):h(React.Fragment,null,d.protected&&h('span',{className:'du-protected'},h(Icon,{name:'shield'}),'Protégé'),button('Gérer',()=>MG(d.id),{disabled:busy,'aria-haspopup':'dialog'}))),selected===d.id&&h('div',{className:'du-device-detail'},h('p',null,'Le graphique affiche maintenant uniquement '+d.name+'. '+(actual.until?'Débit limité à '+actual.limit+' Mb/s'+(actual.manual?', jusqu’à ce que vous retiriez la limite.':' jusqu’à '+new Date(actual.until).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})+'.'):'Aucune limite de débit.')),h('p',null,d.protected?'Cet appareil est protégé : il ne peut jamais être coupé ni retiré. Vous pouvez seulement réduire son débit.':'Le classement par consommation n’est pas une preuve d’usage indésirable.'),button('Voir tout le réseau',()=>SEL(null))));}):h('p',{className:'du-empty'},'Aucun appareil ne correspond à cette recherche.'),
    h('footer',{className:'du-list-footer'},h('small',null,'Les noms ne permettent pas d’identifier les personnes connectées.'),button('Mémoriser ce nombre habituel',()=>onAction('baseline',{},'Nombre habituel enregistré.'),{disabled:busy}),button('Retirer toutes les limites',()=>onAction('restore',{},'Limites annulées.'),{disabled:busy})))),
   // Après la liste (l'action de l'écran) : le conseil de Guardian et les alertes WhatsApp.
   (!real||real.counting==='on')&&h(Advice,{api,onNavigate}),
   h(Watch,{api}),
   !real&&window.FGPlacementBox&&h('details',{className:'fg-pli du-place-pli'},h('summary',null,h('span',{className:'fg-pli-t'},h('b',null,'Placer ma box au meilleur endroit'),h('small',null,'Guardian mesure le Wi-Fi pièce par pièce'))),h('div',{className:'fg-pli-corps'},h(FGPlacementBox.Card,{api,version:state?.version}))),
   !real&&h('details',{className:'du-history'},h('summary',null,'Voir l’historique et les conseils'),
   h('div',{className:'du-toolbar'},h('div',{className:'du-tabs',role:'group','aria-label':'Période de consommation'},[['1h','1 heure'],['24h','24 heures'],['7d','7 jours']].map(([value,label])=>button(label,()=>P(value),{key:value,'aria-pressed':period===value,className:period===value?'active':''}))),h('span',{className:'du-source'},loading?'Chargement…':'Historique de votre box')),
   h('div',{className:'du-metrics du-metrics--period'},[[h(Icon,{name:'download'}),'Données sur la période',volume(summary.bytes),'',summary.observedMs?'Sur '+n(summary.observedMs/60000)+' min observées':'Les premiers relevés arrivent']].map(([icon,label,value,unit,note],i)=>h('section',{className:'du-metric '+'',key:label},h('div',null,h('span',null,label),icon),h('strong',null,value,h('small',null,unit)),h('p',null,note)))),
   h('div',{className:'du-analysis-grid'},h('section',{className:'du-card'},h(Chart,{data,window:period,selectedId:selected}),h('p',{className:'du-coverage'},h(Icon,{name:'activity'}),summary.observedMs?'Couverture : '+(summary.coverageRatio>0&&summary.coverageRatio<.001?'moins de 0,1':n((summary.coverageRatio||0)*100))+' % de la période. Les interruptions de collecte restent vides.':'L’historique se construit à partir de maintenant. Aucun volume passé n’est inventé.')),
    h('aside',{className:'du-insight'},h('h2',null,'Un usage intense peut être un bon usage.'),h('p',null,'Télétravail, compilations, sauvegardes : consommer davantage ne signifie pas être un intrus.'),h('label',null,'Votre utilisation principale',h('select',{value:data?.context||'home',disabled:busy||!data,onChange:e=>{const value=e.target.value;onConfirm({title:'Adapter les conseils à votre usage ?',body:'Le contexte change les recommandations, jamais les limites des appareils ni votre forfait.',run:()=>onAction('usage-context',{value,confirm:true},'Contexte enregistré.')});}},h('option',{value:'home'},'Maison & loisirs'),h('option',{value:'work'},'Bureau & télétravail'),h('option',{value:'developers'},'Studio de développement'))),h('div',{className:'du-advice'},h('strong',null,data?.advice?.title||'Observer avant de décider'),h('p',null,data?.advice?.body||'Quelques relevés suffisent pour commencer à comprendre le partage de la connexion.')),button(h(React.Fragment,null,'Faire le point avec Guardian',h(Icon,{name:'arrow'})),()=>onAsk('Ma connexion est lente'),{className:'j-button primary'})))),
   chosen&&h('p',{className:'j-sr','aria-live':'polite'},'Graphique filtré sur '+chosen.name),
   (()=>{const d=devices.find(x=>x.id===manage&&x.present!==false);return d&&h(Manage,{device:d,actual:detail(d),busy,onClose:()=>MG(null),onAction,onConfirm});})());
 }
 window.FGDevices={View,Icon,Banner,showPhone};
})();
