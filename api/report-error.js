import { cors, sendAlert, alarmErlaubt, alarmZusatz } from './_lib.js';
import { anschluss } from './_bremse.js';

// Gedrosselte Quellen: höchstens eine Mail je Abstand und Funktionsinstanz. Für Fehler, die auf vielen Geräten zur
// selben Zeit auftreten können (ein News-Video, das sich nicht abspielen lässt) – ein einziger Fehler füllte sonst
// das Alarm-Postfach. Alle anderen Quellen melden wie bisher jede Meldung.
export const GEDROSSELT_MS = Object.freeze({ 'frontend/news-video': 60 * 60 * 1000 });
const zuletztGemeldet = new Map(); // Quelle -> Zeitpunkt der letzten Mail
export function meldungErlaubt(source, jetzt = Date.now()) {
  const abstand = Object.prototype.hasOwnProperty.call(GEDROSSELT_MS, source) ? GEDROSSELT_MS[source] : 0;
  if (!abstand) return true;
  const zuletzt = zuletztGemeldet.get(source) || 0;
  if (zuletzt && jetzt - zuletzt < abstand) return false;
  zuletztGemeldet.set(source, jetzt);
  return true;
}
// Nur für Tests: Merker zurücksetzen.
export function meldungMerkerZuruecksetzen() { zuletztGemeldet.clear(); }

// Nimmt Fehler-Meldungen aus dem Frontend entgegen und schickt sofort eine
// E-Mail an den Betreiber – vollständig ohne n8n (Ziel: n8n ablösbar machen).
export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ status: 'error' }); return; }

  const { source, message, context } = req.body || {};
  // Gedrosselte Quelle, deren Mail gerade erst rausging: annehmen, aber nicht noch einmal mailen.
  if (!meldungErlaubt(String(source || ''))) { res.status(200).json({ status: 'ok' }); return; }
  // Die Adresse ist offen: Ohne Grenze ließe sich das Mail-Kontingent von außen leeren (Schutzbremse, api/_bremse.js).
  // Was nicht mehr gemailt wird, steht im Vercel-Log.
  const erlaubt = alarmErlaubt(`${String(source || '')}|${String(message || '').slice(0, 200)}`, anschluss(req));
  if (!erlaubt) {
    console.error('[ALERT nur im Log]', String(source || 'frontend').slice(0, 200), String(message || '').slice(0, 300));
    res.status(200).json({ status: 'ok' }); return;
  }
  const text =
    `Quelle: ${String(source || 'frontend').slice(0, 200)}\n` +
    `Zeit: ${new Date().toISOString()}\n\n` +
    `Fehler:\n${String(message || '').slice(0, 1500)}\n\n` +
    `Kontext: ${JSON.stringify(context || {}).slice(0, 1000)}` + alarmZusatz(erlaubt);

  // Nicht auf den Mailversand warten – Client soll nicht hängen.
  sendAlert(`🚨 Wunschlos Frontend-Fehler: ${String(source || 'frontend').slice(0, 80)}`, text);
  res.status(200).json({ status: 'ok' });
}
