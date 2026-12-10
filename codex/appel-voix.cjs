'use strict';
// La voix du serveur vocal Moov (« Appeler Moov » et le 111 du téléphone sans internet).
// Les phrases de l'appel sont celles du serveur (appels.cjs) : le navigateur ne peut pas faire dire autre chose.
// Chaque phrase devient un petit MP3 avec la voix française de Guardian sur WhatsApp (voix-guardian.cjs).
// Le son est gardé 10 minutes en mémoire, jamais sur disque. Si la voix ne répond pas, le téléphone lit
// les phrases avec sa propre voix française.
const V = require('./voix-guardian.cjs');
const crypto = require('node:crypto');

const KEEP_MS = 10 * 60000, MAX_CALLS = 60;
const CALLS = new Map();

function sweep(now) {
  for (const [id, c] of CALLS) if (now - c.at > KEEP_MS) CALLS.delete(id);
  while (CALLS.size >= MAX_CALLS) CALLS.delete(CALLS.keys().next().value);
}

// Début d'appel : retient les phrases pour ce client et renvoie { id, n } à donner au téléphone.
// Le téléphone demande les sons pendant que la ligne sonne (warm : les préparer dès maintenant).
function remember(uid, lines, {now = Date.now(), fetchImpl = fetch, env = process.env, warm = false} = {}) {
  if (!uid || !Array.isArray(lines) || !lines.length || !V.enabled(env)) return null;
  sweep(now);
  const id = crypto.randomBytes(12).toString('hex');
  const call = {uid, at: now, lines: lines.map(String), sounds: new Map(), fetchImpl, env};
  CALLS.set(id, call);
  if (warm) call.lines.forEach((_, i) => sound(uid, id, i, {now}).catch(() => null));
  return {id, n: call.lines.length};
}

// Le MP3 d'une phrase. Seul le client qui a passé l'appel peut l'écouter.
async function sound(uid, id, i, {now = Date.now()} = {}) {
  const call = /^[0-9a-f]{24}$/.test(String(id)) ? CALLS.get(id) : null;
  if (!call || call.uid !== uid || now - call.at > KEEP_MS) return null;
  const n = Number(i);
  if (!Number.isInteger(n) || n < 0 || n >= call.lines.length) return null;
  if (!call.sounds.has(n)) {
    const p = V.parler(call.lines[n], {fetchImpl: call.fetchImpl, env: call.env});
    call.sounds.set(n, p);
    p.catch(() => call.sounds.delete(n));
  }
  return call.sounds.get(n);
}

module.exports = {remember, sound, KEEP_MS, _calls: CALLS};
