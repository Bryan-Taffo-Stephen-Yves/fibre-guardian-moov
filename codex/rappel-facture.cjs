'use strict';
// Rappel de fin de mois : 3 jours avant l'échéance de la facture (le dernier jour du mois, fidelite.cjs), si elle n'est pas
// encore payée, Guardian prévient le client dans l'application et sur le WhatsApp déjà relié à son compte, avec le bouton
// pour payer (Moov Money, écran « Ma fidélité »). Une seule fois par mois et par client.
// Les forfaits fibre Moov sont illimités : le rappel ne parle pas de gigas restants, il évite la coupure pour facture impayée.
// Un client qui paie déjà le mois en plusieurs fois (« Offres solidaires ») n'est pas rappelé ici : ses parts ont leurs dates.
const crypto = require('node:crypto');
const DAY = 86400000, DAYS = 3;
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const fmt = n => Number(n).toLocaleString('fr-FR') + ' FCFA';
const dayOf = t => { const d = new Date(t); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; };

function migrate(s) {
  s.db.exec('CREATE TABLE IF NOT EXISTS rappel_factures(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,month TEXT NOT NULL,at INTEGER NOT NULL,channel TEXT,PRIMARY KEY(user_id,month))');
}
function texts(b) {
  return {title: 'Votre facture de ' + b.label + ' est à payer',
    body: fmt(b.amount) + ', à payer avec Moov Money avant le ' + dayOf(b.due) + ', pour garder votre fibre sans coupure.',
    whatsapp: 'Petit rappel : votre facture fibre de ' + b.label + ' (' + fmt(b.amount) + ') est à payer avant le ' + dayOf(b.due) + ', pour garder internet sans coupure.\n\n'
      + 'Payez en deux gestes dans l’application Fibre Guardian, écran « Ma fidélité ». Si le mois est difficile, vous pouvez payer en 2 ou 3 fois, sans frais (« Offres solidaires »).'};
}
// La notification dans l'application : cloche, « Mes messages » ; elle ouvre l'écran de paiement.
function inApp(s, uid, t, now) {
  const J = require('./journey-store.cjs'), st = J.get(s, uid);
  if (!st || !Array.isArray(st.notifications)) return false;
  st.notifications.unshift({key: 'facture:' + now + ':' + crypto.randomBytes(3).toString('hex'), home: 'home-1', at: now, page: 'fidelite', title: t.title, body: t.body, read: false});
  st.notifications = st.notifications.slice(0, 100);
  J.put(s, uid, st);
  return true;
}
// Le WhatsApp déjà relié au compte (jamais un nouveau numéro : les places gratuites de Green API sont comptées).
async function whatsapp(s, cfg, uid, text, {fetchImpl = fetch, now = Date.now()} = {}) {
  if (!cfg) return false;
  const WA = require('./whatsapp.cjs'), phone = WA.full(s, cfg, now) ? null : require('./veille-wifi.cjs').phoneOf(s, cfg, uid);
  if (!phone) return false;
  try { await WA.PROVIDERS[cfg.provider].send(cfg, phone, 'Moov Africa · Fibre Guardian\n\n' + text, fetchImpl); return true; }
  catch (e) { if (e.code === 466) WA.markFull(s, cfg, now); return false; }
}
// Un client : rappelé si sa facture du mois n'est pas payée, et pas déjà rappelé ce mois-ci. Renvoie ce qui a été envoyé.
async function remind(s, cfg, uid, {fetchImpl = fetch, now = Date.now()} = {}) {
  const b = require('./fidelite.cjs').state(s, uid, now).bill;
  if (b.paid || b.split) return null;
  if (s.get('SELECT 1 FROM rappel_factures WHERE user_id=? AND month=?', uid, b.month)) return null;
  s.run('INSERT INTO rappel_factures(user_id,month,at) VALUES(?,?,?)', uid, b.month, now);
  const t = texts(b), app = inApp(s, uid, t, now), wa = await whatsapp(s, cfg, uid, t.whatsapp, {fetchImpl, now});
  s.run('UPDATE rappel_factures SET channel=? WHERE user_id=? AND month=?', wa ? 'whatsapp' : 'app', uid, b.month);
  return {month: b.month, app, whatsapp: wa};
}
// Toutes les 10 minutes (pilot-server.cjs) : seulement pendant les 3 derniers jours du mois, et seulement les clients
// (pas les comptes de l'équipe Moov) qui ont un parcours dans l'application.
async function tick(s, getCfg, {fetchImpl = fetch, now = Date.now()} = {}) {
  const d = new Date(now), due = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - 60000;
  if (due - now > DAYS * DAY || now > due) return 0;
  let n = 0;
  // Ni l'équipe Moov, ni les comptes d'un soir du jury (leur WhatsApp sert à la démonstration, pas à une facture).
  let jury = new Set(); try { jury = new Set(s.all('SELECT user_id FROM jury_members').map(r => r.user_id)); } catch {}
  for (const r of s.all('SELECT j.user_id FROM journey_state j WHERE NOT EXISTS (SELECT 1 FROM operator_grants g WHERE g.user_id=j.user_id) LIMIT 500')) {
    if (jury.has(r.user_id)) continue;
    try { if (await remind(s, getCfg(), r.user_id, {fetchImpl, now})) n++; } catch {}
  }
  return n;
}
module.exports = {migrate, remind, tick, texts, whatsapp, DAYS};
