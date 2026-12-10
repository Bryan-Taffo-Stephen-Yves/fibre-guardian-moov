/* La voix du serveur vocal Moov : on ENTEND l'appel (« Appeler Moov » et le 111 du téléphone sans internet).
   - Chaque phrase de l'appel est un petit MP3 fabriqué par le serveur (appel-voix.cjs), avec la voix française
     de Guardian sur WhatsApp. Les sons sont demandés pendant que la ligne sonne, pour partir sans attendre.
   - Si le son n'arrive pas, le téléphone lit la phrase avec sa propre voix française.
   - iPhone : le son ne démarre qu'après un toucher. unlock() est appelé dans le toucher du bouton d'appel ;
     il joue un instant de silence sur le lecteur qui servira à tout l'appel, et demande à Safari de jouer
     le son même quand le téléphone est en mode silencieux, comme un vrai appel.
   say(i, texte) renvoie une promesse tenue quand la phrase est finie : l'écran montre la bulle suivante à ce moment. */
(function(){
 'use strict';
 let player=null,sounds=[],turn=0,pending=null,session=false;
 // Un conseiller au téléphone parle vite et net : la voix est lue 25 % plus vite, sans changer son timbre.
 const RATE=1.25;
 // Un quart de seconde de silence (sons/silence.mp3, 1 Ko), joué dans le toucher pour « ouvrir » le son.
 // Tout reste sur le site lui-même : la politique de sécurité des pages refuse les sons venus d'ailleurs.
 const SILENCE='sons/silence.mp3';

 // À appeler dans le toucher du bouton d'appel.
 function unlock(){
  try{const a=navigator.audioSession;if(a&&a.type!=='playback'){a.type='playback';session=true;}}catch(_){}
  try{if(!player){player=new Audio();player.preload='auto';player.setAttribute('playsinline','');}player.src=SILENCE;const p=player.play();if(p)p.catch(()=>{});}catch(_){}
  try{if(window.speechSynthesis&&window.SpeechSynthesisUtterance){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(' ');u.volume=0;speechSynthesis.speak(u);}}catch(_){}
 }
 function forget(){sounds=[];}
 // voice = { id, n } renvoyé par le serveur au début de l'appel.
 function prepare(voice){
  forget();
  if(!voice||!/^[0-9a-f]{24}$/.test(voice.id||'')||!voice.n)return;
  // Chaque son est demandé une fois tout de suite (le serveur le prépare et le navigateur le garde 10 minutes),
  // puis joué depuis la même adresse.
  sounds=Array.from({length:Math.min(voice.n,12)},(_,i)=>{const url='/api/noc/call/voix/'+voice.id+'/'+i+'.mp3';
   return fetch(url,{credentials:'same-origin',signal:AbortSignal.timeout(15000)}).then(r=>r.ok?r.arrayBuffer().then(b=>b.byteLength?url:null):null).catch(()=>null);});
 }
 function frenchVoice(){const list=window.speechSynthesis?.getVoices?.()||[];return list.find(v=>/^fr[-_]FR/i.test(v.lang)&&/google|natural|neural|amélie|thomas/i.test(v.name))||list.find(v=>/^fr[-_]FR/i.test(v.lang))||list.find(v=>/^fr/i.test(v.lang))||null;}
 function phoneVoice(text,end){
  if(!window.speechSynthesis||!window.SpeechSynthesisUtterance)return false;
  const u=new SpeechSynthesisUtterance(String(text).replace(/\bWi-Fi\b/gi,'wifi'));u.lang='fr-FR';u.rate=1.15;const v=frenchVoice();if(v)u.voice=v;
  u.onend=u.onerror=end;speechSynthesis.speak(u);return true;
 }
 // Arrête la phrase en cours ; sa promesse est tenue tout de suite (l'écran continue sans le son).
 function stop(){turn++;if(player){player.onended=player.onerror=null;try{player.pause();}catch(_){}}try{window.speechSynthesis?.cancel();}catch(_){}const p=pending;pending=null;p?.();}
 // Fin de l'appel : plus de son, et le téléphone retrouve son réglage habituel (mode silencieux respecté).
 function release(){stop();forget();if(session){try{navigator.audioSession.type='auto';}catch(_){}session=false;}}
 function say(i,text){
  stop();const mine=++turn;
  return new Promise(done=>{
   let over=false,guard=0;
   const end=()=>{if(over)return;over=true;clearTimeout(guard);if(pending===end)pending=null;done();};
   pending=end;
   // Filet de sécurité : certaines voix ne disent jamais « fini ».
   guard=setTimeout(end,Math.max(3500,String(text||'').length*90)+3000);
   const fallback=()=>{if(over||mine!==turn)return;if(player)player.onended=player.onerror=null;if(!phoneVoice(text,end))end();};
   const wait=sounds[i]?Promise.race([sounds[i],new Promise(r=>setTimeout(()=>r(null),3000))]):Promise.resolve(null);
   wait.then(url=>{
    if(over||mine!==turn)return;
    if(!url||!player)return fallback();
    player.onended=end;player.onerror=fallback;player.src=url;player.defaultPlaybackRate=RATE;player.playbackRate=RATE;try{player.preservesPitch=true;}catch(_){}
    try{const p=player.play();if(p)p.catch(fallback);}catch(_){fallback();}
   });
  });
 }
 window.FGAppelVoix={unlock,prepare,say,stop,release};
})();
