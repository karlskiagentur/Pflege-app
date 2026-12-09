// Status-Karte der Klienten-App: Leistungsgruppe des Klienten.
// Wunsch der Geschäftsleitung (09.12.2026): Die Spalte „Pflegegrad“ im Reiter „Klienten“ heißt künftig
// „Leistungsgruppe“ und hat weitere Auswahlen (Verordnung §38, Privatversichert, Privatkunde) für Klienten, die
// anders abgerechnet werden.
// Geprüft wird: die Regel (src/leistungsgruppe.ts, mit dem TypeScript-Compiler übersetzt) – neuer und alter
// Spaltenname, lange Bezeichnungen –, der Einbau in App.tsx und dass /api/app-data die Spalte unter beiden Namen an
// die Klienten-App durchreicht. Airtable ist eine Attrappe; alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import appData from '../api/app-data.js';

const lies = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');
const quelle = lies('src/leistungsgruppe.ts');
const js = ts.transpileModule(quelle, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const L = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const app = lies('src/App.tsx');

const BISHER = { lang: false, schrift: 'text-3xl font-black', huelle: undefined, zeichen: undefined };

// ---------------------------------------------------------------- Regel: welcher Wert wird gezeigt
test('Leistungsgruppe: neuer Spaltenname „Leistungsgruppe“, alter Name „Pflegegrad“ – der neue hat Vorrang', () => {
  assert.equal(L.LEISTUNGSGRUPPE_FELD, 'Leistungsgruppe');
  assert.equal(L.PFLEGEGRAD_FELD, 'Pflegegrad');
  // vor der Umbenennung
  assert.equal(L.leistungsgruppe({ id: 'recKlientLg000001', fields: { Name: 'Erika Musterfrau', Pflegegrad: 'Pflegegrad 2' } }), 'Pflegegrad 2');
  // nach der Umbenennung
  assert.equal(L.leistungsgruppe({ id: 'recKlientLg000001', fields: { Name: 'Erika Musterfrau', Leistungsgruppe: 'Verordnung §38' } }), 'Verordnung §38');
  // beide vorhanden (z. B. neue Spalte angelegt, alte noch da): die neue zählt; ist sie leer, die alte
  assert.equal(L.leistungsgruppe({ fields: { Pflegegrad: 'Pflegegrad 3', Leistungsgruppe: 'Privatkunde' } }), 'Privatkunde');
  assert.equal(L.leistungsgruppe({ fields: { Leistungsgruppe: '', Pflegegrad: 'Pflegegrad 3' } }), 'Pflegegrad 3');
  assert.equal(L.leistungsgruppe({ fields: { Leistungsgruppe: '   ', Pflegegrad: 'Pflegegrad 3' } }), 'Pflegegrad 3');
  // schon ausgepackt (Felder direkt am Objekt)
  assert.equal(L.leistungsgruppe({ Name: 'Erika Musterfrau', Leistungsgruppe: 'Privatversichert' }), 'Privatversichert');
  // später noch einmal umbenannt: zählt, solange eines der beiden Wörter im Namen bleibt
  assert.equal(L.leistungsgruppe({ fields: { 'Leistungsgruppe (Abrechnung)': 'Privatkunde' } }), 'Privatkunde');
  assert.equal(L.leistungsgruppe({ fields: { 'Pflegegrad / Leistungsgruppe': 'Pflegegrad 1' } }), 'Pflegegrad 1');
  // andere Spalten zählen nie
  assert.equal(L.leistungsgruppe({ fields: { Name: 'Erika Musterfrau', Status: 'Aktiv', Versicherung: 'Musterkasse', Anrede: 'Frau' } }), '');
});

test('Leistungsgruppe: Text, Auswahl-Objekt und Liste werden gelesen; leer und kaputte Eingaben ergeben „“ – nie einen Fehler', () => {
  assert.equal(L.leistungsgruppe({ fields: { Leistungsgruppe: '  Pflegegrad 4 ' } }), 'Pflegegrad 4');
  assert.equal(L.leistungsgruppe({ fields: { Leistungsgruppe: { id: 'selLgTest00000001', name: 'Pflegegrad 5', color: 'yellowLight2' } } }), 'Pflegegrad 5');
  assert.equal(L.leistungsgruppe({ fields: { Pflegegrad: ['Pflegegrad 1'] } }), 'Pflegegrad 1');
  assert.equal(L.leistungsgruppe({ fields: { Pflegegrad: [null, '', 'Pflegegrad 2'] } }), 'Pflegegrad 2');
  assert.equal(L.leistungsgruppe({ fields: { Pflegegrad: 2 } }), '2');
  for (const leer of [undefined, null, '', 0, 7, 'Text', true, [], [{ fields: { Pflegegrad: 'Pflegegrad 2' } }], {}, { fields: null }, { fields: [] }, { fields: 'x' },
    { fields: {} }, { fields: { Pflegegrad: null } }, { fields: { Pflegegrad: {} } }, { fields: { Pflegegrad: [] } }, { fields: { Pflegegrad: true } }, { fields: { Leistungsgruppe: { name: 5 } } }]) {
    assert.doesNotThrow(() => L.leistungsgruppe(leer));
    assert.doesNotThrow(() => L.statusKarte(leer));
  }
  for (const leer of [undefined, null, {}, { fields: {} }, { fields: { Pflegegrad: null } }, { fields: { Pflegegrad: [] } }, { fields: { Pflegegrad: true } }]) {
    assert.equal(L.leistungsgruppe(leer), '');
  }
});

// ---------------------------------------------------------------- Regel: wie steht es auf der Karte
test('Status-Karte: alle bisherigen Bezeichnungen und „-“ sehen exakt aus wie vorher', () => {
  for (const wert of ['Pflegegrad 1', 'Pflegegrad 2', 'Pflegegrad 3', 'Pflegegrad 4', 'Pflegegrad 5']) {
    assert.deepEqual(L.statusKarte({ fields: { Pflegegrad: wert } }), { text: wert, ...BISHER }, wert);
    assert.deepEqual(L.statusKarte({ fields: { Leistungsgruppe: wert } }), { text: wert, ...BISHER }, wert);
  }
  // ohne Eintrag: „-“ wie bisher (kein leeres Feld in der Ansicht)
  assert.deepEqual(L.statusKarte({ fields: { Name: 'Erika Musterfrau' } }), { text: '-', ...BISHER });
  assert.deepEqual(L.statusKarte(null), { text: '-', ...BISHER });
  // die bisherige Schrift steht als Festwert da (darauf beruht „exakt wie vorher“)
  assert.equal(L.STATUS_SCHRIFT, 'text-3xl font-black');
});

test('Status-Karte: neue Bezeichnungen – „Verordnung §38“ und „Privatkunde“ groß, „Privatversichert“ kleiner und nie über den Rand', () => {
  assert.deepEqual(L.statusKarte({ fields: { Leistungsgruppe: 'Verordnung §38' } }), { text: 'Verordnung §38', ...BISHER });
  assert.deepEqual(L.statusKarte({ fields: { Leistungsgruppe: 'Privatkunde' } }), { text: 'Privatkunde', ...BISHER });
  const lang = L.statusKarte({ fields: { Leistungsgruppe: 'Privatversichert' } });
  assert.deepEqual(lang, { text: 'Privatversichert', lang: true, schrift: 'text-xl font-black [overflow-wrap:anywhere]', huelle: 'min-w-0', zeichen: 'shrink-0 ml-3' });
  // kleiner als die bisherige Schrift, gleiche Stärke; der Textblock darf schmaler werden, das Zeichen nicht
  assert.match(lang.schrift, /(^| )text-xl( |$)/);
  assert.match(lang.schrift, /(^| )font-black( |$)/);
  assert.match(lang.schrift, /\[overflow-wrap:anywhere\]/, 'ein noch längeres Wort bricht um, statt überzulaufen');
  assert.equal(lang.huelle, 'min-w-0');
  assert.match(lang.zeichen, /(^| )shrink-0( |$)/);
});

test('Status-Karte: lang ist eine Bezeichnung nur wegen eines langen WORTES (ab 12 Zeichen) – nicht wegen ihrer Länge', () => {
  assert.equal(L.LANGES_WORT_AB, 12);
  const lang = (wert) => L.statusKarte({ fields: { Leistungsgruppe: wert } }).lang;
  assert.equal(lang('Privatkunde'), false, '11 Zeichen');
  assert.equal(lang('Selbstzahler'), true, '12 Zeichen');
  assert.equal(lang('Privatversichert'), true);
  // mehrere kurze Wörter brechen am Leerzeichen um – bleiben groß
  assert.equal(lang('Privat versichert'), false);
  assert.equal(lang('Pflegegrad 2 mit Verordnung §38'), false);
  // hinter einem Bindestrich darf der Browser umbrechen: zwei kurze Teile
  assert.equal(lang('Privat-versichert'), false);
  assert.equal(lang('Kasse–Privat'), false);
  assert.equal(lang('Privatversichert-Zusatz'), true, 'ein Teil bleibt lang');
  // ein langes Wort irgendwo in der Bezeichnung genügt
  assert.equal(lang('Kunde Privatversichert'), true);
});

test('Sicherheit für ältere iPhones: kein „Lookbehind“ in Mustern der App (die App bliebe dort leer)', () => {
  // Safari kann (?<=…) und (?<!…) erst ab iOS 16.4 lesen; ein einziges solches Muster verhindert das Laden der App.
  const dateien = [...readdirSync(new URL('../src/', import.meta.url)).filter((d) => /\.(ts|tsx)$/.test(d)).map((d) => `src/${d}`),
    'api/_hinweis.js', 'api/_abrechnung.js', 'api/_zeitkonto.js', 'api/_feiertage.js'];
  assert.ok(dateien.includes('src/leistungsgruppe.ts') && dateien.includes('src/App.tsx') && dateien.length >= 12);
  for (const d of dateien) assert.ok(!/\(\?<[=!]/.test(lies(d)), `${d} enthält ein Lookbehind-Muster`);
});

// ---------------------------------------------------------------- Einbau in die Klienten-App (src/App.tsx)
test('App.tsx: die Status-Karte der Klienten-Startseite zeigt die Leistungsgruppe über die gemeinsame Regel', () => {
  assert.ok(app.includes("import { statusKarte } from './leistungsgruppe';"));
  const k0 = app.indexOf('function StatusKarte(');
  const baustein = app.slice(k0, app.indexOf('function AbwesenheitKarte(', k0));
  assert.ok(k0 > 0 && baustein.length > 200 && baustein.length < 1200);
  assert.ok(baustein.includes('const karte = statusKarte(klient);'));
  // Aufbau der Karte wie bisher: Sandfarbe, Überschrift „Status“, Wert, Kalender-Zeichen rechts
  assert.ok(baustein.includes('<div className="bg-[#d2c2ad] rounded-[2rem] p-7 text-white shadow-md flex justify-between items-center">'));
  assert.match(baustein, /<div className=\{karte\.huelle\}>\s*<p className="text-\[10px\] uppercase font-bold opacity-80 mb-1 tracking-widest">Status<\/p>\s*<h2 className=\{karte\.schrift\}>\{karte\.text\}<\/h2>\s*<\/div>\s*<CalendarIcon size=\{28\} className=\{karte\.zeichen\} \/>/);
  // genau eine Stelle – die Startseite der Klienten-App; der feste Spaltenname „Pflegegrad“ steht nicht mehr im Code
  assert.equal(app.split('<StatusKarte').length - 1, 1);
  assert.ok(app.includes('<StatusKarte klient={patientData} />'));
  assert.equal(app.split('statusKarte(').length - 1, 1);
  assert.ok(!/['"`]Pflegegrad['"`]/.test(app), 'kein fester Spaltenname mehr in App.tsx');
  assert.ok(!/['"`]Leistungsgruppe['"`]/.test(app), 'die Spaltennamen stehen nur in src/leistungsgruppe.ts');
  // die Karte steht zwischen dem Push-Hinweis und den Aufgaben der Startseite
  const a = app.indexOf("patientPushStatus === 'install'"); const s = app.indexOf('<StatusKarte klient={patientData} />'); const z = app.indexOf('Aufgaben ({openTasksCount} offen)');
  assert.ok(a > 0 && s > a && z > s, 'Reihenfolge auf der Startseite wie bisher');
});

// ---------------------------------------------------------------- Server: die Spalte kommt in der Klienten-App an
const KL_TOKEN = 'KlientToken_leistungsgruppe_abcdefghijklmnopqrstuv';
const PID = 'recPatLeistung001';
const T = { PATIENTEN: 'tbl5uUUSgC9p10BHQ' };
function klientenWelt(klientFelder) {
  return airtableAttrappe(async (a) => {
    if (a.tabelle === T.PATIENTEN && a.methode === 'GET') {
      return antwort(200, { records: a.formel.includes(KL_TOKEN) ? [{ id: PID, fields: { Name: 'Erika Musterfrau', Session_Token: KL_TOKEN, Zuletzt_aktiv: new Date().toISOString(), ...klientFelder } }] : [] });
    }
    if (a.methode !== 'GET') return antwort(500, { error: 'UNERWARTETER_SCHREIBZUGRIFF' });
    return antwort(200, { records: [] });
  });
}

test('app-data: die Leistungsgruppe erreicht die Klienten-App – unter dem alten und unter dem neuen Spaltennamen', async () => {
  for (const [spalte, wert] of [['Pflegegrad', 'Pflegegrad 2'], ['Leistungsgruppe', 'Verordnung §38'], ['Leistungsgruppe', 'Privatversichert'], ['Leistungsgruppe', 'Privatkunde']]) {
    klientenWelt({ [spalte]: wert });
    const res = antwortObjekt();
    await appData(anfrage({ token: KL_TOKEN }), res);
    assert.equal(res.statusCode, 200);
    const klient = res.body.data.patienten_daten;
    assert.equal(klient.fields[spalte], wert, `${spalte} wird durchgereicht`);
    // und genau das zeigt die Karte
    assert.equal(L.statusKarte(klient).text, wert);
    // interne Felder bleiben draußen
    assert.ok(!('Session_Token' in klient.fields));
  }
});
