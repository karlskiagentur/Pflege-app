// Aufgaben der Klienten-App: Welche Aufgaben an das Gerät gehen (api/app-data.js).
//
// Erledigte Aufgaben verschwinden ZWEI TAGE (48 Stunden) nach dem Abhaken aus der App (Wunsch Karl, 15.12.2026) – in
// Airtable bleiben sie erhalten (archivieren statt löschen; das Büro sieht sie weiter). Maßgeblich ist, wann der Status
// zuletzt geändert wurde: Feld „Status_geaendert_am“ (Typ „Zuletzt geändert“, nur für die Spalte Status; führt Airtable
// selbst – egal ob der Klient in der App abgehakt oder das Büro den Status gesetzt hat). Stellt das Büro eine Aufgabe
// zurück auf „Offen“, ist sie sofort wieder da. Fehlt der Zeitpunkt oder ist er unlesbar, bleibt eine erledigte
// Aufgabe sichtbar – lieber eine zu viel als eine zu früh verschwunden.
// Reine Funktionen, testbar (tests/aufgaben.test.mjs).

export const STATUS_ERLEDIGT = 'Erledigt';
export const STATUS_GEAENDERT_AM = 'Status_geaendert_am';   // Airtable-Feld fld5QvsTMjyAIS4Ng (Tabelle Aufgaben)
export const ERLEDIGT_SICHTBAR_MS = 2 * 24 * 60 * 60 * 1000; // 48 Stunden

// Einzelauswahl kommt mal als Text, mal als { name } (typecast / Interface).
export const statusText = (v) => (v && typeof v === 'object' && 'name' in v ? String(v.name || '') : String(v || '')).trim();

/** Zeitpunkt der letzten Statusänderung in Millisekunden – oder null, wenn er fehlt oder unlesbar ist. */
export function statusGeaendertMs(fields) {
  const roh = fields ? fields[STATUS_GEAENDERT_AM] : undefined;
  if (typeof roh !== 'string' || !roh) return null;
  const ms = Date.parse(roh);
  return Number.isFinite(ms) ? ms : null;
}

/** Sichtbar in der App: offen immer; erledigt nur in den ersten 48 Stunden nach der Statusänderung. */
export function aufgabeSichtbar(fields, jetztMs) {
  if (statusText(fields && fields.Status) !== STATUS_ERLEDIGT) return true;
  const seit = statusGeaendertMs(fields);
  if (seit === null) return true;
  return jetztMs - seit < ERLEDIGT_SICHTBAR_MS;
}

/** Die Aufgaben eines Klienten, wie die App sie bekommt (Reihenfolge bleibt). */
export function aufgabenFuerApp(records, jetztMs = Date.now()) {
  return (Array.isArray(records) ? records : []).filter((r) => aufgabeSichtbar(r && r.fields, jetztMs));
}
