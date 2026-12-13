// Zugangsbrief (Wunsch der Geschäftsleitung 13.12.2026): Das Büro wählt beim Klienten oder Mitarbeiter
// in der Spalte „Zugangsbrief“ die Auswahl „Senden“ -> /api/zugangsbrief erzeugt den Brief (QR-Code,
// Anmelde-Nummer, PIN) und legt ihn für den Versand an info@wunschlos-pflege.de ab.
//
// Geprüft wird: die Regeln (PIN, Kunden-Nr, Name, Anrede, Anschrift), der Brief selbst – der Klienten-
// Brief Punkt für Punkt gegen die Maße des bisherigen Briefs aus dem Brief-Lauf, der QR-Code Feld für
// Feld gegen ein unabhängig erzeugtes Muster –, der Endpoint mit Airtable-Attrappe (ohne Netz) und dass
// nichts davon je an eine App geht. Alle Namen, Anschriften, Nummern und PINs sind frei erfunden.
// Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import decodeQR from 'qr/decode.js';
import { airtableAttrappe, antwort, antwortObjekt, anfrage as appAnfrage, pdfTexte, pdfStreams } from './_hilfen.mjs';

process.env.STUNDENZETTEL_SECRET = 'test-secret-1234567890';

const zg = await import('../api/_zugang.js');
const zb = await import('../api/_zugangsbrief.js');
const { default: handler, einstellungen, briefDatum, zeitText, config: konfiguration } = await import('../api/zugangsbrief.js');
const { hookErlaubt } = await import('../api/_lib.js');
const { hookErlaubt: hookErlaubtWoche } = await import('../api/wochenuebersicht.js');
const { kundenNrKandidaten } = await import('../api/patient-login.js');
const { default: appData, INTERNE_FELDER } = await import('../api/app-data.js');
const { druckbreite } = await import('../api/_pdftext.js');
const { BRIEFLOGO_BREITE, BRIEFLOGO_HOEHE, BRIEFLOGO_B64 } = await import('../api/_brieflogo.js');

einstellungen.abstandMs = 0;         // Takt zwischen den Anfragen: eigener Test weiter unten

const K = zg.ZUGANG.klient;
const M = zg.ZUGANG.mitarbeiter;
const lies = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');
const nahe = (a, b, text, toleranz = 0.01) => assert.ok(Math.abs(a - b) <= toleranz, `${text}: ${a} statt ${b}`);
const r2 = (x) => Math.round(Number(x) * 100) / 100;

// ------------------------------------------------------------------------------------------------
// PDF lesen: Texte, Linien, Bild, Kästen und QR-Streifen aus dem Inhaltsstrom der Seite
// ------------------------------------------------------------------------------------------------
const CP1252_80_9F = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const cp1252 = (hex) => [...Buffer.from(hex, 'hex')].map((x) => (x >= 0x80 && x <= 0x9f ? CP1252_80_9F[x - 0x80] : String.fromCharCode(x))).join('');
const FARBEN = { '0.29 0.29 0.29': 'T', '0.54 0.54 0.54': 'H', '0.71 0.64 0.55': 'S' }; // Text, hell, Sand dunkel
const farbe = (s) => { const k = s.split(' ').map(r2).join(' '); return FARBEN[k] || k; };
const inhalt = (bytes) => {
  const seiten = pdfStreams(bytes).filter((t) => / Tj/.test(t));
  assert.equal(seiten.length, 1, 'genau ein Inhaltsstrom mit Text');
  return seiten[0];
};
// Maße auf zwei Stellen gerundet – für den Vergleich mit von Hand notierten Werten
const rund = (wert) => {
  if (typeof wert === 'number') return r2(wert);
  if (Array.isArray(wert)) return wert.map(rund);
  if (wert && typeof wert === 'object') return Object.fromEntries(Object.entries(wert).map(([k, v]) => [k, rund(v)]));
  return wert;
};
// Alle Texte der Seite in Zeichenreihenfolge: [Text, x, y, Größe, fett (0/1), Farbe] (Ort ungerundet)
function laeufe(seite) {
  const muster = /BT\n([\d.]+ [\d.]+ [\d.]+) rg\n\/(Helvetica(?:-Bold)?)-\d+ ([\d.]+) Tf\n[\d.]+ TL\n1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm\n<([0-9A-Fa-f]*)> Tj\nT\*\nET/g;
  const liste = [...seite.matchAll(muster)].map((m) => [cp1252(m[6]), Number(m[4]), Number(m[5]), Number(m[3]), m[2].endsWith('Bold') ? 1 : 0, farbe(m[1])]);
  assert.equal(liste.length, (seite.match(/ Tj\n/g) || []).length, 'jeder Text der Seite wurde gelesen');
  return liste;
}
function linien(seite) {
  const muster = /q\n([\d.]+ [\d.]+ [\d.]+) RG\n([\d.]+) w\n\[\] 0 d\n(-?[\d.]+) (-?[\d.]+) m\n(?:-?[\d.]+ -?[\d.]+ m\n)?(-?[\d.]+) (-?[\d.]+) l\nS\nQ/g;
  return [...seite.matchAll(muster)].map((m) => ({ farbe: farbe(m[1]), staerke: Number(m[2]), x1: Number(m[3]), y1: Number(m[4]), x2: Number(m[5]), y2: Number(m[6]) }));
}
function bilder(seite) {
  const muster = /q\n1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm\n1 0 0 1 0 0 cm\n([\d.]+) 0 0 ([\d.]+) 0 0 cm\n1 0 0 1 0 0 cm\n\/Image-\d+ Do\nQ/g;
  return [...seite.matchAll(muster)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), b: Number(m[3]), h: Number(m[4]) }));
}
// Kästen mit runden Ecken: Füllung, Rahmen, Strichstärke, Außenmaße und Eckenradius
function kaesten(seite) {
  const muster = /q\n([\d.]+ [\d.]+ [\d.]+) rg\n([\d.]+ [\d.]+ [\d.]+) RG\n([\d.]+) w\n((?:(?:-?[\d.]+ )+[mlc]\n)+)h\nB\nQ/g;
  return [...seite.matchAll(muster)].map((m) => {
    const zeilen = m[4].trim().split('\n').map((z) => z.split(' '));
    const punkte = zeilen.map((z) => [Number(z[z.length - 3]), Number(z[z.length - 2])]);
    const xs = punkte.map((p) => p[0]);
    const ys = punkte.map((p) => p[1]);
    const x = Math.min(...xs);
    return {
      fuellung: farbe(m[1]), rand: farbe(m[2]), staerke: Number(m[3]),
      x, y: Math.min(...ys), b: Math.max(...xs) - x, h: Math.max(...ys) - Math.min(...ys),
      radius: punkte[0][0] - x, boegen: zeilen.filter((z) => z[z.length - 1] === 'c').length,
      // Rundung der Ecke: Abstand des ersten Stützpunkts von der Ecke, als Anteil des Radius
      bogen: (Math.max(...xs) - Number(zeilen.find((z) => z[z.length - 1] === 'c')[0])) / (punkte[0][0] - x),
    };
  });
}
// QR-Code: die schwarzen Streifen des einen Pfads [{ x, y, b, h }]
function qrRechtecke(seite) {
  const block = /q\n0 0 0 rg\n((?:(?:-?[\d.]+ ){4}re\n)+)f\nQ/g;
  const treffer = [...seite.matchAll(block)];
  assert.equal(treffer.length, 1, 'der QR-Code ist EIN Pfad mit einer Füllung');
  assert.equal((seite.match(/ re\n/g) || []).length, treffer[0][1].trim().split('\n').length, 'Rechtecke gibt es nur im QR-Code');
  return treffer[0][1].trim().split('\n').map((z) => { const [x, y, b, h] = z.split(' ').map(Number); return { x, y, b, h }; });
}
// Aus den Streifen im PDF das Raster zurückgewinnen (true = dunkel), n Felder je Seite
function rasterAusPdf(seite, { x0, yUnten, groesse, n }) {
  const feld = groesse / n;
  const raster = Array.from({ length: n }, () => Array(n).fill(false));
  for (const s of qrRechtecke(seite)) {
    const spalte = (s.x - x0) / feld;
    const zeile = (yUnten + groesse - (s.y + s.h)) / feld;
    const anzahl = s.b / feld;
    for (const [wert, name] of [[spalte, 'Spalte'], [zeile, 'Zeile'], [anzahl, 'Länge']]) nahe(wert, Math.round(wert), `QR-Streifen liegt im Raster (${name})`, 1e-6);
    nahe(s.h, feld, 'QR-Streifen ist ein Feld hoch', 1e-9);
    for (let i = 0; i < Math.round(anzahl); i += 1) {
      assert.equal(raster[Math.round(zeile)][Math.round(spalte) + i], false, 'kein Feld doppelt gezeichnet');
      raster[Math.round(zeile)][Math.round(spalte) + i] = true;
    }
  }
  return raster;
}
// Raster -> Bild (8 Bildpunkte je Feld) -> QR-Code lesen
function qrLesen(raster, punkte = 8) {
  const n = raster.length;
  const seite = n * punkte;
  const data = new Uint8ClampedArray(seite * seite * 4).fill(255);
  raster.forEach((reihe, r) => reihe.forEach((dunkel, c) => {
    if (!dunkel) return;
    for (let y = 0; y < punkte; y += 1) for (let x = 0; x < punkte; x += 1) data.set([0, 0, 0], ((r * punkte + y) * seite + c * punkte + x) * 4);
  }));
  return decodeQR({ width: seite, height: seite, data });
}
const schriften = async () => {
  const pdf = await PDFDocument.create();
  return { normal: await pdf.embedFont(StandardFonts.Helvetica), fett: await pdf.embedFont(StandardFonts.HelveticaBold) };
};
const S = await schriften();
const breiteVon = (lauf) => druckbreite(lauf[0], lauf[4] ? S.fett : S.normal, lauf[3]);

// ------------------------------------------------------------------------------------------------
// Festwerte: der bisherige Brief (zugangsdaten_generator.py --muster, Stand 02.12.2026, mit reportlab
// erzeugt und ausgemessen): jeder Text mit Ort (pt), Schriftgröße, fett und Farbe.
// ------------------------------------------------------------------------------------------------
const MUSTER_KLIENT = { art: 'klient', anrede: 'Frau', name: 'Erika Mustermann', anschrift: 'Musterstraße 12, 73207 Plochingen', nummer: 'L00042', pin: '583921', datum: '13.12.2026' };
const MUSTER_MITARBEITER = { art: 'mitarbeiter', anrede: 'Herr', name: 'Max Beispiel', anschrift: 'Beispielweg 3, 73207 Plochingen', nummer: '90042', pin: '274816', datum: '13.12.2026' };
const BISHERIGER_BRIEF = [
  ['Wunschlos Pflege', 470.5572, 785.1969, 8.5, 0, 'H'],
  ['Brühlstraße 1 · 73207 Plochingen', 412.4342, 773.8583, 8.5, 0, 'H'],
  ['Wunschlos Pflege · Brühlstraße 1 · 73207 Plochingen', 70.8661, 700.1575, 7, 0, 'H'],
  ['Frau', 70.8661, 680.315, 11, 0, 'T'],
  ['Erika Mustermann', 70.8661, 665.5748, 11, 0, 'T'],
  ['Musterstraße 12', 70.8661, 650.8346, 11, 0, 'T'],
  ['73207 Plochingen', 70.8661, 636.0945, 11, 0, 'T'],
  ['Plochingen, 13.12.2026', 433.5127, 581.1024, 10, 0, 'T'],
  ['Ihr persönlicher Zugang zum Wunschlos Klienten-Portal', 70.8661, 558.4252, 12, 1, 'T'],
  ['Sehr geehrte Frau Mustermann,', 70.8661, 522.4134, 10.5, 0, 'T'],
  ['mit unserem neuen Klienten-Portal möchten wir den Kontakt zu uns für Sie so einfach wie möglich', 70.8661, 496.0748, 10.5, 0, 'T'],
  ['machen: Sie sehen jederzeit Ihre geplanten Besuche, können Termine bestätigen oder Wünsche', 70.8661, 481.0748, 10.5, 0, 'T'],
  ['mitteilen und erhalten Dokumente wie Leistungsnachweise und Rechnungen digital – mit der', 70.8661, 466.0748, 10.5, 0, 'T'],
  ['Möglichkeit, diese direkt auf dem Handy zu unterschreiben. Die Nutzung ist ', 70.8661, 451.0748, 10.5, 0, 'T'],
  ['freiwillig und', 423.3406, 451.0748, 10.5, 1, 'T'],
  ['kostenlos', 70.8661, 436.0748, 10.5, 1, 'T'],
  ['; auf Wunsch erhalten Sie alle Unterlagen selbstverständlich weiterhin in Papierform.', 119.8801, 436.0748, 10.5, 0, 'T'],
  ['IHRE PERSÖNLICHEN ZUGANGSDATEN', 87.874, 396.1417, 9, 1, 'S'],
  ['– bitte gut aufbewahren –', 425.6523, 396.1417, 8.5, 0, 'H'],
  ['Kunden-Nr:', 87.874, 372.0472, 11, 0, 'T'],
  ['PIN:', 310.3937, 372.0472, 11, 0, 'T'],
  ['L', 87.874, 353.622, 16, 1, 'T'],
  ['0', 105.4488, 353.622, 16, 1, 'T'],
  ['0', 123.0236, 353.622, 16, 1, 'T'],
  ['0', 140.5984, 353.622, 16, 1, 'T'],
  ['4', 158.1732, 353.622, 16, 1, 'T'],
  ['2', 175.748, 353.622, 16, 1, 'T'],
  ['5', 310.3937, 353.622, 16, 1, 'T'],
  ['8', 327.9685, 353.622, 16, 1, 'T'],
  ['3', 345.5433, 353.622, 16, 1, 'T'],
  ['9', 363.1181, 353.622, 16, 1, 'T'],
  ['2', 380.6929, 353.622, 16, 1, 'T'],
  ['1', 398.2677, 353.622, 16, 1, 'T'],
  ['So richten Sie das Portal auf Ihrem Handy ein:', 70.8661, 329.5276, 11.5, 1, 'T'],
  ['1.', 181.4173, 302.5197, 10, 1, 'T'],
  [' QR-Code links mit der Handy-Kamera scannen und den angezeigten Link', 189.7573, 302.5197, 10, 0, 'T'],
  ['öffnen.', 181.4173, 289.0197, 10, 0, 'T'],
  ['2.', 181.4173, 268.4331, 10, 1, 'T'],
  [' Die Seite als App auf dem Startbildschirm speichern (siehe beiliegende', 189.7573, 268.4331, 10, 0, 'T'],
  ['Anleitung).', 181.4173, 254.9331, 10, 0, 'T'],
  ['3.', 181.4173, 234.3465, 10, 1, 'T'],
  [' Mit Kunden-Nr und PIN anmelden (das L ist vorgegeben).', 189.7573, 234.3465, 10, 0, 'T'],
  ['Adresse zum Eintippen: ', 181.4173, 211.9252, 9, 0, 'H'],
  ['pflege-app-roan.vercel.app', 278.9593, 211.9252, 9, 1, 'H'],
  ['Wichtig:', 70.8661, 185.0866, 9.5, 1, 'T'],
  [' Ihre PIN ist nur für Sie bestimmt – bitte geben Sie sie nicht weiter. Unsere Mitarbeiterinnen und', 108.3341, 185.0866, 9.5, 0, 'T'],
  ['Mitarbeiter werden Sie niemals nach Ihrer PIN fragen. Bei Verlust der Zugangsdaten erhalten Sie unter +49', 70.8661, 172.0866, 9.5, 0, 'T'],
  ['(0)7153 4064165 neue.', 70.8661, 159.0866, 9.5, 0, 'T'],
  ['Bei Fragen zur Einrichtung helfen wir Ihnen gerne – auch gemeinsam mit Ihren Angehörigen.', 70.8661, 136.5827, 10.5, 0, 'T'],
  ['Mit freundlichen Grüßen', 70.8661, 107.4094, 10.5, 0, 'T'],
  ['Wunschlos Pflege', 70.8661, 78.2362, 10.5, 1, 'T'],
  ['Anlage: Schritt-für-Schritt-Anleitung zur Installation', 70.8661, 53.3976, 9, 0, 'H'],
  ['Verantwortlich für die Datenverarbeitung: Wunschlos Pflege, Brühlstraße 1, 73207 Plochingen. Datenschutzinfos auf Anfrage.', 70.8661, 29.8504, 7, 0, 'H'],
];
// QR-Muster der beiden geprüften Adressen (29 x 29 Felder, je Zeile eine Hex-Zahl) – unabhängig erzeugt
// mit reportlab (Bibliothek des bisherigen Brief-Laufs) und gegengeprüft mit python-qrcode.
const QR_MUSTER = {
  'https://pflege-app-roan.vercel.app': '1fc9347f 1053d941 175ca45d 175c1d5d 174d3f5d 104e2941 1fd5557f 00157700 10530ace 01869236 1ae4e830 15a186f8 0658a261 09063773 0ffd211c 0cb210e5 05e13a8c 1f1ef277 1bf12729 163b84b0 13c569f7 00176718 1fc52f5c 10457311 174ed3fb 1746648d 174160fe 1047825d 1fdc4a1c',
  'https://app.wunschlos-pflege.de': '1fc4427f 104b1941 17456d5d 174f945d 1745055d 105d3e41 1fd5557f 0005ba00 12dc51a0 0721b149 0a65e28e 06b69076 08c26bcb 191efb20 1dd5c8ff 03b72f2a 196d89a2 0c8ef0e9 17d47993 04254ca3 146333f4 00106b17 1fc01152 1053751d 174d1df2 1751835d 1745109d 10487b82 1fde49da',
};
const musterRaster = (adresse) => QR_MUSTER[adresse].split(' ').map((hex) => [...parseInt(hex, 16).toString(2).padStart(29, '0')].map((b) => b === '1'));
const QR_ORT = { x0: 73.7007874015748, yUnten: 227.48031496062993, groesse: zb.QR_GROESSE, n: 37 };

// ================================================================================================
// A. Regeln
// ================================================================================================
test('Felder in Airtable: genau diese Spalten, über ihre ID (am 13.12.2026 mit der Base abgeglichen)', () => {
  assert.deepEqual(zg.ZUGANG, {
    klient: {
      tabelle: 'tbl5uUUSgC9p10BHQ',   // Patienten
      name: 'fldaX7cM7IbVEMVkE',      // Name
      nameVoll: 'fldcwttUCVJCSCRni',  // Name vollständig
      anschrift: 'fldjaj8kzVoSPA5xQ', // Anschrift
      anrede: 'fld2SUHogBYzc6lAa',    // Anrede
      nummer: 'fldXMESs5rOxFPC3b',    // Kunden_Nr
      pin: 'fldWNrVW6mMNpKBVJ',       // Login_Code
      auftrag: 'fldP27CTD824PB5hU',   // Zugangsbrief
      stand: 'fldlpYePlq0dAB9qI',     // Zugangsbrief Stand
      pdf: 'fldfZ7ABJK5NLrHAy',       // Zugangsbrief_PDF
    },
    mitarbeiter: {
      tabelle: 'tbl3pMfhOLYPsQ5jF',   // Personal
      name: 'fld8SZxbFR0l5CpWt',      // Name
      nameVoll: 'fldC1jpCqrxqoUn1M',  // Name_Vollständig
      anschrift: 'fldegEf4f3ipnKkcj', // Anschrift
      anrede: 'fldz13d4HB6MAlwJF',    // Anrede
      nummer: 'fldtLyzcVzN5ublZC',    // Anmelde_ID
      pin: 'fldAu5062T550aBaP',       // Login_Code
      aktiv: 'fldZMKSFJ73AkKtW6',     // Aktiv
      auftrag: 'fldMlKbmd7OJoDkS3',   // Zugangsbrief
      stand: 'fldKRD4p0knQMuQTy',     // Zugangsbrief Stand
      pdf: 'fldp5dMzIb8woxoWi',       // Zugangsbrief_PDF
    },
  });
  assert.equal(zg.AUFTRAG_SENDEN, 'Senden');
  assert.equal(zg.AUFTRAG_VERSAND, 'Wird gesendet');
  assert.equal(zg.AUFTRAG_FEHLER, 'Fehler');
  // keine Feld-ID doppelt vergeben
  const ids = [...Object.values(zg.ZUGANG.klient), ...Object.values(zg.ZUGANG.mitarbeiter)];
  assert.equal(new Set(ids).size, ids.length);
});

test('PIN: sechs Ziffern, erste nie 0, kryptografisch gewürfelt – und nie eine leicht zu erratende', () => {
  // Der Würfel wird genau so benutzt: erste Ziffer aus 1–9, die übrigen aus 0–9
  const aufrufe = [];
  const folge = [5, 8, 3, 9, 2, 1];
  const pin = zg.neuePin((min, max) => { aufrufe.push([min, max]); return folge[aufrufe.length - 1]; });
  assert.equal(pin, '583921');
  assert.deepEqual(aufrufe, [[1, 10], [0, 10], [0, 10], [0, 10], [0, 10], [0, 10]]);
  // Eine schwache PIN wird verworfen und neu gewürfelt
  const zweimal = [1, 1, 1, 1, 1, 1, 4, 0, 7, 2, 9, 6];
  let i = 0;
  assert.equal(zg.neuePin(() => zweimal[i++]), '407296');
  assert.equal(i, 12, 'genau ein zweiter Versuch');
  // Mit dem echten Würfel (crypto.randomInt ist die Voreinstellung)
  assert.ok(lies('api/_zugang.js').includes('export function neuePin(zufall = randomInt)'));
  assert.ok(lies('api/_zugang.js').includes("import { randomInt } from 'node:crypto';"));
  const viele = Array.from({ length: 3000 }, () => zg.neuePin());
  for (const p of viele) {
    assert.match(p, /^[1-9]\d{5}$/);
    assert.equal(zg.istSchwachePin(p), false);
    assert.equal(String(Number(p)), p, 'übersteht das Zahlenfeld Login_Code unverändert');
  }
  assert.ok(new Set(viele).size > 2950, 'keine Häufung');
  assert.equal(zg.PIN_LAENGE, 6);
});

test('PIN: leicht zu erratende Folgen werden erkannt, gewöhnliche PINs nicht', () => {
  for (const schwach of ['111111', '999999', '123456', '234567', '456789', '987654', '654321', '121212', '909090', '123123', '807807',
    '1111', '11111', '7777777', '12345', '1234567', '54321', '8765432']) {   // auch bei anderer Länge
    assert.equal(zg.istSchwachePin(schwach), true, schwach);
  }
  for (const gut of ['583921', '274816', '100000', '112233', '123457', '135790', '998877', '121213', '407296',
    '512345', '912345', '198765', '123455', '987655', '11112', '12121']) {
    assert.equal(zg.istSchwachePin(gut), false, gut);
  }
});

test('PIN aus dem Feld: eine vorhandene bleibt, wie sie ist; leer heißt „neu vergeben“; Unbrauchbares wird gemeldet', () => {
  for (const leer of [undefined, null, '', 0]) assert.deepEqual(zg.pinAusFeld(leer), { leer: true });
  assert.deepEqual(zg.pinAusFeld(583921), { pin: '583921' });
  assert.deepEqual(zg.pinAusFeld('583921'), { pin: '583921' });
  assert.deepEqual(zg.pinAusFeld(1234), { pin: '1234' }, 'vom Büro vergebene kürzere PIN bleibt');
  assert.deepEqual(zg.pinAusFeld(999999999999), { pin: '999999999999' }, '12 Stellen passen noch in den Brief');
  for (const kaputt of [-5, 12.5, 'abc', '12 34', 1e12, Number.NaN, Infinity, {}, []]) {
    const p = zg.pinAusFeld(kaputt);
    assert.ok(p.fehler && !p.pin && !p.leer, `unbrauchbar: ${String(kaputt)}`);
    assert.equal(/\d{4,}/.test(p.fehler), false, 'die Meldung nennt keine PIN');
  }
});

test('Kunden-Nr: nur genau „L“ + Ziffern – so, wie die Anmeldung sie findet', () => {
  for (const gut of ['L00042', 'L1', 'L42', 'L0042', 'L000042', 'L0000000001']) {
    assert.deepEqual(zg.kundenNrPruefen(gut), { nummer: gut });
    // Der Klient tippt die Ziffern aus dem Brief, die App setzt das „L“ davor: Die Anmeldung sucht
    // dann genau diese Nummer (und die auf fünf Stellen aufgefüllte) – die gedruckte ist immer dabei.
    const getippt = `L${gut.slice(1)}`;
    assert.ok(new Set([getippt, ...kundenNrKandidaten(getippt)]).has(gut), `${gut} wird bei der Anmeldung gefunden`);
  }
  assert.match(zg.kundenNrPruefen('').fehler, /fehlt/);
  assert.match(zg.kundenNrPruefen('   ').fehler, /fehlt/);
  assert.match(zg.kundenNrPruefen(undefined).fehler, /fehlt/);
  for (const falsch of ['l00042', 'L 00042', ' L00042', 'L00042 ', '00042', 'K00042', 'L00042a', 'L-42', 'L000000000012', 'L']) {
    assert.match(zg.kundenNrPruefen(falsch).fehler, /Form „L“ \+ Ziffern/, falsch);
  }
});

test('Name: letztes Wort ist der Nachname (wie bisher) – dazu Namenszusätze, Titel und die Kurzform', () => {
  const n = (s) => { const t = zg.teileName(s); return [t.vorname, t.nachname, t.titel, t.kurz]; };
  assert.deepEqual(n('Erika Mustermann'), ['Erika', 'Mustermann', '', false]);
  assert.deepEqual(n('  Anna   Maria  Beispiel '), ['Anna Maria', 'Beispiel', '', false]);
  assert.deepEqual(n('Mustermann'), ['', 'Mustermann', '', false]);
  assert.deepEqual(n(''), ['', '', '', false]);
  assert.deepEqual(n(undefined), ['', '', '', false]);
  // klein geschriebene Namenszusätze gehören zum Nachnamen
  assert.deepEqual(n('Maria von der Heide'), ['Maria', 'von der Heide', '', false]);
  assert.deepEqual(n('Jan van Beispiel'), ['Jan', 'van Beispiel', '', false]);
  assert.deepEqual(n('Carla de la Probe'), ['Carla', 'de la Probe', '', false]);
  assert.deepEqual(n('von Beispiel'), ['', 'von Beispiel', '', false]);
  // groß geschrieben ist es ein (zweiter) Vorname – bleibt wie bisher
  assert.deepEqual(n('Tran Van Minh'), ['Tran Van', 'Minh', '', false]);
  assert.deepEqual(n('Anna Di Muster'), ['Anna Di', 'Muster', '', false]);
  // Titel
  assert.deepEqual(n('Dr. Erika Mustermann'), ['Erika', 'Mustermann', 'Dr.', false]);
  assert.deepEqual(n('Prof. Dr. med. Max Beispiel'), ['Max', 'Beispiel', 'Prof. Dr.', false]);
  assert.deepEqual(n('dr. erika von muster'), ['erika', 'von muster', 'Dr.', false]);
  assert.deepEqual(n('Dipl.-Ing. Otto Probe'), ['Otto', 'Probe', '', false]);
  // Kurzform der Mitarbeiter („Vorname N.“): kein Nachname für die Anrede
  assert.deepEqual(n('Erika M.'), ['Erika', 'M.', '', true]);
  assert.deepEqual(n('Maria Si.'), ['Maria', 'Si.', '', true]);
  assert.equal(zg.teileName(' Dr.  Erika   Mustermann ').anzeige, 'Dr. Erika Mustermann');
});

test('Anrede im Brief und Zeilen im Anschriftfeld', () => {
  const a = (anrede, name) => zg.briefAnrede({ anrede, name });
  assert.equal(a('Frau', 'Erika Mustermann'), 'Sehr geehrte Frau Mustermann,');
  assert.equal(a('Herr', 'Max Beispiel'), 'Sehr geehrter Herr Beispiel,');
  assert.equal(a('', 'Erika Mustermann'), 'Guten Tag Erika Mustermann,');
  assert.equal(a('Divers', 'Kim Beispiel'), 'Guten Tag Kim Beispiel,');
  assert.equal(a('Frau', 'Maria von der Heide'), 'Sehr geehrte Frau von der Heide,');
  assert.equal(a('Herr', 'Prof. Dr. Max Beispiel'), 'Sehr geehrter Herr Prof. Dr. Beispiel,');
  assert.equal(a('Frau', 'Mustermann'), 'Sehr geehrte Frau Mustermann,');
  assert.equal(a('Frau', 'Erika M.'), 'Guten Tag Erika M.,', 'nur Kurzform bekannt');
  assert.equal(a('Frau', ''), 'Guten Tag,');

  const z = (o) => zg.anschriftZeilen(o);
  assert.deepEqual(z({ anrede: 'Frau', name: 'Erika Mustermann', anschrift: 'Musterstraße 12, 73207 Plochingen' }), ['Frau', 'Erika Mustermann', 'Musterstraße 12', '73207 Plochingen']);
  assert.deepEqual(z({ anrede: 'Herr', name: 'Dr. Max Beispiel', anschrift: 'Beispielweg 3\n73207 Plochingen' }), ['Herrn', 'Dr. Max Beispiel', 'Beispielweg 3', '73207 Plochingen']);
  assert.deepEqual(z({ anrede: '', name: 'Kim Beispiel', anschrift: 'Nur eine Zeile 5' }), ['Kim Beispiel', 'Nur eine Zeile 5']);
  assert.deepEqual(z({ anrede: 'Frau', name: 'Erika Mustermann', anschrift: '' }), ['Frau', 'Erika Mustermann']);

  const t = (s) => { const x = zg.teileAnschrift(s); return [x.strasse, x.plzort]; };
  assert.deepEqual(t('Musterstraße 12, 73207 Plochingen'), ['Musterstraße 12', '73207 Plochingen']);
  assert.deepEqual(t('  Musterstraße 12 ,  73207  Plochingen  '), ['Musterstraße 12', '73207 Plochingen']);
  assert.deepEqual(t('Musterstraße 12\r\n73207 Plochingen'), ['Musterstraße 12', '73207 Plochingen']);
  assert.deepEqual(t('c/o Beispiel, Musterstraße 12, 73207 Plochingen'), ['c/o Beispiel', 'Musterstraße 12, 73207 Plochingen']);
  assert.deepEqual(t('Musterstraße 12,'), ['Musterstraße 12', '']);
  assert.deepEqual(t(undefined), ['', '']);
});

const klientFelder = (extra = {}) => ({
  [K.name]: 'Erika Mustermann', [K.anrede]: 'Frau', [K.anschrift]: 'Musterstraße 12, 73207 Plochingen',
  [K.nummer]: 'L00042', [K.pin]: 583921, [K.auftrag]: 'Senden', ...extra,
});
const mitarbeiterFelder = (extra = {}) => ({
  [M.name]: 'Max B.', [M.nameVoll]: 'Max Beispiel', [M.anrede]: 'Herr', [M.anschrift]: 'Beispielweg 3, 73207 Plochingen',
  [M.nummer]: 90042, [M.pin]: 274816, [M.aktiv]: true, [M.auftrag]: 'Senden', ...extra,
});

test('Angaben aus dem Datensatz: gelesen über die Feld-IDs; was fehlt, wird im Klartext gemeldet – nie mit PIN', () => {
  assert.deepEqual(zg.personAusFeldern('klient', klientFelder()), {
    person: { art: 'klient', anrede: 'Frau', name: 'Erika Mustermann', anschrift: 'Musterstraße 12, 73207 Plochingen', nummer: 'L00042' },
    pin: { pin: '583921' }, anschriftFehlt: false,
  });
  // Auswahl kommt je nach Abfrage auch als Objekt; „Name vollständig“ geht vor
  const k2 = zg.personAusFeldern('klient', klientFelder({ [K.anrede]: { name: 'Herr' }, [K.nameVoll]: 'Erik  Mustermann-Beispiel', [K.pin]: undefined, [K.anschrift]: 'Nur Straße 1' }));
  assert.equal(k2.person.anrede, 'Herr');
  assert.equal(k2.person.name, 'Erik Mustermann-Beispiel');
  assert.deepEqual(k2.pin, { leer: true });
  assert.equal(k2.anschriftFehlt, true);
  assert.equal(zg.personAusFeldern('klient', klientFelder({ [K.anrede]: 'Firma' })).person.anrede, '', 'unbekannte Anrede -> „Guten Tag“');

  assert.match(zg.personAusFeldern('klient', klientFelder({ [K.name]: '  ' })).fehler, /Name fehlt/);
  assert.match(zg.personAusFeldern('klient', klientFelder({ [K.nummer]: undefined })).fehler, /Kunden-Nr fehlt/);
  assert.match(zg.personAusFeldern('klient', klientFelder({ [K.nummer]: 'L00042 ' })).fehler, /Form „L“/);
  assert.match(zg.personAusFeldern('klient', klientFelder({ [K.pin]: 12.5 })).fehler, /PIN/);
  assert.match(zg.personAusFeldern('klient', {}).fehler, /Name fehlt/);
  assert.match(zg.personAusFeldern('klient', undefined).fehler, /Name fehlt/);

  assert.deepEqual(zg.personAusFeldern('mitarbeiter', mitarbeiterFelder()), {
    person: { art: 'mitarbeiter', anrede: 'Herr', name: 'Max Beispiel', anschrift: 'Beispielweg 3, 73207 Plochingen', nummer: '90042' },
    pin: { pin: '274816' }, anschriftFehlt: false,
  });
  assert.equal(zg.personAusFeldern('mitarbeiter', mitarbeiterFelder({ [M.nameVoll]: undefined })).person.name, 'Max B.', 'ohne vollen Namen gilt die Kurzform');
  assert.match(zg.personAusFeldern('mitarbeiter', mitarbeiterFelder({ [M.aktiv]: undefined })).fehler, /Haken „Aktiv“ fehlt/);
  assert.match(zg.personAusFeldern('mitarbeiter', mitarbeiterFelder({ [M.nummer]: { error: '#ERROR!' } })).fehler, /Mitarbeiter-ID/);
  assert.match(zg.personAusFeldern('mitarbeiter', mitarbeiterFelder({ [M.name]: '', [M.nameVoll]: '' })).fehler, /Name fehlt/);
  // Keine Meldung nennt eine PIN
  for (const meldung of [zg.personAusFeldern('klient', klientFelder({ [K.pin]: -583921 })).fehler, zg.personAusFeldern('mitarbeiter', mitarbeiterFelder({ [M.pin]: 'x274816' })).fehler]) {
    assert.ok(meldung);
    assert.equal(/583921|274816/.test(meldung), false);
  }
});

test('„Senden“ wird erkannt – nichts anderes löst einen Brief aus', () => {
  for (const ja of ['Senden', ' senden ', 'SENDEN', { name: 'Senden' }, ['Senden']]) assert.equal(zg.istSenden(ja), true);
  for (const nein of ['Gesendet', 'Fehler', '', undefined, null, 'Senden!', 'Nicht senden', { name: 'Gesendet' }, true, 1]) assert.equal(zg.istSenden(nein), false, String(nein));
});

test('Dateiname des Briefs: mit Anmelde-Nummer, ohne Namen der Person', () => {
  assert.equal(zg.briefDateiname('klient', 'L00042'), 'Zugangsbrief_Klient_L00042.pdf');
  assert.equal(zg.briefDateiname('mitarbeiter', '90042'), 'Zugangsbrief_Mitarbeiter_90042.pdf');
  assert.equal(zg.briefDateiname('klient', 'L00/../42'), 'Zugangsbrief_Klient_L0042.pdf');
});

// ================================================================================================
// B. Der Brief
// ================================================================================================
test('Klienten-Brief: jeder Text steht, wo er im bisherigen Brief steht – gleiche Worte, Umbrüche, Schrift, Größe, Farbe', async () => {
  const seite = inhalt(await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT));
  const ist = laeufe(seite);
  assert.equal(ist.length, BISHERIGER_BRIEF.length);
  ist.forEach((lauf, i) => {
    const soll = BISHERIGER_BRIEF[i];
    const name = `Text ${i + 1} „${soll[0]}“`;
    assert.deepEqual([lauf[0], lauf[3], lauf[4], lauf[5]], [soll[0], soll[3], soll[4], soll[5]], `${name}: Wortlaut, Größe, fett, Farbe`);
    nahe(lauf[1], soll[1], `${name}: x`, 0.001);   // ein Tausendstel Punkt = 0,00035 mm
    nahe(lauf[2], soll[2], `${name}: y`, 0.001);
  });
});

test('Klienten-Brief: Falzmarken, Linien, Logo, Kästen und QR-Code liegen wie im bisherigen Brief', async () => {
  const bytes = await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT);
  const seite = inhalt(bytes);
  assert.deepEqual(rund(linien(seite)), [
    { farbe: '0.73 0.73 0.73', staerke: 0.4, x1: 11.34, y1: 544.25, x2: 25.51, y2: 544.25 },   // Falzmarke oben
    { farbe: '0.73 0.73 0.73', staerke: 0.4, x1: 11.34, y1: 246.61, x2: 25.51, y2: 246.61 },   // Falzmarke unten
    { farbe: '0.73 0.73 0.73', staerke: 0.4, x1: 11.34, y1: 420.94, x2: 22.68, y2: 420.94 },   // Lochmarke
    { farbe: '0.86 0.81 0.74', staerke: 1.2, x1: 70.87, y1: 756.85, x2: 538.58, y2: 756.85 },  // Linie unter dem Briefkopf
    { farbe: '0.8 0.8 0.8', staerke: 0.3, x1: 70.87, y1: 695.91, x2: 274.96, y2: 695.91 },     // Linie im Anschriftfeld
  ]);
  assert.deepEqual(rund(bilder(seite)), [{ x: 70.87, y: 761.1, b: 140.73, h: 35.43 }], 'Logo: 12,5 mm hoch, Seitenverhältnis erhalten');
  nahe(140.72946 / 35.43307, BRIEFLOGO_BREITE / BRIEFLOGO_HOEHE, 'Seitenverhältnis des Logos', 1e-4);
  assert.deepEqual(rund(kaesten(seite)), [
    { fuellung: '0.98 0.97 0.96', rand: '0.86 0.81 0.74', staerke: 0.8, x: 70.87, y: 346.54, b: 467.72, h: 68.03, radius: 8.5, boegen: 4, bogen: 0.45 },  // Zugangsdaten
    { fuellung: '1 1 1', rand: '0.86 0.81 0.74', staerke: 0.8, x: 68.03, y: 221.81, b: 96.38, h: 96.38, radius: 5.67, boegen: 4, bogen: 0.45 },          // Rahmen um den QR-Code
  ]);
  for (const k of kaesten(seite)) nahe(k.bogen, 0.4472, 'Rundung der Ecken wie im bisherigen Brief', 1e-6);
  // QR-Code: 30 mm samt hellem Rand, 213 Streifen wie im bisherigen Brief, jeder im weißen Kasten
  const streifen = qrRechtecke(seite);
  assert.equal(streifen.length, 213);
  nahe(zb.QR_GROESSE, 85.03937, 'QR-Code 30 mm', 1e-4);
  for (const s of streifen) {
    assert.ok(s.x >= QR_ORT.x0 + 4 * (zb.QR_GROESSE / 37) - 1e-6 && s.x + s.b <= QR_ORT.x0 + 33 * (zb.QR_GROESSE / 37) + 1e-6, 'heller Rand links und rechts');
    assert.ok(s.y >= QR_ORT.yUnten + 4 * (zb.QR_GROESSE / 37) - 1e-6 && s.y + s.h <= QR_ORT.yUnten + 33 * (zb.QR_GROESSE / 37) + 1e-6, 'heller Rand oben und unten');
  }
  // Eine Seite A4, Maße wie bisher; nur die zwei Standardschriften
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  const { width, height } = pdf.getPage(0).getSize();
  nahe(width, 595.2756, 'Seitenbreite', 1e-3);
  nahe(height, 841.8898, 'Seitenhöhe', 1e-3);
  const schriftNamen = new Set([...seite.matchAll(/\/(Helvetica(?:-Bold)?)-\d+ /g)].map((m) => m[1]));
  assert.deepEqual([...schriftNamen].sort(), ['Helvetica', 'Helvetica-Bold']);
});

test('QR-Code: Feld für Feld das unabhängig erzeugte Muster – für die Adresse im Brief und für die künftige', () => {
  for (const adresse of zb.GEPRUEFTE_ADRESSEN) {
    const raster = zb.qrRaster(adresse);
    assert.equal(raster.length, 29 + 2 * zb.QR_RAND, `${adresse}: 29 Felder + heller Rand`);
    const innen = raster.slice(zb.QR_RAND, -zb.QR_RAND).map((z) => z.slice(zb.QR_RAND, -zb.QR_RAND));
    assert.deepEqual(innen, musterRaster(adresse), `${adresse}: Muster wie im bisherigen Brief-Lauf`);
    // heller Rand ringsum (4 Felder – ohne ihn lesen manche Kameras den Code nicht)
    raster.forEach((z, r) => z.forEach((dunkel, c) => {
      const imRand = r < zb.QR_RAND || c < zb.QR_RAND || r >= raster.length - zb.QR_RAND || c >= raster.length - zb.QR_RAND;
      if (imRand) assert.equal(dunkel, false, 'Rand ist hell');
    }));
    assert.equal(qrLesen(raster), adresse, 'lässt sich lesen und ergibt genau die Adresse');
  }
  assert.equal(zb.QR_RAND, 4);
  assert.deepEqual(Object.keys(QR_MUSTER), zb.GEPRUEFTE_ADRESSEN);
  // Die Adresse im Brief ist eine der geprüften – eine andere braucht erst ein geprüftes Muster
  assert.ok(zb.GEPRUEFTE_ADRESSEN.includes(zb.APP_URL), 'APP_URL ist eine geprüfte Adresse');
  assert.match(zb.APP_URL, /^https:\/\/[a-z0-9.-]+$/);
  // Streifen: jede dunkle Folge einer Zeile genau einmal
  const streifen = zb.qrStreifen([[true, true, false, true], [false, false, false, false], [false, true, true, true]]);
  assert.deepEqual(streifen, [{ zeile: 0, spalte: 0, anzahl: 2 }, { zeile: 0, spalte: 3, anzahl: 1 }, { zeile: 2, spalte: 1, anzahl: 3 }]);
});

test('QR-Code im fertigen PDF: aus den gezeichneten Streifen zurückgelesen ergibt er die Adresse der App – in beiden Briefen', async () => {
  for (const brief of [MUSTER_KLIENT, MUSTER_MITARBEITER]) {
    const seite = inhalt(await zb.erstelleZugangsbriefPdf(brief));
    const kasten = kaesten(seite)[1];
    const ort = { ...QR_ORT, yUnten: kasten.y + 2 * zb.MM }; // der Code sitzt 2 mm im weißen Kasten
    nahe(kasten.x + 2 * zb.MM, QR_ORT.x0, 'QR-Code 2 mm vom Rahmen', 0.01);
    const raster = rasterAusPdf(seite, ort);
    assert.deepEqual(raster, zb.qrRaster(zb.APP_URL), 'gezeichnet ist genau das Muster');
    assert.equal(qrLesen(raster), zb.APP_URL);
    // gelesen wird auch grob gerastert (3 Bildpunkte je Feld, wie ein kleines Kamerabild)
    assert.equal(qrLesen(raster, 3), zb.APP_URL);
    // die Adresse zum Eintippen daneben ist dieselbe
    assert.ok(laeufe(seite).some((l) => l[0] === zb.APP_URL.replace('https://', '') && l[4] === 1));
  }
  // andere (geprüfte) Adresse: QR-Code und Text wechseln gemeinsam
  const seite = inhalt(await zb.erstelleZugangsbriefPdf({ ...MUSTER_KLIENT, adresse: 'https://app.wunschlos-pflege.de' }));
  assert.equal(qrLesen(rasterAusPdf(seite, QR_ORT)), 'https://app.wunschlos-pflege.de');
  assert.ok(laeufe(seite).some((l) => l[0] === 'app.wunschlos-pflege.de'));
  assert.equal(laeufe(seite).some((l) => l[0].includes('vercel')), false);
});

test('Mitarbeiter-Brief: gleicher Aufbau, eigene Texte – Mitarbeiter-ID, „Ich bin Mitarbeiter“, Hinweis fürs iPhone', async () => {
  const bytes = await zb.erstelleZugangsbriefPdf(MUSTER_MITARBEITER);
  const seite = inhalt(bytes);
  const ist = laeufe(seite);
  const text = ist.map((l) => l[0]).join('|');
  const klient = laeufe(inhalt(await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT)));
  // Briefkopf, Absenderzeile, Datum: dieselben Texte an denselben Stellen
  for (const i of [0, 1, 2]) assert.deepEqual(ist[i], klient[i]);
  assert.deepEqual(rund(ist.slice(3, 7)), [
    ['Herrn', 70.87, 680.31, 11, 0, 'T'], ['Max Beispiel', 70.87, 665.57, 11, 0, 'T'],
    ['Beispielweg 3', 70.87, 650.83, 11, 0, 'T'], ['73207 Plochingen', 70.87, 636.09, 11, 0, 'T'],
  ]);
  assert.deepEqual(ist[7], klient[7], 'Datum');
  assert.deepEqual(rund(ist[8]), ['Ihr persönlicher Zugang zur Wunschlos Mitarbeiter-App', 70.87, 558.43, 12, 1, 'T']);
  assert.deepEqual(rund(ist[9]), ['Sehr geehrter Herr Beispiel,', 70.87, 522.41, 10.5, 0, 'T']);
  // Zugangsdaten: „Mitarbeiter-ID:“ und die Ziffern einzeln mit 6,2 mm Abstand, PIN ab der Kastenmitte
  const label = ist.find((l) => l[0] === 'Mitarbeiter-ID:');
  assert.ok(label && r2(label[1]) === 87.87 && label[3] === 11);
  const ziffern = ist.filter((l) => l[3] === 16);
  assert.equal(ziffern.map((l) => l[0]).join(''), '90042274816');
  assert.deepEqual(ziffern.map((l) => r2(l[1])), [87.87, 105.45, 123.02, 140.6, 158.17, 310.39, 327.97, 345.54, 363.12, 380.69, 398.27]);
  assert.equal(new Set(ziffern.map((l) => l[2])).size, 1, 'alle auf einer Grundlinie');
  assert.ok(ziffern.every((l) => l[4] === 1));
  // Texte
  for (const erwartet of ['So richten Sie die App auf Ihrem Handy ein:', '„Ich bin Mitarbeiter“', 'Mitarbeiter-ID und PIN anmelden.', 'auf dem iPhone kommen Mitteilungen nur so an.', 'Schweigepflicht', '+49 (0)7153 4064165', 'Anlage: Schritt-für-Schritt-Anleitung zur Installation', 'Mit freundlichen Grüßen']) {
    assert.ok(text.includes(erwartet), `enthält „${erwartet}“`);
  }
  for (const fremd of ['Kunden-Nr', 'Klienten-Portal', 'das L ist vorgegeben', 'Angehörigen', 'Papierform']) {
    assert.equal(text.includes(fremd), false, `kein Text aus dem Klienten-Brief: „${fremd}“`);
  }
  // Linien, Logo und beide Kästen wie im Klienten-Brief (Kästen an ihrer Stelle im Textfluss)
  const klientSeite = inhalt(await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT));
  assert.deepEqual(linien(seite), linien(klientSeite));
  assert.deepEqual(bilder(seite), bilder(klientSeite));
  const [daten, qr] = kaesten(seite);
  assert.deepEqual(rund([daten.x, daten.b, daten.h, daten.radius, qr.x, qr.b, qr.h, qr.radius]), [70.87, 467.72, 68.03, 8.5, 68.03, 96.38, 96.38, 5.67]);
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  // Der Brief hat die Abstände des bisherigen Briefs (nichts gestaucht) und endet über der Fußzeile
  const ctx = { ...S, qr: zb.qrRaster(), seite: null };
  assert.equal(zb.luftFaktorFuer(ctx, { ...MUSTER_MITARBEITER, adresse: zb.APP_URL }), 1);
  assert.equal(zb.luftFaktorFuer(ctx, { ...MUSTER_KLIENT, adresse: zb.APP_URL }), 1);
});

// Alle Texte liegen zwischen den Rändern und über der Fußzeile; die Fußzeile steht an ihrem Platz
function pruefeRaender(seite, name) {
  const alle = laeufe(seite);
  const fuss = alle[alle.length - 1];
  assert.match(fuss[0], /^Verantwortlich für die Datenverarbeitung/, `${name}: Fußzeile steht zuletzt`);
  assert.deepEqual(rund(fuss.slice(1)), [70.87, 29.85, 7, 0, 'H']);
  const rechts = zb.SEITE.breite - zb.RAND_RECHTS;
  for (const lauf of alle) {
    assert.ok(lauf[1] >= zb.RAND_LINKS - 0.01, `${name}: „${lauf[0]}“ beginnt nicht vor dem linken Rand`);
    assert.ok(lauf[1] + breiteVon(lauf) <= rechts + 0.01, `${name}: „${lauf[0]}“ endet am rechten Rand (${(lauf[1] + breiteVon(lauf)).toFixed(2)} > ${rechts.toFixed(2)})`);
  }
  const tiefste = Math.min(...alle.slice(0, -1).map((l) => l[2]));
  assert.ok(tiefste >= 15 * zb.MM, `${name}: der Brieftext endet über der Fußzeile (${tiefste.toFixed(2)})`);
  // Zeilen eines Absatzes überdecken sich nicht: gleiche Grundlinie nur bei Texten nebeneinander
  const nachZeile = new Map();
  for (const lauf of alle) { const k = lauf[2]; if (!nachZeile.has(k)) nachZeile.set(k, []); nachZeile.get(k).push(lauf); }
  for (const zeile of nachZeile.values()) {
    zeile.sort((a, b) => a[1] - b[1]);
    for (let i = 1; i < zeile.length; i += 1) assert.ok(zeile[i][1] >= zeile[i - 1][1] + breiteVon(zeile[i - 1]) - 0.01, `${name}: „${zeile[i - 1][0]}“ und „${zeile[i][0]}“ überdecken sich nicht`);
  }
  return alle;
}

test('Ränder: in beiden Briefen ragt kein Text über den Rand oder in die Fußzeile', async () => {
  pruefeRaender(inhalt(await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT)), 'Klient');
  pruefeRaender(inhalt(await zb.erstelleZugangsbriefPdf(MUSTER_MITARBEITER)), 'Mitarbeiter');
});

test('Ungewöhnliche Angaben verhindern nie einen Brief: sehr lange Namen, fehlende Anschrift, fremde Schriftzeichen, kurze und lange PIN', async () => {
  const lang = 'Wilhelmine Auguste Friederike Charlotte Henriette von Beispielhausen-Musterstadt-Probeheim zu Vorlagenburg-Testenfels';
  const faelle = {
    'sehr langer Name': { ...MUSTER_KLIENT, anrede: '', name: lang, anschrift: 'Straße der sehr langen Beispielnamen mit Hausnummer 123 a, 73207 Plochingen am Neckar bei Esslingen' },
    'ohne Anschrift und Anrede': { ...MUSTER_KLIENT, anrede: '', anschrift: '' },
    'fremde Schriftzeichen': { ...MUSTER_MITARBEITER, name: 'Zbigniew Łukasiński-Yılmaz Őrsi 😀', anschrift: 'Ulica Świętokrzyska 7\n00-001 Warszawa' },
    'ein einziges überlanges Wort': { ...MUSTER_KLIENT, anrede: '', name: 'A'.repeat(140) },
    'kurze PIN, lange Kunden-Nr': { ...MUSTER_KLIENT, pin: '1234', nummer: 'L0000000042' },
    'längste PIN': { ...MUSTER_MITARBEITER, pin: '999999999999', nummer: '9000000042' },
  };
  for (const [name, brief] of Object.entries(faelle)) {
    const bytes = await zb.erstelleZugangsbriefPdf(brief);
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1, `${name}: eine Seite`);
    const seite = inhalt(bytes);
    const alle = pruefeRaender(seite, name);
    assert.equal(qrLesen(rasterAusPdf(seite, { ...QR_ORT, yUnten: kaesten(seite)[1].y + 2 * zb.MM })), zb.APP_URL, `${name}: QR-Code lesbar`);
    // Anmelde-Nummer und PIN stehen vollständig im Kasten, die Nummer links der PIN
    const kasten = kaesten(seite)[0];
    const ziffern = alle.filter((l) => l[3] === 16);
    assert.equal(ziffern.map((l) => l[0]).join(''), `${brief.nummer}${brief.pin}`, `${name}: Nummer und PIN vollständig`);
    for (const z of ziffern) assert.ok(z[1] >= kasten.x && z[1] + breiteVon(z) <= kasten.x + kasten.b - 6 * zb.MM + 0.01 && z[2] > kasten.y && z[2] < kasten.y + kasten.h, `${name}: Ziffer im Kasten`);
    const letzteDerNummer = ziffern[brief.nummer.length - 1];
    assert.ok(letzteDerNummer[1] + breiteVon(letzteDerNummer) < ziffern[brief.nummer.length][1] - 5, `${name}: Abstand zwischen Nummer und PIN`);
  }
  // Der sehr lange Name: Anrede über zwei Zeilen, die Abstände schrumpfen gerade so weit wie nötig
  const ctx = { ...S, qr: zb.qrRaster(), seite: null };
  const faktor = zb.luftFaktorFuer(ctx, { ...faelle['sehr langer Name'], adresse: zb.APP_URL });
  assert.ok(faktor < 1 && faktor > 0.5, `Abstände gestaucht: ${faktor}`);
  const langeSeite = laeufe(inhalt(await zb.erstelleZugangsbriefPdf(faelle['sehr langer Name'])));
  assert.ok(langeSeite.some((l) => l[0].startsWith('Guten Tag Wilhelmine')));
  const letzteGrundlinie = Math.min(...langeSeite.slice(0, -1).map((l) => l[2]));
  nahe(letzteGrundlinie, 15 * zb.MM + 6, 'die letzte Zeile sitzt genau an der Grenze', 0.001);
  assert.ok(letzteGrundlinie - 6 >= 15 * zb.MM - 1e-9, 'und nie darunter (Unterkante 15 mm über dem Blattrand)');
  // Anschriftfeld: überlange Zeilen werden kleiner gesetzt, bis sie ins Fenster passen (80 mm) – nie
  // kleiner als 7 pt; reicht das nicht, endet die Zeile mit „…“
  const adresszeilen = langeSeite.filter((l) => l[2] <= 680.32 && l[2] >= 636 && Math.abs(l[1] - zb.RAND_LINKS) < 0.01);
  assert.equal(adresszeilen.length, 3);
  for (const z of adresszeilen) { assert.ok(z[3] <= 11 && z[3] >= 7); assert.ok(breiteVon(z) <= zb.FENSTER_BREITE + 0.01); }
  assert.deepEqual(adresszeilen.map((z) => z[3] < 11), [true, true, false], 'Name und Straße verkleinert, der Ort passt in voller Größe');
  assert.deepEqual(zb.fensterZeile('Erika Mustermann', S.normal), { text: 'Erika Mustermann', size: 11 });
  const etwasLang = zb.fensterZeile('Straße der sehr langen Beispielnamen mit Hausnummer 123 a', S.normal);
  assert.ok(etwasLang.size < 11 && etwasLang.size > 7 && !etwasLang.text.includes('…'), 'passt verkleinert vollständig');
  nahe(druckbreite(etwasLang.text, S.normal, etwasLang.size), zb.FENSTER_BREITE, 'füllt das Fenster genau', 1e-6);
  nahe(zb.FENSTER_BREITE, 80 * 72 / 25.4, 'Fenster: 80 mm nutzbar', 1e-9);
  // passt erst bei 6 pt -> bleibt bei 7 pt und wird gekürzt
  const sechs = 'Beispielweg '.repeat(7).trim();
  nahe(11 * zb.FENSTER_BREITE / druckbreite(sechs, S.normal, 11), 6, 'Probezeile passt bei etwa 6 pt', 0.9);
  const gekuerzt = zb.fensterZeile(sechs, S.normal);
  assert.equal(gekuerzt.size, 7);
  assert.ok(gekuerzt.text.endsWith('…') && gekuerzt.text.length < sechs.length);
  const sehrLang = zb.fensterZeile(lang, S.normal);
  assert.equal(sehrLang.size, 7);
  assert.match(sehrLang.text, /^Wilhelmine Auguste Friederike .+…$/);
  assert.ok(druckbreite(sehrLang.text, S.normal, 7) <= zb.FENSTER_BREITE);
  assert.ok(druckbreite(`${sehrLang.text.slice(0, -1)}${lang[sehrLang.text.length - 1]}…`, S.normal, 7) > zb.FENSTER_BREITE - 4, 'gekürzt wird erst am Rand des Fensters');
  // Fremde Schriftzeichen: auf Grundbuchstaben zurückgeführt, nichts fehlt
  const fremd = laeufe(inhalt(await zb.erstelleZugangsbriefPdf(faelle['fremde Schriftzeichen']))).map((l) => l[0]);
  assert.ok(fremd.includes('Zbigniew Lukasinski-Yilmaz Orsi ?'));
  assert.ok(fremd.includes('Ulica Swietokrzyska 7') && fremd.includes('00-001 Warszawa'));
  assert.ok(fremd.includes('Guten Tag Zbigniew Lukasinski-Yilmaz Orsi ?,') || fremd.includes('Sehr geehrter Herr ?,'));
  await assert.rejects(() => zb.erstelleZugangsbriefPdf({ ...MUSTER_KLIENT, art: 'gast' }), /unbekannte Art/);
});

test('Unter QR-Code und Schritten: der nächste Block beginnt unter dem tieferen von beiden', async () => {
  // Bisheriger Brief: die Schritte reichen tiefer als der QR-Kasten
  const normal = laeufe(inhalt(await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT)));
  const hinweisY = (liste) => liste.find((l) => l[0] === 'Wichtig:')[2];
  const adresseY = (liste) => liste.find((l) => l[0] === 'Adresse zum Eintippen: ')[2];
  nahe(hinweisY(normal), adresseY(normal) - 6 - 4 * zb.MM - 9.5, 'Hinweis 4 mm unter der Adresszeile');
  // Mit nur einem kurzen Schritt reicht der QR-Kasten tiefer – der Hinweis darf nicht in den Kasten rutschen
  const original = zb.BRIEFTEXTE.klient.schritte;
  zb.BRIEFTEXTE.klient.schritte = ['<b>1.</b>  QR-Code scannen.'];
  try {
    const seite = inhalt(await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT));
    const kurz = laeufe(seite);
    const kasten = kaesten(seite)[1];
    assert.ok(adresseY(kurz) > kasten.y + 40, 'die Adresszeile steht jetzt weit über der Unterkante des Kastens');
    nahe(hinweisY(kurz), kasten.y - 4 * zb.MM - 9.5, 'Hinweis 4 mm unter dem QR-Kasten');
  } finally { zb.BRIEFTEXTE.klient.schritte = original; }
  assert.equal(zb.BRIEFTEXTE.klient.schritte.length, 3);
});

test('Absätze: Wörter füllen die Zeile; fett und normal bleiben ein Wort, wenn kein Leerzeichen dazwischen steht', () => {
  const w = (t, fett = false) => druckbreite(t, fett ? S.fett : S.normal, 10);
  const zeilen = (markup, breite) => zb.umbrechen(markup, breite, 10, S).map((z) => z.map((l) => [l.text, l.fett]));
  assert.deepEqual(zb.stuecke('a <b>b</b> c'), [{ text: 'a ', fett: false }, { text: 'b', fett: true }, { text: ' c', fett: false }]);
  assert.deepEqual(zb.stuecke([{ text: '<b>bleibt</b>', fett: false }]), [{ text: '<b>bleibt</b>', fett: false }], 'Angaben aus dem Datensatz werden nie als Auszeichnung gelesen');
  // passt genau -> eine Zeile; ein Hauch schmaler -> zwei
  const genau = w('eins zwei drei');
  assert.deepEqual(zeilen('eins zwei drei', genau), [[['eins zwei drei', false]]]);
  assert.deepEqual(zeilen('eins zwei drei', genau - 0.001), [[['eins zwei', false]], [['drei', false]]]);
  // mehrere Leerzeichen zählen wie eines; am Zeilenanfang steht keines
  assert.deepEqual(zeilen('<b>1.</b>  eins   zwei', 1000), [[['1.', true], [' eins zwei', false]]]);
  // „kostenlos“ fett + „;“ normal ist EIN Wort und wird nie getrennt
  const enge = w('ist ') + w('kostenlos', true) + w(';') - 0.001;
  assert.deepEqual(zeilen('ist <b>kostenlos</b>; auf', enge), [[['ist', false]], [['kostenlos', true], [';', false]], [['auf', false]]]);
  assert.deepEqual(zeilen('ist <b>kostenlos</b>; auf', 1000), [[['ist ', false], ['kostenlos', true], ['; auf', false]]]);
  // überbreites Wort wird geteilt, jede Zeile passt
  const geteilt = zb.umbrechen('x '.concat('M'.repeat(40)), 100, 10, S);
  assert.ok(geteilt.length >= 4);
  for (const z of geteilt) assert.ok(z.reduce((s, l) => s + l.breite, 0) <= 100 + 1e-9);
  assert.equal(geteilt.flat().map((l) => l.text).join('').replace(/ /g, ''), `x${'M'.repeat(40)}`, 'kein Zeichen geht verloren');
  assert.deepEqual(zeilen('', 100), []);
  assert.deepEqual(zeilen('   ', 100), []);
});

test('Briefdatei: keine Angaben zur Person in den Dokument-Eigenschaften; das Logo ist die Datei des bisherigen Briefs', async () => {
  const pdf = await PDFDocument.load(await zb.erstelleZugangsbriefPdf(MUSTER_KLIENT));
  assert.equal(pdf.getTitle(), 'Zugangsbrief Wunschlos Pflege');
  assert.equal(pdf.getAuthor(), 'Wunschlos Pflege');
  for (const eigenschaft of [pdf.getTitle(), pdf.getAuthor(), pdf.getSubject(), pdf.getCreator(), pdf.getProducer(), (pdf.getKeywords() || '')]) {
    assert.equal(/Mustermann|L00042|583921|Musterstraße/.test(String(eigenschaft || '')), false);
  }
  const logo = Buffer.from(BRIEFLOGO_B64, 'base64');
  assert.equal(logo.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG');
  assert.deepEqual([logo.readUInt32BE(16), logo.readUInt32BE(20)], [BRIEFLOGO_BREITE, BRIEFLOGO_HOEHE]);
  assert.deepEqual([BRIEFLOGO_BREITE, BRIEFLOGO_HOEHE], [842, 212]);
});

// ================================================================================================
// C. Endpoint /api/zugangsbrief
// ================================================================================================
const REC = 'recZugangTest00001';
const FREMD = 'recZugangTest00002';
const SECRET = process.env.STUNDENZETTEL_SECRET;
const hook = (body, headers = { 'x-hook-secret': SECRET }, method = 'POST') => ({ method, headers, body, query: {} });
const PATIENTEN = 'tbl5uUUSgC9p10BHQ';
const PERSONAL = 'tbl3pMfhOLYPsQ5jF';

// felder: Datensatz (Schlüssel = Feld-IDs) · treffer: Antwort der Kunden-Nr-Suche · je Schritt eine eigene Antwort möglich.
// Die Attrappe merkt sich, was geschrieben wird: Beim nächsten Lesen steht es im Datensatz (leere Werte fehlen, wie bei Airtable).
function welt({ felder: start = klientFelder(), treffer = [{ id: REC, fields: { Kunden_Nr: 'L00042' } }], lesen, suchen, schreiben, hochladen } = {}) {
  const log = { ablauf: [], zeiten: [], lesen: [], suche: [], patches: [], upload: null };
  const felder = { ...start };
  log.felder = felder;
  const merke = (fields) => {
    for (const [k, v] of Object.entries(fields)) {
      if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete felder[k]; else felder[k] = v;
    }
  };
  log.protokoll = airtableAttrappe(async (a) => {
    log.zeiten.push(Date.now());
    if (a.host === 'content.airtable.com') {
      log.ablauf.push('hochladen');
      log.upload = { pfad: a.url.pathname, kopf: a, body: a.body };
      return hochladen ? hochladen(a) : antwort(200, { id: REC, fields: {} });
    }
    assert.equal(a.host, 'api.airtable.com');
    const istDatensatz = a.url.pathname.endsWith(`/${REC}`);
    if (a.methode === 'GET' && istDatensatz) {
      log.ablauf.push('lesen'); log.lesen.push(a);
      return lesen ? lesen(a, log.lesen.length) : antwort(200, { id: REC, fields: { ...felder } });
    }
    if (a.methode === 'GET') {
      log.ablauf.push('suchen'); log.suche.push(a);
      return suchen ? suchen(a) : antwort(200, { records: treffer });
    }
    if (a.methode === 'PATCH' && istDatensatz) {
      log.ablauf.push(`schreiben:${Object.keys(a.body.fields).join('+')}`); log.patches.push(a.body);
      if (schreiben) return schreiben(a, log.patches.length, merke);
      merke(a.body.fields);
      return antwort(200, { id: REC, fields: {} });
    }
    return antwort(404, {});
  });
  return log;
}
// Führt den Endpoint aus und sammelt alles, was er in ein Log schreibt
async function rufe(body, optionen) {
  const log = welt(optionen);
  const res = antwortObjekt();
  const original = { error: console.error, warn: console.warn, log: console.log, info: console.info };
  log.konsole = [];
  for (const k of Object.keys(original)) console[k] = (...a) => log.konsole.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  try { await handler(hook(body), res); } finally { Object.assign(console, original); }
  return { log, res };
}
const briefText = (log) => pdfTexte(Buffer.from(log.upload.body.file, 'base64'));
const GEHEIM = /583921|274816|Mustermann|Beispiel|Musterstraße|Beispielweg|Plochingen/;

test('Endpoint: nur POST, nur mit dem Hook-Schlüssel, nur mit gültiger ID und Art – sonst kein Zugriff auf Airtable', async () => {
  const versuche = [
    [hook({ recordId: REC, art: 'klient' }, undefined, 'GET'), 405],
    [hook({ recordId: REC, art: 'klient' }, {}), 401],
    [hook({ recordId: REC, art: 'klient' }, { 'x-hook-secret': 'falsch' }), 401],
    [hook({ recordId: REC, art: 'klient' }, { 'x-hook-secret': `${SECRET}x` }), 401],
    [hook({ recordId: REC, art: 'klient' }, { 'x-hook-secret': 'ä'.repeat(SECRET.length) }), 401],
    [hook({ recordId: REC, art: 'klient' }, { authorization: `Bearer ${SECRET}` }), 401],
    [hook({ recordId: 'kein-datensatz', art: 'klient' }), 400],
    [hook({ recordId: `${REC}/../x`, art: 'klient' }), 400],
    [hook({ art: 'klient' }), 400],
    [hook({ recordId: REC }), 400],
    [hook({ recordId: REC, art: 'Klient' }), 400],
    [hook({ recordId: REC, art: 'constructor' }), 400],
    [hook({ recordId: REC, art: '__proto__' }), 400],
    [hook(undefined), 400],
  ];
  for (const [req, status] of versuche) {
    const log = welt();
    const res = antwortObjekt();
    await handler(req, res);
    assert.equal(res.statusCode, status, JSON.stringify(req.body));
    assert.equal(log.protokoll.aufrufe.length, 0, 'kein Airtable-Zugriff');
    assert.equal(GEHEIM.test(JSON.stringify(res.body)), false);
  }
});

test('Hook-Schlüssel: gleiche Regel wie beim Wochendienstplan; ein Header mit Sonderzeichen wird abgelehnt statt zu stören', () => {
  const kopf = (wert) => ({ headers: wert === undefined ? {} : { 'x-hook-secret': wert } });
  for (const wert of [SECRET, `${SECRET}x`, SECRET.slice(1), 'zu-kurz', '', undefined, SECRET.toUpperCase()]) {
    assert.equal(hookErlaubt(kopf(wert)), hookErlaubtWoche(kopf(wert)), String(wert));
  }
  assert.equal(hookErlaubt(kopf(SECRET)), true);
  assert.equal(hookErlaubt({ headers: { 'X-Hook-Secret': SECRET } }), true);
  assert.equal(hookErlaubt(kopf('ä'.repeat(SECRET.length))), false);
  assert.equal(hookErlaubt(kopf([SECRET])), true, 'doppelt gesendeter Header: der erste Wert zählt');
  assert.equal(hookErlaubt({}), false);
  assert.equal(hookErlaubt(undefined), false);
  const vorher = process.env.STUNDENZETTEL_SECRET;
  try {
    process.env.STUNDENZETTEL_SECRET = 'kurz';
    assert.equal(hookErlaubt(kopf('kurz')), false, 'zu kurzer Schlüssel in Vercel: nie offen');
    delete process.env.STUNDENZETTEL_SECRET;
    assert.equal(hookErlaubt(kopf('')), false);
  } finally { process.env.STUNDENZETTEL_SECRET = vorher; }
});

test('Endpoint Klient mit vorhandener PIN: lesen -> Kunden-Nr prüfen -> Brief ablegen -> „Wird gesendet“; die PIN bleibt unangetastet', async () => {
  const vorher = Date.now();
  const { log, res } = await rufe({ recordId: REC, art: 'klient' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { status: 'success' }, 'nur Status, keine Daten');
  assert.deepEqual(log.ablauf, ['lesen', 'suchen', 'hochladen', `schreiben:${K.auftrag}+${K.stand}`]);
  assert.equal(log.protokoll.maxGleichzeitig, 1, 'nie zwei Anfragen gleichzeitig');
  // gelesen über Feld-IDs
  assert.equal(log.lesen[0].url.pathname, `/v0/appI0GYyx7yq85YLH/${PATIENTEN}/${REC}`);
  assert.equal(log.lesen[0].url.searchParams.get('returnFieldsByFieldId'), 'true');
  // gesucht wird, was die Anmeldung sucht
  assert.equal(log.suche[0].tabelle, PATIENTEN);
  assert.equal(log.suche[0].formel, "OR({Kunden_Nr}='L00042')");
  assert.equal(log.suche[0].url.searchParams.get('maxRecords'), '3');
  assert.deepEqual(log.suche[0].url.searchParams.getAll('fields[]'), ['Kunden_Nr']);
  // geschrieben wird ein einziges Mal, NACH dem Ablegen: Spalte „Wird gesendet“ + Stand – keine PIN, kein Anhang
  assert.equal(log.patches.length, 1);
  assert.deepEqual(Object.keys(log.patches[0]), ['fields'], 'kein typecast: es entsteht nie eine neue Auswahl');
  assert.deepEqual(Object.keys(log.patches[0].fields), [K.auftrag, K.stand]);
  assert.equal(log.patches[0].fields[K.auftrag], 'Wird gesendet', 'darauf wartet die Versand-Automation');
  assert.match(log.patches[0].fields[K.stand], /^Brief erstellt \(\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr\) – die E-Mail an das Büro folgt in wenigen Sekunden\.$/);
  // abgelegt im internen Feld (über die Feld-ID), Dateiname ohne Namen
  assert.equal(log.upload.pfad, `/v0/appI0GYyx7yq85YLH/${REC}/${K.pdf}/uploadAttachment`);
  assert.equal(log.upload.body.contentType, 'application/pdf');
  assert.equal(log.upload.body.filename, 'Zugangsbrief_Klient_L00042.pdf');
  const texte = briefText(log);
  for (const erwartet of ['Sehr geehrte Frau Mustermann,', 'Erika Mustermann', 'Musterstraße 12', '73207 Plochingen', 'Kunden-Nr:']) assert.ok(texte.includes(erwartet), erwartet);
  // Datum von heute in deutscher Zeit (läuft der Test genau über Mitternacht, gilt der Tag vor oder nach dem Aufruf)
  assert.ok([vorher, Date.now()].some((t) => texte.includes(`Plochingen, ${briefDatum(t)}`)), 'Briefdatum');
  assert.equal(texte.filter((t) => /^[0-9L]$/.test(t)).join(''), 'L00042583921', 'Kunden-Nr und die vorhandene PIN');
  // nichts zur Person in Antwort oder Log
  assert.deepEqual(log.konsole, []);
});

test('Endpoint Klient ohne PIN: neue PIN wird gespeichert, BEVOR der Brief entsteht – und der Brief zeigt genau die gespeicherte', async () => {
  const { log, res } = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.pin]: undefined }) });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { status: 'success' });
  // nach dem Speichern wird der Datensatz noch einmal gelesen
  assert.deepEqual(log.ablauf, ['lesen', 'suchen', `schreiben:${K.pin}`, 'lesen', 'hochladen', `schreiben:${K.auftrag}+${K.stand}`]);
  assert.equal(log.lesen[1].url.searchParams.get('returnFieldsByFieldId'), 'true');
  const pin = log.patches[0].fields[K.pin];
  assert.equal(typeof pin, 'number', 'Login_Code ist ein Zahlenfeld');
  assert.match(String(pin), /^[1-9]\d{5}$/);
  assert.deepEqual(Object.keys(log.patches[0].fields), [K.pin], 'die PIN allein – kein anderes Feld');
  assert.equal(log.felder[K.pin], pin, 'steht im Datensatz');
  assert.equal(briefText(log).filter((t) => /^[0-9L]$/.test(t)).join(''), `L00042${pin}`);
  assert.equal(JSON.stringify(res.body).includes(String(pin)), false);
  assert.equal(log.patches[1].fields[K.stand].includes(String(pin)), false, 'der Stand nennt die PIN nicht');
  assert.deepEqual(log.konsole, []);
  // Zwei Briefe für zwei Klienten ohne PIN bekommen verschiedene PINs (gewürfelt, nicht abgeleitet)
  const zweite = (await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.pin]: 0 }) })).log.patches[0].fields[K.pin];
  const dritte = (await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.pin]: null }) })).log.patches[0].fields[K.pin];
  assert.ok(new Set([pin, zweite, dritte]).size >= 2);
});

test('Endpoint: der Brief zeigt, was nach dem Speichern wirklich im Feld steht – auch wenn dort inzwischen eine andere PIN steht', async () => {
  // Zwischen Speichern und Zurücklesen hat jemand anderes eine PIN eingetragen (z. B. das Büro von Hand):
  // Im Brief steht die gespeicherte PIN, nicht die eben gewürfelte.
  const schreiben = (a, nr, merke) => { merke(a.body.fields[K.pin] ? { [K.pin]: 493817 } : a.body.fields); return antwort(200, { id: REC, fields: {} }); };
  const { log, res } = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.pin]: undefined }), schreiben });
  assert.deepEqual(res.body, { status: 'success' });
  assert.notEqual(log.patches[0].fields[K.pin], 493817);
  assert.equal(briefText(log).filter((t) => /^[0-9L]$/.test(t)).join(''), 'L00042493817');
});

test('Endpoint: speichert Airtable die neue PIN nicht, entsteht KEIN Brief – Spalte „Fehler“, Alarm', async () => {
  for (const schreiben of [
    (a, nr, merke) => { if (!a.body.fields[K.pin]) merke(a.body.fields); return antwort(200, { id: REC, fields: {} }); },                 // nichts gespeichert
    (a, nr, merke) => { merke(a.body.fields[K.pin] ? { [K.pin]: -1 } : a.body.fields); return antwort(200, { id: REC, fields: {} }); },   // Unbrauchbares gespeichert
  ]) {
    const { log, res } = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.pin]: undefined }), schreiben });
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { status: 'error', message: 'Interner Fehler. Bitte später erneut versuchen.' });
    assert.equal(log.upload, null, 'kein Brief mit einer PIN, die nicht gespeichert ist');
    assert.deepEqual(log.patches[1].fields, { [K.auftrag]: 'Fehler', [K.stand]: log.patches[1].fields[K.stand], [K.pdf]: [] });
    assert.match(log.patches[1].fields[K.stand], /^Technischer Fehler \(.+ Uhr\) – bitte später noch einmal „Senden“ wählen\. Der Betreiber ist informiert\.$/);
    assert.ok(log.konsole.some((z) => z.includes('[ALERT] api/zugangsbrief')), 'Alarm an den Betreiber');
    assert.equal(log.konsole.some((z) => GEHEIM.test(z) || /\b[1-9]\d{5}\b/.test(z)), false, 'kein Name, keine PIN im Log');
  }
});

test('Endpoint: steht die Spalte nicht (mehr) auf „Senden“ oder gibt es den Datensatz nicht mehr, passiert nichts', async () => {
  for (const wert of ['Wird gesendet', 'Gesendet', 'Fehler', undefined, '', 'Senden und drucken']) {
    const { log, res } = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.auftrag]: wert, [K.pin]: undefined }) });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { status: 'skipped' });
    assert.deepEqual(log.ablauf, ['lesen'], `„${wert}“: nur gelesen – keine PIN, kein Brief`);
  }
  const { log, res } = await rufe({ recordId: REC, art: 'mitarbeiter' }, { lesen: () => antwort(404, { error: 'NOT_FOUND' }) });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { status: 'skipped' });
  assert.deepEqual(log.ablauf, ['lesen']);
  assert.deepEqual(log.konsole, [], 'gelöschter Datensatz ist kein Fehler: kein Alarm');
});

test('Endpoint: was das Büro selbst beheben kann, steht im Klartext in „Zugangsbrief Stand“ – Spalte „Fehler“, kein Brief, keine neue PIN, kein Alarm', async () => {
  const faelle = [
    ['klient', klientFelder({ [K.name]: undefined, [K.pin]: undefined }), undefined, /Der Name fehlt\./],
    ['klient', klientFelder({ [K.nummer]: undefined, [K.pin]: undefined }), undefined, /Die Kunden-Nr fehlt\./],
    ['klient', klientFelder({ [K.nummer]: 'l00042', [K.pin]: undefined }), undefined, /Form „L“ \+ Ziffern/],
    ['klient', klientFelder({ [K.pin]: 'abc' }), undefined, /Die PIN ist keine gültige Zahl/],
    ['klient', klientFelder({ [K.pin]: undefined }), [{ id: REC }, { id: FREMD }], /Die Kunden-Nr ist mehrfach vergeben/],
    ['klient', klientFelder({ [K.pin]: undefined }), [{ id: FREMD }], /wird bei der Anmeldung nicht gefunden/],
    ['klient', klientFelder({ [K.pin]: undefined }), [], /wird bei der Anmeldung nicht gefunden/],
    ['mitarbeiter', mitarbeiterFelder({ [M.aktiv]: undefined, [M.pin]: undefined }), undefined, /Der Haken „Aktiv“ fehlt/],
    ['mitarbeiter', mitarbeiterFelder({ [M.name]: undefined, [M.nameVoll]: undefined }), undefined, /Der Name fehlt\./],
  ];
  for (const [art, felder, treffer, grund] of faelle) {
    const z = zg.ZUGANG[art];
    const { log, res } = await rufe({ recordId: REC, art }, { felder, ...(treffer ? { treffer } : {}) });
    assert.equal(res.statusCode, 200, String(grund));
    assert.deepEqual(res.body, { status: 'rejected' });
    assert.equal(log.upload, null, 'kein Brief');
    assert.equal(log.patches.length, 1, 'genau ein Schreibzugriff: die Rückmeldung');
    assert.deepEqual(Object.keys(log.patches[0].fields).sort(), [z.auftrag, z.stand].sort());
    assert.equal(log.patches[0].fields[z.auftrag], 'Fehler');
    assert.match(log.patches[0].fields[z.stand], /^Nicht gesendet \(\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr\): /);
    assert.match(log.patches[0].fields[z.stand], grund);
    assert.deepEqual(log.konsole, [], 'kein Alarm – das Büro kann es selbst beheben');
  }
});

test('Endpoint Klient: eine Kunden-Nr wie „L42“ wird gesucht wie bei der Anmeldung (auch als „L00042“)', async () => {
  const { log, res } = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.nummer]: 'L42' }), treffer: [{ id: REC }] });
  assert.deepEqual(res.body, { status: 'success' });
  assert.equal(log.suche[0].formel, "OR({Kunden_Nr}='L42',{Kunden_Nr}='L00042')");
  assert.equal(briefText(log).filter((t) => /^[0-9L]$/.test(t)).join(''), 'L42583921');
  assert.equal(log.upload.body.filename, 'Zugangsbrief_Klient_L42.pdf');
});

test('Endpoint Mitarbeiter: voller Name im Brief, Mitarbeiter-ID und vorhandene PIN; keine Suche nach der Kunden-Nr', async () => {
  const { log, res } = await rufe({ recordId: REC, art: 'mitarbeiter' }, { felder: mitarbeiterFelder() });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { status: 'success' });
  assert.deepEqual(log.ablauf, ['lesen', 'hochladen', `schreiben:${M.auftrag}+${M.stand}`]);
  assert.equal(log.patches[0].fields[M.auftrag], 'Wird gesendet');
  assert.equal(log.lesen[0].url.pathname, `/v0/appI0GYyx7yq85YLH/${PERSONAL}/${REC}`);
  assert.equal(log.upload.pfad, `/v0/appI0GYyx7yq85YLH/${REC}/${M.pdf}/uploadAttachment`);
  assert.equal(log.upload.body.filename, 'Zugangsbrief_Mitarbeiter_90042.pdf');
  const texte = briefText(log);
  for (const erwartet of ['Herrn', 'Max Beispiel', 'Sehr geehrter Herr Beispiel,', 'Mitarbeiter-ID:', 'Ihr persönlicher Zugang zur Wunschlos Mitarbeiter-App']) assert.ok(texte.includes(erwartet), erwartet);
  assert.equal(texte.filter((t) => /^[0-9]$/.test(t)).join(''), '90042274816');
  assert.equal(texte.includes('Max B.'), false, 'im Brief steht der volle Name');
  // ohne PIN: neue PIN in Login_Code der Tabelle Personal
  const ohne = await rufe({ recordId: REC, art: 'mitarbeiter' }, { felder: mitarbeiterFelder({ [M.pin]: undefined, [M.nameVoll]: undefined, [M.anschrift]: undefined }) });
  assert.deepEqual(ohne.log.ablauf, ['lesen', `schreiben:${M.pin}`, 'lesen', 'hochladen', `schreiben:${M.auftrag}+${M.stand}`]);
  const pin = ohne.log.patches[0].fields[M.pin];
  assert.match(String(pin), /^[1-9]\d{5}$/);
  const t2 = briefText(ohne.log);
  assert.ok(t2.includes('Guten Tag Max B.,'), 'nur die Kurzform bekannt');
  assert.equal(t2.filter((t) => /^[0-9]$/.test(t)).join(''), `90042${pin}`);
  assert.match(ohne.log.patches[1].fields[M.stand], /Hinweis: Die Anschrift ist unvollständig\.$/);
});

test('Endpoint: lag noch ein älterer Brief im Feld, wird es zuerst geleert – „Wird gesendet“ kommt immer zuletzt und erst nach dem Ablegen', async () => {
  const alt = [{ id: 'attAlt0000000001', filename: 'Zugangsbrief_Klient_L00042.pdf', url: 'https://example.invalid/alt.pdf' }];
  const { log, res } = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.pdf]: alt }) });
  assert.deepEqual(res.body, { status: 'success' });
  assert.deepEqual(log.ablauf, ['lesen', 'suchen', `schreiben:${K.pdf}`, 'hochladen', `schreiben:${K.auftrag}+${K.stand}`]);
  assert.deepEqual(log.patches[0].fields, { [K.pdf]: [] }, 'die E-Mail trägt nur den neuen Brief');
  // ohne älteren Brief wird das Feld nicht angefasst
  for (const leer of [[], undefined, null, '']) {
    const ohne = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.pdf]: leer }) });
    assert.deepEqual(ohne.log.ablauf, ['lesen', 'suchen', 'hochladen', `schreiben:${K.auftrag}+${K.stand}`], JSON.stringify(leer));
  }
  // In jedem erfolgreichen Ablauf: genau ein Brief; die Spalte wird genau einmal gestellt – als letzter Schritt,
  // direkt nach dem Ablegen (erst dann startet die Versand-Automation: der Brief ist vollständig da)
  for (const optionen of [{}, { felder: klientFelder({ [K.pin]: undefined }) }, { felder: klientFelder({ [K.pdf]: alt }) }, { felder: klientFelder({ [K.pdf]: alt, [K.pin]: undefined }) }]) {
    const lauf = (await rufe({ recordId: REC, art: 'klient' }, optionen)).log;
    const n = lauf.ablauf.length;
    assert.equal(lauf.ablauf[n - 1], `schreiben:${K.auftrag}+${K.stand}`);
    assert.equal(lauf.ablauf[n - 2], 'hochladen');
    assert.equal(lauf.ablauf.filter((x) => x === 'hochladen').length, 1);
    assert.equal(lauf.patches.filter((x) => K.auftrag in x.fields).length, 1);
    assert.equal(lauf.patches[lauf.patches.length - 1].fields[K.auftrag], 'Wird gesendet');
    assert.ok(n <= 7, 'höchstens sieben Anfragen je Brief');
  }
  assert.equal(lies('api/zugangsbrief.js').includes('pause'), false, 'kein Warten zwischen den Schritten nötig');
});

test('Endpoint: Störung bei Airtable -> Spalte „Fehler“, kein Brief bleibt liegen, Alarm ohne Angaben zur Person; Überlast -> 503', async () => {
  const stoerungen = {
    'Suche scheitert (Feld umbenannt)': { suchen: () => antwort(422, { error: { type: 'INVALID_FILTER_BY_FORMULA', message: 'Unknown field names: kunden_nr' } }) },
    'Hochladen scheitert': { hochladen: () => antwort(500, { error: { type: 'SERVER_ERROR' } }) },
    'Abschluss („Wird gesendet“) scheitert': { schreiben: (a, nr) => (nr === 1 ? antwort(403, { error: { type: 'INVALID_PERMISSIONS' } }) : antwort(200, { fields: {} })) },
  };
  for (const [name, optionen] of Object.entries(stoerungen)) {
    const { log, res } = await rufe({ recordId: REC, art: 'klient' }, optionen);
    assert.equal(res.statusCode, 500, name);
    assert.deepEqual(res.body, { status: 'error', message: 'Interner Fehler. Bitte später erneut versuchen.' });
    const letzter = log.patches[log.patches.length - 1];
    assert.deepEqual(Object.keys(letzter.fields), [K.auftrag, K.stand, K.pdf], name);
    assert.equal(letzter.fields[K.auftrag], 'Fehler', `${name}: Spalte springt auf „Fehler“`);
    assert.match(letzter.fields[K.stand], /^Technischer Fehler \(\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr\) – bitte später noch einmal „Senden“ wählen\. Der Betreiber ist informiert\.$/);
    assert.deepEqual(letzter.fields[K.pdf], [], `${name}: ein schon abgelegter Brief wird wieder entfernt`);
    assert.ok(log.konsole.some((z) => z.includes('[ALERT] api/zugangsbrief')), `${name}: Alarm`);
    assert.equal(log.konsole.some((z) => GEHEIM.test(z)), false, `${name}: keine Angaben zur Person im Log`);
    if (name.startsWith('Suche')) assert.equal(log.upload, null);
    // „Wird gesendet“ wurde nie gespeichert: die Versand-Automation startet nicht
    assert.notEqual(log.felder[K.auftrag], 'Wird gesendet', name);
  }
  // Ist schon das Lesen gestört, bleibt der Datensatz unberührt (sein Zustand ist unbekannt – ein Brief, der
  // gerade verschickt wird, darf nicht auf „Fehler“ springen). Die Spalte stellt dann der Fehler-Zweig der Automation.
  const lesen = await rufe({ recordId: REC, art: 'klient' }, { lesen: () => antwort(500, { error: { type: 'SERVER_ERROR' } }) });
  assert.equal(lesen.res.statusCode, 500);
  assert.deepEqual(lesen.log.ablauf, ['lesen'], 'nichts geschrieben');
  assert.ok(lesen.log.konsole.some((z) => z.includes('[ALERT] api/zugangsbrief')), 'Alarm');
  // Auch die Statuspflege scheitert: Antwort bleibt sauber
  const alles = await rufe({ recordId: REC, art: 'klient' }, { hochladen: () => antwort(500, {}), schreiben: () => antwort(500, {}) });
  assert.equal(alles.res.statusCode, 500);
  assert.deepEqual(alles.res.body, { status: 'error', message: 'Interner Fehler. Bitte später erneut versuchen.' });
  // Lässt sich nur die ANTWORT nicht mehr senden (Verbindung weg), ist der Auftrag trotzdem abgeschlossen:
  // Der übergebene Brief bleibt „Wird gesendet“, eine Ablehnung behält ihren Grund – nichts springt auf „Technischer Fehler“
  for (const [optionen, erwartet] of [[{}, 'Wird gesendet'], [{ felder: klientFelder({ [K.name]: undefined }) }, 'Fehler']]) {
    const log = welt(optionen);
    const res = antwortObjekt();
    const senden = res.json;
    let versuche = 0;
    res.json = (...a) => { versuche += 1; if (versuche === 1) throw new Error('Verbindung weg'); return senden.apply(res, a); };
    const stumm = { error: console.error, warn: console.warn };
    console.error = () => {}; console.warn = () => {};
    try { await handler(hook({ recordId: REC, art: 'klient' }), res); } finally { Object.assign(console, stumm); }
    assert.equal(log.patches.length, 1, 'kein zweiter Schreibzugriff');
    assert.equal(log.felder[K.auftrag], erwartet);
    assert.doesNotMatch(log.felder[K.stand], /Technischer Fehler/);
    assert.equal(log.felder[K.pdf], undefined, 'die Attrappe legt keinen Anhang an – und der Fehlerpfad hat nichts geleert');
  }
  // Überlast (429): „bitte kurz erneut versuchen“, kein Alarm
  for (const optionen of [{ lesen: () => antwort(429, {}) }, { hochladen: () => antwort(429, {}) }]) {
    const ueberlast = await rufe({ recordId: REC, art: 'klient' }, optionen);
    assert.equal(ueberlast.res.statusCode, 503);
    assert.deepEqual(ueberlast.res.body, { status: 'error', message: 'Bitte kurz erneut versuchen' });
    assert.equal(ueberlast.log.konsole.some((z) => z.includes('[ALERT]')), false);
  }
});

test('Takt: zwischen zwei Anfragen liegen mindestens 250 ms – von Beginn zu Beginn, ohne unnötiges Warten', async () => {
  // gestellte Uhr: Warten kostet keine echte Zeit, das Ergebnis hängt nicht von der Auslastung des Rechners ab
  let zeit = 5000;
  let abstand = 250;
  const gewartet = [];
  const takt = zg.taktgeber(() => abstand, () => zeit, async (ms) => { gewartet.push(ms); zeit += ms; });
  const beginn = [];
  for (const dauer of [40, 40, 400, 250, 0, 249, 251, 40]) { await takt(); beginn.push(zeit); zeit += dauer; }
  // die erste Anfrage sofort; danach Abstand = 250 ms oder – dauerte die vorige länger – deren Dauer
  assert.equal(beginn[0], 5000);
  assert.deepEqual(beginn.slice(1).map((t, i) => t - beginn[i]), [250, 250, 400, 250, 250, 250, 251]);
  assert.deepEqual(gewartet, [210, 210, 250, 1], 'gewartet wird nur der fehlende Rest');
  // der Abstand wird bei jedem Durchlauf neu gelesen
  abstand = 0;
  await takt(); await takt();
  assert.equal(gewartet.length, 4);
  abstand = 1000;
  await takt();
  assert.deepEqual(gewartet.slice(4), [1000]);
  // mit der echten Uhr: der zweite Durchlauf wartet wirklich
  const echt = zg.taktgeber(() => 30);
  const start = Date.now();
  await echt(); await echt();
  assert.ok(Date.now() - start >= 28, `echtes Warten (${Date.now() - start} ms)`);
});

test('Mehrere Briefe auf einmal: sie entstehen nacheinander, nie zwei Anfragen an Airtable zugleich, jede im Takt (höchstens 4 je Sekunde; erlaubt sind 5)', async () => {
  const ids = ['recZugangBurst0001', 'recZugangBurst0002', 'recZugangBurst0003', 'recZugangBurst0004'];
  // gestellte Uhr für den Takt (keine echte Wartezeit): jede Anfrage dauert 30 ms
  let zeit = 1000;
  let durchlaeufe = 0;
  const beginn = [];
  const folge = [];
  const gespeichert = {};
  const protokoll = airtableAttrappe(async (a) => {
    beginn.push(zeit);
    zeit += 30;
    const id = ids.find((x) => a.url.pathname.includes(x)) || (a.formel ? 'suche' : '?');
    folge.push(a.host === 'content.airtable.com' ? `${id}:hochladen` : `${id}:${a.methode}`);
    await new Promise((r) => { setTimeout(r, 3); }); // die Antwort kommt nicht sofort
    if (a.host === 'content.airtable.com') return antwort(200, { fields: {} });
    if (a.methode === 'PATCH') { Object.assign(gespeichert[id] = gespeichert[id] || {}, a.body.fields); return antwort(200, { id, fields: {} }); }
    if (id === ids[1]) return antwort(500, { error: 'gestört' });               // der zweite Brief scheitert
    return antwort(200, { id, fields: { ...mitarbeiterFelder({ [M.pin]: undefined }), ...(gespeichert[id] || {}) } });
  });
  const vorher = { ...einstellungen };
  const stumm = { error: console.error, warn: console.warn };
  console.error = () => {}; console.warn = () => {};
  einstellungen.abstandMs = 250; // wie im Betrieb
  const gestellt = zg.taktgeber(() => einstellungen.abstandMs, () => zeit, async (ms) => { zeit += ms; });
  einstellungen.takt = async () => { durchlaeufe += 1; await gestellt(); };
  try {
    const antworten = ids.map(() => antwortObjekt());
    await Promise.all(ids.map((id, i) => handler(hook({ recordId: id, art: 'mitarbeiter' }), antworten[i])));
    assert.deepEqual(antworten.map((r) => r.statusCode), [200, 500, 200, 200], 'der gescheiterte Brief hält die folgenden nicht auf');
    assert.deepEqual(antworten.map((r) => r.body.status), ['success', 'error', 'success', 'success']);
  } finally { Object.assign(einstellungen, vorher); Object.assign(console, stumm); }
  assert.equal(protokoll.maxGleichzeitig, 1, 'nie zwei Anfragen gleichzeitig');
  // jeder Brief läuft am Stück durch, in der Reihenfolge der Aufrufe
  const einBrief = (id) => [`${id}:GET`, `${id}:PATCH`, `${id}:GET`, `${id}:hochladen`, `${id}:PATCH`];
  assert.deepEqual(folge, [...einBrief(ids[0]), `${ids[1]}:GET`, ...einBrief(ids[2]), ...einBrief(ids[3])]);
  // jede Anfrage ging durch den Takt – auch das Ablegen des Briefs und über die Grenzen der Briefe hinweg
  assert.equal(durchlaeufe, folge.length);
  const abstaende = beginn.slice(1).map((t, i) => t - beginn[i]);
  assert.deepEqual(abstaende, Array(folge.length - 1).fill(250), 'zwischen zwei Anfragen genau der Mindestabstand');
  // Selbst wenn ein Aufruf abstürzt (hier: die Antwort lässt sich nicht senden), läuft der nächste Brief
  airtableAttrappe(async (a) => {
    if (a.host === 'content.airtable.com') return antwort(200, { fields: {} });
    if (a.methode === 'PATCH') return antwort(200, { fields: {} });
    return antwort(200, { id: ids[0], fields: mitarbeiterFelder() });
  });
  const kaputt = antwortObjekt();
  kaputt.json = () => { throw new Error('Verbindung weg'); };
  const danach = antwortObjekt();
  console.error = () => {}; console.warn = () => {};
  try {
    const [erster, zweiter] = await Promise.allSettled([
      handler(hook({ recordId: ids[0], art: 'mitarbeiter' }), kaputt),
      handler(hook({ recordId: ids[2], art: 'mitarbeiter' }), danach),
    ]);
    assert.equal(erster.status, 'rejected');
    assert.equal(zweiter.status, 'fulfilled');
    assert.deepEqual(danach.body, { status: 'success' });
  } finally { Object.assign(console, stumm); }
  // im Betrieb 250 ms -> höchstens 4 Anfragen je Sekunde; jede Anfrage an Airtable läuft über den Takt
  const quelle = lies('api/zugangsbrief.js');
  assert.ok(quelle.includes('export const einstellungen = { abstandMs: 250 };'));
  assert.ok(quelle.includes('einstellungen.takt = taktgeber(() => einstellungen.abstandMs);'), 'im Betrieb mit der echten Uhr');
  assert.ok(quelle.includes('const imTakt = () => einstellungen.takt();'));
  // Laufzeit bei Vercel: fünf wartende Briefe (rund 15 Sekunden) passen sicher hinein
  assert.deepEqual(konfiguration, { maxDuration: 60 });
  assert.equal((quelle.match(/await airtable\(/g) || []).length, 0, 'kein Aufruf am Takt vorbei');
  assert.equal((quelle.match(/[^.\w]airtable\(/g) || []).length, 1, 'Airtable wird nur an einer Stelle gerufen');
  assert.equal((quelle.match(/return airtable\(ziel, optionen\)/g) || []).length, 1);
  assert.match(quelle, /const frage = async \(ziel, optionen\) => \{ await imTakt\(\); return airtable\(ziel, optionen\); \};/);
  assert.equal((quelle.match(/await fetch\(/g) || []).length, 1);
  assert.match(quelle, /await imTakt\(\);\n    const up = await fetch\(/);
});

test('Zeitangaben: Datum im Brief und Zeit im Stand in deutscher Zeit – auch um Mitternacht und in der Sommerzeit', () => {
  assert.equal(briefDatum(Date.parse('2026-12-13T07:15:00Z')), '13.12.2026');
  assert.equal(briefDatum(Date.parse('2026-12-31T23:30:00Z')), '01.01.2027', 'in Deutschland ist schon Neujahr');
  assert.equal(briefDatum(Date.parse('2026-06-30T22:30:00Z')), '01.07.2026', 'Sommerzeit: zwei Stunden voraus');
  assert.equal(briefDatum(Date.parse('2026-06-30T21:30:00Z')), '30.06.2026');
  assert.equal(zeitText(Date.parse('2026-12-13T07:15:00Z')), '13.12.2026, 08:15 Uhr');
  assert.equal(zeitText(Date.parse('2026-07-01T07:05:00Z')), '01.07.2026, 09:05 Uhr');
});

// ================================================================================================
// D. Skripte der Airtable-Automationen (Quelle: airtable/zugangsbrief-*.js)
// ================================================================================================
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const VERSAND = lies('airtable/zugangsbrief-versand.js');
const ERSTELLEN = lies('airtable/zugangsbrief-erstellen.js');
// Feste Uhr für die Skripte: 13.12.2026, 08:15 Uhr in Deutschland
const UHR = Date.parse('2026-12-13T07:15:30Z');
class FesteUhr extends Date {
  constructor(...a) { if (a.length) super(...a); else super(UHR); }
  static now() { return UHR; }
}
const vermerkUm = (ms) => `Brief wird erstellt … (seit ${zeitText(ms)})`;
const MINUTE = 60000;
// Nachbau der Airtable-Skriptumgebung (base, input, fetch). tabellen: { [Tabellen-ID]: { [Datensatz-ID]: { [Feld-ID]: Wert } } }
// Wie bei Airtable: Gelesene Datensätze sind Momentaufnahmen; bei selectRecordsAsync sind nur die angeforderten
// Felder geladen (ein Zugriff auf ein anderes Feld wirft); input.config() darf nur einmal aufgerufen werden.
function skriptWelt(tabellen) {
  const log = [];
  const satz = (rid, felder, geladen) => ({
    id: rid,
    getCellValue: (feld) => {
      if (geladen && !geladen.includes(feld)) throw new Error(`Feld ${feld} wurde nicht geladen`);
      return felder[feld] === undefined ? null : felder[feld];
    },
  });
  const base = {
    getTable: (id) => {
      if (!tabellen[id]) throw new Error(`Tabelle ${id} gibt es nicht`);
      return {
        selectRecordAsync: async (rid) => { log.push(['lies', id, rid]); return tabellen[id][rid] ? satz(rid, { ...tabellen[id][rid] }) : null; },
        selectRecordsAsync: async (optionen) => {
          log.push(['alle', id, optionen && optionen.fields]);
          return { records: Object.entries(tabellen[id]).map(([rid, felder]) => satz(rid, { ...felder }, (optionen && optionen.fields) || [])) };
        },
        updateRecordAsync: async (rid, fields) => { log.push(['schreibe', id, rid, fields]); Object.assign(tabellen[id][rid], fields); },
      };
    },
  };
  return {
    base, log, tabellen,
    server: (status = 200) => async (url, optionen) => { log.push(['fetch', url, optionen]); return { ok: status >= 200 && status < 300, status }; },
    geschrieben: () => log.filter((e) => e[0] === 'schreibe').map((e) => e.slice(1)),
    aufrufe: () => log.filter((e) => e[0] === 'fetch').map((e) => e.slice(1)),
    schritte: () => log.map((e) => e[0]),
  };
}
function laufeSkript(quelle, base, eingaben, fetchErsatz, Uhr = FesteUhr) {
  let gelesen = 0;
  const input = { config: () => { gelesen += 1; if (gelesen > 1) throw new Error('input.config() wurde zweimal aufgerufen'); return eingaben; } };
  return new AsyncFunction('base', 'input', 'fetch', 'Date', quelle)(base, input, fetchErsatz, Uhr);
}
const SENDEN = { name: 'Senden' };
const UNTERWEGS = { name: 'Wird gesendet' };

test('Automation „Zugangsbrief erstellen“: zeigt sofort „Brief wird erstellt“, meldet dann nur ID und Art an den Server', async () => {
  for (const [art, tab, z] of [['klient', PATIENTEN, K], ['mitarbeiter', PERSONAL, M]]) {
    const w = skriptWelt({ [tab]: { [REC]: { [z.auftrag]: SENDEN, [z.pin]: 583921 } } });
    await laufeSkript(ERSTELLEN, w.base, { recordId: REC, art }, w.server(200));
    // Reihenfolge: Datensatz lesen -> Vermerk schreiben -> zählen, was gerade in Arbeit ist -> Server
    assert.deepEqual(w.schritte(), ['lies', 'schreibe', 'alle', 'fetch'], art);
    assert.deepEqual(w.geschrieben(), [[tab, REC, { [z.stand]: 'Brief wird erstellt … (seit 13.12.2026, 08:15 Uhr)' }]]);
    assert.deepEqual(w.log[2], ['alle', tab, [z.auftrag, z.stand]], 'gezählt wird nur über Spalte und Stand – keine Namen, keine PIN');
    const [url, optionen] = w.aufrufe()[0];
    assert.equal(url, 'https://pflege-app-roan.vercel.app/api/zugangsbrief');
    assert.equal(optionen.method, 'POST');
    assert.deepEqual(JSON.parse(optionen.body), { recordId: REC, art }, 'nur ID und Art – keine Angaben zur Person');
    assert.deepEqual(Object.keys(optionen.headers), ['Content-Type', 'X-Hook-Secret']);
  }
  // Die Adresse im Skript ist die, unter der Schnittstelle und App liegen
  assert.ok(ERSTELLEN.includes(`const SERVER = '${zb.APP_URL}/api/zugangsbrief';`));
});

test('Automation „Zugangsbrief erstellen“: steht die Spalte nicht (mehr) auf „Senden“, passiert nichts', async () => {
  for (const wahl of [{ name: 'Gesendet' }, { name: 'Fehler' }, { name: 'senden' }, null, undefined]) {
    const w = skriptWelt({ [PATIENTEN]: { [REC]: { [K.auftrag]: wahl, [K.stand]: 'Technischer Fehler (13.12.2026, 08:14 Uhr) – …' } } });
    await laufeSkript(ERSTELLEN, w.base, { recordId: REC, art: 'klient' }, w.server(200));
    assert.deepEqual(w.schritte(), ['lies'], JSON.stringify(wahl));
    assert.equal(w.tabellen[PATIENTEN][REC][K.stand], 'Technischer Fehler (13.12.2026, 08:14 Uhr) – …', 'die Rückmeldung des Servers bleibt stehen');
  }
  // Datensatz inzwischen gelöscht
  const w = skriptWelt({ [PATIENTEN]: {} });
  await laufeSkript(ERSTELLEN, w.base, { recordId: REC, art: 'klient' }, w.server(200));
  assert.deepEqual(w.schritte(), ['lies']);
});

test('Automation „Zugangsbrief erstellen“: höchstens fünf Briefe gleichzeitig – ein Massenauftrag wird mit Hinweis abgelehnt, statt die Apps auszubremsen', async () => {
  const andere = (n, stand = () => vermerkUm(UHR), wahl = SENDEN) => Object.fromEntries(
    Array.from({ length: n }, (_, i) => [`recAnderer${String(i).padStart(7, '0')}`, { [K.auftrag]: wahl, [K.stand]: stand(i) }]),
  );
  const lauf = async (weitere) => {
    const w = skriptWelt({ [PATIENTEN]: { [REC]: { [K.auftrag]: SENDEN }, ...weitere } });
    await laufeSkript(ERSTELLEN, w.base, { recordId: REC, art: 'klient' }, w.server(200));
    return w;
  };
  // vier andere in Arbeit: dieser ist der fünfte und geht durch
  let w = await lauf(andere(4));
  assert.equal(w.aufrufe().length, 1);
  assert.equal(w.geschrieben().length, 1, 'nur der Vermerk');
  // fünf andere in Arbeit: dieser wäre der sechste -> abgelehnt, der Server wird nicht gerufen
  w = await lauf(andere(5));
  assert.equal(w.aufrufe().length, 0);
  assert.deepEqual(w.schritte(), ['lies', 'schreibe', 'alle', 'schreibe']);
  assert.deepEqual(w.geschrieben()[1], [PATIENTEN, REC, {
    [K.auftrag]: { name: 'Fehler' },
    [K.stand]: 'Nicht gesendet: Es sind zu viele Briefe gleichzeitig angefordert. Bitte höchstens 5 auf einmal – danach noch einmal „Senden“ wählen.',
  }]);
  assert.deepEqual(Object.keys(w.tabellen[PATIENTEN]).filter((id) => id !== REC).map((id) => w.tabellen[PATIENTEN][id][K.auftrag]), Array(5).fill(SENDEN), 'die anderen Aufträge bleiben unberührt');
  // 300 Zeilen auf einmal: jeder Lauf lehnt ab
  w = await lauf(andere(299));
  assert.equal(w.aufrufe().length, 0);
  // Vermerke aus den letzten fünf Minuten zählen (jetzt, vor 1, 2, 3, 4 Minuten) …
  w = await lauf(andere(5, (i) => vermerkUm(UHR - i * MINUTE)));
  assert.equal(w.aufrufe().length, 0);
  // … ältere nicht: hängen gebliebene Vermerke blockieren nie
  w = await lauf(andere(5, (i) => vermerkUm(UHR - (i === 4 ? 5 : i) * MINUTE)));
  assert.equal(w.aufrufe().length, 1, 'vor fünf Minuten zählt nicht mehr');
  w = await lauf(andere(40, () => vermerkUm(UHR - 60 * MINUTE)));
  assert.equal(w.aufrufe().length, 1);
  w = await lauf(andere(5, (i) => vermerkUm(UHR + (i === 4 ? 1 : 0) * MINUTE)));
  assert.equal(w.aufrufe().length, 1, 'ein Vermerk aus der Zukunft zählt nicht');
  // Was nicht in Arbeit ist, zählt nicht: andere Rückmeldung, leerer Stand, Spalte nicht auf „Senden“
  w = await lauf({
    ...andere(4),
    recFertig000000001: { [K.auftrag]: SENDEN, [K.stand]: 'Brief erstellt (13.12.2026, 08:15 Uhr) – die E-Mail an das Büro folgt in wenigen Sekunden.' },
    recLeer00000000001: { [K.auftrag]: SENDEN },
    recAlt000000000001: { [K.auftrag]: { name: 'Gesendet' }, [K.stand]: vermerkUm(UHR) },
    recFehler000000001: { [K.auftrag]: { name: 'Fehler' }, [K.stand]: vermerkUm(UHR) },
    recOhne00000000001: { [K.stand]: vermerkUm(UHR) },
  });
  assert.equal(w.aufrufe().length, 1);
  assert.match(ERSTELLEN, /^const HOECHSTENS = 5;$/m);
});

test('Automation „Zugangsbrief erstellen“: ein Fehler des Servers lässt den Lauf scheitern (der Fehler-Zweig stellt dann „Fehler“ ein); kein Schlüssel im Repo', async () => {
  for (const status of [401, 404, 500, 503]) {
    const w = skriptWelt({ [PATIENTEN]: { [REC]: { [K.auftrag]: SENDEN } } });
    await assert.rejects(() => laufeSkript(ERSTELLEN, w.base, { recordId: REC, art: 'klient' }, w.server(status)), new RegExp(`Server antwortet mit ${status}`));
    assert.equal(w.geschrieben().length, 1, 'das Skript selbst stellt nichts auf „Fehler“');
  }
  // Server nicht erreichbar
  let w = skriptWelt({ [PATIENTEN]: { [REC]: { [K.auftrag]: SENDEN } } });
  await assert.rejects(() => laufeSkript(ERSTELLEN, w.base, { recordId: REC, art: 'klient' }, async () => { throw new Error('fetch failed'); }), /fetch failed/);
  // unbekannte Art: Abbruch vor jedem Zugriff
  for (const art of ['gast', '', undefined, 'constructor', '__proto__']) {
    w = skriptWelt({ [PATIENTEN]: { [REC]: { [K.auftrag]: SENDEN } } });
    await assert.rejects(() => laufeSkript(ERSTELLEN, w.base, { recordId: REC, art }, w.server(200)), /unbekannte Art/, String(art));
    assert.deepEqual(w.log, []);
  }
  // Der echte Schlüssel steht nur in Airtable: im Repo ein Platzhalter, nichts, was wie ein Schlüssel aussieht
  assert.match(ERSTELLEN, /^const HOOK_SCHLUESSEL = '<in Airtable: der interne Hook-Schlüssel – nie im Repo>';$/m);
  for (const quelle of [ERSTELLEN, VERSAND]) assert.equal(/['"`][A-Za-z0-9_+/=-]{24,}['"`]/.test(quelle), false, 'keine lange Zeichenkette (Schlüssel) im Skript');
  // Das Skript kennt dieselben Felder wie der Server und fasst die PIN nie an
  for (const [art, z] of Object.entries(zg.ZUGANG)) {
    for (const id of [z.tabelle, z.auftrag, z.stand]) assert.ok(ERSTELLEN.includes(`'${id}'`), `${art}: ${id}`);
    for (const id of [z.pin, z.pdf, z.name, z.anschrift]) assert.equal(ERSTELLEN.includes(id), false, `${art}: ${id}`);
  }
});

test('Automation „Zugangsbrief senden“: nach der E-Mail verschwindet der Brief aus Airtable, die Spalte zeigt „Gesendet“ mit Zeitpunkt', async () => {
  const brief = { id: 'attBrief00000001', url: 'https://example.invalid/a.pdf', filename: 'Zugangsbrief_Klient_L00042.pdf' };
  const neuer = { id: 'attBrief00000002', url: 'https://example.invalid/b.pdf', filename: 'Zugangsbrief_Klient_L00042.pdf' };
  const kein = async () => { throw new Error('das Skript ruft nichts außerhalb von Airtable auf'); };
  const sende = async (tabellen, eingaben) => {
    const w = skriptWelt(tabellen);
    await laufeSkript(VERSAND, w.base, { ergebnis: 'gesendet', ...eingaben }, kein);
    return w;
  };
  // Klient: der verschickte Brief wird entfernt
  let w = await sende({ [PATIENTEN]: { [REC]: { [K.pdf]: [brief], [K.auftrag]: UNTERWEGS, [K.stand]: 'Brief erstellt (13.12.2026, 08:15 Uhr) – die E-Mail an das Büro folgt in wenigen Sekunden.' } } },
    { recordId: REC, art: 'klient', anhangIds: 'attBrief00000001' });
  assert.deepEqual(w.schritte(), ['lies', 'schreibe']);
  const [tab, rid, fields] = w.geschrieben()[0];
  assert.deepEqual([tab, rid], [PATIENTEN, REC]);
  assert.deepEqual(Object.keys(fields).sort(), [K.auftrag, K.pdf, K.stand].sort(), 'nur diese drei Felder – nie die PIN');
  assert.deepEqual(fields[K.pdf], []);
  assert.deepEqual(fields[K.auftrag], { name: 'Gesendet' });
  assert.equal(fields[K.stand], 'Gesendet am 13.12.2026, 08:15 Uhr an info@wunschlos-pflege.de');
  // Ein inzwischen neu abgelegter Brief bleibt für seinen eigenen Lauf liegen (Airtable reicht die IDs als „a, b“ durch)
  w = await sende({ [PATIENTEN]: { [REC]: { [K.pdf]: [brief, neuer], [K.auftrag]: UNTERWEGS } } }, { recordId: REC, art: 'klient', anhangIds: 'attFremd00000009, attBrief00000001' });
  assert.deepEqual(w.geschrieben()[0][2][K.pdf], [neuer]);
  // Wurde inzwischen schon wieder „Senden“ gewählt (oder steht die Spalte sonst nicht mehr auf „Wird gesendet“):
  // Der verschickte Brief verschwindet, Spalte und Stand bleiben dem neuen Auftrag überlassen
  for (const wahl of [SENDEN, { name: 'Fehler' }, { name: 'Gesendet' }, { name: 'wird gesendet' }, null]) {
    w = await sende({ [PATIENTEN]: { [REC]: { [K.pdf]: [brief], [K.auftrag]: wahl, [K.stand]: 'Brief wird erstellt … (seit 13.12.2026, 08:15 Uhr)' } } }, { recordId: REC, art: 'klient', anhangIds: 'attBrief00000001' });
    assert.deepEqual(w.geschrieben(), [[PATIENTEN, REC, { [K.pdf]: [] }]], JSON.stringify(wahl));
  }
  // Sind die verschickten Dateien nicht bekannt, wird das Feld ganz geleert (der Brief bleibt nie liegen)
  for (const anhangIds of ['', undefined, ' , ']) {
    w = await sende({ [PATIENTEN]: { [REC]: { [K.pdf]: [brief, neuer], [K.auftrag]: UNTERWEGS } } }, { recordId: REC, art: 'klient', anhangIds });
    assert.deepEqual(w.geschrieben()[0][2][K.pdf], []);
  }
  // Mitarbeiter: Tabelle Personal und deren Felder
  w = await sende({ [PERSONAL]: { [REC]: { [M.pdf]: [brief], [M.auftrag]: UNTERWEGS } } }, { recordId: REC, art: 'mitarbeiter', anhangIds: 'attBrief00000001' });
  assert.deepEqual(w.geschrieben()[0].slice(0, 2), [PERSONAL, REC]);
  assert.deepEqual(Object.keys(w.geschrieben()[0][2]).sort(), [M.auftrag, M.pdf, M.stand].sort());
  // Datensatz inzwischen gelöscht: nichts zu tun, kein Fehler
  w = await sende({ [PATIENTEN]: {} }, { recordId: REC, art: 'klient', anhangIds: 'attBrief00000001' });
  assert.deepEqual(w.geschrieben(), []);
  // unbekannte Art oder unbekanntes Ergebnis: Lauf schlägt fehl, nichts wird gelesen oder geschrieben
  for (const eingaben of [{ art: 'gast' }, { art: '__proto__' }, { art: 'klient', ergebnis: '' }, { art: 'klient', ergebnis: 'Gesendet' }, { art: 'klient', ergebnis: undefined }]) {
    const welt2 = skriptWelt({ [PATIENTEN]: { [REC]: { [K.pdf]: [brief] } } });
    await assert.rejects(() => laufeSkript(VERSAND, welt2.base, { recordId: REC, anhangIds: '', ergebnis: 'gesendet', ...eingaben }, kein), /unbekannte Art|unbekanntes Ergebnis/, JSON.stringify(eingaben));
    assert.deepEqual(welt2.log, []);
  }
  // Das Skript kennt dieselben Felder wie der Server, fasst die PIN nie an und ruft nichts außerhalb von Airtable auf
  for (const [art, z] of Object.entries(zg.ZUGANG)) {
    for (const id of [z.tabelle, z.auftrag, z.stand, z.pdf]) assert.ok(VERSAND.includes(`'${id}'`), `${art}: ${id}`);
    assert.equal(VERSAND.includes(z.pin), false, 'das Skript fasst die PIN nie an');
  }
  assert.equal(/fetch\(|https?:\/\//.test(VERSAND.replace(/^\/\/.*$/gm, '')), false);
});

test('Server und Versand-Skript passen zusammen: Der Server stellt „Wird gesendet“ ein, das Skript macht daraus „Gesendet“ – ein Hinweis („Anschrift unvollständig“) bleibt sichtbar', async () => {
  // Was der Server zum Schluss in den Datensatz schreibt …
  const { log } = await rufe({ recordId: REC, art: 'klient' }, { felder: klientFelder({ [K.anschrift]: undefined }) });
  const abschluss = log.patches[log.patches.length - 1].fields;
  assert.match(abschluss[K.stand], /folgt in wenigen Sekunden\. Hinweis: Die Anschrift ist unvollständig\.$/);
  // … ist genau der Zustand, auf den die Versand-Automation wartet und den das Skript abschließt
  const w = skriptWelt({ [PATIENTEN]: { [REC]: { [K.pdf]: [{ id: 'attBrief00000001' }], [K.auftrag]: { name: abschluss[K.auftrag] }, [K.stand]: abschluss[K.stand] } } });
  await laufeSkript(VERSAND, w.base, { recordId: REC, art: 'klient', ergebnis: 'gesendet', anhangIds: 'attBrief00000001' }, null);
  assert.deepEqual(w.geschrieben(), [[PATIENTEN, REC, {
    [K.pdf]: [],
    [K.auftrag]: { name: 'Gesendet' },
    [K.stand]: 'Gesendet am 13.12.2026, 08:15 Uhr an info@wunschlos-pflege.de. Hinweis: Die Anschrift ist unvollständig.',
  }]]);
  // und das Skript „erstellen“ arbeitet genau dann, wenn der Server es auch täte
  for (const name of ['Senden', 'Wird gesendet', 'Gesendet', 'Fehler']) {
    const e = skriptWelt({ [PATIENTEN]: { [REC]: { [K.auftrag]: { name } } } });
    await laufeSkript(ERSTELLEN, e.base, { recordId: REC, art: 'klient' }, e.server(200));
    assert.equal(e.aufrufe().length === 1, zg.istSenden({ name }), name);
  }
});

test('Automation „Zugangsbrief senden“, Fehler-Zweig: der Brief bleibt nicht liegen; Spalte und Stand gehören dem Schritt davor', async () => {
  const brief = { id: 'attBrief00000001' };
  const stand = 'Der Versand ist nicht sicher gelungen …';
  for (const [art, tab, z] of [['klient', PATIENTEN, K], ['mitarbeiter', PERSONAL, M]]) {
    // alle Dateien weg – auch ohne Liste der verschickten und auch ein inzwischen neu abgelegter Brief
    for (const anhangIds of ['attBrief00000001', '', undefined]) {
      const w = skriptWelt({ [tab]: { [REC]: { [z.pdf]: [brief, { id: 'attBrief00000002' }], [z.auftrag]: { name: 'Fehler' }, [z.stand]: stand } } });
      await laufeSkript(VERSAND, w.base, { recordId: REC, art, ergebnis: 'fehler', anhangIds }, null);
      assert.deepEqual(w.geschrieben(), [[tab, REC, { [z.pdf]: [] }]], `${art}: nur das Feld mit dem Brief`);
      assert.deepEqual(w.tabellen[tab][REC][z.auftrag], { name: 'Fehler' });
      assert.equal(w.tabellen[tab][REC][z.stand], stand);
    }
    // schon leer oder Datensatz gelöscht: nichts zu tun
    let w = skriptWelt({ [tab]: { [REC]: { [z.auftrag]: { name: 'Fehler' } } } });
    await laufeSkript(VERSAND, w.base, { recordId: REC, art, ergebnis: 'fehler' }, null);
    assert.deepEqual(w.schritte(), ['lies']);
    w = skriptWelt({ [tab]: {} });
    await laufeSkript(VERSAND, w.base, { recordId: REC, art, ergebnis: 'fehler' }, null);
    assert.deepEqual(w.schritte(), ['lies']);
  }
});

// ================================================================================================
// E. Nichts davon geht je an eine App
// ================================================================================================
test('app-data: Spalten und Anhang des Zugangsbriefs gehen nie an den Klienten – auch nicht umbenannt', async () => {
  const TOKEN = 'TestToken_abcdefghijklmnopqrstuvwxyz012345';
  const PID = 'recPatZugang00001';
  const brief = [{ id: 'attBrief00000001', filename: 'Zugangsbrief_Klient_L00042.pdf', url: 'https://example.invalid/geheim.pdf', type: 'application/pdf' }];
  const patient = {
    id: PID,
    fields: {
      Name: 'Erika Mustermann', Anschrift: 'Musterstraße 12, 73207 Plochingen', Kunden_Nr: 'L00042', Session_Token: TOKEN, Login_Code: 583921,
      Zugangsbrief: 'Senden', 'Zugangsbrief Stand': 'Brief erstellt (13.12.2026, 08:15 Uhr)', Zugangsbrief_PDF: brief,
      'Zugangs-Brief neu': 'Gesendet', 'ZUGANGSBRIEF (PDF) alt': brief, 'Umbenanntes Feld': brief,
      Dokumente: 'bleibt', Foto: [{ id: 'attFoto000000001', filename: 'portraet.jpg', url: 'https://example.invalid/foto.jpg' }],
    },
  };
  airtableAttrappe(async (a) => {
    if (a.methode === 'PATCH') return antwort(200, {});
    if (a.tabelle === PATIENTEN) return antwort(200, { records: [patient] });
    return antwort(200, { records: [] });
  });
  const res = antwortObjekt();
  await appData(appAnfrage({ token: TOKEN }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data.patienten_daten.fields, {
    Name: 'Erika Mustermann', Anschrift: 'Musterstraße 12, 73207 Plochingen', Kunden_Nr: 'L00042', Dokumente: 'bleibt', Foto: patient.fields.Foto,
  });
  const json = JSON.stringify(res.body);
  for (const geheim of ['Zugangsbrief', 'geheim.pdf', '583921', 'Brief erstellt']) assert.equal(json.includes(geheim), false, geheim);
  assert.equal(Object.keys(patient.fields).length, 13, 'Original bleibt unverändert');

  assert.deepEqual(zg.zugangsbriefFelder(patient.fields), ['Zugangsbrief', 'Zugangsbrief Stand', 'Zugangsbrief_PDF', 'Zugangs-Brief neu', 'ZUGANGSBRIEF (PDF) alt', 'Umbenanntes Feld']);
  assert.deepEqual(zg.zugangsbriefFelder({ Name: 'x', Brief: 'y', Zugang: 'z', Anhang: [{ filename: 'Rechnung.pdf' }], Liste: ['Zugangsbrief'] }), []);
  assert.deepEqual(zg.zugangsbriefFelder(undefined), []);
  for (const feld of ['Zugangsbrief', 'Zugangsbrief Stand', 'Zugangsbrief_PDF']) assert.ok(INTERNE_FELDER.patient.includes(feld), `${feld} steht zusätzlich auf der Sperrliste`);
});

test('Abgrenzung: Brief und PIN verarbeitet nur /api/zugangsbrief; Antworten tragen nur Status; nichts wird protokolliert', () => {
  const apiDateien = readdirSync(new URL('../api/', import.meta.url)).filter((d) => d.endsWith('.js'));
  const importiert = (datei, modul) => new RegExp(`from '\\./${modul.replace('.', '\\.')}'`).test(lies(`api/${datei}`));
  assert.deepEqual(apiDateien.filter((d) => importiert(d, '_zugangsbrief.js')), ['zugangsbrief.js'], 'den Brief erzeugt nur der Hook');
  assert.deepEqual(apiDateien.filter((d) => importiert(d, '_brieflogo.js')), ['_zugangsbrief.js']);
  assert.deepEqual(apiDateien.filter((d) => importiert(d, '_zugang.js')).sort(), ['_zugangsbrief.js', 'app-data.js', 'zugangsbrief.js']);
  // app-data nutzt aus _zugang.js nur den Schutz – nie PIN-Regeln oder Feld-IDs
  assert.match(lies('api/app-data.js'), /import \{ zugangsbriefFelder \} from '\.\/_zugang\.js';/);
  // Die Feld-IDs von Login_Code stehen nur in _zugang.js
  for (const id of [K.pin, M.pin, K.pdf, M.pdf]) {
    assert.deepEqual(apiDateien.filter((d) => lies(`api/${d}`).includes(id)), ['_zugang.js'], id);
  }
  // Der Hook schreibt nichts in ein Log und antwortet nur mit status/message
  const hookQuelle = lies('api/zugangsbrief.js');
  for (const quelle of [hookQuelle, lies('api/_zugang.js'), lies('api/_zugangsbrief.js')]) assert.equal(/console\./.test(quelle), false);
  const antworten = [...hookQuelle.matchAll(/\.json\(\{([^}]*)\}\)/g)].map((m) => m[1]);
  assert.equal(antworten.length, 7);
  for (const a of antworten) assert.match(a, /^ status: '(error|skipped|rejected|success)'(, message: '[^']*')? $/);
  // Der Brief geht nicht über den Alarm-/Mail-Dienst des Servers – den Versand übernimmt Airtable
  assert.equal(/resend|sendAlert|sendInfoCopy|sendProblem|reportError/i.test(hookQuelle.replace(/^\/\/.*$/gm, '')), false);
  // QR-Bibliothek: genau diese Version (das Muster ist gegen sie geprüft)
  const paket = JSON.parse(lies('package.json'));
  assert.equal(paket.dependencies.qr, '0.7.2');
});
