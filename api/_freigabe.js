// Freigabe von Einsätzen für beide Apps.
//   Mitarbeiter-App - Meldung der Geschäftsleitung (29.11.2026): „Wenn ich den Dienstplan schon erstelle,
//   bekommen die Mitarbeiter schon eine Meldung, obwohl ich noch nicht auf bestätigt/Anfrage geklickt habe und
//   auf Senden.“
//   Klienten-App - Vorgabe Karl (30.11.2026): „Korrigiere auch das Klienten das zu früh sehen. Das darf nicht
//   sein!“ (bis dahin sah der Klient jeden Einsatz, sobald das Büro ihn im Dienstplan angelegt hatte).
//
// Regel: Einen KÜNFTIGEN Einsatz (ab morgen, deutsche Zeit) sehen Pflegekraft und Klient erst, wenn das Büro
// ihn freigegeben hat - Spalte „Push senden“ auf „Senden“ (der Server stellt danach auf „Gesendet“). Bis dahin
// ist er Planung: nicht in der App, keine „Neu“-Markierung, kein Push - auch keine Absage- oder
// Änderungswunsch-Meldung an die Pflegekraft zu einem Einsatz, den sie noch gar nicht kennt. Pushs an den
// Klienten gab es schon bisher nur nach „Senden“ (api/push-event.js).
// Immer sichtbar (wie bisher):
//   - Einsätze von heute und früher: Der Plan des Tages muss stehen, auch wenn „Senden“ vergessen wurde,
//     und vergangene Einsätze gehören in den Zeitnachweis bzw. zu den vergangenen Besuchen des Klienten.
//   - Einsätze mit erfasster Ist-Zeit.
//   - Einsätze ohne erkennbares Datum (Sicherheitsnetz wie bisher in /api/ma-termine).
//   - Nur Mitarbeiter-App: Urlaub/Abwesenheit-Zeilen ohne Klient. Sie betreffen die Pflegekraft selbst (z. B.
//     vom Urlaubsantrag angelegt) und werden ohne „Senden“ angezeigt.
import { abwesenheit, berlin } from './_zeitkonto.js';

export const FREIGABE_WERTE = ['Senden', 'Gesendet'];

// Airtable liefert Werte mal als Liste, mal als Auswahl-Objekt { name }, mal als Text.
const wert = (v) => {
  if (Array.isArray(v)) return wert(v[0]);
  if (v && typeof v === 'object') return String(v.name || '');
  return v === undefined || v === null ? '' : String(v);
};

/** true = das Büro hat den Einsatz freigegeben („Senden“ oder schon „Gesendet“). */
export const freigegeben = (fields) => FREIGABE_WERTE.includes(wert((fields || {}).Push_senden).trim());

/** Kalendertag des Einsatzes in deutscher Zeit (YYYY-MM-DD): Datum, sonst Uhrzeit; '' = unbekannt. */
export function einsatzTag(fields) {
  const f = fields || {};
  const datum = wert(f.Datum).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(datum)) return datum.slice(0, 10);
  const zeitpunkt = Date.parse(wert(f.Uhrzeit));
  return Number.isFinite(zeitpunkt) ? berlin(zeitpunkt).datum : '';
}

const istZeitErfasst = (f) => wert(f.Erledigt_Am).trim() !== '' || Number(wert(f.Dauer_Ist)) > 0;

/** Heutiger Kalendertag in deutscher Zeit (YYYY-MM-DD). */
export const heuteBerlin = (jetzt = Date.now()) => berlin(jetzt).datum;

// Gemeinsamer Kern beider Apps: erfasste Ist-Zeit, ohne Datum, heute oder früher -> sichtbar; ab morgen erst
// nach „Senden“. heute: Kalendertag in deutscher Zeit (YYYY-MM-DD). Ist er unbrauchbar, bleibt es wie bisher
// (sichtbar) - nie ein Fehler.
function nachFreigabeSichtbar(f, heute) {
  if (istZeitErfasst(f)) return true;
  const tag = einsatzTag(f);
  if (!tag || !/^\d{4}-\d{2}-\d{2}$/.test(String(heute || ''))) return true;
  if (tag <= heute) return true;
  return freigegeben(f);
}

/**
 * true = die Pflegekraft darf den Einsatz sehen (App) und Meldungen dazu bekommen (Push).
 * heute: Kalendertag in deutscher Zeit (YYYY-MM-DD). Ist er unbrauchbar, bleibt es wie bisher (sichtbar).
 */
export function fuerMitarbeiterSichtbar(fields, heute) {
  const f = fields && typeof fields === 'object' ? fields : {};
  if (abwesenheit(f)) return true;
  return nachFreigabeSichtbar(f, heute);
}

/**
 * true = der Klient darf den Einsatz sehen (Klienten-App, /api/app-data) und mit „Termin ok“ / „Termin ändern“
 * darauf antworten (/api/service-submit). Gleiche Regel wie für die Pflegekraft, nur ohne die Ausnahme für
 * Urlaub/Abwesenheit: Die geht den Klienten nichts an - trägt das Büro sie versehentlich an einem künftigen
 * Einsatz MIT Klient ein, bleibt der Einsatz für ihn Planung, bis „Senden“ gedrückt ist.
 * heute: Kalendertag in deutscher Zeit (YYYY-MM-DD). Ist er unbrauchbar, bleibt es wie bisher (sichtbar).
 */
export function fuerKlientSichtbar(fields, heute) {
  const f = fields && typeof fields === 'object' ? fields : {};
  return nachFreigabeSichtbar(f, heute);
}
