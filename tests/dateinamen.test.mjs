// Dateinamen, die sich nur in der Groß- und Kleinschreibung unterscheiden, gibt es nicht. Auf dem Mac und unter Windows sind
// „Startseite“ und „startseite“ derselbe Name: Am 27.12.2026 brach dort der Typecheck ab, weil der Import „./Startseite“
// (src/Startseite.tsx) bei src/startseite.ts landete. Hier, bei GitHub und bei Vercel (Linux) fiel das nicht auf – deshalb
// diese Prüfung. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import './_hilfen.mjs';

const ORDNER = ['src', 'api', 'tests', 'public', 'scripts', 'airtable', 'claude'];
const alle = ORDNER.flatMap((o) => readdirSync(new URL(`../${o}/`, import.meta.url), { recursive: true }).map((d) => `${o}/${String(d).replace(/\\/g, '/')}`));
// Beim Import fehlt die Endung: „./Startseite“ kann .ts, .tsx, .js, … sein – solche Dateien zählen ohne sie
const importname = (d) => d.replace(/\.(d\.ts|[cm]?[jt]sx?)$/, '');
const doppelt = (namen) => {
  const gesehen = new Map(); const funde = [];
  for (const n of namen) { const k = n.toLowerCase(); if (gesehen.has(k) && gesehen.get(k) !== n) funde.push(`${gesehen.get(k)} / ${n}`); else gesehen.set(k, n); }
  return funde;
};

test('Keine zwei Dateien, die auf dem Mac denselben Namen hätten', () => {
  assert.ok(alle.length > 100, `Ordner gelesen (${alle.length} Dateien)`);
  assert.deepEqual(doppelt(alle), []);
  assert.deepEqual(doppelt(alle.map(importname)), [], 'gleicher Importname: „./Name“ wäre auf dem Mac nicht eindeutig');
});

test('Gegenprobe: Der Fall vom 27.12.2026 fiele auf', () => {
  assert.deepEqual(doppelt(['src/Startseite.tsx', 'src/startseite.ts', 'src/startseite.css'].map(importname)), ['src/Startseite / src/startseite']);
  assert.deepEqual(doppelt(['src/Startseite.tsx', 'src/startseite-regeln.ts', 'src/startseite.css'].map(importname)), []);
});
