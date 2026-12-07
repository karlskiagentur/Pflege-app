// Hinweise des Büros für die Pflegekraft und Uhrzeit von–bis auf den Einsatzkarten der Mitarbeiter-App.
// Wunsch der Geschäftsleitung (04.12.2026): „… ein Feld ‚Hinweis‘ …, damit ich bei einzelnen Kundenterminen Infos
// oder besondere Anweisungen eintragen kann. Das soll dann in der App direkt unter den Kundendaten angezeigt
// werden. Außerdem bitte noch die Uhrzeit von–bis anzeigen.“ Und (07.12.2026): „… zwei Spalten mit Einsatzhinweis
// (einmalig) und Kundenhinweis (dauerhaft) … dass der Kundenhinweis dann auch dauerhaft angezeigt wird, wenn
// verschiedene Mitarbeiter zum jeweiligen Kunden gehen.“
// Geprüft wird: die Regel (api/_hinweis.js), dass KEIN Hinweis je an Klienten geht (/api/app-data), dass die
// Pflegekraft beide mit ihren Einsätzen bekommt (/api/ma-termine), die „Geändert“-Markierung und der Einbau in App.tsx.
// Airtable ist eine Attrappe; alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import * as hinweisModul from '../api/_hinweis.js';
import {
  HINWEIS_FELD, EINSATZHINWEIS_FELD, KUNDENHINWEIS_FELD, hinweisFelder, einsatzHinweisFelder, kundenHinweisFelder,
  einsatzHinweis, kundenHinweis, kundenHinweiseNachKlient,
} from '../api/_hinweis.js';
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
  assert.deepEqual(Object.keys(hinweisModul).sort(), ['EINSATZHINWEIS_FELD', 'HINWEIS_FELD', 'KUNDENHINWEIS_FELD', 'einsatzHinweis',
    'einsatzHinweisFelder', 'hinweisFelder', 'kundenHinweis', 'kundenHinweisFelder', 'kundenHinweiseNachKlient']);
});

// ---------------------------------------------------------------- Zwei Arten: Einsatzhinweis und Kundenhinweis
test('Regel: zwei Arten – Einsatzhinweis (einmalig) und Kundenhinweis (dauerhaft), unterschieden am Spaltennamen', () => {
  assert.equal(EINSATZHINWEIS_FELD, 'Einsatzhinweis (einmalig)');
  assert.equal(KUNDENHINWEIS_FELD, 'Kundenhinweis (dauerhaft)');
  const f = { [EINSATZHINWEIS_FELD]: ' Fenstertücher mitnehmen ', [KUNDENHINWEIS_FELD]: ['3. Stock, Nr. 4 im betreuten Wohnen'], 'Tätigkeit': 'Hauswirtschaft' };
  assert.equal(einsatzHinweis(f), 'Fenstertücher mitnehmen');
  assert.equal(kundenHinweis(f), '3. Stock, Nr. 4 im betreuten Wohnen');
  assert.deepEqual(einsatzHinweisFelder(f), [EINSATZHINWEIS_FELD]);
  assert.deepEqual(kundenHinweisFelder(f), [KUNDENHINWEIS_FELD]);
  assert.deepEqual(hinweisFelder(f).sort(), [EINSATZHINWEIS_FELD, KUNDENHINWEIS_FELD].sort(), 'beide zählen als Hinweis (werden für Klienten entfernt)');
  // nie vermischt: Ein Kundenhinweis ist kein Einsatzhinweis – und umgekehrt
  assert.equal(einsatzHinweis({ [KUNDENHINWEIS_FELD]: ['3. Stock'] }), '');
  assert.equal(kundenHinweis({ [EINSATZHINWEIS_FELD]: 'Fenstertücher', Hinweis: 'alt' }), '');
  // bisheriger Spaltenname „Hinweis“ = Einsatzhinweis; nach der Umbenennung hat der neue Name Vorrang
  assert.equal(einsatzHinweis({ Hinweis: 'alt' }), 'alt');
  assert.equal(einsatzHinweis({ Hinweis: 'alt', [EINSATZHINWEIS_FELD]: 'neu' }), 'neu');
  assert.equal(einsatzHinweis({ 'Hinweis Pflegekraft': 'sonstige', Hinweis: 'alt', [EINSATZHINWEIS_FELD]: 'neu' }), 'neu');
  assert.equal(einsatzHinweis({ [EINSATZHINWEIS_FELD]: ' ', Hinweis: 'alt' }), 'alt', 'neue Spalte leer: die alte zählt');
  // Kundenhinweis: „Hinweis“ zusammen mit Kunde, Klient oder Patient – auch umbenannt
  for (const name of ['Kundenhinweis', 'Kundenhinweis (dauerhaft)', 'Klientenhinweis', 'Hinweis Kunde', 'Hinweis zum Klienten', 'Patienten-Hinweis', 'KUNDENHINWEIS']) {
    assert.equal(kundenHinweis({ [name]: ['Hund im Haus'] }), 'Hund im Haus', name);
    assert.equal(einsatzHinweis({ [name]: ['Hund im Haus'] }), '', name);
    assert.deepEqual(hinweisFelder({ [name]: 'x' }), [name], `${name} wird für Klienten entfernt`);
  }
  for (const name of ['Hinweis', 'Einsatzhinweis', 'Einsatzhinweis (einmalig)', 'Hinweis Pflegekraft', 'Hinweis für Mitarbeiter', 'hinweis_alt']) {
    assert.equal(einsatzHinweis({ [name]: 'Bitte klingeln' }), 'Bitte klingeln', name);
    assert.equal(kundenHinweis({ [name]: 'Bitte klingeln' }), '', name);
  }
  assert.equal(kundenHinweis({ 'Hinweis Kunde': 'alt', [KUNDENHINWEIS_FELD]: ['neu'] }), 'neu', 'die Spalte „Kundenhinweis (dauerhaft)“ hat Vorrang');
  // Formen des Nachschlagefelds: Liste; mehrere Klienten = je eine Zeile, gleicher Text nur einmal; auch als Text
  assert.equal(kundenHinweis({ [KUNDENHINWEIS_FELD]: [' 3. Stock ', '', null, '3. Stock', 'Hund im Haus'] }), '3. Stock\nHund im Haus');
  assert.equal(kundenHinweis({ [KUNDENHINWEIS_FELD]: '  Schlüssel bei der Nachbarin\r\nKlingel defekt ' }), 'Schlüssel bei der Nachbarin\nKlingel defekt');
  for (const leer of [undefined, null, '', ' ', [], [''], [null], {}, 0, true]) assert.equal(kundenHinweis({ [KUNDENHINWEIS_FELD]: leer }), '', JSON.stringify(leer));
  // andere Felder mit „Patient“ oder „Kunde“ im Namen sind kein Hinweis
  const andere = { Notiz_Patient: 'Wunsch', Patient_Name: ['Erika Musterfrau'], Kunden_Nr: 'L90001', Patient: ['recX'] };
  assert.equal(kundenHinweis(andere), '');
  assert.deepEqual(hinweisFelder(andere), []);
  // kaputte Eingaben: nie ein Fehler
  for (const kaputt of [null, undefined, 'x', 7, [], ['Kundenhinweis']]) {
    assert.equal(kundenHinweis(kaputt), '', JSON.stringify(kaputt));
    assert.deepEqual(kundenHinweisFelder(kaputt), [], JSON.stringify(kaputt));
    assert.deepEqual(einsatzHinweisFelder(kaputt), [], JSON.stringify(kaputt));
  }
});

test('Regel: Kundenhinweis je Klient für den Reiter „Adressen“ – nur aus Einsätzen mit genau einem Klienten', () => {
  const e = (id, felder) => ({ id, fields: felder });
  const map = kundenHinweiseNachKlient([
    e('rec1', { Patient: ['recKlA'], [KUNDENHINWEIS_FELD]: ['3. Stock, Nr. 4'] }),
    e('rec2', { Patient: ['recKlA'], [KUNDENHINWEIS_FELD]: ['3. Stock, Nr. 4'] }),       // derselbe Klient: einmal
    e('rec3', { Patient: ['recKlB'] }),                                                     // ohne Hinweis: fehlt
    e('rec4', { Patient: ['recKlC', 'recKlD'], [KUNDENHINWEIS_FELD]: ['Hund', 'Katze'] }),  // zwei Klienten: unklar -> nichts
    e('rec5', { Patient: ['recKlD'], [KUNDENHINWEIS_FELD]: ['Katze im Haus'] }),
    e('rec6', { [KUNDENHINWEIS_FELD]: ['ohne Klient'] }),                                   // Zeile ohne Klient
    e('rec7', { Patient: 'recKlE', 'Hinweis Kunde': 'als Einzelwert' }),
    e('rec8', { Patient: ['recKlF'], [EINSATZHINWEIS_FELD]: 'nur für diesen Einsatz', Hinweis: 'auch nur für diesen' }),
  ]);
  assert.ok(map instanceof Map);
  assert.deepEqual([...map].sort(), [['recKlA', '3. Stock, Nr. 4'], ['recKlD', 'Katze im Haus'], ['recKlE', 'als Einzelwert']]);
  assert.equal(map.get('recKlF'), undefined, 'ein Einsatzhinweis wird nie zum Kundenhinweis');
  assert.equal(map.get('constructor'), undefined);
  // der erste nicht leere Text zählt (alle Einsätze zeigen denselben Stand aus dem Stammblatt)
  assert.equal(kundenHinweiseNachKlient([e('a', { Patient: ['recKlA'] }), e('b', { Patient: ['recKlA'], [KUNDENHINWEIS_FELD]: ['neu'] })]).get('recKlA'), 'neu');
  // Felder direkt statt Datensatz
  assert.equal(kundenHinweiseNachKlient([{ Patient: ['recKlA'], [KUNDENHINWEIS_FELD]: ['x'] }]).get('recKlA'), 'x');
  // kaputte Eingaben: nie ein Fehler, nie ein geratener Klient
  for (const kaputt of [undefined, null, '', 5, {}, [null, 7, 'x', [], { fields: null }, { fields: { Patient: [null], [KUNDENHINWEIS_FELD]: ['x'] } },
    { fields: { Patient: [{ id: 'recX' }], [KUNDENHINWEIS_FELD]: ['x'] } }, { fields: { Patient: [' '], [KUNDENHINWEIS_FELD]: ['x'] } }]]) {
    assert.equal(kundenHinweiseNachKlient(kaputt).size, 0, JSON.stringify(kaputt));
  }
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
function klientenWelt(besuche, klientFelder = {}) {
  return airtableAttrappe(async (a) => {
    if (a.tabelle === T.PATIENTEN && a.methode === 'GET') {
      return antwort(200, { records: a.formel.includes(KL_TOKEN) ? [{ id: PID, fields: { Name: 'Erika Musterfrau', Session_Token: KL_TOKEN, Zuletzt_aktiv: new Date().toISOString(), ...klientFelder } }] : [] });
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

test('app-data: auch der Kundenhinweis geht nie an Klienten – weder mit den Terminen noch im eigenen Datensatz', async () => {
  const KUNDE_TEXT = '3. Stock, Nr. 4 im betreuten Wohnen. Laut klingeln.';
  const mit = besuch('recBesKarteHw0021', { [EINSATZHINWEIS_FELD]: 'Fenstertücher mitnehmen', [KUNDENHINWEIS_FELD]: [KUNDE_TEXT] });
  const alt = besuch('recBesKarteHw0022', { Hinweis: 'Bitte den Hintereingang nehmen', 'Hinweis Kunde': ['Katze nicht hinauslassen'] });
  const ohne = besuch('recBesKarteHw0023');
  // Der Kundenhinweis steht am Klienten selbst – auch unter einem umbenannten Feldnamen
  klientenWelt([mit, alt, ohne], { [KUNDENHINWEIS_FELD]: KUNDE_TEXT, 'Klientenhinweis alt': 'Schlüsseltresor neben der Tür', Anschrift: 'Musterweg 1\n99999 Musterstadt' });
  const res = antwortObjekt();
  await appData(anfrage({ token: KL_TOKEN }), res);
  assert.equal(res.statusCode, 200);
  const json = JSON.stringify(res.body);
  for (const geheim of ['Hinweis', 'hinweis', 'Stock', 'klingeln', 'Fenstertücher', 'Hintereingang', 'Katze', 'Schlüsseltresor']) {
    assert.equal(json.includes(geheim), false, `„${geheim}“ darf nicht übertragen werden`);
  }
  // Der eigene Datensatz bleibt sonst vollständig (Name, Anschrift), ohne die internen Felder
  assert.deepEqual(res.body.data.patienten_daten.fields, { Name: 'Erika Musterfrau', Anschrift: 'Musterweg 1\n99999 Musterstadt' });
  // Die Termine bleiben vollständig: gleiche Felder wie der Termin ohne Hinweise
  const besuche = res.body.data.besuche;
  assert.deepEqual(besuche.map((b) => b.id), [mit.id, alt.id, ohne.id]);
  assert.deepEqual(besuche[0].fields, besuche[2].fields);
  assert.deepEqual(besuche[1].fields, besuche[2].fields);
  assert.deepEqual(mit.fields[KUNDENHINWEIS_FELD], [KUNDE_TEXT], 'Original darf nicht verändert werden');
  const quelle = lies('api/app-data.js');
  assert.ok(quelle.includes('...hinweisFelder(patient && patient.fields)]),'), 'app-data entfernt die Hinweis-Spalten aus dem Klienten-Datensatz');
  assert.equal(INTERNE_FELDER.patient.some((f) => /hinweis/i.test(f)), false, 'läuft über hinweisFelder, die Sperrliste bleibt, wie sie war');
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

test('ma-termine: Einsatzhinweis und Kundenhinweis kommen beide mit dem Einsatz – jeder für sich', async () => {
  const einsaetze = [
    besuch('recBesKarteHw0031', { [EINSATZHINWEIS_FELD]: 'Fenstertücher mitnehmen', [KUNDENHINWEIS_FELD]: ['3. Stock, Nr. 4 im betreuten Wohnen'], Pfleger: [MA], Pfleger_ID: [MA] }),
    besuch('recBesKarteHw0032', { [KUNDENHINWEIS_FELD]: ['3. Stock, Nr. 4 im betreuten Wohnen'], Pfleger: [MA], Pfleger_ID: [MA] }),
  ];
  airtableAttrappe(async (a) => {
    if (a.tabelle === T.PERSONAL) return antwort(200, { records: a.formel.includes(MA_TOKEN) ? [{ id: MA, fields: { Name: 'Testa P.', Aktiv: true } }] : [] });
    if (a.tabelle === T.BESUCHE) return antwort(200, { records: einsaetze });
    return antwort(200, { records: [] });
  });
  const res = antwortObjekt();
  await maTermine(anfrage({ method: 'POST', token: MA_TOKEN, body: { format: 2 } }), res);
  assert.equal(res.statusCode, 200);
  const [a, b] = res.body.termine;
  assert.equal(einsatzHinweis(a.fields), 'Fenstertücher mitnehmen');
  assert.equal(kundenHinweis(a.fields), '3. Stock, Nr. 4 im betreuten Wohnen');
  // derselbe Klient, anderer Einsatz: der Kundenhinweis ist wieder da, der Einsatzhinweis nicht
  assert.equal(einsatzHinweis(b.fields), '');
  assert.equal(kundenHinweis(b.fields), '3. Stock, Nr. 4 im betreuten Wohnen');
  assert.deepEqual([...kundenHinweiseNachKlient(res.body.termine)], [[PID, '3. Stock, Nr. 4 im betreuten Wohnen']]);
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
  // Umbenennung der Spalte in „Einsatzhinweis (einmalig)“: gleicher Text = gleicher Fingerabdruck (kein „Geändert“)
  assert.equal(N.einsatzSignatur(einsatz({ [EINSATZHINWEIS_FELD]: TEXT })), mit);
  // Der Kundenhinweis zählt nie mit – er hängt an jedem Einsatz des Klienten (sonst wären alle auf einmal „Geändert“)
  for (const kunde of [['3. Stock, Nr. 4'], '3. Stock, Nr. 4', ['a', 'b']]) {
    assert.equal(N.einsatzSignatur(einsatz({ [KUNDENHINWEIS_FELD]: kunde })), OHNE, JSON.stringify(kunde));
    assert.equal(N.einsatzSignatur(einsatz({ 'Hinweis Kunde': kunde })), OHNE);
    assert.equal(N.einsatzSignatur(einsatz({ 'Klientenhinweis': kunde, Hinweis: TEXT })), mit);
  }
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
  // Kundenhinweis neu eingetragen, geändert oder entfernt: keine Markierung
  assert.deepEqual(N.einsatzMarken([einsatz({ [KUNDENHINWEIS_FELD]: ['3. Stock'] })], standOhne, ab), {});
  const standKunde = N.einsatzStand([einsatz({ [KUNDENHINWEIS_FELD]: ['3. Stock'] })], ab);
  assert.deepEqual(N.einsatzMarken([einsatz({ [KUNDENHINWEIS_FELD]: ['4. Stock'] })], standKunde, ab), {});
  assert.deepEqual(N.einsatzMarken([einsatz()], standKunde, ab), {});
  assert.deepEqual(N.einsatzMarken([einsatz({ [KUNDENHINWEIS_FELD]: ['3. Stock'], [EINSATZHINWEIS_FELD]: 'Fenstertücher mitnehmen' })], standKunde, ab), { recA: 'geaendert' });
});

// ---------------------------------------------------------------- Einbau in die Mitarbeiter-App (src/App.tsx)
test('App.tsx: beide Hinweise auf allen drei Einsatzkarten unter den Klientendaten (ganze Kartenbreite), dazu auf den Abwesenheits-Karten – und nur dort', () => {
  assert.ok(app.includes("import { einsatzHinweis, kundenHinweis, kundenHinweiseNachKlient } from '../api/_hinweis';"));
  // Kasten: eine Bauform für beide Arten – Beschriftung sagt, welche es ist
  const k0 = app.indexOf('function HinweisKasten(');
  const kasten = app.slice(k0, app.indexOf('function EinsatzHinweis(', k0));
  assert.ok(k0 > 0 && kasten.length > 200 && kasten.length < 1500);
  assert.ok(kasten.includes(`<span className="font-black">{kunde ? 'Kundenhinweis: ' : 'Einsatzhinweis: '}</span>{text}`));
  assert.ok(kasten.includes("const kunde = art === 'kunde';"));
  assert.ok(kasten.includes('whitespace-pre-line'), 'Zeilenumbrüche des Büros bleiben');
  assert.ok(kasten.includes('[overflow-wrap:anywhere]') && kasten.includes('min-w-0'), 'lange Wörter brechen um (320 px)');
  // Baustein der Einsatzkarte: beide über die gemeinsame Regel, Kundenhinweis zuerst, ohne Text erscheint nichts
  const start = app.indexOf('function EinsatzHinweis(');
  const baustein = app.slice(start, app.indexOf('function AbwesenheitKarte(', start));
  assert.ok(start > 0 && baustein.length > 200 && baustein.length < 1500);
  assert.ok(baustein.includes('const felder = t && t.fields ? t.fields : t;'));
  assert.ok(baustein.includes('const kunde = kundenHinweis(felder);') && baustein.includes('const einsatz = einsatzHinweis(felder);'));
  assert.ok(baustein.includes('if (!kunde && !einsatz) return null;'));
  assert.match(baustein, /<div className=\{`space-y-1\.5 \$\{rand\}`\}>\s*\{kunde && <HinweisKasten art="kunde" text=\{kunde\} klein=\{klein\} \/>\}\s*\{einsatz && <HinweisKasten art="einsatz" text=\{einsatz\} klein=\{klein\} \/>\}\s*<\/div>/);
  assert.equal(app.split('<HinweisKasten').length - 1, 3, 'zweimal im Baustein der Einsatzkarte, einmal im Reiter „Adressen“');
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
  // Der Klienten-Planer (weiter unten in der Datei) kennt keinen der Hinweise
  const planer = app.slice(app.indexOf('const upcomingBesuche = '));
  assert.ok(planer.length > 1000 && !/EinsatzHinweis|einsatzHinweis|HinweisKasten|kundenHinweis/.test(planer));
});

test('App.tsx: zwei Farben – Kundenhinweis ruhig, Einsatzhinweis gelb; beide gut lesbar, auch auf den blasseren Karten unter „Demnächst“', () => {
  const k0 = app.indexOf('function HinweisKasten(');
  const kasten = app.slice(k0, app.indexOf('function EinsatzHinweis(', k0));
  // Die Farben hängen an der Art des Hinweises: So sieht die Pflegekraft auf einen Blick, was immer gilt und was nur heute.
  const m = kasten.match(/\$\{kunde \? 'bg-\[(#[0-9A-F]{6})\] border-\[(#[0-9A-F]{6})\] text-\[(#[0-9A-F]{6})\]' : 'bg-\[(#[0-9A-F]{6})\] border-\[(#[0-9A-F]{6})\] text-\[(#[0-9A-F]{6})\]'\}/i);
  assert.ok(m, 'Farben je Art im Kasten');
  const [, kGrund, kRand, kSchrift, eGrund, eRand, eSchrift] = m.map((x) => x.toUpperCase());
  assert.notEqual(kGrund, eGrund, 'die beiden Arten sind an der Farbe zu unterscheiden');
  assert.notEqual(kRand, eRand);
  assert.equal(eGrund, '#FFF8E1', 'der Einsatzhinweis bleibt gelb wie bisher');
  assert.ok(kasten.includes('const Zeichen = kunde ? Pin : Info;'), 'und am Zeichen (Pinnnadel = bleibt, Info = heute)');
  // Lesbarkeit (WCAG-Kontrast Schrift zu Grund): normal mind. 7:1; auf den blasseren Karten unter „Demnächst“
  // (75 % Deckkraft – gerechnet für den ungünstigsten Fall vor Weiß) mind. 4,5:1.
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const helligkeit = (farbe) => {
    const [r, g, b] = farbe.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const kontrast = (a, b) => { const [hell, dunkel] = [helligkeit(a), helligkeit(b)].sort((x, y) => y - x); return (hell + 0.05) / (dunkel + 0.05); };
  const blass = (farbe) => farbe.map((v) => 0.75 * v + 0.25 * 255);
  for (const [name, grund, schrift] of [['Kundenhinweis', kGrund, kSchrift], ['Einsatzhinweis', eGrund, eSchrift]]) {
    const normal = kontrast(rgb(schrift), rgb(grund));
    const aufBlasserKarte = kontrast(blass(rgb(schrift)), blass(rgb(grund)));
    assert.ok(normal >= 7, `${name}: Kontrast ${normal.toFixed(2)}:1`);
    assert.ok(aufBlasserKarte >= 4.5, `${name} auf blasser Karte: Kontrast ${aufBlasserKarte.toFixed(2)}:1`);
  }
  // Auf dieser Deckkraft beruht die Rechnung: die blasseren Karten unter „Demnächst“
  assert.ok(app.includes("'bg-[#F9F7F4] border border-gray-100 opacity-75'"));
});

test('App.tsx: Kundenhinweis im Reiter „Adressen“ – unter der Adresse, aus den geladenen Einsätzen, ohne eigenen Abruf', () => {
  // nur solange der Reiter offen ist, aus denselben Einsätzen wie die Adressliste
  assert.ok(app.includes("const kundenHinweise = mitarbeiterTab === 'adressen' ? kundenHinweiseNachKlient(mitarbeiterTermine) : new Map<string, string>();"));
  const a = app.indexOf('{/* TAB: ADRESSEN'); const b = app.indexOf('{/* TAB: LOHN */}', a);
  assert.ok(a > 0 && b > a);
  const reiter = app.slice(a, b);
  assert.match(reiter, /\{kundenHinweise\.get\(k\.id\) && \(\s*<div className="mt-2"><HinweisKasten art="kunde" text=\{kundenHinweise\.get\(k\.id\) \|\| ''\} \/><\/div>\s*\)\}/);
  const stelle = reiter.indexOf('kundenHinweise.get(k.id)');
  assert.ok(reiter.indexOf('Adresse fehlt – bitte im Büro nachfragen.') < stelle && stelle < reiter.indexOf('Nächster Einsatz:'), 'unter der Adresse, über „Nächster Einsatz“');
  assert.ok(!reiter.includes('EinsatzHinweis') && !reiter.includes('art="einsatz"'), 'im Reiter „Adressen“ steht nur der Kundenhinweis');
  assert.ok(!/fetch|\/api\//.test(reiter), 'kein eigener Abruf');
  // nichts davon landet im Gerätespeicher
  for (const z of app.split('\n').filter((x) => /localStorage\.setItem\(|sessionStorage|speichereJson\(|indexedDB/.test(x))) assert.ok(!/hinweis/i.test(z), z.trim().slice(0, 80));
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
