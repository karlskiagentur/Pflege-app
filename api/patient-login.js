import { airtable, esc, sendError, handledPreflight, anmeldungErlaubt, versuchStreichen, sitzungsSchluessel, TABLES } from './_lib.js';

const LOCK_AFTER = 5;

// Kunden-Nr in der Form des Pflegediensts („L“ + 5 Ziffern, z. B. L00007). Die App setzt ein festes „L“ vor die
// getippten Ziffern; wer die führenden Nullen weglässt („7“ statt „00007“), schickt „L7“ – auch das soll
// gefunden werden (Gesamtprüfung 29.11.2026). Längere Nummern bleiben unverändert.
export function kundenNrKandidaten(eingabe) {
  const m = /^L?(\d{1,10})$/.exec(String(eingabe || '').trim().toUpperCase());
  return m ? ['L' + String(parseInt(m[1], 10)).padStart(5, '0')] : [];
}
const LOCK_MINUTES = 15;

export default async function handler(req, res) {
  if (handledPreflight(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Nur POST' }); return;
  }
  const { name, code } = req.body || {};
  // Login läuft über die Kunden-Nr (z. B. "L00001") + PIN. Kunden-Nr ist alphanumerisch,
  // die PIN nur Ziffern. Vor dem Einsetzen in die Formel streng validieren (Injection-Schutz).
  const kundenNr = String(name || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,20}$/.test(kundenNr) || !/^\d+$/.test(String(code || ''))) {
    res.status(401).json({ status: 'error', message: 'Login fehlgeschlagen' }); return;
  }
  // Schutzbremse gegen dauerndes Einloggen (api/_bremse.js); „L7“, „7“ und „L00007“ sind dieselbe Nummer
  if (!anmeldungErlaubt(req, res, kundenNrKandidaten(kundenNr)[0] || kundenNr)) return;
  try {
    // Query per Kunden-Nr. Das seniorentaugliche Zahlenfeld in der App kann kein "L"
    // tippen -> reine Ziffern zusätzlich auf die Kunden-Nr-Form "L#####" abbilden.
    // Eine exakt getippte Kunden-Nr (z. B. am Desktop) bleibt ebenfalls gÜltig.
    const kandidaten = new Set([kundenNr, ...kundenNrKandidaten(kundenNr)]);
    const formula = encodeURIComponent('OR(' + [...kandidaten].map((k) => `{Kunden_Nr}='${esc(k)}'`).join(',') + ')');
    const data = await airtable(`${TABLES.PATIENTEN}?filterByFormula=${formula}&maxRecords=1`);
    const rec = (data.records || [])[0];
    // Generische Meldung, damit gültige Anmelde-IDs nicht enumerierbar sind.
    if (!rec) { res.status(401).json({ status: 'error', message: 'Login fehlgeschlagen' }); return; }

    const f = rec.fields || {};
    if (f.Locked_Until && new Date(f.Locked_Until).getTime() > Date.now()) {
      res.status(401).json({ status: 'error', message: 'Konto vorübergehend gesperrt' }); return;
    }

    if (String(f.Login_Code) !== String(Number(code))) {
      const failed = (Number(f.Failed_Attempts) || 0) + 1;
      const patch = { Failed_Attempts: failed };
      if (failed >= LOCK_AFTER) {
        patch.Locked_Until = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString();
      }
      await airtable(`${TABLES.PATIENTEN}/${rec.id}`, {
        method: 'PATCH', body: JSON.stringify({ fields: patch }),
      });
      res.status(401).json({ status: 'error', message: 'Login fehlgeschlagen' }); return;
    }

    // Erfolg: Token rotieren, Sperrzähler zurücksetzen
    const token = sitzungsSchluessel();
    await airtable(`${TABLES.PATIENTEN}/${rec.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: { Session_Token: token, Failed_Attempts: 0, Locked_Until: null } }),
    });
    versuchStreichen(req);
    res.status(200).json({ status: 'success', token, patientId: rec.id });
  } catch (e) {
    versuchStreichen(req); // Technik, kein Fehlversuch
    sendError(res, e, 'api/patient-login');
  }
}
