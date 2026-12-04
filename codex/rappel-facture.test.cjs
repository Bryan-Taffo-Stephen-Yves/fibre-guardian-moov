'use strict';
// Rappel de fin de mois : 3 jours avant l'échéance, facture non payée → application + WhatsApp déjà relié, une fois par mois.
const {test} = require('node:test'), assert = require('node:assert/strict');
const {Store} = require('./pilot-store.cjs'), {createGuardianServer} = require('./pilot-server.cjs'), {seedDemo, DEMO} = require('./seed-demo.cjs');
const RF = require('./rappel-facture.cjs'), F = require('./fidelite.cjs'), J = require('./journey-store.cjs');

async function setup() {
  const store = new Store(':memory:'), server = createGuardianServer({store, env: {}, onError: () => {}});
  const saved = process.env[DEMO.admin.env]; process.env[DEMO.admin.env] = 'direction-test-2026';
  try { await seedDemo(store); } finally { if (saved === undefined) delete process.env[DEMO.admin.env]; else process.env[DEMO.admin.env] = saved; }
  const uid = email => store.get('SELECT id FROM users WHERE email=?', email).id;
  return {store, awa: uid(DEMO.client.email), chef: uid(DEMO.admin.email), close: () => server.close()};
}
const cfg = {provider: 'greenapi', id: '1', token: 't', url: 'https://wa.test', clients: [], list: []};

test('Rappel de fin de mois : seulement les 3 derniers jours, facture non payée, une fois par mois, application + WhatsApp', async () => {
  const t = await setup();
  try {
    const sent = [], fetchImpl = async (url, o) => { sent.push(JSON.parse(o.body)); return {ok: true, status: 200, json: async () => ({})}; };
    t.store.run('INSERT INTO wa_accounts VALUES(?,?,?)', t.awa, '2250701020304', Date.now());
    const mid = Date.UTC(2026, 11, 15, 10), end = Date.UTC(2026, 11, 29, 10);
    // Le 15 : trop tôt, rien.
    assert.equal(await RF.tick(t.store, () => cfg, {now: mid, fetchImpl}), 0);
    assert.equal(sent.length, 0);
    // Le 29 : Awa n'a pas payé décembre → rappel dans l'application et sur son WhatsApp ; l'équipe Moov n'est jamais rappelée.
    const before = F.state(t.store, t.awa, end).bill; assert.equal(before.paid, false);
    assert.ok(await RF.tick(t.store, () => cfg, {now: end, fetchImpl}) >= 1);
    assert.equal(sent.filter(m => m.chatId === '2250701020304@c.us').length, 1);
    assert.match(sent[0].message, /Petit rappel : votre facture fibre de décembre 2026 \(.+FCFA\) est à payer avant le 31 décembre/);
    const n = J.get(t.store, t.awa).notifications[0];
    assert.equal(n.page, 'fidelite'); assert.match(n.title, /Votre facture de décembre 2026 est à payer/);
    assert.ok(!t.store.get('SELECT 1 FROM rappel_factures WHERE user_id=?', t.chef), 'pas de rappel pour l’administrateur');
    // Le lendemain : déjà rappelée ce mois-ci, rien de plus.
    const count = sent.length;
    await RF.tick(t.store, () => cfg, {now: end + 86400000, fetchImpl});
    assert.equal(sent.length, count);
    // Une facture payée n'est jamais rappelée.
    t.store.run('DELETE FROM rappel_factures WHERE user_id=?', t.awa);
    t.store.run('UPDATE fidelite_factures SET paid_at=?,channel=? WHERE user_id=? AND month=?', end, 'moov_money', t.awa, '2026-12');
    assert.equal(await RF.remind(t.store, cfg, t.awa, {now: end + 3600000, fetchImpl}), null);
  } finally { t.close(); }
});
