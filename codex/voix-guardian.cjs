'use strict';
// Guardian répond en vocal : le texte de sa réponse devient un petit fichier son (voix française).
// Voix de synthèse gratuite et sans clé (celle de Google Traduction), découpée en morceaux de 180 caractères.
// Seul le texte de la réponse part chez Google ; rien n'est gardé. Si la voix ne répond pas, la réponse écrite suffit.
// GUARDIAN_VOIX=0 coupe les réponses vocales.
const MAX = 180;

// Ce que Guardian dit à l'oral : sans adresse web, unités écrites en entier.
function spoken(text) {
  return String(text || '')
    .replace(/\s*\(?https?:\/\/\S+\)?/g, '')
    .replace(/\bMb\/s\b|\bMbps\b/g, 'mégabits par seconde')
    .replace(/\bFCFA\b/g, 'francs CFA').replace(/(\d)\s?F\b/g, '$1 francs')
    .replace(/\bWi-Fi\b/gi, 'wifi').replace(/\bdBm\b/g, 'décibels')
    .replace(/[«»"*_]/g, '').replace(/\s+/g, ' ').trim();
}

// Morceaux de 180 caractères au plus, coupés entre deux phrases, sinon après une virgule, sinon entre deux mots.
function chunks(text) {
  const out = [];
  for (const sentence of spoken(text).split(/(?<=[.!?…])\s+/)) {
    let rest = sentence.trim();
    while (rest.length > MAX) {
      const head = rest.slice(0, MAX), cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf(' : ')) > 60 ? Math.max(head.lastIndexOf(', '), head.lastIndexOf(' : ')) + 1 : head.lastIndexOf(' ');
      const at = cut > 0 ? cut : MAX;
      out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
    }
    if (!rest) continue;
    if (out.length && (out.at(-1) + ' ' + rest).length <= MAX) out[out.length - 1] += ' ' + rest; else out.push(rest);
  }
  return out.filter(Boolean);
}

const enabled = (env = process.env) => env.GUARDIAN_VOIX !== '0';

// Renvoie le son (MP3) de la réponse, ou null si la voix est coupée. Lève une erreur si la voix ne répond pas.
async function parler(text, {fetchImpl = fetch, env = process.env} = {}) {
  if (!enabled(env)) return null;
  const parts = chunks(text).slice(0, 6);
  if (!parts.length) return null;
  const sounds = [];
  for (const [i, q] of parts.entries()) {
    const url = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=fr&total=' + parts.length + '&idx=' + i + '&textlen=' + q.length + '&q=' + encodeURIComponent(q);
    const r = await fetchImpl(url, {headers: {'User-Agent': 'Mozilla/5.0'}, signal: AbortSignal.timeout(8000)});
    if (!r.ok) throw new Error('Voix indisponible (' + r.status + ').');
    const sound = Buffer.from(await r.arrayBuffer());
    if (!sound.length) throw new Error('Voix vide.');
    sounds.push(sound);
  }
  // Des morceaux MP3 mis bout à bout se lisent comme un seul fichier.
  return Buffer.concat(sounds);
}

module.exports = {parler, spoken, chunks, enabled, MAX};
