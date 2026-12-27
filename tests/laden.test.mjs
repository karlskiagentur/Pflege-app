// Erstes Laden nach der Anmeldung und beim Öffnen der App (Fund Karl, 27.12.2026): Die Klienten-App zeigte beim Laden
// eine leere Ansicht mit vier Reitern und sprang mit den Daten auf fünf um. Geprüft wird die Regel (src/laden.ts, mit dem
// TypeScript-Compiler übersetzt) und ihr Einbau in App.tsx: erst die Ladekarte, dann die fertige App – auch bei einem
// Fehler, und niemand bleibt hinter der Karte hängen. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import './_hilfen.mjs';
import tailwind from '../tailwind.config.js';

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const js = ts.transpileModule(lies('src/laden.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { ersteLadung, LADEKARTE_HOECHSTENS_MS } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
// Kommentare weg, Zeilenumbrüche vereinheitlicht – geprüft wird, was läuft
const app = lies('src/App.tsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/ .*$/gm, '$1').replace(/\s+/g, ' ');
const einmal = (text, wo = app) => { const n = wo.split(text).length - 1; assert.equal(n, 1, `${n}-mal statt einmal: ${text.slice(0, 80)}`); return wo.indexOf(text); };
const ab = (anfang, ende, wo = app) => { const i = einmal(anfang, wo); const j = wo.indexOf(ende, i); assert.ok(j > i, `kein Ende: ${ende}`); return wo.slice(i, j); };
const karte = ab('function Ladekarte(', 'function NeueVersionHinweis(');

test('Regel: Ladeanzeige, solange für dieses Konto noch kein Abruf beendet ist und keine Daten da sind', () => {
  const s = (daten, laeuft, konto, fertigFuer) => ersteLadung({ daten, laeuft, konto, fertigFuer });
  // vom ersten Bild an – noch bevor der Abruf überhaupt läuft (sonst blitzt die leere Ansicht auf)
  assert.equal(s(false, false, 'A', null), true, 'eben angemeldet oder App eben geöffnet');
  assert.equal(s(false, true, 'A', null), true, 'der erste Abruf läuft');
  assert.equal(s(true, false, 'A', 'A'), false, 'Daten da');
  assert.equal(s(true, true, 'A', 'A'), false, 'Aktualisieren mit Daten: die App bleibt stehen');
  assert.equal(s(true, true, 'A', null), false, 'Daten da, der Abruf wird gerade fertig');
  assert.equal(s(false, false, 'A', 'A'), false, 'erster Abruf gescheitert: die App erscheint (mit Hinweis)');
  assert.equal(s(false, true, 'A', 'A'), true, '„Erneut versuchen“');
  assert.equal(s(false, false, 'B', 'A'), true, 'ein anderes Konto hat sich angemeldet');
  assert.equal(s(false, false, null, null), false, 'es wird nichts geladen: nie warten');
  assert.equal(s(false, true, null, null), true, 'es läuft trotzdem ein Abruf');
});

test('Klienten-App: Vor den Daten steht nur die Ladekarte – kein Kopf, keine Reiter, keine leere Startseite', () => {
  const stelle = einmal('if (ersteLadung({ daten: !!patientData, laeuft: loading, konto: patientId, fertigFuer })) return ( <Ladekarte ');
  assert.ok(stelle > app.lastIndexOf('if (!patientId || !token) return ('), 'erst wenn jemand angemeldet ist');
  assert.ok(stelle < app.indexOf('const renderDashboard = ()'), 'vor der Klienten-Ansicht');
  assert.ok(stelle < app.lastIndexOf('<header ') && stelle < app.lastIndexOf('<nav '));
  for (const teil of ['<nav', '<header', '<button', 'Aufgaben']) assert.ok(!karte.includes(teil), `Ladekarte ohne ${teil}`);
  assert.match(karte, /role="status" aria-live="polite"/, 'Vorleser hören den Hinweis');
  assert.match(karte, /Ihre Daten werden geladen …/); assert.match(karte, /Einen Moment bitte\./);
  einmal('Ihre Daten werden geladen'); // keine zweite Ladeansicht innerhalb der App
  assert.ok(!/!patientData && loading/.test(app));
});

test('Klienten-App: Ist der erste Abruf beendet – mit Daten oder mit einem Fehler –, erscheint die App', () => {
  const laden = ab('const fetchData = async (', 'useEffect(() => { if (patientId) fetchData(false);');
  const schluss = laden.slice(laden.lastIndexOf('} finally {'));
  assert.match(schluss, /if \(!background\) setLoading\(false\); setFertigFuer\(patientId\);/);
  // Der Abruf startet mit der Anmeldung – auch wenn sich nur der Schlüssel ändert (dieselbe Klienten-ID lag noch da)
  einmal('useEffect(() => { if (patientId) fetchData(false); }, [patientId, token]);');
  // „null“ als Text ist kein Schlüssel: Damit würde nie geladen
  einmal("const gemerkt = localStorage.getItem('active_token'); return gemerkt === 'null' ? null : gemerkt;");
});

test('Klienten-App: Niemand bleibt hinter der Ladekarte hängen', () => {
  assert.match(app, /<Ladekarte [^>]*zuLange=\{\(\) => \{ setFertigFuer\(patientId\); setLoading\(false\); \}\} \/>/);
  assert.match(karte, /window\.setTimeout\(\(\) => zuLangeRef\.current\(\), LADEKARTE_HOECHSTENS_MS\)/);
  assert.match(karte, /return \(\) => window\.clearTimeout\(reserve\)/);
  const abbruch = Number(/setTimeout\(\(\) => controller\.abort\(\), (\d+)\)/.exec(app)[1]);
  assert.ok(LADEKARTE_HOECHSTENS_MS > abbruch, 'erst meldet sich der Abruf selbst, dann die Reserve');
  assert.ok(LADEKARTE_HOECHSTENS_MS <= 30000, 'höchstens eine halbe Minute');
});

test('Vom Formular zur Ladekarte bewegt sich nichts: gleicher Grund, gleiche Karte', () => {
  const grund = 'min-h-screen bg-[#F9F7F4] flex items-center justify-center p-6';
  const blatt = 'bg-white p-8 rounded-[3rem] shadow-xl w-full max-w-sm';
  const formular = ab('if (!patientId || !token) return (', '</form>');
  for (const [name, teil] of [['Formular', formular], ['Ladekarte', karte]]) {
    assert.ok(teil.includes(grund), `${name}: Grund`); assert.ok(teil.includes(blatt), `${name}: Karte`);
    assert.match(teil, /<img src="\/logo\.png"[^>]*className="w-48/, `${name}: Logo`);
  }
  assert.match(karte, /width=\{842\} height=\{212\}/, 'der Platz des Logos steht fest, bevor es geladen ist');
  // Die Höhe kommt vom Formular selbst: gemessen, wenn die Anmeldung geklappt hat und bevor die Ansicht wechselt
  const anmelden = ab('const handleLogin = async (', '};');
  assert.match(anmelden, /e\.preventDefault\(\); const formular = e\.currentTarget;/, 'nach dem ersten „await“ ist currentTarget leer');
  assert.match(anmelden, /formularHoeheRef\.current = formular\.getBoundingClientRect\(\)\.height; setPatientId\(/);
  einmal('<Ladekarte hoehe={formularHoeheRef.current} ');
  assert.match(karte, /style=\{\{ minHeight: hoehe \|\| 455 \}\}/, 'beim Öffnen der App die übliche Höhe');
});

test('Die App erscheint sanft – und ist auch ohne die Bewegung sofort da', () => {
  einmal('text-[#3A3A3A] motion-safe:animate-einblenden" onMouseMove={handleDrag}');
  const { keyframes, animation } = tailwind.theme.extend;
  // Nur der Anfang ist festgelegt: Bleibt die Bewegung aus, ist die Deckkraft einfach voll.
  assert.deepEqual(keyframes.einblenden, { from: { opacity: '0' } });
  assert.match(animation.einblenden, /^einblenden 0\.[1-5]\d?s ease-out$/, 'kurz, einmal, ohne festgehaltenen Zustand');
});

test('Mitarbeiter-App: „Heute keine Einsätze“ und „keine Klienten“ erst, wenn der erste Abruf beendet ist', () => {
  einmal('const ersteLadungMa = ersteLadung({ daten: mitarbeiterTermine.length > 0, laeuft: mitarbeiterLoading, konto: mitarbeiterName ? mitarbeiterId : null, fertigFuer: maFertigFuer });');
  const laden = ab('const fetchMitarbeiterTermine = async (', 'function maGesehenSpeichern(');
  assert.match(laden.slice(laden.lastIndexOf('} finally {')), /if \(!quiet\) setMitarbeiterLoading\(false\); setMaFertigFuer\(mitarbeiterId\);/);
  // Geladen wird nur mit Namen – darauf wartet auch die Anzeige (sonst stünde dort ewig „wird geladen“)
  einmal('if (mitarbeiterId && mitarbeiterName) fetchMitarbeiterTermine(');
  assert.equal(app.split('{ersteLadungMa ? ').length - 1, 3, 'Überschrift, Einsätze, Adressen');
  // Rahmen und Notrufnummern stehen sofort da: Die Mitarbeiter-App hat keine Ladekarte
  assert.equal(app.split('<Ladekarte').length - 1, 1);
});
