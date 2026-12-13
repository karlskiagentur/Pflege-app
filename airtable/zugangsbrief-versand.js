// Zugangsbrief senden – Skript der Airtable-Automationen „Zugangsbrief senden (Klient)“ und
// „Zugangsbrief senden (Mitarbeiter)“. Quelle ist diese Datei im Repo: hier ändern, testen
// (tests/zugangsbrief.test.mjs) und den Text unverändert in die Skript-Schritte der Automation übernehmen.
//
// Auslöser: Die Spalte „Zugangsbrief“ steht auf „Wird gesendet“ und im internen Feld „Zugangsbrief_PDF“ liegt
// der Brief (beides stellt der Server ein, sobald der Brief vollständig abgelegt ist).
// Schritt 1 der Automation schickt die E-Mail mit dem Brief als Anhang an info@wunschlos-pflege.de.
// Schritt 2 – dieses Skript mit ergebnis = „gesendet“ – räumt auf: Es entfernt genau die verschickten Dateien
// aus dem Feld (der Brief enthält die PIN und soll nicht in Airtable liegen bleiben), stellt die Spalte
// „Zugangsbrief“ auf „Gesendet“ und schreibt den Zeitpunkt in „Zugangsbrief Stand“. Wurde inzwischen schon
// wieder „Senden“ gewählt, bleiben Spalte und Stand dem neuen Auftrag überlassen.
// Im Fehler-Zweig der Automation läuft dasselbe Skript mit ergebnis = „fehler“: Es leert nur das Feld, damit
// kein Brief liegen bleibt (die Spalte hat der Schritt davor schon auf „Fehler“ gestellt).
// Eingaben: recordId = ID des Datensatzes, art = „klient“ oder „mitarbeiter“, ergebnis = „gesendet“ oder
// „fehler“, anhangIds = IDs der verschickten Dateien (durch Komma getrennt, aus dem Auslöser).
// Ruft keine externen Adressen auf.
const FELDER = {
  klient: { tabelle: 'tbl5uUUSgC9p10BHQ', auftrag: 'fldP27CTD824PB5hU', stand: 'fldlpYePlq0dAB9qI', pdf: 'fldfZ7ABJK5NLrHAy' },
  mitarbeiter: { tabelle: 'tbl3pMfhOLYPsQ5jF', auftrag: 'fldMlKbmd7OJoDkS3', stand: 'fldKRD4p0knQMuQTy', pdf: 'fldp5dMzIb8woxoWi' },
};
const EMPFAENGER = 'info@wunschlos-pflege.de';

const cfg = input.config();
const art = String(cfg.art || '');
const f = Object.hasOwn(FELDER, art) ? FELDER[art] : null;
if (!f) throw new Error('Zugangsbrief senden: unbekannte Art');
const ergebnis = String(cfg.ergebnis || '');
if (ergebnis !== 'gesendet' && ergebnis !== 'fehler') throw new Error('Zugangsbrief senden: unbekanntes Ergebnis');
const recordId = String(cfg.recordId || '');
const verschickt = new Set(String(cfg.anhangIds || '').split(',').map((id) => id.trim()).filter(Boolean));

const tabelle = base.getTable(f.tabelle);
const satz = await tabelle.selectRecordAsync(recordId);
if (satz) {
  const dateien = satz.getCellValue(f.pdf) || [];
  if (ergebnis === 'fehler') {
    if (dateien.length) await tabelle.updateRecordAsync(recordId, { [f.pdf]: [] });
  } else {
    // Was inzwischen neu dazugekommen ist (ein weiterer Brief), bleibt für seinen eigenen Lauf liegen.
    // Sind die verschickten Dateien nicht bekannt, wird das Feld ganz geleert.
    const rest = verschickt.size ? dateien.filter((datei) => !verschickt.has(datei.id)) : [];
    const zeit = new Date().toLocaleString('de-DE', {
      timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    // Ein Hinweis des Servers (z. B. „Die Anschrift ist unvollständig.“) bleibt sichtbar
    const hinweis = (/ Hinweis: .*$/.exec(String(satz.getCellValue(f.stand) || '')) || [''])[0];
    const wahl = satz.getCellValue(f.auftrag);
    const unterwegs = !!wahl && wahl.name === 'Wird gesendet';
    await tabelle.updateRecordAsync(recordId, {
      [f.pdf]: rest,
      ...(unterwegs ? {
        [f.auftrag]: { name: 'Gesendet' },
        [f.stand]: `Gesendet am ${zeit} Uhr an ${EMPFAENGER}${hinweis ? `.${hinweis}` : ''}`,
      } : {}),
    });
  }
}
