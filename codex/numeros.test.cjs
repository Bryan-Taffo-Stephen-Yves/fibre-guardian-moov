'use strict';
// Connexion par numéro : tous les formats d'un même numéro ivoirien sont acceptés ; un numéro qui n'a pas 10 chiffres
// reçoit une explication claire (le reproche n°1 fait à l'application MyMoov : « mon numéro n'existe pas »).
const {test} = require('node:test'), assert = require('node:assert/strict');
const {Store} = require('./pilot-store.cjs'), J = require('./journey-store.cjs');

test('Numéros : 10 chiffres sous toutes leurs formes, même numéro', () => {
  for (const v of ['07 01 02 03 04', '0701020304', '07.01.02.03.04', '2250701020304', '+225 07 01 02 03 04', '00225 0701020304'])
    assert.equal(J.localPhone(v), '+2250701020304', v);
});

test('Numéros : ancien format à 8 chiffres et numéro ivoirien incomplet sont expliqués', async () => {
  const s = new Store(':memory:'); J.migrate?.(s);
  const ask = (phone, ip) => J.requestOtp(s, {mode: 'demo', phone, name: 'Koffi'}, ip);
  await assert.rejects(() => ask('01 02 03 04', 'a'), /Depuis 2021, un numéro ivoirien a 10 chiffres/);
  await assert.rejects(() => ask('+225 7 01 02 03 04', 'b'), /Un numéro ivoirien a 10 chiffres/);
  await assert.rejects(() => ask('+225 07 01 02 03 04 5', 'c'), /Un numéro ivoirien a 10 chiffres/);
  const ok = await ask('05 01 02 03 04', 'd');
  assert.equal(ok.mode, 'demo');
  const abroad = await ask('+33 6 12 34 56 78', 'e');
  assert.equal(abroad.mode, 'demo', 'un numéro étranger reste accepté');
});
