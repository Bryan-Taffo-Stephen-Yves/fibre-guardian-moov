# Boîtier Guardian : le guide pas à pas

Un petit objet branché sur la prise et relié au Wi-Fi de la box. Il s'allume en **vert**, **orange** ou **rouge**, il **bipe** et il **parle** :
« Attention : incident sur la fibre à Yopougon. Moov est déjà prévenu, pas besoin d'appeler. »

Aucune soudure. Compter environ 15 000 F de pièces et une après-midi.

---

## 1. Comment ça marche (en 4 phrases)

1. Le boîtier contient un **ESP32**, un mini-ordinateur avec le Wi-Fi. Il se connecte au Wi-Fi de la box, comme un téléphone.
2. Toutes les 5 secondes, il demande au serveur Guardian : « Comment va la fibre de ce client ? ». Le serveur répond avec ce que l'application sait déjà : panne dans le quartier, lenteur, trop d'appareils, technicien en route, ligne suspendue…
3. Il comprend aussi **tout seul** deux pannes, même sans serveur :
   - le Wi-Fi de la box a disparu → **box éteinte, peut-être une coupure de courant** ;
   - le Wi-Fi est là mais internet ne répond plus → **fibre coupée**.
4. Les phrases sont des fichiers MP3 rangés sur une carte microSD. Le **lecteur MP3** (DFPlayer) les joue dans le haut-parleur : la voix marche **même quand internet est coupé**.

Bonus : si la personne a allumé « Me prévenir sur WhatsApp » dans l'application, un boîtier qui se tait depuis une minute fait ouvrir le dossier à Guardian, exactement comme le PC surveillé.

```
 Prise ─ chargeur USB 5 V ─► [Boîtier Guardian] ~~~ Wi-Fi ~~~► [Box Moov] ─ fibre ─► Internet ─► Serveur Guardian
                                                                                                    ▲
                                                                                Régie / Centre Moov ┘
```

---

## 2. La liste d'achat

| # | Pièce | Prix indicatif |
|---|-------|----------------|
| 1 | Carte **ESP32 DevKit V1** (ESP32-WROOM-32), broches déjà soudées | ~5 000 F |
| 2 | Module lecteur MP3 **DFPlayer Mini** | ~2 000 F |
| 3 | Carte **microSD** 1 à 8 Go | ~2 000 F |
| 4 | **Haut-parleur** 3 W, 4 ou 8 ohms (Ø 40-50 mm) | ~1 000 F |
| 5 | Module **LED RGB KY-016**, ou une **LED RGB seule** + 3 résistances 220 Ω | 75 à 500 F |
| 6 | Module **buzzer ACTIF KY-012** | ~500 F |
| 7 | 1 **résistance 1 kΩ** | ~50 F |
| 8 | **Plaque d'essai** (breadboard) 830 trous | ~1 500 F |
| 9 | **Fils Dupont** mâle-mâle et mâle-femelle | ~1 500 F |
| 10 | Câble USB **qui transfère les données** (pas seulement la charge) | ~1 000 F |
| 11 | Chargeur de téléphone USB 5 V | 0 à 2 000 F |

Chez Centronik (centronik.ci, vérifié le 10/12/2026) : ESP32 CIT-009 5 000 F, DFPlayer CIT-114 1 500 F, buzzer actif CIT-111 500 F, LED RGB 75 F, breadboard 830 CIT-001 1 700 F, fils mâle-mâle CIT-068 et mâle-femelle CIT-067 1 500 F chacun. Pas chez eux : haut-parleur, microSD, câble USB.

Où : Centronik (Yopougon Kouté, 05 75 42 92 65), Helectro (Bingerville, 05 86 41 45 45), vendeurs d'Adjamé, Jumia (paiement à la livraison).

---

## 3. Installer le logiciel sur le PC (Windows, une seule fois)

1. Télécharger **Arduino IDE 2** sur arduino.cc/en/software, puis l'installer (Suivant, Suivant…).
2. Ouvrir Arduino IDE → **Fichier > Préférences** → dans « URL de gestionnaire de cartes supplémentaires », coller :
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
3. **Outils > Carte > Gestionnaire de carte** → chercher **esp32** (par Espressif) → Installer.
4. **Outils > Gérer les bibliothèques** → installer **DFRobotDFPlayerMini** puis **ArduinoJson**.
5. Brancher l'ESP32 au PC avec le câble USB. Dans **Outils > Port**, un « COM3 » (ou COM4, COM5…) doit apparaître.
   - Rien n'apparaît ? Il manque le pilote USB. Regarder la petite puce près de la prise USB de la carte :
     « CH340 » → installer le pilote CH340 (site wch-ic.com) ; « CP2102 » → pilote CP210x (site silabs.com). Puis débrancher et rebrancher.
   - Toujours rien ? Le câble ne fait que charger : en prendre un autre.

---

## 4. Préparer la carte microSD

1. Mettre la microSD dans le PC (adaptateur ou lecteur de cartes).
2. La formater en **FAT32** (clic droit > Formater).
3. Copier le dossier **`mp3`** qui se trouve dans `codex/boitier/carte-sd/` **à la racine** de la carte. On doit voir `E:\mp3\0001.mp3`, `E:\mp3\0002.mp3`…
4. Mettre la carte dans la fente du DFPlayer.

---

## 5. Les branchements (USB débranché !)

Voir l'image **`schema-branchements.svg`**. Piquer l'ESP32 à cheval sur la rainure du milieu de la plaque d'essai, le DFPlayer à côté.

| Depuis | Vers | Fil conseillé |
|--------|------|---------------|
| ESP32 **VIN** | DFPlayer **VCC** | rouge |
| ESP32 **GND** | DFPlayer **GND** | noir |
| ESP32 **D17** (TX2) | résistance 1 kΩ → DFPlayer **RX** | jaune |
| ESP32 **D16** (RX2) | DFPlayer **TX** | vert |
| DFPlayer **SPK1** et **SPK2** | les 2 fils du haut-parleur | torsader sur un fil Dupont + scotch |
| ESP32 **D25 / D26 / D27** | LED **R / G / B** | rouge / vert / bleu |
| LED **–** | GND | noir |

**LED RGB vendue seule (4 pattes)** : la plus longue patte est la commune. Piquer la LED sur la plaque, mettre **une résistance 220 Ω** entre chaque patte de couleur (rouge, vert, bleu) et D25 / D26 / D27. La longue patte va sur **GND** (cathode commune, le cas le plus courant). Si le vendeur dit « anode commune », la longue patte va sur **3V3** et on met `LED_ANODE_COMMUNE 1` dans `reglages.h`.

| ESP32 **D23** | buzzer **S** | orange |
| ESP32 **3V3** | buzzer **+** (milieu) | rouge |
| buzzer **–** | GND | noir |

Astuce : tous les GND vont sur la ligne bleue « – » de la plaque d'essai, puis un seul fil de cette ligne vers un GND de l'ESP32.

**Et si un jour il faut souder ?** (par exemple pour un boîtier définitif) On chauffe en même temps la broche et le fil avec le fer (≈ 350 °C) pendant 2 secondes, puis on apporte l'étain qui fond et coule tout seul. On retire l'étain, puis le fer. Une bonne soudure est brillante et en forme de petit cône. Toujours sur un support, jamais en tenant la pièce avec les doigts.

---

## 6. Le jeton du boîtier (à faire une fois, sur Render)

Le jeton est le « mot de passe » du boîtier. Il dit au serveur à quel client il appartient.

1. Sur le PC, ouvrir **PowerShell** et taper : `[guid]::NewGuid().ToString('N')` → on obtient 32 lettres et chiffres. C'est le jeton.
2. Sur **Render** → service Fibre Guardian → **Environment** → ajouter la variable :
   `GUARDIAN_BOITIERS` = `awa.kone@demo.fibre-guardian.ci:LE_JETON`
   (email du compte client, deux-points, jeton). Plusieurs boîtiers : les séparer par une virgule.
3. Enregistrer : Render redémarre tout seul.

Le jeton ne va **jamais** dans git ni dans une capture.

---

## 7. Mettre le programme dans l'ESP32

1. Ouvrir le dossier `codex/boitier/guardian-boitier/`.
2. Copier `reglages.exemple.h` et renommer la copie **`reglages.h`**. L'ouvrir avec le Bloc-notes et remplir :
   - `WIFI_NOM` et `WIFI_MOT_DE_PASSE` : le Wi-Fi de la box (**2,4 GHz** : l'ESP32 ne voit pas le 5 GHz) ;
   - `SERVEUR` : laisser `https://fibre-guardian-moov.onrender.com` ;
   - `JETON` : le jeton de l'étape 6.
3. Dans Arduino IDE : **Fichier > Ouvrir** → `guardian-boitier.ino`.
4. **Outils > Carte > esp32 > ESP32 Dev Module**, et **Outils > Port** → le COM de l'étape 3.
5. Cliquer sur la **flèche →** (Téléverser). Si le message « Connecting…… » reste bloqué, **maintenir le bouton BOOT** de la carte jusqu'à ce que le pourcentage démarre.
6. **Outils > Moniteur série** (115200 bauds) : on lit ce que fait le boîtier (« Wi-Fi connecté », « ok (vert) »…).

---

## 8. Essayer

| On fait… | Le boîtier… |
|----------|-------------|
| On le branche | bip, « Bonjour, je suis le boîtier Guardian… », lumière bleue puis **verte** |
| Bouton **BOOT** | répète la dernière phrase |
| Régie → Simulations → « Panne » ou « Câble volé » à Yopougon | **rouge**, 3 bips, « incident sur la fibre à Yopougon » |
| Le technicien part | **orange**, « le technicien est en route » |
| Réparé | **vert**, « internet est revenu » |
| Régie → « Plusieurs personnes sur votre Wi-Fi » | **orange**, « beaucoup d'appareils » |
| On **débranche la box** | après 20 s, **rouge** : « je ne vois plus le Wi-Fi de votre box… coupure de courant » |
| On coupe l'internet de la box (câble fibre, ou partage iPhone) | après 15 s, **rouge** : « internet est coupé chez vous » |

Lumière **violette** = jeton refusé : vérifier `reglages.h` et la variable Render.
Rien ne parle ? Vérifier la carte microSD (dossier `mp3` à la racine), les fils TX/RX (pas inversés) et le volume (`VOLUME` dans `reglages.h`).

Render s'endort après 15 minutes : la première réponse peut prendre une minute. Pendant ce temps, le boîtier garde sa dernière couleur.

---

## 9. Sans matériel : un vieux téléphone devient l'alarme (et plan B le jour J)

Pas encore les pièces, ou le boîtier lâche le jour J ? Un vieux téléphone fait la même chose : lumière, bips, voix, et il crie toutes les minutes tant que personne ne touche « J'ai compris ».

1. Brancher le vieux téléphone au chargeur, le connecter au **Wi-Fi de la box** (pas aux données mobiles : sinon il ne verra pas la fibre tomber).
2. Ouvrir **https://fibre-guardian-moov.onrender.com/codex/boitier/** dans Chrome (Android) ou Safari (iPhone).
3. Le relier au client, au choix :
   - se connecter d'abord dans Fibre Guardian avec le compte du client (par exemple Awa), puis rouvrir la page (valable 8 heures, parfait pour une démo) ;
   - ou, pour un téléphone qui reste posé des jours : ouvrir l'adresse avec le jeton du boîtier à la fin, `…/codex/boitier/#jeton=LE_JETON` (le téléphone le garde, l'adresse l'efface aussitôt).
4. **Ajouter à l'écran d'accueil** (Chrome : menu ⋮ > Ajouter à l'écran d'accueil ; iPhone : bouton Partager > Sur l'écran d'accueil), puis l'ouvrir depuis cette icône « Alarme Guardian » : plein écran, sans barre d'adresse.
5. Toucher **Démarrer l'alarme** (le téléphone autorise alors le son et garde l'écran allumé). Monter le volume au maximum. Sur iPhone, couper le mode silencieux.

Ce qu'il fait : il suit la Régie en direct comme le boîtier, et il comprend tout seul la fibre coupée (plus aucune réponse pendant 10 secondes environ).
**Le laisser branché sur son chargeur, posé près de la box.** L'écran reste allumé tout seul tant que la page est ouverte (sur un iPhone plus ancien qu'iOS 16.4 : Réglages > Luminosité > Verrouillage automatique : Jamais).

**Si l'écran s'éteint quand même** (page fermée, téléphone redémarré) : la page ne peut plus crier, mais le téléphone peut encore **sonner avec une notification**. À faire une fois sur ce même téléphone :
1. ouvrir Fibre Guardian (sur iPhone : depuis l'icône ajoutée à l'écran d'accueil, iOS 16.4 ou plus) avec le compte du client ;
2. **Mon compte > Alertes sur ce téléphone > Activer**, puis accepter les notifications ;
3. dans les réglages du téléphone, laisser le son des notifications de Fibre Guardian (et le mode Ne pas déranger coupé).
Ainsi : écran allumé → l'alarme crie ; écran éteint → la notification sonne quand même.

## 10. Pour aller plus loin (après le concours)

- Une vraie boîte : imprimée en 3D, ou une petite boîte de dérivation électrique percée pour la lumière et le haut-parleur.
- Un anneau de LED à la place de la LED simple.
- Vérifier le certificat du serveur (aujourd'hui le boîtier l'accepte sans vérifier : son jeton ne permet que de lire l'état d'un client).
- Changer les phrases : modifier `phrases.json`, lancer `node codex/boitier/fabriquer-sons.cjs`, recopier le dossier `mp3` sur la carte.
