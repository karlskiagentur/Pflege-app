// Leistungsgruppe der Klienten – Server-Seite (Wunsch der Geschäftsleitung 09.12.2026).
//
// Die Spalte steht beim Klienten (Tabelle Patienten, Einfachauswahl; sie hieß bis Dezember 2026
// „Pflegegrad“) und nennt, wie der Klient abgerechnet wird: Pflegegrad 1–5, „Verordnung §38“,
// „Privatversichert“, „Privatkunde“. Klienten mit „Verordnung §38“ haben keinen Pflegestatus, werden
// separat betreut und ANDERS ABGERECHNET. Deshalb trägt jeder ihrer Einsätze auf dem Wochendienstplan
// aller Mitarbeiter – dem Blatt, von dem das Büro die Stunden der Klienten in die Abrechnung
// überträgt – den Vermerk „§38“ (api/_wochenuebersicht.js).
//
// Gelesen wird über die FELD-ID: Benennt das Büro die Spalte um, ändert sich hier nichts. Die Angabe
// bleibt auf dem Server und geht an keine App (die Klienten-App zeigt dem Klienten nur seine eigene
// Leistungsgruppe: src/leistungsgruppe.ts).

/** Patienten-Spalte „Leistungsgruppe“ (bisher „Pflegegrad“), Einfachauswahl. */
export const LEISTUNGSGRUPPE_FELD_ID = 'fldSENlafwFDVf8MC';

/** Query-Teil: nur diese eine Spalte, Antwort mit Feld-IDs als Schlüssel (umbenennungsfest). */
export const LEISTUNGSGRUPPE_ABFRAGE = `fields%5B%5D=${LEISTUNGSGRUPPE_FELD_ID}&returnFieldsByFieldId=true`;

// Wert einer Auswahl als Text – Airtable liefert je nach Abfrage einen Namen, ein Objekt {name}
// oder (über ein Nachschlagefeld) eine Liste davon.
const text = (v) => {
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join(' ');
  if (v && typeof v === 'object') return text(v.name);
  return v === undefined || v === null ? '' : String(v);
};

// „§“ oder „Verordnung“, direkt danach (höchstens Leerzeichen dazwischen) die 38 als eigene Zahl –
// nicht 380 und nicht „38a“ (das ist ein anderer Paragraf). „Verordnung §38“ trifft über das „§“.
const VERORDNUNG_38 = /(§|verordnung)\s*38($|[^0-9a-zäöüß])/i;

/**
 * Ist das die Leistungsgruppe „Verordnung §38“? Erkannt wird die Auswahl auch nach einer kleinen
 * Umbenennung im Büro („Verordnung § 38“, „§38 SGB V“, „Verordnung 38“) – nicht aber ein Pflegegrad,
 * eine andere Verordnung („§37“), ein anderer Paragraf („§38a“) oder eine 38 an anderer Stelle.
 * @param {unknown} leistungsgruppe  Wert der Spalte (Text, {name} oder Liste)
 * @returns {boolean}
 */
export function istVerordnung38(leistungsgruppe) {
  return VERORDNUNG_38.test(text(leistungsgruppe));
}

/**
 * IDs der Klienten mit „Verordnung §38“.
 * @param {Array<{id?: string, fields?: object}>} patienten  Patienten-Records, gelesen mit
 *   LEISTUNGSGRUPPE_ABFRAGE (Felder unter ihrer ID)
 * @returns {Set<string>}
 */
export function klientenMitVerordnung38(patienten) {
  const ids = new Set();
  for (const p of Array.isArray(patienten) ? patienten : []) {
    const id = p && typeof p.id === 'string' ? p.id : '';
    if (id && istVerordnung38(p.fields && p.fields[LEISTUNGSGRUPPE_FELD_ID])) ids.add(id);
  }
  return ids;
}
