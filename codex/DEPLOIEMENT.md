# Mettre Fibre Guardian en ligne

Ce guide explique comment publier Fibre Guardian sur Internet, pour que le jury l'ouvre depuis un téléphone ou un ordinateur, sans rien installer. Il est écrit pour quelqu'un qui n'est pas développeur. Comptez environ 20 minutes.

Rien n'a encore été mis en ligne : ce guide prépare l'opération, vous décidez quand la faire.

## Ce qu'il faut savoir avant de commencer

- **L'hébergeur conseillé est Railway** (railway.com). Il lit directement le dépôt GitHub, et un « volume » garde la base de données quand l'application redémarre. Sans volume, les comptes et les incidents seraient effacés à chaque mise à jour.
- **C'est payant après la période d'essai.** Railway donne un crédit d'essai, puis son offre « Hobby » coûte quelques dollars par mois. Vérifiez le prix du jour sur railway.com/pricing avant de valider.
- **Une seule copie de l'application doit tourner.** La base est un fichier sur le volume : ne demandez pas plusieurs « réplicas ». Le fichier `railway.json` du dépôt règle déjà cela.
- **Aucun mot de passe dans GitHub.** Les mots de passe se saisissent dans l'écran « Variables » de Railway, jamais dans un fichier du dépôt.

## Étape 1 : avoir la bonne version sur GitHub

Railway publie la branche principale (`main`) du dépôt `fibre-guardian-moov`. Fusionnez d'abord la pull request de la phase 1 sur GitHub, sinon Railway publiera l'ancienne version.

## Étape 2 : créer le projet sur Railway

1. Allez sur railway.com et cliquez sur **Login**, puis **Login with GitHub**.
2. Cliquez sur **New Project**, puis **Deploy from GitHub repo**.
3. Choisissez **fibre-guardian-moov**. Si Railway ne le voit pas, cliquez sur **Configure GitHub App** et autorisez ce dépôt.
4. Railway trouve tout seul le fichier `railway.json` et construit l'application avec `codex/Dockerfile`. Le premier lancement peut échouer tant que les étapes 3 à 5 ne sont pas faites : c'est normal.

## Étape 3 : ajouter le volume (la mémoire de l'application)

1. Dans le projet, faites un clic droit sur le carré de l'application, puis **Attach Volume** (ou **+ New**, puis **Volume**).
2. Dans **Mount path**, écrivez exactement : `/data`
3. Validez.

L'application range sa base dans ce volume. Railway lui indique automatiquement où il se trouve.

## Étape 4 : obtenir l'adresse publique

1. Cliquez sur l'application, puis sur l'onglet **Settings**.
2. Dans **Networking**, cliquez sur **Generate Domain**. Si Railway demande un port, indiquez `8080`.
3. Copiez l'adresse obtenue, par exemple `https://fibre-guardian-production.up.railway.app`.

## Étape 5 : saisir les réglages (variables)

Dans l'onglet **Variables** de l'application, ajoutez une ligne par réglage (bouton **New Variable**) :

| Nom | Valeur | Obligatoire |
|---|---|---|
| `GUARDIAN_ORIGIN` | l'adresse de l'étape 4, qui commence par `https://` et se termine sans `/` | oui |
| `GUARDIAN_DEMO_ADMIN_PASSWORD` | le mot de passe du compte « Direction technique », au moins 12 caractères, que vous gardez pour vous | oui |
| `GUARDIAN_DEMO_CLIENT_PASSWORD` | le mot de passe d'Awa Koné, si vous ne voulez pas celui du README | non |
| `GUARDIAN_DEMO_TECH_PASSWORD` | le mot de passe d'Ibrahim Traoré, si vous ne voulez pas celui du README | non |
| `ANTHROPIC_API_KEY` | votre clé API Anthropic (elle commence par `sk-ant-`) : Guardian rédige alors ses réponses avec Claude | non, mais conseillé |
| `VAPID_PRIVATE_KEY` | n'importe quel long texte secret (sur Render : bouton **Generate**) ou une vraie clé VAPID : les alertes arrivent sur le téléphone même application fermée | non, mais conseillé (sans elle, chaque téléphone se réabonne tout seul à la réouverture de l'application après un redémarrage) |

Les autres réglages sont déjà dans l'image : `GUARDIAN_PROXY=1` (Railway s'occupe du HTTPS), le port, et le dossier `/data`.

Cliquez ensuite sur **Deploy** (ou **Redeploy**) pour relancer avec ces réglages.

## Étape 6 : vérifier

1. Ouvrez `https://votre-adresse/api/health` : la page doit afficher `"ok":true`.
2. Ouvrez `https://votre-adresse/` : l'écran d'accueil de Fibre Guardian apparaît.
3. Connectez-vous avec « Compte existant » : `awa.kone@demo.fibre-guardian.ci`. Vous devez voir la carte « Une coupure a été réparée » de son quartier.
4. Côté Moov, ouvrez `https://votre-adresse/codex/?portal=moov&section=operations` et connectez-vous avec `direction@demo.fibre-guardian.ci` et le mot de passe de l'étape 5. L'incident COC-03 attend votre validation.

Au premier démarrage, la démo se remplit toute seule. Elle n'est pas recréée aux démarrages suivants, puisque le volume garde la base.

## Guardian avec Claude (clé API Anthropic)

Sans clé, Guardian répond avec ses règles écrites à l'avance. Avec une clé, Claude reformule chaque réponse pour qu'elle colle à la question de l'abonné. Ce que Guardian vérifie et propose ne change pas : Claude ne peut ni ajouter d'action ni citer un chiffre absent des mesures. Si Claude ne répond pas à temps, la réponse habituelle s'affiche, sans message d'erreur.

**Créer la clé** : sur console.anthropic.com, menu **API Keys**, puis **Create Key**, dans l'espace de travail **Default** (pas une clé « Admin »). Copiez-la aussitôt : elle ne s'affiche qu'une fois. Dans **Limits**, fixez une limite de dépense mensuelle.

**Sur Railway** : onglet **Variables**, **New Variable**, nom `ANTHROPIC_API_KEY`, valeur la clé, puis **Redeploy**.

**Sur votre ordinateur (Windows)** : dans le dossier `codex`, créez avec le Bloc-notes un fichier nommé `.env` (type « Tous les fichiers ») qui contient une seule ligne : `ANTHROPIC_API_KEY=sk-ant-…`. Relancez le serveur : la console affiche « Guardian : réponses rédigées avec Claude ». Ce fichier est ignoré par git, il ne part jamais sur GitHub.

Garde-fous de dépense : 20 réponses rédigées par abonné toutes les 10 minutes et 400 par jour pour toute l'application ; au-delà, Guardian revient à ses règles.

## Vrais messages WhatsApp (facultatif)

Sans réglage, les messages du Simulateur restent dans le téléphone affiché à l'écran. Avec les réglages ci-dessous, les mêmes messages partent aussi sur de vrais téléphones WhatsApp : le client ne reçoit que les pannes de sa commune, l'équipe Moov et le technicien reçoivent les leurs. Chaque message ne part qu'une fois. Le Simulateur affiche « Parti aussi sur un vrai téléphone », ou la raison d'un échec en mots simples.

**Twilio (le plus rapide, gratuit, sans carte bancaire)** :

1. Créez un compte sur twilio.com/try-twilio et confirmez votre e-mail et votre numéro.
2. Menu **Messaging**, puis **Try it out**, puis **Send a WhatsApp message**. La page affiche un mot de code (par exemple « join fresh-tiger ») et le numéro +1 415 523 8886.
3. Sur chaque téléphone de la démo, envoyez ce mot de code par WhatsApp à ce numéro. À refaire tous les 3 jours (et le matin du jury).
4. Sur la page d'accueil de la console Twilio, copiez **Account SID** et **Auth Token**.

**Sur Render** (onglet **Environment**) ou **Railway** (onglet **Variables**), ajoutez :

- `TWILIO_ACCOUNT_SID` : l'Account SID ;
- `TWILIO_AUTH_TOKEN` : l'Auth Token ;
- `WHATSAPP_NUMEROS` : qui reçoit quoi, par exemple `Grand-Bassam=2250701020304, equipe=2250705060708, technicien=2250709101112`. À gauche du signe `=`, une commune (Cocody), un quartier (Palmeraie) ou son code (BAS-01) pour un client, ou bien `equipe` ou `technicien` ; à droite, le numéro WhatsApp complet avec l'indicatif 225 (par exemple `2250701020304` pour le 07 01 02 03 04).

Le compte gratuit envoie environ 100 messages, un toutes les 3 secondes : le client reçoit le sien en premier.

**Meta (numéro de test WhatsApp Cloud)** fonctionne aussi : `WHATSAPP_TOKEN` et `WHATSAPP_PHONE_ID` à la place des deux réglages Twilio, 5 téléphones autorisés au plus, chacun doit d'abord écrire au numéro de test.

Comme pour la clé Claude : ces réglages ne se collent jamais dans une discussion ni dans GitHub. En local, ils peuvent aller dans `codex/.env`.

## Vrais SMS quand la fibre est coupée (facultatif, Orange)

Le client reçoit un vrai SMS, même sans internet : l'alerte de coupure, « le technicien est en route », puis « c'est réparé ». Ce sont les mêmes phrases que dans l'application. Le service est l'API « SMS Côte d'Ivoire » d'Orange : 145 F pour 20 SMS (une seule fois), 725 F pour 100, payés par Orange Money (#144*621#) ou par crédit, sans carte bancaire.

1. Créez un compte sur developer.orange.com, puis une application dans « My apps ».
2. Abonnez-la à « SMS Côte d'Ivoire » et achetez un pack (bouton « configure » à côté de l'abonnement).
3. Facultatif : demandez le nom d'expéditeur « FibGuardian » (11 caractères au plus, sans accent) dans le formulaire « Sender Names ». Orange répond sous 5 jours ouvrés. N'utilisez pas le nom avant son mail de confirmation.
4. Dans Render (Environment), ajoutez :
   - `ORANGE_SMS_CLIENT_ID` et `ORANGE_SMS_CLIENT_SECRET` : les deux clés de l'application (page de l'application, « Client ID » et « Client secret ») ;
   - `SMS_CLIENTS` = `2250700000000=awa.kone@demo.fibre-guardian.ci` : ce téléphone reçoit les coupures du quartier d'Awa (celui de la Régie) ;
   - ou `SMS_NUMEROS` = `Yopougon=2250700000000` : ce téléphone reçoit les coupures de ce quartier ou de cette commune ;
   - `ORANGE_SMS_SENDER_NAME` = `FibGuardian`, seulement après l'accord d'Orange ;
   - `SMS_MAX_JOUR` (facultatif, 10 par défaut) : pas plus de SMS par jour, pour ne pas vider le pack.
5. Lancez une coupure dans la Régie : le SMS arrive environ 12 secondes après, comme le WhatsApp.

Une panne complète coûte 3 SMS (coupure, en route, réparé). Chaque SMS ne part qu'une fois. Une erreur (clé refusée, pack vide, nom pas encore accepté) est écrite dans les journaux de Render en mots simples.

## Guardian répond sur WhatsApp (facultatif, Green API)

Le client écrit au numéro WhatsApp de la démo (« internet est lent », « je n’ai plus internet », « où en est la réparation ? », « merci »…) et Guardian lui répond comme dans l’application : même moteur, mêmes mesures, même état du quartier, et la conversation apparaît aussi dans l’application du client. Les alertes de panne partent par le même numéro.

Green API pilote un vrai numéro WhatsApp : utilisez **une puce à part**, jamais votre numéro personnel (WhatsApp peut bloquer un numéro relié à un outil non officiel). Formule « Developer » gratuite, sans carte : 3 conversations au plus.

1. Créez un compte sur **green-api.com**, puis une instance « Developer ».
2. Sur le téléphone de la puce à part, WhatsApp > Appareils connectés > Connecter un appareil, puis scannez le QR code de l’instance.
3. Dans les réglages de l’instance : **URL du webhook** = `https://<votre-adresse>/api/whatsapp/entrant`, **webhookUrlToken** = un secret de votre choix (16 caractères ou plus), et activez la réception des messages entrants (« incomingWebhook »).
4. Sur Render (onglet **Environment**), ajoutez : `GREENAPI_ID_INSTANCE` (idInstance), `GREENAPI_API_TOKEN` (apiTokenInstance, copié avec l’icône « copier »), `GREENAPI_URL` (apiUrl, par exemple `https://7107.api.greenapi.com`), `GREENAPI_WEBHOOK_TOKEN` (le même secret qu’à l’étape 3, **16 caractères au moins**, sinon la porte reste fermée), et dans `WHATSAPP_NUMEROS` le numéro de chaque client qui écrira, avec son quartier (`Yopougon=2250701020304`). Pour relier un numéro à un compte précis : `WHATSAPP_CLIENTS` = `2250701020304=awa.kone@demo.fibre-guardian.ci`.
5. Écrivez « Bonjour » au numéro de la puce depuis le téléphone du client : Guardian répond en quelques secondes (une minute si le site dormait).

Numéros ivoiriens : beaucoup de comptes WhatsApp gardent l’ancien format à 8 chiffres (`225` + 8 chiffres, sans le `07`, `05` ou `01`). Écrivez chaque numéro **comme WhatsApp le connaît** : on le lit dans **Chats** sur la page de l’instance Green API, après un premier message.

**Alertes automatiques** : quand Green API est réglé, les alertes de panne (coupure, technicien en route avec le lien de suivi en direct, « c’est réparé ») partent du même numéro que Guardian, même si Twilio est aussi réglé. Un client relié par `WHATSAPP_CLIENTS` les reçoit pour le quartier de son compte ; l’équipe et le technicien les reçoivent par `WHATSAPP_NUMEROS` (`equipe=…`, `technicien=…`).

**Valider depuis WhatsApp** (Green API avec son `GREENAPI_WEBHOOK_TOKEN`) : reliez aussi votre numéro au compte de la direction, par exemple `WHATSAPP_CLIENTS` = `2250701020304=awa.kone@demo.fibre-guardian.ci,2250701020304=direction@demo.fibre-guardian.ci`. Environ 12 secondes après la panne, ce numéro reçoit l’alerte de l’équipe avec un bouton « Valider le plan ». Le bouton valide le plan de cette alerte-là, comme le bouton « Valider » de la Régie, avec les droits de ce compte : un compte « agent » reçoit l’alerte mais ne peut pas valider. Écrire « Valider » marche aussi quand un seul plan attend ; une phrase comme « je valide pas » ou « valider ? » ne valide jamais rien. Si le plan a changé depuis l’alerte, Guardian refuse et renvoie vers l’espace Moov.

**Le jury sur WhatsApp** : avec Green API, la page d’inscription du jury propose un numéro WhatsApp facultatif. Guardian envoie un seul message à ce numéro et attend la réponse « OUI » : un numéro mal tapé (ou celui de quelqu’un d’autre) ne reçoit rien d’autre. Ensuite, l’alerte arrive au même moment que sur la page (réseau de démo : juste après « Valider »), puis « en route » avec le lien de suivi, et « c’est réparé ». Répondre « Stop » arrête tout. Nombre de places : les discussions gratuites qui restent sur les 3 de Green API (chaque numéro réglé dans Render en prend une), ou le nombre écrit dans `WHATSAPP_JURY_MAX` (offre payante). Une place est prise dès le premier message et n’est pas rendue par « Stop » ; tout repart à zéro avec « Remettre la démo à zéro » ou au réveil du site. Les numéros ne s’affichent nulle part et sont effacés à la fermeture de la salle (au plus tard une heure après la fin d’une salle oubliée). Un numéro ivoirien enregistré dans WhatsApp à l’ancien format (8 chiffres) est reconnu tout seul.

**Le client relie son WhatsApp** (« Mon compte », Green API avec son `GREENAPI_WEBHOOK_TOKEN`) : le client touche « Relier mon WhatsApp », envoie à Guardian le message tout prêt avec son code, puis confirme dans l’application le numéro qui a écrit (« 07 •• •• •• 56 : est-ce bien le vôtre ? »). Guardian n’écrit qu’après cette confirmation. Pour garder les 3 discussions gratuites au jury, seul un numéro qui a déjà sa discussion (réglé dans `WHATSAPP_CLIENTS` ou `WHATSAPP_NUMEROS`, ou inscrit au jury) peut être relié. Pour laisser des places aux nouveaux numéros des clients (offre payante), réglez `WHATSAPP_COMPTE_MAX` (une place par compte). « Stop » sur WhatsApp arrête aussi les alertes client d’un numéro réglé dans l’hébergeur, jusqu’à ce que le client le relie de nouveau.

**Notes vocales (facultatif)** : créez un compte gratuit sur **console.groq.com** (sans carte), puis une clé API, et ajoutez-la dans Render sous `GROQ_API_KEY`. Guardian transcrit alors chaque note vocale, répète ce qu’il a compris (« Vous avez dit : … ») et répond. Le son n’est jamais enregistré. Sans cette clé, Guardian demande gentiment d’écrire.

Un numéro qui n’est pas relié ne reçoit aucune réponse : une personne qui écrit par erreur au numéro de Guardian ne reçoit jamais de message du robot, et ne prend pas de place gratuite. Si Guardian ne répond pas à « Bonjour » depuis votre téléphone, c’est que ce numéro n’est pas reconnu : vérifiez qu’il est dans `WHATSAPP_CLIENTS` (ou sous un quartier dans `WHATSAPP_NUMEROS`), écrit comme dans **Chats** sur la page de l’instance Green API. Un message resté plus de 10 minutes en attente (site endormi) ne reçoit pas de réponse.

**Le journal du serveur explique chaque silence.** Sur Render, onglet **Logs**, chaque message reçu laisse une ligne qui commence par « WhatsApp : » (le numéro n’y est jamais écrit en entier : ses deux derniers chiffres et son nombre de chiffres) :

- « Guardian a répondu » : tout marche, la réponse est partie vers Green API.
- « ce numéro n’est relié à aucun compte » : la ligne donne aussi les numéros reliés dans `WHATSAPP_CLIENTS`. Si le nombre de chiffres diffère (11 pour l’ancien format 225 + 8 chiffres, 13 pour le nouveau 225 + 10 chiffres), écrivez le numéro comme Green API.
- « message refusé, le mot secret… » : le « Webhook authorization header » de l’instance Green API n’est pas le même que `GREENAPI_WEBHOOK_TOKEN`.
- « plus de 10 minutes après son envoi » : le site dormait, écrivez de nouveau.
- Aucune ligne « WhatsApp : » après votre message : Green API n’appelle pas le site. Vérifiez « Webhook URL » (`…/api/whatsapp/entrant`) et « Receive webhooks on incoming messages and files » dans les réglages de l’instance.

**Rien n’arrive sur WhatsApp ?** L’offre gratuite « Developer » de Green API permet d’écrire à **3 discussions par mois** ; elle repart à zéro le 1er de chaque mois, et les 3 premiers numéros du mois prennent les places. Quand elles sont prises, Green API refuse les autres numéros (erreur 466, « The tariff quota has been exceeded » si vous essayez « Send text » dans la console). La Régie affiche alors « WhatsApp en pause jusqu’au 1er du mois », la carte « Messages WhatsApp » de la page Superviseur le dit, et le formulaire du jury ne propose plus de numéro. Pour garder les places à la démonstration : une puce réservée à Guardian (jamais un numéro personnel, sans contacts ni groupes), et, dès le 1er du mois ou dès qu’une nouvelle instance est reliée, écrivez « Bonjour » à Guardian depuis votre téléphone relié dans `WHATSAPP_CLIENTS` : sa réponse prend la première place. « Remettre la démo à zéro » garde l’état « en pause » ; sur Render gratuit, la base repart de zéro à chaque réveil, et la pause réapparaît au premier message refusé. 

## Rapport du matin par mail (facultatif, gratuit, sans carte bancaire)

Chaque matin à 7 h (heure d'Abidjan), Guardian envoie **un seul mail** à la Direction : le point des dernières 24 heures en 5 lignes (pannes, foyers coupés, appels évités, interventions, ce qui attend une décision) et les **clients à garder** (agent anti-départ : raison et geste proposé ; un conseiller décide, Guardian ne contacte personne seul). Le même rapport est visible dans le **Superviseur**, onglet Réseau, avec un bouton **« Envoyer maintenant »** pour la démo.

Render gratuit bloque l'envoi par Gmail (SMTP). Guardian passe donc par l'API web d'un service de mail gratuit :

**Le plus simple : Resend** (3 000 mails par mois, sans carte, vers votre propre adresse)
1. Allez sur resend.com, cliquez **Sign up** et créez le compte **avec votre adresse Gmail**.
2. Menu **API Keys** → **Create API Key** → nom `fibre-guardian` → **Add**. Copiez la clé (elle commence par `re_`). Ne la collez nulle part ailleurs que dans Render.
3. Dans Render : votre service → **Environment** → **Add Environment Variable**, et ajoutez :
   - `RESEND_API_KEY` = la clé copiée ;
   - `RAPPORT_MAIL_A` = votre adresse Gmail (la même que le compte Resend).
4. **Save Changes**. Render redémarre. Dans **Logs**, vous devez lire « Rapport du matin : un mail chaque jour à 07 h 00 … par Resend ».
5. Ouvrez le Superviseur (compte Direction) → bloc « Rapport du matin » → **Envoyer maintenant**. Le mail arrive en moins d'une minute (regardez aussi dans « Spam » la première fois).

Sans nom de domaine, Resend n'envoie qu'à l'adresse du compte. Pour plusieurs destinataires (jurés, directeur) :

**Brevo** (300 mails par jour, sans carte, vers n'importe quelle adresse)
1. brevo.com → **Sign up free**, puis confirmez votre adresse.
2. **Expéditeurs** (Senders) → **Ajouter un expéditeur** avec votre Gmail : Brevo envoie un code pour la vérifier.
3. **SMTP & API** → onglet **Clés API** → **Générer une nouvelle clé API**. Copiez-la (elle commence par `xkeysib-`).
4. Dans Render : `BREVO_API_KEY` = la clé, `RAPPORT_MAIL_DE` = votre Gmail vérifié, `RAPPORT_MAIL_A` = les adresses séparées par des virgules (10 au plus).

Réglages facultatifs : `RAPPORT_HEURE` (par défaut `7:00`, par exemple `6:30`) ; `RAPPORT_MAIL=0` arrête l'envoi. Si les deux clés sont présentes, Brevo est utilisé. Un envoi automatique par jour au plus, dans les 3 heures après l'heure prévue (trois essais en cas d'échec) ; le bouton « Envoyer maintenant » est limité à 6 envois par heure.

## Tester une vraie connexion (aucun réglage)

- Dans l'application client, le bouton « Tester ma connexion » ouvre `/codex/test.html` avec un lien personnel valable 30 minutes.
- Sur WhatsApp, le bouton « Tester ma connexion » (ou le message « je veux tester ma connexion ») envoie le même lien. Le résultat revient dans la conversation WhatsApp.
- La mesure est réelle : l'appareil envoie 5 sondes au serveur, puis télécharge 2 Mo, et 6 Mo de plus si la ligne est rapide. Elle passe par le réseau de l'appareil (Wi-Fi de la box, partage de connexion ou données mobiles) jusqu'au serveur de Guardian.
- Le serveur gratuit de Render est loin d'Abidjan : le débit affiché peut être plus bas que celui de la fibre.
- Une photo de la box envoyée sur WhatsApp est lue par Guardian, comme « Photo de ma box » dans l'application. Il faut pour cela que ANTHROPIC_API_KEY soit réglée.
- Copie du Wi-Fi : dès que la page s'ouvre, Guardian enregistre 20 secondes de mesures (temps de réponse, débit, stabilité). Avec un PC Windows branché (« Brancher ce PC »), la copie prend aussi le nom du Wi-Fi, son signal et les appareils vus sur le réseau local. Jamais de mot de passe, ni nom d'appareil, ni adresse MAC complète. 5 copies au plus par lien, gardées 7 jours (et effacées à chaque réveil du serveur gratuit).
- Le bouton « Démo » de la page rejoue une panne sur la copie : le vrai Wi-Fi n'est jamais touché. L'équipe Moov retrouve les copies dans son espace, rubrique « Copies Wi-Fi » (`?portal=moov&section=copies`), et peut y rejouer une panne.
- Le fichier PC fait le tour du réseau local toutes les 20 secondes : une petite sonde vers chaque adresse, puis la liste des voisins de Windows. Le fabricant d'un appareil est demandé au service gratuit macvendors.com avec les 3 premiers octets de son adresse seulement. Un téléphone en veille peut ne pas répondre quelques minutes.

## Étape 7 : l'application Android (fichier APK)

Le concours demande une application qui fonctionne sur Android. Fibre Guardian en devient une grâce à PWABuilder, un service gratuit de Microsoft qui emballe le site en vraie application Android. Il faut que le site soit déjà en ligne (étapes 1 à 6).

1. Allez sur **pwabuilder.com**, collez l'adresse publique suivie de `/codex/` (par exemple `https://fibre-guardian-production.up.railway.app/codex/`), puis cliquez sur **Start**.
2. PWABuilder affiche une note : l'icône, les captures d'écran et le mode hors ligne sont déjà prêts.
3. Cliquez sur **Package for stores**, puis sur **Android** et **Generate Package**. Dans les options :
   - **Package ID** : `ci.fibreguardian.app`
   - **App name** : `Fibre Guardian`
   - **Signing key** : laissez **Create new** (PWABuilder crée la clé de signature).
4. Téléchargez le fichier zip. Il contient l'application (`.apk`), la version pour le Play Store (`.aab`), la clé de signature (`signing.keystore` et `signing-key-info.txt`) et un fichier `assetlinks.json`.
5. **Rangez la clé de signature en lieu sûr** (clé USB, coffre de mots de passe). Elle ne va jamais sur GitHub. Sans elle, vous ne pourrez plus mettre l'application à jour.
6. Ouvrez `assetlinks.json` avec le Bloc-notes. Copiez la longue empreinte entre guillemets après `sha256_cert_fingerprints` (elle ressemble à `AB:12:CD:…`).
7. Dans Railway, onglet **Variables**, ajoutez :
   - `GUARDIAN_ANDROID_PACKAGE` = `ci.fibreguardian.app`
   - `GUARDIAN_ANDROID_SHA256` = l'empreinte copiée

   Puis cliquez sur **Redeploy**. Vérifiez que `https://votre-adresse/.well-known/assetlinks.json` affiche le nom du paquet. C'est ce qui permet à l'application de s'ouvrir en plein écran, sans barre d'adresse.
8. Envoyez le fichier `.apk` sur un téléphone Android (câble, WhatsApp, Drive), ouvrez-le et acceptez « Installer des applications inconnues ». L'icône Fibre Guardian apparaît avec les autres applications.

Pour le dépôt du concours, joignez le fichier `.apk`. Le fichier `.aab` ne sert que pour une publication sur le Play Store.

## Installer l'application sur un téléphone

Fibre Guardian est une application web installable :

- **Android (Chrome)** : ouvrez l'adresse, puis menu **⋮**, puis **Installer l'application** (ou **Ajouter à l'écran d'accueil**).
- **iPhone (Safari)** : ouvrez l'adresse, touchez le bouton **Partager**, puis **Sur l'écran d'accueil**.
- **Ordinateur (Edge ou Chrome)** : cliquez sur l'icône d'installation à droite de la barre d'adresse.

Sans réseau, l'application ouvre un écran « Vous êtes hors ligne » avec quelques conseils, au lieu d'une page d'erreur du navigateur.

## Remettre la démo à zéro

- **Le plus simple** : connecté en « Direction technique », ouvrez le badge **Démo**, puis **Réinitialiser la démo**.
- **Tout effacer** : dans Railway, supprimez le volume puis recréez-le sur `/data` (étape 3) et relancez. La démo se remplit de nouveau.

## Mettre à jour

Chaque fusion sur la branche `main` de GitHub relance automatiquement la publication sur Railway. Les données du volume sont conservées.

## Le jour du jury sur Render gratuit (sans carte bancaire)

L'offre gratuite de Render a deux limites connues : le site **s'endort après 15 minutes sans visite** (le réveil prend environ une minute) et **les données repartent de zéro** à chaque réveil ou mise à jour. La démo est faite pour ça : au démarrage, les comptes de démonstration se recréent tout seuls.

1. **Garder le site éveillé, gratuitement** : c'est automatique. Sur Render, le serveur ouvre lui-même son adresse publique (`/api/health`) toutes les 10 minutes (`codex/garder-eveille.cjs`), donc il ne s'endort plus et Guardian répond tout de suite sur WhatsApp. Les Logs Render affichent au démarrage « Toujours éveillé : visite de … ». Pour l'arrêter : variable `GUARDIAN_KEEPALIVE=0`. Il faut seulement un premier réveil après chaque mise en veille ancienne (une visite du site suffit). Un seul site allumé en permanence tient dans les 750 heures gratuites du mois.
2. **Ne fusionnez rien le jour du jury** : chaque fusion redéploie le site et efface les données.
3. **Avant de passer** : ouvrez la régie (`?section=regie`), touchez « Tout remettre à zéro », **puis** connectez les téléphones (la remise à zéro déconnecte les comptes clients).
4. **Même scène à chaque fois** : la régie rejoue la même coupure à Niangon (étapes 1 à 4, et la variante « Réparation partielle » si elle est disponible). Le **rapport de preuves** de la régie donne les chiffres de la scène jouée : temps de détection, décision, trajet, intervention, retour vérifié, box rétablies, clients prévenus. Ils viennent des événements enregistrés ; les économies en francs de la page Impact restent des estimations.
5. **Plan B** : la même démo tourne sur un ordinateur sans internet (`node codex/serveur-local.cjs`, voir le début de ce guide).

## En cas de problème

| Ce que vous voyez | Ce qu'il faut faire |
|---|---|
| Le déploiement s'arrête avec « GUARDIAN_ORIGIN est requis » ou « doit être une adresse https » | Vérifiez la variable `GUARDIAN_ORIGIN` (étape 5). Elle doit commencer par `https://`. |
| La page affiche « Hôte refusé » | L'adresse dans `GUARDIAN_ORIGIN` ne correspond pas à celle que vous ouvrez. Recopiez-la exactement. |
| Les comptes disparaissent après une mise à jour | Le volume manque ou n'est pas monté sur `/data` (étape 3). |
| Impossible de se connecter en « Direction technique » | Vérifiez `GUARDIAN_DEMO_ADMIN_PASSWORD`. Si la base existait déjà avant que vous ajoutiez cette variable, le mot de passe est celui du fichier `identifiants-demo.txt` du volume : remettez la démo à zéro en supprimant le volume. |
| La console affiche « Guardian : réponses du moteur à règles » alors que la clé est saisie | En local, vérifiez que le fichier s'appelle bien `.env` dans le dossier `codex` et que la ligne commence par `ANTHROPIC_API_KEY=`. Sur Railway, vérifiez le nom de la variable puis relancez. |
| L'application Android affiche une barre d'adresse en haut | `GUARDIAN_ANDROID_SHA256` ne correspond pas à la clé qui a signé l'APK, ou Railway n'a pas été relancé. Recopiez l'empreinte de `assetlinks.json` (étape 7). |
| Trop de tentatives de connexion | C'est la protection contre les abus : 15 essais par minute, et 3 codes SMS par numéro toutes les 10 minutes. Attendez quelques minutes. |

## Autres hébergeurs possibles

L'image `codex/Dockerfile` fonctionne chez tout hébergeur qui accepte Docker et un disque permanent. Il faut seulement fournir les mêmes variables et un disque monté sur `/data` (ou indiquer son chemin dans `GUARDIAN_DATA_DIR`).

- **Render** : il faut un service payant avec « Persistent Disk », car l'offre gratuite efface le disque et met l'application en veille.
- **Fly.io** : fonctionne avec un « volume », mais la configuration se fait en ligne de commande.

## Pour un informaticien : réglages complets

| Variable | Rôle | Par défaut |
|---|---|---|
| `PORT` | Port d'écoute (donné par l'hébergeur) | `8080` dans l'image, `8186` en local |
| `GUARDIAN_PROXY` | `1` : derrière un proxy HTTPS (cookies `Secure`, HSTS, redirection HTTP→HTTPS, adresse du visiteur lue dans `X-Real-IP` ou `X-Forwarded-For`) | `1` dans l'image |
| `GUARDIAN_ORIGIN` | Adresse publique `https://…`, seule adresse acceptée | aucune |
| `GUARDIAN_DATA_DIR` | Dossier de la base SQLite et de `identifiants-demo.txt` | `/data` dans l'image, sinon `RAILWAY_VOLUME_MOUNT_PATH`, sinon `codex/.local` |
| `GUARDIAN_DB` | Chemin complet du fichier de base (prioritaire sur le dossier) | `<dossier>/pilot.sqlite` |
| `GUARDIAN_HOST` | Adresse d'écoute | `0.0.0.0` avec le proxy, `127.0.0.1` sinon |
| `GUARDIAN_SEED_DEMO` | `0` pour ne pas remplir la démo au premier démarrage | rempli |
| `GUARDIAN_LIVE_TELEMETRY` | `0` pour couper le rafraîchissement automatique des mesures simulées | actif |
| `GUARDIAN_DEMO_*_PASSWORD` | Mots de passe des comptes de démo | voir `codex/README.md` |
| `ANTHROPIC_API_KEY` | Clé API Anthropic : Guardian reformule ses réponses avec Claude (appel HTTP direct, sans dépendance npm) | aucune (règles seules) |
| `ANTHROPIC_MODEL` | Modèle utilisé | `claude-opus-5-5` |
| `GUARDIAN_AI` | `0` pour couper Claude même si la clé est présente | actif si clé |
| `GUARDIAN_AI_TIMEOUT_MS` | Délai maximal d'attente de Claude avant la réponse habituelle | `8000` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Vrais WhatsApp par le bac à sable Twilio (`whatsapp.cjs`) | aucun (messages affichés seulement) |
| `TWILIO_WHATSAPP_FROM` | Numéro d'envoi Twilio | `whatsapp:+14155238886` |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_API_VERSION` | Vrais WhatsApp par l'API WhatsApp Cloud de Meta (si Twilio n'est pas réglé) | aucun, `v23.0` |
| `WHATSAPP_NUMEROS` | Destinataires : `commune, quartier ou code=numéro`, `equipe=numéro`, `technicien=numéro`, séparés par des virgules | aucun |
| `WHATSAPP_CLIENTS` | Numéros reliés à un compte : `numéro=e-mail`. Un compte client reçoit les pannes de son quartier ; un compte de l’équipe Moov reçoit l’alerte de l’équipe (avec Green API et son webhook, il peut aussi répondre « Valider ») | aucun |
| `WHATSAPP_JURY_MAX` | Places WhatsApp pour le jury (Green API seulement, 20 au plus) | les discussions gratuites restantes sur 3 |
| `WHATSAPP_COMPTE_MAX` | Nouveaux numéros que les clients peuvent relier eux-mêmes dans « Mon compte », pris sur les places du jury (Green API seulement, 20 au plus, une place par compte) | `0` (seuls les numéros déjà inscrits) |
| `GUARDIAN_RESEAU_CLE`, `GUARDIAN_CLIENTS_CLE`, `GUARDIAN_USSD_CLE` | Clés (32 caractères ou plus) des prises vers le vrai réseau Moov : états des box, fichier clients, passerelle USSD. Voir [BRANCHEMENTS.md](BRANCHEMENTS.md) | aucune (prises fermées, simulateur) |
| `GUARDIAN_SMS_URL`, `GUARDIAN_SMS_CLE`, `GUARDIAN_SMS_EXPEDITEUR` | Passerelle SMS de Moov (https) pour les SMS du menu USSD | aucune, `Moov` |
| `GUARDIAN_ANDROID_PACKAGE` | Nom du paquet de l'application Android, publié dans `/.well-known/assetlinks.json` | aucun |
| `GUARDIAN_ANDROID_SHA256` | Empreinte(s) SHA-256 de la clé de signature Android, séparées par des virgules | aucune |
| `GUARDIAN_TLS_KEY`, `GUARDIAN_TLS_CERT` | HTTPS géré par l'application elle-même (sans proxy) | aucun |

Essai local avec les réglages de l'image, sans Docker (macOS ou Linux) : `PORT=3000 GUARDIAN_DATA_DIR=/tmp/guardian node codex/serveur-local.cjs`, puis ouvrez http://127.0.0.1:3000/.

## Alertes sur le téléphone, application fermée

1. Sur Render, onglet **Environment**, **Add Environment Variable** : nom `VAPID_PRIVATE_KEY`, puis le bouton **Generate** pour la valeur. Enregistrez (Render redéploie).
2. Sur Android (Chrome) ou sur ordinateur : ouvrez l'application, **Mon compte** › **Alertes sur ce téléphone** › **Activer**, puis **Autoriser**.
3. Sur iPhone (iOS 16.4 ou plus récent) : Safari ne le permet qu'à l'application posée sur l'écran d'accueil. Dans Safari, touchez **Partager**, puis **Sur l'écran d'accueil**. Ouvrez Fibre Guardian depuis cette icône, connectez-vous, puis **Mon compte** › **Activer**.
4. Le téléphone reçoit tout de suite « Alertes activées ». Ensuite : pannes du quartier, technicien en route, « Mes messages » (client) ; missions (technicien). Rien n'arrive sur le téléphone tant que l'application est ouverte devant vous (elle affiche déjà l'alerte). Se déconnecter arrête les alertes sur ce téléphone.

Le texte est chiffré pour le seul téléphone (Apple, Google ou Mozilla ne le lisent pas) et le serveur n'écrit qu'à leurs services de notification. Un redémarrage de Render oublie les téléphones inscrits : chacun se réinscrit tout seul à la prochaine ouverture de l'application.
