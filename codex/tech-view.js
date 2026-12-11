(function(){
 'use strict';
 // Application du technicien : « Mes missions ». Le serveur ne renvoie que les missions affectées à ce compte
 // (/noc/workspace, périmètre « assigned ») et revérifie chaque action ; cet écran ne fait que les présenter.
 // Une carte par mission, un seul gros bouton par carte : « Je pars », « Je suis arrivé », « C’est réparé » ou « Fibre installée ».
 const h=React.createElement,{useState:S,useEffect:E,useRef:R}=React;
 const STEPS=[['dispatched','Reçue'],['en_route','En route'],['on_site','Sur place'],['verifying','Vérification']];
 const NEXT={dispatched:{label:'Je pars',hint:'Le client verra votre fourgon arriver sur la carte.'},en_route:{label:'Je suis arrivé',hint:'Le client sera prévenu que vous êtes sur place.'},on_site:{label:'C’est réparé',hint:'Moov vérifiera le retour du réseau avant de prévenir les clients.'}};
 const STATUS={dispatched:'À faire',en_route:'En route',on_site:'Sur place',verifying:'Moov vérifie le réseau',resolved:'Internet est revenu',closed:'Dossier clôturé'};
 const CAUSE={FIBER_CUT_DISTRIBUTION:'Câble de fibre coupé',ROADWORK_CUT:'Câble arraché par un chantier',CABINET_FLOOD:'Armoire de rue inondée',CABLE_THEFT:'Câble volé',OLT_FAILURE:'Équipement central en panne',UPLINK_CONGESTION:'Réseau très chargé',POWER_OUTAGE:'Courant coupé (CIE)',DROP_CABLE:'Câble tombé devant chez le client',POLE_DAMAGE:'Poteau endommagé',CABINET_OPEN:'Boîtier de rue abîmé',BOX_SILENT:'Box du client muette'};
 function Icon({name,size=20}){const p={truck:'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',pin:'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',check:'m5 12 5 5 9-10',home:'M4 11 12 4l8 7M6 10v10h12V10M10 20v-5h4v5',tool:'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5Z',flag:'M5 21V4h11l-2 4 2 4H5',clock:'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18',logout:'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',note:'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',arrow:'M5 12h14m-6-6 6 6-6 6',bell:'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4',phone:'M5 3h4l2 5-3 2a11 11 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2',shield:'m12 3 8 3v6c0 6-8 9-8 9s-8-3-8-9V6Zm-4 9 3 3 5-6'}[name];
  return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:false},h('path',{d:p}));}
 function Face({name,size=44}){return window.FGRideMap?.Portrait?h(FGRideMap.Portrait,{name,size}):h('span',{className:'tv-face',style:{width:size,height:size}},(name||'?').slice(0,1));}
 const first=n=>(n||'').split(' ')[0];
 // Compte rendu en un geste : le technicien touche ce qu'il a fait, puis complète s'il veut.
 const STUCK=['Je n’arrive pas à entrer','Il me faut une nacelle','Il me manque du matériel','Danger électrique','Ce n’est pas la panne annoncée'];
 const REPORT_CHIPS=['Câble remplacé','Connecteur nettoyé','Soudure refaite','Box redémarrée','Signal vérifié','Client satisfait'];
 const hour=v=>v?new Date(v).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}).replace(':',' h '):'';
 const DAYF=new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long'});
 const slot=at=>{const d=DAYF.format(at);return d.charAt(0).toUpperCase()+d.slice(1)+(new Date(at).getHours()<12?', entre 8 h et 12 h':', entre 14 h et 18 h');};
 // « Cocody · Palmeraie » ; un quartier qui porte le nom de sa commune ne s'écrit qu'une fois.
 const parts=(m,segments)=>{const z=segments?.find(s=>s.id===m.segment)?.zone;return z?[...new Set(String(z).split('·').map(v=>v.trim()).filter(Boolean))]:[];};
 const place=(m,segments)=>parts(m,segments).join(' · ')||m.segment||'Zone à confirmer';
 // Itinéraire : le serveur ne donne que le quartier et la commune, la carte du téléphone s'ouvre sur ce quartier.
 const route=(...where)=>'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent([...where.filter(Boolean),'Abidjan'].join(', '));
 const plural=(n,word)=>n+' '+word+(n>1?'s':'');

 // Alertes du téléphone : un état, un bouton, et le mode d'emploi replié (réglages du navigateur).
 const ALERTS={
  off:{text:'Soyez prévenu d’une nouvelle mission, même téléphone en poche.',button:'Activer les alertes'},
  on:{text:'Activées. Vos missions arrivent même application fermée.',more:'Ne plus recevoir les alertes'},
  denied:{text:'Les alertes sont bloquées sur ce téléphone.',button:'Vérifier à nouveau',more:'Comment les autoriser ?',steps:['Touchez le cadenas à gauche de l’adresse du site.','Touchez Autorisations, puis Notifications.','Choisissez Autoriser.','Revenez ici et touchez « Vérifier à nouveau ».'],other:'Application installée ? Ouvrez Réglages du téléphone, Notifications, Fibre Guardian.'},
  install:{text:'Sur iPhone, ajoutez d’abord l’application à l’écran d’accueil.',more:'Comment faire ?',steps:['Touchez Partager.','Touchez « Sur l’écran d’accueil ».','Ouvrez Fibre Guardian depuis cette icône, puis revenez ici.']},
  absent:{text:'Ce navigateur ne peut pas recevoir les alertes.',more:'Que faire ?',steps:['Ouvrez Fibre Guardian avec Chrome, Edge ou Safari à jour.']}};
 function Alerts({api}){
  const P=window.FGPush,[st,T]=S(null),[busy,B]=S(false),[msg,M]=S(''),[open,O]=S(false);
  E(()=>{let alive=true;P.current().then(v=>{if(alive)T(v);});P.sync(api);return()=>{alive=false;};},[]);
  const a=ALERTS[st];if(!a)return null;
  async function run(fn,still){if(busy)return;B(true);M('');try{const v=await fn(api);T(v);if(still&&v===st){M(still);O(true);}}catch(e){M(e.message||'Impossible pour le moment. Réessayez.');}finally{B(false);}}
  return h('section',{className:'tv-card tv-alerts','data-state':st,'aria-live':'polite'},
   h('div',{className:'tv-alerts-row'},h('span',{className:'tv-inst-icon'},h(Icon,{name:st==='on'?'check':'bell',size:20})),h('div',null,h('h2',null,'Alertes sur ce téléphone'),h('p',null,a.text))),
   a.button&&h('button',{type:'button',className:'tv-btn wide',disabled:busy,onClick:()=>st==='off'?run(P.enable):run(()=>P.current(),'Toujours bloquées. Suivez les étapes ci-dessous.')},busy?'Un instant…':a.button),
   msg&&h('p',{className:'tv-why',role:'status'},msg),
   a.more&&h('details',{className:'tv-fold',open,onToggle:e=>O(e.currentTarget.open)},h('summary',null,a.more),
    a.steps?h(React.Fragment,null,h('ol',null,a.steps.map(v=>h('li',{key:v},v))),a.other&&h('p',null,a.other)):h('button',{type:'button',className:'tv-btn wide',disabled:busy,onClick:()=>run(P.disable)},busy?'Un instant…':'Arrêter les alertes')));
 }

 function App({api,user,onLogout,onAbout}){
  const [data,D]=S(null),[inst,IN]=S([]),[error,X]=S(null),[busy,BZ]=S(''),[pick,P]=S(null),[note,NT]=S(''),[report,RP]=S(''),[toast,T]=S(''),[leaving,LV]=S(false),[,TICK]=S(0),alive=R(true),stay=R(null);
  const fail=(key,e,fallback)=>X({key,text:e?.message||fallback});
  function load(){api('/tech/installations').then(r=>{if(alive.current)IN(r.items||[]);}).catch(()=>{});return api('/noc/workspace').then(r=>{if(alive.current){D(r);X(v=>v&&v.key?v:null);}}).catch(e=>{if(alive.current)fail('',e,'Vos missions sont momentanément indisponibles.');});}
  // Installations fibre : mêmes règles que pour l'équipe Moov, revérifiées par le serveur (welcome.cjs).
  async function install(it,action){if(busy)return;BZ(it.id);X(null);try{const r=await api('/tech/installations','POST',{id:it.id,action});IN(r.items||[]);T(action==='depart'?'Bonne route ! '+it.client+' vous voit arriver.':action==='devant'?it.client+' est prévenu que vous êtes devant chez lui.':'Fibre posée. '+it.client+' est prévenu.');}catch(e){fail(it.id,e,'Action impossible pour le moment.');}finally{BZ('');}}
  E(()=>{alive.current=true;load();const t=setInterval(load,4000),s=setInterval(()=>TICK(n=>n+1),1000);addEventListener('fg-mission-ping',load);return()=>{alive.current=false;clearInterval(t);clearInterval(s);removeEventListener('fg-mission-ping',load);};},[]);
  E(()=>{if(!toast)return;const t=setTimeout(()=>T(''),4000);return()=>clearTimeout(t);},[toast]);
  E(()=>{if(!leaving)return;stay.current?.focus();const esc=e=>{if(e.key==='Escape')LV(false);};addEventListener('keydown',esc);return()=>removeEventListener('keydown',esc);},[leaving]);
  // Chaque action repasse par le serveur, qui revérifie le rôle, l'état du dossier et les consignes.
  async function act(m,type,extra={},done=''){if(busy)return false;BZ(m.key);X(null);try{const r=await api('/noc/workspace/action','POST',{key:m.key,type,version:m.version,sourceVersion:m.sourceVersion,...extra});D(r);if(done)T(done);return true;}catch(e){fail(m.key,e,'Action impossible pour le moment.');await load();return false;}finally{BZ('');}}
  const missions=(data?.queue||[]).filter(m=>m.kind==='incident'),open=missions.filter(m=>!m.terminal),closed=missions.filter(m=>m.terminal);
  const current=open.find(m=>m.key===pick)||open.find(m=>['en_route','on_site'].includes(m.status))||open.find(m=>NEXT[m.status])||open[0]||null;
  const segments=data?.network?.segments||[],live=current&&data?.network?.incidents?.find(i=>i.id===current.id);
  const me=data?.technicians?.[0],finished=!current&&closed.find(m=>m.status==='resolved'&&Date.now()-m.updatedAt<20*60000);
  const installOpen=inst.filter(it=>it.status!=='installe'),installDone=inst.filter(it=>it.status==='installe');
  // Une carte par mission, celle qui est commencée en premier. Un seul gros bouton plein à l'écran : celui de la première carte.
  const cards=[...(current?[{repair:current,started:['en_route','on_site'].includes(current.status)}]:[]),...installOpen.map(it=>({install:it,started:it.status==='en_route'}))].sort((a,b)=>b.started-a.started);
  const todo=open.filter(m=>NEXT[m.status]).length,checking=open.length-todo,doneCount=closed.length+installDone.length;
  const summary=todo+installOpen.length?[todo&&plural(todo,'réparation'),installOpen.length&&plural(installOpen.length,'installation')].filter(Boolean).join(' et ')+' à faire':checking?'Moov vérifie votre réparation':finished||doneCount?'Rien d’autre à faire pour l’instant':'';
  let main=true;const lead=()=>{const v=main;main=false;return v;};
  return h('div',{className:'tv'},
   h('header',{className:'tv-head'},h('div',{className:'tv-who'},h(Face,{name:user.name,size:44}),h('div',null,h('small',null,me?.team||'Équipe terrain Moov'),h('strong',null,'Bonjour '+first(user.name)))),
    h('div',{className:'tv-head-actions'},window.FGRoleGuide&&h(FGRoleGuide.Button,{role:'technician',compact:true}),window.FGDemo&&h(FGDemo.Badge,{onClick:onAbout}),h('button',{type:'button',className:'tv-icon-btn',onClick:()=>LV(true),'aria-label':'Se déconnecter',title:'Se déconnecter','aria-haspopup':'dialog'},h(Icon,{name:'logout',size:22})))),
   h('main',{className:'tv-main',id:'main'},
    h('div',{className:'tv-title'},h('h1',null,'Mes missions'),summary&&h('p',null,summary)),window.FGRoleGuide&&h(FGRoleGuide.Welcome,{role:'technician',user}),
    error&&!error.key&&h('div',{className:'tv-error',role:'alert'},error.text,h('button',{type:'button',onClick:load},'Réessayer')),
    !data&&!error&&h('div',{className:'tv-card tv-loading',role:'status'},'Chargement de vos missions…'),
    data&&h('div',{className:'tv-grid'},
     h('div',{className:'tv-col'},finished&&doneCard(finished),cards.map(c=>c.repair?[repair(c.repair,lead()),guardian(c.repair),noteCard(c.repair)]:installCard(c.install,lead())),!cards.length&&!finished&&empty()),
     h('aside',{className:'tv-col'},day(),window.FGPush&&h(Alerts,{api}),me&&h('section',{className:'tv-card tv-me'},h('div',{className:'tv-me-row'},h(Face,{name:me.name,size:44}),h('div',null,h('b',null,me.name),h('small',null,me.vehicle||me.team),h('small',null,'Note des clients : '+String(me.rating).replace('.',',')+' sur 5 · '+plural(me.missions,'intervention'))),h('span',{className:'tv-chip'+(me.busy?' busy':'')},me.busy?'En mission':'Disponible')))))),
   toast&&h('div',{className:'tv-toast',role:'status'},h(Icon,{name:'check',size:20}),toast),
   leaving&&h('div',{className:'tv-sheet',role:'dialog','aria-modal':true,'aria-labelledby':'tv-leave-title'},h('button',{type:'button',className:'tv-scrim','aria-label':'Rester connecté',tabIndex:-1,onClick:()=>LV(false)}),
    h('div',{className:'tv-sheet-box'},h('h2',{id:'tv-leave-title'},'Vous déconnecter ?'),h('p',null,'Vos missions restent enregistrées. Vous les retrouverez en vous reconnectant.'),
     h('div',{className:'tv-sheet-actions'},h('button',{type:'button',className:'tv-btn',ref:stay,onClick:()=>LV(false)},'Rester connecté'),h('button',{type:'button',className:'tv-btn danger',onClick:()=>{LV(false);onLogout();}},'Me déconnecter')))));

  // Le même modèle pour une réparation et pour une installation : où, quoi, étapes, puis UN bouton qui dit la prochaine action.
  function card({id,status,pill,meta,title,sub,when,where,steps,step,before,button,why,hint,after,wait}){
   const mine=error&&error.key===id;
   return h('section',{key:id,className:'tv-card tv-mission','data-status':status,'aria-label':title},
    h('div',{className:'tv-mission-top'},h('span',{className:'tv-live'},h('i'),pill),h('small',null,meta)),
    h('h2',null,title),h('p',{className:'tv-mission-sub'},sub),
    when&&h('p',{className:'tv-when'},h(Icon,{name:'clock',size:18}),when),
    h('a',{className:'tv-btn wide',href:route(...where),target:'_blank',rel:'noopener noreferrer'},h(Icon,{name:'pin',size:20}),'Ouvrir l’itinéraire'),
    h('ol',{className:'tv-steps','aria-label':'Étapes de la mission'},steps.map((l,i)=>h('li',{key:l,className:i<step?'done':i===step?'on':'','aria-current':i===step?'step':undefined},h('span',null,i<step?h(Icon,{name:'check',size:14}):i+1),l))),
    before,
    button&&h('div',{className:'tv-action'},
     mine&&h('p',{className:'tv-error',role:'alert'},error.text),
     h('button',{type:'button',className:'tv-btn big'+(button.main?' primary':''),onClick:button.go,disabled:!!busy||!!why,'aria-describedby':id+'-why'},h(Icon,{name:button.icon,size:22}),busy===id?'Envoi…':button.label),
     h('p',{id:id+'-why',className:why?'tv-why':'tv-hint'},why||hint)),
    wait&&h('div',{className:'tv-wait'},h(Icon,{name:'clock',size:20}),h('p',null,wait)),
    after);
  }
  function repair(m,isMain){
   const step=STEPS.findIndex(([k])=>k===m.status),next=NEXT[m.status],list=m.checklist||[],left=list.filter(c=>!c.done).length,onSite=m.status==='on_site',p=parts(m,segments);
   const why=!onSite?'':left?'Cochez d’abord '+(left>1?'les '+left+' consignes':'la consigne')+' ci-dessus.':report.trim().length<3?'Dites d’abord ce que vous avez fait : touchez une réponse ci-dessus.':'';
   const go=()=>act(m,'advance',onSite?{confirm:true,report:report.trim()}:{confirm:true},m.status==='dispatched'?'Bonne route ! Le client vous voit arriver.':m.status==='en_route'?'Arrivée signalée au client.':'Compte rendu envoyé. Moov vérifie le réseau.').then(ok=>{if(ok&&onSite)RP('');});
   const tasks=team(m,list,left);
   return card({id:m.key,status:m.status,pill:STATUS[m.status]||m.statusLabel,meta:'Reçue à '+hour(m.assignedAt||m.createdAt),title:place(m,segments),sub:'Réparation · '+(m.plan?.cause?CAUSE[m.plan.cause]||m.title:m.title),
    where:[p[1],p[0]],steps:STEPS.map(([,l])=>l),step,
    before:onSite&&h(React.Fragment,null,tasks,reportBox()),
    button:next&&m.allowed?.advance&&{label:next.label,icon:m.status==='dispatched'?'truck':m.status==='en_route'?'pin':'check',go,main:isMain},why,hint:next?.hint,
    wait:m.status==='verifying'&&'Merci ! Moov vérifie que les box du quartier se rallument. Vous serez prévenu ici.',
    after:h(React.Fragment,null,stuckBox(m),!onSite&&tasks,['dispatched','en_route'].includes(m.status)&&h('div',{className:'tv-map'},live?.status==='en_route'&&live.position&&window.FGLiveTrip?h(FGLiveTrip.Card,{incident:live,compact:true,map:incident=>h(FGNoc.NetworkMap,{segments,incident})}):window.FGNoc?h(FGNoc.NetworkMap,{segments,incident:live||null}):null))});
  }
  // « Je suis bloqué » : un toucher, et le superviseur le voit tout de suite en tête de sa page (superviseur.cjs).
  function stuckBox(m){
   if(!m.allowed?.note||!['en_route','on_site'].includes(m.status))return null;
   return h('details',{className:'tv-stuck'},h('summary',null,h(Icon,{name:'bell',size:18}),'Je suis bloqué'),
    h('p',null,'Choisissez ce qui vous bloque. Le superviseur est prévenu tout de suite.'),
    h('div',{className:'tv-chips'},STUCK.map(t=>h('button',{type:'button',key:t,className:'tv-chip-btn',disabled:!!busy,onClick:()=>act(m,'note',{body:'Bloqué : '+t+'.'},'Le superviseur est prévenu. Restez en sécurité.')},t))));
  }
  // Installation d'un nouvel abonné : départ, trajet suivi par le client (le serveur constate l'arrivée), fibre posée.
  function installCard(it,isMain){
   const t=it.trip,arrived=!!(t&&(t.arrived||Date.now()>=t.departedAt+t.durationMs)),left=t?Math.max(0,Math.ceil((t.departedAt+t.durationMs-Date.now())/1000)):0,planned=it.status==='planifie';
   return card({id:it.id,status:planned?'dispatched':arrived?'on_site':'en_route',pill:planned?'À installer':arrived?'Sur place':'En route',meta:it.plan.name,title:'Chez '+it.client,sub:'Installation · '+it.quartier+', '+it.commune,
    when:planned&&slot(it.slot),where:[it.quartier,it.commune],steps:['Prévue','En route','Sur place','Fibre posée'],step:planned?0:arrived?2:1,
    button:planned?{label:'Je pars',icon:'truck',go:()=>install(it,'depart'),main:isMain}:{label:'Fibre installée',icon:'check',go:()=>install(it,'done'),main:isMain},
    why:!planned&&!arrived?'Ce bouton s’active à votre arrivée chez le client'+(left?', dans '+left+' s.':'.'):'',
    hint:planned?it.client+' verra votre fourgon arriver sur la carte.':'Posez la box, testez le débit, puis confirmez. '+it.client+' sera prévenu.',
    after:!planned&&h('div',{className:'tv-call'},it.phone&&h('a',{className:'tv-btn',href:'tel:'+it.phone},h(Icon,{name:'phone',size:20}),'Appeler '+it.client),
     h('button',{type:'button',className:'tv-btn',disabled:!!busy||it.told||!arrived,onClick:()=>install(it,'devant')},h(Icon,{name:'bell',size:20}),it.told?it.client+' est prévenu':'Prévenir : je suis devant chez vous'))});
  }
  function empty(){
   return h('section',{className:'tv-card tv-empty'},window.FGAvatar?h(FGAvatar.Sticker,{name:user.name,role:'tech',pose:'thumbs',size:120,say:'Tout est calme !'}):h('span',{className:'tv-empty-icon'},h(Icon,{name:'truck',size:30})),h('h2',null,'Aucune mission pour l’instant.'),h('p',null,'Vous serez prévenu ici.'));
  }
  // Ce que Guardian conseille, d'après l'analyse validée par un responsable Moov.
  function guardian(m){
   if(!m.plan)return null;
   return h('section',{className:'tv-card tv-ai',key:'guide'},
    h('div',{className:'tv-ai-head'},h('span',{className:'tv-ai-orb','aria-hidden':true}),h('h2',null,'Guardian vous guide')),
    h('p',{className:'tv-ai-title'},m.plan.title),
    m.plan.steps?.length>0&&h('ol',{className:'tv-ai-steps'},m.plan.steps.map((v,k)=>h('li',{key:k},h('span',null,k+1),h('p',null,v)))),
    h('div',{className:'tv-plan-meta'},h('span',null,h(Icon,{name:'shield',size:16}),'Plan validé par un responsable Moov')));
  }
  // Consignes à cocher et derniers messages de l'équipe Moov, dans la carte de la mission.
  function team(m,list,left){
   const msgs=(m.notes||[]).filter(n=>n.author!==user.name&&!/^Compte rendu/.test(n.body)).slice(-3);
   if(!list.length&&!msgs.length)return null;
   return h('div',{className:'tv-team'},
    list.length>0&&h('div',{className:'tv-row'},h('h3',null,'Consignes de l’équipe Moov'),h('span',{className:'tv-count'},left?plural(left,'restante'):'Tout est coché')),
    list.length>0&&h('ul',{className:'tv-checklist'},list.map(c=>h('li',{key:c.id},h('label',{className:c.done?'done':''},h('input',{type:'checkbox',checked:c.done,disabled:!!busy||!m.allowed?.check,onChange:e=>act(m,'check',{itemId:c.id,done:e.target.checked})}),h('span',{className:'tv-box','aria-hidden':true},h(Icon,{name:'check',size:16})),h('span',null,c.body,h('small',null,c.done&&c.completedBy?'Fait par '+c.completedBy+(c.completedAt?' à '+hour(c.completedAt):''):'De '+c.author)))))),
    msgs.length>0&&h('ul',{className:'tv-msgs','aria-label':'Messages de l’équipe'},msgs.map(n=>h('li',{key:n.id},h(Face,{name:n.author,size:30}),h('div',null,h('b',null,first(n.author)+' · '+hour(n.at)),h('p',null,n.body))))));
  }
  function reportBox(){
   const add=t=>RP(v=>v.toLowerCase().includes(t.toLowerCase())?v:v.trim()?v.trim().replace(/\.$/,'')+', '+t.charAt(0).toLowerCase()+t.slice(1)+'.':t+'.');
   return h('div',{className:'tv-report'},h('h3',null,'Qu’avez-vous fait ?'),
    h('div',{className:'tv-chips'},REPORT_CHIPS.map(t=>{const on=report.toLowerCase().includes(t.toLowerCase());return h('button',{type:'button',key:t,className:'tv-chip-btn'+(on?' on':''),'aria-pressed':on,onClick:()=>add(t)},on&&h(Icon,{name:'check',size:16}),t);})),
    h('textarea',{value:report,onChange:e=>RP(e.target.value),rows:2,maxLength:1000,placeholder:'Vous pouvez préciser ici.','aria-label':'Compte rendu de l’intervention'}));
  }
  // Un mot pour l'équipe Moov : replié, pour ne pas encombrer la mission.
  function noteCard(m){
   if(!m.allowed?.note)return null;
   return h('details',{className:'tv-card tv-fold',key:'note'},h('summary',null,h(Icon,{name:'note',size:20}),'Écrire à l’équipe Moov'),
    h('form',{className:'tv-note',onSubmit:e=>{e.preventDefault();const body=note.trim();if(body)act(m,'note',{body},'Message envoyé à l’équipe.').then(ok=>{if(ok)NT('');});}},h('textarea',{value:note,onChange:e=>NT(e.target.value),rows:2,maxLength:1000,placeholder:'Ex. : câble arraché au carrefour, il faut une nacelle.','aria-label':'Message pour l’équipe Moov'}),error&&error.key===m.key&&h('p',{className:'tv-error',role:'alert'},error.text),h('button',{type:'submit',className:'tv-btn wide',disabled:!!busy||!note.trim()},h(Icon,{name:'note',size:18}),busy===m.key?'Envoi…':'Envoyer'),!note.trim()&&h('p',{className:'tv-why'},'Écrivez votre message pour pouvoir l’envoyer.')));
  }
  function doneCard(m){
   const rep=(m.notes||[]).filter(n=>/^Compte rendu/.test(n.body)).pop();
   return h('section',{className:'tv-card tv-done',key:'done'},h('span',{className:'tv-done-icon'},h(Icon,{name:'check',size:30})),h('h2',null,'Mission terminée, bravo !'),h('p',null,'Internet est revenu à '+place(m,segments)+'. Moov a vérifié les box du quartier.'),rep&&h('blockquote',null,rep.body.replace(/^Compte rendu : /,'')),!cards.length&&h('small',{className:'tv-muted'},'Vous serez prévenu ici dès qu’une nouvelle mission arrive.'));
  }
  // Journée : les autres réparations à ouvrir d'un toucher, et tout ce qui est terminé (réparations et installations).
  function day(){
   const others=open.filter(m=>!current||m.key!==current.key);
   if(!others.length&&!doneCount)return null;
   return h('section',{className:'tv-card tv-day'},h('div',{className:'tv-row'},h('h2',null,'Ma journée'),h('span',{className:'tv-count'},plural(doneCount,'terminée'))),
    h('ul',null,others.map(m=>h('li',{key:m.key},h('button',{type:'button',className:'tv-day-row',onClick:()=>{P(m.key);scrollTo({top:0,behavior:'smooth'});}},h('span',{className:'tv-dot '+m.status}),h('span',null,h('b',null,place(m,segments)),h('small',null,(STATUS[m.status]||m.statusLabel)+' · toucher pour ouvrir')),h(Icon,{name:'arrow',size:20})))),
     closed.slice(0,6).map(m=>h('li',{key:m.key,className:'tv-day-row'},h('span',{className:'tv-dot done'},h(Icon,{name:'check',size:12})),h('span',null,h('b',null,place(m,segments)),h('small',null,'Réparation · '+(STATUS[m.status]||m.statusLabel)+' · '+hour(m.updatedAt))))),
     installDone.map(it=>h('li',{key:it.id,className:'tv-day-row'},h('span',{className:'tv-dot done'},h(Icon,{name:'check',size:12})),h('span',null,h('b',null,'Chez '+it.client),h('small',null,'Fibre posée'+(it.rating?' · note du client : '+it.rating+' sur 5':'')+(it.comment?' · « '+it.comment+' »':'')))))));
  }
 }
 window.FGTech={App,CAUSE};
})();
