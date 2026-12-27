// Startseite vor der Anmeldung („Rundum umsorgt“, Wunsch Karl vom 26.12.2026, Farben und Hände vom 27.12.2026).
// Geprüft wird: Gruß und Texte, der Zeilenwechsel mit seinem Ende, die Anordnung auf allen Bühnengrößen (nichts ragt
// hinaus, nichts liegt aufeinander), die Farben (nur die Töne der bisherigen Anmeldung), die Bilddateien samt Größenbudget
// und der Einbau in Startseite.tsx, StartHaende.tsx, startseite.css und App.tsx. Die Regeln (src/startseite-regeln.ts) werden mit
// dem TypeScript-Compiler übersetzt. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import ts from 'typescript';
import './_hilfen.mjs';

const pfad = (p) => new URL(`../${p}`, import.meta.url);
const lies = (p) => readFileSync(pfad(p), 'utf8');
const js = ts.transpileModule(lies('src/startseite-regeln.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const S = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const tsx = lies('src/Startseite.tsx');
const haende = lies('src/StartHaende.tsx');
const css = lies('src/startseite.css');
const app = lies('src/App.tsx');
const bilderImCode = tsx.split('<img ').slice(1).map((s) => `<img ${s.slice(0, s.indexOf('/>') + 2)}`);
const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('Gruß nach der Uhr: bis 10:59 Uhr Morgen, bis 17:59 Uhr Tag, sonst Abend', () => {
  const soll = (h) => (h >= 4 && h <= 10 ? 'Guten Morgen' : h >= 11 && h <= 17 ? 'Guten Tag' : 'Guten Abend');
  for (let h = 0; h < 24; h += 1) assert.equal(S.gruss(h), soll(h), `${h} Uhr`);
  assert.equal(S.gruss(NaN), 'Guten Abend');
});

test('Der Satz: Es stehen genau die mit der Website abgeglichenen Beispiele da, die erste Zeile ist die Ruhezeile', () => {
  assert.deepEqual(S.ZEILEN.map((z) => `${z.text} -> ${z.ding}`), [
    'in Ihrem Zuhause -> haus', 'beim Einkaufen -> einkauf', 'beim Kochen -> topf', 'im Haushalt -> eimer',
    'bei einer Tasse Kaffee -> tasse',
  ]);
  for (const z of S.ZEILEN) assert.ok(S.DINGE.includes(z.ding), z.ding);
  // Karl, 27.12.2026: „lasse den regenschirm, würfel und spielfigur und schlüssel weg“ – diese acht bleiben
  assert.deepEqual([...S.DINGE].sort(), ['buch', 'eimer', 'einkauf', 'haus', 'tasse', 'topf', 'tulpen', 'waesche']);
});

test('Zeilenwechsel: jede Zeile zweimal, dann Ruhe auf der ersten', () => {
  let s = S.ZEILEN_START;
  const folge = [];
  assert.equal(S.zeileRuht(s), false, 'am Anfang wird gewechselt');
  while (!S.zeileRuht(s)) { s = S.naechsteZeile(s); folge.push(s.i); assert.ok(folge.length < 50, 'kommt zur Ruhe'); }
  assert.deepEqual(folge, [1, 2, 3, 4, 0, 1, 2, 3, 4, 0]);
  assert.deepEqual(S.ZEILEN_START, { i: 0, n: 0 }, 'der Anfang bleibt unverändert');
  assert.ok(S.ZEILE_MS >= 2500, 'jede Zeile steht lange genug zum Lesen');
});

test('Antippen: Die Zeile zum Ding steht sofort da – vor, während und nach dem Wechsel, und danach kehrt Ruhe ein', () => {
  for (const vorher of [S.ZEILEN_START, { i: 3, n: 3 }, { i: 0, n: 10 }, { i: 4, n: 40 }]) {
    for (const [i, z] of S.ZEILEN.entries()) {
      const s = S.zeileZu(vorher, z.ding);
      assert.equal(s.i, i); assert.equal(s.n, vorher.n);
      if (i === vorher.i) assert.equal(s, vorher, 'steht sie schon da, ändert sich nichts (kein Flackern)');
      let k = s; let schritte = 0;
      while (!S.zeileRuht(k)) { k = S.naechsteZeile(k); schritte += 1; assert.ok(schritte < 20); }
      assert.equal(k.i, 0, 'Ruhe immer auf der ersten Zeile');
    }
    for (const ohne of ['tulpen', 'buch', 'gibt-es-nicht']) assert.equal(S.zeileZu(vorher, ohne), vorher);
  }
});

test('Anordnung: auf jeder Bühne ragt nichts hinaus, nichts liegt aufeinander, das Herz steht in der Mitte', () => {
  for (let b = 300; b <= 560; b += 10) {
    let anzahlVorher = 0;
    for (let h = 0; h <= 700; h += 3) {
      const a = S.anordnung(b, h); const wo = `${b}×${h}`;
      assert.ok(a.dinge.length >= anzahlVorher, `${wo}: mehr Platz, nie weniger Dinge`); anzahlVorher = a.dinge.length;
      assert.equal(a.dinge.length, h < 88 ? 0 : h < 126 ? 4 : h < 186 ? 6 : 8, wo);
      assert.equal(a.herz !== null, h >= 70, wo);
      if (a.herz) {
        assert.equal(a.herz.x, b / 2, wo);
        assert.ok(a.herz.y - a.herz.g / 2 >= 0 && a.herz.y + a.herz.g / 2 <= h, `${wo}: Herz auf der Bühne`);
      }
      assert.equal(new Set(a.dinge.map((p) => p.id)).size, a.dinge.length, wo);
      // Kranz: links und rechts vom Herzen liegen gleich viele Dinge
      assert.equal(a.dinge.filter((p) => p.x < b / 2).length, a.dinge.filter((p) => p.x > b / 2).length, `${wo}: beide Seiten gleich`);
      a.dinge.forEach((p, i) => {
        assert.ok(S.DINGE.includes(p.id), p.id);
        // 4 Pixel Rand: Die Dinge schweben um bis zu 4 Pixel und sollen dabei nicht angeschnitten werden
        assert.ok(Math.min(p.x - p.g / 2, b - p.x - p.g / 2, p.y - p.g / 2, h - p.y - p.g / 2) >= 4, `${wo}: ${p.id} ragt hinaus`);
        assert.ok(p.g >= 30, `${wo}: ${p.id} ist zu klein`);
        assert.ok([0, 1, 2].includes(p.wurf), p.id);
        // Abstand der Mitten gegen die mittlere Kantenlänge: unter 0,78 berühren sich die Umrisse
        for (const q of a.dinge.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) / ((p.g + q.g) / 2) > 0.78, `${wo}: ${p.id} liegt auf ${q.id}`);
        assert.ok(Math.hypot(p.x - a.herz.x, p.y - a.herz.y) / ((p.g + a.herz.g) / 2) > 0.8, `${wo}: ${p.id} liegt auf dem Herzen`);
      });
      assert.deepEqual(a.blasen.map((p) => p.id), h >= 230 ? ['gruss'] : [], wo);
      for (const p of a.blasen) {
        assert.ok(p.x - p.g / 2 >= 0 && p.x + p.g / 2 <= b && p.y - p.g * 0.23 >= 0, `${wo}: Sprechblase auf der Bühne`);
        // Der Gruß gehört dem Menschen im Herzen: über dessen Kopf (rechts der Mitte, im oberen Zehntel des Herzens)
        assert.ok(p.x > a.herz.x && p.y + p.g * 0.23 <= a.herz.y - a.herz.g * 0.4, `${wo}: Sprechblase über dem Kopf`);
        for (const q of a.dinge) assert.ok(Math.abs(p.x - q.x) >= p.g * 0.42 + q.g * 0.30 || Math.abs(p.y - q.y) >= p.g * 0.2 + q.g * 0.42, `${wo}: Sprechblase liegt auf ${q.id}`);
      }
    }
  }
});

test('Anordnung: unbrauchbare Maße ergeben eine leere Bühne statt eines Fehlers', () => {
  for (const [b, h] of [[0, 0], [390, 0], [0, 400], [-5, 300], [390, 69.9], [NaN, 300], [390, NaN], [undefined, undefined]]) {
    assert.deepEqual(S.anordnung(b, h), { herz: null, dinge: [], blasen: [] }, `${b}×${h}`);
  }
});

test('Bilder und Schriften: vollständig, echte Dateien, zusammen unter 220 KB', () => {
  const ordner = 'src/assets/start';
  const soll = [...S.DINGE, 'decke', 'haende-links', 'haende-rechts', 'haende-finger'].map((n) => `${n}.webp`).concat(['schrift-rund.woff2', 'schrift-hand.woff2']).sort();
  assert.deepEqual(readdirSync(pfad(ordner)).sort(), soll, 'keine fehlende und keine überzählige Datei');
  let summe = 0;
  for (const n of soll) {
    const roh = readFileSync(pfad(`${ordner}/${n}`)); summe += roh.length;
    if (n.endsWith('.webp')) assert.equal(roh.toString('latin1', 0, 4) + roh.toString('latin1', 8, 12), 'RIFFWEBP', n);
    else assert.equal(roh.toString('latin1', 0, 4), 'wOF2', n);
    assert.ok(roh.length <= (n === 'decke.webp' ? 100_000 : n.startsWith('haende-') ? 20_000 : 12_000), `${n}: ${roh.length} Bytes`);
    assert.ok([tsx, haende, css].some((t) => t.includes(`./assets/start/${n}`)), `${n} wird benutzt`);
  }
  assert.ok(summe < 220_000, `${summe} Bytes`);
  // Lizenz der Schriften (SIL OFL 1.1) liegt der App bei
  const lizenz = lies('public/schriften-lizenz.txt');
  for (const t of ['The Fredoka Project Authors', 'The Caveat Project Authors', 'SIL OPEN FONT LICENSE Version 1.1']) assert.ok(lizenz.includes(t), t);
  assert.ok(statSync(pfad('public/logo.png')).size > 1000);
});

test('Farben: nur die Töne der bisherigen Anmeldung und des Logos, keine Abweichung', () => {
  // Karl, 27.12.2026: „farblich müsste alles, vorallem das Logo exakt die Töne haben vom bisherigen und keine Abweichung“
  const erlaubt = new Set(['#f9f7f4', '#ffffff', '#3a3a3a', '#b5a48b', '#c9b99f', '#eedbbf', '#dccfbc', '#6b5f4e']);
  const lang = (h) => (h.length === 4 ? `#${[...h.slice(1)].map((z) => z + z).join('')}` : h).toLowerCase();
  const fremd = [];
  for (const t of [css, tsx, haende].map(ohneKommentare)) {
    for (const [h] of t.matchAll(/#[0-9a-f]{3,8}\b/gi)) if (!erlaubt.has(lang(h))) fremd.push(h);
    for (const [ganz, r, g, b] of t.matchAll(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)[^)]*\)/g)) if (!erlaubt.has(`#${[r, g, b].map((z) => (+z).toString(16).padStart(2, '0')).join('')}`)) fremd.push(ganz);
    fremd.push(...(t.match(/\b(hsla?|oklch|lab|lch|color-mix)\(/g) || []));
  }
  assert.deepEqual(fremd, []);
  // Das große Herz trägt die beiden Farben, die auch in der Logo-Datei stehen (Farbtafel der PNG-Datei)
  assert.match(css, /\.wl-hand \{ fill: #C9B99F;/); assert.match(css, /\.wl-mensch \{ fill: #EEDBBF;/);
  const png = readFileSync(pfad('public/logo.png')); const i = png.indexOf('PLTE', 0, 'latin1');
  const tafel = new Set(); for (let k = i + 4; k < i + 4 + png.readUInt32BE(i - 4); k += 3) tafel.add(png.toString('hex', k, k + 3));
  assert.ok(tafel.has('c9b99f') && tafel.has('eedbbf'), 'die Töne stehen so im Logo');
  // Knöpfe wie bisher: gefüllt mit weißer Schrift, und weiß mit Rand und Schrift in derselben Farbe
  assert.match(css, /\.wl-knopf-klient \{[^}]*background: #B5A48B; color: #fff; \}/);
  assert.match(css, /\.wl-knopf-ma \{[^}]*background: #fff; color: #B5A48B; border: 2px solid #B5A48B;/);
});

test('Nichts kommt von außen: keine fremde Adresse in Startseite und Gestaltung', () => {
  for (const [n, t] of [['Startseite.tsx', tsx], ['StartHaende.tsx', haende], ['startseite.css', css]]) assert.doesNotMatch(ohneKommentare(t), /https?:\/\/|url\(\s*['"]?\/\//, n);
});

test('Knöpfe: Beschriftung wie bisher, sofort bedienbar, nichts Bewegtes liegt darüber', () => {
  assert.match(tsx, /<button type="button" className="wl-knopf wl-knopf-klient" onClick=\{onKlient\}>.*Ich bin Klient<\/button>/);
  assert.match(tsx, /<button type="button" className="wl-knopf wl-knopf-ma" onClick=\{onMitarbeiter\}>.*Ich bin Mitarbeiter<\/button>/);
  assert.equal((tsx.match(/<button/g) || []).length, 2, 'genau zwei Knöpfe');
  assert.ok(tsx.includes('Wer möchte sich anmelden?'));
  assert.doesNotMatch(tsx, /disabled|pointer-events/, 'die Knöpfe sind nie gesperrt');
  const decke = Number(/\.wl-decke \{[^}]*z-index: (\d+)/.exec(css)[1]);
  const buehne = Number(/\.wl-buehne \{[^}]*z-index: (\d+)/.exec(css)[1]);
  const satz = Number(/\.wl-satz \{[^}]*z-index: (\d+)/.exec(css)[1]);
  assert.ok(decke > buehne && decke > satz, 'die Decke mit den Knöpfen liegt zuoberst');
  // Die Hände liegen im selben Kasten wie die Knöpfe: Sie stehen davor im Aufbau und fangen keinen Tipp ab
  assert.match(css, /\.wl-haende \{[^}]*pointer-events: none; \}/);
  assert.ok(tsx.indexOf('<StartHaende />') > tsx.indexOf('className="wl-decke"') && tsx.indexOf('<StartHaende />') < tsx.indexOf('<p className="wl-etikett">'));
  assert.doesNotMatch(haende, /<button|onClick|onPointer/);
});

test('Vorleser: Alles Bewegte ist verborgen, der Satz wird ohne das durchgestrichene Wort gelesen', () => {
  assert.match(tsx, /className="wl-buehne" aria-hidden="true"/);
  assert.match(tsx, /<h1 className="wl-satz" aria-label="Rundum umsorgt in Ihrem Zuhause">\s*<span aria-hidden="true">/);
  assert.match(tsx, /<s className="wl-wort"[^>]*>versorgt<\/s>/);
  assert.match(haende, /<div className="wl-haende" aria-hidden="true">/);
  assert.equal(bilderImCode.length, 3, 'Logo, Dinge, Decke');
  for (const b of bilderImCode) assert.match(b, / alt="/, b);
  assert.match(tsx, /src="\/logo\.png" alt="Wunschlos Pflege"/);
});

test('Fehlende Bilder verschwinden still: Jedes Bild außer dem Logo hat seinen Ausweg', () => {
  const bilder = bilderImCode.filter((b) => !b.includes('/logo.png'));
  assert.equal(bilder.length, 2, 'Dinge, Decke');
  for (const b of bilder) assert.match(b, /onError=\{\(\) => bildFehlt\(/, b);
  // Hände: Fehlt eine Ebene, verschwindet das ganze Bild – eine halbe Hand gibt es nicht
  assert.equal((haende.match(/<img /g) || []).length, 1); assert.match(haende, /<img [^>]*onError=\{\(\) => setFehlt\(true\)\} \/>/); assert.match(haende, /if \(fehlt\) return null;/);
  assert.match(css, /\.wl-decke::before \{[^}]*clip-path: circle\(/, 'ohne Deckenbild steht dieselbe Kuppel in Wollfarbe da');
});

test('Auftakt: wartet höchstens drei Sekunden auf Bilder und Schriften, läuft einmal je App-Start', () => {
  assert.ok(Number(/const WARTE_MS = (\d+);/.exec(tsx)[1]) <= 3000);
  assert.ok(Number(/const RUHE_MS = (\d+);/.exec(tsx)[1]) <= 800);
  assert.match(tsx, /const notfalls = setTimeout\(start, WARTE_MS\);/);
  assert.match(tsx, /Promise\.all\(\[ruhe, \.\.\.bilder, \.\.\.schriften\]\)\.then\(start, start\);/);
  assert.match(tsx, /if \(los\) \{ schonGezeigt = true; return; \}/);
  assert.match(tsx, /useState<boolean>\(\(\) => schonGezeigt \|\| wenigBewegung\(\)\)/);
});

test('„Bewegung reduzieren“ am Gerät: nichts bewegt sich, alles ist sichtbar, die Zeile bleibt stehen', () => {
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(block, /\.wl-karte \*, \.wl-karte \*::before, \.wl-karte \*::after \{ animation: none !important; transition: none !important; \}/);
  for (const k of ['.wl-wort', '.wl-herz', '.wl-flug-x', '.wl-flug-y', '.wl-h-ebene, .wl-h-schatten, .wl-h-herz']) assert.ok(block.includes(`${k} { opacity: 1;`), k);
  assert.match(tsx, /if \(!los \|\| wenigBewegung\(\) \|\| zeileRuht\(stand\)\) return;/);
});

test('Akku: Nach dem letzten Wechsel steht alles – Dinge, Hände und Herz', () => {
  assert.match(tsx, /\$\{zeileRuht\(stand\) \? ' wl-ruhe' : ''\}/);
  assert.match(css, /\.wl-ruhe \.wl-schweb, \.wl-ruhe \.wl-haende \* \{ animation-play-state: paused !important; \}/);
  const endlos = [...css.matchAll(/^(.*)\{[^}]*infinite[^}]*\}/gm)].map((m) => m[1].trim());
  assert.deepEqual(endlos, ['.wl-los .wl-schweb', '.wl-los .wl-h-innen', '.wl-los .wl-h-herz svg'], 'keine weitere Dauerbewegung');
});

test('Gestaltung: Jede Klasse und jede Bewegung gibt es wirklich (Tippfehler fallen sonst nicht auf)', () => {
  const rein = ohneKommentare(css);
  const imCss = new Set([...rein.matchAll(/\.(wl-[a-z-]+)/g)].map((m) => m[1]));
  const imTsx = new Set([...ohneKommentare(tsx + haende).matchAll(/\bwl-[a-z-]+/g)].map((m) => m[0]));
  assert.deepEqual([...imTsx].filter((k) => !imCss.has(k)), [], 'Klasse ohne Gestaltung');
  assert.deepEqual([...imCss].filter((k) => !imTsx.has(k)), [], 'Gestaltung ohne Klasse');
  const definiert = new Set([...rein.matchAll(/@keyframes (wl-[a-z-]+)/g)].map((m) => m[1]));
  const benutzt = new Set([...rein.matchAll(/animation:([^;]+);/g)].flatMap((m) => m[1].match(/wl-[a-z-]+/g) || []));
  assert.deepEqual([...benutzt].sort(), [...definiert].sort());
});

test('Hände: Die Ebenen passen genau aufeinander, auf jeder Breite', () => {
  // Handfläche und Fingerkuppen der linken Hand sind zwei Bilder. Sie laufen nur gemeinsam, wenn beide dieselbe Klasse
  // tragen, jede Ebene den ganzen Rahmen füllt und der Rahmen immer dasselbe Seitenverhältnis hat (1776 zu 650).
  const seiten = [...haende.matchAll(/seite: '(wl-h-[a-z]+)', bild: ([a-z]+)/g)].map((m) => `${m[2]}=${m[1]}`);
  assert.deepEqual(seiten, ['links=wl-h-links', 'rechts=wl-h-rechts', 'finger=wl-h-links'], 'Reihenfolge = Tiefe');
  assert.match(css, /\.wl-h-ebene, \.wl-h-innen \{ position: absolute; inset: 0; display: block; \}/);
  assert.match(css, /\.wl-haende \{[^}]*width: 100%; height: var\(--bild\);/);
  const vw = Number(/\.wl-karte \{ --bild: ([\d.]+)vw;/.exec(css)[1]);
  const karte = /@media \(min-width: 560px\) \{[\s\S]*?--bild: ([\d.]+)px;[^}]*width: (\d+)px;/.exec(css);
  assert.ok(Math.abs(vw / 100 - 650 / 1776) < 0.0005, `${vw}vw`);
  assert.ok(Math.abs(Number(karte[1]) / Number(karte[2]) - 650 / 1776) < 0.0005, `${karte[1]} von ${karte[2]} Pixeln`);
});

test('Zwei Bewegungen auf einem Element: Die zweite überdeckt die erste nicht schon in ihrer Wartezeit', () => {
  // Mit „both“ gilt der Anfang einer Bewegung bereits, während sie noch wartet. Bei zweien auf demselben Element fiel
  // dadurch die erste aus: Hand und Mensch fanden nicht zusammen, das Herz war von Anfang an geschlossen.
  const doppelt = [...ohneKommentare(css).matchAll(/animation:([^;]+);/g)].map((m) => m[1].split(/,(?![^(]*\))/)).filter((t) => t.length > 1);
  assert.equal(doppelt.length, 2, 'Hand und Mensch');
  for (const [erste, ...weitere] of doppelt) {
    assert.match(erste, /\bboth\b/, erste);
    for (const w of weitere) assert.doesNotMatch(w, /\b(both|backwards)\b/, w);
  }
});

test('App.tsx: Die Startseite steht vor der Anmeldung, das Formular danach ist unverändert erreichbar', () => {
  assert.match(app, /if \(\(!patientId \|\| !token\) && loginMode === 'select'\) return \(\s*<Startseite onKlient=\{\(\) => setLoginMode\('patient'\)\} onMitarbeiter=\{\(\) => setLoginMode\('mitarbeiter'\)\} \/>\s*\);/);
  assert.ok(app.indexOf('<Startseite ') < app.indexOf("{loginMode !== 'select' && ("), 'erst die Startseite, dann das Formular');
  assert.ok(app.indexOf('if (mitarbeiterId) {') < app.indexOf('<Startseite '), 'angemeldete Mitarbeiter sehen sie nicht');
  assert.match(app, /setLoginMode\('select'\); setLoginError\(null\); setFullName\(''\); setLoginCode\(''\);/, '„Zurück“ führt wieder zur Startseite');
  assert.equal((app.match(/Ich bin (Klient|Mitarbeiter)</g) || []).length, 0, 'die alte Auswahl ist weg');
  assert.doesNotMatch(app, /Willkommen<\/h2>/);
});

test('Anmeldeformular: Das Feld „Kunden-Nr“ bleibt im Kasten', () => {
  // Ein Eingabefeld in einer Flex-Zeile schrumpft ohne min-w-0 nicht unter seine Grundbreite (rund 20 Zeichen) – es
  // ragte dadurch auf jedem Handy rechts über den weißen Kasten hinaus.
  const zeile = app.split('\n').find((z) => z.includes('placeholder="Kunden-Nr"'));
  assert.match(zeile, /className="flex-1 min-w-0 /);
});
