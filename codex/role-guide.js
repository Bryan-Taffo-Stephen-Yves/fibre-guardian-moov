/* Guide « Mon rôle » (audit des portails, 8 décembre 2026).
   Un bouton dans l'en-tête de chaque portail Moov (Conseiller, Superviseur, Technicien, Direction) ouvre un panneau court :
   votre rôle, vos gestes, ce que vous ne faites pas, « Que faire si… », et le circuit d'une panne avec « Vous êtes ici ».
   À la première ouverture d'un compte, une petite carte de bienvenue le propose une fois. Rien n'est envoyé au serveur. */
(function(){'use strict';
 const h=React.createElement,{useState:S,useEffect:E,useRef:R}=React;
 // Le circuit d'une panne, du repérage à la clôture. « who » : les rôles qui agissent à cette étape.
 const CIRCUIT=[
  ['Guardian repère la panne','Il ouvre le dossier tout seul et prépare un plan.',[]],
  ['Le conseiller rassure les clients','Il répond à ceux qui appellent ou écrivent.',['agent']],
  ['Le superviseur décide','Il valide le plan et envoie le technicien.',['supervisor']],
  ['Le technicien répare','Il part, arrive, répare et dit ce qu’il a fait.',['technician']],
  ['Le superviseur vérifie','Il clôt quand toutes les box sont revenues. Guardian prévient les clients.',['supervisor']],
  ['La direction suit','Elle regarde les chiffres et intervient seulement si ça bloque.',['admin']]
 ];
 const ROLES={
  agent:{name:'Conseiller',role:'Vous êtes la voix de Moov pour les clients.',
   does:['Prendre un dossier client : touchez-le, puis « Prendre en charge ».','Répondre au client avec « Informer le client ».','Écrire une note pour l’équipe quand vous avez un doute.'],
   not:['Valider un plan ou envoyer un technicien : c’est le superviseur.','Réparer sur place : c’est le technicien.'],
   cases:[['Un client appelle et son quartier est en panne','Rassurez-le : l’équipe est prévenue. Il suit tout, technicien compris, dans son appli Fibre Guardian.'],
    ['Le problème vient de chez lui (Wi-Fi, appareil)','Lisez sa demande, prenez le dossier et répondez-lui avec « Informer le client ».'],
    ['Un dossier attend le superviseur','Vous n’avez rien à valider. Prenez les dossiers clients en attendant.'],
    ['Vous ne savez pas quoi faire','Écrivez une note dans le dossier et prévenez le superviseur.']]},
  supervisor:{name:'Superviseur',role:'Vous décidez pour le réseau.',
   does:['Valider le plan préparé par Guardian.','Choisir et envoyer le technicien.','Vérifier le retour des box, puis clore le dossier.'],
   not:['Répondre aux clients : c’est le conseiller.','Réparer sur place : c’est le technicien.'],
   cases:[['Plusieurs pannes en même temps','Commencez par celle qui a le plus de box éteintes. La page Superviseur les classe pour vous.'],
    ['Un dossier porte « Message de… »','Le technicien vous écrit. Lisez-le en haut du dossier et envoyez de l’aide si besoin.'],
    ['Le technicien a dit « C’est réparé »','Ouvrez le dossier et touchez le bouton de vérification. Ne clôturez qu’avec toutes les box revenues.'],
    ['Le technicien ne peut pas confirmer son départ','Vous pouvez le faire à sa place depuis le dossier, seulement en secours.']]},
  technician:{name:'Technicien',role:'Vous réparez sur le terrain.',
   does:['Touchez « Je pars » en partant : le client voit votre trajet.','Touchez « Je suis arrivé » sur place.','Dites ce que vous avez fait, puis « C’est réparé ».'],
   not:['Clore le dossier : le superviseur le fait après avoir vérifié les box.'],
   cases:[['Il vous faut du matériel ou de l’aide','Ouvrez « Écrire à l’équipe Moov » et dites ce qu’il faut. Le bureau le voit sur le dossier.'],
    ['Ce n’est pas la panne annoncée','Décrivez ce que vous voyez dans « Écrire à l’équipe Moov ».'],
    ['Danger électrique ou câble au sol','Ne touchez à rien, éloignez les gens et écrivez au bureau.'],
    ['Vous ne voyez aucune mission','C’est normal : elle arrive ici dès que le superviseur vous envoie.']]},
  admin:{name:'Direction',role:'Vous suivez la santé du réseau et le travail des équipes.',
   does:['Lire le point de Guardian dans Superviseur, onglet « Rapport ».','Regarder ce que Guardian rapporte dans « Impact ».','Intervenir seulement si un dossier traîne.'],
   not:['Le travail de tous les jours : laissez le conseiller et le superviseur faire.'],
   cases:[['Une grosse panne dure','Ouvrez la page Superviseur : vous voyez où en est le dossier et qui s’en occupe.'],
    ['Vous présentez au jury','Ouvrez « Simulations » : la salle du jury et la démo automatique sont là.'],
    ['Un nouveau membre de l’équipe arrive','Montrez-lui ce guide : chaque rôle a le sien.']]}
 };
 const key=r=>r==='technician'?'technician':ROLES[r]?r:null;
 const seenKey=(r,user)=>'fg-role-guide:'+r+':'+(user?.id||user?.email||'');
 function Panel({role,onClose}){
  const g=ROLES[role],box=R(null);
  E(()=>{const previous=document.activeElement;box.current?.querySelector('button')?.focus();const esc=e=>{if(e.key==='Escape')onClose();};document.addEventListener('keydown',esc);return()=>{document.removeEventListener('keydown',esc);previous?.focus?.();};},[]);
  return h('div',{className:'rg-layer',onClick:e=>{if(e.target===e.currentTarget)onClose();}},
   h('section',{ref:box,className:'rg-sheet',role:'dialog','aria-modal':'true','aria-labelledby':'rg-title'},
    h('header',{className:'rg-head'},h('div',null,h('small',null,'Mon rôle'),h('h2',{id:'rg-title'},g.name)),h('button',{type:'button',className:'rg-close',onClick:onClose,'aria-label':'Fermer le guide'},'×')),
    h('p',{className:'rg-lead'},g.role),
    h('h3',null,'Ce que vous faites'),h('ol',{className:'rg-does'},g.does.map(t=>h('li',{key:t},t))),
    h('h3',null,'Ce que vous ne faites pas'),h('ul',{className:'rg-not'},g.not.map(t=>h('li',{key:t},t))),
    h('h3',null,'Que faire si…'),h('div',{className:'rg-cases'},g.cases.map(([q,a],n)=>h('details',{key:q,className:'rg-case',open:n===0},h('summary',null,q),h('p',null,a)))),
    h('h3',null,'Le circuit d’une panne'),
    h('ol',{className:'rg-circuit'},CIRCUIT.map(([t,d,who],n)=>{const me=who.includes(role);return h('li',{key:t,className:me?'is-me':''},h('span',{className:'rg-step','aria-hidden':true},n+1),h('div',null,h('strong',null,t,me&&h('em',null,'Vous êtes ici')),h('p',null,d)));})),
    h('button',{type:'button',className:'rg-ok',onClick:onClose},'J’ai compris')));
 }
 // Bouton de l'en-tête. « compact » : version plus petite pour l'en-tête bleu du technicien.
 function Button({role,compact}){
  const r=key(role),[open,O]=S(false);if(!r)return null;
  return h(React.Fragment,null,h('button',{type:'button',className:'rg-button'+(compact?' is-compact':''),onClick:()=>O(true),'aria-haspopup':'dialog','aria-label':'Mon rôle',title:'Mon rôle'},h('span',{'aria-hidden':true},'?'),!compact&&'Mon rôle'),open&&h(Panel,{role:r,onClose:()=>O(false)}));
 }
 // Carte de bienvenue, une seule fois par compte et par appareil.
 function Welcome({role,user}){
  const r=key(role),k=seenKey(r,user),[hidden,H]=S(()=>{try{return !r||!user||localStorage.getItem(k)==='1';}catch{return true;}}),[open,O]=S(false);
  if(!r||hidden)return open?h(Panel,{role:r,onClose:()=>O(false)}):null;
  const done=()=>{try{localStorage.setItem(k,'1');}catch{}H(true);};
  const first=String(user.name||'').split(' ')[0];
  return h('section',{className:'rg-welcome',role:'status'},h('span',{className:'rg-welcome-icon','aria-hidden':true},'?'),
   h('div',null,h('strong',null,(first?'Bienvenue '+first+'. ':'')+'Vous êtes '+ROLES[r].name.toLowerCase()+'.'),h('p',null,ROLES[r].role+' Voici votre rôle en 20 secondes.')),
   h('div',{className:'rg-welcome-actions'},h('button',{type:'button',className:'rg-ok',onClick:()=>{done();O(true);}},'Voir mon rôle'),h('button',{type:'button',className:'rg-later',onClick:done},'Plus tard')));
 }
 window.FGRoleGuide={Button,Welcome,Panel,ROLES,CIRCUIT};
})();
