import { airtable, requireAuth, ownOr403, sendError, handledPreflight, TABLES } from './_lib.js';

// Ersetzt den n8n-Webhook "update_task". JSON: { token, taskId, done }
// Token-Pflicht + Eigentumsprüfung (vorher konnte jeder jede Aufgabe ändern).
// Seit 15.12.2026 (Wunsch Karl): Der Klient darf eine Aufgabe nur ABHAKEN (done: true). Wieder öffnen kann sie nur
// der Pflegedienst in Airtable – die Schnittstelle lehnt done: false ab, gleich was die App schickt.
export const NUR_PFLEGEDIENST = 'Erledigte Aufgaben kann nur der Pflegedienst wieder öffnen.';
export const STATUS_ERLEDIGT = 'Erledigt';

// Airtable liefert eine Auswahl als Text oder als { name }.
const statusText = (v) => (v && typeof v === 'object' && 'name' in v ? String(v.name || '') : String(v || '')).trim();

export default async function handler(req, res) {
  if (handledPreflight(req, res)) return;
  if (req.method !== 'POST') { res.status(405).json({ status: 'error', message: 'Nur POST' }); return; }
  try {
    const patient = await requireAuth(req, res);
    if (!patient) return;

    const { taskId, done } = req.body || {};
    // Zurück auf „Offen“ gibt es aus der App nicht – auch nicht für die eigene Aufgabe.
    if (done === false) { res.status(403).json({ status: 'error', message: NUR_PFLEGEDIENST }); return; }
    if (done !== true) { res.status(400).json({ status: 'error', message: 'Ungültige Angabe' }); return; }
    const rec = await ownOr403(res, TABLES.AUFGABEN, taskId, patient.id);
    if (!rec) return;

    // Schon erledigt (z. B. zweimal getippt, oder das Büro war schneller): nichts schreiben.
    if (statusText(rec.fields && rec.fields.Status) === STATUS_ERLEDIGT) {
      res.status(200).json({ status: 'success', message: 'Aufgabe war schon erledigt' });
      return;
    }
    await airtable(`${TABLES.AUFGABEN}/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: { Status: STATUS_ERLEDIGT }, typecast: true }),
    });
    res.status(200).json({ status: 'success', message: 'Aufgabe aktualisiert' });
  } catch (e) {
    sendError(res, e, 'api/update-task');
  }
}
