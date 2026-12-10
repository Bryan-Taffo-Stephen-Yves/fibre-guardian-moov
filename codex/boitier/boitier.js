'use strict';
// Boîtier Guardian à l'écran : la même lumière, les mêmes bips et la même voix que le vrai boîtier ESP32
// (codex/boitier/guardian-boitier/). Il lit le même état que lui, avec la session du client (/api/boitier/moi),
// et joue les mêmes fichiers que la carte microSD (carte-sd/mp3/). Sert de plan B si le matériel lâche.
(() => {
  const $ = id => document.getElementById(id);
  const page = document.querySelector('.bx-page');
  const TITRES = {
    ok: 'Tout va bien', retour: 'Internet est revenu', fibre_coupee: 'Fibre coupée', courant: 'Box éteinte',
    lente: 'Internet lent', trop_appareils: 'Trop d’appareils', technicien: 'Technicien en route', sature: 'Quartier chargé',
    incident_zone: 'Incident dans le quartier', suspendue: 'Internet suspendu', redemarrage: 'La box redémarre', reparation: 'Réparation en cours'
  };
  const TOUR_MS = 3000, ECHECS = 3;
  let code = '', son = 0, voix = false, echecs = 0, audio = null, ctx = null;

  const fichier = n => 'carte-sd/mp3/' + String(n).padStart(4, '0') + '.mp3';
  function bips(n) {
    if (!ctx || !n) return Promise.resolve();
    const t0 = ctx.currentTime + 0.05;
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = 2300; g.gain.value = 0.06;
      o.connect(g).connect(ctx.destination); o.start(t0 + i * 0.3); o.stop(t0 + i * 0.3 + 0.16);
    }
    return new Promise(r => setTimeout(r, n * 300 + 200));
  }
  function parler(n) {
    if (!voix || !n) return;
    if (audio) audio.pause();
    audio = new Audio(fichier(n));
    audio.play().catch(() => {});
  }
  function montrer(etat, texte) {
    page.dataset.couleur = etat.couleur;
    $('bx-titre').textContent = TITRES[etat.code] || 'Guardian';
    $('bx-phrase').textContent = texte;
  }
  // Même règle que le boîtier : on annonce seulement un changement ; un retour au vert après une panne dit « internet est revenu ».
  async function annoncer(etat) {
    if (etat.code === code) return;
    const enPanne = code && code !== 'ok';
    code = etat.code; son = etat.son;
    if (etat.code === 'ok' && enPanne) { const r = {code: 'retour', couleur: 'vert', son: 3}; montrer(r, 'Bonne nouvelle : internet est revenu.'); son = 3; await bips(1); parler(3); return; }
    montrer(etat, etat.texte);
    if (etat.code === 'ok') return;
    await bips(etat.bips); parler(etat.son);
  }
  async function tour() {
    try {
      const r = await fetch('/api/boitier/moi', {credentials: 'same-origin', cache: 'no-store'});
      if (r.status === 401) { $('bx-aide').hidden = false; montrer({code: '', couleur: 'bleu'}, 'Ce boîtier n’est relié à aucun compte.'); return; }
      if (!r.ok) throw new Error(String(r.status));
      const etat = await r.json();
      echecs = 0; $('bx-aide').hidden = true;
      if (etat.zone) $('bx-compte').textContent = 'Boîtier de la maison · ' + etat.zone.split('·')[0].trim();
      await annoncer(etat);
    } catch {
      // Plus de réponse : comme le vrai boîtier, au bout de 3 essais on annonce la fibre coupée.
      if (++echecs >= ECHECS) await annoncer({code: 'fibre_coupee', couleur: 'rouge', son: 4, bips: 3, texte: 'Attention : internet est coupé chez vous.'});
    } finally { $('bx-repeter').disabled = !son; }
  }
  $('bx-son').addEventListener('click', () => {
    voix = !voix;
    $('bx-son').textContent = voix ? 'Couper la voix' : 'Activer la voix';
    $('bx-son').classList.toggle('bx-bouton--plein', !voix);
    if (voix) {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      ctx.resume();
      // Toucher = autorisation du navigateur : on joue ici la phrase actuelle (ou le bonjour), puis les alertes suivront seules.
      bips(1).then(() => parler(son && code !== 'ok' ? son : 1));
    } else if (audio) audio.pause();
  });
  $('bx-repeter').addEventListener('click', () => { bips(1).then(() => parler(son)); });
  tour();
  setInterval(tour, TOUR_MS);
})();
