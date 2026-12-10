'use strict';
// Vrais SMS quand la fibre est coupée, par l'API SMS d'Orange Côte d'Ivoire (developer.orange.com, « SMS Côte d'Ivoire »).
// Le client reçoit sur son téléphone, même sans internet, les mêmes messages que dans l'application : l'alerte de coupure,
// « le technicien est en route », puis « c'est réparé ». Rien pour l'équipe ni le technicien : ils ont l'application et WhatsApp.
// Réglages (variables de l'hébergeur ou codex/.env, jamais dans git) :
//   ORANGE_SMS_CLIENT_ID, ORANGE_SMS_CLIENT_SECRET : les deux clés de l'application créée sur developer.orange.com
//   ORANGE_SMS_SENDER_NAME : nom affiché à la place du numéro (« FibGuardian »), seulement une fois accepté par Orange
//   SMS_CLIENTS = « 2250701020304=awa.kone@demo.fibre-guardian.ci » : ce téléphone reçoit les coupures du quartier de ce compte
//   SMS_NUMEROS = « Yopougon=2250701020304 » : ce téléphone reçoit les coupures de ce quartier ou de cette commune
//   SMS_MAX_JOUR : plafond de SMS par jour (10 par défaut), pour ne pas vider le pack d'un coup
// Sans clés, rien ne part. Chaque SMS ne part qu'une fois, jamais en boucle.
const W = require('./whatsapp.cjs');

const ORANGE = 'https://api.orange.com';
const DAY = 86400000;
// Alphabet des SMS (GSM 03.38) : é, è, à, ù passent ; ê, ç, î… feraient passer le SMS en Unicode (70 caractères au lieu de 160).
const GSM = {'ê': 'e', 'ë': 'e', 'â': 'a', 'î': 'i', 'ï': 'i', 'ô': 'o', 'û': 'u', 'ç': 'c', 'Ê': 'E', 'Â': 'A', 'Î': 'I', 'Ô': 'O', 'Û': 'U', 'È': 'E', 'À': 'A', '’': "'", '‘': "'", '«': '"', '»': '"', '…': '...', '–': '-', '—': '-', ' ': ' ', ' ': ' '};
function gsm(text) {
  return String(text || '').replace(/«[\s\u00a0\u202f]*/g, '"').replace(/[\s\u00a0\u202f]*»/g, '"').replace(/[^\n -~£¥èéùìòÇØøÅåÆæßÉÄÖÑÜ§¿äöñüà¡]/g, c => GSM[c] ?? '').replace(/ {2,}/g, ' ').trim();
}
// Un seul SMS (160 caractères) : on garde les phrases entières qui tiennent.
function fit(text, max = 160) {
  if (text.length <= max) return text;
  let out = '';
  for (const p of text.match(/[^.!?]+[.!?]+\s*/g) || [text]) { if ((out + p).trim().length > max) break; out += p; }
  return (out.trim() || text.slice(0, max - 3).trim() + '...');
}
const HEAD = 'Fibre Guardian : ';
const body = text => fit(gsm(HEAD + String(text).replace(/ Suivez son trajet dans l’application Fibre Guardian\./, ' Suivez son trajet dans l\'appli Fibre Guardian.')));

function config(env = process.env) {
  const id = String(env.ORANGE_SMS_CLIENT_ID || '').trim(), secret = String(env.ORANGE_SMS_CLIENT_SECRET || '').trim();
  if (!id || !secret) return null;
  // Nom d'expéditeur : 11 caractères au plus, lettres, chiffres et espaces seulement (règle d'Orange).
  const name = String(env.ORANGE_SMS_SENDER_NAME || '').trim(), max = Number.parseInt(env.SMS_MAX_JOUR, 10);
  return {
    provider: 'orange', id, secret, url: String(env.ORANGE_SMS_URL || ORANGE).replace(/\/$/, ''),
    sender: String(env.ORANGE_SMS_SENDER || '2250000').replace(/\D/g, ''),
    name: /^[A-Za-z0-9 ]{1,11}$/.test(name) ? name : null,
    list: W.numbers(env.SMS_NUMEROS).filter(n => n.role === 'client'), clients: W.links(env.SMS_CLIENTS),
    max: Number.isFinite(max) ? Math.min(500, Math.max(0, max)) : 10
  };
}

// Jeton Orange : valable une heure, gardé en mémoire et redemandé un peu avant la fin.
async function token(cfg, fetchImpl, now = Date.now()) {
  if (cfg.token && cfg.token.until > now) return cfg.token.value;
  const r = await fetchImpl(cfg.url + '/oauth/v3/token', {
    method: 'POST', headers: {Authorization: 'Basic ' + Buffer.from(cfg.id + ':' + cfg.secret).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json'},
    body: 'grant_type=client_credentials', signal: AbortSignal.timeout(10000)
  });
  if (!r.ok) throw new Error(r.status === 401 ? 'Orange refuse les clés : vérifiez ORANGE_SMS_CLIENT_ID et ORANGE_SMS_CLIENT_SECRET.' : 'Orange ne donne pas d’accès (réponse ' + r.status + ').');
  const j = await r.json();
  cfg.token = {value: j.access_token, until: now + Math.max(60, Number(j.expires_in) || 3600) * 1000 - 60000};
  return cfg.token.value;
}

async function send(cfg, phone, text, fetchImpl = fetch) {
  const request = {address: 'tel:+' + phone, senderAddress: 'tel:+' + cfg.sender, ...(cfg.name ? {senderName: cfg.name} : {}), outboundSMSTextMessage: {message: text}};
  for (let attempt = 0; ; attempt++) {
    const r = await fetchImpl(cfg.url + '/smsmessaging/v1/outbound/' + encodeURIComponent('tel:+' + cfg.sender) + '/requests', {
      method: 'POST', headers: {Authorization: 'Bearer ' + await token(cfg, fetchImpl), 'Content-Type': 'application/json', Accept: 'application/json'},
      body: JSON.stringify({outboundSMSMessageRequest: request}), signal: AbortSignal.timeout(10000)
    });
    if (r.ok) return;
    // Jeton expiré plus tôt que prévu : on en redemande un, une seule fois.
    if (r.status === 401 && !attempt) { cfg.token = null; continue; }
    const e = await r.json().catch(() => ({})), why = JSON.stringify(e).slice(0, 300);
    if (r.status === 400 && cfg.name && /sender/i.test(why)) throw new Error('Orange n’a pas encore accepté le nom « ' + cfg.name + ' » : retirez ORANGE_SMS_SENDER_NAME en attendant.');
    if (r.status === 403 || /balance|bundle|contract|insufficient/i.test(why)) throw new Error('Plus de SMS sur le pack Orange : achetez un pack dans « My apps » sur developer.orange.com.');
    throw new Error('Orange a refusé le SMS (réponse ' + r.status + ').');
  }
}

function migrate(s) {
  s.db.exec('CREATE TABLE IF NOT EXISTS noc_sms(key TEXT PRIMARY KEY,incident_id TEXT NOT NULL,status TEXT NOT NULL,error TEXT,at INTEGER NOT NULL)');
}

// SMS à envoyer : les messages « client » des pannes, vers les numéros du quartier touché (même règle que WhatsApp).
function outbox(s, cfg, now = Date.now()) {
  if (!cfg || (!cfg.list.length && !cfg.clients.length)) return [];
  return W.outbox(s, {provider: 'sms', list: cfg.list, clients: cfg.clients}, now).filter(m => m.role === 'client' && !m.juror);
}

async function tick(s, cfg, {fetchImpl = fetch, now = Date.now(), onError} = {}) {
  if (!cfg || s.demoSeeding) return [];
  const done = [];
  for (const m of outbox(s, cfg, now)) {
    // La clé porte une empreinte du numéro, jamais le numéro lui-même.
    const key = 'sms|' + m.key;
    if (s.get('SELECT 1 AS x FROM noc_sms WHERE key=?', key)) continue;
    const today = s.get("SELECT COUNT(*) AS n FROM noc_sms WHERE status='sent' AND at>?", now - DAY).n;
    if (today >= cfg.max) { s.run('INSERT OR IGNORE INTO noc_sms VALUES(?,?,?,?,?)', key, m.incidentId, 'skipped', 'Plafond de ' + cfg.max + ' SMS par jour atteint (SMS_MAX_JOUR).', now); continue; }
    if (!s.run('INSERT OR IGNORE INTO noc_sms VALUES(?,?,?,?,?)', key, m.incidentId, 'sending', null, now).changes) continue;
    try {
      await send(cfg, m.phone, body(m.text), fetchImpl);
      s.run("UPDATE noc_sms SET status='sent' WHERE key=?", key); done.push({...m, status: 'sent'});
    } catch (e) {
      s.run("UPDATE noc_sms SET status='failed',error=? WHERE key=?", e.message, key); done.push({...m, status: 'failed'});
      onError?.(e);
    }
  }
  return done;
}

function start(s, {env = process.env, onError} = {}) {
  migrate(s);
  const cfg = config(env); if (!cfg) return {cfg: null, stop() {}};
  let busy = false;
  const timer = setInterval(() => { if (busy) return; busy = true; tick(s, cfg, {onError}).catch(e => onError?.(e)).finally(() => { busy = false; }); }, 3000);
  timer.unref();
  return {cfg, stop: () => clearInterval(timer)};
}

module.exports = {config, gsm, fit, body, token, send, migrate, outbox, tick, start};
