'use strict';
// Vrai test de connexion : il se fait sur l'appareil du client (téléphone ou ordinateur, sur le Wi-Fi de la box
// ou en partage de connexion), entre cet appareil et le serveur de Guardian. Rien n'est simulé ici.
// Le client l'ouvre depuis l'application ou depuis WhatsApp avec un lien personnel valable 30 minutes ;
// le résultat revient dans sa conversation avec Guardian (et sur WhatsApp si le lien est parti de là).
const crypto = require('node:crypto'), journey = require('./journey-store.cjs'), {Problem} = require('./pilot-model.cjs');

const LINK_MS = 30 * 60000, MAX_TESTS = 6;
const POOL = crypto.randomBytes(2 * 1024 * 1024); // 2 Mio, comme l'outil « Tests réels » du laboratoire
const SAMPLE = POOL.subarray(0, 512 * 1024); // mesure en direct : 512 Kio toutes les 10 secondes
const MAX_UPLOAD = 2 * 1024 * 1024 + 4096;
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const fmt = (v, d = 0) => Number(v).toLocaleString('fr-FR', {maximumFractionDigits: d, minimumFractionDigits: d});

function migrate(s) {
  s.db.exec('CREATE TABLE IF NOT EXISTS speed_links(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,phone TEXT,created INTEGER NOT NULL,expires INTEGER NOT NULL,tests INTEGER NOT NULL DEFAULT 0)');
}

// Un lien personnel : le jeton n'est jamais gardé en clair, seulement son empreinte.
function link(s, uid, {phone = null, origin = ''} = {}) {
  const token = crypto.randomBytes(18).toString('base64url'), now = Date.now();
  s.run('DELETE FROM speed_links WHERE expires<?', now);
  s.run('INSERT INTO speed_links VALUES(?,?,?,?,?,0)', sha(token), uid, phone, now, now + LINK_MS);
  return {token, url: origin + '/codex/test.html#' + token, expires: now + LINK_MS};
}

function open(s, token) {
  const ok = typeof token === 'string' && /^[A-Za-z0-9_-]{20,40}$/.test(token);
  const row = ok && s.get('SELECT * FROM speed_links WHERE token_hash=? AND expires>?', sha(token), Date.now());
  if (!row) throw new Problem(404, 'Ce lien de test a expiré. Demandez-en un nouveau à Guardian.');
  return row;
}

const NETWORK = {wifi: 'Wi-Fi de la box', hotspot: 'Partage de connexion d’un téléphone', cellular: 'Données mobiles', ethernet: 'Câble de la box', none: 'Aucun'};
function clean(m) {
  const num = (v, max) => v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Number(v), max) : null;
  return {downloadMbps: num(m?.downloadMbps, 10000), uploadMbps: num(m?.uploadMbps, 10000), latencyMs: num(m?.latencyMs, 60000), jitterMs: num(m?.jitterMs, 60000), lossPct: num(m?.lossPct, 100) ?? 0, network: NETWORK[m?.network] ? m.network : null};
}

// Ce que Guardian conclut, par des règles simples et dites honnêtement : le test passe par le serveur de Guardian,
// hébergé loin d'Abidjan, donc le débit mesuré peut être plus bas que celui de la fibre.
function verdict(m, {fault = null, plan = null, wifi = null} = {}) {
  const speed = m.downloadMbps, wait = m.latencyMs, facts = [
    {label: 'Débit mesuré', value: speed == null ? 'pas de transfert réussi' : fmt(speed, speed < 10 ? 1 : 0) + ' Mb/s'},
    ...(m.uploadMbps == null ? [] : [{label: 'Débit d’envoi', value: fmt(m.uploadMbps, m.uploadMbps < 10 ? 1 : 0) + ' Mb/s'}]),
    {label: 'Temps de réponse', value: wait == null ? 'aucune réponse' : fmt(wait) + ' ms'},
    {label: 'Sondes sans réponse', value: Math.round(m.lossPct / 20) + ' sur 5'},
    {label: 'Réseau utilisé', value: NETWORK[m.network] || 'non indiqué par l’appareil'},
    {label: 'Où', value: 'sur votre appareil, jusqu’au serveur de Guardian'}
  ];
  if (plan) facts.push({label: 'Votre forfait', value: plan.mbps + ' Mb/s'});
  if (wifi?.ssid) facts.push({label: 'Wi-Fi lu sur le PC', value: wifi.ssid + (wifi.signal == null ? '' : ' · signal ' + wifi.signal + ' %')});
  const mobile = m.network === 'cellular' ? ' Ce test est passé par les données mobiles, pas par votre box.' : m.network === 'hotspot' ? ' Ce test est passé par le partage de connexion d’un téléphone, pas par votre box.' : '';
  const outage = fault ? 'Une panne est en cours dans votre quartier : Moov s’en occupe déjà. ' : '';
  let level, text;
  if (speed == null && wait == null) { level = 'coupe'; text = 'Je n’ai reçu aucune réponse pendant le test : la connexion de cet appareil ne passe pas en ce moment.'; }
  else if (m.lossPct >= 40) { level = 'instable'; text = 'Votre connexion coupe par moments : ' + Math.round(m.lossPct / 20) + ' sondes sur 5 sont restées sans réponse. Rapprochez-vous de la box et refaites le test.'; }
  else if (speed != null && speed < 1) { level = 'tres-lente'; text = 'Votre connexion est très lente en ce moment : ' + fmt(speed, 1) + ' Mb/s. Une page web aura du mal à s’ouvrir. Refaites le test près de la box : si c’est plus rapide, c’est le Wi-Fi.'; }
  else if ((speed != null && speed < 5) || (wait != null && wait > 800)) { level = 'lente'; text = 'Votre connexion est lente en ce moment : ' + (speed == null ? '' : fmt(speed, 1) + ' Mb/s, ') + 'réponse en ' + fmt(wait) + ' ms. Les vidéos risquent de couper. Refaites le test près de la box pour savoir si c’est le Wi-Fi.'; }
  else { level = 'bonne'; text = 'Votre connexion marche bien en ce moment : ' + fmt(speed, speed < 10 ? 1 : 0) + ' Mb/s, réponse en ' + fmt(wait) + ' ms. Si une application rame, c’est sans doute elle, ou le Wi-Fi de la pièce où vous êtes.'; }
  // Le PC branché donne la force du signal Wi-Fi : sous 50 %, Guardian le dit, c'est souvent la vraie cause.
  const weak = wifi?.signal != null && wifi.signal < 50 && level !== 'coupe' ? ' Le signal Wi-Fi de ce PC est faible (' + wifi.signal + ' %) : rapprochez-le de la box.' : '';
  return {level, text: outage + text + mobile + weak, facts};
}

// Le résultat entre dans la conversation du client, comme une réponse de Guardian.
function record(s, row, metrics, {wifi = null} = {}) {
  const m = clean(metrics);
  s.run('UPDATE speed_links SET tests=tests+1 WHERE token_hash=?', row.token_hash);
  let st = journey.get(s, row.user_id); if (!st) { st = journey.seed(); journey.put(s, row.user_id, st); }
  const fault = journey.snapshotFor(s, row.user_id, st)?.sharedIncident || null;
  const r = verdict(m, {fault, plan: st.plan, wifi});
  const id = () => crypto.randomBytes(8).toString('hex');
  st.messages.push({id: id(), role: 'user', text: 'J’ai testé ma connexion.'}, {id: id(), role: 'assistant', text: r.text, facts: r.facts, verdict: 'test-' + r.level});
  st.messages = st.messages.slice(-30); st.version++; journey.put(s, row.user_id, st);
  return {...r, metrics: m};
}

// Pannes simulées (bouton « Démo » de la page de test) : on part des VRAIES mesures de l'appareil et on montre
// comment elles changeraient pendant la panne, et ce que Guardian ferait. Rien n'est touché sur le réseau.
// down : part du débit gardée ; add : millisecondes ajoutées ; loss : sondes perdues (%) ; cut : plus rien ne passe.
const SCENARIOS = {
  'wifi-sature': {label: 'Wi-Fi saturé', hint: '12 appareils en même temps', signal: 1, down: 0.15, add: 180, jitter: 90, loss: 0,
    guardian: 'Beaucoup d’appareils se partagent votre Wi-Fi en ce moment. Avec votre accord, je limite les appareils les plus gourmands pendant 30 minutes, puis je refais la mesure.'},
  'loin-box': {label: 'Loin de la box', hint: 'derrière deux murs', signal: 0.4, down: 0.3, add: 60, jitter: 40, loss: 20,
    guardian: 'Le signal Wi-Fi est faible là où vous êtes : la fibre, elle, va bien. Rapprochez-vous de la box, ou demandez un répéteur Wi-Fi Moov pour cette pièce.'},
  'quartier-charge': {label: 'Quartier chargé', hint: 'heure de pointe', signal: 1, down: 0.4, add: 120, jitter: 30, loss: 0,
    guardian: 'Votre box et votre Wi-Fi vont bien : c’est le réseau du quartier qui est chargé à cette heure. L’équipe Moov est prévenue et suit la charge du quartier.'},
  'fibre-abimee': {label: 'Fibre abîmée', hint: 'coupures par moments', signal: 1, down: 0.6, add: 40, jitter: 250, loss: 60,
    guardian: 'La ligne coupe par moments : le câble fibre est peut-être plié ou abîmé chez vous. Je prépare une visite de technicien et je vous envoie le suivi sur WhatsApp.'},
  'fibre-coupee': {label: 'Fibre coupée', hint: 'panne dans le quartier', cut: true, signal: 1,
    guardian: 'Plus rien ne passe, alors que votre box et votre Wi-Fi marchent encore : c’est la fibre. Moov voit aussi la coupure chez vos voisins : un dossier est ouvert, un technicien est envoyé, et vous recevez son suivi en direct sur WhatsApp.'},
  courant: {label: 'Coupure de courant', hint: 'la box s’éteint', cut: true, signal: 0,
    guardian: 'Votre box ne répond plus et vos voisins aussi sont coupés : c’est une coupure de courant. Votre box repartira toute seule au retour du courant. Vous n’avez rien à faire.'}
};
function simulate(m, id) {
  const f = SCENARIOS[id], x = clean(m);
  if (!f) return x;
  if (f.cut) return {...x, downloadMbps: null, uploadMbps: null, latencyMs: null, jitterMs: null, lossPct: 100};
  const keep = v => v == null ? null : Math.round(v * f.down * 10) / 10;
  return {...x, downloadMbps: keep(x.downloadMbps), uploadMbps: keep(x.uploadMbps), latencyMs: x.latencyMs == null ? null : Math.round(x.latencyMs + f.add), jitterMs: Math.round((x.jitterMs || 0) + f.jitter), lossPct: Math.max(x.lossPct, f.loss)};
}
// Ce que la page affiche pendant une panne simulée : les mesures changées, le verdict et la réaction de Guardian.
function preview(m, id) {
  const f = SCENARIOS[id]; if (!f) throw new Problem(404, 'Panne inconnue.');
  const sim = simulate(m, id), v = verdict(sim);
  // L'étiquette suit la panne choisie, jamais plus douce qu'elle (sur une ligne très rapide, 30 % du débit reste « bon ») ;
  // et sans vraie mesure encore, une panne qui ne coupe pas ne devient pas « pas de connexion ».
  const rank = {bonne: 0, lente: 1, 'tres-lente': 2, instable: 2, coupe: 3}, least = f.cut ? 'coupe' : f.loss >= 40 ? 'instable' : 'lente';
  const level = v.level === 'coupe' && !f.cut ? least : rank[v.level] < rank[least] ? least : v.level;
  return {scenario: id, label: f.label, metrics: sim, level, text: f.guardian, facts: v.facts};
}

// Où est branché l'appareil, d'après le réseau vu par le serveur (une page web ne peut pas lire le nom du Wi-Fi) :
// « mobile » = données mobiles (Orange, MTN, Moov…), « autre » = Internet d'un autre opérateur (Wi-Fi d'une box Orange, MTN…),
// « box » = Internet fixe de Moov, donc sans doute le Wi-Fi de la box. null = on ne sait pas, on ne dit rien.
const MOOV = /moov|atlantique/i;
function place({operator, org, as, mobile} = {}) {
  const moov = MOOV.test([operator, org, as].filter(Boolean).join(' '));
  if (mobile === true) return 'mobile';
  if (moov) return 'box';
  return operator ? 'autre' : null;
}

// L'opérateur du réseau d'où vient la mesure (Orange, MTN, Moov…), d'après l'adresse IP publique. Rien n'est gardé
// en base ; une réponse est mise de côté une heure en mémoire. Service gratuit, sans clé ; s'il ne répond pas, on n'affiche que l'adresse.
const OPERATORS = new Map();
const isPublic = ip => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && !/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(ip) || /^[0-9a-f:]+$/i.test(ip) && ip.includes(':') && !/^(::1|fe80:|fc|fd)/i.test(ip);
async function network(rawIp, {fetchImpl = fetch} = {}) {
  const ip = String(rawIp || '').replace(/^::ffff:/, '');
  if (!isPublic(ip)) return {ip: ip || null, operator: null, city: null, country: null, local: true};
  const hit = OPERATORS.get(ip); if (hit && Date.now() - hit.at < 3600000) return hit.data;
  let data = {ip, operator: null, city: null, country: null};
  try {
    const r = await fetchImpl('http://ip-api.com/json/' + encodeURIComponent(ip) + '?fields=status,country,city,isp,org,as,mobile&lang=fr', {signal: AbortSignal.timeout(2500)});
    const d = r.ok ? await r.json() : null;
    if (d?.status === 'success') {
      const operator = String(d.isp || d.org || '').slice(0, 60) || null, mobile = d.mobile === true;
      data = {ip, operator, city: String(d.city || '').slice(0, 40) || null, country: String(d.country || '').slice(0, 40) || null, mobile, place: place({operator, org: d.org, as: d.as, mobile})};
    }
  } catch {}
  if (OPERATORS.size > 500) OPERATORS.clear();
  OPERATORS.set(ip, {at: Date.now(), data});
  return data;
}

// « Brancher ce PC » : sous Windows, un petit fichier lit le Wi-Fi auprès de Windows (netsh wlan show interfaces)
// toutes les 2 secondes et l'envoie à la page de test. Une page web, elle, n'a pas le droit de le demander.
// Il fait aussi, à la demande du client sur la page, quelques opérations FIXES (jamais une commande libre) :
// tester la box, tester Internet, réparer le DNS, reconnecter le Wi-Fi. Tout reste en mémoire, jamais en base.
const PC = new Map();
const OPS = {
  box: {label: 'Tester la box', hint: 'Le PC joint-il la box ?'},
  internet: {label: 'Tester Internet', hint: 'Au-delà de la box'},
  dns: {label: 'Réparer le DNS', hint: '« Connecté, mais pas d’internet »'},
  wifi: {label: 'Reconnecter le Wi-Fi', hint: 'Coupe environ 10 secondes', confirm: 'Le Wi-Fi de ce PC va se couper environ 10 secondes, puis se reconnecter tout seul. On y va ?'}
};
const text = (v, n) => typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null;
const int = (v, min, max) => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : null;
const LIVE_MS = 30000; // « Reconnecter le Wi-Fi » peut suspendre le PC une vingtaine de secondes
function pc(row) {
  const now = Date.now();
  for (const [k, v] of PC) if (now - v.at > LINK_MS) PC.delete(k);
  if (PC.size > 300) PC.clear();
  let p = PC.get(row.token_hash);
  if (!p) { p = {at: 0, w: null, ops: [], devices: new Map(), events: [], scan: null, seen: {}}; PC.set(row.token_hash, p); }
  return p;
}

// Appareils connectés au Wi-Fi : toutes les 5 secondes environ, le fichier PC envoie une petite sonde à chaque adresse du réseau
// local, puis lit la table des voisins de Windows (adresse locale + adresse MAC de chaque appareil qui a répondu).
// Guardian ne garde ni le nom des appareils ni leur adresse MAC complète : un numéro anonyme, le type d'appareil,
// l'adresse locale et les 2 derniers octets de l'adresse MAC. Un téléphone en veille peut disparaître quelques minutes.
// Le numéro anonyme est signé avec une clé tirée au hasard au démarrage du serveur : on ne peut pas en retrouver l'adresse MAC.
// Un tour toutes les 5 secondes : un nouvel appareil est vu quelques secondes après son arrivée sur le Wi-Fi (avant : 20 s).
const GONE_MS = 50000, FORGET_MS = 10 * 60000, MAX_DEVICES = 64, MAX_KEPT = 128, SCAN_GAP_MS = 3000;
const DEVICE_KEY = crypto.randomBytes(32);
const deviceId = (row, mac) => crypto.createHmac('sha256', DEVICE_KEY).update(row.token_hash + '|' + mac).digest('hex').slice(0, 12);
const lanIp = v => {
  const t = String(v ?? '').trim(); if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) return null;
  const o = t.split('.').map(Number); if (o.some(n => n > 255) || o[3] === 0 || o[3] === 255) return null;
  return o[0] === 10 || o[0] === 192 && o[1] === 168 || o[0] === 172 && o[1] >= 16 && o[1] <= 31 ? t : null;
};
const macOf = v => { const t = String(v ?? '').trim().toLowerCase().replace(/-/g, ':'); return /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(t) ? t : null; };
// Premier octet impair : adresse de groupe (diffusion), pas un appareil. Bit « local » : adresse privée tirée au hasard,
// celle des téléphones et tablettes récents (iPhone, Android) pour ne pas être suivis d'un Wi-Fi à l'autre.
const groupMac = m => (parseInt(m.slice(0, 2), 16) & 1) === 1 || m === '00:00:00:00:00:00';
const privateMac = m => (parseInt(m.slice(0, 2), 16) & 2) === 2;
// Le fabricant d'une carte Wi-Fi se lit dans les 3 premiers octets de son adresse MAC (registre public de l'IEEE).
// Guardian ne demande que ces 3 octets au service gratuit macvendors.com, jamais l'adresse entière ; réponse gardée en mémoire.
// Une seule file pour tous les clients : une question par seconde au plus (la règle du service gratuit), 50 en attente au plus.
const VENDORS = new Map(), VENDOR_QUEUE = [];
let vendorFetch = (...a) => fetch(...a), vendorBusy = false, vendorLast = 0;
const VENDOR_NAMES = [[/apple/i, 'Apple'], [/samsung/i, 'Samsung'], [/huawei|honor/i, 'Huawei'], [/xiaomi|redmi/i, 'Xiaomi'], [/transsion|tecno|infinix|itel/i, 'Tecno'], [/oppo/i, 'Oppo'], [/vivo/i, 'Vivo'], [/oneplus/i, 'OnePlus'], [/\bzte\b/i, 'ZTE'], [/intel/i, 'Intel'], [/realtek/i, 'Realtek'], [/hewlett|\bhp\b/i, 'HP'], [/dell/i, 'Dell'], [/lenovo|lcfc/i, 'Lenovo'], [/asustek|\basus\b/i, 'Asus'], [/acer/i, 'Acer'], [/microsoft/i, 'Microsoft'], [/google/i, 'Google'], [/amazon/i, 'Amazon'], [/\blg\b|lg electronics/i, 'LG'], [/sony/i, 'Sony'], [/hisense/i, 'Hisense'], [/\btcl\b/i, 'TCL'], [/tp-?link/i, 'TP-Link'], [/tenda/i, 'Tenda'], [/d-link/i, 'D-Link'], [/netgear/i, 'Netgear'], [/nokia/i, 'Nokia'], [/sagemcom/i, 'Sagemcom'], [/motorola/i, 'Motorola'], [/raspberry/i, 'Raspberry Pi'], [/espressif/i, 'Espressif'], [/azurewave/i, 'AzureWave'], [/lite-?on/i, 'Lite-On'], [/cloud network technology|hon hai|foxconn/i, 'Foxconn']];
function vendorName(raw) {
  const t = String(raw || '').trim(); if (!t || /not found|error/i.test(t)) return null;
  for (const [re, name] of VENDOR_NAMES) if (re.test(t)) return name;
  const w = t.split(/[\s,.(]+/)[0].replace(/[^\p{L}\p{N}&+-]/gu, '').slice(0, 18);
  return w.length >= 2 ? (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w) : null;
}
function askVendors(ouis) {
  for (const oui of ouis) if (!VENDORS.has(oui) && !VENDOR_QUEUE.includes(oui) && VENDOR_QUEUE.length < 50) VENDOR_QUEUE.push(oui);
  if (!vendorBusy && VENDOR_QUEUE.length) pumpVendors().catch(() => {});
}
async function pumpVendors() {
  vendorBusy = true;
  try {
    while (VENDOR_QUEUE.length) {
      const wait = vendorLast + 1100 - Date.now();
      if (wait > 0) await new Promise(res => setTimeout(res, wait).unref?.());
      const oui = VENDOR_QUEUE[0], ask = vendorFetch;
      vendorLast = Date.now();
      try {
        const r = await ask('https://api.macvendors.com/' + oui.toUpperCase().replace(/:/g, '-'), {signal: AbortSignal.timeout(2500)});
        if (ask === vendorFetch) { if (VENDORS.size >= 2000) VENDORS.clear(); if (r.ok) VENDORS.set(oui, vendorName(await r.text())); else if (r.status === 404) VENDORS.set(oui, null); }
      } catch {} // pas de réponse : on redemandera au prochain tour du réseau
      if (VENDOR_QUEUE[0] === oui) VENDOR_QUEUE.shift();
    }
  } finally { vendorBusy = false; }
}
const KIND_ORDER = {box: 0, partage: 0, pc: 1, mobile: 2, appareil: 3};
function baseLabel(d) {
  if (d.kind === 'box') return 'Box Wi-Fi';
  if (d.kind === 'partage') return d.iphone ? 'iPhone qui partage la connexion' : 'Téléphone qui partage la connexion';
  if (d.kind === 'pc') return 'Ce PC';
  if (d.kind === 'mobile') return 'Téléphone ou tablette';
  return d.vendor ? 'Appareil ' + d.vendor : 'Appareil';
}
function scanSave(row, p, scan, now = Date.now()) {
  if (!scan || typeof scan !== 'object' || !Array.isArray(scan.devices)) return;
  if (p.scan && now - p.scan.at < SCAN_GAP_MS) return; // un tour toutes les 5 secondes suffit : les envois plus rapprochés (moins de 3 s) sont ignorés
  const self = macOf(scan.mac), myIp = lanIp(scan.ip), gateway = lanIp(scan.gateway), prefix = int(scan.prefix, 8, 30);
  const first = !p.scan, seen = new Set(), unknown = [], macs = new Map();
  for (const raw of scan.devices.slice(0, 120)) {
    const ip = lanIp(raw?.ip), mac = macOf(raw?.mac);
    if (!ip || !mac || groupMac(mac) || seen.size >= MAX_DEVICES) continue;
    const id = deviceId(row, mac); if (seen.has(id)) continue; seen.add(id); macs.set(id, mac);
    const oui = mac.slice(0, 8), random = privateMac(mac);
    const kind = ip === gateway ? (ip.startsWith('172.20.10.') || random ? 'partage' : 'box') : mac === self || ip === myIp ? 'pc' : random ? 'mobile' : 'appareil';
    if (kind === 'appareil' && !VENDORS.has(oui)) unknown.push(oui);
    let d = p.devices.get(id);
    if (!d) {
      d = {id, first: now, initial: first, mac: '…:' + mac.slice(12).toUpperCase(), random};
      p.devices.set(id, d);
      if (!first && kind !== 'pc') p.events.push({at: now, type: 'arrive', id});
    } else if (d.gone) { d.gone = false; p.events.push({at: now, type: 'arrive', id}); }
    Object.assign(d, {ip, kind, iphone: ip.startsWith('172.20.10.'), vendor: random ? null : VENDORS.get(oui) || null, last: now});
  }
  // Le PC lui-même n'est pas toujours dans sa propre table : on l'ajoute.
  const selfId = self && deviceId(row, self);
  if (myIp && self && !seen.has(selfId)) {
    p.devices.set(selfId, {...(p.devices.get(selfId) || {first: now, initial: first}), id: selfId, ip: myIp, kind: 'pc', mac: '…:' + self.slice(12).toUpperCase(), random: privateMac(self), vendor: null, last: now, gone: false});
  }
  for (const d of p.devices.values()) {
    if (!d.gone && now - d.last > GONE_MS) { d.gone = true; d.left = now; p.events.push({at: now, type: 'parti', id: d.id}); }
    if (d.gone && now - d.left > FORGET_MS) p.devices.delete(d.id);
  }
  // Plafond par lien : les appareils partis s'oublient d'abord, puis ceux vus il y a le plus longtemps.
  if (p.devices.size > MAX_KEPT) {
    const old = [...p.devices.values()].sort((a, b) => (b.gone ? 1 : 0) - (a.gone ? 1 : 0) || a.last - b.last);
    for (const d of old.slice(0, p.devices.size - MAX_KEPT)) p.devices.delete(d.id);
  }
  p.events = p.events.slice(-12);
  // Numéros stables : « Téléphone ou tablette 2 » garde son numéro tant qu'il est là.
  const list = [...p.devices.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.first - b.first);
  for (const d of list) { const b = baseLabel(d); if (d.base !== b) { d.base = b; p.seen[b] = (p.seen[b] || 0) + 1; d.n = p.seen[b]; } }
  const count = {}; for (const d of list) if (!d.gone) count[d.base] = (count[d.base] || 0) + 1;
  for (const d of list) d.label = count[d.base] > 1 || d.n > 1 ? d.base + ' ' + d.n : d.base;
  p.scan = {at: now, medium: ['cable', 'hotspot'].includes(scan.medium) ? scan.medium : 'wifi', subnet: myIp && prefix ? myIp.split('.').slice(0, 3).join('.') + '.0/' + Math.max(24, prefix) : null};
  if (unknown.length) askVendors([...new Set(unknown)]);
  // Surveillance du Wi-Fi (veille-wifi.cjs) : les appareils là maintenant, avec leur adresse MAC le temps du calcul seulement.
  if (onScan) try { onScan(row, list.filter(d => !d.gone && macs.has(d.id)).map(d => ({mac: macs.get(d.id), kind: d.kind, label: d.label}))); } catch {}
}
let onScan = null, onBeat = null;
// Données de chaque appareil : quand les téléphones passent par le partage de connexion du PC (« Point d'accès mobile »
// de Windows), tout leur trafic traverse le PC. Le fichier PC compte alors, pour chaque adresse du partage, les octets
// reçus et envoyés (il lit seulement la taille et l'adresse de chaque paquet, jamais son contenu) et envoie ces compteurs.
// Guardian en tire le total depuis le début et le débit du moment. Rien n'est gardé en base.
const bytes = v => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Math.round(Number(v)), 1e15) : null;
function usageSave(p, usage, count, now = Date.now()) {
  p.count = ['on', 'admin', 'error'].includes(count) ? count : null;
  if (!Array.isArray(usage) || !p.scan) return;
  const byIp = new Map(); for (const d of p.devices.values()) if (!d.gone && d.kind !== 'pc') byIp.set(d.ip, d);
  const seen = new Set();
  for (const u of usage.slice(0, MAX_DEVICES)) {
    const ip = lanIp(u?.ip), down = bytes(u?.down), up = bytes(u?.up), d = ip && byIp.get(ip);
    if (!d || down === null || up === null || seen.has(d.id)) continue;
    seen.add(d.id);
    const m = d.meter;
    if (m && down >= m.down && up >= m.up) {
      const dd = down - m.down, du = up - m.up, dt = (now - m.at) / 1000;
      d.down += dd; d.up += du;
      if (dt > 0) d.mbps = Math.round((dd + du) * 8 / dt / 1e4) / 100;
    } else if (!m) { d.down = down; d.up = up; d.mbps = 0; } // premiers chiffres : tout ce que le PC a compté pour cet appareil
    // (compteurs remis à zéro, fichier PC relancé : on garde les totaux et on repart de ces nouveaux chiffres)
    d.meter = {down, up, at: now};
  }
  // Un appareil sans trafic depuis le dernier envoi : débit nul.
  for (const d of byIp.values()) if (d.meter && !seen.has(d.id) && now - d.meter.at > 6000) d.mbps = 0;
  p.usageAt = now;
}
// Un PC branché en ce moment sur l'un des liens de ce compte (écran Appareils de l'application).
function pcLive(s, uid, now = Date.now()) {
  return s.all('SELECT token_hash FROM speed_links WHERE user_id=? AND expires>?', uid, now).some(r => { const p = PC.get(r.token_hash); return !!p && now - p.at < LIVE_MS; });
}
// Ce que la page affiche : les appareils là maintenant, ceux partis il y a peu, et les dernières arrivées et départs.
function devicesView(p, now = Date.now()) {
  if (!p?.scan) return {devices: [], gone: [], events: [], scan: null};
  const show = d => ({id: d.id, kind: d.kind, label: d.label, vendor: d.vendor, ip: d.ip, mac: d.mac, random: d.random, since: d.initial ? null : now - d.first,
    down: d.meter ? d.down : null, up: d.meter ? d.up : null, mbps: d.hotUntil > now ? HOT_MBPS : d.meter ? d.mbps ?? 0 : null, ...(d.hotUntil > now ? {hot: true} : {})});
  const all = [...p.devices.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.first - b.first);
  return {devices: all.filter(d => !d.gone).map(show), gone: all.filter(d => d.gone).slice(-5).map(d => ({...show(d), ago: now - d.left})),
    events: p.events.slice(-6).reverse().map(e => ({type: e.type, ago: now - e.at, label: p.devices.get(e.id)?.label || 'Un appareil'})),
    scan: {...p.scan, age: now - p.scan.at, counting: p.count || null}};
}
// Écran Appareils de l'application : les appareils vus en ce moment par le PC branché sur ce compte, avec leurs données,
// le nom du Wi-Fi et la force du signal lus par Windows (l'écran montre alors ces vrais appareils à la place de la liste de démo).
function pcDevices(s, uid, now = Date.now()) {
  for (const r of s.all('SELECT token_hash FROM speed_links WHERE user_id=? AND expires>? ORDER BY created DESC', uid, now)) {
    const p = PC.get(r.token_hash); if (!p || !(now - p.at < LIVE_MS) || !p.scan) continue;
    const v = devicesView(p, now);
    const w = p.w && !p.w.error ? p.w : null;
    return {medium: p.scan.medium, counting: p.count || null, ssid: w?.ssid || null, signal: w?.signal ?? null, devices: v.devices.filter(d => !['box', 'partage', 'pc'].includes(d.kind)).map(({id, kind, label, down, up, mbps, since, hot}) => ({id, kind, label, down, up, mbps, since, ...(hot ? {hot} : {})}))};
  }
  return null;
}
// Le signal Wi-Fi que le PC branché lit en ce moment (Windows, netsh), pour « Placer ma box ». null sans PC en direct.
function pcWifi(s, uid, now = Date.now()) {
  for (const r of s.all('SELECT token_hash FROM speed_links WHERE user_id=? AND expires>? ORDER BY created DESC', uid, now)) {
    const p = PC.get(r.token_hash); if (!p || !(now - p.at < LIVE_MS) || !p.w || p.w.error || p.w.signal == null) continue;
    return {signal: p.w.signal, computer: p.w.computer || null, ssid: p.w.ssid || null};
  }
  return null;
}
// Régie (« Un appareil consomme beaucoup ») : l'appareil choisi parmi ceux que voit le PC branché « consomme » 5 minutes.
// C'est joué : son débit affiché monte à HOT_MBPS dans l'écran Appareils, rien n'est mesuré ni changé sur le réseau.
const HOT_MBPS = 38, HOT_MS = 5 * 60000;
function heat(s, uid, id, now = Date.now()) {
  for (const r of s.all('SELECT token_hash FROM speed_links WHERE user_id=? AND expires>? ORDER BY created DESC', uid, now)) {
    const p = PC.get(r.token_hash); if (!p || !(now - p.at < LIVE_MS)) continue;
    const d = [...p.devices.values()].find(x => x.id === id && !x.gone && !['box', 'partage', 'pc'].includes(x.kind));
    if (d) { d.hotUntil = now + HOT_MS; return {id: d.id, label: d.label, since: d.initial ? null : d.first}; }
  }
  return null;
}
// Centre d'opérations : les vraies box suivies en direct par un PC branché (« Brancher ce PC »), tous clients confondus.
// Le PC envoie un relevé toutes les 2 secondes en passant par la connexion de la box : s'il se tait plus de 20 secondes,
// c'est que la box ne joint plus Internet (débranchée, coupée) ou que le PC est éteint. L'équipe voit alors la box au rouge,
// avec les derniers appareils connus. On garde une box 15 minutes après son dernier relevé, puis on l'oublie.
// Ni nom d'appareil ni adresse MAC : les mêmes noms anonymes que sur la page du client (« Téléphone ou tablette 2 »).
const TEAM_SILENT_MS = 20000, TEAM_KEEP_MS = 15 * 60000;
function teamLive(s, now = Date.now()) {
  const byUser = new Map();
  for (const [hash, p] of PC) {
    if (!p.at || now - p.at > TEAM_KEEP_MS || (!p.scan && !p.w)) continue;
    const r = s.get('SELECT l.user_id,u.name FROM speed_links l JOIN users u ON u.id=l.user_id WHERE l.token_hash=?', hash);
    if (!r) continue;
    const had = byUser.get(r.user_id);
    if (had && had.p.at >= p.at) continue;
    byUser.set(r.user_id, {p, hash, name: r.name});
  }
  return [...byUser.values()].map(({p, hash, name}) => {
    const silent = now - p.at, down = silent > TEAM_SILENT_MS, net = p.net && now - p.net.at < 90000 ? p.net : null;
    const slow = !down && net && (net.lost > 0 || (net.ms != null && net.ms > 300));
    const parts = String(name || '').trim().split(/\s+/), who = parts[0] ? parts[0] + (parts[1] ? ' ' + parts[1][0].toUpperCase() + '.' : '') : 'Client';
    const all = [...p.devices.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.first - b.first);
    const here = all.filter(d => !d.gone && !['box', 'partage', 'pc'].includes(d.kind));
    const w = p.w && !p.w.error ? p.w : null;
    return {id: crypto.createHash('sha256').update('box|' + hash).digest('hex').slice(0, 10), client: who,
      state: down ? 'down' : slow ? 'slow' : 'ok', since: p.started || p.at, lastSeen: p.at, silentFor: down ? silent : 0,
      medium: p.scan?.medium || (w ? 'wifi' : null), signal: w?.signal ?? null, rxMbps: w?.rxMbps ?? null,
      internet: net ? {ms: net.ms, lost: net.lost, n: net.n} : null,
      box: !!all.find(d => d.kind === 'box' || d.kind === 'partage'), boxKind: all.find(d => d.kind === 'partage') ? 'partage' : 'box',
      count: here.length, devices: here.slice(0, 12).map(d => ({id: d.id, kind: d.kind, label: d.label, mbps: d.meter ? d.mbps ?? 0 : null})),
      events: p.events.slice(-5).reverse().map(e => ({type: e.type, ago: now - e.at, label: p.devices.get(e.id)?.label || 'Un appareil'}))};
  }).sort((a, b) => (a.state === 'down' ? 0 : 1) - (b.state === 'down' ? 0 : 1) || b.lastSeen - a.lastSeen).slice(0, 6);
}

// Ce que Guardian dit d'une opération, en mots simples, à partir de ce que le PC a mesuré.
function opText(op, r, before = []) {
  const ms = r.ms == null ? '' : ' en ' + fmt(r.ms) + ' ms', got = r.lost == null ? '' : ', ' + (4 - r.lost) + ' réponse' + (4 - r.lost > 1 ? 's' : '') + ' sur 4';
  if (op === 'box') {
    if (!r.ok) return r.detail === 'no-gateway' ? 'Ce PC n’a pas trouvé de box sur son réseau : il n’est pas vraiment connecté. Reconnectez le Wi-Fi.' : 'Votre PC ne joint plus la box (' + (r.gateway || 'adresse inconnue') + ') : le souci est entre le PC et la box, donc le Wi-Fi. Rapprochez-vous de la box, ou redémarrez-la.';
    return 'Votre PC joint la box (' + r.gateway + ')' + ms + got + '. ' + (r.lost > 0 || r.ms > 60 ? 'Le Wi-Fi entre le PC et la box est faible ou encombré : rapprochez-vous de la box.' : 'Le Wi-Fi entre le PC et la box va bien.');
  }
  if (op === 'internet') {
    const box = before.find(o => o.op === 'box' && o.ok === true);
    if (!r.ok) return box ? 'La box répond, mais Internet ne répond pas au-delà : c’est la fibre ou le réseau Moov, pas votre Wi-Fi. Guardian peut prévenir Moov.' : 'Internet ne répond pas depuis ce PC. Testez la box pour savoir si c’est le Wi-Fi ou la fibre.';
    return 'Internet répond au-delà de la box' + ms + got + (r.dnsMs == null ? '' : ', et les adresses des sites se trouvent en ' + fmt(r.dnsMs) + ' ms') + '. La ligne fibre marche.';
  }
  if (op === 'dns') return r.ok ? 'J’ai vidé la mémoire des adresses de sites (DNS) de ce PC. Les sites se trouvent de nouveau' + (r.dnsMs == null ? '' : ' en ' + fmt(r.dnsMs) + ' ms') + '.' : 'J’ai vidé la mémoire des adresses de sites (DNS), mais les sites ne se trouvent toujours pas. Testez Internet, ou appelez le 111.';
  if (op === 'wifi') return r.ok ? 'Wi-Fi reconnecté à « ' + (r.ssid || 'votre réseau') + ' ».' : 'Le PC n’a pas réussi à se reconnecter tout seul. Choisissez votre Wi-Fi dans la liste de Windows.';
  return '';
}
// Windows PowerShell 5.1 lit parfois la sortie de netsh (écrite en UTF-8) comme du Windows-1252 : « RÉSEAU » devient
// « RÃ‰SEAU ». Guardian remet le texte d'aplomb : chaque caractère redevient son octet Windows-1252, puis on relit en UTF-8.
// Si le résultat n'est pas de l'UTF-8 valide, le texte est gardé tel quel (un vrai « Ã » dans un nom reste un « Ã »).
const CP1252 = new Map([[0x20AC, 0x80], [0x201A, 0x82], [0x0192, 0x83], [0x201E, 0x84], [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02C6, 0x88], [0x2030, 0x89], [0x0160, 0x8A], [0x2039, 0x8B], [0x0152, 0x8C], [0x017D, 0x8E], [0x2018, 0x91], [0x2019, 0x92], [0x201C, 0x93], [0x201D, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97], [0x02DC, 0x98], [0x2122, 0x99], [0x0161, 0x9A], [0x203A, 0x9B], [0x0153, 0x9C], [0x017E, 0x9E], [0x0178, 0x9F]]);
function unmangle(v) {
  if (typeof v !== 'string' || !/[ÃÂâ][\u0080-\u00BF\u0152-\u2122]/.test(v)) return v;
  const bytes = [];
  for (const ch of v) { const c = ch.codePointAt(0), b = c < 0x100 ? c : CP1252.get(c); if (b === undefined) return v; bytes.push(b); }
  try { return new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(bytes)); } catch { return v; }
}
function wifiSave(row, d) {
  const p = pc(row), now = Date.now();
  // Le PC rend le résultat d'une opération demandée sur la page.
  if (d?.result && typeof d.result === 'object') {
    const r = d.result, o = p.ops.find(x => x.id === r.id && x.state === 'en cours');
    if (o) {
      const res = {ok: r.ok === true, gateway: /^[0-9a-f.:]{3,45}$/i.test(String(r.gateway || '')) ? String(r.gateway) : null, ms: int(r.ms, 0, 60000), lost: int(r.lost, 0, 4), dnsMs: int(r.dnsMs, 0, 60000), ssid: text(r.ssid, 64), detail: text(r.detail, 30)};
      Object.assign(o, {state: 'fait', ok: res.ok, done: now, text: opText(o.op, res, p.ops.filter(x => x !== o && x.state === 'fait'))});
    }
    p.at = now;
    return {ok: true};
  }
  const error = ['location', 'no-wifi', 'netsh'].includes(d?.error) ? d.error : null;
  p.w = error ? {error} : {ssid: text(unmangle(d?.ssid), 64), signal: int(d?.signal, 0, 100), channel: int(d?.channel, 0, 200), band: text(d?.band, 20), radio: text(unmangle(d?.radio), 30), rxMbps: int(d?.rxMbps, 0, 100000), txMbps: int(d?.txMbps, 0, 100000), auth: text(unmangle(d?.auth), 40), computer: text(d?.computer, 40)};
  if (!p.started || now - p.at > TEAM_SILENT_MS) p.started = now;
  p.at = now;
  if (d?.net && typeof d.net === 'object') p.net = {ms: int(d.net.ms, 0, 60000), lost: int(d.net.lost, 0, 10), n: int(d.net.n, 1, 10) || 3, at: now};
  if (d?.scan) scanSave(row, p, d.scan, now);
  usageSave(p, d?.usage, d?.count, now);
  // Surveillance du Wi-Fi (veille-wifi.cjs) : le PC est vivant ; avec le tour du réseau, sa mesure d'Internet.
  // Avec la force du signal lue par Windows et le nombre d'appareils là en ce moment (alertes « signal faible » et « Wi-Fi chargé »).
  const here = p.scan ? [...p.devices.values()].filter(x => !x.gone && !['box', 'partage', 'pc'].includes(x.kind)).length : null;
  if (onBeat) try { onBeat(row, {net: d?.net && typeof d.net === 'object' ? {ms: int(d.net.ms, 0, 60000), lost: int(d.net.lost, 0, 10), n: int(d.net.n, 1, 10)} : null, signal: p.w && !p.w.error ? p.w.signal : null, count: here}); } catch {}
  // Une opération en attente part avec la réponse ; le PC ne sait faire que celles de la liste.
  const next = p.ops.find(x => x.state === 'attente');
  if (next) { next.state = 'en cours'; next.sent = now; }
  for (const x of p.ops) if (x.state === 'en cours' && now - x.sent > 60000) Object.assign(x, {state: 'fait', ok: false, text: 'Le PC n’a pas répondu à temps. Vérifiez que la fenêtre noire est toujours ouverte.'});
  return {ok: true, action: next ? {id: next.id, op: next.op} : null};
}
function wifiRead(row) {
  const p = PC.get(row.token_hash), on = p && Date.now() - p.at < LIVE_MS;
  return {wifi: on && p.w ? {...p.w, at: p.at, age: Date.now() - p.at} : null, connected: !!on, ...(on ? devicesView(p) : {devices: [], gone: [], events: [], scan: null}),
    ops: (p?.ops || []).map(({id, op, state, ok, text: t}) => ({id, op, label: OPS[op].label, state, ok: ok ?? null, text: t || null})),
    available: Object.entries(OPS).map(([id, o]) => ({id, label: o.label, hint: o.hint, confirm: o.confirm || null}))};
}
function queueOp(row, op) {
  if (!OPS[op]) throw new Problem(404, 'Opération inconnue.');
  const p = pc(row);
  if (!(Date.now() - p.at < LIVE_MS)) throw new Problem(409, 'Branchez d’abord ce PC : lancez le fichier « Guardian-Wi-Fi.cmd ».');
  if (p.ops.filter(x => x.state !== 'fait').length >= 3) throw new Problem(429, 'Attendez la fin des opérations en cours.');
  const o = {id: crypto.randomBytes(6).toString('hex'), op, state: 'attente', at: Date.now()};
  p.ops.push(o); p.ops = p.ops.slice(-8);
  return {id: o.id, op, state: o.state, label: OPS[op].label};
}

// Le fichier à double-cliquer : un .cmd qui lance PowerShell (présent sur tout Windows 10 et 11), rien à installer.
// Il ne contient que l'adresse du site et le jeton du lien (valable 30 minutes) ; il s'arrête dès qu'on ferme la fenêtre.
function agent(origin, token) {
  if (!/^https?:\/\/[A-Za-z0-9.:\[\]-]+$/.test(origin) || !/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw new Problem(400, 'Lien de test invalide.');
  const ps = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12",
    "$Host.UI.RawUI.WindowTitle = 'Guardian - Wi-Fi de ce PC'",
    "$url = '" + origin + "/api/test/wifi'; $token = '" + token + "'",
    "Write-Host ''",
    "Write-Host '  Guardian lit le Wi-Fi de ce PC et l''envoie à votre page de test.' -ForegroundColor Cyan",
    "Write-Host '  Toutes les 5 secondes, il compte les appareils de ce Wi-Fi (sans leur nom, sans rien changer).'",
    "Write-Host '  Il ne fait que 4 opérations, quand vous les demandez sur la page :'",
    "Write-Host '  tester la box, tester Internet, réparer le DNS, reconnecter le Wi-Fi.'",
    "Write-Host '  Si « Me prévenir sur WhatsApp » est activé, Guardian vous écrit quand un nouvel appareil arrive'",
    "Write-Host '  ou quand Internet coupe. Toutes les 20 secondes, il mesure aussi Internet (3 petits signaux).'",
    "Write-Host '  Si ce PC partage sa connexion (Point d''accès mobile), il compte aussi les données de chaque appareil connecté à lui.'",
    "Write-Host '  Laissez cette fenêtre ouverte. Fermez-la pour arrêter.'",
    "Write-Host ''",
    "function Field($text, $pattern) { $m = [regex]::Match($text, '(?mi)^\\s*(' + $pattern + ')[^:\\r\\n]*:\\s*(.+?)\\s*$'); if ($m.Success) { $m.Groups[2].Value } else { $null } }",
    "function Send($body) { $json = $body | ConvertTo-Json -Compress -Depth 6; Invoke-RestMethod -Uri $url -Method Post -Headers @{ 'X-Test-Token' = $token } -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 10 -ErrorAction Stop }",
    "function Ping-Host($target, $n) { $p = New-Object Net.NetworkInformation.Ping; $times = @(); $lost = 0; for ($i = 0; $i -lt $n; $i++) { try { $r = $p.Send($target, 1500); if ($r.Status -eq 'Success') { $times += $r.RoundtripTime } else { $lost++ } } catch { $lost++ }; Start-Sleep -Milliseconds 200 }; $avg = $null; if ($times.Count) { $avg = [math]::Round(($times | Measure-Object -Average).Average) }; @{ ms = $avg; lost = $lost } }",
    "function Resolve-Time($name) { try { $sw = [Diagnostics.Stopwatch]::StartNew(); [Net.Dns]::GetHostAddresses($name) | Out-Null; $sw.ElapsedMilliseconds } catch { $null } }",
    // La carte réseau à suivre : la carte Wi-Fi branchée (type 9 = Wi-Fi pour Windows), sinon la route par défaut la moins chère.
    "function Net-Info {",
    "  $nic = $null; $gw = $null; $medium = 'wifi'",
    "  try { $w = Get-NetAdapter -Physical -ErrorAction Stop | Where-Object { $_.Status -eq 'Up' -and ($_.NdisPhysicalMedium -eq 9 -or $_.NdisPhysicalMedium -eq 1) } | Select-Object -First 1",
    "    if ($w) { $r = Get-NetRoute -InterfaceIndex $w.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction Stop | Where-Object { [string]$_.NextHop -ne '0.0.0.0' } | Sort-Object RouteMetric | Select-Object -First 1; if ($r) { $nic = $w.ifIndex; $gw = [string]$r.NextHop } } } catch {}",
    "  if (-not $nic) { try { $r = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction Stop | Where-Object { [string]$_.NextHop -ne '0.0.0.0' } | Sort-Object { [int]$_.RouteMetric + [int]$_.InterfaceMetric } | Select-Object -First 1",
    "    if ($r) { $nic = $r.InterfaceIndex; $gw = [string]$r.NextHop; $a = Get-NetAdapter -InterfaceIndex $nic -ErrorAction SilentlyContinue; if (-not $a -or ($a.NdisPhysicalMedium -ne 9 -and $a.NdisPhysicalMedium -ne 1)) { $medium = 'cable' } } } catch {} }",
    "  if (-not $nic) { return $null }",
    "  @{ nic = $nic; gateway = $gw; medium = $medium }",
    "}",
    "function Run-Op($op) {",
    "  if ($op -eq 'box') { $n = Net-Info; if (-not $n) { return @{ ok = $false; detail = 'no-gateway' } }; $gw = $n.gateway; $r = Ping-Host $gw 4; return @{ ok = ($r.lost -lt 4); gateway = $gw; ms = $r.ms; lost = $r.lost } }",
    "  if ($op -eq 'internet') { $r = Ping-Host '8.8.8.8' 4; return @{ ok = ($r.lost -lt 4); ms = $r.ms; lost = $r.lost; dnsMs = (Resolve-Time 'www.google.com') } }",
    "  if ($op -eq 'dns') { ipconfig /flushdns | Out-Null; $t = Resolve-Time 'www.moov-africa.ci'; return @{ ok = ($t -ne $null); dnsMs = $t } }",
    "  if ($op -eq 'wifi') { $name = Field ((netsh wlan show interfaces) | Out-String) 'Profile|Profil'; if (-not $name) { return @{ ok = $false; detail = 'no-profile' } }; netsh wlan disconnect | Out-Null; Start-Sleep -Seconds 3; netsh wlan connect \"name=$name\" | Out-Null; for ($i = 0; $i -lt 20; $i++) { Start-Sleep -Seconds 1; $s = Field ((netsh wlan show interfaces) | Out-String) 'SSID'; if ($s -and (Test-Connection -ComputerName 8.8.8.8 -Count 1 -Quiet)) { return @{ ok = $true; ssid = $s } } }; return @{ ok = $false; detail = 'timeout' } }",
    "  return $null",
    "}",
    // Le tour du réseau : une sonde à chaque adresse, puis la table des voisins de Windows (lecture seule). Un appareil compte
    // s'il a répondu à la sonde, si Windows vient de le joindre (Reachable), ou s'il était là au tour précédent ; les
    // entrées anciennes (Stale) seules ne comptent pas, pour ne pas montrer d'appareils fantômes.
    // Partage de connexion de Windows (« Point d'accès mobile ») : sa carte virtuelle prend l'adresse 192.168.137.1.
    // Quand il est allumé, Guardian regarde les appareils connectés AU PC (le PC joue le rôle de la box) et compte leurs données.
    "function Hotspot-Info {",
    "  try {",
    "    $a = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.IPAddress -like '192.168.137.*' } | Select-Object -First 1",
    "    if (-not $a) { $v = Get-NetAdapter -IncludeHidden -ErrorAction Stop | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceDescription -match 'Wi-Fi Direct|Hosted Network' } | Select-Object -First 1; if ($v) { $a = Get-NetIPAddress -InterfaceIndex $v.ifIndex -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1 } }",
    "    if (-not $a) { return $null }",
    "    $up = Get-NetAdapter -InterfaceIndex $a.InterfaceIndex -IncludeHidden -ErrorAction SilentlyContinue; if (-not $up -or $up.Status -ne 'Up') { return $null }",
    "    @{ nic = $a.InterfaceIndex; ip = [string]$a.IPAddress; len = [int]$a.PrefixLength }",
    "  } catch { return $null }",
    "}",
    // Le compteur : un petit programme C# (compilé par Windows, rien à installer) écoute la carte du partage et additionne,
    // pour chaque adresse du partage, la taille des paquets reçus et envoyés. Il ne lit que l'en-tête (adresses, taille).
    // Windows exige les droits administrateur pour cette écoute : sans eux, la fenêtre explique comment relancer (clic droit).
    "$script:countCode = @'",
    'using System; using System.Net; using System.Net.Sockets; using System.Threading; using System.Collections.Generic;',
    'public static class GuardianCount {',
    '  static Socket s; static readonly object L = new object(); static Dictionary<uint, long[]> c = new Dictionary<uint, long[]>(); static uint net, mask;',
    '  static uint U(byte[] b, int o) { return ((uint)b[o] << 24) | ((uint)b[o + 1] << 16) | ((uint)b[o + 2] << 8) | b[o + 3]; }',
    '  public static bool Start(string ip, int len) {',
    '    try { mask = len <= 0 ? 0u : 0xFFFFFFFFu << (32 - len); net = U(IPAddress.Parse(ip).GetAddressBytes(), 0) & mask;',
    '      s = new Socket(AddressFamily.InterNetwork, SocketType.Raw, ProtocolType.IP); s.ReceiveBufferSize = 1 << 22;',
    '      s.Bind(new IPEndPoint(IPAddress.Parse(ip), 0)); s.IOControl(IOControlCode.ReceiveAll, BitConverter.GetBytes(1), new byte[4]);',
    '      Thread t = new Thread(Loop); t.IsBackground = true; t.Start(); return true; } catch { return false; } }',
    '  static void Loop() { byte[] b = new byte[65536]; while (true) { int n; try { n = s.Receive(b); } catch { return; }',
    '    if (n < 20 || (b[0] >> 4) != 4) continue; long size = (b[2] << 8) | b[3]; uint src = U(b, 12), dst = U(b, 16);',
    '    bool si = (src & mask) == net, di = (dst & mask) == net; if (si == di) continue;',
    '    lock (L) { uint k = di ? dst : src; long[] v; if (!c.TryGetValue(k, out v)) { if (c.Count >= 64) continue; v = new long[2]; c[k] = v; } v[di ? 0 : 1] += size; } } }',
    '  public static string Snapshot() { lock (L) { List<string> o = new List<string>(); foreach (KeyValuePair<uint, long[]> kv in c) { uint k = kv.Key; o.Add(((k >> 24) & 255) + "." + ((k >> 16) & 255) + "." + ((k >> 8) & 255) + "." + (k & 255) + "=" + kv.Value[0] + "/" + kv.Value[1]); } return string.Join(";", o.ToArray()); } }',
    '}',
    "'@",
    "$script:admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
    "$script:counting = $false; $script:countTried = $false; $script:countNote = $null",
    "function Start-Count($hs) {",
    "  if ($script:counting -or $script:countTried) { return }; $script:countTried = $true",
    "  if (-not $script:admin) {",
    "    $script:countNote = 'admin'",
    "    Write-Host ''; Write-Host '  Ce PC partage sa connexion. Pour compter les données de chaque appareil, Guardian a besoin des droits administrateur :' -ForegroundColor Yellow",
    "    Write-Host '  fermez cette fenêtre, faites un clic droit sur Guardian-Wi-Fi.cmd, puis « Exécuter en tant qu''administrateur », et répondez Oui.' -ForegroundColor Yellow",
    "    Write-Host '  En attendant, Guardian continue sans compter les données.' -ForegroundColor DarkGray",
    "    return",
    "  }",
    "  try { if (-not ('GuardianCount' -as [type])) { Add-Type -TypeDefinition $script:countCode -Language CSharp -ErrorAction Stop }; if ([GuardianCount]::Start($hs.ip, $hs.len)) { $script:counting = $true; $script:countNote = 'on'; Write-Host '  Guardian compte maintenant les données de chaque appareil connecté à ce PC.' -ForegroundColor Green } else { $script:countNote = 'error' } } catch { $script:countNote = 'error' }",
    "  if ($script:countNote -eq 'error') { Write-Host '  Guardian n''a pas pu compter les données sur ce PC (le pare-feu ou l''antivirus bloque peut-être l''écoute).' -ForegroundColor DarkGray }",
    "}",
    "$script:prev = @{}",
    "function Scan-Lan {",
    "  try {",
    "    $hs = Hotspot-Info",
    "    if ($hs) { $nic = $hs.nic; $gw = $hs.ip; $medium = 'hotspot'; Start-Count $hs } else { $n = Net-Info; if (-not $n) { return $null }; $nic = $n.nic; $gw = $n.gateway; $medium = $n.medium }",
    "    $addr = Get-NetIPAddress -InterfaceIndex $nic -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1",
    "    if (-not $addr) { return $null }",
    "    $ip = [string]$addr.IPAddress; $len = [int]$addr.PrefixLength; if ($len -lt 24) { $len = 24 }; if ($len -gt 30) { $len = 30 }",
    "    $o = $ip.Split('.'); $base = $o[0] + '.' + $o[1] + '.' + $o[2]; $size = [int][math]::Pow(2, 32 - $len); $start = [int]$o[3] - ([int]$o[3] % $size)",
    "    $tasks = New-Object 'System.Collections.Generic.List[System.Threading.Tasks.Task]'",
    "    for ($k = $start + 1; $k -lt $start + $size - 1; $k++) { $t = $base + '.' + $k; if ($t -ne $ip) { try { $tasks.Add((New-Object Net.NetworkInformation.Ping).SendPingAsync($t, 500)) } catch {} } }",
    "    try { [Threading.Tasks.Task]::WaitAll($tasks.ToArray(), 2500) | Out-Null } catch {}",
    "    $ok = @{}; foreach ($t in $tasks) { try { if ($t.Status -eq 'RanToCompletion' -and $t.Result.Status -eq 'Success') { $ok[[string]$t.Result.Address] = $true } } catch {} }",
    "    Start-Sleep -Milliseconds 1000",
    "    $self = $null; try { $self = [string](Get-NetAdapter -InterfaceIndex $nic -IncludeHidden -ErrorAction Stop).MacAddress } catch {}",
    "    $now = @{}; $list = @(Get-NetNeighbor -InterfaceIndex $nic -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $a = [string]$_.IPAddress; $a.StartsWith($base + '.') -and $_.LinkLayerAddress -and [string]$_.LinkLayerAddress -ne '00-00-00-00-00-00' -and ([string]$_.State -eq 'Reachable' -or $ok.ContainsKey($a) -or $script:prev.ContainsKey($a)) } | Select-Object -First 80 | ForEach-Object { if ([string]$_.State -eq 'Reachable' -or $ok.ContainsKey([string]$_.IPAddress)) { $now[[string]$_.IPAddress] = $true }; @{ ip = [string]$_.IPAddress; mac = [string]$_.LinkLayerAddress } })",
    "    $script:prev = $now",
    "    return @{ ip = $ip; prefix = $len; gateway = $gw; mac = $self; medium = $medium; devices = $list }",
    "  } catch { return $null }",
    "}",
    "$labels = @{ box = 'Tester la box'; internet = 'Tester Internet'; dns = 'Réparer le DNS'; wifi = 'Reconnecter le Wi-Fi' }",
    // Un tour du réseau toutes les 5 secondes (chronomètre) : un nouvel appareil part vers Guardian dans les secondes qui suivent.
    // La mesure d'Internet (3 petits signaux vers 8.8.8.8) reste toutes les 20 secondes : la règle « instable » compte en tours de 20 s.
    // La fenêtre n'écrit le nombre d'appareils que s'il change (ou toutes les 20 secondes), pour rester lisible.
    "$clock = [Diagnostics.Stopwatch]::StartNew(); $nextScan = 0; $nextNet = 0; $nextSay = 0; $lastCount = -1; $scan = $null",
    "while ($true) {",
    "  if ($clock.ElapsedMilliseconds -ge $nextScan) { $nextScan = $clock.ElapsedMilliseconds + 5000; $fresh = Scan-Lan; if ($fresh) { $scan = $fresh; $count = @($fresh.devices).Count; if ($count -ne $lastCount -or $clock.ElapsedMilliseconds -ge $nextSay) { $where = 'ce Wi-Fi'; if ($fresh.medium -eq 'cable') { $where = 'ce réseau' }; if ($fresh.medium -eq 'hotspot') { $where = 'le partage de ce PC' }; $color = 'Gray'; if ($lastCount -ge 0 -and $count -gt $lastCount) { $color = 'Green' }; Write-Host ('  ' + (Get-Date -Format 'HH:mm:ss') + '  ' + $count + ' appareils vus sur ' + $where) -ForegroundColor $color; $lastCount = $count; $nextSay = $clock.ElapsedMilliseconds + 20000 } } }",
    "  $out = (netsh wlan show interfaces) | Out-String",
    "  $ssid = Field $out 'SSID'",
    "  if ($ssid) {",
    "    $body = @{ ssid = $ssid; signal = ((Field $out 'Signal') -replace '[^0-9]', ''); channel = (Field $out 'Channel|Canal'); band = (Field $out 'Band'); radio = (Field $out 'Radio type|Type de radio'); rxMbps = ((Field $out 'Receive rate|.*ception') -replace '[^0-9.]', ''); txMbps = ((Field $out 'Transmit rate|.*ransmission') -replace '[^0-9.]', ''); auth = (Field $out 'Authentication|Authentification'); computer = $env:COMPUTERNAME }",
    "  } elseif ($out -match 'location|localisation|emplacement') { $body = @{ error = 'location' } }",
    "  elseif ($out -match 'wlansvc|not running|pas en cours') { $body = @{ error = 'netsh' } }",
    "  else { $body = @{ error = 'no-wifi' } }",
    "  if ($script:counting) { $u = @(); foreach ($part in ([GuardianCount]::Snapshot()).Split(';')) { $kv = $part.Split('='); if ($kv.Count -eq 2) { $b = $kv[1].Split('/'); $u += @{ ip = $kv[0]; down = [long]$b[0]; up = [long]$b[1] } } }; $body.usage = $u }",
    "  if ($script:countNote) { $body.count = $script:countNote }",
    "  if ($scan) { $body.scan = $scan; if ($clock.ElapsedMilliseconds -ge $nextNet) { $nextNet = $clock.ElapsedMilliseconds + 20000; $body.net = Ping-Host '8.8.8.8' 3; $body.net.n = 3 } }",
    "  try {",
    "    $resp = Send $body; $scan = $null",
    "    if ($ssid) { if ($body.net) { Write-Host ('  ' + (Get-Date -Format 'HH:mm:ss') + '  ' + $ssid + '  signal ' + $body.signal + ' %') } }",
    "    elseif ($body.error -eq 'location') { Write-Host '  Windows cache le nom du Wi-Fi : activez la Localisation (Paramètres > Confidentialité et sécurité > Localisation).' -ForegroundColor Yellow }",
    "    else { Write-Host '  Ce PC n''est pas connecté en Wi-Fi.' -ForegroundColor Yellow }",
    "    $a = $resp.action",
    "    if ($a -and $labels.ContainsKey([string]$a.op)) {",
    "      Write-Host ('  Guardian : ' + $labels[[string]$a.op] + '...') -ForegroundColor Cyan",
    "      $res = Run-Op ([string]$a.op); $res.id = [string]$a.id",
    "      for ($k = 0; $k -lt 10; $k++) { try { Send @{ result = $res } | Out-Null; break } catch { Start-Sleep -Seconds 2 } }",
    "      Write-Host '  Résultat envoyé à la page.' -ForegroundColor Cyan",
    "    }",
    "  } catch {",
    "    $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch {}",
    "    if ($code -eq 404) { Write-Host ''; Write-Host '  Ce lien de test a expiré. Rouvrez « Tester ma connexion » et rebranchez ce PC.' -ForegroundColor Yellow; Read-Host '  Appuyez sur Entrée pour fermer'; exit }",
    "    Write-Host '  Pas de réponse de Guardian, nouvel essai dans 2 secondes.' -ForegroundColor DarkGray",
    "  }",
    "  Start-Sleep -Seconds 2",
    "}"
  ].join('\r\n');
  // Partie 1 (cmd) : relance ce même fichier dans PowerShell, à partir de la ligne repère. Partie 2 : le script ci-dessus.
  // Le chemin du fichier passe par une variable : une apostrophe dans le nom d'un dossier ne casse plus le lancement.
  return ['@echo off', 'title Guardian - Wi-Fi de ce PC', 'set "GFILE=%~f0"',
    "powershell -NoProfile -ExecutionPolicy Bypass -Command \"$t = Get-Content -LiteralPath $env:GFILE -Raw -Encoding UTF8; $i = $t.IndexOf('#GUARDIAN' + '-PS#'); Invoke-Expression $t.Substring($i)\"",
    'if errorlevel 1 pause', 'exit /b', '#GUARDIAN-PS#', ps, ''].join('\r\n');
}

// Pour la page de test : le prénom du client et d'où vient le lien, rien d'autre.
function info(s, row) {
  const u = s.get('SELECT name FROM users WHERE id=?', row.user_id);
  let st = journey.get(s, row.user_id); if (!st) { st = journey.seed(); journey.put(s, row.user_id, st); }
  return {name: String(u?.name || '').split(' ')[0], whatsapp: !!row.phone, plan: st?.plan?.mbps || null, expires: row.expires, tests: row.tests, maxTests: MAX_TESTS,
    scenarios: Object.entries(SCENARIOS).map(([id, f]) => ({id, label: f.label, hint: f.hint, down: f.down ?? 0, add: f.add ?? 0, jitter: f.jitter ?? 0, loss: f.loss ?? 100, cut: !!f.cut, signal: f.signal ?? 1}))};
}

module.exports = {heat, HOT_MBPS, HOT_MS, unmangle, place, pcLive, pcDevices, pcWifi, teamLive, TEAM_SILENT_MS, TEAM_KEEP_MS, _pc: PC, usageSave, setOnScan: f => { onScan = f || null; }, setOnBeat: f => { onBeat = f || null; }, migrate, link, open, clean, verdict, record, info, wifiSave, wifiRead, queueOp, opText, OPS, agent, vendorName, VENDORS, MAX_KEPT,
  setVendorFetch: f => { vendorFetch = f || ((...a) => fetch(...a)); VENDOR_QUEUE.length = 0; vendorLast = 0; }, simulate, preview, network, SCENARIOS, NETWORK, POOL, SAMPLE, MAX_UPLOAD, LINK_MS, MAX_TESTS};
