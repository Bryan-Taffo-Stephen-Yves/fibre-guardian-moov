'use strict';
// La voix du serveur vocal Moov : seules les phrases de l'appel sont dites, au seul client qui appelle.
const test = require('node:test'), assert = require('node:assert/strict');
const AV = require('./appel-voix.cjs');

const fakeFetch = asked => async url => { asked.push(decodeURIComponent(new URL(url).searchParams.get('q'))); return {ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer}; };

test('appel-voix : chaque phrase de l’appel devient un son, pour ce client seulement', async () => {
  const asked = [];
  const v = AV.remember('u1', ['Bonjour Awa, ici Moov.', 'Une équipe Moov prépare l’intervention.'], {fetchImpl: fakeFetch(asked), env: {}});
  assert.match(v.id, /^[0-9a-f]{24}$/); assert.equal(v.n, 2);
  const s = await AV.sound('u1', v.id, 1);
  assert.ok(Buffer.isBuffer(s) && s.length > 0);
  assert.deepEqual(asked, ['Une équipe Moov prépare l’intervention.'], 'Seule la phrase demandée part chez la voix');
  await AV.sound('u1', v.id, 1);
  assert.equal(asked.length, 1, 'Le son déjà fait est gardé');
  assert.equal(await AV.sound('u2', v.id, 0), null, 'Un autre client ne peut pas écouter cet appel');
  assert.equal(await AV.sound('u1', v.id, 5), null, 'Pas de phrase inventée au-delà de l’appel');
  assert.equal(await AV.sound('u1', 'nimporte-quoi', 0), null);
  assert.equal(await AV.sound('u1', v.id, 0, {now: Date.now() + AV.KEEP_MS + 1000}), null, 'Oublié après 10 minutes');
});

test('appel-voix : GUARDIAN_VOIX=0 coupe la voix, le téléphone lit alors lui-même', () => {
  assert.equal(AV.remember('u1', ['Bonjour.'], {env: {GUARDIAN_VOIX: '0'}}), null);
  assert.equal(AV.remember('u1', [], {env: {}}), null);
});

test('appel-voix : une voix qui ne répond pas peut être redemandée', async () => {
  let n = 0;
  const flaky = async () => { n++; if (n <= 2) throw new Error('réseau'); return {ok: true, arrayBuffer: async () => new Uint8Array([9]).buffer}; };
  const v = AV.remember('u3', ['Bonjour.'], {fetchImpl: flaky, env: {}});
  await assert.rejects(AV.sound('u3', v.id, 0));
  const s = await AV.sound('u3', v.id, 0);
  assert.equal(s.length, 1);
});
