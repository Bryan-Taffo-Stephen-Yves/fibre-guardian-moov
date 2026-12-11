'use strict';
const http=require('node:http'),https=require('node:https'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {Store,passwordHash,passwordMatches}=require('./pilot-store.cjs');
const operator=require('./operator-store.cjs');
const approvals=require('./approval-store.cjs');
const journey=require('./journey-store.cjs');
const guardianAi=require('./guardian-ai.cjs');
const langues=require('./langues.cjs'),boxReading=require('./box-reading.cjs');
const noc=require('./noc-store.cjs');
const jury=require('./jury-store.cjs');
const workspace=require('./noc-workspace.cjs');
const roleBar=require('./role-bar.cjs');
const {id,token,hash,Problem,insist,word,paragraph,number,metrics,diagnose,recording,floorplan,placement}=require('./pilot-model.cjs');
const ROOT=path.resolve(__dirname,'..'),TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.webmanifest':'application/manifest+json','.mp3':'audio/mpeg','.m4a':'audio/mp4','.ogg':'audio/ogg','.opus':'audio/ogg'};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),LOGIN_FAILS=5,LOGIN_FAIL_MS=15*60000;
// Fichiers fixes gardés en mémoire avec leur empreinte (ETag) et leur version compressée ; relus seulement s'ils changent sur le disque.
const STATIC=new Map(),ZIP=new Set(['.html','.js','.css','.svg','.json','.webmanifest']);
async function staticFile(target,ext){const st=await fs.promises.stat(target);if(!st.isFile())throw new Error('pas un fichier');const known=STATIC.get(target);if(known&&known.mtime===st.mtimeMs&&known.size===st.size)return known;
 const raw=await fs.promises.readFile(target),etag='"'+crypto.createHash('sha1').update(raw).digest('base64url').slice(0,22)+'"',gz=ZIP.has(ext)&&raw.length>1024?zlib.gzipSync(raw,{level:6}):null;
 const file={mtime:st.mtimeMs,size:st.size,raw,etag,gz:gz&&gz.length<raw.length?gz:null};STATIC.set(target,file);return file;}
async function body(req,max=1048576){insist((req.headers['content-type']||'').split(';')[0]==='application/json','JSON requis.',415);let size=0,parts=[];for await(const chunk of req){size+=chunk.length;insist(size<=max,'Requête trop volumineuse.',413);parts.push(chunk);}try{const v=JSON.parse(Buffer.concat(parts).toString());insist(v&&typeof v==='object'&&!Array.isArray(v),'Objet JSON requis.');return v;}catch(e){if(e instanceof Problem)throw e;throw new Problem(400,'JSON invalide.');}}
function createGuardianServer(options={}){
 const store=options.store||new Store(options.db||path.join(__dirname,'.local','pilot.sqlite'));
 operator.migrate(store);
 approvals.migrate(store);
 journey.migrate(store);
 noc.migrate(store);
 jury.migrate(store);
 // Vrais WhatsApp seulement si WHATSAPP_TOKEN et WHATSAPP_PHONE_ID sont réglés ; sinon rien ne part.
 const WA=require('./whatsapp.cjs'),whatsapp=WA.start(store,{env:options.env||process.env,onError:e=>options.onError?.(e)});
 // Réglages des alertes, lus aussi par whatsapp-compte.cjs (places WhatsApp partagées, numéros de l'hébergeur).
 store.whatsappAlerts=whatsapp.cfg;
 // Vrais SMS de coupure (API SMS d'Orange Côte d'Ivoire) : fermés tant que ORANGE_SMS_CLIENT_ID et ORANGE_SMS_CLIENT_SECRET ne sont pas réglés.
 const smsLoop=require('./sms.cjs').start(store,{env:options.env||process.env,onError:e=>options.onError?.(e)});
 // Alertes sur le téléphone, application fermée (Web Push) : clé VAPID_PRIVATE_KEY chez l'hébergeur, jamais dans git.
 const PU=require('./push.cjs'),pushLoop=PU.start(store,{env:options.env||process.env,fetchImpl:options.pushFetch,hosts:options.pushHosts,onError:e=>options.onError?.(e)});
 // Prises vers le vrai réseau Moov : chacune reste fermée tant que sa clé n'est pas réglée (BRANCHEMENTS.md).
 const B=require('./branchements.cjs'),branchements=B.config(options.env||process.env);B.migrate(store);
 // Guardian sur WhatsApp (Green API) : fermé tant que GREENAPI_ID_INSTANCE, GREENAPI_API_TOKEN et GREENAPI_WEBHOOK_TOKEN ne sont pas réglés.
 const WB=require('./whatsapp-bot.cjs'),bot=WB.config(options.env||process.env);WB.migrate(store);
 // Le client relie lui-même son WhatsApp à son compte (« Mon compte ») : un code envoyé depuis son téléphone, mêmes places que le jury.
 const WC=require('./whatsapp-compte.cjs');WC.migrate(store);
 const PR=require('./parrainage.cjs');PR.migrate(store);
 // Places WhatsApp du jury : Green API avec Guardian qui lit les réponses (« OUI »), tant que l'offre gratuite du mois n'est pas pleine.
 const juryPlaces=()=>whatsapp.cfg?.jury&&bot&&!WA.full(store,whatsapp.cfg)?whatsapp.cfg.jury:0;
 // Pour la Régie : WhatsApp branché (« on »), en pause jusqu'au 1er du mois (« full », offre gratuite pleine), ou absent.
 const waState=()=>!whatsapp.cfg?null:WA.full(store,whatsapp.cfg)?'full':'on';
 // Journal du serveur (options.log, la console sur Render) ; un refus de la porte WhatsApp n'y est écrit qu'une fois par minute.
 const info=m=>options.log?.(m);let refusedAt=0;
 const waRefused=m=>{const t=Date.now();if(t-refusedAt<60000)return;refusedAt=t;info(m);};
 const VT=require('./vrai-test.cjs');VT.migrate(store);
 // Surveillance du Wi-Fi : nouvel appareil vu par le PC branché, grosse consommation jouée dans la Régie → WhatsApp du propriétaire (veille-wifi.cjs).
 const SIM=require('./simulations.cjs'),VW=require('./veille-wifi.cjs');VW.migrate(store);VT.setOnScan(VW.hook(store,()=>whatsapp.cfg,{onError:e=>options.onError?.(e)}));VT.setOnBeat(VW.beatHook(store,()=>whatsapp.cfg,{onError:e=>options.onError?.(e)}));
 // Coupure : un PC surveillé qui se tait depuis une minute (toutes les 15 secondes, rien à faire sans PC surveillé).
 // Rappel de fin de mois (rappel-facture.cjs) : 3 jours avant l'échéance, application + WhatsApp déjà relié, une fois par mois.
 const RF=require('./rappel-facture.cjs');RF.migrate(store);const rfTimer=setInterval(()=>{RF.tick(store,()=>whatsapp.cfg).catch(e=>options.onError?.(e));},10*60000);rfTimer.unref();
 const simTimer=setInterval(()=>{try{SIM.sweep(store);}catch(e){options.onError?.(e);}try{jury.autoTick(store);}catch(e){options.onError?.(e);}},3000);simTimer.unref(); // suites des simulations, même application fermée
 const vwTimer=setInterval(()=>{if(VW.BEATS.size)VW.check(store,()=>whatsapp.cfg).catch(e=>options.onError?.(e));},15000);vwTimer.unref();
 // Boîtier Guardian (codex/boitier/) : lumière et voix chez le client, d'après l'accueil de l'application (boitier.cjs).
 // Ses visites comptent comme celles du PC surveillé : s'il se tait une minute, Guardian ouvre le dossier (veille-wifi.cjs).
 const BX=require('./boitier.cjs'),boitiers=BX.config(options.env||process.env),boitierBeat=VW.beatHook(store,()=>whatsapp.cfg,{onError:e=>options.onError?.(e)});
 const boitierRead=uid=>{try{SIM.refresh(store,uid);}catch(e){options.onError?.(e);}const st=journey.get(store,uid);return st?journey.snapshotFor(store,uid,st):null;};
 // Fibre Welcome (thème 1) : commande, dossier, rendez-vous et installation d'un nouvel abonné (welcome.cjs).
 const WEL=require('./welcome.cjs');WEL.migrate(store);
 // « La fibre arrive-t-elle chez moi ? » : prévenir le client quand elle arrive dans sa commune (eligibilite.cjs).
 const EL=require('./eligibilite.cjs');EL.migrate(store);
 // Copie du Wi-Fi faite pendant le test : les pannes se rejouent dessus, jamais sur le vrai Wi-Fi (copie-wifi.cjs).
 const CW=require('./copie-wifi.cjs');CW.migrate(store);
 // « Parler à Guardian » : ce que les clients demandent quand ils parlent à Guardian (fibre-voice.cjs).
 const FV=require('./fibre-voice.cjs');FV.migrate(store);
 // Fibre Access (thème 9) : tarif étudiant, pack voisins, paiement en plusieurs fois (acces.cjs).
 const AC=require('./acces.cjs');AC.migrate(store);
 const FD=require('./fair-deal.cjs');FD.migrate(store);
 // Fibre+ (thème 10) : contenus inclus dès 300 Mb/s et pack jeux en ligne (fibreplus.cjs).
 const FP=require('./fibreplus.cjs');FP.migrate(store);
 // Fibre Loyalty+ (thème 2) : points, niveaux Bronze, Argent, Or et avantages (fidelite.cjs).
 const FL=require('./fidelite.cjs');FL.migrate(store);
 // Vrai paiement de la facture par Wave, Orange, MTN ou Moov (jeko.cjs) : actif seulement avec les clés Jèko.
 const JK=require('./jeko.cjs');JK.migrate(store);const jekoCfg=JK.config(options.env||process.env);
 if(JK.enabled(jekoCfg)&&!options.noJekoProbe){JK.probe(jekoCfg);const t=setInterval(()=>JK.probe(jekoCfg),5*60000);t.unref?.();}
 // Fibre Voice, centre des avis (thème 8) : notes après intervention ou installation, rappel sous 24 h si la note est basse (avis.cjs).
 const AV=require('./avis.cjs');AV.migrate(store);
 // Échange de box : demande du client, suivi par l'équipe Moov (echange-box.cjs).
 const EB=require('./echange-box.cjs');EB.migrate(store);
 // Créneau de dépannage : le client choisit quand le technicien passe ; retard signalé (rendezvous.cjs).
 const RV=require('./rendezvous.cjs');RV.migrate(store);
 // Déménagement : la fibre suit le client à sa nouvelle adresse, avec l'appel d'un conseiller (demenagement.cjs).
 const DM=require('./demenagement.cjs');DM.migrate(store);
 // Boîte à idées : proposer, voter « Moi aussi », réponse de Moov à chaque étape (idees.cjs).
 const ID=require('./idees.cjs');ID.migrate(store);
 // Service client : chaque demande du client suit un parcours complet (file « À rappeler », appel, « C'est réglé ? », note).
 const SC=require('./service-client.cjs');SC.migrate(store);
 // Panne qui revient : 3 coupures en 30 jours dans un quartier = dossier prioritaire et appel d'un conseiller (panne-recurrente.cjs).
 const PNR=require('./panne-recurrente.cjs');
 // Réclamations : délai de réponse promis, « Ce n'est pas réglé », recours ARTCI (reclamation.cjs).
 const RC=require('./reclamation.cjs');RC.migrate(store);
 // État de la ligne : suspendue pour facture impayée, rétablie dès le paiement (ligne.cjs).
 const LG=require('./ligne.cjs');LG.migrate(store);
 // Retention Score (thème 6) : appel du conseiller et offre de rétention (retention.cjs).
 require('./retention.cjs').migrate(store);
 // Rapport du matin + agent anti-départ : un mail par jour pour la Direction, et « Envoyer maintenant » dans le Superviseur (rapport-matin.cjs).
 const RM=require('./rapport-matin.cjs');RM.migrate(store);const rapportCfg=RM.config(options.env||process.env);
 RM.start(store,rapportCfg,{origin:options.origin||'',onError:e=>options.onError?options.onError(e):console.warn(e.message)});
 // Données personnelles (loi n°2013-450) : « Mes données » du client, choix de l'IA, effacement automatique de ce qui ne sert plus (donnees.cjs).
 const PB=require('./placement-box.cjs');PB.migrate(store);
 const DP=require('./donnees.cjs');DP.migrate(store);try{DP.purge(store);}catch(e){options.onError?.(e);}
 const dpTimer=setInterval(()=>{try{DP.purge(store);}catch(e){options.onError?.(e);}},6*3600000);dpTimer.unref();
 for(const r of store.all('SELECT * FROM citizen_reports'))noc.importReport(store,r.user_id,r);
 // Derrière un hébergeur (Railway, Render…) : le TLS est terminé par son proxy, qui transmet X-Forwarded-Proto et l'adresse du visiteur.
 const proxy=!!options.proxy;insist(!proxy||/^https:\/\//.test(options.origin||''),'Mode hébergé : GUARDIAN_ORIGIN doit être une adresse https.');
 const secure=!!options.tls||proxy,configured=options.origin?new URL(options.origin).origin:null,allowedHost=configured?new URL(configured).host:null;
 // Application Android : nom du paquet et empreintes de la clé de signature (GUARDIAN_ANDROID_PACKAGE, GUARDIAN_ANDROID_SHA256).
 const android=options.android?.package?{package:String(options.android.package),fingerprints:[].concat(options.android.fingerprints||[]).map(v=>String(v).trim().toUpperCase()).filter(Boolean)}:null;
 if(android){insist(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(android.package),'GUARDIAN_ANDROID_PACKAGE invalide (exemple : ci.fibreguardian.app).');insist(android.fingerprints.length&&android.fingerprints.every(v=>/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(v)),'GUARDIAN_ANDROID_SHA256 invalide : empreinte SHA-256 au format AA:BB:… (32 octets).');}
 const demoCredentials=()=>options.db===':memory:'?null:path.join(path.dirname(options.db||path.join(__dirname,'.local','pilot.sqlite')),'identifiants-demo.txt');
 const pool=crypto.randomBytes(2*1024*1024),active=new Set();
 const json=(res,data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
 // Test de sécurité du 2026-12-11 : sur Render, Cloudflare est devant. X-Real-IP n'y est pas posé par l'hébergeur (un visiteur pouvait l'inventer
 // et contourner les limites d'essais) et la dernière adresse de X-Forwarded-For est celle de Cloudflare (tous les visiteurs mélangés).
 // CF-Connecting-IP et True-Client-IP sont réécrits par Cloudflare à chaque requête : ce sont eux qu'on lit d'abord.
 function ip(req){if(!proxy)return req.socket.remoteAddress;const edge=String(req.headers['cf-connecting-ip']||req.headers['true-client-ip']||'').trim();if(edge)return edge.slice(0,64);const real=String(req.headers['x-real-ip']||'').trim(),chain=String(req.headers['x-forwarded-for']||'').split(',').map(v=>v.trim()).filter(Boolean);return (real||chain.at(-1)||req.socket.remoteAddress).slice(0,64);}
 function cookie(res,value,expires){res.setHeader('Set-Cookie','guardian='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+expires+(secure?'; Secure':''));}
 // Passe de la barre des rôles (role-bar.cjs) : cookie séparé de la session, posé par la direction sur son appareil.
 function demoPass(req){return (req.headers.cookie||'').match(/(?:^|;\s*)guardian_demo=([^;]+)/)?.[1];}
 // Audit du 2026-12-06 : la Direction qui vient de prouver son mot de passe ou son code PIN reçoit le passe de la barre des rôles sur cet appareil (12 h).
 // Elle peut ensuite montrer les autres rôles et revenir en Direction sans retaper son mot de passe. Le passe reste réservé au rôle admin (role-bar.cjs open).
 function directionPass(res,uid){try{const p=roleBar.open(store,uid);res.setHeader('Set-Cookie',[].concat(res.getHeader('Set-Cookie')||[],'guardian_demo='+p.secret+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+p.maxAge+(secure?'; Secure':'')));}catch{}}
 function passCookie(res,value,expires){res.setHeader('Set-Cookie','guardian_demo='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+expires+(secure?'; Secure':''));}
 function auth(req){return store.authenticate((req.headers.cookie||'').match(/(?:^|;\s*)guardian=([^;]+)/)?.[1]);}
 function participant(req){const secret=(req.headers.authorization||'').replace(/^Bearer /,'');insist(secret&&secret.length<100,'Accès participant requis.',401);const p=store.get('SELECT p.*,l.home,l.closed,l.expires FROM participants p JOIN labs l ON l.id=p.lab WHERE p.secret=?',hash(secret));insist(p&&!p.revoked&&!p.closed&&p.expires>Date.now(),'Session de test expirée ou révoquée.',401);return p;}
 function snapshot(user,hid){const home=store.home(user.id,hid),samples=store.all('SELECT * FROM samples WHERE home=? ORDER BY at DESC LIMIT 250',hid).map(s=>({...s,metrics:JSON.parse(s.metrics),diagnosis:diagnose(JSON.parse(s.metrics),s.source)}));return {home,samples,labs:store.all('SELECT id,name,code,created,expires,closed FROM labs WHERE home=? ORDER BY created DESC LIMIT 20',hid).map(l=>home.role==='owner'?l:{...l,code:null}),participants:store.all('SELECT p.id,p.lab,p.name,p.joined,p.last_seen,p.revoked,p.fault,p.fault_until FROM participants p JOIN labs l ON l.id=p.lab WHERE l.home=? ORDER BY p.joined DESC LIMIT 100',hid),records:store.all('SELECT id,name,created FROM records WHERE home=? ORDER BY created DESC',hid),devices:store.all('SELECT * FROM devices WHERE home=? ORDER BY seen DESC',hid),notifications:store.all('SELECT * FROM notifications WHERE home=? ORDER BY at DESC',hid),tickets:store.all('SELECT * FROM tickets WHERE home=? ORDER BY created DESC',hid),audit:store.all('SELECT at,action,detail FROM audit WHERE home=? ORDER BY at DESC LIMIT 100',hid),collector:store.get('SELECT last_at,sequence,capabilities FROM collectors WHERE home=?',hid)||null,members:store.all('SELECT u.id,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.home=?',hid)};}
 // Photo de box reçue sur WhatsApp : même lecture que « Photo de ma box » dans l'application (Claude seulement, photo non conservée).
 async function waPhoto(user,image){const log=message=>options.onError?options.onError(new Error(message)):console.warn(message),leds=await guardianAi.readLeds(image,{store,uid:user.id,log});if(!leds)return null;if(!journey.get(store,user.id))journey.put(store,user.id,journey.seed());return journey.boxPhoto(store,user.id,{version:journey.get(store,user.id).version},{source:'claude',...leds});}
 // Une action du parcours client (dont une question à Guardian) : même chemin pour l'application et pour WhatsApp.
 async function journeyAction(user,d){const started=Date.now(),log=message=>options.onError?options.onError(new Error(message)):console.warn(message);delete d.meaning;
     // Nouchi, dioula : sens en français reconnu sur le serveur (packs de langue, puis Claude s'il est configuré).
     if(d.type==='chat'&&typeof d.text==='string'){const local=langues.detect(d.text);if(local.lang!=='fr'){const ai=await guardianAi.understand(d.text,{store,uid:user.id,log});d.meaning=ai&&ai.lang!=='fr'?ai:local;}
      // Français familier que les règles ne reconnaissent pas (« la box fait n'importe quoi », « YouTube refuse de s'ouvrir ») : Claude en donne le sens, qui guide la réponse.
      // Baoulé, agni ou dioula sans marqueur connu : aucun mot courant du français, Claude reconnaît la langue.
      else if(journey.intent(d.text)==='inconnu'||!langues.frenchish(d.text)){const ai=await guardianAi.understand(d.text,{store,uid:user.id,log});if(ai&&(guardianAi.LOCAL[ai.lang]||journey.intent(ai.french)!=='inconnu'))d.meaning=ai.lang==='fr'?{lang:'fr',french:ai.french}:ai;}}
     const state=journey.act(store,user.id,d);
     // Fibre+ : un passage à 300 Mb/s ou plus active tout de suite le contenu inclus (le client est prévenu).
     if(d.type==='upgrade-pay')FP.sync(store,user.id);
     // Fibre Voice : une question posée à la voix est comptée (sujet et langue seulement) pour l'équipe Moov.
     if(d.type==='chat'&&d.channel==='voix'&&typeof d.text==='string')FV.record(store,user.id,{subject:journey.intent(d.meaning?.french||d.text),lang:d.meaning?.lang||'fr'});
     // Guardian : le moteur à règles a répondu ; Claude reformule si la clé est configurée, sinon rien ne change.
     if(d.type==='chat'&&guardianAi.available()){const [question,answer]=state.messages.slice(-2);const text=await guardianAi.rephrase({name:user.name,question:question?.text,draft:answer?.text,facts:answer?.facts,proof:answer?.proof,action:answer?.action,snapshot:state,history:state.messages.slice(0,-2),meaning:question?.lang?{lang:question.lang,french:question.meaning}:null},{store,uid:user.id,log,timeoutMs:Math.max(3000,Math.min(8000,10500-(Date.now()-started)))});if(text)return journey.refine(store,user.id,answer.id,typeof text==='string'?text:text.text,text.local);}
     return state;}
 const listener=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try{
   const host=req.headers.host||'',local=/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host);insist((allowedHost&&host===allowedHost)||(!allowedHost&&local),'Hôte refusé.',403);
   if(proxy&&req.headers['x-forwarded-proto']!=='https'){res.writeHead(308,{Location:configured+req.url});res.end();return;}
   const origin=configured||'http://'+host,url=new URL(req.url,origin),route=url.pathname,method=req.method,mutate=!['GET','HEAD'].includes(method);
   if(route.startsWith('/api/')){
    if(mutate&&req.headers.origin)insist(req.headers.origin===origin,'Origine refusée.',403);
    if(mutate&&req.headers['sec-fetch-site'])insist(['same-origin','none'].includes(req.headers['sec-fetch-site']),'Site refusé.',403);
    if(route.startsWith('/api/branchements')&&await B.route(store,branchements,req,res,route,{json,body,user:()=>auth(req)}))return;
    // Message WhatsApp reçu par Green API : réponse immédiate, puis Guardian répond au client en arrière-plan.
    // Chaque message reçu laisse une ligne dans le journal du serveur (numéro masqué) : un silence de Guardian s'y explique.
    if(route==='/api/whatsapp/entrant'&&method==='POST'){if(!WB.allowed(bot,req.headers.authorization))waRefused(WB.refused(bot,req.headers.authorization));insist(WB.allowed(bot,req.headers.authorization),'Accès refusé.',401);const d=await body(req,65536);json(res,{ok:true});
     WB.handle(store,bot,d,{chat:journeyAction,photo:waPhoto,origin}).then(r=>{const line=WB.journal(bot,d,r);if(line)info(line);}).catch(e=>{if(e.code===466)WA.markFull(store,bot);options.onError?options.onError(e):console.warn(e.message);});return;}
    // Note vocale de Guardian, que Green API vient chercher quand l'envoi direct échoue : adresse au hasard, 10 minutes.
    if(route.startsWith('/api/whatsapp/voix/')&&method==='GET'){store.rate('wa-voix:'+ip(req),60,60000);const sound=WB.voiceFile(route.slice(19).replace(/\.mp3$/,''));insist(sound,'Introuvable.',404);res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':sound.length,'Cache-Control':'no-store'});res.end(sound);return;}
    // Webhook Jèko : sans session, la signature du corps brut prouve que l'appel vient de Jèko.
    if(route==='/api/jeko/webhook'&&method==='POST'){store.rate('jeko-hook',300,60000);let size=0;const parts=[];for await(const chunk of req){size+=chunk.length;insist(size<=65536,'Requête trop volumineuse.',413);parts.push(chunk);}return json(res,JK.webhook(store,jekoCfg,Buffer.concat(parts),req.headers['jeko-signature']));}
    // Boîtier Guardian : sans session, son jeton (GUARDIAN_BOITIERS chez l'hébergeur) dit à quel client il appartient.
    if(route.startsWith('/api/boitier/etat')&&BX.route(store,boitiers,req,res,route,{json,read:boitierRead,heartbeat:uid=>boitierBeat({user_id:uid},{})}))return;
    // Vrai test de connexion (vrai-test.cjs) : lien personnel sans session, valable 30 minutes, mesuré sur l'appareil du client.
    if(route.startsWith('/api/test/')&&route!=='/api/test/link'){
     const row=VT.open(store,req.headers['x-test-token']),key=row.token_hash.slice(0,24);
     if(route==='/api/test/info'&&method==='GET'){store.rate('vt-info:'+key,60,VT.LINK_MS);return json(res,VT.info(store,row));}
     if(route==='/api/test/ping'&&method==='GET'){store.rate('vt-ping:'+key,1200,VT.LINK_MS);return json(res,{at:Date.now()});}
     if(route==='/api/test/network'&&method==='GET'){store.rate('vt-net:'+key,30,VT.LINK_MS);return json(res,await VT.network(ip(req)));}
     if(route==='/api/test/sample'&&method==='GET'){store.rate('vt-sample:'+key,300,VT.LINK_MS);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':VT.SAMPLE.length});res.end(VT.SAMPLE);return;}
     // Débit d'envoi : l'appareil envoie jusqu'à 2 Mo, le serveur les compte puis les oublie.
     if(route==='/api/test/upload'&&method==='POST'){store.rate('vt-up:'+key,30,VT.LINK_MS);let size=0;for await(const chunk of req){size+=chunk.length;if(size>VT.MAX_UPLOAD){res.setHeader('Connection','close');throw new Problem(413,'Envoi trop volumineux.');}}return json(res,{bytes:size});}
     // « Brancher ce PC » : le fichier à lancer, puis ses relevés Wi-Fi toutes les 2 secondes (gardés en mémoire seulement).
     if(route==='/api/test/agent'&&method==='GET'){store.rate('vt-agent:'+key,10,VT.LINK_MS);const file=VT.agent(origin,req.headers['x-test-token']);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="Guardian-Wi-Fi.cmd"','Content-Length':Buffer.byteLength(file)});res.end(file);return;}
     if(route==='/api/test/wifi'&&method==='POST'){store.rate('vt-wifi-in:'+key,1200,VT.LINK_MS);const r=VT.wifiSave(row,await body(req,16384));VW.keepLink(store,row);return json(res,r);}
     if(route==='/api/test/veille'&&method==='GET'){store.rate('vt-veille:'+key,600,VT.LINK_MS);return json(res,VW.view(store,row.user_id));}
     if(route==='/api/test/veille'&&method==='POST'){store.rate('vt-veille-in:'+key,60,VT.LINK_MS);const d=await body(req,512);return json(res,typeof d.notMine==='string'?VW.notMine(store,row.user_id,d.notMine):typeof d.mine==='string'?VW.mine(store,row.user_id,d.mine):VW.toggle(store,row.user_id,d.on));}
     if(route==='/api/test/copy'&&method==='GET'){store.rate('vt-copy:'+key,600,VT.LINK_MS);return json(res,CW.latest(store,row));}
     if(route==='/api/test/copy'&&method==='POST'){store.rate('vt-copy-in:'+key,300,VT.LINK_MS);const d=await body(req,8192),net=await VT.network(ip(req));return json(res,d.new===true?CW.start(store,row,d,{net}):CW.update(store,row,d,{net}),d.new===true?201:200);}
     if(route==='/api/test/copy/simulate'&&method==='POST'){store.rate('vt-copy-sim:'+key,300,VT.LINK_MS);return json(res,CW.simulate(store,row,await body(req,1024)));}
     if(route==='/api/test/wifi'&&method==='GET'){store.rate('vt-wifi:'+key,1200,VT.LINK_MS);return json(res,VT.wifiRead(row));}
     if(route==='/api/test/op'&&method==='POST'){store.rate('vt-op:'+key,40,VT.LINK_MS);return json(res,VT.queueOp(row,String((await body(req,1024)).op||'')),201);}
     if(route==='/api/test/preview'&&method==='POST'){store.rate('vt-preview:'+key,600,VT.LINK_MS);const d=await body(req,4096);return json(res,VT.preview(d.metrics,String(d.scenario||'')));}
     if(route==='/api/test/download'&&method==='GET'){store.rate('vt-dl:'+key,30,VT.LINK_MS);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':VT.POOL.length});res.end(VT.POOL);return;}
     if(route==='/api/test/result'&&method==='POST'){insist(row.tests<VT.MAX_TESTS,'Vous avez fait '+VT.MAX_TESTS+' tests avec ce lien. Demandez-en un nouveau à Guardian.',429);const w=VT.wifiRead(row).wifi,r=VT.record(store,row,(await body(req,4096)).metrics,{wifi:w&&!w.error?w:null}),whatsapp=!!(row.phone&&bot);
      if(whatsapp)WB.testResult(store,bot,row.phone,r).catch(e=>options.onError?options.onError(e):console.warn(e.message));return json(res,{...r,whatsapp});}
     throw new Problem(404,'Action de test introuvable.');
    }
    if(route==='/api/zone-fibre'&&method==='GET'){store.rate('zone:'+ip(req),120);return json(res,{zone:EL.zone(store)});}
    if(route==='/api/health'&&method==='GET')return json(res,{ok:true,storage:'sqlite',adminSecure:secure||local,origin,version:1,assistant:guardianAi.available()?'claude':'regles'});
    if(route==='/api/session'&&method==='GET'){const u=auth(req);return json(res,{user:u?{...u,role:workspace.sessionRole(store,u.id)}:null});}
    if(route==='/api/journey/otp/request'&&method==='POST')return json(res,await journey.requestOtp(store,await body(req,4096),ip(req)));
    if(route==='/api/journey/otp/verify'&&method==='POST'){
     const u=await journey.verifyOtp(store,await body(req,4096),ip(req)),session=store.session(u);cookie(res,session.secret,8*3600);return json(res,{user:{...u,csrf:session.csrf,role:workspace.sessionRole(store,u.id)}});
    }
    if(/^\/api\/auth\/(register|login|recover)$/.test(route)&&method==='POST'){
     insist(secure||local,'Les comptes nécessitent HTTPS hors de cet ordinateur.',403);store.rate('auth:'+ip(req),15);const d=await body(req,8192);let result;
     if(route.endsWith('/register')){insist(store.get('SELECT count(*) AS n FROM users').n<500,'Capacité du pilote atteinte.',409);result=await store.register(d);}
     else if(route.endsWith('/recover')){const u=store.get('SELECT * FROM users WHERE email=?',String(d.email||'').toLowerCase().trim());insist(typeof d.recovery==='string'&&u&&hash(d.recovery)===u.recovery,'Code ou compte incorrect.',401);const pw=await passwordHash(d.password),recovery=token();store.transaction(()=>{insist(store.get('SELECT recovery FROM users WHERE id=?',u.id)?.recovery===hash(d.recovery),'Code déjà utilisé.',401);store.run('UPDATE users SET password=?,recovery=? WHERE id=?',pw,hash(recovery),u.id);store.run('DELETE FROM sessions WHERE user_id=?',u.id);});result={user:{id:u.id,name:u.name,email:u.email},recovery};}
     else {
      // Test de sécurité du 2026-12-11 (5 essais, choix de TAFFO) : 5 mauvais mots de passe en 15 minutes sur un même compte, puis on attend, quelle que soit l'adresse.
      const fail='login-fail:'+hash(String(d.email||'').toLowerCase().trim()),f=store.get('SELECT * FROM limits WHERE key=?',fail);
      insist(!f||Date.now()-f.start>=LOGIN_FAIL_MS||f.count<LOGIN_FAILS,'Trop d’essais pour ce compte. Réessayez dans un quart d’heure.',429);
      try{result={user:await store.login(d.email,d.password)};}catch(e){if(e instanceof Problem&&e.status===401){try{store.rate(fail,LOGIN_FAILS,LOGIN_FAIL_MS);}catch{}}throw e;}}
     const s=store.session(result.user);cookie(res,s.secret,8*3600);if(route.endsWith('/login'))directionPass(res,result.user.id);return json(res,{...result,user:{...result.user,csrf:s.csrf,role:workspace.sessionRole(store,result.user.id)}});
    }
    // Lien de suivi du technicien : public, en lecture seule, limité en débit.
    if(route.startsWith('/api/track/')&&route!=='/api/track/link'&&method==='GET'){store.rate('track:'+ip(req),120);return json(res,noc.tracked(store,decodeURIComponent(route.slice(11))));}
    // Lien de parrainage « ?parrain=MOOV-XXXXX » sur la page d'accueil : prénom et initiale du parrain seulement.
    if(route==='/api/parrainage/code'&&method==='GET'){store.rate('parrain:'+ip(req),60);return json(res,PR.lookup(store,url.searchParams.get('code')));}
    if(route==='/api/participant/join'&&method==='POST'){
     store.rate('join:'+ip(req),20);const d=await body(req,4096);insist(d.consent===true,'Votre consentement est nécessaire.');const l=store.get('SELECT * FROM labs WHERE code=?',String(d.code||''));insist(l&&!l.closed&&l.expires>Date.now(),'Invitation expirée ou incorrecte.',404);insist(store.get('SELECT count(*) AS n FROM participants WHERE lab=? AND revoked=0',l.id).n<30,'Session limitée à 30 participants.',409);const pid=id(),secret=token(),name=word(d.name,'Nom de l’appareil',80);store.run('INSERT INTO participants(id,lab,name,secret,joined,last_seen) VALUES(?,?,?,?,?,?)',pid,l.id,name,hash(secret),Date.now(),Date.now());store.event(l.home,null,'participant.join',name);return json(res,{id:pid,secret,name,expires:l.expires});
    }
    // Salle du jury : le QR code crée un abonné anonyme de Yopougon (aucun rôle opérateur ; prénom et numéro WhatsApp facultatifs).
    // Places WhatsApp : seulement quand Guardian peut écrire à n'importe quel numéro (Green API), dans la limite réglée.
    if(route==='/api/jury/places'&&method==='GET'){store.rate('jury-places:'+ip(req),120);return json(res,{whatsapp:juryPlaces()?jury.whatsappPlaces(store,juryPlaces()):0});}
    if(route==='/api/jury/join'&&method==='POST'){insist(secure||local,'Les comptes nécessitent HTTPS hors de cet ordinateur.',403);const u=await jury.join(store,await body(req,2048),ip(req),{whatsapp:juryPlaces(),resolve:phone=>WA.reachable(whatsapp.cfg,phone)}),session=store.session(u);cookie(res,session.secret,8*3600);
     // Numéro donné : un seul message, qui demande de répondre « OUI » ; rien d'autre ne part avant cette réponse.
     if(jury.whatsappOf(store,u.id))WA.welcome(store,whatsapp.cfg,u.id).catch(e=>options.onError?options.onError(e):console.warn('WhatsApp a refusé le message de bienvenue : '+e.message));
     return json(res,{user:{...u,csrf:session.csrf,role:workspace.sessionRole(store,u.id)}},201);}
    if(route.startsWith('/api/participant/')){
     const p=participant(req);store.rate('participant:'+p.id,100);const fault=p.fault_until>Date.now()?p.fault:'none';
     if(route==='/api/participant/status'&&method==='GET')return json(res,{name:p.name,fault,faultUntil:p.fault_until,expires:p.expires});
     if(route==='/api/participant/leave'&&method==='POST'){store.run('UPDATE participants SET revoked=1,fault_until=0 WHERE id=?',p.id);return json(res,{ok:true});}
     if(route==='/api/participant/sample'&&method==='POST'){
      const d=await body(req,8192),m=metrics(d.metrics);insist(m.wifiDbm===null&&m.opticalDbm===null&&m.connected===null,'Le navigateur ne mesure pas le signal radio, la fibre ou tous les appareils.');store.rate('sample:'+p.id,12);const sid=id();store.run('INSERT INTO samples VALUES(?,?,?,?,?,?,?)',sid,p.home,p.id,Date.now(),'participant',JSON.stringify(m),number(d.bytes,'Octets',0,10*1024*1024,false));store.run('UPDATE participants SET last_seen=? WHERE id=?',Date.now(),p.id);const diag=diagnose(m,'participant');if(!['observed','unknown'].includes(diag.kind))store.notice(p.home,diag.title,p.name+' : '+diag.evidence.join(', '));return json(res,{id:sid,diagnosis:diag});
     }
     if(route==='/api/participant/ping'&&method==='GET'){if(fault==='latency')await pause(300);if(fault==='timeout'){await pause(1200);throw new Problem(503,'Indisponibilité du point de test injectée.');}return json(res,{at:Date.now(),fault});}
     if(route==='/api/participant/download'&&method==='GET'){
      insist(!active.has(p.id),'Un transfert est déjà en cours.',409);active.add(p.id);res.once('close',()=>active.delete(p.id));
      if(fault==='timeout'){await pause(1200);active.delete(p.id);throw new Problem(503,'Indisponibilité du point de test injectée.');}
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':pool.length});
      try{for(let i=0;i<pool.length;i+=65536){if(res.destroyed)break;if(fault==='slow')await pause(125);res.write(pool.subarray(i,i+65536));}res.end();}finally{active.delete(p.id);}return;
     }
     throw new Problem(404,'Action participant introuvable.');
    }
    if(route==='/api/collector/ingest'&&method==='POST'){
     const secret=(req.headers.authorization||'').replace(/^Bearer /,'');insist(secret.length>=32&&secret.length<100,'Clé collecteur requise.',401);const c=store.get('SELECT * FROM collectors WHERE secret=?',hash(secret));insist(c,'Clé collecteur invalide.',401);store.rate('collector:'+c.home,60);const d=await body(req),at=number(d.at,'Date',0,8640000000000000,false),seq=number(d.sequence,'Séquence',0,Number.MAX_SAFE_INTEGER,false);insist(Number.isInteger(seq)&&seq>c.sequence&&at>(c.last_at||0)&&Math.abs(Date.now()-at)<300000,'Relevé périmé, hors ordre ou déjà reçu.',409);const m=metrics(d.metrics);insist(Array.isArray(d.devices)&&d.devices.length<=100,'Liste limitée à 100 appareils.');const seen=new Set(),devices=d.devices.map(v=>{const did=word(v.id,'Identifiant appareil',100);insist(!seen.has(did),'Appareil dupliqué.');seen.add(did);return {id:did,name:word(v.name,'Nom appareil',80),rx:number(v.rx,'Octets reçus',0,Number.MAX_SAFE_INTEGER),tx:number(v.tx,'Octets émis',0,Number.MAX_SAFE_INTEGER)};});insist(m.connected===null||m.connected===devices.length,'Le nombre connecté doit correspondre à la liste.');m.connected=devices.length;
     store.transaction(()=>{for(const v of devices)store.run('INSERT INTO devices(home,id,name,seen,rx,tx) VALUES(?,?,?,?,?,?) ON CONFLICT(home,id) DO UPDATE SET seen=excluded.seen,rx=excluded.rx,tx=excluded.tx',c.home,v.id,v.name,at,v.rx,v.tx);store.run('INSERT INTO samples VALUES(?,?,?,?,?,?,?)',id(),c.home,null,at,'collector',JSON.stringify(m),0);store.run('UPDATE collectors SET last_at=?,sequence=? WHERE home=?',at,seq,c.home);const settings=JSON.parse(store.get('SELECT settings FROM homes WHERE id=?',c.home).settings),baseline=settings.usualDevices;if(Number.isFinite(baseline)&&devices.length>baseline+(settings.extraDevices||2)){const previous=store.get("SELECT at FROM notifications WHERE home=? AND title='Nombre inhabituel d’appareils' ORDER BY at DESC LIMIT 1",c.home);if(!previous||Date.now()-previous.at>300000)store.notice(c.home,'Nombre inhabituel d’appareils',devices.length+' appareils signalés ; référence déclarée : '+baseline+'. Vérifiez les appareils avant toute action.');}});return json(res,{ok:true,diagnosis:diagnose(m,'collector')});
    }
    // Comptes de démo et barre des rôles (role-bar.cjs) : Direction seulement avec son mot de passe ou le passe qu'elle a posé.
    if(route==='/api/demo/roles'&&method==='GET'){store.rate('rolebar:'+ip(req),120);return json(res,roleBar.list(store,demoPass(req),auth(req)?.id));}
    if(route==='/api/demo/roles/switch'&&method==='POST'){
     insist(secure||local,'HTTPS requis pour votre espace.',403);store.rate('rolebar-switch:'+ip(req),30);const d=await body(req,1024),r=roleBar.pick(store,demoPass(req),String(d.role||''));
     const old=(req.headers.cookie||'').match(/(?:^|;\s*)guardian=([^;]+)/)?.[1];if(old&&old.length<=100)store.run('DELETE FROM sessions WHERE token=?',hash(old));
     const s=store.session(r.user);cookie(res,s.secret,8*3600);return json(res,{page:r.page,role:r.role,user:{...r.user,csrf:s.csrf,role:workspace.sessionRole(store,r.user.id)}});
    }
    // Bouton Direction avec le code PIN du propriétaire (GUARDIAN_DIRECTION_PIN) : 5 essais par quart d'heure et par adresse, 20 par heure en tout.
    if(route==='/api/demo/pin'&&method==='POST'){
     insist(secure||local,'HTTPS requis pour votre espace.',403);try{store.rate('pin:'+ip(req),5,15*60000);store.rate('pin-all',20,3600000);}catch(e){if(e.status===429)throw new Problem(429,'Trop d’essais. Réessayez dans un quart d’heure.');throw e;}const d=await body(req,512),r=roleBar.pin(store,d.pin);
     const old=(req.headers.cookie||'').match(/(?:^|;\s*)guardian=([^;]+)/)?.[1];if(old&&old.length<=100)store.run('DELETE FROM sessions WHERE token=?',hash(old));
     const s=store.session(r.user);cookie(res,s.secret,8*3600);directionPass(res,r.user.id);return json(res,{page:r.page,role:r.role,user:{...r.user,csrf:s.csrf,role:workspace.sessionRole(store,r.user.id)}});
    }
    // Bouton Direction sans passe : on quitte le compte de démo actuel, puis la connexion demande le mot de passe.
    if(route==='/api/demo/roles/leave'&&method==='POST'){const old=(req.headers.cookie||'').match(/(?:^|;\s*)guardian=([^;]+)/)?.[1];if(old&&old.length<=100)store.run('DELETE FROM sessions WHERE token=?',hash(old));cookie(res,'',0);return json(res,{ok:true});}
    if(route==='/api/demo/roles/close'&&method==='POST'){roleBar.close(store,demoPass(req));passCookie(res,'',0);return json(res,{ok:true});}
    const user=auth(req);insist(user,'Connectez-vous à votre espace.',401);insist(secure||local,'HTTPS requis pour votre espace.',403);
    if(mutate){insist(req.headers['x-csrf-token']===user.csrf,'Session de formulaire expirée. Rechargez la page.',403);store.rate('write:'+user.id,80);}
    if(route==='/api/demo/roles/open'&&method==='POST'){const p=roleBar.open(store,user.id);passCookie(res,p.secret,p.maxAge);return json(res,{ok:true});}
    if(route==='/api/demo/reset'&&method==='POST'){insist(operator.role(store,user.id)==='admin','Réinitialisation réservée à l’administrateur.',403);const d=await body(req,1024);insist(d.confirm===true,'Confirmez la réinitialisation de la démo.');store.rate('demo-reset',3,600000);const r=await require('./seed-demo.cjs').resetDemo(store,{log:m=>console.log(m),credentialsFile:demoCredentials()});cookie(res,'',0);return json(res,{ok:true,seeded:r.seeded});}
    if(route==='/api/jury/me'&&method==='GET')return json(res,jury.me(store,user.id));
    if(route==='/api/jury/seen'&&method==='POST')return json(res,jury.seen(store,user.id,await body(req,512)));
    // Régie : réservée à l'administrateur (vérifié dans jury-store), elle enchaîne les actions NOC habituelles.
    if(route==='/api/regie'&&method==='GET'){const st=jury.status(store,user.id,origin);return json(res,{...st,whatsapp:waState(),wifiDevices:st.room?VW.sceneDevices(store,user.id):[]});}
    if(route==='/api/regie'&&method==='POST'){const d=await body(req,1024);
     // « Un appareil consomme beaucoup » : alerte de surveillance du Wi-Fi jouée sur le réseau de démo (administrateur seulement).
     if(d.type==='heavy'){insist(operator.role(store,user.id)==='admin','Régie réservée à l’administrateur.',403);store.rate('regie-heavy',6,60000);const st=jury.status(store,user.id,origin);insist(st.room,'Ouvrez d’abord la salle du jury.',409);
      const heavy=await VW.regieHeavy(store,whatsapp.cfg,user.id,st.network?.copy||null,{device:typeof d.device==='string'&&/^[0-9a-f]{12}$/.test(d.device)?d.device:null});return json(res,{...st,whatsapp:waState(),heavy,wifiDevices:VW.sceneDevices(store,user.id)});}
     if(d.type!=='reset')return json(res,{...jury.step(store,user.id,d,origin),whatsapp:waState()});
     insist(d.confirm===true,'Confirmez la remise à zéro.');const r=await jury.reset(store,user.id,{log:m=>console.log(m),credentialsFile:demoCredentials()}),s=store.session(r.user);cookie(res,s.secret,8*3600);
     return json(res,{...jury.status(store,r.user.id,origin),whatsapp:waState(),user:{...r.user,csrf:s.csrf,role:workspace.sessionRole(store,r.user.id)}});}
    if(route==='/api/guardian/chat'&&method==='POST')return json(res,require('./guardian-copilot.cjs').reply(store,user,await body(req,4096)));
    if(route==='/api/noc/feedback'&&method==='POST'){const r=noc.feedback(store,user.id,await body(req,4096));AV.sync(store);return json(res,r);}
    if(route==='/api/noc/overview'&&method==='GET')return json(res,PNR.forTeam(store,RV.forTeam(store,{...noc.overview(store,user.id),whatsapp:WA.status(store,whatsapp.cfg)})));
    if(route==='/api/noc/labo'&&method==='GET')return json(res,require('./labo.cjs').snapshot(store,user.id,{segment:url.searchParams.get('segment'),otdr:url.searchParams.get('otdr')==='1',nm:url.searchParams.get('nm')}));
    // Guardian Superviseur : équipe Moov seulement (requireOperator dans superviseur.cjs), il propose, un responsable valide.
    if(route==='/api/noc/superviseur'&&method==='GET')return json(res,require('./superviseur.cjs').bilan(store,user.id,{whatsapp:WA.status(store,whatsapp.cfg)}));
    // Retention Score (thème 6) : clients à risque de départ, équipe Moov seulement (retention.cjs).
    if(route==='/api/noc/retention'&&method==='GET'){const r=require('./retention.cjs').scores(store,user.id);DP.seen(store,user.id,'retention');return json(res,r);}
    // Rapport du matin : responsable de supervision et direction seulement (vérifié dans rapport-matin.cjs).
    if(route==='/api/noc/rapport'&&method==='GET'){const r=RM.view(store,user.id,rapportCfg);DP.seen(store,user.id,'retention');return json(res,r);}
    if(route==='/api/noc/rapport/envoyer'&&method==='POST'){await body(req,256);return json(res,await RM.sendNow(store,user.id,rapportCfg,{origin}));}
    if(route==='/api/noc/retention'&&method==='POST')return json(res,require('./retention.cjs').act(store,user.id,await body(req,1024)));
    if(route==='/api/noc/superviseur/ask'&&method==='POST')return json(res,await require('./superviseur.cjs').ask(store,user.id,await body(req,2048),{whatsapp:WA.status(store,whatsapp.cfg),log:m=>options.onError?options.onError(new Error(m)):console.warn(m)}));
    if(route==='/api/noc/superviseur/signal'&&method==='POST')return json(res,require('./superviseur.cjs').signal(store,user.id,await body(req,1024),{whatsapp:WA.status(store,whatsapp.cfg)}));
    // Copies Wi-Fi des clients : équipe Moov seulement (requireOperator dans copie-wifi.cjs).
    if(route==='/api/noc/copies'&&method==='GET'){if(!url.searchParams.get('id'))return json(res,CW.list(store,user.id));const r=CW.detail(store,user.id,url.searchParams.get('id'));DP.seen(store,user.id,'copies');return json(res,r);}
    if(route==='/api/noc/copies/simulate'&&method==='POST')return json(res,CW.teamSimulate(store,user.id,await body(req,1024)));
    if(route==='/api/noc/workspace'&&method==='GET'){PU.seen(user.id);}if(route==='/api/noc/workspace'&&method==='GET')return json(res,workspace.overview(store,user.id));
    if(route==='/api/noc/workspace/action'&&method==='POST')return json(res,workspace.action(store,user.id,await body(req,8192)));
    if(route==='/api/noc/action'&&method==='POST')return json(res,noc.operate(store,user.id,await body(req,8192)));
    if(route==='/api/track/link'&&method==='POST')return json(res,noc.trackLink(store,user.id,await body(req,1024)));
    if(route==='/api/repeteur'&&method==='POST'){store.rate('repeteur:'+user.id,5,600000);return json(res,require('./service-client.cjs').askRepeater(store,user.id));}
    if(route==='/api/echange-box'&&method==='GET')return json(res,EB.state(store,user.id));
    if(route==='/api/echange-box'&&method==='POST'){store.rate('echange:'+user.id,10,600000);const d=await body(req,1024);return json(res,d.action==='cancel'?EB.cancel(store,user.id):EB.ask(store,user.id,d));}
    if(route==='/api/demenagement'&&method==='GET')return json(res,DM.state(store,user.id));
    if(route==='/api/demenagement'&&method==='POST'){store.rate('demenagement:'+user.id,10,600000);const d=await body(req,1024);return json(res,d.action==='cancel'?DM.cancel(store,user.id):DM.ask(store,user.id,d));}
    if(route==='/api/service-client'&&method==='GET'){PNR.sweep(store);DM.tick(store);return json(res,SC.mine(store,user.id));}
    if(route==='/api/idees'&&method==='GET')return json(res,ID.state(store,user.id));
    if(route==='/api/idees'&&method==='POST'){store.rate('idees:'+user.id,30,600000);const d=await body(req,2048);return json(res,d.action==='vote'?ID.vote(store,user.id,d):ID.propose(store,user.id,d));}
    if(route==='/api/noc/idees'&&method==='GET'){const r=ID.list(store,user.id);DP.seen(store,user.id,'idees');return json(res,r);}
    if(route==='/api/noc/idees'&&method==='POST')return json(res,ID.decide(store,user.id,await body(req,2048)));
    if(route==='/api/service-client'&&method==='GET'){PNR.sweep(store);return json(res,SC.mine(store,user.id));}
    if(route==='/api/service-client'&&method==='POST'){store.rate('service:'+user.id,20,600000);return json(res,SC.answer(store,user.id,await body(req,1024)));}
    if(route==='/api/noc/service-client'&&method==='GET'){operator.requireOperator(store,user.id);PNR.sweep(store);DM.tick(store);const r=SC.queue(store,user.id);DP.seen(store,user.id,'service');return json(res,r);}
    if(route==='/api/noc/service-client'&&method==='POST')return json(res,SC.act(store,user.id,await body(req,1024)));
    if(route==='/api/rendezvous'&&method==='POST'){store.rate('rendezvous:'+user.id,10,600000);return json(res,RV.choose(store,user.id,await body(req,512)));}
    if(route==='/api/noc/rendezvous'&&method==='GET'){const r=RV.list(store,user.id);DP.seen(store,user.id,'rendezvous');return json(res,r);}
    if(route==='/api/noc/echanges'&&method==='GET'){const r=EB.list(store,user.id);DP.seen(store,user.id,'echanges');return json(res,r);}
    if(route==='/api/noc/echanges'&&method==='POST')return json(res,EB.advance(store,user.id,await body(req,512)));
    if(route==='/api/noc/client'&&method==='GET')return json(res,RV.decorate(store,user.id,RC.decorate(store,user.id,noc.client(store,user.id))));
    if(route==='/api/reclamation'&&method==='POST'){store.rate('reclamation:'+user.id,10,600000);return json(res,RC.claim(store,user.id,await body(req,2048)));}
    if(route==='/api/noc/reclamations'&&method==='GET'){const r=RC.list(store,user.id);DP.seen(store,user.id,'reclamations');return json(res,r);}
    if(route==='/api/noc/reclamations'&&method==='POST')return json(res,RC.answer(store,user.id,await body(req,2048)));
    // Carte des pannes côté client : état de chaque quartier, chiffres seulement (voir ville.cjs).
    if(route==='/api/ville'&&method==='GET')return json(res,require('./ville.cjs').snapshot(store,user.id));
    // Mode survie : le menu *144# (écran USSD de l'application ; une passerelle d'opérateur appellerait la même fonction).
    if(route==='/api/ussd'&&method==='POST')return json(res,require('./ussd.cjs').respond(store,user.id,await body(req,1024)));
    // Bandeaux en direct d'une mission (client, technicien, équipe Moov), voir mission-feed.cjs.
    if(route==='/api/noc/pings'&&method==='GET')return json(res,require('./mission-feed.cjs').pings(store,user.id,url.searchParams.get('since')));
    // Fair Deal (thème 4) : gestes calculés après une coupure réparée, validés ou refusés par un responsable (fair-deal.cjs).
    if(route==='/api/noc/fairdeal'&&method==='GET'){const r=FD.list(store,user.id);DP.seen(store,user.id,'fairdeal');return json(res,r);}
    if(route==='/api/noc/fairdeal'&&method==='POST')return json(res,FD.decide(store,user.id,await body(req,1024)));
    if(route==='/api/noc/notifications'&&method==='GET')return json(res,noc.notifications(store,user.id));
    if(route==='/api/noc/notifications'&&method==='POST')return json(res,noc.readNotifications(store,user.id,await body(req,24000)));
    // Bouton « Appeler Moov » : le serveur vocal dit d'abord ce que Moov sait du quartier (appels.cjs).
    if(route==='/api/fibreplus'&&method==='GET')return json(res,FP.state(store,user.id));
    if(route==='/api/fibreplus'&&method==='POST'){store.rate('fibreplus:'+user.id,30,600000);return json(res,FP.act(store,user.id,await body(req,1024)));}
    if(route==='/api/noc/fibreplus'&&method==='GET')return json(res,FP.summary(store,user.id));
    if(route==='/api/noc/voix'&&method==='GET')return json(res,FV.stats(store,user.id));
    if(route==='/api/noc/avis'&&method==='GET'){const r=AV.stats(store,user.id);DP.seen(store,user.id,'avis');return json(res,r);}
    if(route==='/api/noc/avis'&&method==='POST')return json(res,AV.done(store,user.id,await body(req,1024)));
    if(route==='/api/noc/call'&&method==='POST'){const r=require('./appels.cjs').call(store,user.id,await body(req,1024));
     // La voix du serveur vocal (appel-voix.cjs), préparée pendant que la ligne sonne. Pas de voix Google si le client a refusé les services d'IA.
     if(r.lines&&require('./donnees.cjs').iaAllowed(store,user.id))r.voice=require('./appel-voix.cjs').remember(user.id,r.lines,{fetchImpl:options.fetch||fetch,env:options.env||process.env});
     return json(res,r);}
    if(route.startsWith('/api/noc/call/voix/')&&method==='GET'){store.rate('call-voix:'+user.id,120,600000);const m=route.slice(19).match(/^([0-9a-f]{24})\/(\d{1,2})\.mp3$/);insist(m,'Introuvable.',404);
     let sound=null;try{sound=await require('./appel-voix.cjs').sound(user.id,m[1],m[2]);}catch(e){insist(false,'La voix ne répond pas.',503);}
     insist(sound,'Introuvable.',404);res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':sound.length,'Cache-Control':'private, max-age=600'});res.end(sound);return;}
    // « Vos techniciens » (accueil client) : visage, équipe, quartier, note et missions. Jamais le téléphone ni la plaque.
    if(route==='/api/techniciens'&&method==='GET')return json(res,noc.publicTeam(store));
    // « Mes paiements » (Mon compte) : factures, parts et forfaits payés, avec leur reçu (paiements.cjs).
    if(route==='/api/paiements'&&method==='GET')return json(res,require('./paiements.cjs').list(store,user.id));
    if(route==='/api/fidelite'&&method==='GET'){const st=FL.state(store,user.id);return json(res,{...st,online:JK.info(jekoCfg,st.bill)});}
    if(route==='/api/jeko/pay'&&method==='POST'){store.rate('jeko-pay:'+user.id,10,600000);return json(res,await JK.start(store,jekoCfg,user.id,await body(req,1024),{origin}));}
    if(route==='/api/jeko/status'&&method==='GET'){store.rate('jeko-status:'+user.id,120,600000);return json(res,await JK.status(store,jekoCfg,user.id,url.searchParams.get('ref')));}
    if(route==='/api/fidelite'&&method==='POST'){store.rate('fidelite:'+user.id,30,600000);const d=await body(req,1024);insist(['pay','redeem'].includes(d.action),'Action inconnue.');const r=d.action==='pay'?FL.pay(store,user.id,d):FL.redeem(store,user.id,d);if(d.action==='pay')r.ligne=LG.state(store,user.id);r.online=JK.info(jekoCfg,r.bill);return json(res,r);}
    // La ligne : active ou suspendue ; « J'ai payé, internet ne revient pas » relit les paiements tout de suite.
    if(route==='/api/ligne'&&method==='GET')return json(res,LG.state(store,user.id));
    if(route==='/api/ligne'&&method==='POST'){store.rate('ligne:'+user.id,10,600000);const d=await body(req,512);insist(['payer','paye'].includes(d.action),'Action inconnue.');return json(res,d.action==='payer'?LG.pay(store,user.id):LG.paid(store,user.id));}
    if(route==='/api/noc/fidelite'&&method==='GET')return json(res,FL.summary(store,user.id));
    if(route==='/api/welcome'&&method==='GET')return json(res,WEL.state(store,user.id));
    if(route==='/api/welcome'&&method==='POST'){store.rate('welcome:'+user.id,30,600000);const r=WEL.act(store,user.id,await body(req,1000000));AV.sync(store);return json(res,r);}
    if(route==='/api/eligibilite'&&method==='POST'){store.rate('eligibilite:'+user.id,10,600000);const d=await body(req,1024);return json(res,d.action==='cancel'?EL.cancel(store,user.id):EL.ask(store,user.id,d));}
    if(route==='/api/noc/eligibilite'&&method==='GET'){const r=EL.list(store,user.id);DP.seen(store,user.id,'eligibilite');return json(res,r);}
    if(route==='/api/noc/eligibilite'&&method==='POST')return json(res,EL.open(store,user.id,await body(req,512)));
    if(route==='/api/welcome/activate'&&method==='POST'){const st=WEL.activate(store,user.id);return json(res,{state:journey.snapshotFor(store,user.id,st)});}
    if(route==='/api/acces'&&method==='GET')return json(res,AC.state(store,user.id));
    if(route==='/api/acces'&&method==='POST'){store.rate('acces:'+user.id,30,600000);const r=AC.act(store,user.id,await body(req,1000000));LG.state(store,user.id);return json(res,r);}
    if(route==='/api/noc/acces'&&method==='GET'){const r=AC.list(store,user.id);DP.seen(store,user.id,'acces');return json(res,r);}
    if(route==='/api/noc/acces'&&method==='POST')return json(res,AC.decide(store,user.id,await body(req,2048)));
    if(route==='/api/noc/welcome'&&method==='GET'){const r=WEL.list(store,user.id);DP.seen(store,user.id,'welcome');return json(res,r);}
    if(route==='/api/noc/welcome/photos'&&method==='GET')return json(res,WEL.photos(store,user.id,url.searchParams.get('id')));
    if(route==='/api/noc/welcome'&&method==='POST')return json(res,WEL.operate(store,user.id,await body(req,2048)));
    // Installations confiées au technicien connecté (compte terrain) : il part, puis déclare la fibre posée.
    if(route==='/api/tech/installations'&&method==='GET')return json(res,WEL.missions(store,user.id));
    if(route==='/api/tech/installations'&&method==='POST')return json(res,WEL.fieldAct(store,user.id,await body(req,2048)));
    if(route==='/api/noc/join'&&method==='POST')return json(res,noc.join(store,user.id,await body(req,4096)));
    // Le réseau d'où vient cet appareil (Wi-Fi de la box Moov ou données mobiles), pour le prévenir sur l'accueil. Rien n'est gardé.
    if(route==='/api/journey/network'&&method==='GET'){store.rate('net:'+user.id,120,600000);const n=await VT.network(ip(req));return json(res,{place:n.place||null,operator:n.operator||null});}
    // Simulateur du boîtier (codex/boitier/) : le même état, pour le client connecté.
    if(route==='/api/boitier/moi'&&method==='GET'){store.rate('boitier-moi:'+user.id,60,60000);return json(res,{...BX.etat(boitierRead(user.id)),at:Date.now()});}
    if(route==='/api/journey/state'&&method==='GET'){PU.seen(user.id);try{SIM.refresh(store,user.id);}catch(e){console.error('[simulations]',e.message);}const state=journey.get(store,user.id);return json(res,{state:state?journey.snapshotFor(store,user.id,state):null});}
    if(route==='/api/journey/usage'&&method==='GET'){const state=journey.get(store,user.id);insist(state,'Démarrez votre démonstration pour observer les appareils.',409);const current=journey.snapshotFor(store,user.id,state);return json(res,require('./journey-usage.cjs').read(store,user.id,url.searchParams.get('window')||'24h',current));}
    // Conseiller conso (forfait-bilan.cjs) : l'appareil qui prend le plus de données et le forfait qui va à la maison.
    if(route==='/api/journey/conso'&&method==='GET'){const state=journey.get(store,user.id);insist(state,'Démarrez votre démonstration.',409);return json(res,require('./forfait-bilan.cjs').conso(store,user.id,journey.snapshotFor(store,user.id,state),journey.PLANS,{pc:VT.pcDevices(store,user.id)}));}
    // « Placer ma box » (placement-box.cjs) : mesurer le signal de chaque appareil, déplacer la box, comparer.
    if(route==='/api/journey/placement'&&method==='GET'){const state=journey.get(store,user.id);insist(state,'Démarrez votre démonstration.',409);return json(res,PB.view(store,user.id,journey.snapshotFor(store,user.id,state),{pc:VT.pcWifi(store,user.id)}));}
    if(route==='/api/journey/placement'&&method==='POST'){store.rate('placement:'+user.id,120,600000);const state=journey.get(store,user.id);return json(res,PB.act(store,user.id,state&&journey.snapshotFor(store,user.id,state),await body(req,1024),{pc:VT.pcWifi(store,user.id)}));}
    // SmartOffer, ajustement : le bilan des 7 derniers jours (forfait-bilan.cjs). /demo remplit 7 jours du simulateur (mode laboratoire).
    if((route==='/api/journey/bilan'&&method==='GET')||(route==='/api/journey/bilan/demo'&&method==='POST')){const state=journey.get(store,user.id);insist(state,'Démarrez votre démonstration.',409);const FB=require('./forfait-bilan.cjs');
     if(method==='POST'){const d=await body(req,512);insist(['soir','calme'].includes(d.profile),'Profil inconnu.');FB.seed(store,user.id,state,d.profile);}
     return json(res,FB.compute(store,user.id,journey.snapshotFor(store,user.id,state),journey.PLANS));}
    // Parrainage (thème 5) : son code, ses filleuls, et utiliser le code d'un proche (parrainage.cjs).
    if(route==='/api/parrainage'&&method==='GET')return json(res,PR.state(store,user.id));
    if(route==='/api/parrainage'&&method==='POST'){store.rate('parrain-use:'+user.id,10);return json(res,PR.use(store,user.id,await body(req,512)));}
    if(route==='/api/journey/start'&&method==='POST'){if(!journey.get(store,user.id))journey.put(store,user.id,journey.seed());return json(res,{state:journey.snapshotFor(store,user.id,journey.get(store,user.id))});}
    // Régie, carte « Simulations » : l'administrateur fait vivre une situation au compte d'un client (simulations.cjs).
    // La scène « facture » part aussi sur le WhatsApp déjà relié au compte du client (rappel-facture.cjs).
    if(route==='/api/regie/simulation'&&method==='GET'){insist(operator.role(store,user.id)==='admin','Régie réservée à l’administrateur.',403);return json(res,SIM.regie(store,url.searchParams.get('client')||''));}
    if(route==='/api/regie/simulation'&&method==='POST'){insist(operator.role(store,user.id)==='admin','Régie réservée à l’administrateur.',403);store.rate('simulation:'+user.id,60,600000);const d=await body(req,1024);SIM.launch(store,String(d.client||''),d);if(d.scene==='facture'){const b=require('./fidelite.cjs').state(store,String(d.client),Date.now()).bill;if(!b.paid&&!b.split)await RF.whatsapp(store,whatsapp.cfg,String(d.client),RF.texts(b).whatsapp).catch(()=>false);}return json(res,SIM.regie(store,String(d.client||'')));}
    if(route==='/api/journey/action'&&method==='POST')return json(res,{state:await journeyAction(user,await body(req,600000))});
    // Micro de l'application quand le navigateur ne sait pas écouter lui-même (Firefox, certains iPhone) : le son enregistré
    // est transcrit par Groq, comme une note vocale WhatsApp, puis le texte revient au téléphone. Le son n'est pas conservé.
    if(route==='/api/journey/ecoute'&&method==='POST'){const d=await body(req,1500000);store.rate('ecoute:'+user.id,20,600000);const groq=WB.groqConfig(options.env||process.env);
     insist(groq&&require('./donnees.cjs').iaAllowed(store,user.id),'Je ne peux pas écouter sur ce téléphone pour l’instant. Écrivez-moi en quelques mots.',503);
     const m=/^data:(audio\/[\w.+-]+)(?:;[^,;]*)*;base64,([A-Za-z0-9+/=]+)$/.exec(String(d.audio||''));insist(m,'Enregistrement illisible. Réessayez.',400);
     let text='';try{text=await WB.transcribeBytes(groq,Buffer.from(m[2],'base64'),m[1],options.fetch||fetch);}catch(e){(options.onError?options.onError(e):console.warn('Guardian : écoute impossible ('+e.message+').'));}
     insist(text.length>=2,WB.UNHEARD,422);return json(res,{text});}
    // « La photo qui parle » : lecture des voyants par Claude, sinon lecture faite sur le téléphone. La photo n'est pas conservée.
    if(route==='/api/journey/photo'&&method==='POST'){const d=await body(req,900000);store.rate('photo:'+user.id,12,600000);insist(Number.isInteger(d.version),'Version du parcours requise.');
     const image=typeof d.image==='string'&&d.image.length<=850000?d.image:null,log=message=>options.onError?options.onError(new Error(message)):console.warn(message);
     const leds=image?await guardianAi.readLeds(image,{store,uid:user.id,log}):null,reading=leds?{source:'claude',...leds}:boxReading.localReading(d.local);
     insist(reading,'Je n’ai pas pu lire cette photo. Reprenez-la de face, voyants visibles, à environ 30 cm de la box.',422);
     return json(res,{state:journey.boxPhoto(store,user.id,d,reading)});}
    // Surveillance du Wi-Fi, depuis l'écran Appareils : chacun ne voit et ne règle que la sienne.
    // « Mes données » : voir, télécharger, choisir, effacer. Seulement son propre compte, jamais celui d'un autre.
    // Journal « qui a regardé quoi » : superviseur et direction seulement (vérifié dans donnees.cjs).
    if(route==='/api/noc/donnees'&&method==='GET')return json(res,DP.journal(store,user.id));
    if(route==='/api/donnees'&&method==='GET')return json(res,DP.inventory(store,user.id));
    if(route==='/api/donnees'&&method==='POST')return json(res,DP.choose(store,user.id,await body(req,512)));
    if(route==='/api/donnees/export'&&method==='GET'){store.rate('dp-export:'+user.id,10,600000);const file=JSON.stringify(DP.exportData(store,user.id),null,2);res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="mes-donnees-fibre-guardian.json"'});res.end(file);return;}
    if(route==='/api/donnees'&&method==='DELETE'){store.rate('dp-erase:'+user.id,5,600000);const r=DP.erase(store,user.id,await body(req,512));cookie(res,'',0);return json(res,r);}
    // Alertes sur ce téléphone (push.cjs) : chacun n'abonne et ne désabonne que ses propres téléphones.
    if(route==='/api/push'&&method==='GET')return json(res,PU.view(store,user.id));
    if(route==='/api/push'&&method==='POST'){store.rate('push:'+user.id,30,600000);return json(res,PU.subscribe(store,user.id,await body(req,4096)));}
    if(route==='/api/push'&&method==='DELETE')return json(res,PU.unsubscribe(store,user.id,await body(req,4096)));
    if(route==='/api/push/essai'&&method==='POST'){store.rate('push-essai:'+user.id,6,600000);const d=await body(req,4096);return json(res,{sent:await PU.toUser(store,user.id,{title:'Alertes activées',body:'Guardian vous préviendra ici, même quand l’application est fermée.',tag:'fg-essai',url:'./'},{endpoint:d.endpoint,always:true})});}
    if(route==='/api/veille'&&method==='GET')return json(res,{...VW.view(store,user.id),pc:VT.pcLive(store,user.id),pcDevices:VT.pcDevices(store,user.id)});
    if(route==='/api/veille'&&method==='POST'){const d=await body(req,512);if(typeof d.notMine==='string')store.rate('pas-a-moi:'+user.id,10,600000);return json(res,{...(typeof d.notMine==='string'?VW.notMine(store,user.id,d.notMine):typeof d.mine==='string'?VW.mine(store,user.id,d.mine):VW.toggle(store,user.id,d.on)),pc:VT.pcLive(store,user.id),pcDevices:VT.pcDevices(store,user.id)});}
    if(route==='/api/test/link'&&method==='POST'){store.rate('vt-link:'+user.id,10,600000);return json(res,VT.link(store,user.id,{origin}));}
    // « Mon compte » : le client relie son WhatsApp (un code, envoyé à Guardian depuis son téléphone, puis le numéro confirmé
    // ici), ou arrête. Clients seulement (vérifié dans whatsapp-compte.cjs).
    if(route==='/api/whatsapp/compte'||route==='/api/whatsapp/compte/confirmer'){
     const waCtx=async()=>({bot,full:!!whatsapp.cfg&&WA.full(store,whatsapp.cfg),number:whatsapp.cfg?.replies&&bot?await WC.guardianNumber(whatsapp.cfg):null}),ctx=await waCtx();
     if(route==='/api/whatsapp/compte/confirmer'&&method==='POST'){
      const got=WC.confirm(store,user.id,ctx);if(got.full)return json(res,got.state);
      // Le premier message de Guardian sur ce WhatsApp ; refusé faute de place (466) : rien n'est relié, le mois est en pause.
      try{await WB.send(bot,got.phone,WC.linked(got));}catch(e){if(e.code===466){WC.undo(store,got);WA.markFull(store,whatsapp.cfg);}options.onError?.(e);}
      return json(res,WC.state(store,user.id,await waCtx()));}
     if(route==='/api/whatsapp/compte'&&method==='GET')return json(res,WC.state(store,user.id,ctx));
     if(route==='/api/whatsapp/compte'&&method==='POST')return json(res,WC.begin(store,user.id,ctx));
     if(route==='/api/whatsapp/compte'&&method==='DELETE')return json(res,WC.stop(store,user.id,ctx));}
    if(route==='/api/journey/reports'&&method==='GET')return json(res,journey.realReports(store,user));
    if(route==='/api/journey/reports'&&method==='POST')return json(res,journey.reportReal(store,user.id,await body(req,600000)),201);
    if(route==='/api/journey/reports/respond'&&method==='POST'){operator.requireOperator(store,user.id);insist(!store.get('SELECT paused FROM noc_settings WHERE id=1').paused,'Supervision suspendue : le traitement des signalements est arrêté.',409);return json(res,journey.respondReal(store,user,await body(req,4096)));}
    if(route==='/api/operator/overview'&&method==='GET')return json(res,operator.overview(store,user.id));
    if(route==='/api/operator/approvals'&&method==='GET')return json(res,approvals.read(store,user.id));
    if(route==='/api/operator/approvals'&&method==='POST')return json(res,approvals.propose(store,user.id,await body(req,8192)),201);
    if(route==='/api/operator/autonomy'&&method==='POST')return json(res,approvals.configure(store,user.id,await body(req,8192)));
    const approvalRoute=route.match(/^\/api\/operator\/approvals\/([^/]+)\/(decide|execute|rollback)$/);
    if(approvalRoute&&method==='POST'){const d=await body(req,8192),rid=approvalRoute[1],verb=approvalRoute[2];return json(res,verb==='decide'?approvals.decide(store,user.id,rid,d):verb==='execute'?approvals.execute(store,user.id,rid):approvals.rollback(store,user.id,rid));}
    const operatorTicket=route.match(/^\/api\/operator\/tickets\/([^/]+)$/);
    if(operatorTicket&&method==='GET')return json(res,operator.detail(store,user.id,operatorTicket[1]));
    if(operatorTicket&&method==='POST'){operator.requireOperator(store,user.id);insist(!store.get('SELECT paused FROM noc_settings WHERE id=1').paused,'Supervision suspendue : le traitement des dossiers est arrêté.',409);return json(res,operator.update(store,user.id,operatorTicket[1],await body(req,8192)));}
    if(route==='/api/auth/logout'&&method==='POST'){const out=await body(req,4096).catch(()=>({}));if(out?.endpoint)PU.unsubscribe(store,user.id,out);store.run('DELETE FROM sessions WHERE user_id=? AND csrf=?',user.id,user.csrf);cookie(res,'',0);return json(res,{ok:true});}
    if(route==='/api/auth/password'&&method==='POST'){const d=await body(req,4096),u=store.get('SELECT * FROM users WHERE id=?',user.id);
     // Audit du 2026-12-06 : un compte de démo ouvert à tous garde son mot de passe ; sinon n'importe qui pourrait le changer et déconnecter la salle.
     insist(!/@demo\.fibre-guardian\.ci$/i.test(u.email)||u.email===require('./seed-demo.cjs').DEMO.admin.email,'Ce compte de démo est partagé : son mot de passe ne se change pas.',403);
     insist(await passwordMatches(d.current,u.password),'Mot de passe actuel incorrect.',401);const pw=await passwordHash(d.password);store.run('UPDATE users SET password=? WHERE id=?',pw,user.id);store.run('DELETE FROM sessions WHERE user_id=?',user.id);cookie(res,'',0);return json(res,{ok:true});}
    if(route==='/api/homes'&&method==='GET')return json(res,{homes:store.all('SELECT h.id,h.name,m.role FROM homes h JOIN members m ON m.home=h.id WHERE m.user_id=?',user.id)});
    if(route==='/api/homes'&&method==='POST'){const d=await body(req,4096);insist(store.get('SELECT count(*) AS n FROM homes WHERE owner=?',user.id).n<10,'Maximum 10 foyers.');const hid=id();store.transaction(()=>{store.run('INSERT INTO homes VALUES(?,?,?,?,?)',hid,user.id,word(d.name,'Nom du foyer',80),Date.now(),JSON.stringify({usualDevices:5,extraDevices:2}));store.run('INSERT INTO members VALUES(?,?,?)',hid,user.id,'owner');store.event(hid,user.id,'home.create');});return json(res,{id:hid},201);}
    if(route==='/api/invites/accept'&&method==='POST'){const d=await body(req,4096),v=store.get('SELECT * FROM invites WHERE hash=?',hash(String(d.code||'')));insist(v&&!v.used&&v.expires>Date.now(),'Invitation invalide ou expirée.',404);store.transaction(()=>{store.run('INSERT OR IGNORE INTO members VALUES(?,?,?)',v.home,user.id,'viewer');store.run('UPDATE invites SET used=1 WHERE id=?',v.id);store.event(v.home,user.id,'member.join');});return json(res,{id:v.home});}
    const match=route.match(/^\/api\/homes\/([^/]+)(?:\/(.*))?$/);insist(match,'Route introuvable.',404);const hid=match[1],action=match[2]||'',home=store.home(user.id,hid,mutate);
    if(!action&&method==='GET')return json(res,snapshot(user,hid));
    if(!action&&method==='DELETE'){const d=await body(req,4096);insist(d.confirm===home.name,'Saisissez le nom exact du foyer pour confirmer.');store.run('DELETE FROM homes WHERE id=?',hid);return json(res,{ok:true});}
    const d=mutate?await body(req):{};
    if(action==='support-shares'&&method==='GET')return json(res,{shares:operator.clientShares(store,hid)});
    if(action==='ticket/share'&&method==='POST')return json(res,operator.share(store,user.id,hid,d));
    if(action==='ticket/reply'&&method==='POST')return json(res,operator.reply(store,user.id,hid,d));
    if(action==='settings'&&method==='POST'){const settings={...home.settings,usualDevices:number(d.usualDevices,'Nombre habituel',0,100,false),extraDevices:number(d.extraDevices,'Marge',1,30,false)};insist(Number.isInteger(settings.usualDevices)&&Number.isInteger(settings.extraDevices),'Nombres entiers requis.');store.run('UPDATE homes SET settings=? WHERE id=?',JSON.stringify(settings),hid);store.event(hid,user.id,'settings.update');return json(res,{ok:true});}
    if(action==='invite'&&method==='POST'){const code=token();store.run('INSERT INTO invites(id,home,hash,expires) VALUES(?,?,?,?)',id(),hid,hash(code),Date.now()+86400000);store.event(hid,user.id,'member.invite');return json(res,{code});}
    if(action==='member/revoke'&&method==='POST'){insist(d.id!==home.owner,'Le propriétaire ne peut pas être retiré.');store.run('DELETE FROM members WHERE home=? AND user_id=?',hid,String(d.id));store.event(hid,user.id,'member.revoke');return json(res,{ok:true});}
    if(action==='labs'&&method==='POST'){insist(store.get('SELECT count(*) AS n FROM labs WHERE home=? AND closed=0 AND expires>?',hid,Date.now()).n<3,'Fermez une session avant d’en créer une autre.');const lid=id(),code=token();store.run('INSERT INTO labs(id,home,name,code,created,expires) VALUES(?,?,?,?,?,?)',lid,hid,word(d.name,'Nom du test',80),code,Date.now(),Date.now()+7200000);store.event(hid,user.id,'lab.create');return json(res,{id:lid,code,url:origin+'/codex/participant.html#'+code});}
    if(action==='lab/close'&&method==='POST'){const l=store.get('SELECT id FROM labs WHERE home=? AND id=?',hid,String(d.id));insist(l,'Session introuvable.',404);store.run('UPDATE labs SET closed=1 WHERE id=?',l.id);store.run('UPDATE participants SET fault_until=0 WHERE lab=?',l.id);store.event(hid,user.id,'lab.close');return json(res,{ok:true});}
    if(action==='participant/action'&&method==='POST'){const p=store.get('SELECT p.id,p.revoked,l.closed,l.expires FROM participants p JOIN labs l ON l.id=p.lab WHERE l.home=? AND p.id=?',hid,String(d.id));insist(p,'Participant introuvable.',404);insist(!p.revoked&&!p.closed&&p.expires>Date.now(),'Ce participant n’a plus de session active.',409);insist(['none','slow','latency','timeout','revoke'].includes(d.action),'Action inconnue.');if(d.action==='revoke')store.run('UPDATE participants SET revoked=1,fault_until=0 WHERE id=?',p.id);else store.run('UPDATE participants SET fault=?,fault_until=? WHERE id=?',d.action,d.action==='none'?0:Date.now()+60000,p.id);store.event(hid,user.id,'test.'+d.action,p.id);return json(res,{ok:true});}
    if(action==='record'&&method==='POST'){insist(store.get('SELECT count(*) AS n FROM records WHERE home=?',hid).n<50,'Maximum 50 enregistrements.');let r;if(d.recording)r=recording(d.recording);else {const rows=store.all('SELECT at,source,metrics FROM samples WHERE home=? ORDER BY at LIMIT 5000',hid),frames=rows.filter((s,i)=>i===0||s.at>rows[i-1].at).map(s=>({...s,metrics:JSON.parse(s.metrics)}));r=recording({schema:'guardian.recording.v1',name:d.name,frames});r.provenance='Copie des relevés reçus par ce serveur. Les déclarations du collecteur ne certifient pas le matériel.';}const rid=id();store.run('INSERT INTO records VALUES(?,?,?,?,?)',rid,hid,r.name,Date.now(),JSON.stringify(r));store.event(hid,user.id,'record.save',r.name);return json(res,{id:rid});}
    if(action.startsWith('records/')){const rid=action.slice(8),r=store.get('SELECT * FROM records WHERE home=? AND id=?',hid,rid);insist(r,'Enregistrement introuvable.',404);if(method==='GET')return json(res,JSON.parse(r.body));if(method==='DELETE'){store.run('DELETE FROM records WHERE id=?',rid);return json(res,{ok:true});}}
    if(action==='floorplan'&&method==='POST'){const plan=floorplan(d);store.run('UPDATE homes SET settings=? WHERE id=?',JSON.stringify({...home.settings,plan}),hid);store.event(hid,user.id,'floorplan.save');return json(res,{plan,placement:placement(plan)});}
    if(action==='floorplan'&&method==='GET')return json(res,home.settings.plan?{plan:home.settings.plan,placement:placement(home.settings.plan)}:{plan:null});
    if(action==='device'&&method==='POST'){const device=store.get('SELECT id FROM devices WHERE home=? AND id=?',hid,String(d.id));insist(device,'Appareil introuvable.',404);insist(typeof d.recognized==='boolean','Reconnaissance invalide.');store.run('UPDATE devices SET name=?,recognized=?,room=? WHERE home=? AND id=?',word(d.name,'Nom appareil',80),d.recognized?1:0,String(d.room||'').slice(0,60),hid,device.id);store.event(hid,user.id,'device.update',device.id);return json(res,{ok:true});}
    if(action==='collector'&&method==='POST'){const secret=token();store.run('INSERT OR REPLACE INTO collectors(home,secret,capabilities) VALUES(?,?,?)',hid,hash(secret),JSON.stringify({telemetry:true,deviceControl:false,reboot:false,model:word(d.model||'À identifier','Modèle',80)}));store.event(hid,user.id,'collector.rotate');return json(res,{secret,endpoint:origin+'/api/collector/ingest',notice:'Contrat de réception seulement : aucun adaptateur ZLT ni commande de box n’est activé.'});}
    if(action==='collector'&&method==='DELETE'){store.run('DELETE FROM collectors WHERE home=?',hid);store.event(hid,user.id,'collector.revoke');return json(res,{ok:true});}
    if(action==='notification/read'&&method==='POST'){store.run('UPDATE notifications SET read=1 WHERE home=? AND id=?',hid,String(d.id));return json(res,{ok:true});}
    if(action==='ticket'&&method==='POST'){insist(store.get('SELECT count(*) AS n FROM tickets WHERE home=?',hid).n<100,'Maximum 100 dossiers.');const tid=id(),subject=word(d.subject,'Sujet',100),detail=paragraph(d.detail,'Description',2000);store.run('INSERT INTO tickets VALUES(?,?,?,?,?,?)',tid,hid,Date.now(),'À transmettre',subject,JSON.stringify({detail,latest:store.all('SELECT at,source,metrics FROM samples WHERE home=? ORDER BY at DESC LIMIT 5',hid)}));store.event(hid,user.id,'ticket.create',subject);return json(res,{id:tid});}
    if(action==='ticket/status'&&method==='POST'){insist(['À transmettre','Transmis manuellement','Résolu'].includes(d.status),'Statut invalide.');const t=store.get('SELECT id FROM tickets WHERE home=? AND id=?',hid,String(d.id));insist(t,'Dossier introuvable.',404);store.run('UPDATE tickets SET status=? WHERE id=?',d.status,t.id);store.event(hid,user.id,'ticket.status',d.status);return json(res,{ok:true});}
    throw new Problem(404,'Action introuvable.');
   }
   // Application Android (PWABuilder / Trusted Web Activity) : déclaration du lien entre l'application et ce site.
   if(route==='/.well-known/assetlinks.json'&&['GET','HEAD'].includes(method)){insist(android,'Introuvable',404);return json(res,[{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:android.package,sha256_cert_fingerprints:android.fingerprints}}]);}
   // Salle du jury : l'application ajoutée à l'écran d'accueil (seul moyen d'avoir les alertes sur iPhone) s'ouvre sur la salle.
   if(route==='/codex/manifest.webmanifest'&&method==='GET'&&/^[A-Z2-9]{6}$/.test(url.searchParams.get('jury')||'')){const m=JSON.parse(fs.readFileSync(path.join(__dirname,'manifest.webmanifest'),'utf8'));m.start_url='/codex/?jury='+url.searchParams.get('jury')+'&source=app';res.writeHead(200,{'Content-Type':TYPES['.webmanifest'],'Cache-Control':'no-cache'});res.end(JSON.stringify(m));return;}
   if(!['GET','HEAD'].includes(method)){res.writeHead(405);res.end();return;}
   let pathname;try{pathname=decodeURIComponent(url.pathname);}catch{throw new Problem(400,'Adresse invalide.');}if(pathname==='/'){res.writeHead(302,{Location:'/codex/'});res.end();return;}if(pathname.endsWith('/'))pathname+='index.html';
   const target=path.resolve(ROOT,'.'+pathname),ext=path.extname(target);insist(target.startsWith(ROOT+path.sep)&&TYPES[ext]&&/^\/(codex\/|src\/|vendor\/|config\.js$|icon\.svg$|index\.html$)/.test(pathname)&&!pathname.split('/').some(p=>p.startsWith('.')),'Introuvable',404);
   // Fichiers fixes : le navigateur garde sa copie et demande seulement « a-t-elle changé ? » (ETag, réponse 304 vide).
   // « no-cache » oblige cette question à chaque visite : jamais d'ancienne version affichée après une mise à jour.
   // Les textes (pages, scripts, styles) partent compressés quand le navigateur le permet.
   let file;try{file=await staticFile(target,ext);}catch(_){throw new Problem(404,'Introuvable');}
   const headers={'Content-Type':TYPES[ext],'Cache-Control':'no-cache','ETag':file.etag,'Vary':'Accept-Encoding'};
   if(String(req.headers['if-none-match']||'').split(',').map(v=>v.trim()).includes(file.etag)){res.writeHead(304,headers);res.end();return;}
   const zipped=file.gz&&/\bgzip\b/.test(String(req.headers['accept-encoding']||''));if(zipped)headers['Content-Encoding']='gzip';
   const data=zipped?file.gz:file.raw;headers['Content-Length']=data.length;res.writeHead(200,headers);res.end(method==='HEAD'?undefined:data);
  }catch(e){if(!(e instanceof Problem)&&/cannot be bound to SQLite parameter|Unknown named parameter/.test(e?.message||''))e=new Problem(400,'Requête invalide.');if(res.headersSent){res.end();return;}json(res,{error:e instanceof Problem?e.message:'Erreur interne. Aucune action confirmée.'},e instanceof Problem?e.status:500);if(!(e instanceof Problem)&&options.onError)options.onError(e);}
 };
 const server=options.tls?https.createServer(options.tls,listener):http.createServer(listener);server.on('close',()=>pushLoop.stop());server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=60;server.guardianStore=store;const nocTimer=setInterval(()=>{try{store.transaction(()=>{if(options.liveTelemetry&&!store.demoSeeding)noc.refreshTelemetry(store);noc.scan(store);if(!store.demoSeeding)noc.arrivals(store);});}catch(e){options.onError?.(e);}},5000);nocTimer.unref();const expiry=setInterval(()=>{try{approvals.tick(store);}catch(e){if(options.onError)options.onError(e);}},30000);expiry.unref();const forgetJury=()=>{try{jury.forgetWhatsapp(store);}catch(e){options.onError?.(e);}};forgetJury();const cleanup=setInterval(()=>{store.cleanup();forgetJury();},3600000);cleanup.unref();server.on('close',()=>{whatsapp.stop();smsLoop.stop();clearInterval(simTimer);clearInterval(vwTimer);clearInterval(cleanup);clearInterval(nocTimer);clearInterval(expiry);if(!options.store)store.close();});return server;
}
module.exports={createGuardianServer};
