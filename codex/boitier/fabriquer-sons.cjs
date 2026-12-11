'use strict';
// Fabrique les phrases du boîtier en MP3 (voix française de Guardian, voix-guardian.cjs), une fois pour toutes.
// Lancer depuis la racine : node codex/boitier/fabriquer-sons.cjs
// Résultat : codex/boitier/carte-sd/mp3/0001.mp3, 0002.mp3… à copier tel quel sur la carte microSD (dossier « mp3 »).
// Seul le texte des phrases part chez Google ; les fichiers sont ensuite gardés dans git et servent aussi au simulateur.
const fs = require('node:fs'), path = require('node:path');
const V = require('../voix-guardian.cjs');
const {phrases} = require('./phrases.json');
const out = path.join(__dirname, 'carte-sd', 'mp3');
(async () => {
  fs.mkdirSync(out, {recursive: true});
  const only = process.argv.slice(2).map(Number).filter(Boolean);
  for (const p of phrases) {
    if (only.length && !only.includes(p.n)) continue;
    const file = path.join(out, String(p.n).padStart(4, '0') + '.mp3');
    const sound = await V.parler(p.texte, {env: {}});
    fs.writeFileSync(file, sound);
    console.log(path.basename(file), sound.length, 'octets :', p.texte);
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
