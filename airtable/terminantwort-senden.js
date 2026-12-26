// Antwort an Klient senden – Skript der Airtable-Automation „Antwort an Klient senden“ (Tabelle Terminanfragen).
// Quelle ist diese Datei im Repo: hier ändern, testen (tests/terminantwort.test.mjs) und den Text unverändert in
// die beiden Skript-Schritte der Automation übernehmen.
//
// Auslöser: In der Spalte „Antwort an Klient“ wird „Absage senden“, „Neuen Termin senden“ oder „Nur Text senden“
// gewählt. Eingaben: recordId = ID der Zeile, ergebnis = leer (Skript-Schritt) oder „fehler“ (Fehler-Zweig).
// Ablauf:
//  1. Steht die Spalte nicht (mehr) auf einem der drei Aufträge, passiert nichts.
//  2. „Stand der Antwort“ zeigt sofort „Wird gesendet …“.
//  3. Schutz vor Massenaufträgen: Sind mehr als HOECHSTENS Antworten gleichzeitig in Arbeit (etwa weil die Auswahl
//     in viele Zeilen auf einmal eingefügt wurde), wird dieser Auftrag mit Hinweis abgelehnt. Sonst gingen so viele
//     Anfragen gleichzeitig an Airtable, dass beide Apps kurz ausgebremst würden.
//  4. Sonst meldet das Skript nur die ID an den Server (/api/push-event, Typ „terminantwort“). Der Server liest die
//     Zeile selbst, sendet die Antwort und stellt die Spalte auf „Gesendet“ oder „Nicht gesendet“ (mit Grund).
// Antwortet der Server nicht wie erwartet, schlägt der Lauf fehl (Airtable meldet das). Im Fehler-Zweig läuft
// dasselbe Skript mit ergebnis = „fehler“ und schreibt in die Zeile, was das Büro jetzt tun kann – so bleibt nie
// eine Zeile auf „Wird gesendet“ hängen. Ein Schlüssel ist nicht nötig: Der Server nimmt nur die ID entgegen und
// tut nur, was das Büro in der Zeile gewählt hat.
const SERVER = 'https://pflege-app-roan.vercel.app/api/push-event';
const HOECHSTENS = 5;
const TABELLE = 'tblabkgCUxZmRzz6h';
const ANTWORT = 'flduubRuRtNvVK8bQ'; // Antwort an Klient
const STAND = 'fldn0Q1y4c3HVTgnN'; // Stand der Antwort
const AUFTRAEGE = ['Absage senden', 'Neuen Termin senden', 'Nur Text senden'];

const cfg = input.config();
const recordId = String(cfg.recordId || '');
const tabelle = base.getTable(TABELLE);
const wahl = (satz) => {
  const wert = satz ? satz.getCellValue(ANTWORT) : null;
  return wert ? wert.name : '';
};
const nachsehen = async () => wahl(await tabelle.selectRecordAsync(recordId));
const merken = (antwort, stand) => tabelle.updateRecordAsync(recordId, { [ANTWORT]: { name: antwort }, [STAND]: stand });
const zeit = (ms) => `${new Date(ms).toLocaleString('de-DE', {
  timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})} Uhr`;
// „Wird gesendet … (seit 26.12.2026, 22:41 Uhr)“ – an der Minute sind hängen gebliebene Vermerke erkennbar
const vermerk = (ms) => `Wird gesendet … (seit ${zeit(ms)})`;

const auftrag = await nachsehen();
if (String(cfg.ergebnis || '') === 'fehler') {
  // Fehler-Zweig: Nur wenn die Zeile noch keinen Endstand hat – was der Server schon eingetragen hat, bleibt stehen.
  if (AUFTRAEGE.includes(auftrag)) {
    await merken('Nicht gesendet', 'Nicht gesendet: Der Server war gerade nicht erreichbar. Bitte in einer Minute noch einmal wählen. Klappt es wiederholt nicht, bitte den Betreiber informieren.');
  } else if (auftrag === 'Wird gesendet') {
    await merken('Nicht gesendet', 'Es ist nicht sicher, ob die Antwort angekommen ist. Bitte unter „Mitteilungen“ bzw. im Dienstplan nachsehen – fehlt sie dort, noch einmal wählen.');
  }
} else if (AUFTRAEGE.includes(auftrag)) {
  const jetzt = Date.now();
  await tabelle.updateRecordAsync(recordId, { [STAND]: vermerk(jetzt) });
  // In Arbeit = Auftrag gewählt und Vermerk aus den letzten fünf Minuten (dieser zählt mit)
  const frisch = new Set([0, 1, 2, 3, 4].map((minute) => vermerk(jetzt - minute * 60000)));
  const alle = await tabelle.selectRecordsAsync({ fields: [ANTWORT, STAND] });
  const inArbeit = alle.records.filter((satz) => AUFTRAEGE.includes(wahl(satz)) && frisch.has(satz.getCellValue(STAND))).length;
  if (inArbeit > HOECHSTENS) {
    await merken('Nicht gesendet', `Nicht gesendet: Es sind zu viele Antworten gleichzeitig angefordert. Bitte höchstens ${HOECHSTENS} auf einmal – danach noch einmal wählen.`);
  } else {
    const antwort = await fetch(SERVER, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'terminantwort', recordId }),
    });
    if (!antwort.ok) throw new Error('Antwort an Klient: Server antwortet mit ' + antwort.status);
    const ergebnis = await antwort.json();
    const danach = await nachsehen();
    // Gesendet, nur der Vermerk des Servers fehlt: hier nachtragen
    if (danach === 'Wird gesendet' && ergebnis.status === 'ok') await merken('Gesendet', `Gesendet am ${zeit(jetzt)}.`);
    else if (danach === 'Wird gesendet' || AUFTRAEGE.includes(danach)) throw new Error('Antwort an Klient: Der Auftrag wurde nicht abgeschlossen');
  }
}
