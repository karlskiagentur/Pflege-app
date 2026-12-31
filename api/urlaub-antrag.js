import { airtable, sendError, reportError, requireMitarbeiter, handledPreflight } from './_lib.js';
import { GRENZE } from './_bremse.js';
import { tageImZeitraum, MAX_TAGE } from './_feiertage.js';

const URLAUB = 'tbltiTbieKAxp4pSQ'; // Tabelle "Mitarbeiter_Urlaub" (ID statt Name)

// Reiter „Abwesenheit“ der Mitarbeiter-App (Wunsch Karl 29.11.2026): Urlaub beantragen ODER krank melden.
// Beides landet in „Mitarbeiter_Urlaub“ (Feld „Art“: Urlaub/Krank, Status „Beantragt“). Das Büro bekommt
// eine E-Mail (Automationen „E-Mail: Urlaubsantrag …“ bzw. „E-Mail: Krankmeldung …“) und stellt den Eintrag
// auf „Genehmigt“ – dann trägt die Automation „Urlaubsantrag → Dienstplan“ ihn in den Dienstplan ein.
export const ARTEN = ['Urlaub', 'Krank'];

// Plausible Daten: höchstens 1 Jahr zurück und 2 Jahre voraus (Schutz vor Tippfehlern wie 2062).
const tagMs = (ymd) => Date.parse(`${ymd}T12:00:00Z`);
const plausibel = (ymd, jetzt) => {
  const t = tagMs(ymd);
  return Number.isFinite(t) && t >= jetzt - 366 * 86400000 && t <= jetzt + 2 * 366 * 86400000;
};
const unbekanntesFeld = (e) => !!(e && e.status === 422 && /UNKNOWN_FIELD_NAME/.test(JSON.stringify(e.detail || '')));

export default async function handler(req, res) {
  if (handledPreflight(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Nur POST' }); return;
  }
  try {
    const ma = await requireMitarbeiter(req, res, GRENZE.anlegen);
    if (!ma) return;
    // Name + ID serverseitig aus dem geprüften Record ableiten (nicht aus dem Body).
    const mitarbeiterId = ma.id;
    const mitarbeiterName = (ma.fields && ma.fields.Name) || '';

    const { von, bis, notiz } = req.body || {};
    const artRoh = (req.body || {}).art;
    const art = artRoh === undefined || artRoh === null || artRoh === '' ? 'Urlaub' : String(artRoh);
    if (!ARTEN.includes(art)) {
      res.status(400).json({ status: 'error', message: 'Art muss Urlaub oder Krank sein' }); return;
    }
    // Datumsformat streng prüfen (verhindert Müll-Records und kaputte Sortierung).
    const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    if (!isDate(von) || !isDate(bis)) {
      res.status(400).json({ status: 'error', message: 'von und bis müssen Datumsangaben sein (YYYY-MM-DD)' });
      return;
    }
    if (bis < von) {
      res.status(400).json({ status: 'error', message: '„Bis“ liegt vor „Von“ – bitte die Daten prüfen.' }); return;
    }
    const jetzt = Date.now();
    if (!plausibel(von, jetzt) || !plausibel(bis, jetzt)) {
      res.status(400).json({ status: 'error', message: 'Bitte das Datum prüfen (höchstens 1 Jahr zurück, 2 Jahre voraus).' }); return;
    }
    if (tageImZeitraum(von, bis).length === 0) {
      res.status(400).json({ status: 'error', message: `Bitte höchstens ${MAX_TAGE} Tage auf einmal eintragen.` }); return;
    }

    const fields = {
      Mitarbeiter: mitarbeiterName,
      Mitarbeiter_ID: mitarbeiterId,
      Von: von,
      Bis: bis,
      Status: 'Beantragt',
      Art: art,
    };
    if (notiz) fields.Notiz = String(notiz).slice(0, 2000);

    const anlegen = (felder) => airtable(URLAUB, { method: 'POST', body: JSON.stringify({ fields: felder }) });
    let data;
    try {
      data = await anlegen(fields);
    } catch (e) {
      // Feld „Art“ fehlt (z. B. umbenannt): Urlaub geht wie früher ohne Art durch. Eine Krankmeldung darf
      // nie still zum Urlaubsantrag werden – dann Fehler an die App, der Betreiber wird alarmiert.
      if (!unbekanntesFeld(e)) throw e;
      reportError('api/urlaub-antrag', 'Mitarbeiter_Urlaub: Feld „Art“ fehlt', { status: e.status, art });
      if (art !== 'Urlaub') {
        res.status(503).json({ status: 'error', message: 'Krankmeldung gerade nicht möglich – bitte im Büro melden.' });
        return;
      }
      const { Art, ...ohneArt } = fields;
      data = await anlegen(ohneArt);
    }
    res.status(200).json({ status: 'success', id: data.id });
  } catch (e) {
    sendError(res, e, 'api/urlaub-antrag');
  }
}
