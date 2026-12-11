'use strict';
// Alarme Guardian : un vieux téléphone posé dans la maison devient le boîtier Guardian.
// Même lumière, mêmes bips et même voix que le boîtier ESP32 (codex/boitier/guardian-boitier/), mêmes fichiers que sa carte
// microSD (carte-sd/mp3/). L'état vient du serveur : avec la session du client (/api/boitier/moi), ou avec le jeton du
// boîtier (#jeton=… dans l'adresse, gardé sur le téléphone) pour un téléphone qui reste allumé des jours.
// Comme le boîtier, le téléphone posé sur le Wi-Fi de la box comprend seul la fibre coupée : plus aucune réponse.
// Une alerte rouge recommence toutes les minutes jusqu'au toucher « J'ai compris ».
(() => {
  const $ = id => document.getElementById(id);
  const page = document.querySelector('.bx-page');
  const TITRES = {
    ok: 'Tout va bien', retour: 'Internet est revenu', fibre_coupee: 'Fibre coupée', courant: 'Box éteinte',
    lente: 'Internet lent', trop_appareils: 'Trop d’appareils', technicien: 'Technicien en route', sature: 'Quartier chargé',
    incident_zone: 'Incident dans le quartier', suspendue: 'Internet suspendu', redemarrage: 'La box redémarre', reparation: 'Réparation en cours'
  };
  const TOUR_MS = 3000, ECHECS = 3, RAPPEL_MS = 60000, SONS = 24;
  let code = '', couleur = 'bleu', son = 0, echecs = 0, dejaJoint = false, enCours = false, pret = false, muet = false, compris = false, dernierCri = 0;
  let ctx = null, lecture = null, verrou = null;

  // Jeton du boîtier : lu une fois dans l'adresse (#jeton=…), gardé sur le téléphone, puis effacé de l'adresse.
  const lu = (location.hash.match(/jeton=([A-Za-z0-9_-]{24,200})/) || [])[1];
  if (lu) { try { localStorage.setItem('guardian-boitier-jeton', lu); } catch {} history.replaceState(null, '', location.pathname); }
  let jeton = null; try { jeton = localStorage.getItem('guardian-boitier-jeton'); } catch {}

  // Les 24 phrases sont chargées d'avance : elles se jouent même quand internet vient de tomber.
  const fichier = n => 'carte-sd/mp3/' + String(n).padStart(4, '0') + '.mp3';
  const voix = {};
  function precharger() { for (let n = 1; n <= SONS; n++) { const a = new Audio(fichier(n)); a.preload = 'auto'; a.load(); voix[n] = a; } }

  // Bips : deux tons comme une alarme pour le rouge, un bip simple pour l'orange.
  function bips(n, sirene) {
    if (!ctx || !n || muet) return Promise.resolve();
    const t0 = ctx.currentTime + 0.05, pas = sirene ? 0.36 : 0.3;
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = sirene ? (i % 2 ? 1320 : 880) : 2300; g.gain.value = 0.22;
      o.connect(g).connect(ctx.destination); o.start(t0 + i * pas); o.stop(t0 + i * pas + (sirene ? 0.3 : 0.16));
    }
    return new Promise(r => setTimeout(r, n * pas * 1000 + 250));
  }
  function parler(n) {
    if (!pret || muet || !n) return;
    if (lecture) { lecture.pause(); lecture.currentTime = 0; }
    lecture = voix[n] || new Audio(fichier(n));
    lecture.currentTime = 0; lecture.volume = 1;
    lecture.play().catch(() => {});
  }
  function vibrer(rouge) { try { navigator.vibrate?.(rouge ? [400, 200, 400, 200, 400] : [200]); } catch {} }
  async function crier() {
    if (!pret) return;
    dernierCri = Date.now();
    vibrer(couleur === 'rouge');
    await bips(couleur === 'rouge' ? 6 : couleur === 'orange' ? 1 : 0, couleur === 'rouge');
    parler(son);
  }

  function montrer(etat, texte) {
    couleur = etat.couleur; page.dataset.couleur = couleur;
    $('bx-titre').textContent = TITRES[etat.code] || 'Alarme Guardian';
    $('bx-phrase').textContent = texte;
    $('bx-compris').hidden = !pret || couleur !== 'rouge' || compris;
    page.dataset.alerte = pret && couleur === 'rouge' && !compris ? 'oui' : 'non';
  }
  // Même règle que le boîtier : on annonce un changement ; un retour au vert après une panne dit « internet est revenu ».
  async function annoncer(etat) {
    if (etat.code === code) {
      // Rouge pas encore vu : on recommence toutes les minutes.
      if (pret && couleur === 'rouge' && !compris && Date.now() - dernierCri > RAPPEL_MS) await crier();
      return;
    }
    const enPanne = code && code !== 'ok';
    code = etat.code; son = etat.son; compris = false;
    if (etat.code === 'ok' && enPanne) { son = 3; montrer({code: 'retour', couleur: 'vert'}, 'Bonne nouvelle : internet est revenu.'); vibrer(false); await bips(1); parler(3); return; }
    montrer(etat, etat.texte);
    if (etat.code !== 'ok') await crier();
  }

  // Sans réponse en 8 secondes, l'essai compte comme raté (sinon une fibre coupée ferait attendre des minutes).
  async function tour() {
    if (enCours) return;
    enCours = true;
    try {
      const signal = AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
      const r = jeton
        ? await fetch('/api/boitier/etat', {headers: {Authorization: 'Bearer ' + jeton}, cache: 'no-store', signal})
        : await fetch('/api/boitier/moi', {credentials: 'same-origin', cache: 'no-store', signal});
      if (r.status === 401) {
        if (jeton) { try { localStorage.removeItem('guardian-boitier-jeton'); } catch {} jeton = null; return; }
        $('bx-aide').hidden = false; montrer({code: '', couleur: 'bleu'}, 'Ce téléphone n’est relié à aucun compte.'); return;
      }
      if (!r.ok) throw new Error(String(r.status));
      const etat = await r.json();
      echecs = 0; dejaJoint = true; $('bx-aide').hidden = true;
      if (etat.zone) $('bx-compte').textContent = 'Maison · ' + etat.zone.split('·')[0].trim();
      await annoncer(etat);
    } catch {
      // Plus de réponse : comme le vrai boîtier, au bout de 3 essais (15 à 25 secondes) on annonce la fibre coupée.
      // Seulement si le serveur a déjà répondu une fois : au tout premier démarrage, il peut juste être en train de se réveiller.
      if (!dejaJoint) { if (!code) montrer({code: '', couleur: 'bleu'}, 'Connexion à Guardian…'); return; }
      if (++echecs >= ECHECS) await annoncer({code: 'fibre_coupee', couleur: 'rouge', son: 4, texte: 'Attention : internet est coupé chez vous. Votre box est allumée, mais la fibre ne répond plus.'});
    } finally { enCours = false; $('bx-repeter').disabled = !son; }
  }

  // Écran toujours allumé (Android, iPhone 16.4 et plus). Le système le relâche quand la page est cachée : on le reprend.
  async function garderAllume() {
    try { if ('wakeLock' in navigator && document.visibilityState === 'visible') verrou = await navigator.wakeLock.request('screen'); } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (pret && document.visibilityState === 'visible') { garderAllume(); tour(); } });

  // Premier toucher = autorisation du téléphone pour le son, le plein écran et l'écran allumé.
  $('bx-demarrer').addEventListener('click', async () => {
    pret = true; page.dataset.pret = 'oui';
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume();
    precharger();
    try { await document.documentElement.requestFullscreen?.({navigationUI: 'hide'}); } catch {}
    garderAllume();
    $('bx-demarrer').hidden = true; $('bx-repeter').hidden = false; $('bx-muet').hidden = false; $('bx-veille').hidden = false;
    await bips(1);
    if (code && code !== 'ok') { montrer({code, couleur}, $('bx-phrase').textContent); crier(); } else parler(1);
  });
  $('bx-compris').addEventListener('click', () => {
    compris = true; if (lecture) lecture.pause();
    $('bx-compris').hidden = true; page.dataset.alerte = 'non';
  });
  $('bx-repeter').addEventListener('click', () => { bips(1).then(() => parler(son || 1)); });
  $('bx-muet').addEventListener('click', () => {
    muet = !muet; if (muet && lecture) lecture.pause();
    $('bx-muet').textContent = muet ? 'Remettre le son' : 'Couper le son';
  });
  tour();
  setInterval(tour, TOUR_MS);
})();
