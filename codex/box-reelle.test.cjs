'use strict';
// Vraie box en direct dans le Centre d'opérations : le PC branché sur le Wi-Fi d'un client (« Brancher ce PC ») envoie ses
// relevés ; l'équipe Moov voit la box, ses appareils (noms anonymes), le signal et Internet, et la box passe au rouge
// quand le PC se tait (box débranchée). Un client ne voit jamais cette carte.
const {test} = require('node:test'), assert = require('node:assert/strict');
const VT = require('./vrai-test.cjs'), O = require('./operator-store.cjs');
const {createGuardianServer} = require('./pilot-server.cjs');

async function setup() {
  const server = createGuardianServer({db: ':memory:', env: {}, onError: () => {}}), s = server.guardianStore;
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const register = async (email, name) => {
    const res = await fetch(base + '/api/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email, password: 'mot-de-passe-1234', name})});
    const {user} = await res.json(); return {user, cookie: res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')};
  };
  const login = async email => {
    const res = await fetch(base + '/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email, password: 'mot-de-passe-1234'})});
    const {user} = await res.json(); return {user, cookie: res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')};
  };
  const get = async (who, p) => { const r = await fetch(base + '/api' + p, {headers: {Cookie: who.cookie}}); return {status: r.status, data: await r.json()}; };
  const wifi = (token, body) => fetch(base + '/api/test/wifi', {method: 'POST', headers: {'X-Test-Token': token, 'Content-Type': 'application/json'}, body: JSON.stringify(body)}).then(r => r.json());
  return {server, s, base, register, login, get, wifi, close: () => { VT._pc.clear(); server.close(); }};
}
const SCAN = (extra = []) => ({ip: '192.168.1.20', prefix: 24, gateway: '192.168.1.1', mac: '3c-91-80-11-22-33', medium: 'wifi',
  devices: [{ip: '192.168.1.1', mac: 'fc-3f-fc-00-00-01'}, {ip: '192.168.1.20', mac: '3c-91-80-11-22-33'}, {ip: '192.168.1.31', mac: '5a-11-22-33-44-55'}, ...extra]});

test('Centre d’opérations : la vraie box apparaît en direct, avec ses appareils, son signal et Internet', async () => {
  const t = await setup();
  try {
    const client = await t.register('awa@example.test', 'Awa Koné'), op = await t.register('chef@example.test', 'Chef Réseau');
    O.grant(t.s, 'chef@example.test', 'supervisor');
    const chef = await t.login('chef@example.test');
    assert.deepEqual((await t.get(chef, '/noc/workspace')).data.realBoxes, [], 'aucun PC branché : pas de carte');
    const l = VT.link(t.s, client.user.id);
    await t.wifi(l.token, {ssid: 'MTN_TEST', signal: '78', rxMbps: '144', scan: SCAN(), net: {ms: 42, lost: 0, n: 3}});
    const [b] = (await t.get(chef, '/noc/workspace')).data.realBoxes;
    assert.equal(b.client, 'Awa K.', 'prénom et initiale seulement');
    assert.equal(b.state, 'ok'); assert.equal(b.signal, 78); assert.deepEqual(b.internet, {ms: 42, lost: 0, n: 3});
    assert.equal(b.count, 1, 'la box et le PC ne comptent pas comme appareils');
    assert.equal(b.devices[0].label, 'Téléphone ou tablette');
    assert.ok(!JSON.stringify(b).includes('MTN_TEST') && !JSON.stringify(b).includes('5a:11'), 'ni nom du Wi-Fi ni adresse MAC');
    assert.equal(b.box, true);
    // Le client ne voit pas l'espace équipe.
    assert.equal((await t.get(client, '/noc/workspace')).status, 403);
  } finally { t.close(); }
});

test('Box débranchée : le PC se tait, la box passe au rouge avec les derniers appareils connus, puis revient', () => {
  const s = {get: () => ({user_id: 'u1', name: 'Yao Kouassi'})}, row = {token_hash: 'h-box-1', user_id: 'u1'};
  VT._pc.clear();
  VT.wifiSave(row, {ssid: 'X', signal: '60', scan: SCAN(), net: {ms: 500, lost: 1, n: 3}});
  let [b] = VT.teamLive(s);
  assert.equal(b.state, 'slow', 'un signal perdu ou plus de 300 ms : connexion lente');
  const later = Date.now() + VT.TEAM_SILENT_MS + 5000;
  [b] = VT.teamLive(s, later);
  assert.equal(b.state, 'down'); assert.ok(b.silentFor > VT.TEAM_SILENT_MS); assert.equal(b.count, 1, 'derniers appareils connus gardés');
  assert.deepEqual(VT.teamLive(s, Date.now() + VT.TEAM_KEEP_MS + 1000), [], 'oubliée après 15 minutes sans relevé');
  // La box est rebranchée : le PC réécrit, la box repasse au vert, « en ligne depuis » repart de zéro.
  const p = VT._pc.get('h-box-1'); p.at -= VT.TEAM_SILENT_MS + 5000; p.started -= 600000;
  VT.wifiSave(row, {ssid: 'X', signal: '60', net: {ms: 40, lost: 0, n: 3}});
  [b] = VT.teamLive(s);
  assert.equal(b.state, 'ok'); assert.ok(Date.now() - b.since < 2000);
  VT._pc.clear();
});
