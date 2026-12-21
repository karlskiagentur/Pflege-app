// Die Tests laufen an drei Orten: auf dem Rechner, in der CI (GitHub) und im Build bei Vercel (npm run build ->
// npm test). Bei Vercel ist dabei VERCEL_ENV gesetzt – „production“ auf main, „preview“ auf jedem anderen Zweig.
// Am 21.12.2026 hing ein Test der News an diesem Wert: auf dem Rechner und in der CI grün, im Preview-Build rot
// (605 von 606). Die Vorschau von PR #41 wurde deshalb nie gebaut. Diese Datei hält fest, was das verhindert:
// 1. Die gemeinsamen Test-Hilfen entfernen VERCEL_ENV, bevor ein Test läuft.
// 2. Der Server liest von Vercel nur VERCEL_ENV, und nur an bekannten Stellen. Kommt eine dazu, schlägt die Prüfung
//    an – dann gehört der neue Wert in tests/_hilfen.mjs neutralisiert und sein Verhalten eigens geprüft.
// Aufruf: npm test      Gegenprobe wie bei Vercel: VERCEL_ENV=preview npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import './_hilfen.mjs';
import { istVorschau } from '../api/_news.js';

const HILFEN = new URL('./_hilfen.mjs', import.meta.url).href;

test('Umgebung: Die Tests starten ohne VERCEL_ENV – gleich, ob sie in einer Vercel-Preview oder live gebaut werden', async () => {
  // Beim Start dieser Datei haben die Hilfen den Wert des Builds schon entfernt
  assert.equal(process.env.VERCEL_ENV, undefined, 'tests/_hilfen.mjs muss VERCEL_ENV entfernen');
  assert.equal(istVorschau(), false);
  // Gegenprobe: so, als liefe die Datei im Build bei Vercel – die Hilfen frisch laden wie am Anfang jeder Testdatei
  try {
    for (const wert of ['preview', 'production', 'development']) {
      process.env.VERCEL_ENV = wert;
      await import(`${HILFEN}?umgebung=${wert}`);
      assert.equal(process.env.VERCEL_ENV, undefined, `VERCEL_ENV=${wert} bleibt stehen`);
      assert.equal(istVorschau(), false, `VERCEL_ENV=${wert}: Die Tests sähen den Server wie in einer Preview`);
    }
    // nur gezielt gesetzt gilt die Preview (so prüfen es die Tests der News)
    process.env.VERCEL_ENV = 'preview';
    assert.equal(istVorschau(), true);
  } finally {
    delete process.env.VERCEL_ENV;
  }
});

test('Umgebung: Der Server liest von Vercel nur VERCEL_ENV, und nur an zwei bekannten Stellen', () => {
  const ordner = new URL('../api/', import.meta.url);
  const dateien = readdirSync(ordner, { recursive: true }).map(String).filter((d) => d.endsWith('.js')).sort();
  assert.ok(dateien.length > 20, `api/ wurde gelesen (${dateien.length} Dateien)`);
  const stellen = [];
  for (const datei of dateien) {
    const text = readFileSync(new URL(datei, ordner), 'utf8');
    // jede Schreibweise: process.env.VERCEL_X, process.env['VERCEL_X'], const { VERCEL_X } = process.env
    for (const m of text.matchAll(/\bVERCEL(?:_[A-Z0-9_]+)?\b/g)) {
      const zeile = text.slice(text.lastIndexOf('\n', m.index) + 1, text.indexOf('\n', m.index));
      if (/process\.env/.test(zeile)) stellen.push(`${datei.replace(/\\/g, '/')}: ${m[0]}`);
    }
  }
  assert.deepEqual(stellen, ['_lib.js: VERCEL_ENV', '_news.js: VERCEL_ENV'],
    'Neuer Zugriff auf einen Wert von Vercel: in tests/_hilfen.mjs neutralisieren und das Verhalten eigens prüfen');
});
