'use strict';
// Test de sécurité du 2026-12-11 : limites d'essais derrière Render (Cloudflare devant), mot de passe deviné compte par compte,
// requêtes au format inattendu, adresse mal encodée et export CSV du Centre.
const {test} = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const {createGuardianServer} = require('./pilot-server.cjs');

async function start(options = {}) {
  const server = createGuardianServer({db: ':memory:', env: {}, noJekoProbe: true, onError: () => {}, ...options}), s = server.guardianStore;
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {server, s, port: server.address().port, close: () => new Promise(r => server.close(r))};
}
// http.request plutôt que fetch : fetch interdit de choisir l'en-tête Host, nécessaire pour jouer l'hébergeur.
function call(port, method, route, {headers = {}, body} = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request({host: '127.0.0.1', port, method, path: route, headers: {...(data ? {'Content-Type': 'application/json', 'Content-Length': data.length} : {}), ...headers}}, res => {
      const parts = [];res.on('data', c => parts.push(c));res.on('end', () => resolve({status: res.statusCode, headers: res.headers, text: Buffer.concat(parts).toString()}));
    });
    req.on('error', reject);if (data) req.write(data);req.end();
  });
}
const hosted = {Host: 'fg.test', 'X-Forwarded-Proto': 'https', Origin: 'https://fg.test'};

test('derrière Render, un X-Real-IP inventé ne contourne plus la limite d’essais : l’adresse vient de Cloudflare', async () => {
  const {port, close} = await start({proxy: true, origin: 'https://fg.test'});
  try {
    const statuses = [];
    for (let i = 0; i < 16; i++) {
      const r = await call(port, 'POST', '/api/auth/login', {headers: {...hosted, 'CF-Connecting-IP': '41.202.1.9', 'X-Real-IP': '10.0.0.' + i, 'X-Forwarded-For': '10.1.0.' + i + ', 104.22.17.40'}, body: {email: 'personne' + i + '@example.test', password: 'mauvais-mot-de-passe'}});
      statuses.push(r.status);
    }
    assert.deepEqual(statuses.slice(0, 15), Array(15).fill(401));
    assert.equal(statuses[15], 429, 'la 16e tentative de la même personne est freinée malgré les fausses adresses');
    // Un autre visiteur (autre adresse Cloudflare) n'est pas puni à sa place : les jurés ne partagent plus l'adresse de Cloudflare.
    const other = await call(port, 'POST', '/api/auth/login', {headers: {...hosted, 'CF-Connecting-IP': '41.202.1.10', 'X-Forwarded-For': '41.202.1.10, 104.22.17.40'}, body: {email: 'autre@example.test', password: 'mauvais-mot-de-passe'}});
    assert.equal(other.status, 401);
  } finally { await close(); }
});

test('mot de passe deviné : 20 échecs en 15 minutes sur un compte, puis attente, même en changeant d’adresse ; le bon mot de passe ne passe pas non plus', async () => {
  const {s, port, close} = await start({proxy: true, origin: 'https://fg.test'});
  try {
    await s.register({email: 'direction@example.test', name: 'Direction', password: 'le-vrai-mot-de-passe-2026'});
    for (let i = 0; i < 20; i++) {
      const r = await call(port, 'POST', '/api/auth/login', {headers: {...hosted, 'CF-Connecting-IP': '41.1.' + Math.floor(i / 10) + '.' + i}, body: {email: 'Direction@example.test', password: 'essai-' + i}});
      assert.equal(r.status, 401);
    }
    const blocked = await call(port, 'POST', '/api/auth/login', {headers: {...hosted, 'CF-Connecting-IP': '41.9.9.9'}, body: {email: 'direction@example.test', password: 'le-vrai-mot-de-passe-2026'}});
    assert.equal(blocked.status, 429);
    assert.match(JSON.parse(blocked.text).error, /quart d’heure/);
    // Un autre compte n'est pas touché.
    await s.register({email: 'awa@example.test', name: 'Awa', password: 'awa-mot-de-passe-2026'});
    const awa = await call(port, 'POST', '/api/auth/login', {headers: {...hosted, 'CF-Connecting-IP': '41.9.9.9'}, body: {email: 'awa@example.test', password: 'awa-mot-de-passe-2026'}});
    assert.equal(awa.status, 200);
  } finally { await close(); }
});

test('un bon mot de passe après quelques erreurs passe toujours (les échecs ne bloquent qu’au-delà de 20)', async () => {
  const {s, port, close} = await start();
  try {
    await s.register({email: 'kader@example.test', name: 'Kader', password: 'kader-mot-de-passe-2026'});
    for (let i = 0; i < 3; i++) assert.equal((await call(port, 'POST', '/api/auth/login', {headers: {Host: '127.0.0.1:' + port}, body: {email: 'kader@example.test', password: 'faux-' + i}})).status, 401);
    assert.equal((await call(port, 'POST', '/api/auth/login', {headers: {Host: '127.0.0.1:' + port}, body: {email: 'kader@example.test', password: 'kader-mot-de-passe-2026'}})).status, 200);
  } finally { await close(); }
});

test('valeur d’un type inattendu (tableau, objet) : refus propre 400, jamais « Erreur interne »', async () => {
  const {s, port, close} = await start();
  try {
    await s.register({email: 'fatou@example.test', name: 'Fatou', password: 'fatou-mot-de-passe-2026'});
    require('./operator-store.cjs').grant(s, 'fatou@example.test', 'supervisor');
    const login = await call(port, 'POST', '/api/auth/login', {headers: {Host: '127.0.0.1:' + port}, body: {email: 'fatou@example.test', password: 'fatou-mot-de-passe-2026'}});
    const cookie = login.headers['set-cookie'].map(c => c.split(';')[0]).join('; '), csrf = JSON.parse(login.text).user.csrf;
    for (const route of ['/api/noc/echanges', '/api/noc/reclamations']) for (const id of [[1], {a: 1}, undefined]) {
      const r = await call(port, 'POST', route, {headers: {Host: '127.0.0.1:' + port, Cookie: cookie, 'X-CSRF-Token': csrf}, body: {id, to: 'prete', outcome: 'rappel'}});
      assert.ok(r.status >= 400 && r.status < 500, route + ' ' + JSON.stringify(id) + ' → ' + r.status + ' ' + r.text);
    }
  } finally { await close(); }
});

test('adresse mal encodée : refus 400, pas d’erreur interne', async () => {
  const {port, close} = await start();
  try { assert.equal((await call(port, 'GET', '/codex/%E0%A4%A', {headers: {Host: '127.0.0.1:' + port}})).status, 400); }
  finally { await close(); }
});

test('export CSV du Centre : une cellule qui commence par = + - @ ne devient jamais une formule dans Excel', () => {
  const src = fs.readFileSync(path.join(__dirname, 'noc-command-view.js'), 'utf8'), m = src.match(/const cell=(v=>\{[^}]*\})/);
  assert.ok(m, 'fonction cell de l’export CSV introuvable');
  const cell = eval(m[1]);
  assert.equal(cell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(cell('+225 07'), '"\'+225 07"');
  assert.equal(cell('@SUM(1)'), '"\'@SUM(1)"');
  assert.equal(cell('Panne Yopougon'), '"Panne Yopougon"');
  assert.equal(cell(null), '""');
});
