/* Paiement Moov Money du changement de forfait, proposé par Guardian.
   Checkout : une page de paiement aux couleurs de Moov Money (compte, montant, numéro, code secret),
   puis Success : la fenêtre « Vous avez pris le forfait Fibre 200 Mb/s ».
   Le code secret saisi ne quitte jamais le téléphone : il n'est ni envoyé ni gardé.
   Le montant et le forfait sont contrôlés par le serveur (journey-store.cjs, action upgrade-pay).
   Forfait plus cher : le devis du serveur donne la différence, les jours restants et le 1er du mois suivant ;
   prorata() les met en une phrase, reprise par la page « Changer de forfait » et par Guardian. */
(function(){
 'use strict';
 const h=React.createElement,{useState:S,useEffect:E,useRef:R}=React;
 const fcfa=n=>Number(n||0).toLocaleString('fr-FR')+' FCFA';
 const reduced=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 const wait=ms=>new Promise(r=>setTimeout(r,reduced()?Math.min(ms,300):ms));
 const ref=()=>'MM'+Date.now().toString(36).toUpperCase().slice(-6)+Math.floor(Math.random()*90+10);
 const F=n=>Number(n||0).toLocaleString('fr-FR')+' F';
 // Les mois se comptent à l'heure d'Abidjan (UTC), comme sur le serveur.
 const firstOf=at=>new Date(at).toLocaleDateString('fr-FR',{day:'numeric',month:'long',timeZone:'UTC'}).replace(/^1 /,'1er\u00a0');
 const monthOf=at=>new Date(at).toLocaleDateString('fr-FR',{month:'long',timeZone:'UTC'});
 // « 10 000 F × 10 jours restants ÷ 30 = 3 333 F aujourd’hui, puis 35 000 F par mois à partir du 1er décembre »
 function prorata(q,price){
  if(!q||!q.daysLeft||!q.daysInMonth)return '';
  return F(q.diff)+' × '+q.daysLeft+(q.daysLeft>1?' jours restants':' jour restant')+' ÷ '+q.daysInMonth+' = '+F(q.amount)+' aujourd’hui'+(price?', puis '+F(price)+' par mois à partir du '+firstOf(q.nextBilling):'');
 }
 // Opérateur le plus probable d'après le début du numéro : 01 Moov, 05 MTN, 07 Orange.
 const guess=p=>{const d=String(p||'').replace(/\D/g,'').replace(/^225(?=\d{10}$)/,'');return d.startsWith('01')?'moov':d.startsWith('05')?'mtn':d.startsWith('07')?'orange':null;};
 function Icon({d,size=20,width=1.9}){return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:width,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:false},h('path',{d}));}
 const I={close:'m6 6 12 12M18 6 6 18',lock:'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',check:'m5 12 5 5 9-10',wifi:'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',back:'m15 6-6 6 6 6',share:'M12 3v12M8 7l4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6',download:'M12 3v12M8 11l4 4 4-4M5 21h14'};

 // Garde le focus dans la fenêtre et ferme avec Échap.
 function useDialog(onClose,first){E(()=>{const prev=document.activeElement;first.current?.focus();const k=e=>{if(e.key==='Escape')onClose();};addEventListener('keydown',k);return()=>{removeEventListener('keydown',k);prev?.focus?.();};},[]);}

 // Reçu d'un paiement : le même pour l'écran « Paiement réussi » et pour « Mes paiements » (Mon compte).
 // receipt = {title, amount, ref, at, account, name, lines:[[libellé, valeur]]}
 const dateOf=at=>new Date(at).toLocaleString('fr-FR',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
 function receiptText(r){
  return ['Reçu Moov Money · Moov Africa Fibre',r.title,'Montant payé : '+fcfa(r.amount)].concat((r.lines||[]).map(([k,v])=>k+' : '+v),[
   'Compte fibre : '+r.account,'Référence : '+r.ref,'Date : '+dateOf(r.at)]).join('\n');
 }
 // Image PNG du reçu, dessinée aux couleurs de la marque (variables --moov-*).
 function receiptImage(r){
  const css=getComputedStyle(document.documentElement),c=k=>css.getPropertyValue(k).trim(),W=720,rows=[['Montant payé',fcfa(r.amount)]].concat(r.lines||[],[['Compte fibre',r.account],['Titulaire',r.name||''],['Référence',r.ref],['Date',dateOf(r.at)]]).filter(x=>x[1]);
  const H=330+rows.length*64,cv=document.createElement('canvas');cv.width=W;cv.height=H;const g=cv.getContext('2d'),font=w=>w+' system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
  g.fillStyle=c('--moov-white');g.fillRect(0,0,W,H);
  g.fillStyle=c('--moov-primary');g.fillRect(0,0,W,150);
  g.fillStyle=c('--moov-white');g.font=font('700 36px');g.fillText('Moov Money',48,70);g.font=font('500 24px');g.fillText('Reçu de paiement · Moov Africa Fibre',48,110);
  g.fillStyle=c('--moov-success');g.font=font('700 26px');g.fillText('✓ Paiement réussi',48,205);
  g.fillStyle=c('--moov-ink');g.font=font('700 30px');g.fillText(String(r.title).slice(0,40),48,250);
  rows.forEach(([k,v],i)=>{const y=310+i*64;g.fillStyle=c('--moov-line');g.fillRect(48,y-40,W-96,1);
   g.fillStyle=c('--moov-text-muted');g.font=font('500 24px');g.fillText(k,48,y);
   g.fillStyle=c('--moov-ink');g.font=font('650 24px');g.textAlign='right';g.fillText(String(v),W-48,y);g.textAlign='left';});
  g.fillStyle=c('--moov-text-muted');g.font=font('500 20px');g.fillText('Gardez ce reçu : la référence prouve votre paiement.',48,H-36);
  return cv;
 }
 function ReceiptActions({receipt,className=''}){
  const [note,N]=S(''),[file,FI]=S(null),name='recu-moov-'+receipt.ref+'.png',text=receiptText(receipt);
  const canShare=typeof navigator!=='undefined'&&typeof navigator.share==='function';
  // L'image est préparée à l'avance : sur iPhone, le partage doit partir tout de suite après le toucher.
  E(()=>{if(!canShare||typeof File!=='function')return;let alive=true;try{receiptImage(receipt).toBlob(b=>{if(alive&&b)FI(new File([b],name,{type:'image/png'}));},'image/png');}catch{}return()=>{alive=false;};},[receipt.ref]);
  function download(){
   try{const a=document.createElement('a');a.href=receiptImage(receipt).toDataURL('image/png');a.download=name;document.body.appendChild(a);a.click();a.remove();N('Reçu prêt. Gardez l’image sur votre téléphone.');}
   catch{N('Le reçu n’a pas pu être préparé. Faites une capture d’écran.');}
  }
  function share(){
   const data=file&&navigator.canShare&&navigator.canShare({files:[file]})?{files:[file],title:'Reçu Moov Money',text}:{title:'Reçu Moov Money',text};
   navigator.share(data).catch(e=>{if(e&&e.name!=='AbortError')N('Le partage n’a pas marché. Utilisez « Télécharger ».');});
  }
  const shareInner=[h(Icon,{key:'i',d:I.share,size:18}),'Partager le reçu'];
  return h('div',{className:'mm-receipt '+className},
   canShare?h('button',{type:'button',className:'mm-receipt-btn',onClick:share},shareInner):
    h('a',{className:'mm-receipt-btn',href:'https://wa.me/?text='+encodeURIComponent(text),target:'_blank',rel:'noopener'},shareInner),
   h('button',{type:'button',className:'mm-receipt-btn',onClick:download},h(Icon,{d:I.download,size:18}),'Télécharger'),
   note&&h('p',{className:'mm-receipt-note',role:'status'},note));
 }
 function Checkout({quote,customer,account,onPay,onDone,onClose,online,backLabel='Retour à Guardian'}){
  // online : vrai paiement Mobile Money (jeko.cjs), avec le choix de l'opérateur. Sans lui, paiement Moov Money de l'application.
  const [step,ST]=S('review'),[pin,P]=S(''),[phone,PH]=S(customer?.phone||''),[error,X]=S(''),first=R(null),alive=R(true);
  const [method,MT]=S(()=>online?(guess(customer?.phone)||'moov'):'moov'),op=online?online.methods.find(m=>m.id===method)||online.methods[0]:null;
  E(()=>()=>{alive.current=false;},[]);
  useDialog(()=>{if(step!=='processing'&&step!=='waiting')onClose();},first);
  const plan=quote.to||{},amount=quote.amount||0;
  // MTN et Moov : le client tape son code dans la fenêtre qui s'ouvre sur son téléphone ; on attend la confirmation (3 minutes au plus).
  async function waitFor(ref){
   for(let k=0;k<45&&alive.current;k++){await wait(4000);if(!alive.current)return;
    let r;try{r=await online.check(ref);}catch{continue;}
    if(r.status==='success'){onDone(r);return;}
    if(r.status==='error'){ST('review');X('Le paiement n’a pas abouti. Vérifiez votre solde et réessayez.');return;}}
   if(alive.current){ST('review');X('Pas de réponse de votre téléphone. Si vous avez validé, votre facture sera marquée payée dans un instant.');}
  }
  async function submitOnline(){
   const digits=phone.replace(/\D/g,'').replace(/^225(?=\d{10}$)/,'');
   if(!/^(01|05|07)\d{8}$/.test(digits)){X('Entrez votre numéro à 10 chiffres (01, 05 ou 07…).');return;}
   if(op.prefix&&!digits.startsWith(op.prefix)){X('Un numéro '+op.label+' commence par '+op.prefix+'.');return;}
   ST('processing');
   try{const r=await online.start(method,digits);
    if(r.mode==='redirect'&&r.redirectUrl){location.assign(r.redirectUrl);return;}
    ST('waiting');waitFor(r.ref);
   }catch(err){ST('review');X(err?.message||'Le paiement n’a pas pu être lancé. Réessayez.');}
  }
  async function submit(e){
   e.preventDefault();X('');
   if(online)return submitOnline();
   if(phone.replace(/\D/g,'').length<8){X('Entrez votre numéro Moov Money.');return;}
   if(!/^\d{4}$/.test(pin)){X('Entrez votre code secret à 4 chiffres.');return;}
   ST('processing');P('');
   try{const [r]=await Promise.all([onPay(),wait(1800)]);onDone(r);}catch(err){ST('review');X(err?.message||'Le paiement n’a pas abouti. Réessayez.');}
  }
  return h('div',{className:'mm-overlay',role:'dialog','aria-modal':'true','aria-labelledby':'mm-title'},
   h('section',{className:'mm-sheet'},
    h('header',{className:'mm-head'},
     online&&method!=='moov'?h('span',{className:'mm-logo'},op.label):h('span',{className:'mm-logo','aria-hidden':true},h('b',null,'M'),'oov ',h('i',null,'Money')),
     h('span',{className:'mm-secure'},h(Icon,{d:I.lock,size:14}),'Paiement sécurisé'),
     h('button',{type:'button',className:'mm-close',ref:first,onClick:onClose,disabled:step==='processing'||step==='waiting','aria-label':'Fermer le paiement'},h(Icon,{d:I.close,size:18}))),
    step==='waiting'?h('div',{className:'mm-processing',role:'status','aria-live':'polite'},h('span',{className:'mm-spinner','aria-hidden':true}),h('strong',null,'Validez sur votre téléphone'),h('p',null,'Une fenêtre '+op.label+' s’ouvre sur votre téléphone. Tapez votre code secret pour payer '+fcfa(amount)+'.'),h('p',null,'Cette page se met à jour toute seule.')):
    step==='processing'?h('div',{className:'mm-processing',role:'status','aria-live':'polite'},h('span',{className:'mm-spinner','aria-hidden':true}),h('strong',null,'Validation de votre paiement…'),h('p',null,'Ne fermez pas cette page.')):
    h('form',{className:'mm-body',onSubmit:submit},
     h('div',{className:'mm-merchant'},h('span',{className:'mm-merchant-ico','aria-hidden':true},h(Icon,{d:I.wifi,size:22})),h('div',null,h('small',null,'Payer à'),h('strong',null,'Moov Africa · Fibre'))),
     h('h2',{id:'mm-title',className:'mm-amount'},fcfa(amount)),
     h('p',{className:'mm-what'},quote.label||'Passage au forfait Fibre '+plan.mbps+' Mb/s'),
     quote.daysLeft&&h('p',{className:'mm-prorata'},h('strong',null,quote.daysLeft>=quote.daysInMonth?'Vous payez la différence pour tout le mois de '+monthOf(quote.nextBilling-1)+'.':'Vous payez seulement les jours restants de ce mois.'),' '+prorata(quote,plan.price)+'.'),
     h('dl',{className:'mm-recap'},
      h('div',null,h('dt',null,'Compte fibre'),h('dd',null,account)),
      h('div',null,h('dt',null,'Titulaire'),h('dd',null,customer?.name||'')),
      quote.period?h('div',null,h('dt',null,'Facture'),h('dd',null,quote.period)):h('div',null,h('dt',null,'Nouveau forfait'),h('dd',null,plan.mbps+' Mb/s · '+fcfa(plan.price)+'/mois',quote.nextBilling&&h('small',null,'à partir du '+firstOf(quote.nextBilling)))),
      h('div',null,h('dt',null,'Frais'),h('dd',null,'0 FCFA'))),
     online&&h('fieldset',{className:'mm-ops'},h('legend',null,'Payer avec'),
      h('div',{className:'mm-ops-row'},online.methods.map(m=>h('label',{key:m.id,className:'mm-op'+(m.id===method?' is-on':'')},
       h('input',{type:'radio',name:'mm-op',value:m.id,checked:m.id===method,onChange:()=>{MT(m.id);X('');}}),h('span',null,m.label))))),
     online?h('label',{className:'mm-field'},h('span',null,'Votre numéro '+op.label),h('input',{type:'tel',inputMode:'tel',autoComplete:'tel',value:phone,onChange:e=>{PH(e.target.value);const g=guess(e.target.value);if(g&&op.prefix&&g!==method)MT(g);},placeholder:op.prefix?op.prefix+' 00 00 00 00':'07 00 00 00 00',required:true}),
      h('small',null,op.ussd?'Vous validez avec votre code secret, sur votre téléphone. Ne le tapez jamais ici.':'Vous validez dans l’application '+op.label+', puis vous revenez ici.')):
     h(React.Fragment,null,
     h('label',{className:'mm-field'},h('span',null,'Numéro Moov Money'),h('input',{type:'tel',inputMode:'tel',autoComplete:'tel',value:phone,onChange:e=>PH(e.target.value),placeholder:'07 00 00 00 00',required:true})),
     h('label',{className:'mm-field'},h('span',null,'Code secret'),h('input',{className:'mm-pin',type:'password',inputMode:'numeric',autoComplete:'off',maxLength:4,pattern:'[0-9]{4}',value:pin,onChange:e=>P(e.target.value.replace(/\D/g,'').slice(0,4)),placeholder:'••••','aria-describedby':'mm-pin-help'}),h('small',{id:'mm-pin-help'},'4 chiffres. Votre code reste sur ce téléphone. Moov ne vous le demandera jamais, ni par appel, ni par SMS, ni sur WhatsApp.'))),
     error&&h('p',{className:'mm-error',role:'alert'},error),
     h('button',{className:'mm-pay',type:'submit'},'Payer '+fcfa(amount)+(online?' avec '+op.label:'')),
     h('button',{type:'button',className:'mm-cancel',onClick:onClose},h(Icon,{d:I.back,size:16}),backLabel))));
 }

 function Success({plan,amount,account,name,nextBilling,paidAt,reference,onClose,onDiscover,closeLabel='Continuer avec Guardian'}){
  const first=R(null),[code]=S(()=>reference||ref()),[at]=S(()=>paidAt||Date.now()),when=new Date(at).toLocaleString('fr-FR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
  useDialog(onClose,first);
  return h('div',{className:'mm-overlay mm-overlay--center',role:'dialog','aria-modal':'true','aria-labelledby':'mm-ok-title'},
   h('section',{className:'mm-success'},
    h('span',{className:'mm-burst','aria-hidden':true},Array.from({length:12},(_,k)=>h('i',{key:k,style:{'--k':k}}))),
    h('span',{className:'mm-check','aria-hidden':true},h(Icon,{d:I.check,size:40,width:2.6})),
    h('small',{className:'mm-ok-kicker'},'Paiement réussi'),
    h('h2',{id:'mm-ok-title'},'Vous avez pris le forfait Fibre '+plan.mbps+' Mb/s'),
    h('p',null,'Votre nouveau débit est déjà actif. Profitez-en !'),
    h('dl',{className:'mm-recap'},
     h('div',null,h('dt',null,'Débit'),h('dd',null,plan.mbps+' Mb/s')),
     h('div',null,h('dt',null,'Prix mensuel'),h('dd',null,fcfa(plan.price),nextBilling&&h('small',null,'dès le '+firstOf(nextBilling)))),
     h('div',null,h('dt',null,'Montant payé'),h('dd',null,fcfa(amount))),
     h('div',null,h('dt',null,'Compte fibre'),h('dd',null,account)),
     h('div',null,h('dt',null,'Référence'),h('dd',null,code)),
     h('div',null,h('dt',null,'Date'),h('dd',null,when))),
    h(ReceiptActions,{receipt:{title:'Passage à '+plan.mbps+' Mb/s',amount,ref:code,at,account,name,lines:[['Nouveau forfait',plan.mbps+' Mb/s · '+fcfa(plan.price)+'/mois']]}}),
    h('button',{type:'button',className:'mm-pay',ref:first,onClick:onDiscover},'Voir ma connexion'),
    h('button',{type:'button',className:'mm-cancel',onClick:onClose},closeLabel)));
 }
 window.FGPay={Checkout,Success,ReceiptActions,receiptText,prorata,monthOf};
})();
