'use strict';
// Guardian répond en vocal : texte dit à l'oral, morceaux courts, son mis bout à bout, voix coupable.
const test = require('node:test'), assert = require('node:assert/strict');
const V = require('./voix-guardian.cjs');

test('Voix : le texte dit à l’oral n’a ni adresse web ni abréviation', () => {
  assert.equal(V.spoken('Votre box reçoit 100 Mb/s. Ouvrez l’application (https://x.example/codex/) pour 25 000 F.'), 'Votre box reçoit 100 mégabits par seconde. Ouvrez l’application pour 25 000 francs.');
  assert.match(V.spoken('« Photo de ma box » et le Wi-Fi'), /^Photo de ma box et le wifi$/);
});

test('Voix : morceaux de 180 caractères au plus, sans rien perdre', () => {
  const long = 'Votre box est en ligne et aucune panne n’est signalée dans votre quartier, mais le Wi-Fi de la chambre arrive mal, alors rapprochez-vous de la box ou posez-la en hauteur au centre du logement. Je vous écoute.';
  const parts = V.chunks(long);
  assert.ok(parts.length >= 2 && parts.every(p => p.length <= V.MAX && p.length > 0));
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), V.spoken(long));
});

test('Voix : un MP3 par morceau, mis bout à bout ; coupée par GUARDIAN_VOIX=0 ; erreur si la voix refuse', async () => {
  const asked = [];
  const ok = async url => { asked.push(new URL(url)); return {ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2]).buffer}; };
  const sound = await V.parler('Bonjour Awa. ' + 'Votre ligne va bien. '.repeat(12), {fetchImpl: ok, env: {}});
  assert.ok(asked.length >= 2); assert.equal(sound.length, asked.length * 2);
  assert.ok(asked.every(u => u.hostname === 'translate.google.com' && u.searchParams.get('tl') === 'fr'));
  assert.equal(await V.parler('Bonjour', {fetchImpl: ok, env: {GUARDIAN_VOIX: '0'}}), null);
  assert.equal(await V.parler('', {fetchImpl: ok, env: {}}), null);
  await assert.rejects(V.parler('Bonjour', {fetchImpl: async () => ({ok: false, status: 503}), env: {}}), /Voix indisponible/);
});

test('Micro de l’application : le son enregistré est transcrit (Groq) ; sans clé, Guardian demande d’écrire', async () => {
  const {createGuardianServer} = require('./pilot-server.cjs');
  const heard = [];
  const fakeFetch = async (url, init) => { heard.push({url: String(url), auth: init.headers.Authorization, file: init.body.get('file')}); return {ok: true, status: 200, json: async () => ({text: 'Ma connexion là gère pas dèh'})}; };
  for (const env of [{}, {GROQ_API_KEY: 'gsk_cle-de-test-groq-1234567890'}]) {
    const server = createGuardianServer({db: ':memory:', env, fetch: fakeFetch, onError: () => {}});
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    try {
      const base = 'http://127.0.0.1:' + server.address().port;
      const res = await fetch(base + '/api/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: 'micro@example.test', password: 'micro-password-123', name: 'Test Micro'})});
      const {user} = await res.json(), cookie = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
      const ask = audio => fetch(base + '/api/journey/ecoute', {method: 'POST', headers: {Cookie: cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': user.csrf}, body: JSON.stringify({audio})});
      const audio = 'data:audio/webm;codecs=opus;base64,' + Buffer.alloc(2000, 7).toString('base64');
      const r = await ask(audio), d = await r.json();
      if (!env.GROQ_API_KEY) { assert.equal(r.status, 503); assert.match(d.error || d.message || '', /Écrivez-moi/); assert.equal(heard.length, 0); continue; }
      assert.equal(r.status, 200); assert.equal(d.text, 'Ma connexion là gère pas dèh');
      assert.equal(heard[0].url, 'https://api.groq.com/openai/v1/audio/transcriptions'); assert.equal(heard[0].file.type, 'audio/webm');
      assert.equal((await ask('data:text/plain;base64,AAAA')).status, 400, 'seul un enregistrement audio est accepté');
    } finally { server.close(); }
  }
});
