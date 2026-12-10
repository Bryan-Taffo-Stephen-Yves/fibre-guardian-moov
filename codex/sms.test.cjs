'use strict';
// Vrais SMS de coupure (Orange) : le bon client, une seule fois, un seul SMS de 160 caractères, jamais de clé ni de numéro dans les journaux.
const {test} = require('node:test'), assert = require('node:assert/strict');
const S = require('./sms.cjs'), F = require('./sim-flow.js'), N = require('./noc-store.cjs'), O = require('./operator-store.cjs'), {createGuardianServer} = require('./pilot-server.cjs');

const ROSE = '2250701020304', ABOBO = '2250702020202';
async function setup(env = {}, reply = null) {
  const server = createGuardianServer({db: ':memory:', env: {}, onError: () => {}}), s = server.guardianStore;
  S.migrate(s);
  const chef = (await s.register({email: 'chef@example.test', password: 'chef-password-1234', name: 'Chef'})).user; O.grant(s, 'chef@example.test', 'admin');
  const rose = (await s.register({email: 'rose@example.test', password: 'rose-password-1234', name: 'Rose Ehui'})).user; N.join(s, rose.id, {segment: 'BAS-01', consent: true});
  const cfg = S.config({ORANGE_SMS_CLIENT_ID: 'id-de-test', ORANGE_SMS_CLIENT_SECRET: 'secret-de-test', SMS_CLIENTS: ROSE + '=Rose@Example.test', SMS_NUMEROS: 'Abobo=' + ABOBO + ', equipe=2250705060708', ...env});
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({url, init});
    if (url.endsWith('/oauth/v3/token')) return {ok: true, status: 200, json: async () => ({access_token: 'jeton-orange', expires_in: 3600})};
    return reply ? reply(url, init) : {ok: true, status: 201, json: async () => ({})};
  };
  const find = seg => N.overview(s, chef.id).incidents.find(i => i.segment_id === seg && !i.terminal);
  const act = (seg, body) => { const i = find(seg); return N.operate(s, chef.id, {id: i.id, version: i.version, ...body}); };
  const sms = () => calls.filter(c => c.url.includes('/smsmessaging/'));
  return {server, s, cfg, calls, sms, act, tick: (now, onError) => S.tick(s, cfg, {fetchImpl, now, onError}), sim: (segment, scenario) => N.operate(s, chef.id, {type: 'simulate', segment, scenario})};
}
const after = ms => Date.now() + F.THINK + ms;

test('Réglages : rien sans les deux clés, nom d’expéditeur seulement s’il respecte la règle d’Orange', () => {
  assert.equal(S.config({}), null);
  assert.equal(S.config({ORANGE_SMS_CLIENT_ID: 'x'}), null);
  const c = S.config({ORANGE_SMS_CLIENT_ID: 'x', ORANGE_SMS_CLIENT_SECRET: 'y', ORANGE_SMS_SENDER_NAME: 'FibGuardian', SMS_NUMEROS: 'Yopougon=2250701020304, equipe=2250705060708'});
  assert.equal(c.name, 'FibGuardian'); assert.equal(c.sender, '2250000'); assert.equal(c.max, 10);
  assert.deepEqual(c.list.map(n => n.key), ['yopougon'], 'seuls les clients reçoivent des SMS');
  assert.equal(S.config({ORANGE_SMS_CLIENT_ID: 'x', ORANGE_SMS_CLIENT_SECRET: 'y', ORANGE_SMS_SENDER_NAME: 'Fibre Guardian'}).name, null, '14 caractères : refusé');
  assert.equal(S.config({ORANGE_SMS_CLIENT_ID: 'x', ORANGE_SMS_CLIENT_SECRET: 'y', ORANGE_SMS_SENDER_NAME: 'Fibré'}).name, null, 'accent : refusé');
});

test('Texte : alphabet SMS (é et à gardés), un seul SMS de 160 caractères, phrases entières', () => {
  assert.equal(S.gsm('Câble coupé à l’entrée, « rien » à faire'), 'Cable coupé à l\'entrée, "rien" à faire');
  for (const k of Object.values(F.KIND)) for (const t of [k.client, k.fixed]) {
    const b = S.body(t);
    assert.ok(b.length <= 160, b); assert.match(b, /^Fibre Guardian : /); assert.match(b, /[.!?]$/, 'pas de phrase coupée : ' + b);
    assert.equal(S.gsm(b), b, 'rien hors de l’alphabet SMS');
  }
});

test('Coupure à Grand-Bassam : Rose reçoit un vrai SMS Orange, pas Abobo ni l’équipe ; une seule fois', async () => {
  const t = await setup({ORANGE_SMS_SENDER_NAME: 'FibGuardian'});
  try {
    t.sim('BAS-01', 'fiber');
    assert.equal((await t.tick(Date.now() + 1000)).length, 0, 'rien pendant que les agents analysent');
    const sent = await t.tick(after(500));
    assert.equal(sent.length, 1); assert.equal(t.sms().length, 1);
    const tok = t.calls.find(c => c.url.endsWith('/oauth/v3/token'));
    assert.equal(tok.url, 'https://api.orange.com/oauth/v3/token');
    assert.equal(tok.init.headers.Authorization, 'Basic ' + Buffer.from('id-de-test:secret-de-test').toString('base64'));
    assert.equal(tok.init.body, 'grant_type=client_credentials');
    const c = t.sms()[0], req = JSON.parse(c.init.body).outboundSMSMessageRequest;
    assert.equal(c.url, 'https://api.orange.com/smsmessaging/v1/outbound/tel%3A%2B2250000/requests');
    assert.equal(c.init.headers.Authorization, 'Bearer jeton-orange');
    assert.equal(req.address, 'tel:+' + ROSE); assert.equal(req.senderAddress, 'tel:+2250000'); assert.equal(req.senderName, 'FibGuardian');
    assert.match(req.outboundSMSTextMessage.message, /^Fibre Guardian : Un cable de fibre est coupé dans votre quartier\./);
    assert.equal((await t.tick(after(1500))).length, 0, 'jamais deux fois');
    // Technicien en route puis réparé : deux SMS de plus, le jeton est réutilisé.
    t.act('BAS-01', {type: 'approve', note: 'ok'}); t.act('BAS-01', {type: 'dispatch', technician: 'amina', safety: true}); t.act('BAS-01', {type: 'advance'});
    await t.tick(Date.now() + 500);
    const last = JSON.parse(t.sms()[t.sms().length - 1].init.body).outboundSMSMessageRequest.outboundSMSTextMessage.message;
    assert.match(last, /est en route, arrivée vers \d\d h \d\d\./);
    assert.equal(t.calls.filter(c => c.url.endsWith('/oauth/v3/token')).length, 1, 'un seul jeton pour l’heure');
    const db = JSON.stringify(t.s.all('SELECT * FROM noc_sms'));
    assert.ok(!db.includes(ROSE) && !db.includes('secret-de-test'), 'ni numéro ni clé gardés');
  } finally { t.server.close(); }
});

test('Pas de nom d’expéditeur : le SMS part quand même, avec le nom par défaut d’Orange', async () => {
  const t = await setup();
  try {
    t.sim('BAS-01', 'fiber'); await t.tick(after(500));
    assert.equal(t.sms().length, 1); assert.equal('senderName' in JSON.parse(t.sms()[0].init.body).outboundSMSMessageRequest, false);
  } finally { t.server.close(); }
});

test('Plafond du jour : au-delà de SMS_MAX_JOUR, plus rien ne part, et c’est noté', async () => {
  const t = await setup({SMS_MAX_JOUR: '1', SMS_NUMEROS: 'Abobo=' + ABOBO});
  try {
    t.sim('BAS-01', 'fiber'); t.sim('ABO-01', 'fiber'); await t.tick(after(500));
    assert.equal(t.sms().length, 1);
    assert.match(t.s.get("SELECT error FROM noc_sms WHERE status='skipped'").error, /SMS_MAX_JOUR/);
  } finally { t.server.close(); }
});

test('Erreurs d’Orange dites en mots simples, jamais en boucle ; jeton expiré redemandé une fois', async () => {
  let n = 0;
  const t = await setup({}, () => (++n === 1 ? {ok: false, status: 401, json: async () => ({})} : {ok: false, status: 403, json: async () => ({})}));
  const errors = [];
  try {
    t.sim('BAS-01', 'fiber'); await t.tick(after(500), e => errors.push(e.message));
    assert.equal(t.calls.filter(c => c.url.endsWith('/token')).length, 2, 'jeton redemandé une fois après le 401');
    assert.match(errors[0], /Plus de SMS sur le pack Orange/);
    assert.equal(t.s.get('SELECT status FROM noc_sms').status, 'failed');
    await t.tick(after(1500)); assert.equal(t.sms().length, 2, 'pas de nouvel essai');
  } finally { t.server.close(); }
});
