// ============================================================================
//  Boîtier Guardian — Fibre Guardian (Moov Africa Côte d'Ivoire)
//  Carte : ESP32 DevKit (ESP32-WROOM-32). Logiciel : Arduino IDE 2, carte « ESP32 Dev Module ».
//  Bibliothèques (Outils > Gérer les bibliothèques) : « DFRobotDFPlayerMini » et « ArduinoJson ».
//
//  Ce que fait le boîtier :
//   - il se connecte au Wi-Fi de la box, comme un téléphone ;
//   - toutes les 5 secondes, il demande au serveur Guardian l'état de la fibre du client ;
//   - il allume sa lumière (vert, orange, rouge), bipe, et dit la phrase enregistrée sur la carte microSD ;
//   - il comprend aussi tout seul deux pannes, sans serveur :
//       * le Wi-Fi de la box a disparu  → box éteinte (coupure de courant ?) ;
//       * le Wi-Fi est là mais internet ne répond plus → fibre coupée.
//   - le bouton BOOT de la carte fait répéter la dernière phrase.
//
//  Les réglages (nom du Wi-Fi, mot de passe, adresse du serveur, jeton) sont dans reglages.h,
//  à créer en copiant reglages.exemple.h. Ce fichier n'est jamais envoyé dans git.
// ============================================================================
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DFRobotDFPlayerMini.h>
#include "reglages.h"

// ---- Branchements (voir le schéma du guide) ----
const int PIN_ROUGE = 25, PIN_VERT = 26, PIN_BLEU = 27;   // LED RGB : module KY-016, ou LED seule avec une résistance 220 Ω sur chaque couleur
const int PIN_BUZZER = 23;                                 // module buzzer actif KY-012
const int PIN_BOUTON = 0;                                  // bouton BOOT déjà soudé sur la carte
const int PIN_MP3_RX = 16, PIN_MP3_TX = 17;                // DFPlayer : TX → 16 ; 17 → résistance 1 kΩ → RX

// ---- Numéros des phrases (codex/boitier/phrases.json, fichiers mp3/0001.mp3…) ----
const int SON_BONJOUR = 1, SON_OK = 2, SON_RETOUR = 3, SON_FIBRE_COUPEE = 4, SON_COURANT = 5, SON_TEST = 23;

const unsigned long TOUR_MS = 5000;              // une question au serveur toutes les 5 secondes
const unsigned long WIFI_PERDU_MS = 20000;       // 20 s sans Wi-Fi → « box éteinte »
const int ECHECS_INTERNET = 3;                   // 3 essais ratés de suite (≈ 15 s) → « fibre coupée »
const unsigned long RAPPEL_MS = 10UL * 60000;    // une panne rouge est redite toutes les 10 minutes

HardwareSerial lecteurSerie(2);
DFRobotDFPlayerMini lecteur;
bool lecteurPret = false;

String codeActuel = "";      // dernier état annoncé (« ok », « courant », « incident_zone »…)
String couleurActuelle = "";
int sonActuel = 0;
unsigned long annonceA = 0, dernierTour = 0, wifiPerduDepuis = 0;
int echecs = 0;

// ---------------------------------------------------------------- lumière et son
#ifndef LED_ANODE_COMMUNE
#define LED_ANODE_COMMUNE 0   // 1 si la LED est à « anode commune » (sa longue patte va sur 3V3 au lieu de GND)
#endif
void lumiere(int r, int g, int b) {
  if (LED_ANODE_COMMUNE) { r = 255 - r; g = 255 - g; b = 255 - b; }
  analogWrite(PIN_ROUGE, r); analogWrite(PIN_VERT, g); analogWrite(PIN_BLEU, b);
}
void lumiereCouleur(const String& c) {
  if (c == "rouge") lumiere(255, 0, 0);
  else if (c == "orange") lumiere(255, 70, 0);
  else if (c == "vert") lumiere(0, 200, 0);
  else lumiere(0, 0, 180);  // bleu : démarrage, recherche du Wi-Fi
}
void bips(int n) {
  for (int i = 0; i < n; i++) { digitalWrite(PIN_BUZZER, HIGH); delay(160); digitalWrite(PIN_BUZZER, LOW); delay(140); }
}
void parler(int numero) {
  if (!lecteurPret || numero <= 0) return;
  lecteur.playMp3Folder(numero);   // joue /mp3/000N.mp3 de la carte microSD
}

// Annonce un nouvel état : lumière, bips puis voix. Un retour au vert après une panne dit « internet est revenu ».
void annoncer(const String& code, const String& couleur, int son, int nbBips) {
  bool change = code != codeActuel;
  bool rappel = couleur == "rouge" && millis() - annonceA > RAPPEL_MS;
  if (!change && !rappel) return;
  bool etaitEnPanne = codeActuel != "" && codeActuel != "ok";
  Serial.printf("[Guardian] %s (%s), phrase %d\n", code.c_str(), couleur.c_str(), son);
  codeActuel = code; couleurActuelle = couleur; sonActuel = son; annonceA = millis();
  lumiereCouleur(couleur);
  if (code == "ok") { if (etaitEnPanne) { bips(1); parler(SON_RETOUR); } return; }
  bips(nbBips);
  delay(200);
  parler(son);
}

// ---------------------------------------------------------------- réseau
// Internet répond-il ? (petite page de Google qui renvoie « 204 », sans rien télécharger)
bool internetRepond() {
  HTTPClient http;
  http.setTimeout(5000);
  if (!http.begin("http://clients3.google.com/generate_204")) return false;
  int code = http.GET();
  http.end();
  return code == 204;
}

// Demande l'état au serveur Guardian. Renvoie true si la réponse est arrivée et a été comprise.
bool demanderEtat() {
  WiFiClientSecure client;
  // Le jeton ne permet que de lire l'état d'un seul client : on accepte le certificat du serveur sans le vérifier,
  // pour rester simple sur un ESP32. Pour un vrai produit, on y mettrait le certificat racine du serveur.
  client.setInsecure();
  HTTPClient http;
  http.setTimeout(9000);   // Render peut mettre du temps à se réveiller
  if (!http.begin(client, String(SERVEUR) + "/api/boitier/etat")) return false;
  http.addHeader("Authorization", String("Bearer ") + JETON);
  int code = http.GET();
  if (code != 200) {
    Serial.printf("[Guardian] serveur : réponse %d\n", code);
    if (code == 401) { lumiere(180, 0, 180); }   // violet : jeton refusé, voir reglages.h
    http.end();
    return false;
  }
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, http.getString());
  http.end();
  if (err) return false;
  annoncer(doc["code"] | "ok", doc["couleur"] | "vert", doc["son"] | SON_OK, doc["bips"] | 0);
  return true;
}

// ---------------------------------------------------------------- démarrage
void setup() {
  Serial.begin(115200);
  pinMode(PIN_ROUGE, OUTPUT); pinMode(PIN_VERT, OUTPUT); pinMode(PIN_BLEU, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT); digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_BOUTON, INPUT_PULLUP);
  lumiereCouleur("");

  lecteurSerie.begin(9600, SERIAL_8N1, PIN_MP3_RX, PIN_MP3_TX);
  lecteurPret = lecteur.begin(lecteurSerie, true, true);
  if (lecteurPret) { lecteur.volume(VOLUME); delay(300); }
  else Serial.println("[Guardian] lecteur MP3 introuvable : vérifier les fils TX/RX et la carte microSD.");

  bips(1);
  parler(SON_BONJOUR);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_NOM, WIFI_MOT_DE_PASSE);
  Serial.printf("[Guardian] connexion au Wi-Fi « %s »…\n", WIFI_NOM);
  wifiPerduDepuis = millis();
}

// ---------------------------------------------------------------- boucle
void loop() {
  // Bouton BOOT : répète la dernière phrase (ou un essai du son au démarrage).
  if (digitalRead(PIN_BOUTON) == LOW) {
    delay(30);
    if (digitalRead(PIN_BOUTON) == LOW) { bips(1); parler(sonActuel > 0 ? sonActuel : SON_TEST); while (digitalRead(PIN_BOUTON) == LOW) delay(10); }
  }
  if (millis() - dernierTour < TOUR_MS) { delay(20); return; }
  dernierTour = millis();

  // 1. Le Wi-Fi de la box est-il là ?
  if (WiFi.status() != WL_CONNECTED) {
    if (wifiPerduDepuis == 0) wifiPerduDepuis = millis();
    if (millis() - wifiPerduDepuis > WIFI_PERDU_MS) annoncer("courant", "rouge", SON_COURANT, 3);
    if (millis() - wifiPerduDepuis > WIFI_PERDU_MS && (millis() / TOUR_MS) % 6 == 0) WiFi.reconnect();
    return;
  }
  if (wifiPerduDepuis) { Serial.printf("[Guardian] Wi-Fi connecté, adresse %s\n", WiFi.localIP().toString().c_str()); wifiPerduDepuis = 0; }

  // 2. Le serveur Guardian répond : il donne l'état complet (quartier, lenteur, appareils, technicien…).
  if (demanderEtat()) { echecs = 0; return; }

  // 3. Le serveur ne répond pas : internet marche-t-il encore ?
  if (internetRepond()) { echecs = 0; return; }   // internet va bien, le serveur se réveille : on garde l'état
  if (++echecs >= ECHECS_INTERNET) annoncer("fibre_coupee", "rouge", SON_FIBRE_COUPEE, 3);
}
