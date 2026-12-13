// Zugangsbrief als PDF (A4 hoch, eine Seite, DIN-5008-nah, passend fürs Fensterkuvert): Briefkopf,
// Anschrift, Zugangsdaten-Kasten (Anmelde-Nummer + PIN), QR-Code zur App und drei Schritte.
//
// Der Brief für Klienten ist Zeichen für Zeichen und Punkt für Punkt der bisherige Brief aus dem
// Brief-Lauf (zugangsdaten_generator.py, Stand 02.12.2026 – ohne Personennamen im Absender): gleiche
// Texte, Maße, Farben, Zeilenumbrüche und derselbe QR-Code. Der Brief für Mitarbeiter hat denselben
// Aufbau mit eigenen Texten („Mitarbeiter-ID“, „Ich bin Mitarbeiter“). Reine Logik ohne Netz – die Tests
// prüfen das PDF gegen die Maße des bisherigen Briefs.
import {
  PDFDocument, StandardFonts, rgb,
  pushGraphicsState, popGraphicsState, setFillingColor, setStrokingColor, setLineWidth,
  moveTo, lineTo, appendBezierCurve, closePath, fillAndStroke, rectangle, fill,
} from 'pdf-lib';
import encodeQR from 'qr';
import { pdfText, druckbreite } from './_pdftext.js';
import { BRIEFLOGO_B64, BRIEFLOGO_BREITE, BRIEFLOGO_HOEHE } from './_brieflogo.js';
import { briefAnrede, anschriftZeilen } from './_zugang.js';

// Adresse der App im QR-Code. Gedruckte QR-Codes lassen sich nicht mehr ändern – deshalb steht die
// Adresse fest im Code (kein Schalter in Vercel), und die Tests prüfen den QR-Code Punkt für Punkt.
// Sobald app.wunschlos-pflege.de erreichbar ist, hier umstellen (GEPRUEFTE_ADRESSEN kennt sie schon).
export const APP_URL = 'https://pflege-app-roan.vercel.app';
export const GEPRUEFTE_ADRESSEN = ['https://pflege-app-roan.vercel.app', 'https://app.wunschlos-pflege.de'];
export const HILFE_TELEFON = '+49 (0)7153 4064165';

const ABSENDER_NAME = 'Wunschlos Pflege';
const ABSENDER_STRASSE = 'Brühlstraße 1';
const ABSENDER_ORT = '73207 Plochingen';

// --- Maße (wie im bisherigen Brief: Millimeter, 1 mm = 72/25,4 pt) ---------------------------------
export const MM = 72 / 25.4;
export const SEITE = { breite: 210 * MM, hoehe: 297 * MM };
export const RAND_LINKS = 25 * MM;
export const RAND_RECHTS = 20 * MM;
export const TEXTBREITE = SEITE.breite - RAND_LINKS - RAND_RECHTS;
export const QR_GROESSE = 30 * MM;      // QR-Code samt hellem Rand (4 Felder ringsum)
export const QR_RAND = 4;
export const FENSTER_BREITE = 80 * MM;  // nutzbare Breite im Fenster des Kuverts
const FUSS_OBEN = 13 * MM;              // Oberkante der Fußzeile
const UNTEN_GRENZE = FUSS_OBEN + 2 * MM; // tiefer darf der Brieftext nicht reichen
const KLEINSTE_LUFT = 0.3;              // so weit dürfen die Abstände höchstens schrumpfen

const farbe = (hex) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
const SAND = farbe('#dccfbc');
const SAND_DUNKEL = farbe('#b5a48b');
const CREME = farbe('#F9F7F4');
const TEXT = farbe('#4A4A4A');
const TEXT_HELL = farbe('#8a8a8a');
const MARKE = farbe('#bbbbbb');
const FENSTERLINIE = farbe('#cccccc');
const WEISS = rgb(1, 1, 1);
const SCHWARZ = rgb(0, 0, 0);

// --- Texte ----------------------------------------------------------------------------------------
// <b>…</b> = fett. Der Klienten-Brief ist wortgleich mit dem bisherigen Brief.
export const BRIEFTEXTE = {
  klient: {
    betreff: 'Ihr persönlicher Zugang zum Wunschlos Klienten-Portal',
    einleitung: 'mit unserem neuen Klienten-Portal möchten wir den Kontakt zu uns für Sie so einfach '
      + 'wie möglich machen: Sie sehen jederzeit Ihre geplanten Besuche, können Termine bestätigen '
      + 'oder Wünsche mitteilen und erhalten Dokumente wie Leistungsnachweise und Rechnungen digital '
      + '– mit der Möglichkeit, diese direkt auf dem Handy zu unterschreiben. '
      + 'Die Nutzung ist <b>freiwillig und kostenlos</b>; auf Wunsch erhalten Sie alle Unterlagen '
      + 'selbstverständlich weiterhin in Papierform.',
    nummer: 'Kunden-Nr:',
    einrichten: 'So richten Sie das Portal auf Ihrem Handy ein:',
    schritte: [
      '<b>1.</b>  QR-Code links mit der Handy-Kamera scannen und den angezeigten Link öffnen.',
      '<b>2.</b>  Die Seite als App auf dem Startbildschirm speichern (siehe beiliegende Anleitung).',
      '<b>3.</b>  Mit Kunden-Nr und PIN anmelden (das L ist vorgegeben).',
    ],
    hinweis: '<b>Wichtig:</b> Ihre PIN ist nur für Sie bestimmt – bitte geben Sie sie nicht weiter. '
      + 'Unsere Mitarbeiterinnen und Mitarbeiter werden Sie niemals nach Ihrer PIN fragen. '
      + `Bei Verlust der Zugangsdaten erhalten Sie unter ${HILFE_TELEFON} neue.`,
    hilfe: 'Bei Fragen zur Einrichtung helfen wir Ihnen gerne – auch gemeinsam mit Ihren Angehörigen.',
    anlage: 'Anlage: Schritt-für-Schritt-Anleitung zur Installation',
  },
  mitarbeiter: {
    betreff: 'Ihr persönlicher Zugang zur Wunschlos Mitarbeiter-App',
    einleitung: 'mit der Wunschlos Mitarbeiter-App haben Sie alles Wichtige für Ihre Arbeit auf dem Handy: '
      + 'Ihren Dienstplan mit allen Einsätzen und Adressen, Ihre Arbeitszeiten und Lohnabrechnungen sowie '
      + 'Urlaub und Krankmeldung. Über Neuigkeiten informiert Sie die App direkt auf dem Handy. '
      + '<b>Bitte richten Sie die App gleich ein</b> – das dauert nur wenige Minuten.',
    nummer: 'Mitarbeiter-ID:',
    einrichten: 'So richten Sie die App auf Ihrem Handy ein:',
    schritte: [
      '<b>1.</b>  QR-Code links mit der Handy-Kamera scannen und den angezeigten Link öffnen.',
      '<b>2.</b>  Die Seite als App auf dem Startbildschirm speichern (siehe beiliegende Anleitung) – '
        + 'auf dem iPhone kommen Mitteilungen nur so an.',
      '<b>3.</b>  „Ich bin Mitarbeiter“ wählen und mit Mitarbeiter-ID und PIN anmelden.',
    ],
    hinweis: '<b>Wichtig:</b> Ihre Zugangsdaten sind nur für Sie bestimmt – bitte geben Sie sie nicht weiter. '
      + 'In der App sehen Sie Daten unserer Klientinnen und Klienten; sie unterliegen der Schweigepflicht. '
      + `Bei Verlust des Handys oder der Zugangsdaten melden Sie sich bitte sofort unter ${HILFE_TELEFON}.`,
    hilfe: 'Bei Fragen zur Einrichtung helfen wir Ihnen gerne.',
    anlage: 'Anlage: Schritt-für-Schritt-Anleitung zur Installation',
  },
};

// --- QR-Code --------------------------------------------------------------------------------------
/**
 * QR-Code der Adresse als Raster aus true (dunkel) / false (hell), Fehlerkorrektur M, mit hellem Rand
 * von 4 Feldern ringsum – dasselbe Muster wie auf den bisherigen Briefen.
 */
export function qrRaster(adresse = APP_URL) {
  return encodeQR(adresse, 'raw', { ecc: 'medium', border: QR_RAND });
}

/** Dunkle Felder zeilenweise zu Streifen zusammengefasst: [{ zeile, spalte, anzahl }]. */
export function qrStreifen(raster) {
  const streifen = [];
  raster.forEach((reihe, zeile) => {
    let start = -1;
    for (let spalte = 0; spalte <= reihe.length; spalte += 1) {
      const dunkel = spalte < reihe.length && reihe[spalte];
      if (dunkel && start < 0) start = spalte;
      if (!dunkel && start >= 0) { streifen.push({ zeile, spalte: start, anzahl: spalte - start }); start = -1; }
    }
  });
  return streifen;
}

// --- Absätze --------------------------------------------------------------------------------------
/** '<b>fett</b> normal' -> [{ text, fett }]. Eine Liste solcher Stücke bleibt, wie sie ist (keine Auszeichnung). */
export function stuecke(markup) {
  if (Array.isArray(markup)) return markup.map((s) => ({ text: String(s.text), fett: !!s.fett })).filter((s) => s.text);
  const liste = [];
  let fett = false;
  for (const teil of String(markup).split(/(<b>|<\/b>)/)) {
    if (teil === '<b>') fett = true;
    else if (teil === '</b>') fett = false;
    else if (teil) liste.push({ text: teil, fett });
  }
  return liste;
}

/**
 * Bricht einen Absatz um wie der bisherige Brief: Wörter füllen die Zeile, solange sie passen; ein
 * Leerzeichen gehört zur Schrift des Stücks, in dem es steht. Ein Wort, das allein breiter ist als die
 * Zeile, wird geteilt – nichts ragt je über den Rand. Ergebnis: Zeilen aus Läufen [{ text, fett, breite }].
 */
export function umbrechen(markup, breite, size, schriften) {
  const weite = (t, fett) => druckbreite(t, fett ? schriften.fett : schriften.normal, size);
  // 1) Wörter: Folgen ohne Leerzeichen, auch über einen Schriftwechsel hinweg („kostenlos“ fett + „;“)
  const woerter = [];
  let wort = null;
  let leerFett = false;
  for (const s of stuecke(markup)) {
    for (const teil of pdfText(s.text).split(/( +)/)) {
      if (!teil) continue;
      if (teil[0] === ' ') { wort = null; leerFett = s.fett; continue; }
      if (!wort) { wort = { teile: [], breite: 0, leerFett }; woerter.push(wort); }
      wort.teile.push({ text: teil, fett: s.fett });
      wort.breite += weite(teil, s.fett);
    }
  }
  // 2) überbreite Wörter in Stücke teilen, die in eine Zeile passen
  const passend = [];
  for (const w of woerter) {
    if (w.breite <= breite) { passend.push(w); continue; }
    let stueck = { teile: [], breite: 0, leerFett: w.leerFett };
    for (const t of w.teile) {
      for (const zeichen of t.text) {
        const b = weite(zeichen, t.fett);
        if (stueck.teile.length && stueck.breite + b > breite) { passend.push(stueck); stueck = { teile: [], breite: 0, leerFett: t.fett, ohneLeer: true }; }
        const letzter = stueck.teile[stueck.teile.length - 1];
        if (letzter && letzter.fett === t.fett) letzter.text += zeichen; else stueck.teile.push({ text: zeichen, fett: t.fett });
        stueck.breite += b;
      }
    }
    passend.push(stueck);
  }
  // 3) Zeilen füllen
  const zeilen = [];
  let zeile = [];
  let zeilenBreite = 0;
  for (const w of passend) {
    const leer = w.ohneLeer ? 0 : weite(' ', w.leerFett);
    if (zeile.length && zeilenBreite + leer + w.breite > breite) { zeilen.push(zeile); zeile = []; zeilenBreite = 0; }
    if (zeile.length) {
      if (!w.ohneLeer) zeile.push({ text: ' ', fett: w.leerFett });
      zeilenBreite += leer;
    }
    for (const t of w.teile) zeile.push({ text: t.text, fett: t.fett });
    zeilenBreite += w.breite;
  }
  if (zeile.length) zeilen.push(zeile);
  // 4) gleiche Schrift nebeneinander zu einem Lauf verbinden
  return zeilen.map((teile) => {
    const laeufe = [];
    for (const t of teile) {
      const letzter = laeufe[laeufe.length - 1];
      if (letzter && letzter.fett === t.fett) letzter.text += t.text; else laeufe.push({ text: t.text, fett: t.fett });
    }
    return laeufe.map((l) => ({ ...l, breite: weite(l.text, l.fett) }));
  });
}

// --- Zeichnen -------------------------------------------------------------------------------------
// ctx.seite fehlt beim Ausmessen (erster Durchgang) – dann wird nur gerechnet, nichts gezeichnet.
function schreibe(ctx, text, x, y, size, { fett = false, farbe: f = TEXT, rechts = false } = {}) {
  if (!ctx.seite) return;
  const font = fett ? ctx.fett : ctx.normal;
  const t = pdfText(text);
  ctx.seite.drawText(t, { x: rechts ? x - druckbreite(t, font, size) : x, y, size, font, color: f });
}

/** Absatz mit Oberkante yOben; erste Grundlinie = yOben − Schriftgröße. Gibt die Unterkante zurück. */
function absatz(ctx, markup, x, yOben, breite, { size = 10.5, leading = 15, farbe: f = TEXT } = {}) {
  const zeilen = umbrechen(markup, breite, size, ctx);
  if (ctx.seite) {
    zeilen.forEach((zeile, i) => {
      let cx = x;
      for (const lauf of zeile) {
        ctx.seite.drawText(lauf.text, { x: cx, y: yOben - size - i * leading, size, font: lauf.fett ? ctx.fett : ctx.normal, color: f });
        cx += lauf.breite;
      }
    });
  }
  return yOben - zeilen.length * leading;
}

function linie(ctx, x1, y1, x2, y2, staerke, f) {
  if (ctx.seite) ctx.seite.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: staerke, color: f });
}

/** Rechteck mit runden Ecken, gefüllt und mit Rahmen (Bogen wie im bisherigen Brief). */
function rundRechteck(ctx, x, y, w, h, r, fuellung, rand, randbreite = 0.8) {
  if (!ctx.seite) return;
  const t = 0.4472 * r;
  ctx.seite.pushOperators(
    pushGraphicsState(),
    setFillingColor(fuellung), setStrokingColor(rand), setLineWidth(randbreite),
    moveTo(x + r, y),
    lineTo(x + w - r, y),
    appendBezierCurve(x + w - t, y, x + w, y + t, x + w, y + r),
    lineTo(x + w, y + h - r),
    appendBezierCurve(x + w, y + h - t, x + w - t, y + h, x + w - r, y + h),
    lineTo(x + r, y + h),
    appendBezierCurve(x + t, y + h, x, y + h - t, x, y + h - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + t, x + t, y, x + r, y),
    closePath(),
    fillAndStroke(),
    popGraphicsState(),
  );
}

/** QR-Code: alle dunklen Streifen in EINEM Pfad (eine Füllung -> keine hellen Haarlinien dazwischen). */
function qrZeichnen(ctx, raster, x, yUnten, groesse) {
  if (!ctx.seite) return;
  const feld = groesse / raster.length;
  const yOben = yUnten + groesse;
  ctx.seite.pushOperators(
    pushGraphicsState(),
    setFillingColor(SCHWARZ),
    ...qrStreifen(raster).map((s) => rectangle(x + s.spalte * feld, yOben - (s.zeile + 1) * feld, s.anzahl * feld, feld)),
    fill(),
    popGraphicsState(),
  );
}

/**
 * Zeile im Anschriftfeld: 11 pt; eine überlange Zeile (sehr langer Name, lange Straße) wird kleiner
 * gesetzt, bis sie ins Fenster des Kuverts passt – nie kleiner als 7 pt. Reicht auch das nicht, endet
 * sie mit „…“ (der volle Name steht in der Anrede).
 */
export function fensterZeile(zeile, font) {
  const text = pdfText(zeile);
  const volleBreite = druckbreite(text, font, 11);
  if (volleBreite <= FENSTER_BREITE) return { text, size: 11 };
  const passend = 11 * FENSTER_BREITE / volleBreite;
  if (passend >= 7) return { text, size: passend };
  const zeichen = [...text];
  while (zeichen.length > 1 && druckbreite(`${zeichen.join('').trimEnd()}…`, font, 7) > FENSTER_BREITE) zeichen.pop();
  return { text: `${zeichen.join('').trimEnd()}…`, size: 7 };
}

/**
 * Zeichnet (oder misst) den Brief. luftFaktor staucht die Abstände zwischen den Blöcken; 1 = Maße des
 * bisherigen Briefs. Gibt die Unterkante des letzten Textes über der Fußzeile zurück.
 */
function briefZeichnen(ctx, brief, luftFaktor) {
  const t = BRIEFTEXTE[brief.art];
  const ml = RAND_LINKS;
  const rechts = SEITE.breite - RAND_RECHTS;
  const breite = TEXTBREITE;
  const H = SEITE.hoehe;
  const luft = (mm) => mm * MM * luftFaktor;

  // Falz- und Lochmarken
  for (const ym of [105 * MM, 210 * MM]) linie(ctx, 4 * MM, H - ym, 9 * MM, H - ym, 0.4, MARKE);
  linie(ctx, 4 * MM, H / 2, 8 * MM, H / 2, 0.4, MARKE);

  // Briefkopf: Logo links, Absender rechts, Linie darunter
  let y = H - 16 * MM;
  if (ctx.seite) {
    const lh = 12.5 * MM;
    ctx.seite.drawImage(ctx.logo, { x: ml, y: y - lh, width: lh * BRIEFLOGO_BREITE / BRIEFLOGO_HOEHE, height: lh });
  }
  schreibe(ctx, ABSENDER_NAME, rechts, y - 4 * MM, 8.5, { farbe: TEXT_HELL, rechts: true });
  schreibe(ctx, `${ABSENDER_STRASSE} · ${ABSENDER_ORT}`, rechts, y - 8 * MM, 8.5, { farbe: TEXT_HELL, rechts: true });
  linie(ctx, ml, y - 14 * MM, rechts, y - 14 * MM, 1.2, SAND);

  // Anschriftfeld (Position des Fensters im Kuvert)
  const yAbs = H - 50 * MM;
  schreibe(ctx, `${ABSENDER_NAME} · ${ABSENDER_STRASSE} · ${ABSENDER_ORT}`, ml, yAbs, 7, { farbe: TEXT_HELL });
  linie(ctx, ml, yAbs - 1.5 * MM, ml + 72 * MM, yAbs - 1.5 * MM, 0.3, FENSTERLINIE);
  let yz = yAbs - 7 * MM;
  for (const zeile of anschriftZeilen(brief)) {
    const { text, size } = fensterZeile(zeile, ctx.normal);
    schreibe(ctx, text, ml, yz, size);
    yz -= 5.2 * MM;
  }

  // Datum, Betreff
  schreibe(ctx, `Plochingen, ${brief.datum}`, rechts, H - 92 * MM, 10, { rechts: true });
  y = H - 100 * MM;
  schreibe(ctx, t.betreff, ml, y, 12, { fett: true });

  // Anrede + Einleitung
  y -= luft(9);
  y = absatz(ctx, [{ text: briefAnrede(brief) }], ml, y, breite);
  y = absatz(ctx, t.einleitung, ml, y - luft(4), breite);

  // Zugangsdaten-Kasten
  y -= luft(6);
  const boxH = 24 * MM;
  rundRechteck(ctx, ml, y - boxH, breite, boxH, 3 * MM, CREME, SAND);
  schreibe(ctx, 'IHRE PERSÖNLICHEN ZUGANGSDATEN', ml + 6 * MM, y - 6.5 * MM, 9, { fett: true, farbe: SAND_DUNKEL });
  schreibe(ctx, '– bitte gut aufbewahren –', ml + breite - 6 * MM, y - 6.5 * MM, 8.5, { farbe: TEXT_HELL, rechts: true });
  const xPin = ml + breite / 2 + 2 * MM;
  schreibe(ctx, t.nummer, ml + 6 * MM, y - 15 * MM, 11);
  schreibe(ctx, 'PIN:', xPin, y - 15 * MM, 11);
  // Anmelde-Nummer und PIN Zeichen für Zeichen mit weitem Abstand – gut lesbar, nichts verrutscht
  [...String(brief.nummer)].forEach((zeichen, i) => schreibe(ctx, zeichen, ml + 6 * MM + i * 6.2 * MM, y - 21.5 * MM, 16, { fett: true }));
  [...String(brief.pin)].forEach((zeichen, i) => schreibe(ctx, zeichen, xPin + i * 6.2 * MM, y - 21.5 * MM, 16, { fett: true }));
  y -= boxH;

  // Einrichtung: QR-Code links, drei Schritte rechts
  y -= luft(6);
  schreibe(ctx, t.einrichten, ml, y, 11.5, { fett: true });
  y -= luft(4);
  const qrX = ml + 1 * MM;
  rundRechteck(ctx, qrX - 2 * MM, y - QR_GROESSE - 4 * MM, QR_GROESSE + 4 * MM, QR_GROESSE + 4 * MM, 2 * MM, WEISS, SAND);
  qrZeichnen(ctx, ctx.qr, qrX, y - QR_GROESSE - 2 * MM, QR_GROESSE);
  const sx = qrX + QR_GROESSE + 8 * MM;
  const sb = breite - (sx - ml);
  let ys = y - 2 * MM;
  for (const schritt of t.schritte) ys = absatz(ctx, schritt, sx, ys, sb, { size: 10, leading: 13.5 }) - luft(2.5);
  const adresseUnten = absatz(ctx, `Adresse zum Eintippen: <b>${brief.adresse.replace('https://', '')}</b>`, sx, ys - luft(1), sb, { size: 9, farbe: TEXT_HELL });
  // Der nächste Block beginnt unter dem tieferen Element (QR-Kasten oder Schritte)
  y = Math.min(y - QR_GROESSE - 4 * MM, adresseUnten) - luft(4);

  // Sicherheitshinweis, Hilfe, Gruß
  y = absatz(ctx, t.hinweis, ml, y, breite, { size: 9.5, leading: 13 });
  y = absatz(ctx, t.hilfe, ml, y - luft(3), breite);
  y = absatz(ctx, 'Mit freundlichen Grüßen', ml, y - luft(5), breite);
  y = absatz(ctx, `<b>${ABSENDER_NAME}</b>`, ml, y - luft(5), breite);
  const unten = absatz(ctx, t.anlage, ml, y - luft(4), breite, { size: 9, farbe: TEXT_HELL });

  // Fußzeile Datenschutz (eine Zeile am unteren Rand)
  absatz(ctx, `Verantwortlich für die Datenverarbeitung: ${ABSENDER_NAME}, ${ABSENDER_STRASSE}, ${ABSENDER_ORT}. Datenschutzinfos auf Anfrage.`,
    ml, FUSS_OBEN, breite, { size: 7, leading: 9, farbe: TEXT_HELL });
  return unten;
}

/**
 * Abstände für diesen Brief: 1 (Maße des bisherigen Briefs), solange alles über die Fußzeile passt.
 * Nur wenn ein Text ungewöhnlich lang ist (z. B. ein Name über zwei Zeilen), schrumpfen die Abstände
 * zwischen den Blöcken gerade so weit, dass nichts in die Fußzeile läuft.
 */
export function luftFaktorFuer(ctx, brief) {
  const messen = { ...ctx, seite: null };
  const passt = (faktor) => briefZeichnen(messen, brief, faktor) >= UNTEN_GRENZE;
  if (passt(1)) return 1;
  if (!passt(KLEINSTE_LUFT)) return KLEINSTE_LUFT;
  // KLEINSTE_LUFT passt, 1 nicht: den größten Faktor dazwischen suchen, der noch passt
  let gut = KLEINSTE_LUFT;
  let zuGross = 1;
  for (let i = 0; i < 20; i += 1) {
    const mitte = (gut + zuGross) / 2;
    if (passt(mitte)) gut = mitte; else zuGross = mitte;
  }
  return gut;
}

/**
 * Erzeugt den Zugangsbrief.
 * brief: { art: 'klient'|'mitarbeiter', anrede: 'Frau'|'Herr'|'', name, anschrift, nummer, pin, datum: 'TT.MM.JJJJ' }
 * Rückgabe: Uint8Array (PDF, eine Seite A4).
 */
export async function erstelleZugangsbriefPdf(brief) {
  if (!BRIEFTEXTE[brief.art]) throw new Error('Zugangsbrief: unbekannte Art');
  const adresse = brief.adresse || APP_URL;
  const daten = { ...brief, adresse };
  const pdf = await PDFDocument.create();
  pdf.setTitle('Zugangsbrief Wunschlos Pflege');
  pdf.setAuthor(ABSENDER_NAME);
  pdf.setCreator('Wunschlos Pflege App');
  pdf.setProducer('Wunschlos Pflege App (pdf-lib)');
  pdf.setLanguage('de-DE');
  const ctx = {
    normal: await pdf.embedFont(StandardFonts.Helvetica),
    fett: await pdf.embedFont(StandardFonts.HelveticaBold),
    logo: await pdf.embedPng(Buffer.from(BRIEFLOGO_B64, 'base64')),
    qr: qrRaster(adresse),
    seite: null,
  };
  const luftFaktor = luftFaktorFuer(ctx, daten);
  ctx.seite = pdf.addPage([SEITE.breite, SEITE.hoehe]);
  briefZeichnen(ctx, daten, luftFaktor);
  return pdf.save();
}
