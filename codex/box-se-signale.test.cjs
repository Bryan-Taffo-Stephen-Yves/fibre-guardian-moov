'use strict';
// La box se signale toute seule : quand le PC branché sur le Wi-Fi du client se tait une minute (box coupée ou débranchée),
// Guardian ouvre lui-même le dossier de panne dans le Centre d'opérations, le dit au client sur WhatsApp (« pas besoin d'appeler »),
// et note dans le dossier le retour de la box. Jamais deux dossiers pour la même coupure.
const {test} = require('node:test'), assert = require('node:assert/strict');
const {Store} = require('./pilot-store.cjs'), {createGuardianServer} = require('./pilot-server.cjs'), {seedDemo, DEMO} = require('./seed-demo.cjs');
const VT = require('./vrai-test.cjs'), VW = require('./veille-wifi.cjs'), N = require('./noc-store.cjs'), J = require('./journey-store.cjs');

async function setup() {
  const store = new Store(':memory:'), server = createGuardianServer({store, env: {}, onError: () => {}});
  const saved = process.env[DEMO.admin.env]; process.env[DEMO.admin.env] = 'direction-test-2026';
  try { await seedDemo(store); } finally { if (saved === undefined) delete process.env[DEMO.admin.env]; else process.env[DEMO.admin.env] = saved; }
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = async (p, token, body) => (await fetch(base + '/api/test/' + p, {method: 'POST', headers: {'X-Test-Token': token, 'Content-Type': 'application/json'}, body: JSON.stringify(body)})).json();
  const uid = email => store.get('SELECT id FROM users WHERE email=?', email).id;
  return {store, page, awa: uid(DEMO.client.email), chef: uid(DEMO.admin.email), close: () => server.close()};
}
const WIFI = {ssid: 'MOOV-FIBRE-2A4F', signal: '70', computer: 'PC-SALON'};
const boxDossiers = (s, uid) => s.all("SELECT * FROM noc_incidents WHERE reporter=? AND source='box'", uid);

test('Box débranchée : Guardian ouvre le dossier lui-même, prévient le client, puis note le retour de la box', async () => {
  VT.setVendorFetch(async () => ({ok: false, status: 404, text: async () => ''}));
  const t = await setup();
  try {
    const l = VT.link(t.store, t.awa), sent = [];
    const cfg = {provider: 'greenapi', id: '1', token: 't', url: 'https://wa.test', clients: [], list: []};
    const fetchImpl = async (url, o) => { sent.push(JSON.parse(o.body).message); return {ok: true, status: 200, json: async () => ({})}; };
    t.store.run('INSERT INTO wa_accounts VALUES(?,?,?)', t.awa, '2250701020304', Date.now());
    await t.page('veille', l.token, {on: true});
    await t.page('wifi', l.token, {...WIFI});
    const last = VW.BEATS.get(t.awa).at;
    assert.equal(boxDossiers(t.store, t.awa).length, 0);

    // Une minute de silence : un seul dossier, ouvert par Guardian, visible par l'équipe Moov.
    await VW.check(t.store, () => cfg, {now: last + 70000, fetchImpl});
    await VW.check(t.store, () => cfg, {now: last + 90000, fetchImpl});
    const rows = boxDossiers(t.store, t.awa);
    assert.equal(rows.length, 1, 'un seul dossier pour une coupure');
    assert.match(rows[0].title, /^Box muette, détectée par Guardian$/);
    assert.match(rows[0].description, /Box muette depuis \d+ h \d\d/);
    assert.equal(rows[0].mode, 'demo');
    const ev = t.store.get("SELECT * FROM noc_events WHERE incident_id=? AND kind='received'", rows[0].id);
    assert.match(ev.public_text, /Guardian a vu que votre box ne répond plus/);
    assert.equal(ev.actor, null, 'ouvert par Guardian, pas par le client');
    // Le client le voit dans son parcours, comme un signalement.
    const st = J.get(t.store, t.awa);
    assert.equal(st.incidents[0].channel, 'box');
    // Seule la propriétaire voit ce dossier (ce n'est pas une panne du quartier) : ni les voisins ni leurs notifications.
    assert.equal(N.client(t.store, t.awa).incidents.find(i => i.id === rows[0].id)?.source, 'box');
    const seg = t.store.get('SELECT segment_id FROM noc_members WHERE user_id=?', t.awa)?.segment_id || rows[0].segment_id;
    const voisin = t.store.get('SELECT user_id FROM noc_members WHERE segment_id=? AND user_id<>?', seg, t.awa);
    assert.ok(voisin, 'la démo a des voisins sur le même tronçon');
    assert.ok(!N.client(t.store, voisin.user_id).incidents.some(i => i.id === rows[0].id), 'le voisin ne voit pas la box d’Awa');
    const notified = t.store.all('SELECT DISTINCT n.user_id FROM noc_notifications n JOIN noc_events e ON e.id=n.event_id WHERE e.incident_id=?', rows[0].id).map(r => r.user_id);
    assert.deepEqual(notified, [t.awa], 'seule Awa est prévenue');
    // Le message WhatsApp donne la référence du dossier et dit qu'il n'y a pas besoin d'appeler.
    assert.equal(sent.length, 1);
    assert.match(sent[0], new RegExp('Guardian a ouvert le dossier ' + N.ref(rows[0].id) + ' pour vous'));
    assert.match(sent[0], /pas besoin d’appeler/);
    assert.match(sent[0], /PC qui surveille est éteint/, 'toujours honnête : un PC éteint se tait aussi');

    // Le Centre d'opérations (Direction) voit le dossier dans sa file.
    const o = require('./noc-workspace.cjs').overview(t.store, t.chef);
    assert.ok(o.queue.some(i => JSON.stringify(i).includes(rows[0].id)), 'le dossier est dans la file de l’équipe');

    // La box revient : WhatsApp « revenue » et une ligne dans le dossier.
    const back = VW.beat(t.store, t.awa, {}, last + 4 * 60000);
    assert.equal(back[0].kind, 'retour');
    const backEv = t.store.all("SELECT * FROM noc_events WHERE incident_id=? AND kind='box.back'", rows[0].id);
    assert.equal(backEv.length, 1);
    assert.match(backEv[0].public_text, /La box répond de nouveau depuis \d+ h \d\d \(coupée 4 minutes\)/);

    // Nouvelle coupure alors que le dossier est encore ouvert : pas de deuxième dossier, le message ordinaire.
    const again = VW.BEATS.get(t.awa).at;
    await VW.check(t.store, () => cfg, {now: again + 70000, fetchImpl});
    assert.equal(boxDossiers(t.store, t.awa).length, 1, 'pas de dossier en double');
    assert.match(sent.at(-1), /Regardez le voyant de la box/);
  } finally { t.close(); VT.setVendorFetch(null); VW.BEATS.clear(); }
});

test('Box muette : le texte de coupure reste le même quand aucun dossier n’est ouvert', () => {
  assert.doesNotMatch(VW.textDown(Date.now()), /dossier/);
  assert.match(VW.textDown(Date.now(), 'AB12CD'), /dossier AB12CD pour vous/);
});
