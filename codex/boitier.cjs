'use strict';
// Boîtier Guardian (ESP32 branché sur la prise, relié au Wi-Fi de la box) : il demande toutes les 5 secondes
// « comment va la fibre de ce client ? » et dit la réponse à voix haute, avec une lumière verte, orange ou rouge.
// La réponse vient de ce que l'application sait déjà (journey-store, simulations, Centre d'opérations) : rien n'est recalculé ici.
// Le programme du boîtier et le guide de montage sont dans codex/boitier/.
//
// Réglage chez l'hébergeur (jamais dans git) : GUARDIAN_BOITIERS="email-du-client:jeton,email2:jeton2".
// Un jeton = 24 caractères au moins (lettres, chiffres, - ou _). Sans ce réglage, aucun boîtier n'est accepté.
const crypto = require('node:crypto');
const PHRASES = require('./boitier/phrases.json').phrases;
const {Problem} = require('./pilot-model.cjs');

const MIN_TOKEN = 24;
const COMMUNES = PHRASES.filter(p => p.commune).map(p => p.commune);
const sha = v => crypto.createHash('sha256').update(String(v)).digest();

// GUARDIAN_BOITIERS → [{email, digest}] ; les entrées mal écrites sont ignorées.
function config(env = process.env) {
  const out = [];
  for (const item of String(env.GUARDIAN_BOITIERS || '').split(',')) {
    const at = item.lastIndexOf(':');
    if (at < 1) continue;
    const email = item.slice(0, at).trim().toLowerCase(), tokenValue = item.slice(at + 1).trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(email) || !/^[A-Za-z0-9_-]+$/.test(tokenValue) || tokenValue.length < MIN_TOKEN) continue;
    out.push({email, digest: sha(tokenValue)});
  }
  return out;
}

// Le boîtier envoie « Authorization: Bearer <jeton> ». Renvoie l'email du client, ou null.
// Comparaison à temps constant sur l'empreinte : un jeton faux ne se devine pas morceau par morceau.
function owner(list, header) {
  const m = String(header || '').match(/^Bearer ([A-Za-z0-9_-]{1,200})$/);
  if (!m) return null;
  const d = sha(m[1]);
  let found = null;
  for (const b of list) if (crypto.timingSafeEqual(b.digest, d)) found = b.email;
  return found;
}

const phrase = (code, commune) => PHRASES.find(p => p.code === code && (commune ? p.commune === commune : !p.commune));
// « Yopougon · Niangon » → « Yopougon » s'il a sa phrase enregistrée, sinon la phrase générale du quartier.
const communeOf = zone => COMMUNES.find(c => String(zone || '').split('·')[0].trim().toLowerCase() === c.toLowerCase()) || null;

function answer(code, couleur, {zone = null, extra = null} = {}) {
  const commune = code === 'incident_zone' ? communeOf(zone) : null;
  const p = phrase(code, commune) || phrase(code);
  return {code, couleur, son: p.n, bips: couleur === 'rouge' ? 3 : couleur === 'orange' ? 1 : 0, texte: p.texte, zone: zone || null, ...(extra || {})};
}

// Ce que le boîtier doit montrer, d'après l'écran d'accueil du client (snapshotFor de journey-store).
// Ordre : la cause la plus grave d'abord, comme l'accueil de l'application.
function etat(snap, {now = Date.now(), crowd = 6} = {}) {
  if (!snap) return answer('ok', 'vert');
  const shared = snap.sharedIncident, m = snap.metrics || {}, zone = shared?.zone || snap.homeZone?.zone || null;
  if (shared) {
    if (shared.status === 'on_site' && shared.technician) return answer('reparation', 'orange', {zone});
    if (['dispatched', 'en_route'].includes(shared.status) && shared.technician) return answer('technicien', 'orange', {zone});
    return answer('incident_zone', 'rouge', {zone});
  }
  if (snap.suspended) return answer('suspendue', 'rouge', {zone});
  // Panne sur la ligne du client (scènes « Panne » et « Câble volé » de la Régie, signalement, box muette).
  const own = (snap.incidents || []).find(i => !['resolved', 'false_alarm'].includes(i.status));
  if (own || m.state === 'panne') {
    if (['on_site', 'repairing', 'verifying'].includes(own?.status)) return answer('reparation', 'orange', {zone});
    if (own?.status === 'en_route') return answer('technicien', 'orange', {zone});
    if (own?.sim) return answer('incident_zone', 'rouge', {zone: own.zone || zone});
    return answer('fibre_coupee', 'rouge', {zone});
  }
  if (m.state === 'éteinte') return answer('courant', 'rouge', {zone});
  if (m.state === 'redémarrage') return answer('redemarrage', 'orange', {zone});
  if (snap.simBusy?.until > now) return answer('sature', 'orange', {zone});
  if ((m.connected || 0) >= crowd) return answer('trop_appareils', 'orange', {zone, extra: {appareils: m.connected}});
  if (m.state === 'dégradée' || snap.scenario === 'slow') return answer('lente', 'orange', {zone});
  return answer('ok', 'vert', {zone});
}

// La route du boîtier : GET /api/boitier/etat avec son jeton. Renvoie true si la requête a été traitée.
// heartbeat : appelé à chaque visite du boîtier (sa présence prouve que la box du client a internet).
function route(store, list, req, res, routePath, {json, read, heartbeat}) {
  if (routePath !== '/api/boitier/etat') return false;
  if (req.method !== 'GET') throw new Problem(405, 'Méthode refusée.');
  const email = owner(list, req.headers.authorization);
  if (!email) throw new Problem(401, 'Boîtier inconnu.');
  store.rate('boitier:' + email, 40, 60000);
  const user = store.get('SELECT id FROM users WHERE email=?', email);
  if (!user) throw new Problem(404, 'Compte du boîtier introuvable.');
  try { heartbeat?.(user.id); } catch {}
  json(res, {...etat(read(user.id)), at: Date.now()});
  return true;
}

module.exports = {config, owner, etat, route, answer, communeOf, PHRASES, MIN_TOKEN};
