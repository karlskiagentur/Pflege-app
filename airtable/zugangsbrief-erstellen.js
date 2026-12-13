// Zugangsbrief erstellen – Skript der Airtable-Automationen „Zugangsbrief erstellen (Klient)“ und
// „Zugangsbrief erstellen (Mitarbeiter)“. Quelle ist diese Datei im Repo: hier ändern, testen
// (tests/zugangsbrief.test.mjs) und den Text in den Skript-Schritt der Automation übernehmen – dort steht an
// der markierten Stelle der echte Hook-Schlüssel (er steht NIE im Repo).
//
// Auslöser: In der Tabelle Patienten bzw. Personal wird die Spalte „Zugangsbrief“ auf „Senden“ gestellt.
// Eingaben: recordId = ID des Datensatzes, art = „klient“ oder „mitarbeiter“.
// Ablauf:
//  1. Steht die Spalte nicht (mehr) auf „Senden“, passiert nichts.
//  2. „Zugangsbrief Stand“ zeigt sofort „Brief wird erstellt …“.
//  3. Schutz vor Massenaufträgen: Sind in der Tabelle mehr als HOECHSTENS Briefe gleichzeitig in Arbeit (etwa
//     weil „Senden“ in viele Zeilen auf einmal eingefügt wurde), wird dieser Auftrag mit Hinweis abgelehnt.
//     Sonst gingen so viele Anfragen gleichzeitig an Airtable, dass beide Apps kurz ausgebremst würden.
//  4. Sonst meldet das Skript nur ID und Art an den Server. Der Server liest den Datensatz selbst, vergibt bei
//     Bedarf eine PIN, erzeugt den Brief (QR-Code, Anmelde-Nummer, PIN), legt ihn im internen Feld
//     „Zugangsbrief_PDF“ ab und stellt die Spalte auf „Wird gesendet“ – darauf startet die Automation
//     „Zugangsbrief senden …“ und verschickt die E-Mail.
// Antwortet der Server mit einem Fehler, schlägt der Lauf fehl – der Fehler-Zweig der Automation stellt die
// Spalte auf „Fehler“.
const HOOK_SCHLUESSEL = '<in Airtable: der interne Hook-Schlüssel – nie im Repo>';
const SERVER = 'https://pflege-app-roan.vercel.app/api/zugangsbrief';
const HOECHSTENS = 5;
const FELDER = {
  klient: { tabelle: 'tbl5uUUSgC9p10BHQ', auftrag: 'fldP27CTD824PB5hU', stand: 'fldlpYePlq0dAB9qI' },
  mitarbeiter: { tabelle: 'tbl3pMfhOLYPsQ5jF', auftrag: 'fldMlKbmd7OJoDkS3', stand: 'fldKRD4p0knQMuQTy' },
};

const cfg = input.config();
const art = String(cfg.art || '');
const f = Object.hasOwn(FELDER, art) ? FELDER[art] : null;
if (!f) throw new Error('Zugangsbrief erstellen: unbekannte Art');
const recordId = String(cfg.recordId || '');
const tabelle = base.getTable(f.tabelle);
const aufSenden = (satz) => {
  const wahl = satz.getCellValue(f.auftrag);
  return !!wahl && wahl.name === 'Senden';
};
// „Brief wird erstellt … (seit 13.12.2026, 08:15 Uhr)“ – an der Minute sind hängen gebliebene Vermerke erkennbar
const vermerk = (ms) => `Brief wird erstellt … (seit ${new Date(ms).toLocaleString('de-DE', {
  timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})} Uhr)`;

const satz = await tabelle.selectRecordAsync(recordId);
if (satz && aufSenden(satz)) {
  const jetzt = Date.now();
  await tabelle.updateRecordAsync(recordId, { [f.stand]: vermerk(jetzt) });
  // In Arbeit = Spalte auf „Senden“ und Vermerk aus den letzten fünf Minuten (dieser Auftrag zählt mit)
  const frisch = new Set([0, 1, 2, 3, 4].map((minuten) => vermerk(jetzt - minuten * 60000)));
  const alle = await tabelle.selectRecordsAsync({ fields: [f.auftrag, f.stand] });
  const inArbeit = alle.records.filter((r) => aufSenden(r) && frisch.has(r.getCellValue(f.stand))).length;
  if (inArbeit > HOECHSTENS) {
    await tabelle.updateRecordAsync(recordId, {
      [f.auftrag]: { name: 'Fehler' },
      [f.stand]: `Nicht gesendet: Es sind zu viele Briefe gleichzeitig angefordert. Bitte höchstens ${HOECHSTENS} auf einmal – danach noch einmal „Senden“ wählen.`,
    });
  } else {
    const antwort = await fetch(SERVER, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hook-Secret': HOOK_SCHLUESSEL },
      body: JSON.stringify({ recordId, art }),
    });
    if (!antwort.ok) throw new Error('Zugangsbrief: Server antwortet mit ' + antwort.status);
  }
}
