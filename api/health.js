import { airtable, cors, TABLES } from './_lib.js';
import { MINUTE } from './_bremse.js';

// Health-Check: prüft, ob die App Airtable erreichen kann und ob die
// kritischen Env-Variablen gesetzt sind. Für externes Uptime-Monitoring
// (z.B. kostenloser Dienst wie UptimeRobep/Betterstack, 5-Min-Ping).
// Antwortet 200 nur, wenn alles ok ist – sonst 503.
//
// Die Adresse ist offen. Deshalb höchstens eine Abfrage je Minute (Schutzbremse, api/_bremse.js); alle Aufrufe
// dazwischen bekommen dasselbe Ergebnis, „time“ ist der Zeitpunkt der Prüfung.
let letzte = null; // { zeit, erreichbar: Promise<boolean> }
function airtablePruefen() {
  if (!letzte || Date.now() - letzte.zeit >= MINUTE) {
    // Billigste mögliche Airtable-Abfrage: 1 Record aus Patienten.
    letzte = { zeit: Date.now(), erreichbar: airtable(`${TABLES.PATIENTEN}?maxRecords=1&fields%5B%5D=Name`).then(() => true, () => false) };
  }
  return letzte;
}
// Nur für Tests: Ergebnis vergessen.
export function pruefungVergessen() { letzte = null; }

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  const checks = { env: true, airtable: true };
  const missing = ['AIRTABLE_TOKEN', 'AIRTABLE_BASE_ID', 'VAPID_PRIVATE_KEY']
    .filter((n) => !process.env[n]);
  if (missing.length) checks.env = false;

  const pruefung = airtablePruefen();
  checks.airtable = await pruefung.erreichbar;

  const ok = checks.env && checks.airtable;
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    checks,
    missingEnv: missing,
    time: new Date(pruefung.zeit).toISOString(),
  });
}
