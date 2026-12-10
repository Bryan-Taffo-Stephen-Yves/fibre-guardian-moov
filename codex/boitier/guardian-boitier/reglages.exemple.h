// Réglages du boîtier Guardian.
// 1. Copiez ce fichier et renommez la copie « reglages.h » (dans le même dossier).
// 2. Remplissez les 4 lignes ci-dessous. reglages.h n'est jamais envoyé dans git : vos mots de passe restent chez vous.
#pragma once

// Nom et mot de passe du Wi-Fi de la box (attention aux majuscules). Wi-Fi 2,4 GHz seulement : l'ESP32 ne voit pas le 5 GHz.
#define WIFI_NOM          "NOM_DU_WIFI"
#define WIFI_MOT_DE_PASSE "MOT_DE_PASSE_DU_WIFI"

// Adresse du serveur Guardian, sans « / » à la fin.
#define SERVEUR "https://fibre-guardian-moov.onrender.com"

// Jeton du boîtier : le même que dans la variable GUARDIAN_BOITIERS de Render (après les deux-points).
#define JETON "COLLER_ICI_LE_JETON"

// Volume du haut-parleur, de 0 (muet) à 30 (le plus fort).
#define VOLUME 25

// LED RGB vendue seule : 0 si « cathode commune » (longue patte sur GND, cas le plus courant), 1 si « anode commune » (longue patte sur 3V3).
#define LED_ANODE_COMMUNE 0
