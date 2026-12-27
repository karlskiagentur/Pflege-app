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
//
// Terminanfrage an den Klienten - Meldung der Geschäftsleitung (14.12.2026): „Wenn ich den Klienten eine Anfrage
// sende und den zuständigen Mitarbeiter hinzufüge, bekommt der Mitarbeiter auch die Meldung mit der Anfrage. Kannst
// du das so einstellen dass der Mitarbeiter nur eine Meldung bekommt wenn der Klient bestätigt hat. Sonst kommen
// die Mitarbeiter durcheinander“.
// Regel: Schickt das Büro einen Einsatz mit Status „Anfrage“ ab („Senden“), fragt es den Klienten, ob der Termin
// passt. Für die Pflegekraft ist das noch kein Einsatz: kein Push, und ein KÜNFTIGER Einsatz steht noch nicht in
// ihrer App. Der Server merkt sich das am Einsatz mit dem Haken „MA_Meldung_offen“ (api/push-event.js). Sobald der
// Termin bestätigt ist, sieht sie ihn - und bekommt genau eine Meldung „Neuer Einsatz“:
//   - Der Klient tippt in seiner App auf „Termin ok“ (api/service-submit.js, api/_bestaetigung.js), oder
//   - das Büro stellt nach einem Anruf selbst auf „Bestätigt“ und drückt wie immer „Senden“ (api/push-event.js).
// Am Einsatztag selbst steht auch eine offene Anfrage im Tagesplan (wie alles von heute) - nur der Push wartet.
// Wird eine Anfrage abgesagt, bevor die Pflegekraft je davon erfuhr, hört und sieht sie davon nichts - auch nicht
// am Einsatztag als abgesagte Karte.
import { abwesenheit, abwesenheitsAuswahl, berlin } from './_zeitkonto.js';

export const FREIGABE_WERTE = ['Senden', 'Gesendet'];

// Airtable liefert Werte mal als Liste, mal als Auswahl-Objekt { name }, mal als Text.
const wert = (v) => {
  if (Array.isArray(v)) return wert(v[0]);
  if (v && typeof v === 'object') return String(v.name || '');
  return v === undefined || v === null ? '' : String(v);
};

/** true = das Büro hat den Einsatz freigegeben („Senden“ oder schon „Gesendet“). */
export const freigegeben = (fields) => FREIGABE_WERTE.includes(wert((fields || {}).Push_senden).trim());

// Haken am Einsatz (Airtable, Tabelle Besuche): „Die Pflegekraft weiß von diesem Einsatz noch nichts.“ Gesetzt wird
// er, wenn das Büro eine Terminanfrage an den Klienten abschickt; entfernt, sobald die Pflegekraft die Meldung
// „Neuer Einsatz“ bekommen hat oder den bestätigten Einsatz in ihrer App hat. Technisches Feld - es steht auf
// keiner Seite des Büros und geht nie an Klienten (api/app-data.js).
export const MELDUNG_OFFEN = 'MA_Meldung_offen';

/** true = der Haken „MA_Meldung_offen“ ist gesetzt (nur ein echtes true zählt - nie raten). */
export const meldungOffen = (fields) => (fields && typeof fields === 'object' ? fields[MELDUNG_OFFEN] === true : false);

/**
 * true = eine Terminanfrage an den Klienten läuft noch: Der Haken ist gesetzt und der Termin ist (noch) nicht
 * „Bestätigt“. Solange bekommt die Pflegekraft dazu keine Meldung, und ein künftiger Einsatz fehlt in ihrer App.
 * Mit „Bestätigt“ ist die Anfrage vorbei - auch wenn der Haken noch steht (er wird dann nur noch abgehakt).
 */
export const anfrageLaeuft = (fields) => meldungOffen(fields) && wert(fields.Status).trim() !== 'Bestätigt';

// Anfrage, die abgesagt wurde, bevor die Pflegekraft je davon erfuhr (Haken steht noch, Status „Abgesagt“): Sie
// taucht in ihrem Plan nicht auf - auch nicht am Einsatztag als abgesagte Karte eines Einsatzes, den sie nie kannte.
// Ausnahme: Trägt das Büro an dem abgesagten Einsatz eine Abwesenheit ein (z. B. „Krank“), gehört er zur
// Abwesenheit der Pflegekraft und bleibt wie jeder solche Einsatz in ihrer App.
const unbekannteAbsage = (f) => meldungOffen(f) && wert(f.Status).trim() === 'Abgesagt' && !abwesenheitsAuswahl(f);

/** Kalendertag des Einsatzes in deutscher Zeit (YYYY-MM-DD): Datum, sonst Uhrzeit; '' = unbekannt. */
export function einsatzTag(fields) {
  const f = fields || {};
  const datum = wert(f.Datum).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(datum)) return datum.slice(0, 10);
  const zeitpunkt = Date.parse(wert(f.Uhrzeit));
  return Number.isFinite(zeitpunkt) ? berlin(zeitpunkt).datum : '';
}

/** true = für den Einsatz ist eine Ist-Zeit erfasst (er hat stattgefunden). */
export const istZeitErfasst = (f) => wert(f.Erledigt_Am).trim() !== '' || Number(wert(f.Dauer_Ist)) > 0;

/** Heutiger Kalendertag in deutscher Zeit (YYYY-MM-DD). */
export const heuteBerlin = (jetzt = Date.now()) => berlin(jetzt).datum;

// Gemeinsamer Kern beider Apps: erfasste Ist-Zeit, ohne Datum, heute oder früher -> immer sichtbar; ab morgen
// erst nach „Senden“. heute: Kalendertag in deutscher Zeit (YYYY-MM-DD). Ist er unbrauchbar, bleibt es wie bisher
// (sichtbar) - nie ein Fehler.
function immerSichtbar(f, heute) {
  if (istZeitErfasst(f)) return true;
  const tag = einsatzTag(f);
  if (!tag || !/^\d{4}-\d{2}-\d{2}$/.test(String(heute || ''))) return true;
  return tag <= heute;
}
const nachFreigabeSichtbar = (f, heute) => immerSichtbar(f, heute) || freigegeben(f);

/**
 * true = die Pflegekraft darf den Einsatz sehen (App) und Meldungen dazu bekommen (Push).
 * Ein künftiger Einsatz braucht dafür die Freigabe des Büros („Senden“) - und es darf keine Terminanfrage an den
 * Klienten mehr laufen (anfrageLaeuft): Die sieht die Pflegekraft erst nach der Bestätigung.
 * Heute und früher ist alles sichtbar - außer der heute fälligen Anfrage, die abgesagt wurde, ohne dass die
 * Pflegekraft je davon erfuhr (unbekannteAbsage).
 * heute: Kalendertag in deutscher Zeit (YYYY-MM-DD). Ist er unbrauchbar, bleibt es wie bisher (sichtbar).
 */
export function fuerMitarbeiterSichtbar(fields, heute) {
  const f = fields && typeof fields === 'object' ? fields : {};
  if (abwesenheit(f)) return true;
  // ab morgen: Freigabe nötig, und keine laufende Anfrage
  if (!immerSichtbar(f, heute)) return freigegeben(f) && !anfrageLaeuft(f);
  // Heute und früher steht alles im Plan - bis auf die abgesagte Anfrage von HEUTE, von der die Pflegekraft nie erfuhr.
  const tag = einsatzTag(f);
  return !(tag && tag === heute && !istZeitErfasst(f) && unbekannteAbsage(f));
}

/**
 * true = die Pflegekraft konnte den Einsatz sehen, unmittelbar BEVOR er abgesagt wurde - nur dann bekommt sie die
 * Absage gemeldet (api/push-event.js). Gerechnet wird mit dem Einsatz, wie er ohne den Status „Abgesagt“ dastand:
 * Eine Anfrage für heute stand im Tagesplan (Absage melden), eine künftige Anfrage kannte sie nicht (nichts melden).
 */
export function vorAbsageSichtbar(fields, heute) {
  const f = fields && typeof fields === 'object' ? fields : {};
  return fuerMitarbeiterSichtbar({ ...f, Status: '' }, heute);
}

/**
 * true = der Klient darf den Einsatz sehen (Klienten-App, /api/app-data) und mit „Termin ok“ / „Termin ändern“
 * darauf antworten (/api/service-submit). Gleiche Freigabe-Regel wie für die Pflegekraft, nur ohne die Ausnahme für
 * Urlaub/Abwesenheit: Die geht den Klienten nichts an - trägt das Büro sie versehentlich an einem künftigen
 * Einsatz MIT Klient ein, bleibt der Einsatz für ihn Planung, bis „Senden“ gedrückt ist.
 * Die Regeln zur Terminanfrage (Haken „MA_Meldung_offen“) gelten für den Klienten NICHT: Er soll seine Anfrage
 * ja sehen und beantworten.
 * heute: Kalendertag in deutscher Zeit (YYYY-MM-DD). Ist er unbrauchbar, bleibt es wie bisher (sichtbar).
 */
export function fuerKlientSichtbar(fields, heute) {
  const f = fields && typeof fields === 'object' ? fields : {};
  return nachFreigabeSichtbar(f, heute);
}

// Text des Büros zu einem Terminvorschlag (Spalte am Einsatz, gesetzt von api/_terminantwort.js): Die Klienten-App zeigt
// ihn auf der Terminkarte. Er richtet sich nur an den Klienten - die Mitarbeiter-App bekommt ihn nicht (/api/ma-termine).
export const TEXT_AN_KLIENT = 'Text an Klient';

/** Kopie des Einsatzes ohne den Text an den Klienten (Original bleibt unverändert). */
export function ohneKlientenText(record) {
  if (!record || !record.fields || !(TEXT_AN_KLIENT in record.fields)) return record;
  const { [TEXT_AN_KLIENT]: _nurFuerDenKlienten, ...fields } = record.fields;
  return { ...record, fields };
}
