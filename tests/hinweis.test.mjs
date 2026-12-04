// Hinweis des Büros zu einem Einsatz (Spalte „Hinweis“ im Dienstplan) und Uhrzeit von–bis auf den Einsatzkarten
// der Mitarbeiter-App. Wunsch der Geschäftsleitung (04.12.2026): „… ein Feld ‚Hinweis‘ …, damit ich bei einzelnen
// Kundenterminen Infos oder besondere Anweisungen eintragen kann. Das soll dann in der App direkt unter den
// Kundendaten angezeigt werden. Außerdem bitte noch die Uhrzeit von–bis anzeigen.“
// Geprüft wird: die Regel (api/_hinweis.js), dass der Hinweis NIE an Klienten geht (/api/app-data), dass ihn die
// Pflegekraft mit ihren Einsätzen bekommt (/api/ma-termine), die „Geändert“-Markierung und der Einbau in App.tsx.
// Airtable ist eine Attrappe; alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import * as hinweisModul from '../api/_hinweis.js';
import { HINWEIS_FELD, hinweisFelder, einsatzHinweis } from '../api/_hinweis.js';
import { heuteBerlin } from '../api/_freigabe.js';
import { plusTage } from '../api/_lohn.js';
import appData, { INTERNE_FELDER, NUR_MITARBEITER_FELDER } from '../api/app-data.js';
import maTermine from '../api/ma-termine.js';

const lies = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');
const app = lies('src/App.tsx');

const T = {
  PATIENTEN: 'tbl5uUUSgC9p10BHQ', PERSONAL: 'tbl3pMfhOLYPsQ5jF', BESUCHE: 'tblXJOSz4LaJCG10M', AUFGABEN: 'tbllNVrLFPfjRltL4',
  DOKUMENTE: 'tblKoScXr5PeI8HKl', KONTAKTE: 'tbl0rLFTYlqNwDigk',
};
const TEXT = 'Bitte klingeln und kurz warten.\nEinkaufsliste liegt auf dem Küchentisch.';

// ---------------------------------------------------------------- Regel
test('Regel: Spalte „Hinweis“ – Text getrimmt, Zeilenumbrüche bleiben, leer = kein Hinweis', () => {
  assert.equal(HINWEIS_FELD, 'Hinweis');
  assert.equal(einsatzHinweis({ Hinweis: TEXT }), TEXT);
  assert.equal(einsatzHinweis({ Hinweis: `  ${TEXT}\n\n ` }), TEXT);
  assert.equal(einsatzHinweis({ Hinweis: 'Zeile 1\r\nZeile 2\rZeile 3' }), 'Zeile 1\nZeile 2\nZeile 3');
  for (const leer of [undefined, null, '', '   ', '\n\n', [], {}, false, true, 0, 7]) {
    assert.equal(einsatzHinweis({ Hinweis: leer }), '', JSON.stringify(leer));
  }
  // Formen, die Airtable liefern kann (Liste eines Nachschlagefelds, Auswahl)
  assert.equal(einsatzHinweis({ Hinweis: [' Schlüssel beim Nachbarn ', ''] }), 'Schlüssel beim Nachbarn');
  assert.equal(einsatzHinweis({ Hinweis: { name: 'Hund im Haus' } }), 'Hund im Haus');
  // andere Felder sind kein Hinweis
  assert.equal(einsatzHinweis({ 'Tätigkeit': 'Grundpflege', Notiz_Intern: 'intern', Notiz_Patient: 'Wunsch' }), '');
  // kaputte Eingaben: nie ein Fehler
  for (const f of [null, undefined, 'x', 7, [], ['Hinweis']]) {
    assert.equal(einsatzHinweis(f), '', JSON.stringify(f));
    assert.deepEqual(hinweisFelder(f), [], JSON.stringify(f));
  }
});

test('Regel: umbenannte Spalte mit „Hinweis“ im Namen zählt weiter; die Spalte „Hinweis“ hat Vorrang', () => {
  assert.deepEqual(hinweisFelder({ Hinweis: 'a', 'Tätigkeit': 'b' }), ['Hinweis']);
  assert.deepEqual(hinweisFelder({ 'Hinweis Pflegekraft': 'a', hinweis_alt: 'b', Datum: '2026-12-07' }).sort(), ['Hinweis Pflegekraft', 'hinweis_alt']);
  assert.equal(einsatzHinweis({ 'Hinweis für Mitarbeiter': 'Bitte Handschuhe mitbringen' }), 'Bitte Handschuhe mitbringen');
  assert.equal(einsatzHinweis({ 'Hinweis alt': 'alt', Hinweis: 'neu' }), 'neu');
  assert.equal(einsatzHinweis({ Hinweis: '  ', 'Hinweis Pflegekraft': 'ersatzweise' }), 'ersatzweise', 'leere Spalte „Hinweis“: die umbenannte zählt');
});

test('Typen: alle Exporte von api/_hinweis.js sind in api/_hinweis.d.ts deklariert', () => {
  const typen = lies('api/_hinweis.d.ts');
  for (const name of Object.keys(hinweisModul)) assert.ok(new RegExp(`\\b${name}\\b`).test(typen), `${name} fehlt in _hinweis.d.ts`);
  assert.deepEqual(Object.keys(hinweisModul).sort(), ['HINWEIS_FELD', 'einsatzHinweis', 'hinweisFelder']);
});

// ---------------------------------------------------------------- Klienten bekommen den Hinweis nie (/api/app-data)
const KL_TOKEN = 'KlientToken_karteHw_abcdefghijklmnopqrstuvwxyz';
const PID = 'recPatKarteHw001';
const HEUTE = heuteBerlin();
const besuch = (id, felder = {}) => ({ id, createdTime: '2026-12-01T09:00:00.000Z', fields: {
  'Tätigkeit': 'Unterstützung', Datum: HEUTE, Von: '14:00', Bis: '16:00', Uhrzeit: new Date(`${HEUTE}T14:00:00+01:00`).toISOString(),
  Status: 'Bestätigt', Patient: [PID], PatientID_live: [PID], Patient_Name: ['Erika Musterfrau'], Pfleger_Name: ['Testa P.'],
  Push_senden: 'Gesendet', ...felder,
} });
function klientenWelt(besuche) {
  return airtableAttrappe(async (a) => {
    if (a.tabelle === T.PATIENTEN && a.methode === 'GET') {
      return antwort(200, { records: a.formel.includes(KL_TOKEN) ? [{ id: PID, fields: { Name: 'Erika Musterfrau', Session_Token: KL_TOKEN, Zuletzt_aktiv: new Date().toISOString() } }] : [] });
    }
    if (a.methode !== 'GET') return antwort(500, { error: 'UNERWARTETER_SCHREIBZUGRIFF' });
    if (a.tabelle === T.BESUCHE) return antwort(200, { records: besuche });
    return antwort(200, { records: [] });
  });
}

test('app-data: der Hinweis geht nie an Klienten – auch nicht unter umbenanntem Feldnamen; alles andere bleibt', async () => {
  const mit = besuch('recBesKarteHw0001', { Hinweis: TEXT });
  const umbenannt = besuch('recBesKarteHw0002', { 'Hinweis Pflegekraft': 'Schlüssel liegt im Blumentopf', hinweis_alt: 'noch ein Text' });
  const ohne = besuch('recBesKarteHw0003');
  klientenWelt([mit, umbenannt, ohne]);
  const res = antwortObjekt();
  await appData(anfrage({ token: KL_TOKEN }), res);
  assert.equal(res.statusCode, 200);
  const json = JSON.stringify(res.body);
  for (const geheim of ['Hinweis', 'hinweis', 'klingeln', 'Küchentisch', 'Blumentopf', 'noch ein Text']) {
    assert.equal(json.includes(geheim), false, `„${geheim}“ darf nicht übertragen werden`);
  }
  const besuche = res.body.data.besuche;
  assert.deepEqual(besuche.map((b) => b.id), [mit.id, umbenannt.id, ohne.id], 'kein Termin fällt deshalb weg');
  // Der Termin selbst bleibt vollständig: gleiche Felder wie beim Termin ohne Hinweis
  assert.deepEqual(Object.keys(besuche[0].fields).sort(), Object.keys(besuche[2].fields).sort());
  assert.deepEqual(besuche[0].fields, besuche[2].fields);
  assert.equal(besuche[0].fields['Tätigkeit'], 'Unterstützung');
  assert.equal(besuche[0].fields.Bis, '16:00');
  assert.equal(mit.fields.Hinweis, TEXT, 'Original darf nicht verändert werden');
  // Die bisherigen Listen bleiben, wie sie waren (der Hinweis läuft über hinweisFelder)
  assert.deepEqual(NUR_MITARBEITER_FELDER.besuch, ['Abwesend/Urlaub', 'Stunden Urlaub/Gleitzeit']);
  assert.equal(INTERNE_FELDER.besuch.includes('Hinweis'), false);
  const quelle = lies('api/app-data.js');
  assert.ok(quelle.includes('...hinweisFelder(b && b.fields),'), 'app-data entfernt die Hinweis-Spalten');
});

// ---------------------------------------------------------------- Die Pflegekraft bekommt den Hinweis (/api/ma-termine)
const MA_TOKEN = 'MaToken_karteHw_abcdefghijklmnopqrstuvwxyz01';
const MA = 'recMaKarteHw0001';
test('ma-termine: die Pflegekraft bekommt den Hinweis mit dem Einsatz – unverändert, mit Von und Bis', async () => {
  const morgen = plusTage(HEUTE, 1);
  const einsaetze = [
    besuch('recBesKarteHw0011', { Hinweis: TEXT, Pfleger: [MA], Pfleger_ID: [MA] }),
    besuch('recBesKarteHw0012', { Pfleger: [MA], Pfleger_ID: [MA] }),
    // Planung für morgen ohne „Senden“: fehlt wie bisher ganz – samt Hinweis
    besuch('recBesKarteHw0013', { Datum: morgen, Uhrzeit: new Date(`${morgen}T09:00:00+01:00`).toISOString(), Push_senden: undefined, Hinweis: 'Entwurf', Pfleger: [MA], Pfleger_ID: [MA] }),
  ];
  airtableAttrappe(async (a) => {
    if (a.tabelle === T.PERSONAL) return antwort(200, { records: a.formel.includes(MA_TOKEN) ? [{ id: MA, fields: { Name: 'Testa P.', Aktiv: true } }] : [] });
    if (a.tabelle === T.BESUCHE) return antwort(200, { records: einsaetze });
    return antwort(200, { records: [] });
  });
  const res = antwortObjekt();
  await maTermine(anfrage({ method: 'POST', token: MA_TOKEN, body: { format: 2 } }), res);
  assert.equal(res.statusCode, 200);
  const termine = res.body.termine;
  assert.deepEqual(termine.map((t) => t.id), ['recBesKarteHw0011', 'recBesKarteHw0012']);
  assert.equal(termine[0].fields.Hinweis, TEXT);
  assert.equal(einsatzHinweis(termine[0].fields), TEXT);
  assert.equal(einsatzHinweis(termine[1].fields), '');
  assert.deepEqual([termine[0].fields.Von, termine[0].fields.Bis], ['14:00', '16:00']);
  assert.equal(JSON.stringify(res.body).includes('Entwurf'), false, 'Hinweis einer noch nicht freigegebenen Planung bleibt im Büro');
});

// ---------------------------------------------------------------- „Geändert“-Markierung (src/neuigkeiten.ts)
test('NEU-Markierung: ein neuer oder geänderter Hinweis ist eine Änderung; alle übrigen Fingerabdrücke bleiben gleich', async () => {
  const js = ts.transpileModule(lies('src/neuigkeiten.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const N = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  const einsatz = (felder = {}) => ({ id: 'recA', fields: {
    Status: 'Geplant', Uhrzeit: '2026-11-03T07:00:00.000Z', Datum: '2026-11-03', Von: '08:00', Bis: '08:30',
    'Tätigkeit': 'Grundpflege', Patient_Name: ['Erika Musterfrau'], Adresse_Klient: ['Musterweg 1'], ...felder,
  } });
  // fester Wert der bisherigen Fassung (auf den Geräten gespeichert) -> kein „Geändert“ für alle nach dem Update
  const OHNE = 'Geplant|8umegg';
  assert.equal(N.einsatzSignatur(einsatz()), OHNE);
  for (const leer of ['', '   ', '\n', undefined, null]) assert.equal(N.einsatzSignatur(einsatz({ Hinweis: leer })), OHNE, JSON.stringify(leer));
  const mit = N.einsatzSignatur(einsatz({ Hinweis: TEXT }));
  assert.notEqual(mit, OHNE);
  assert.match(mit, /^Geplant\|[0-9a-z]+$/);
  assert.ok(!/klingeln|Hinweis/i.test(mit), 'gemerkt wird nur ein Prüfwert, nie der Text');
  assert.equal(N.einsatzSignatur(einsatz({ Hinweis: `  ${TEXT}  ` })), mit, 'Leerzeichen am Rand sind keine Änderung');
  assert.notEqual(N.einsatzSignatur(einsatz({ Hinweis: `${TEXT} Danke!` })), mit, 'geänderter Text');
  // gleiche Regel wie api/_hinweis.js (auch umbenannt mit „Hinweis“)
  assert.notEqual(N.einsatzSignatur(einsatz({ 'Hinweis Pflegekraft': TEXT })), OHNE);
  assert.equal(einsatzHinweis({ 'Hinweis Pflegekraft': TEXT }), TEXT);
  // Gleichlauf: Der Fingerabdruck ändert sich genau dann, wenn sich der angezeigte Hinweis ändert
  const proben = [undefined, '', ' ', 'A', ' A ', 'B', 'A\nB', 'A\r\nB', 'A\rB', TEXT];
  for (const a of proben) for (const b of proben) {
    const gleichAnzeige = einsatzHinweis({ Hinweis: a }) === einsatzHinweis({ Hinweis: b });
    const gleichSignatur = N.einsatzSignatur(einsatz({ Hinweis: a })) === N.einsatzSignatur(einsatz({ Hinweis: b }));
    assert.equal(gleichSignatur, gleichAnzeige, `${JSON.stringify(a)} / ${JSON.stringify(b)}`);
  }
  // Markierung gegenüber dem gemerkten Stand: eintragen, ändern und entfernen = „Geändert“
  const ab = Date.parse('2026-11-03T00:00:00');
  const standOhne = N.einsatzStand([einsatz()], ab);
  assert.deepEqual(N.einsatzMarken([einsatz({ Hinweis: TEXT })], standOhne, ab), { recA: 'geaendert' });
  assert.deepEqual(N.einsatzMarken([einsatz()], standOhne, ab), {});
  const standMit = N.einsatzStand([einsatz({ Hinweis: TEXT })], ab);
  assert.deepEqual(N.einsatzMarken([einsatz({ Hinweis: TEXT })], standMit, ab), {});
  assert.deepEqual(N.einsatzMarken([einsatz({ Hinweis: 'Neuer Text' })], standMit, ab), { recA: 'geaendert' });
  assert.deepEqual(N.einsatzMarken([einsatz()], standMit, ab), { recA: 'geaendert' });
});

// ---------------------------------------------------------------- Einbau in die Mitarbeiter-App (src/App.tsx)
test('App.tsx: Hinweis auf allen drei Einsatzkarten unter den Klientendaten (ganze Kartenbreite), dazu auf den Abwesenheits-Karten – und nur dort', () => {
  assert.ok(app.includes("import { einsatzHinweis } from '../api/_hinweis';"));
  // Baustein: liest den Hinweis über die gemeinsame Regel, ohne Text erscheint nichts
  const start = app.indexOf('function EinsatzHinweis(');
  const baustein = app.slice(start, app.indexOf('function AbwesenheitKarte(', start));
  assert.ok(start > 0 && baustein.length > 200 && baustein.length < 1500);
  assert.ok(baustein.includes('const text = einsatzHinweis(t && t.fields ? t.fields : t);'));
  assert.ok(baustein.includes('if (!text) return null;'));
  assert.ok(baustein.includes('<span className="font-black">Hinweis: </span>{text}'));
  assert.ok(baustein.includes('whitespace-pre-line'), 'Zeilenumbrüche des Büros bleiben');
  assert.ok(baustein.includes('[overflow-wrap:anywhere]') && baustein.includes('min-w-0'), 'lange Wörter brechen um (320 px)');
  // Verwendung: genau fünf Stellen – Übersicht, Tagesplan, „Demnächst“ und die zwei Formen der Abwesenheits-Karte
  assert.equal(app.split('<EinsatzHinweis').length - 1, 5, 'keine weitere Stelle (z. B. Klienten-Ansicht)');
  const stelle = (von, bis) => { const a = app.indexOf(von); const b = app.indexOf(bis, a); assert.ok(a > 0 && b > a, `${von} … ${bis}`); return app.slice(a, b); };
  // Übersicht: nach der Zeile mit Zeit, Klientendaten und Status, noch in der Karte
  const uebersicht = stelle('{/* TAGESPLAN-VORSCHAU */}', 'Vollständigen Tagesplan öffnen');
  assert.match(uebersicht, /<span className=\{`text-\[10px\] font-black uppercase \$\{tile\.labelCls\}`\}>\{tile\.label\}<\/span>\s*<\/div>\s*<\/div>\s*\{\/\* HINWEIS DES BÜROS[^*]*\*\/\}\s*<EinsatzHinweis t=\{t\} klein \/>\s*<\/div>\s*\);/);
  assert.equal(uebersicht.split('<EinsatzHinweis').length - 1, 1);
  // Tagesplan: nach den Klientendaten (Adresse), vor dem Status-Balken
  const tagesplan = stelle('{/* ADRESSE + MAPS: damit der Mitarbeiter weiß, wohin */}', '{/* IST-DAUER:');
  assert.match(tagesplan, /\{getValue\(t, 'Adresse_Klient'\)\}<\/span>\s*<\/a>\s*\)\}\s*<\/div>\s*<\/div>\s*\{\/\* HINWEIS DES BÜROS[^*]*\*\/\}\s*<EinsatzHinweis t=\{t\} rand="mx-6 -mt-2 mb-5" \/>\s*\{\/\* STATUS-BALKEN \*\/\}/);
  // „Demnächst“: nach der Zeile mit Datum, Klientendaten und Status, noch in der Karte
  const demnaechst = stelle('{/* DEMNÄCHST */}', '</main>');
  assert.match(demnaechst, /\{badge\.text\}<\/p>\s*<\/div>\s*<\/div>\s*\{\/\* HINWEIS DES BÜROS[^*]*\*\/\}\s*<EinsatzHinweis t=\{t\} klein \/>\s*<\/div>\s*\);/);
  assert.equal(demnaechst.split('<EinsatzHinweis').length - 1, 1);
  // Abwesenheits-Zeile (Urlaub, Krank …): Trägt das Büro dort einen Hinweis ein, steht er auf der Karte – in der
  // kleinen Form (Übersicht, „Demnächst“) unter der Zeile, in der großen (Tagesplan) unter dem letzten Text.
  const abw = stelle('function AbwesenheitKarte(', '// DATEI-EXTRAKTOR');
  assert.equal(abw.split('<EinsatzHinweis').length - 1, 2);
  assert.match(abw, /\{hinweis\}<\/p>\s*<\/div>\s*<\/div>\s*\{\/\* HINWEIS DES BÜROS[^*]*\*\/\}\s*<EinsatzHinweis t=\{t\} klein \/>\s*<\/div>\s*\);\s*\}/);
  assert.match(abw, /'Kein Einsatz – vom Büro eingetragen\.'\}<\/p>\s*\{\/\* HINWEIS DES BÜROS[^*]*\*\/\}\s*<EinsatzHinweis t=\{t\} \/>\s*<\/div>\s*<\/div>\s*\);\s*\}/);
  // Der Klienten-Planer (weiter unten in der Datei) kennt den Hinweis nicht
  const planer = app.slice(app.indexOf('const upcomingBesuche = '));
  assert.ok(planer.length > 1000 && !planer.includes('EinsatzHinweis') && !planer.includes('einsatzHinweis'));
});

// Die Zeit-Regeln stehen in src/App.tsx (nicht exportiert): Für die Probe werden genau diese Funktionen aus der
// Quelle geholt und ausgeführt – so prüft der Test das Verhalten und nicht nur den Wortlaut.
async function zeitRegeln() {
  const block = (name) => {
    const a = app.indexOf(`\nconst ${name} = `);
    const b = app.indexOf('\n};\n', a);
    assert.ok(a > 0 && b > a, `${name} nicht gefunden`);
    return app.slice(a, b + 4);
  };
  const quelle = `${['unbox', 'getValue', 'formatTime', 'getEndzeit', 'getEndzeitZeile'].map(block).join('\n')}\nexport { formatTime, getEndzeit, getEndzeitZeile };\n`;
  const js = ts.transpileModule(quelle, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}

test('Uhrzeit von–bis: Endzeit aus „Bis“, sonst Anfang + Dauer, sonst „Ende“ – ohne Anfang oder bei gleicher Zeit keine Zeile', async () => {
  const { formatTime, getEndzeit, getEndzeitZeile } = await zeitRegeln();
  const START = '2026-12-07T13:00:00.000Z';
  const plus = (min) => new Date(Date.parse(START) + min * 60000).toISOString();
  const anfang = formatTime(START);           // Uhrzeit des Geräts (in Deutschland 14:00)
  assert.match(anfang, /^\d{2}:\d{2}$/);
  const e = (felder) => ({ id: 'recA', fields: { Uhrzeit: START, ...felder } });
  // „Bis“ aus dem Dienstplan hat Vorrang (wie im Tagesplan)
  assert.equal(getEndzeitZeile(e({ Bis: '16:00', Dauer_Soll: 3600, Ende: plus(30) })), '16:00');
  assert.equal(getEndzeitZeile(e({ Bis: ['16:15'] })), '16:15', 'Wert als Liste');
  // ohne „Bis“: Anfang + geplante Dauer (Sekunden)
  assert.equal(getEndzeitZeile(e({ Dauer_Soll: 7200 })), formatTime(plus(120)));
  assert.equal(getEndzeitZeile(e({ Dauer_Soll: 2700 })), formatTime(plus(45)));
  // sonst das berechnete Feld „Ende“
  assert.equal(getEndzeitZeile(e({ Ende: plus(90) })), formatTime(plus(90)));
  // kein Ende bekannt -> keine Zeile (Karte wie bisher)
  assert.equal(getEndzeitZeile(e({})), '');
  assert.equal(getEndzeitZeile(e({ Bis: '', Dauer_Soll: 0 })), '');
  // Ende = Anfang ist keine Zeitspanne („08:00 – 08:00“): keine Zeile
  assert.equal(getEndzeitZeile(e({ Ende: START })), '', 'Einsatz ohne Dauer: Airtable-Feld „Ende“ = Anfang');
  assert.equal(getEndzeitZeile(e({ Bis: anfang })), '', '„Bis“ gleich dem Anfang');
  assert.equal(getEndzeit(e({ Ende: START })), anfang, 'die bestehende Regel bleibt unverändert (Tagesplan, Klienten-Planer)');
  // ohne Anfangszeit keine Zeile – auch wenn ein „Bis“ eingetragen ist
  assert.equal(getEndzeitZeile({ id: 'recB', fields: { Bis: '16:00' } }), '');
  assert.equal(getEndzeitZeile({ id: 'recB', fields: { Uhrzeit: '', Bis: '16:00', Dauer_Soll: 3600 } }), '');
  // kaputte Eingaben: nie ein Fehler
  for (const kaputt of [null, undefined, {}, { fields: null }, { fields: { Uhrzeit: 'kein Datum', Dauer_Soll: 3600 } }, { fields: { Uhrzeit: {}, Bis: {} } }]) {
    assert.equal(typeof getEndzeitZeile(kaputt), 'string', JSON.stringify(kaputt));
  }
});

test('App.tsx: Uhrzeit von–bis in der Übersicht und unter „Demnächst“ (Tagesplan wie bisher), ohne Endzeit nur der Start', () => {
  // Endzeit kommt aus der bestehenden Regel getEndzeit (Bis, sonst Uhrzeit + Dauer, sonst Ende) – die Zeile darunter
  // gibt es nur mit Anfangszeit und nur, wenn das Ende davon abweicht (getEndzeitZeile)
  assert.equal(app.split('const endzeit = getEndzeitZeile(t);').length - 1, 2, 'Übersicht und „Demnächst“');
  assert.equal(app.split('getEndzeitZeile(').length - 1, 2, 'sonst nirgends');
  assert.equal(app.split('const endzeit = getEndzeit(t);').length - 1, 1, 'Tagesplan unverändert');
  assert.equal(app.split("const endzeit = getValue(b, 'Uhrzeit') ? getEndzeit(b) : '';").length - 1, 1, 'Klienten-Planer unverändert');
  const ohneEinzug = app.replace(/\n[ \t]+/g, '\n');
  assert.ok(ohneEinzug.includes(`const getEndzeitZeile = (item: any): string => {
const start = getValue(item, 'Uhrzeit');
if (!start) return '';
const ende = getEndzeit(item);
return ende && ende !== formatTime(start) ? ende : '';
};`));
  // Übersicht: Start wie bisher, darunter „– 16:00“ nur mit Endzeit. Die Endzeit macht die Zeit-Spalte nie breiter
  // (w-0 min-w-full) – Tätigkeit, Klient, Adresse und Status stehen exakt wie vorher.
  assert.ok(ohneEinzug.includes(`<div className="min-w-[44px]">
<p className="text-sm font-bold text-gray-700">{formatTime(getValue(t, 'Uhrzeit'))}</p>
{endzeit && <p className="w-0 min-w-full text-xs font-bold text-gray-500 whitespace-nowrap">– {endzeit}</p>}
</div>`));
  // „Demnächst“: Datum, Start, darunter „– 16:00“ nur mit Endzeit
  assert.ok(ohneEinzug.includes(`<p className="text-[13px] text-gray-500">{datumOben}</p>
<p className="text-[13px] text-gray-500">{formatTime(getValue(t, 'Uhrzeit'))}</p>
{endzeit && <p className="text-[13px] text-gray-500 whitespace-nowrap">– {endzeit}</p>}`));
  // Tagesplan: die bisherige Anzeige steht unverändert da
  assert.ok(ohneEinzug.includes(`<p className="text-xl font-bold text-gray-300">{formatTime(getValue(t, 'Uhrzeit'))}</p>
{endzeit && <p className="text-sm font-bold text-gray-300">– {endzeit}</p>}
<p className="text-[10px] text-gray-400 font-bold uppercase">UHR</p>`));
  assert.equal(app.split('– {endzeit}</p>').length - 1, 4, 'Übersicht, Tagesplan, „Demnächst“ und der Klienten-Planer (wie bisher)');
});
