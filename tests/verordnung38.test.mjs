// Vermerk „§38“ auf dem Wochendienstplan aller Mitarbeiter (Wunsch der Geschäftsleitung, 09.12.2026):
// Klienten mit der Leistungsgruppe „Verordnung §38“ haben keinen Pflegestatus, werden separat betreut
// und ANDERS ABGERECHNET. Das Büro überträgt die Stunden der Klienten von diesem Blatt in die
// Abrechnung – deshalb trägt dort jeder Einsatz eines solchen Klienten, der abgerechnet wird, vor dem
// Namen den Vermerk „§38“ (gelbes Feld mit Rahmen), und die Legende nennt ihn.
// 1. Regel: welche Leistungsgruppe ist „Verordnung §38“ (auch nach einer kleinen Umbenennung).
// 2. Daten: der Server liest EINE Spalte der Klienten über ihre Feld-ID, nach den Einsätzen.
// 3. Blatt: Vermerk, Einzug, Durchstreichung, Legende – und Blätter ohne solche Klienten bleiben
//    Zeichen für Zeichen, wie sie waren.
// Alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { airtableAttrappe, antwort, antwortObjekt, pdfTexte, pdfStreams, kurzWarten } from './_hilfen.mjs';

process.env.STUNDENZETTEL_SECRET = 'test-secret-1234567890';
process.env.AIRTABLE_TOKEN = 'test-key';

const lg = await import('../api/_leistungsgruppe.js');
const wu = await import('../api/_wochenuebersicht.js');
const { wocheZuDatum } = await import('../api/_dienstplan.js');
const { pdfText, druckbreite } = await import('../api/_pdftext.js');
const { LOGO_BREITE, LOGO_HOEHE } = await import('../api/_logo.js');
const { default: handler } = await import('../api/wochenuebersicht.js');

const FELD = 'fldSENlafwFDVf8MC'; // Patienten: „Leistungsgruppe“ (bisher „Pflegegrad“)
const MA = 'recMaTestXXXXXXX1';
const MA2 = 'recMaTestXXXXXXX2';
const K38 = 'recKlient38XXXXX1'; // Verordnung §38
const K38B = 'recKlient38XXXXX2'; // Verordnung §38, sehr langer Name
const KPG = 'recKlientPgXXXXX1'; // Pflegegrad 2
const KPK = 'recKlientPkXXXXX1'; // Privatkunde
const NAME = { [K38]: 'Hans Vorlage', [K38B]: 'Wilhelmine von Beispielhausen-Musterstadt', [KPG]: 'Kurt Kunde', [KPK]: 'Grete Probe' };
const KLIENTEN = [
  { id: KPG, fields: { [FELD]: 'Pflegegrad 2' } },
  { id: K38, fields: { [FELD]: 'Verordnung §38' } },
  { id: KPK, fields: { [FELD]: 'Privatkunde' } },
  { id: K38B, fields: { [FELD]: 'Verordnung §38' } },
  { id: 'recKlientLeerXXX1', fields: {} }, // Leistungsgruppe nicht eingetragen
];
const V38 = lg.klientenMitVerordnung38(KLIENTEN);

const min = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
let lfd = 0;
// Einsatz, bestätigt wie geplant. extra überschreibt (Dauer_Ist: undefined = nicht bestätigt).
const einsatz = (klient, datum, von, bis, extra = {}, ma = MA) => {
  const f = {
    Datum: datum, Von: von, Bis: bis, Status: 'Bestätigt', Pfleger_ID: [ma], Patient: [klient], Patient_Name: [NAME[klient]],
    Dauer_Ist: (min(bis) - min(von)) * 60, ...extra,
  };
  for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k];
  return { id: `recEinsatz${String(++lfd).padStart(7, '0')}`, fields: f };
};
const OHNE_LOHN = { 'Abrechnen ohne Lohn': true };
const ABGESAGT = { Status: 'Abgesagt', Dauer_Ist: undefined };

// KW 50/2026 (Mo 07.12. – So 13.12.), Stand Montag danach: die ganze Woche ist vorbei
const BEREICH = wocheZuDatum('2026-12-09');
const DANACH = Date.parse('2026-12-14T08:00:00+01:00');
const TEAM = [[MA, 'Erika M.'], [MA2, 'Otto B.']].map(([id, Name]) => ({ id, fields: { Name, Aktiv: true } }));
const woche = (besuche, v38 = V38, personal = TEAM, jetzt = DANACH) => wu.baueWoche(besuche, personal, BEREICH, jetzt, v38);
const pdf = (d) => wu.erstelleWochenuebersichtPdf({ ...d, stand: '14.12.2026, 08:00' });
const eintraege = (d, nr = 0) => Object.values(d.mitarbeiter[nr].tage).flat();

// ---------------------------------------------------------------- PDF lesen
// Inhalt der Seiten (ein Eintrag je Seite, in Seitenreihenfolge)
const seitenInhalte = (bytes) => pdfStreams(bytes).filter((t) => / Tj/.test(t));
// pdf-lib benennt Schrift und Bild je Verwendung mit einer fortlaufenden Zufallszahl; ein zusätzlicher
// Text (der Vermerk) verschiebt die Nummern aller folgenden. Für den Vergleich zweier Seiten zählen
// nur Schrift und Bild selbst.
const ohneLaufnummern = (seite) => seite.replace(/\/(Helvetica(?:-Bold)?|Image)-\d+ /g, '/$1 ');
const CP1252_80_9F = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const cp1252 = (hex) => [...Buffer.from(hex, 'hex')].map((x) => (x >= 0x80 && x <= 0x9f ? CP1252_80_9F[x - 0x80] : String.fromCharCode(x))).join('');
const zahlen = (s) => s.split(' ').map((z) => Math.round(Number(z) * 100) / 100).join(' ');
// Alle Texte einer Seite mit Schrift, Größe, Ort und Farbe
function texte(seite) {
  const liste = [];
  for (const block of seite.matchAll(/BT\n([\s\S]*?)\nET/g)) {
    const b = block[1];
    const schrift = /\/(\S+) ([\d.]+) Tf/.exec(b);
    const ort = /1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm/.exec(b);
    const text = /<([0-9A-Fa-f]*)> Tj/.exec(b);
    const farbe = /(-?[\d.]+ -?[\d.]+ -?[\d.]+) rg/.exec(b);
    if (!schrift || !ort || !text) continue;
    liste.push({ text: cp1252(text[1]), fett: /Bold/.test(schrift[1]), size: Number(schrift[2]), x: Number(ort[1]), y: Number(ort[2]), farbe: farbe ? zahlen(farbe[1]) : '' });
  }
  return liste;
}
// Alle Rechtecke einer Seite: Ort, Maße, Füllung, Rahmen (art: f = gefüllt, B = gefüllt mit Rahmen)
function rechtecke(seite) {
  const muster = /q\n(?:([\d.]+ [\d.]+ [\d.]+) rg\n)?(?:([\d.]+ [\d.]+ [\d.]+) RG\n)?([\d.]+) w\n\[\] 0 d\n1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm\n1 0 0 1 0 0 cm\n1 0 0 1 0 0 cm\n0 0 m\n0 (-?[\d.]+) l\n(-?[\d.]+) (-?[\d.]+) l\n(-?[\d.]+) 0 l\nh\n(f|B|S)\nQ/g;
  return [...seite.matchAll(muster)].map((m) => ({
    fuellung: m[1] ? zahlen(m[1]) : '', rahmen: m[2] ? zahlen(m[2]) : '', staerke: Number(m[3]),
    x: Number(m[4]), y: Number(m[5]), h: Number(m[6]), b: Number(m[7]), art: m[10],
  }));
}
// Durchstreichungen einer Seite: Linien mit Strichstärke 0,6 (das Gitter hat 0,7)
function striche(seite) {
  const muster = /q\n([\d.]+ [\d.]+ [\d.]+) RG\n0\.6 w\n(?:[^\n]*\n)*?(-?[\d.]+) (-?[\d.]+) m\n(-?[\d.]+) (-?[\d.]+) l\nS\nQ/g;
  return [...seite.matchAll(muster)].map((m) => ({ farbe: zahlen(m[1]), x: Number(m[2]), y: Number(m[3]), bis: Number(m[4]) }));
}

const GELB = '1 0.92 0.2';
const SCHWARZ = '0.12 0.12 0.12';
const BLAU = '0.11 0.42 0.68';
const VIOLETT = '0.42 0.25 0.63';
const [W, RAND, TAG_SPALTE] = [841.89, 26, 78];
const SPALTE = (W - 2 * RAND - TAG_SPALTE) / 4 - 12;      // nutzbare Breite einer Mitarbeiter-Spalte
const X0 = RAND + TAG_SPALTE + 6;                          // linker Rand der ersten Mitarbeiter-Spalte
const FREI = W - 2 * RAND - 16 * (LOGO_BREITE / LOGO_HOEHE) - 6; // Platz der Legende neben dem Logo
const schriften = async () => {
  const doc = await PDFDocument.create();
  return { normal: await doc.embedFont(StandardFonts.Helvetica), fett: await doc.embedFont(StandardFonts.HelveticaBold) };
};
// Felder des Vermerks einer Seite (gelb mit Rahmen) und die Vermerk-Texte
const felder = (seite) => rechtecke(seite).filter((r) => r.art === 'B');
const vermerke = (seite) => texte(seite).filter((t) => t.text === '§38');
const nahe = (a, b, text) => assert.ok(Math.abs(a - b) < 0.01, `${text}: ${a} statt ${b}`);

// ================================================================ 1) Regel (api/_leistungsgruppe.js)
test('Regel: „Verordnung §38“ wird erkannt – auch nach einer kleinen Umbenennung; Pflegegrade, andere Verordnungen und Privat nie', () => {
  for (const ja of ['Verordnung §38', 'Verordnung § 38', 'verordnung §38', '§38', '§ 38 SGB V', 'Verordnung 38', 'Verordnung §38 (Haushaltshilfe)', 'VO §38',
    { name: 'Verordnung §38' }, ['Verordnung §38'], [{ id: 'selX', name: 'Verordnung §38', color: 'yellowBright' }]]) {
    assert.equal(lg.istVerordnung38(ja), true, JSON.stringify(ja));
  }
  for (const nein of ['Pflegegrad 1', 'Pflegegrad 2', 'Pflegegrad 3', 'Pflegegrad 4', 'Pflegegrad 5', 'Privatversichert', 'Privatkunde',
    'Verordnung §37', 'Verordnung', '§380', '§138', '§38a', '§38A', 'Pflegegrad 38', 'Pflegegrad 3 (bis 38 Std., §45b)', '38',
    '', null, undefined, 38, {}, [], { name: 'Pflegegrad 3' }, ['Pflegegrad 3']]) {
    assert.equal(lg.istVerordnung38(nein), false, JSON.stringify(nein));
  }
});

test('Regel: IDs der Klienten mit „Verordnung §38“ – gelesen über die Feld-ID, unlesbare Einträge zählen nicht', () => {
  assert.equal(lg.LEISTUNGSGRUPPE_FELD_ID, FELD);
  assert.deepEqual([...V38].sort(), [K38, K38B].sort());
  assert.deepEqual([...lg.klientenMitVerordnung38([
    { id: 'recA', fields: { [FELD]: { name: 'Verordnung §38' } } },   // Auswahl als Objekt
    { id: 'recB', fields: { Pflegegrad: 'Verordnung §38' } },         // unter dem Namen statt der ID: zählt nicht
    { fields: { [FELD]: 'Verordnung §38' } },                         // ohne ID
    { id: 'recC' }, null, 'x', 7,
  ])], ['recA']);
  for (const leer of [undefined, null, [], {}, 'x']) assert.equal(lg.klientenMitVerordnung38(leer).size, 0);
  // Abfrage: genau diese eine Spalte über ihre ID, Antwort mit IDs als Schlüssel – kein Name, keine Formel
  const q = new URLSearchParams(lg.LEISTUNGSGRUPPE_ABFRAGE);
  assert.deepEqual(q.getAll('fields[]'), [FELD]);
  assert.equal(q.get('returnFieldsByFieldId'), 'true');
  assert.deepEqual([...q.keys()].sort(), ['fields[]', 'returnFieldsByFieldId']);
});

// ================================================================ 2) Daten (baueWoche)
test('Daten: nur Einsätze von Klienten mit „Verordnung §38“ tragen die Angabe; alle übrigen behalten ihren Aufbau', () => {
  const d = woche([
    einsatz(KPG, '2026-12-07', '08:00', '09:30'),
    einsatz(K38, '2026-12-07', '10:00', '12:00'),
    einsatz(KPK, '2026-12-08', '08:00', '09:00'),
    einsatz(K38, '2026-12-09', '08:00', '09:00', ABGESAGT),
    { id: 'recUrlaubXXXXXXX1', fields: { Datum: '2026-12-10', Status: 'Bestätigt', Pfleger_ID: [MA], 'Abwesend/Urlaub': 'Urlaub' } },
  ]);
  const e = eintraege(d);
  assert.deepEqual(e.map((x) => [x.klient || x.grund, x.verordnung38]), [
    ['Kurt Kunde', undefined], ['Hans Vorlage', true], ['Grete Probe', undefined], ['Hans Vorlage', true], ['Urlaub', undefined],
  ]);
  // kein zusätzliches Feld an den übrigen Einträgen
  assert.deepEqual(Object.keys(e[0]), ['art', 'klient', 'von', 'bis', 'istMin', 'planMin', 'status', 'markiert']);
  assert.deepEqual(Object.keys(e[1]), ['art', 'klient', 'von', 'bis', 'istMin', 'planMin', 'status', 'markiert', 'verordnung38']);
  assert.ok(!('verordnung38' in e[4]), 'Abwesenheit ohne Klient');
});

test('Daten: die Verknüpfung „Patient“ zählt in jeder Form; ohne Klient oder ohne Liste trägt kein Einsatz die Angabe', () => {
  const mit = (Patient) => eintraege(woche([einsatz(K38, '2026-12-07', '08:00', '09:00', { Patient })]))[0].verordnung38;
  assert.equal(mit([K38]), true);
  assert.equal(mit(K38), true, 'einzelne ID');
  assert.equal(mit([{ id: K38, name: 'Hans Vorlage' }]), true, 'Objekt mit ID');
  assert.equal(mit([KPG, K38]), true, 'zwei Klienten, einer mit §38');
  for (const ohne of [undefined, null, [], [''], [null], KPG, [KPG], 'x']) assert.equal(mit(ohne), undefined, JSON.stringify(ohne));
  assert.deepEqual(wu.klientIds({ Patient: [K38, { id: KPG }, null, ''] }), [K38, KPG]);
  assert.deepEqual(wu.klientIds(undefined), []);
  // Liste der Klienten: Menge, Liste oder gar nichts – nie ein Absturz
  const besuche = [einsatz(K38, '2026-12-07', '08:00', '09:00')];
  assert.equal(eintraege(woche(besuche, [K38]))[0].verordnung38, true, 'Liste statt Menge');
  for (const nichts of [undefined, null, new Set(), [], {}, 7, false]) {
    assert.equal(eintraege(wu.baueWoche(besuche, TEAM, BEREICH, DANACH, nichts))[0].verordnung38, undefined, String(nichts));
  }
  assert.equal(eintraege(wu.baueWoche(besuche, TEAM, BEREICH, DANACH))[0].verordnung38, undefined, 'ohne Angabe wie bisher');
});

// ================================================================ 3) Darstellung (rein)
test('Vermerk steht an jedem Einsatz, der abgerechnet wird: bestätigt, offen, geplant, „Abrechnen ohne Lohn“ – auch abgesagt mit Haken; abgesagt ohne Haken nie', () => {
  const mittwoch = Date.parse('2026-12-09T12:00:00+01:00');
  const d = woche([
    einsatz(K38, '2026-12-07', '08:00', '09:30'),                                    // bestätigt
    einsatz(K38, '2026-12-07', '10:00', '11:15', { Dauer_Ist: 2 * 3600 }),           // bestätigt, weicht ab
    einsatz(K38, '2026-12-08', '08:00', '09:00', { Dauer_Ist: undefined }),          // vorbei, nicht bestätigt
    einsatz(K38, '2026-12-08', '10:00', '11:15', OHNE_LOHN),                         // Abrechnen ohne Lohn
    einsatz(K38, '2026-12-08', '12:00', '13:15', { ...ABGESAGT, ...OHNE_LOHN }),     // abgesagt, wird trotzdem abgerechnet
    einsatz(K38, '2026-12-08', '14:00', '15:00', ABGESAGT),                          // abgesagt
    einsatz(K38, '2026-12-08', '16:00', '17:00', { Hervorhebung: 'Storniert' }),     // storniert = abgesagt
    einsatz(K38, '2026-12-11', '08:00', '09:00', { Status: 'Geplant', Dauer_Ist: undefined }), // noch geplant
    einsatz(KPG, '2026-12-07', '17:30', '18:30'),                                    // anderer Klient
  ], V38, TEAM, mittwoch);
  const nach = (von) => eintraege(d).find((e) => e.von === von);
  const stile = eintraege(d).map((e) => [e.status, e.ohneLohn === true, wu.einsatzVermerk(e), wu.eintragStil(e).vermerk]);
  assert.deepEqual(stile.filter((s) => s[2] === '§38').map((s) => s[0]).sort(), ['abgesagt', 'bestaetigt', 'bestaetigt', 'geplant', 'offen', 'ohneLohn']);
  for (const [status, haken, vermerk, imStil] of stile) {
    assert.equal(imStil, vermerk || undefined, `${status}: Stil und Regel stimmen überein`);
    if (status === 'abgesagt') assert.equal(vermerk, haken ? '§38' : '', `abgesagt ${haken ? 'mit' : 'ohne'} Haken`);
  }
  assert.equal(stile.filter((s) => s[0] === 'abgesagt').length, 3, 'drei abgesagte: einer mit Haken, einer ohne, einer storniert');
  // der Vermerk kommt zur bisherigen Darstellung dazu – sie selbst bleibt
  assert.deepEqual(wu.eintragStil(nach('12:00')), { farbe: 'violett', rechts: '1,25*', fett: true, strich: 'text', vermerk: '§38' });
  assert.deepEqual(wu.eintragStil(nach('14:00')), { farbe: 'grau', rechts: '1', fett: false, strich: 'ganz' });
  assert.deepEqual(wu.eintragStil(eintraege(d).find((e) => e.klient === 'Kurt Kunde')), { farbe: 'blau', rechts: '1', fett: false, strich: '' });
  assert.equal(wu.VERMERK_VERORDNUNG_38, '§38');
});

test('Vermerk: nur am Einsatz mit der Angabe; Abwesenheit, leere und fremde Einträge nie', () => {
  const e = { art: 'einsatz', status: 'bestaetigt', istMin: 60, planMin: 60, verordnung38: true };
  assert.equal(wu.einsatzVermerk(e), '§38');
  assert.equal(wu.einsatzVermerk({ ...e, verordnung38: false }), '');
  assert.equal(wu.einsatzVermerk({ ...e, verordnung38: 'ja' }), '', 'nur das ausdrückliche true');
  assert.equal(wu.einsatzVermerk({ ...e, verordnung38: undefined }), '');
  assert.equal(wu.einsatzVermerk({ art: 'abwesenheit', grund: 'Urlaub', verordnung38: true }), '');
  for (const nichts of [undefined, null, {}]) assert.equal(wu.einsatzVermerk(nichts), '');
  assert.equal(wu.hatVerordnung38([{ tage: { a: [{ ...e, verordnung38: undefined }], b: [e] } }]), true);
  assert.equal(wu.hatVerordnung38([{ tage: { a: [{ ...e, status: 'abgesagt' }] } }]), false, 'nur abgesagt: nichts abzurechnen, kein Zusatz in der Legende');
  assert.equal(wu.hatVerordnung38([{ tage: { a: [{ ...e, status: 'abgesagt', ohneLohn: true }] } }]), true);
  for (const leer of [undefined, null, [], [{}], [{ tage: {} }], [null]]) assert.equal(wu.hatVerordnung38(leer), false);
});

// ================================================================ 4) Blatt (PDF)
test('PDF: „§38“ steht fett in einem gelben Feld mit Rahmen vor dem Klienten; Klient und Zeit rücken ein, alle anderen Zeilen stehen wie bisher', async () => {
  const d = woche([
    einsatz(K38, '2026-12-07', '08:00', '10:00'),
    einsatz(KPG, '2026-12-07', '10:30', '12:00'),
    einsatz(K38, '2026-12-08', '08:00', '09:00', ABGESAGT),
  ]);
  const [seite] = seitenInhalte(await pdf(d));
  const { normal, fett } = await schriften();
  const t = texte(seite);
  const [vermerk] = vermerke(seite);
  assert.equal(vermerke(seite).length, 1, 'ein Vermerk: der abgesagte Einsatz hat keinen');
  assert.deepEqual([vermerk.fett, vermerk.size, vermerk.farbe], [true, 8.5, SCHWARZ]);
  // Feld: gelb, Rahmen in Schriftfarbe, beginnt am linken Rand der Spalte und umschließt den Text
  const [feld] = felder(seite);
  assert.equal(felder(seite).length, 1);
  assert.deepEqual([feld.fuellung, feld.rahmen, feld.staerke], [GELB, SCHWARZ, 0.6]);
  const breite = fett.widthOfTextAtSize('§38', 8.5);
  nahe(feld.x, X0, 'Feld links');
  nahe(feld.b, breite + 3.2, 'Feldbreite = Text + 2 × 1,6');
  nahe(vermerk.x, X0 + 1.6, 'Text im Feld');
  nahe(feld.y, vermerk.y - 8.5 * 0.22 - 0.4, 'Feld unter der Grundlinie');
  nahe(feld.h, 8.5 * 0.94 + 1.6, 'Feldhöhe');
  assert.ok(feld.h < 12, 'niedriger als der Zeilenabstand – zwei Felder untereinander berühren sich nicht');
  // Klient und Zeit: gleiche Zeile, normal, blau, um Feld + 3 eingerückt
  const klient = t.find((x) => x.text === 'Hans Vorlage 8.00–10.00');
  assert.deepEqual([klient.fett, klient.size, klient.farbe, klient.y], [false, 8.5, BLAU, vermerk.y]);
  nahe(klient.x, X0 + breite + 3.2 + 3, 'Einzug');
  // die Zahl bleibt rechtsbündig, die Zeile darunter und der abgesagte Einsatz stehen am linken Rand
  const zahl = t.find((x) => x.text === '2' && x.y === vermerk.y);
  nahe(zahl.x + normal.widthOfTextAtSize('2', 8.5), X0 + SPALTE, 'Zahl rechtsbündig');
  nahe(t.find((x) => x.text === 'Kurt Kunde 10.30–12.00').x, X0, 'ohne Vermerk kein Einzug');
  nahe(t.find((x) => x.text === 'Hans Vorlage 8.00–9.00').x, X0, 'abgesagt: kein Vermerk, kein Einzug');
  // und in den Texten des Blatts genau einmal
  assert.equal(pdfTexte(await pdf(d)).filter((x) => x === '§38').length, 1);
});

test('PDF: auf einer gelb hinterlegten Zeile (Zusatz des Büros) bleibt der Vermerk erkennbar – Rahmen und fette Schrift liegen über der Hinterlegung', async () => {
  const d = woche([einsatz(K38, '2026-12-07', '08:00', '10:00', { Hervorhebung: 'Zusatz' })]);
  const [seite] = seitenInhalte(await pdf(d));
  const zeile = rechtecke(seite).find((r) => r.art === 'f' && r.fuellung === GELB);
  const [feld] = felder(seite);
  assert.ok(zeile && feld, 'Hinterlegung und Feld');
  assert.ok(seite.indexOf('h\nB\nQ') > seite.indexOf(`1 0 0 1 ${zeile.x} ${zeile.y} cm`), 'das Feld wird nach der Hinterlegung gezeichnet');
  assert.ok(feld.x >= zeile.x && feld.x + feld.b <= zeile.x + zeile.b && feld.y >= zeile.y && feld.y + feld.h <= zeile.y + zeile.h, 'Feld liegt in der Hinterlegung');
  assert.deepEqual([feld.rahmen, feld.staerke], [SCHWARZ, 0.6]);
  assert.equal(vermerke(seite).length, 1);
});

test('PDF: abgesagt mit „Abrechnen ohne Lohn“ – durchgestrichen sind nur Klient und Zeit; der Vermerk und die Zahl mit * bleiben lesbar', async () => {
  const d = woche([einsatz(K38, '2026-12-07', '13:45', '15:00', { ...ABGESAGT, ...OHNE_LOHN })]);
  const [seite] = seitenInhalte(await pdf(d));
  const { normal, fett } = await schriften();
  const [strich] = striche(seite);
  assert.equal(striche(seite).length, 1);
  const einzug = fett.widthOfTextAtSize('§38', 8.5) + 3.2 + 3;
  assert.equal(strich.farbe, VIOLETT);
  nahe(strich.x, X0 + einzug, 'Strich beginnt hinter dem Vermerk');
  nahe(strich.bis - strich.x, normal.widthOfTextAtSize('Hans Vorlage 13.45–15.00', 8.5), 'Strich so lang wie Klient und Zeit');
  assert.ok(strich.bis < X0 + SPALTE - fett.widthOfTextAtSize('1,25*', 8.5) - 7.9, 'endet vor der Zahl');
  assert.equal(vermerke(seite).length, 1);
  assert.ok(texte(seite).some((x) => x.text === '1,25*' && x.fett), 'Zahl mit * steht da');
});

test('PDF: ein sehr langer Name wird gekürzt – der Vermerk bleibt, nichts ragt in die Zahl', async () => {
  const d = woche([einsatz(K38B, '2026-12-07', '08:00', '10:00'), einsatz(K38B, '2026-12-08', '08:00', '09:15', OHNE_LOHN)]);
  const [seite] = seitenInhalte(await pdf(d));
  const { normal, fett } = await schriften();
  const einzug = fett.widthOfTextAtSize('§38', 8.5) + 3.2 + 3;
  const lang = texte(seite).filter((x) => x.text.startsWith('Wilhelmine'));
  assert.equal(lang.length, 2);
  assert.equal(vermerke(seite).length, 2);
  for (const [zeile, rechts, schrift] of [[lang[0], '2', normal], [lang[1], '1,25*', fett]]) {
    assert.ok(zeile.text.endsWith('…'), `gekürzt: ${zeile.text}`);
    nahe(zeile.x, X0 + einzug, 'Einzug');
    const ende = zeile.x + normal.widthOfTextAtSize(zeile.text, 8.5);
    assert.ok(ende <= X0 + SPALTE - schrift.widthOfTextAtSize(rechts, 8.5) - 8 + 0.01, `Text endet 8 pt vor der Zahl (${ende})`);
  }
});

test('PDF: sehr volle Woche (kleinste Schrift) – Vermerk in der Größe der Zeile, die Felder überlappen nicht', async () => {
  const zeiten = ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00'];
  const d = woche(['07', '08', '09', '10', '11', '12'].flatMap((tag) => zeiten.map((von) => einsatz(K38, `2026-12-${tag}`, von, `${von.slice(0, 2)}:45`))));
  const [seite] = seitenInhalte(await pdf(d));
  const marken = vermerke(seite);
  assert.equal(marken.length, 54);
  assert.deepEqual([...new Set(marken.map((m) => m.size))], [6], 'kleinste Schrift der Einträge');
  assert.ok(texte(seite).filter((x) => x.text.startsWith('Hans Vorlage')).every((x) => x.size === 6));
  const f = felder(seite).sort((a, b) => b.y - a.y);
  assert.equal(f.length, 54);
  for (let i = 1; i < f.length; i++) {
    assert.ok(f[i].y + f[i].h <= f[i - 1].y + 0.001, `Feld ${i} ragt in das Feld darüber (${f[i].y + f[i].h} > ${f[i - 1].y})`);
  }
  nahe(f[0].h, 6 * 0.94 + 1.6, 'Feldhöhe wächst mit der Schrift');
});

// ---------------------------------------------------------------- Legende
// Die Regel VOR diesem Stand (ohne den Zusatz zu „§38“) – Blätter ohne Vermerk müssen ihr weiter folgen.
function legendeBisher(inhalt, breiteVon, platz) {
  const erste = wu.LEGENDE + (inhalt && inhalt.abweichung ? wu.LEGENDE_ABWEICHUNG : '');
  if (!inhalt || !inhalt.ohneLohn) return [erste];
  const zusammen = erste + wu.LEGENDE_OHNE_LOHN;
  if (breiteVon(zusammen) <= platz) return [zusammen];
  return [erste, wu.LEGENDE_OHNE_LOHN.slice('  ·  '.length)];
}

test('Legende: ohne Vermerk exakt die bisherigen Zeilen – bei jeder Kombination und jeder Breite', async () => {
  const { normal } = await schriften();
  const breiteVon = (t) => druckbreite(pdfText(t), normal, 7.5);
  // genau: die Zeile mit dem Zusatz zum * passt auf den Punkt – sie bleibt eine Zeile (Grenze eingeschlossen)
  const genau = breiteVon(wu.LEGENDE + wu.LEGENDE_OHNE_LOHN);
  assert.deepEqual(wu.legendeZeilen({ ohneLohn: true }, breiteVon, genau), [wu.LEGENDE + wu.LEGENDE_OHNE_LOHN]);
  assert.equal(wu.legendeZeilen({ ohneLohn: true }, breiteVon, genau - 0.001).length, 2);
  for (const platz of [0, 300, 609, 610, genau - 0.001, genau, FREI, 2000]) {
    for (const abweichung of [false, true]) {
      for (const ohneLohn of [false, true]) {
        for (const inhalt of [{ abweichung, ohneLohn }, { abweichung, ohneLohn, verordnung38: false }]) {
          assert.deepEqual(wu.legendeZeilen(inhalt, breiteVon, platz), legendeBisher(inhalt, breiteVon, platz), JSON.stringify({ platz, inhalt }));
        }
      }
    }
  }
  for (const nichts of [undefined, null, {}]) assert.deepEqual(wu.legendeZeilen(nichts, breiteVon, FREI), [wu.LEGENDE]);
});

test('Legende: der Zusatz „§38 = …“ steht als letzter – in derselben Zeile, solange sie reicht, sonst in der nächsten; nie mehr als zwei Zeilen', async () => {
  const { normal } = await schriften();
  const breiteVon = (t) => druckbreite(pdfText(t), normal, 7.5);
  const z = (abweichung, ohneLohn) => wu.legendeZeilen({ abweichung, ohneLohn, verordnung38: true }, breiteVon, FREI);
  const [L, A, O, V] = [wu.LEGENDE, wu.LEGENDE_ABWEICHUNG, wu.LEGENDE_OHNE_LOHN, wu.LEGENDE_VERORDNUNG_38];
  const ohnePunkt = (t) => t.slice('  ·  '.length);
  assert.deepEqual(z(false, false), [L + V], 'nur §38: eine Zeile');
  assert.deepEqual(z(true, false), [L + A, ohnePunkt(V)], 'mit „fett = …“: zweite Zeile');
  assert.deepEqual(z(false, true), [L + O, ohnePunkt(V)], 'mit *: zweite Zeile');
  assert.deepEqual(z(true, true), [L + A, ohnePunkt(O) + V], 'alles: * und §38 teilen sich die zweite Zeile');
  for (const abweichung of [false, true]) {
    for (const ohneLohn of [false, true]) {
      const zeilen = z(abweichung, ohneLohn);
      assert.ok(zeilen.length <= 2);
      for (const zeile of zeilen) {
        assert.ok(breiteVon(zeile) <= FREI, `${breiteVon(zeile).toFixed(1)} > ${FREI.toFixed(1)}: ${zeile}`);
        assert.equal(pdfText(zeile), zeile, 'darstellbar');
      }
    }
  }
  assert.match(V, /§38 = .*Verordnung §38.*abrechnen/);
  assert.ok(V.startsWith('  ·  §38 = '), 'beginnt wie die anderen Zusätze mit dem Trenner');
  // sehr wenig Platz: jeder Zusatz in einer eigenen Zeile, nichts geht verloren
  assert.deepEqual(wu.legendeZeilen({ abweichung: false, ohneLohn: true, verordnung38: true }, breiteVon, 0), [L, ohnePunkt(O), ohnePunkt(V)]);
});

test('PDF: der Zusatz in der Legende steht nur auf Seiten mit Vermerk; eine Seite ohne bleibt Zeichen für Zeichen, wie sie war', async () => {
  const personal = Array.from({ length: 5 }, (_, i) => ({ id: `recMaSeiteXXXXXX${i}`, fields: { Name: `Test ${i} M.`, Aktiv: true } }));
  // Seite 1: vier Mitarbeiter, Seite 2: der fünfte. Der Klient mit §38 kommt je nach Lauf auf Seite 1 oder 2 vor.
  const besuche = (bei) => personal.map((p, i) => einsatz(i === bei ? K38 : KPG, '2026-12-08', '08:00', '09:30', {}, p.id));
  const blatt = async (bei, v38 = V38) => pdf(wu.baueWoche(besuche(bei), personal, BEREICH, DANACH, v38));
  const ohne = seitenInhalte(await blatt(-1));
  const aufSeite2 = seitenInhalte(await blatt(4));
  const aufSeite1 = seitenInhalte(await blatt(0));
  assert.deepEqual([ohne.length, aufSeite1.length, aufSeite2.length], [2, 2, 2]);
  const legende = (seite) => texte(seite).filter((x) => x.text.startsWith('Zahl rechts')).map((x) => x.text);
  // Vermerk auf Seite 2: Seite 1 ist unverändert – Zeichen für Zeichen
  assert.equal(aufSeite2[0], ohne[0]);
  assert.deepEqual(legende(aufSeite2[0]), [wu.LEGENDE]);
  assert.deepEqual(legende(aufSeite2[1]), [wu.LEGENDE + wu.LEGENDE_VERORDNUNG_38]);
  assert.deepEqual([vermerke(aufSeite2[0]).length, vermerke(aufSeite2[1]).length], [0, 1]);
  // Vermerk auf Seite 1: Seite 2 ist unverändert (bis auf die fortlaufenden Nummern von Schrift und Logo)
  assert.notEqual(aufSeite1[0], ohne[0]);
  assert.equal(ohneLaufnummern(aufSeite1[1]), ohneLaufnummern(ohne[1]));
  assert.deepEqual(legende(aufSeite1[0]), [wu.LEGENDE + wu.LEGENDE_VERORDNUNG_38]);
  assert.deepEqual(legende(aufSeite1[1]), [wu.LEGENDE]);
  // gleiche Maße: die Fußzeile bleibt einzeilig, „Vertraulich …“ steht auf derselben Höhe
  const vertraulich = (seite) => texte(seite).find((x) => x.text.startsWith('Vertraulich')).y;
  assert.equal(vertraulich(aufSeite1[0]), vertraulich(ohne[0]));
});

test('PDF: Blatt ohne Klienten mit „Verordnung §38“ – Zeichen für Zeichen gleich, ob die Liste der Klienten übergeben wird oder nicht', async () => {
  const besuche = [
    einsatz(KPG, '2026-12-07', '08:00', '09:30'),
    einsatz(KPK, '2026-12-07', '10:00', '11:15', { Dauer_Ist: 2 * 3600, Hervorhebung: 'Zusatz' }),
    einsatz(KPG, '2026-12-08', '08:00', '09:00', { Dauer_Ist: undefined }),
    einsatz(KPK, '2026-12-08', '10:00', '11:15', OHNE_LOHN),
    einsatz(KPG, '2026-12-09', '12:00', '13:15', { ...ABGESAGT, ...OHNE_LOHN }),
    einsatz(KPK, '2026-12-09', '14:00', '15:00', ABGESAGT),
    einsatz(KPG, '2026-12-12', '09:00', '10:00', {}, MA2),
    { id: 'recUrlaubXXXXXXX2', fields: { Datum: '2026-12-10', Status: 'Bestätigt', Pfleger_ID: [MA2], 'Abwesend/Urlaub': 'Urlaub', 'Stunden Urlaub/Gleitzeit': 8 * 3600 } },
  ];
  const mit = wu.baueWoche(besuche, TEAM, BEREICH, DANACH, V38);
  const ohne = wu.baueWoche(besuche, TEAM, BEREICH, DANACH);
  assert.deepEqual(mit, ohne, 'gleiche Daten, kein neues Feld');
  assert.deepEqual(seitenInhalte(await pdf(mit)), seitenInhalte(await pdf(ohne)));
  const [seite] = seitenInhalte(await pdf(mit));
  assert.equal(vermerke(seite).length, 0);
  assert.equal(felder(seite).length, 0, 'kein Feld mit Rahmen');
  assert.ok(!pdfTexte(await pdf(mit)).some((x) => x.includes('§')), 'kein § auf dem ganzen Blatt');
});

// ================================================================ 5) Endpoint /api/wochenuebersicht
const PERSONAL_TABELLE = 'tbl3pMfhOLYPsQ5jF';
const BESUCHE_TABELLE = 'tblXJOSz4LaJCG10M';
const PATIENTEN_TABELLE = 'tbl5uUUSgC9p10BHQ';
const REC = 'recWoche0000000038';
const anfrage = () => ({ method: 'POST', headers: { 'x-hook-secret': process.env.STUNDENZETTEL_SECRET }, body: { recordId: REC } });
const BESUCHE_DER_WOCHE = [einsatz(K38, '2026-12-07', '08:00', '10:00'), einsatz(KPG, '2026-12-07', '10:30', '12:00')];
// klienten(nr, aufruf): Antwort auf die nr-te Abfrage der Klienten
function attrappe(klienten = () => antwort(200, { records: KLIENTEN }), warten = {}) {
  const log = { klienten: [], ablauf: [], upload: null, eintrag: null };
  airtableAttrappe(async (a) => {
    if (a.host === 'content.airtable.com') { log.upload = a.body; return antwort(200, { fields: { Datei: [{ id: 'att1' }] } }); }
    if (a.tabelle === 'Wochendienstplan' && a.methode === 'GET') return antwort(200, { id: REC, fields: { Woche: '2026-12-09' } });
    if (a.tabelle === 'Wochendienstplan') { log.eintrag = a.body; return antwort(200, {}); }
    log.ablauf.push(`beginn ${a.tabelle}`);
    if (warten[a.tabelle]) await kurzWarten(warten[a.tabelle]);
    log.ablauf.push(`ende ${a.tabelle}`);
    if (a.tabelle === BESUCHE_TABELLE) return antwort(200, { records: BESUCHE_DER_WOCHE });
    if (a.tabelle === PERSONAL_TABELLE) return antwort(200, { records: TEAM });
    if (a.tabelle === PATIENTEN_TABELLE) { log.klienten.push(a); return klienten(log.klienten.length, a); }
    return antwort(404, {});
  });
  return log;
}
const ruhig = async (fn) => {
  const e = console.error; const w = console.warn;
  const meldungen = [];
  console.error = (...a) => meldungen.push(a.join(' '));
  console.warn = () => {};
  try { await fn(); } finally { console.error = e; console.warn = w; }
  return meldungen;
};
const hochgeladen = (log) => pdfTexte(Buffer.from(log.upload.file, 'base64'));

test('Endpoint: liest die Leistungsgruppe der Klienten über die Feld-ID – der Vermerk steht im hochgeladenen Blatt, nichts davon in der Antwort oder im Eintrag', async () => {
  const log = attrappe();
  const res = antwortObjekt();
  await handler(anfrage(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(log.klienten.length, 1, 'eine Abfrage der Klienten');
  const q = log.klienten[0].url.searchParams;
  assert.deepEqual(q.getAll('fields[]'), [FELD], 'genau diese eine Spalte');
  assert.equal(q.get('returnFieldsByFieldId'), 'true');
  assert.equal(q.get('filterByFormula'), null, 'keine Formel (sie bräuchte den Namen der Spalte)');
  assert.equal(log.klienten[0].methode, 'GET');
  const t = hochgeladen(log);
  assert.equal(t.filter((x) => x === '§38').length, 1, 'ein Einsatz mit Vermerk');
  assert.ok(t.includes('Hans Vorlage 8.00–10.00') && t.includes('Kurt Kunde 10.30–12.00'));
  assert.ok(t.includes(wu.LEGENDE + wu.LEGENDE_VERORDNUNG_38));
  // nichts über Klienten oder ihre Leistungsgruppe verlässt den Server anders als im Blatt
  assert.deepEqual(Object.keys(res.body).sort(), ['jahr', 'kw', 'mitarbeiter', 'seiten', 'status']);
  assert.deepEqual(Object.keys(log.eintrag.fields).filter((k) => k !== 'Datei').sort(), ['Stand', 'Status', 'Titel']);
  assert.ok(!/38|Verordnung|recKlient/.test(JSON.stringify([res.body, { ...log.eintrag.fields, Stand: '' }])));
});

test('Endpoint: die Klienten werden erst NACH Einsätzen und Mitarbeitern gelesen – nie gleichzeitig (Airtable: 5 Anfragen je Sekunde)', async () => {
  const log = attrappe(undefined, { [BESUCHE_TABELLE]: 25, [PERSONAL_TABELLE]: 15 });
  const res = antwortObjekt();
  await handler(anfrage(), res);
  assert.equal(res.statusCode, 200);
  const an = (was) => log.ablauf.indexOf(was);
  assert.ok(an(`beginn ${PATIENTEN_TABELLE}`) > an(`ende ${BESUCHE_TABELLE}`), log.ablauf.join(' · '));
  assert.ok(an(`beginn ${PATIENTEN_TABELLE}`) > an(`ende ${PERSONAL_TABELLE}`), log.ablauf.join(' · '));
  assert.equal(log.ablauf.length, 6, 'drei Abfragen, je einmal');
});

test('Endpoint: mehr als 100 Klienten – alle Seiten werden gelesen', async () => {
  const log = attrappe((nr, a) => {
    if (nr === 1) { assert.equal(a.url.searchParams.get('offset'), null); return antwort(200, { records: KLIENTEN.filter((k) => k.id !== K38), offset: 'itrWeiter/recX' }); }
    assert.equal(a.url.searchParams.get('offset'), 'itrWeiter/recX');
    assert.deepEqual(a.url.searchParams.getAll('fields[]'), [FELD], 'auch die zweite Seite nur mit dieser Spalte');
    return antwort(200, { records: KLIENTEN.filter((k) => k.id === K38) });
  });
  const res = antwortObjekt();
  await handler(anfrage(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(log.klienten.length, 2);
  assert.equal(hochgeladen(log).filter((x) => x === '§38').length, 1, 'der Klient steht auf der zweiten Seite');
});

test('Endpoint: Spalte nicht mehr lesbar (422) -> das Blatt entsteht trotzdem, ohne Vermerk, mit Alarm', async () => {
  const log = attrappe(() => antwort(422, { error: { type: 'UNKNOWN_FIELD_NAME' } }));
  const res = antwortObjekt();
  const meldungen = await ruhig(() => handler(anfrage(), res));
  assert.equal(res.statusCode, 200);
  assert.equal(log.klienten.length, 1, 'kein zweiter Versuch');
  const t = hochgeladen(log);
  assert.ok(t.includes('Hans Vorlage 8.00–10.00'), 'Einsatz steht da');
  assert.ok(!t.some((x) => x.includes('§38')), 'kein Vermerk, kein Zusatz in der Legende');
  assert.ok(t.includes(wu.LEGENDE));
  assert.equal(log.eintrag.fields.Status, 'Erstellt');
  assert.ok(meldungen.some((m) => m.includes('[ALERT]') && m.includes('api/wochenuebersicht') && m.includes(FELD) && m.includes('§38')), `Alarm fehlt: ${meldungen.join(' | ')}`);
});

test('Endpoint: Überlast oder Störung beim Lesen der Klienten -> kein Blatt ohne Vermerk, sondern Status „Fehler“ (zweiter Versuch)', async () => {
  for (const [status, antwortStatus] of [[429, 503], [500, 500], [403, 500], [404, 500]]) {
    const log = attrappe(() => antwort(status, { error: 'geheim' }));
    const res = antwortObjekt();
    await ruhig(() => handler(anfrage(), res));
    assert.equal(res.statusCode, antwortStatus, `Airtable ${status}`);
    assert.equal(log.upload, null, 'nichts hochgeladen');
    assert.equal(log.eintrag.fields.Status, 'Fehler');
    assert.ok(!JSON.stringify(res.body).includes('geheim'), 'keine Airtable-Details nach außen');
  }
});

// ================================================================ 6) Abgrenzung
test('Abgrenzung: die Leistungsgruppe liest auf dem Server nur der Wochendienstplan aller Mitarbeiter; Stundenzettel, Wochenplan je Mitarbeiter und die Apps bleiben ohne', () => {
  const ordner = new URL('../api/', import.meta.url);
  const dateien = readdirSync(ordner).filter((f) => f.endsWith('.js'));
  assert.ok(dateien.includes('_leistungsgruppe.js') && dateien.includes('wochenuebersicht.js') && dateien.includes('app-data.js'));
  const nutzer = [];
  const zeichner = [];
  for (const f of dateien) {
    const inhalt = readFileSync(new URL(f, ordner), 'utf8');
    if (f !== '_leistungsgruppe.js' && (/(from|import)\s*\(?\s*['"]\.\/_leistungsgruppe\.js['"]/.test(inhalt) || inhalt.includes(FELD))) nutzer.push(f);
    if (/einsatzVermerk|VERMERK_VERORDNUNG_38|verordnung38/.test(inhalt)) zeichner.push(f);
  }
  assert.deepEqual(nutzer, ['wochenuebersicht.js'], 'nur der Endpoint des Wochendienstplans liest die Spalte');
  assert.deepEqual(zeichner.sort(), ['_wochenuebersicht.js', 'wochenuebersicht.js'], 'der Vermerk steht nur auf diesem Blatt');
});
