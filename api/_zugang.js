// Zugang zu den Apps – Regeln für den Zugangsbrief: PIN, Kunden-Nr, Name, Anrede, Anschrift und die
// Spalten in Airtable. Reine Logik ohne Netz und ohne PDF, damit auch /api/app-data sie nutzen kann,
// ohne die PDF-Bibliothek zu laden.
//
// Ablauf (Wunsch der Geschäftsleitung 13.12.2026): Das Büro wählt beim Klienten oder Mitarbeiter in der
// Spalte „Zugangsbrief“ die Auswahl „Senden“ -> Airtable-Automation -> /api/zugangsbrief erzeugt den
// Brief (QR-Code, Anmelde-Nummer, PIN), legt ihn in „Zugangsbrief_PDF“ ab und stellt die Spalte auf
// „Wird gesendet“ -> eine zweite Automation schickt ihn als Anhang an info@wunschlos-pflege.de, stellt
// „Gesendet“ ein und leert das Feld wieder.
import { randomInt } from 'node:crypto';
import { TABLES } from './_lib.js';

// Felder über ihre ID (umbenennungsfest). Namen stehen als Kommentar daneben.
export const ZUGANG = {
  klient: {
    tabelle: TABLES.PATIENTEN,
    name: 'fldaX7cM7IbVEMVkE',        // Name
    nameVoll: 'fldcwttUCVJCSCRni',    // Name vollständig (leer = „Name“ gilt)
    anschrift: 'fldjaj8kzVoSPA5xQ',   // Anschrift („Straße, PLZ Ort“)
    anrede: 'fld2SUHogBYzc6lAa',      // Anrede (Frau/Herr)
    nummer: 'fldXMESs5rOxFPC3b',      // Kunden_Nr (z. B. L00042)
    pin: 'fldWNrVW6mMNpKBVJ',         // Login_Code
    auftrag: 'fldP27CTD824PB5hU',     // Zugangsbrief (Senden / Wird gesendet / Gesendet / Fehler)
    stand: 'fldlpYePlq0dAB9qI',       // Zugangsbrief Stand
    pdf: 'fldfZ7ABJK5NLrHAy',         // Zugangsbrief_PDF (intern, nur für den Versand)
  },
  mitarbeiter: {
    tabelle: TABLES.PERSONAL,
    name: 'fld8SZxbFR0l5CpWt',        // Name (Kurzform „Vorname N.“)
    nameVoll: 'fldC1jpCqrxqoUn1M',    // Name_Vollständig
    anschrift: 'fldegEf4f3ipnKkcj',   // Anschrift
    anrede: 'fldz13d4HB6MAlwJF',      // Anrede (Frau/Herr)
    nummer: 'fldtLyzcVzN5ublZC',      // Anmelde_ID (Formel 90000 + laufende Nummer)
    pin: 'fldAu5062T550aBaP',         // Login_Code
    aktiv: 'fldZMKSFJ73AkKtW6',       // Aktiv (ohne Haken keine Anmeldung)
    auftrag: 'fldMlKbmd7OJoDkS3',     // Zugangsbrief (Senden / Wird gesendet / Gesendet / Fehler)
    stand: 'fldKRD4p0knQMuQTy',       // Zugangsbrief Stand
    pdf: 'fldp5dMzIb8woxoWi',         // Zugangsbrief_PDF (intern, nur für den Versand)
  },
};

// Auswahl der Spalte „Zugangsbrief“: Das Büro wählt nur „Senden“; alles Weitere stellt das System ein.
export const AUFTRAG_SENDEN = 'Senden';
export const AUFTRAG_VERSAND = 'Wird gesendet'; // Brief liegt bereit -> Auslöser der Versand-Automation
export const AUFTRAG_FEHLER = 'Fehler';

// Airtable liefert Auswahl und Text je nach Abfrage als Text, als Objekt mit „name“ oder als Liste.
const text = (v) => {
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join(' ');
  if (v && typeof v === 'object') return text(v.name);
  return v === undefined || v === null ? '' : String(v);
};
const einzeilig = (v) => text(v).replace(/\s+/g, ' ').trim();

/** Steht die Spalte „Zugangsbrief“ gerade auf „Senden“? Nur dann wird ein Brief erzeugt. */
export function istSenden(wert) {
  return einzeilig(wert).toLowerCase() === AUFTRAG_SENDEN.toLowerCase();
}

// --- PIN ------------------------------------------------------------------------------------------
export const PIN_LAENGE = 6;
export const PIN_MAX_LAENGE = 12; // so viele Zeichen passen im Brief neben die Anmelde-Nummer

/** Leicht zu erratende PINs: lauter gleiche Ziffern, auf- oder absteigende Folgen, wiederholte Muster. */
export function istSchwachePin(pin) {
  const z = String(pin);
  if (/^(\d)\1+$/.test(z)) return true;                       // 111111
  if (/^(\d\d)\1+$/.test(z) || /^(\d\d\d)\1+$/.test(z)) return true; // 121212, 123123
  let auf = true;
  let ab = true;
  for (let i = 1; i < z.length; i += 1) {
    const schritt = Number(z[i]) - Number(z[i - 1]);
    if (schritt !== 1) auf = false;
    if (schritt !== -1) ab = false;
  }
  return auf || ab;                                           // 123456, 987654
}

/**
 * Neue PIN: 6 Ziffern, kryptografisch sicher gewürfelt, ohne führende Null (das Feld Login_Code ist
 * eine Zahl – eine führende Null ginge verloren) und nie eine leicht zu erratende.
 * zufall(min, max) liefert eine ganze Zahl in [min, max) – im Betrieb crypto.randomInt.
 */
export function neuePin(zufall = randomInt) {
  for (;;) {
    let pin = String(zufall(1, 10));
    for (let i = 1; i < PIN_LAENGE; i += 1) pin += String(zufall(0, 10));
    if (!istSchwachePin(pin)) return pin;
  }
}

/**
 * PIN aus dem Feld Login_Code: { leer: true } (noch keine vergeben), { pin: '583921' } oder
 * { fehler } – eine vorhandene PIN bleibt immer, wie sie ist (der Klient kennt sie schon).
 */
export function pinAusFeld(wert) {
  if (wert === undefined || wert === null || wert === '' || wert === 0) return { leer: true };
  const zahl = typeof wert === 'number' ? wert : Number(String(wert).trim());
  if (!Number.isSafeInteger(zahl) || zahl <= 0 || String(zahl).length > PIN_MAX_LAENGE) {
    return { fehler: 'Die PIN ist keine gültige Zahl. Bitte die PIN löschen (dann wird eine neue vergeben) oder berichtigen.' };
  }
  return { pin: String(zahl) };
}

// --- Kunden-Nr ------------------------------------------------------------------------------------
// Die Klienten-App setzt ein festes „L“ vor die getippten Ziffern und sucht genau diese Nummer
// (api/patient-login.js). Anmelden kann sich deshalb nur, wessen Kunden-Nr exakt „L“ + Ziffern ist –
// ohne Leerzeichen, mit großem L. Alles andere bekäme einen Brief, mit dem die Anmeldung scheitert.
const KUNDEN_NR = /^L\d{1,10}$/;
export function kundenNrPruefen(wert) {
  const roh = text(wert);
  if (!roh.trim()) return { fehler: 'Die Kunden-Nr fehlt.' };
  if (!KUNDEN_NR.test(roh)) {
    return { fehler: 'Die Kunden-Nr muss genau die Form „L“ + Ziffern haben (z. B. L00042, großes L, ohne Leerzeichen).' };
  }
  return { nummer: roh };
}

// --- Name, Anrede, Anschrift ----------------------------------------------------------------------
// Adelsprädikate und Namenszusätze gehören zum Nachnamen („Frau von der Heide“). Erkannt werden sie
// nur klein geschrieben – so bleibt ein zweiter Vorname wie „Van“ oder „Di“ ein Vorname.
const NAMENSZUSATZ = new Set(['von', 'vom', 'van', 'de', 'der', 'den', 'dem', 'del', 'della', 'di', 'da', 'dos', 'du', 'la', 'le', 'zu', 'zur', 'zum', 'ten', 'ter', 'auf']);
const TITEL = /^(prof|dr)\.?$/i;

/**
 * „Erika Mustermann“ -> Vorname „Erika“, Nachname „Mustermann“ (letztes Wort = Nachname, wie im
 * bisherigen Brief). Zusätzlich: Titel am Anfang („Dr.“, „Prof.“) und klein geschriebene Namenszusätze
 * vor dem Nachnamen. kurz = der Name ist nur die Kurzform „Vorname N.“ – dann gibt es keinen
 * Nachnamen für „Sehr geehrte Frau …“.
 */
export function teileName(voll) {
  const alle = einzeilig(voll).split(' ').filter(Boolean);
  const anzeige = alle.join(' ');
  let rest = alle.slice();
  const titel = [];
  // Abkürzungen mit Punkt am Anfang sind Titel („Dr.“, „Prof.“, auch „med.“, „Dipl.-Ing.“): Sie gehören
  // nicht zum Vornamen; in die Anrede kommen nur „Prof.“ und „Dr.“.
  while (rest.length > 1 && rest[0].length > 1 && rest[0].endsWith('.')) {
    if (TITEL.test(rest[0])) titel.push(rest[0][0].toUpperCase() + rest[0].slice(1));
    rest = rest.slice(1);
  }
  if (!rest.length) return { anzeige, vorname: '', nachname: '', titel: '', kurz: false };
  const kurz = rest.length > 1 && /^\S{1,3}\.$/.test(rest[rest.length - 1]);
  let ab = rest.length - 1;
  while (!kurz && ab > 0 && NAMENSZUSATZ.has(rest[ab - 1])) ab -= 1;
  return {
    anzeige,
    vorname: rest.slice(0, ab).join(' '),
    nachname: rest.slice(ab).join(' '),
    titel: titel.join(' '),
    kurz,
  };
}

/** „Straße 1, 73207 Ort“ -> ['Straße 1', '73207 Ort']; ein Zeilenumbruch zählt wie das Komma. */
export function teileAnschrift(anschrift) {
  const a = text(anschrift).replace(/\s*[\r\n]+\s*/g, ', ').replace(/[ \t]+/g, ' ').trim().replace(/^,\s*|\s*,$/g, '');
  if (!a) return { strasse: '', plzort: '' };
  const komma = a.indexOf(',');
  if (komma < 0) return { strasse: a, plzort: '' };
  return { strasse: a.slice(0, komma).trim(), plzort: a.slice(komma + 1).trim() };
}

/** Anrede im Brief – wie im bisherigen Brief; ohne Anrede oder ohne Nachnamen „Guten Tag …“. */
export function briefAnrede({ anrede, name }) {
  const n = teileName(name);
  const titel = n.titel ? `${n.titel} ` : '';
  if (!n.kurz && n.nachname) {
    if (anrede === 'Frau') return `Sehr geehrte Frau ${titel}${n.nachname},`;
    if (anrede === 'Herr') return `Sehr geehrter Herr ${titel}${n.nachname},`;
  }
  return n.anzeige ? `Guten Tag ${n.anzeige},` : 'Guten Tag,';
}

/** Zeilen im Anschriftfeld: Anrede („Herrn“/„Frau“), Name, Straße, PLZ Ort – leere entfallen. */
export function anschriftZeilen({ anrede, name, anschrift }) {
  const { strasse, plzort } = teileAnschrift(anschrift);
  const adrAnrede = { Herr: 'Herrn', Frau: 'Frau' }[anrede] || '';
  return [adrAnrede, teileName(name).anzeige, strasse, plzort].filter(Boolean);
}

/**
 * Angaben für den Brief aus dem Datensatz (Felder über ihre ID gelesen). Ergebnis:
 * { person: { art, anrede, name, anschrift, nummer }, pin: {leer|pin}, anschriftFehlt } oder
 * { fehler: 'Text für die Spalte „Zugangsbrief Stand“' } – der Text nennt nie die PIN.
 */
export function personAusFeldern(art, f) {
  const z = ZUGANG[art];
  const felder = f || {};
  const name = einzeilig(felder[z.nameVoll]) || einzeilig(felder[z.name]);
  if (!name) return { fehler: 'Der Name fehlt.' };

  let nummer;
  if (art === 'klient') {
    const k = kundenNrPruefen(felder[z.nummer]);
    if (k.fehler) return { fehler: k.fehler };
    nummer = k.nummer;
  } else {
    if (!felder[z.aktiv]) return { fehler: 'Der Haken „Aktiv“ fehlt – ohne ihn ist keine Anmeldung möglich.' };
    nummer = einzeilig(felder[z.nummer]);
    if (!/^\d{1,10}$/.test(nummer)) return { fehler: 'Die Mitarbeiter-ID (Anmelde_ID) fehlt.' };
  }

  const pin = pinAusFeld(felder[z.pin]);
  if (pin.fehler) return { fehler: pin.fehler };

  const anredeText = einzeilig(felder[z.anrede]);
  const anrede = anredeText === 'Frau' || anredeText === 'Herr' ? anredeText : '';
  const anschrift = text(felder[z.anschrift]);
  const { strasse, plzort } = teileAnschrift(anschrift);
  return { person: { art, anrede, name, anschrift, nummer }, pin, anschriftFehlt: !(strasse && plzort) };
}

// --- Takt -----------------------------------------------------------------------------------------
/**
 * Liefert eine Funktion, die zwischen zwei Durchläufen mindestens abstandMs() Millisekunden lässt –
 * gemessen von Beginn zu Beginn, ohne unnötiges Warten. Uhr und Warten sind austauschbar, damit die
 * Tests ohne echte Wartezeit und unabhängig von der Auslastung des Rechners laufen.
 */
export function taktgeber(abstandMs, uhr = () => Date.now(), warte = (ms) => new Promise((fertig) => { setTimeout(fertig, ms); })) {
  let letzter = -Infinity;
  return async function imTakt() {
    const rest = letzter + abstandMs() - uhr();
    if (rest > 0) await warte(rest);
    letzter = uhr();
  };
}

// --- Schutz: nichts davon geht je an eine App -----------------------------------------------------
// Jede Spalte mit „Zugangsbrief“ im Namen (auch nach einer Umbenennung wie „Zugangs-Brief“) und jedes
// Feld, in dem ein Zugangsbrief als Anhang liegt (Dateiname beginnt mit „Zugangsbrief“), wird aus dem
// Datensatz entfernt, bevor er ein Gerät erreicht. Der Brief enthält die PIN.
const ZUGANGSBRIEF_NAME = /zugangs?[ _-]?brief/i;
const istBriefAnhang = (wert) => Array.isArray(wert)
  && wert.some((a) => a && typeof a === 'object' && /^zugangs?[ _-]?brief/i.test(String(a.filename || '')));
export function zugangsbriefFelder(fields) {
  return Object.keys(fields || {}).filter((name) => ZUGANGSBRIEF_NAME.test(name) || istBriefAnhang(fields[name]));
}

/** Dateiname des Briefs – ohne Namen der Person (er steht im Betreff-losen Anhang einer E-Mail). */
export function briefDateiname(art, nummer) {
  const sauber = String(nummer).replace(/[^A-Za-z0-9]/g, '');
  return art === 'klient' ? `Zugangsbrief_Klient_${sauber}.pdf` : `Zugangsbrief_Mitarbeiter_${sauber}.pdf`;
}
