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
    N.notifications(t.store, voisin.user_id);
    const notified = t.store.all('SELECT DISTINCT n.user_id FROM noc_notifications n JOIN noc_events e ON e.id=n.event_id WHERE e.incident_id=?', rows[0].id).map(r => r.user_id);
    assert.deepEqual(notified, [t.awa], 'seule Awa est prévenue, même quand le voisin ouvre ses messages');
    assert.ok(!N.activity(t.store, 0).incidents.some(i => i.id === rows[0].id), 'pas de WhatsApp ni d’alerte « panne du quartier » aux voisins');
    const ville = require('./ville.cjs').snapshot(t.store, voisin.user_id).quartiers.find(q => q.id === rows[0].segment_id);
    assert.equal(ville.etape, null, 'la carte de la ville ne montre pas la box d’Awa comme une panne du quartier');
    // Le message WhatsApp donne la référence du dossier et dit qu'il n'y a pas besoin d'appeler.
    assert.equal(sent.length, 1);
    assert.match(sent[0], new RegExp('Guardian a ouvert le dossier ' + N.ref(rows[0].id) + ' pour vous'));
    assert.match(sent[0], /pas besoin d’appeler/);
    assert.match(sent[0], /PC qui surveille est éteint/, 'toujours honnête : un PC éteint se tait aussi');

    // Le Centre d'opérations (Direction) voit le dossier dans sa file.
    const o = require('./noc-workspace.cjs').overview(t.store, t.chef);
    assert.ok(o.queue.some(i => JSON.stringify(i).includes(rows[0].id)), 'le dossier est dans la file de l’équipe');

    // Pendant que le dossier est ouvert, une nouvelle coupure n'en ouvre pas un deuxième.
    assert.equal(VW.openDossier(t.store, t.awa, Date.now()), null, 'pas de dossier en double');

    // La box revient avant le départ d'un technicien : une ligne dans le dossier, et Guardian le ferme (rien à réparer).
    const back = VW.beat(t.store, t.awa, {}, last + 4 * 60000);
    assert.equal(back[0].kind, 'retour');
    const backEv = t.store.all("SELECT * FROM noc_events WHERE incident_id=? AND kind='box.back'", rows[0].id);
    assert.equal(backEv.length, 1);
    assert.match(backEv[0].public_text, /La box répond de nouveau depuis \d+ h \d\d \(coupée 4 minutes\)/);
    assert.equal(t.store.get('SELECT status FROM noc_incidents WHERE id=?', rows[0].id).status, 'closed');
    assert.equal(J.get(t.store, t.awa).incidents.find(i => i.id === rows[0].id).status, 'resolved', 'le parcours du client n’est plus bloqué');
    assert.equal(J.sharedFault(t.store, t.awa), null, 'l’accueil ne dit plus « Votre box ne répond plus »');

    // Le *144# marche de nouveau, et une nouvelle coupure ouvre un nouveau dossier.
    const again = VW.BEATS.get(t.awa).at;
    await VW.check(t.store, () => cfg, {now: again + 70000, fetchImpl});
    assert.equal(boxDossiers(t.store, t.awa).length, 2, 'nouvelle coupure, nouveau dossier');
    assert.match(sent.at(-1), /Guardian a ouvert le dossier/);
  } finally { t.close(); VT.setVendorFetch(null); VW.BEATS.clear(); }
});

test('Box muette : l’équipe Moov reçoit une consigne claire (appeler le client d’abord), pas « vérification terrain »', async () => {
  VT.setVendorFetch(async () => ({ok: false, status: 404, text: async () => ''}));
  const t = await setup();
  try {
    const l = VT.link(t.store, t.awa);
    await t.page('veille', l.token, {on: true});
    await t.page('wifi', l.token, {...WIFI});
    const last = VW.BEATS.get(t.awa).at;
    await VW.check(t.store, () => null, {now: last + 70000});
    const row = boxDossiers(t.store, t.awa)[0];
    // Mesures du quartier périmées : Guardian ne dit pas « le quartier va bien » (ni dans le plan, ni au téléphone).
    N.scan(t.store);
    assert.equal(N.overview(t.store, t.chef).incidents.find(x => x.id === row.id).plan.cause, 'UNKNOWN');
    assert.doesNotMatch(require('./appels.cjs').call(t.store, t.awa, {type: 'start'}).lines.join(' '), /va bien/);
    t.store.run("UPDATE noc_incidents SET status='reported',plan=NULL WHERE id=?", row.id);
    N.refreshTelemetry(t.store); // mesures du quartier fraîches : « le quartier va bien » n'est dit que sur des mesures récentes
    N.scan(t.store);
    const i = N.overview(t.store, t.chef).incidents.find(x => x.id === row.id);
    assert.equal(i.status, 'proposed');
    assert.equal(i.plan.cause, 'BOX_SILENT');
    assert.match(i.plan.title, /Box d’un seul client muette, le quartier va bien/);
    assert.match(i.plan.first, /^D’abord, appelez le client/);
    assert.match(i.plan.steps[0], /^Appeler le client/);
    assert.match(i.plan.steps[2], /Guardian ferme le dossier tout seul/);
    assert.equal(i.plan.dispatch, true, 'un technicien reste proposé si la box ne revient pas');
    // Le serveur vocal, si le client appelle Moov : sa box, pas une panne du quartier, et pas « vous n'avez rien à faire ».
    const voix = require('./appels.cjs').call(t.store, t.awa, {type: 'start'});
    assert.match(voix.lines.join(' '), /votre box ne répond plus\. Votre quartier, lui, va bien/);
    assert.doesNotMatch(voix.lines.join(' '), /coupé dans votre quartier|rien à faire/);
    // Technicien affecté : le serveur vocal dit où il en est.
    const v1 = N.overview(t.store, t.chef).incidents.find(x => x.id === row.id);
    N.operate(t.store, t.chef, {type: 'approve', id: v1.id, version: v1.version, note: 'Client injoignable'});
    const v2 = N.overview(t.store, t.chef).incidents.find(x => x.id === row.id);
    N.operate(t.store, t.chef, {type: 'dispatch', id: v2.id, version: v2.version, technician: v2.plan.team.id, safety: true});
    const voix2 = require('./appels.cjs').call(t.store, t.awa, {type: 'start'}).lines.join(' ');
    assert.match(voix2, /Un technicien est affecté/);
    assert.doesNotMatch(voix2, /un conseiller Moov vous appelle/);
  } finally { VW.BEATS.clear(); t.close(); }
});

test('Box déjà muette, puis panne du quartier validée : un seul dossier ; box encore muette après la réparation : dossier rouvert', async () => {
  VT.setVendorFetch(async () => ({ok: false, status: 404, text: async () => ''}));
  const t = await setup();
  try {
    const l = VT.link(t.store, t.awa);
    await t.page('veille', l.token, {on: true});
    await t.page('wifi', l.token, {...WIFI});
    const last = VW.BEATS.get(t.awa).at;
    await VW.check(t.store, () => null, {now: last + 70000});
    const box = boxDossiers(t.store, t.awa)[0];
    assert.ok(box, 'le dossier de la box est ouvert');
    assert.ok(J.active(J.get(t.store, t.awa)), 'le client voit « Votre box ne répond plus »');
    const seg = t.store.get('SELECT segment_id FROM noc_members WHERE user_id=?', t.awa).segment_id;
    N.operate(t.store, t.chef, {type: 'simulate', segment: seg, scenario: 'fiber'});
    const qid = t.store.get("SELECT id FROM noc_incidents WHERE segment_id=? AND source='telemetry' AND status NOT IN ('resolved','closed')", seg).id;
    // Détectée mais pas encore validée : rien ne change pour la box (pas un mot d'une panne non validée).
    assert.notEqual(t.store.get('SELECT status FROM noc_incidents WHERE id=?', box.id).status, 'closed');
    let q = N.overview(t.store, t.chef).incidents.find(x => x.id === qid);
    if (q.status === 'reported') { N.operate(t.store, t.chef, {type: 'analyze', id: q.id, version: q.version}); q = N.overview(t.store, t.chef).incidents.find(x => x.id === qid); }
    N.operate(t.store, t.chef, {type: 'approve', id: q.id, version: q.version, note: 'Validé'});
    assert.equal(t.store.get('SELECT status FROM noc_incidents WHERE id=?', box.id).status, 'closed', 'rattaché au quartier à la validation');
    const ev = t.store.get("SELECT * FROM noc_events WHERE incident_id=? AND kind='closed'", box.id);
    assert.match(ev.public_text, /à cause de la panne de votre quartier/);
    assert.equal(JSON.parse(ev.detail).merged, qid);
    const st = J.get(t.store, t.awa);
    assert.equal(st.incidents.find(i => i.id === box.id).status, 'resolved', 'le parcours du client ne garde pas la box muette');
    assert.ok(!J.active(st), 'plus de « Votre box ne répond plus »');
    assert.ok(J.sharedFault(t.store, t.awa), 'le client suit la panne du quartier');
    const journal = JSON.stringify(require('./superviseur.cjs').bilan(t.store, t.chef));
    assert.match(journal, /est rattachée au dossier de la panne du quartier/);
    // Le quartier est réparé, mais la box d'Awa reste muette : Guardian rouvre un dossier de box, sans nouveau WhatsApp.
    await VW.check(t.store, () => null, {now: last + 100000});
    assert.equal(boxDossiers(t.store, t.awa).filter(r => r.status !== 'closed').length, 0, 'pas tant que le quartier est en panne');
    t.store.run("UPDATE noc_incidents SET status='resolved' WHERE id=?", qid);
    await VW.check(t.store, () => null, {now: last + 130000});
    const open = boxDossiers(t.store, t.awa).filter(r => r.status !== 'closed');
    assert.equal(open.length, 1, 'un nouveau dossier de box, pour que l’équipe rappelle le client');
    await VW.check(t.store, () => null, {now: last + 160000});
    assert.equal(boxDossiers(t.store, t.awa).filter(r => r.status !== 'closed').length, 1, 'un seul');
    // La box revient : ce dossier se ferme tout seul.
    await t.page('wifi', l.token, {...WIFI});
    assert.equal(t.store.get('SELECT status FROM noc_incidents WHERE id=?', open[0].id).status, 'closed');
  } finally { VW.BEATS.clear(); t.close(); }
});

test('Box muette pendant une panne du quartier : pas de dossier en plus, et les appels évités ne bougent pas', async () => {
  VT.setVendorFetch(async () => ({ok: false, status: 404, text: async () => ''}));
  const t = await setup();
  try {
    const seg = t.store.get('SELECT segment_id FROM noc_members WHERE user_id=?', t.awa).segment_id, now = Date.now();
    t.store.run("INSERT INTO noc_incidents(id,segment_id,source,mode,status,title,description,created,updated) VALUES('panne-q',?,'telemetry','demo','dispatched','Panne de quartier','10 / 30 box hors ligne',?,?)", seg, now, now);
    assert.equal(VW.openDossier(t.store, t.awa, now), null, 'la panne du quartier est déjà suivie');
    assert.equal(boxDossiers(t.store, t.awa).length, 0);
    const A = require('./appels.cjs'), row = () => A.stats(t.store, now + 10).rows.find(r => r.id === 'panne-q');
    const before = row();
    t.store.run("INSERT INTO noc_incidents(id,segment_id,reporter,source,mode,status,title,description,created,updated) VALUES('box-x',?,?,'box','demo','reported','Box muette','x',?,?)", seg, t.awa, now + 1, now + 1);
    assert.equal(row().called, before.called, 'un dossier ouvert par Guardian n’est pas un appel du client');
    t.store.run("INSERT INTO noc_incidents(id,segment_id,reporter,source,mode,status,title,description,created,updated) VALUES('appel-y',?,?,'customer_report','demo','reported','Signalement','x',?,?)", seg, t.awa, now + 2, now + 2);
    assert.equal(row().called, before.called + 1, 'un vrai signalement du client compte bien');
  } finally { t.close(); VT.setVendorFetch(null); }
});

test('Box muette : jamais bloquant pour le client (dossier fermé par l’équipe, 20 coupures de suite)', async () => {
  VT.setVendorFetch(async () => ({ok: false, status: 404, text: async () => ''}));
  const t = await setup();
  try {
    // Dossier ouvert par Guardian, puis fermé par l'équipe : le signalement dans l'application refonctionne.
    const one = VW.openDossier(t.store, t.awa, Date.now());
    t.store.run("UPDATE noc_incidents SET status='resolved' WHERE id=?", one.id);
    const st = J.get(t.store, t.awa);
    assert.doesNotThrow(() => J.act(t.store, t.awa, {type: 'read', version: st.version}));
    assert.equal(J.active(J.get(t.store, t.awa)), undefined, 'plus d’incident ouvert dans le parcours');
    // 20 coupures (PC éteint le soir, par exemple) : le *144# marche toujours, et le parcours ne grossit pas sans fin.
    for (let k = 0; k < 20; k++) { const d = VW.openDossier(t.store, t.awa, Date.now()); assert.ok(d); t.store.run("UPDATE noc_incidents SET status='closed' WHERE id=?", d.id); }
    J.settleBox(t.store, J.get(t.store, t.awa));
    assert.ok(J.get(t.store, t.awa).incidents.filter(i => i.channel === 'box').length <= 6);
    const refs = J.get(t.store, t.awa).incidents.map(i => i.reference);
    assert.equal(new Set(refs).size, refs.length, 'chaque dossier garde sa propre référence');
    assert.ok(J.reportByCode(t.store, t.awa, {kind: 'outage', description: 'Plus d’internet du tout', zone: 'Yopougon · Niangon'}));
  } finally { t.close(); VT.setVendorFetch(null); }
});

test('Box muette : le texte de coupure reste le même quand aucun dossier n’est ouvert', () => {
  assert.doesNotMatch(VW.textDown(Date.now()), /dossier/);
  assert.match(VW.textDown(Date.now(), 'AB12CD'), /dossier AB12CD pour vous/);
});

test('Box muette réparée par le technicien : Moov ne peut pas déclarer « rétabli » tant que la box se tait encore', async () => {
  VT.setVendorFetch(async () => ({ok: false, status: 404, text: async () => ''}));
  const t = await setup();
  try {
    const l = VT.link(t.store, t.awa);
    await t.page('veille', l.token, {on: true});
    await t.page('wifi', l.token, {...WIFI});
    const last = VW.BEATS.get(t.awa).at;
    await VW.check(t.store, () => null, {now: last + 70000});
    const row = boxDossiers(t.store, t.awa)[0];
    N.refreshTelemetry(t.store); N.scan(t.store);
    const view = () => N.overview(t.store, t.chef).incidents.find(x => x.id === row.id);
    let i = view();
    N.operate(t.store, t.chef, {type: 'approve', id: i.id, version: i.version, note: 'Client appelé, box toujours éteinte'});
    i = view(); N.operate(t.store, t.chef, {type: 'dispatch', id: i.id, version: i.version, technician: i.plan.team.id, safety: true});
    // Le technicien déclare la réparation ; le quartier, lui, va bien.
    t.store.run("UPDATE noc_incidents SET status='verifying',repair_at=?,version=version+1 WHERE id=?", Date.now() - 1000, row.id);
    N.refreshTelemetry(t.store);
    i = view();
    assert.throws(() => N.operate(t.store, t.chef, {type: 'verify', id: i.id, version: i.version}), /box du client ne répond toujours pas/);
    assert.equal(view().status, 'verifying', 'le dossier reste ouvert');
    assert.equal(N.client(t.store, t.awa).incidents.find(x => x.id === row.id).status, 'verifying', 'le client ne lit pas « Connexion rétablie »');
    // La box répond de nouveau : la vérification passe.
    await t.page('wifi', l.token, {...WIFI});
    N.refreshTelemetry(t.store);
    i = view();
    N.operate(t.store, t.chef, {type: 'verify', id: i.id, version: i.version});
    assert.equal(view().status, 'resolved');
    assert.equal(N.client(t.store, t.awa).incidents.find(x => x.id === row.id).status, 'resolved');
  } finally { VW.BEATS.clear(); t.close(); }
});
