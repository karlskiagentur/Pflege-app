import { airtable, fetchAll, sendError, reportError, esc, readToken, handledPreflight, ohneDruckLinks, TABLES } from './_lib.js';
import { mitteilungenFuer } from './_mitteilungen.js';
import { ohneLohnFelder } from './_abrechnung.js';
import { fuerKlientSichtbar, heuteBerlin } from './_freigabe.js';
import { hinweisFelder } from './_hinweis.js';
import { zugangsbriefFelder } from './_zugang.js';
import { newsSicher } from './_news.js';
import { aufgabenFuerApp } from './_aufgaben.js';

// Datensparsamkeit: Diese Felder braucht die Klienten-App nicht (keine Anzeige, keine Logik).
// Sie bleiben in Airtable unverändert, werden aber nicht mehr an das Endgerät übertragen.
// Bewusst eine Sperrliste statt einer Freigabeliste: Jedes Feld, das die App liest, bleibt
// garantiert erhalten - auch wenn die App später neue Felder anzeigt.
// Neues internes Feld in Airtable angelegt? -> hier ergänzen.
export const INTERNE_FELDER = {
  patient: [
    'Login_Code', 'Session_Token', 'Failed_Attempts', 'Locked_Until', // Zugang & Sperre
    'Push_Subscription', 'invite_qr', 'invite_requested',              // Systemfelder
    'Geo_Lat', 'Geo_Lng', 'Geo_Adresse', 'Zuletzt_aktiv',               // interne Auswertung
    'Name vollständig',                                                 // voller Name NUR für den gedruckten Wochendienstplan
    'Zugangsbrief', 'Zugangsbrief Stand', 'Zugangsbrief_PDF',           // Zugangsbrief ans Büro (Brief enthält die PIN)
  ],
  besuch: [
    'Notiz_Intern', 'Hervorhebung', 'Plan_Tag_Key',                     // interne Dienstplanung
    'Pfleger', 'Pfleger_ID', 'Pfleger_Ersatz',                           // interne Personal-IDs (Namen bleiben)
    'Abweichung_Min', 'Ist_Stunden_Monat', 'Dauer_Ist_alt_ungenutzt',   // Arbeitszeit-/Abrechnungsdaten
    'Push_senden', 'Meldungen',                                         // Push-Steuerung, interne Meldungen
    'Pfleger_Druck_Link', 'Dienstplan_Druck_Link', 'Dienstplan drucken', // Druck-Links des Büros (Schlüssel!)
    'Push_Absage_MA_Am',                                                // Push-Sperre (intern)
    'MA_Meldung_offen',                                                 // Haken „Pflegekraft weiß von der Terminanfrage noch nichts“ (intern, api/_freigabe.js)
    'Urlaubsantrag',                                                    // Verweis Urlaubsantrag -> Dienstplan (intern)
    'Terminanfragen',                                                   // Verweis auf die Zeile des Büros, die der Termin beantwortet (intern)
  ],
  dokument: ['Drive_Link', 'Push_Gesendet', 'Push_senden'],
};

// Felder, die NUR die Mitarbeiter-App liest (über /api/ma-termine) - Klienten bekommen sie nie.
// Getrennt von INTERNE_FELDER, weil deren Regressionstest jedes von der App gelesene Feld
// verbietet. „Abwesend/Urlaub“ und „Stunden Urlaub/Gleitzeit“: Urlaub/Gleitzeit/Krank einer
// Pflegekraft und ihre Stunden sind Personalsache (Datenminimierung) - auch wenn das Büro sie
// versehentlich an einem Einsatz mit Klient einträgt.
export const NUR_MITARBEITER_FELDER = {
  besuch: ['Abwesend/Urlaub', 'Stunden Urlaub/Gleitzeit'],
};

// „Abrechnen ohne Lohn“ (Spalte im Dienstplan): interne Angabe des Büros zur Abrechnung und zur
// Arbeitszeit der Pflegekraft. Sie geht NIE an Klienten – entfernt wird die Spalte über ihren Namen
// und über das Muster „ohne Lohn“ (auch nach einer Umbenennung): ohneLohnFelder in _abrechnung.js.
// Die Mitarbeiter-App bekommt sie über /api/ma-termine (dort steht „Ohne Zeiterfassung“).

// Hinweise des Büros für die Pflegekraft (Wunsch der Geschäftsleitung 04.12. und 07.12.2026): der Einsatzhinweis
// (einmalig, Spalte am Einsatz im Dienstplan) und der Kundenhinweis (dauerhaft, steht beim Klienten und kommt als
// Nachschlagefeld mit jedem Einsatz). Beide gehen NIE an Klienten – entfernt wird jede Spalte mit „Hinweis“ im Namen
// (auch nach einer Umbenennung): hinweisFelder in _hinweis.js. Das gilt für die Termine UND für den eigenen
// Datensatz des Klienten (dort steht der Kundenhinweis selbst).
// Die Mitarbeiter-App bekommt beide über /api/ma-termine und zeigt sie unter Klient und Adresse.

// Zugangsbrief (Wunsch der Geschäftsleitung 13.12.2026): Die Spalten „Zugangsbrief“, „Zugangsbrief Stand“ und das
// interne Feld „Zugangsbrief_PDF“ (der Brief mit der PIN liegt dort kurz für den Versand ans Büro) gehen NIE an ein
// Gerät – entfernt wird jede Spalte mit „Zugangsbrief“ im Namen (auch nach einer Umbenennung) und jedes Feld, in dem
// ein Zugangsbrief als Anhang liegt: zugangsbriefFelder in _zugang.js.

// Zweite Sicherung für den vollständigen Klientennamen (Wochendienstplan): Jedes Feld, dessen
// Name auf „vollständig“ passt, wird entfernt – auch wenn es in Airtable umbenannt wurde oder
// ein ähnliches dazukommt (z. B. „Name_vollstaendig“, „Vollständiger Name“).
const VOLLNAME_MUSTER = /vollst(ä|ae)ndig/i;
export function vollNameFelder(record) {
  return Object.keys((record && record.fields) || {}).filter((k) => VOLLNAME_MUSTER.test(k));
}

// Kopie des Records ohne die genannten Felder (Original bleibt unverändert).
export function ohneFelder(record, felder) {
  if (!record || !record.fields) return record;
  const fields = { ...record.fields };
  for (const f of felder) delete fields[f];
  return { ...record, fields };
}

export default async function handler(req, res) {
  if (handledPreflight(req, res)) return;
  if (req.method !== 'GET') {
    res.status(405).json({ status: 'error', message: 'Nur GET' }); return;
  }
  // Token bevorzugt aus Authorization-Header, sonst Query (Alt-Kompatibilität).
  const token = readToken(req);
  try {
    // Token ist base64url; alles andere gilt als ungültig (verhindert Formel-Injection).
    // WICHTIG: 200 + status:"unauthorized" - nur so loggt die App sauber aus.
    if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) {
      res.status(200).json({ status: 'unauthorized' }); return;
    }
    const byToken = encodeURIComponent(`{Session_Token} = '${esc(token)}'`);
    const pdata = await airtable(`${TABLES.PATIENTEN}?filterByFormula=${byToken}&maxRecords=1`);
    const patient = (pdata.records || [])[0];
    if (!patient) { res.status(200).json({ status: 'unauthorized' }); return; }

    // "Zuletzt aktiv" pflegen (gedrosselt): so sieht der Pflegedienst, ob/wann der
    // Klient die App nutzt. Nur schreiben, wenn > 10 Min her (spart Schreibzugriffe).
    // Läuft PARALLEL zu den Datenabfragen statt davor - das spart beim App-Start eine
    // komplette Airtable-Runde. Fehler sind unkritisch und dürfen den Load nie stören.
    const last = patient.fields && patient.fields.Zuletzt_aktiv;
    const stale = !last || (Date.now() - new Date(last).getTime() > 10 * 60 * 1000);
    const aktivitaet = stale
      ? airtable(`${TABLES.PATIENTEN}/${patient.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ fields: { Zuletzt_aktiv: new Date().toISOString() } }),
        }).catch(() => { /* unkritisch */ })
      : Promise.resolve();

    const byPatient = `filterByFormula=${encodeURIComponent(`FIND('${esc(patient.id)}', ARRAYJOIN({PatientID_live}))`)}`;
    // Mitteilungen des Pflegedienstes nur auf Wunsch der App (?mitteilungen=1: App-Start,
    // Tipp auf einen Push, Rückkehr nach >10 Min.) - spart Abfragen bei jedem Nachladen.
    // Ein Fehler dort darf die übrigen Daten nie verhindern (Alarm, Feld bleibt weg).
    const mitMitteilungen = String((req.query && req.query.mitteilungen) || '') === '1';
    // News (Reiter „News“ und Banner der Startseite, api/_news.js) kommen bei denselben Gelegenheiten mit – gelesen
    // NACH den Mitteilungen, nicht gleichzeitig: So laufen nie mehr Airtable-Abfragen auf einmal als bisher
    // (Grenze 5 je Sekunde). Auch hier gilt: Ein Fehler verhindert die übrigen Daten nie (newsSicher wirft nicht).
    const [besuche, tasks, dokumente, kontakte, [mitteilungen, news]] = await Promise.all([
      fetchAll(TABLES.BESUCHE, byPatient),
      fetchAll(TABLES.AUFGABEN, byPatient),
      fetchAll(TABLES.DOKUMENTE, byPatient),
      // FIX: Kontakte NUR des eingeloggten Patienten (vorher: alle Kontakte aller Patienten).
      fetchAll(TABLES.KONTAKTE, byPatient),
      mitMitteilungen
        ? mitteilungenFuer('patient', patient.id).catch((e) => {
          reportError('api/app-data', `Mitteilungen nicht geladen: ${(e && e.message) || e}`, { status: e && e.status });
          return null;
        }).then(async (m) => [m, await newsSicher()])
        : Promise.resolve([null, null]),
    ]);
    // Vor der Antwort abschließen: Serverless-Funktionen werden nach der Antwort eingefroren.
    await aktivitaet;

    // Künftige Einsätze erst nach der Freigabe durch das Büro („Push senden“ auf „Senden“, api/_freigabe.js,
    // Vorgabe Karl 30.11.2026): Vorher sind sie Planung und gehen gar nicht erst an das Gerät des Klienten.
    // Heutige und vergangene Einsätze bleiben wie bisher sichtbar.
    const heute = heuteBerlin();

    // Format exakt wie der bisherige Aggregator get_full_app_data (nur ohne interne Felder)
    res.status(200).json({
      data: {
        patienten_daten: ohneFelder(
          ohneFelder(patient, [...INTERNE_FELDER.patient, ...vollNameFelder(patient), ...hinweisFelder(patient && patient.fields)]),
          zugangsbriefFelder(patient && patient.fields), // Zugangsbrief (enthält die PIN): nie an ein Gerät
        ),
        kontakte,
        // Sperrliste + Schutznetz für Druck-Links (auch unter anderem Feldnamen)
        besuche: besuche.filter((b) => fuerKlientSichtbar(b && b.fields, heute)).map((b) => ohneDruckLinks(ohneFelder(b, [
          ...INTERNE_FELDER.besuch, ...NUR_MITARBEITER_FELDER.besuch, ...ohneLohnFelder(b && b.fields),
          ...hinweisFelder(b && b.fields),
        ]))),
        // Erledigte Aufgaben nur zwei Tage nach dem Abhaken (api/_aufgaben.js, Wunsch Karl 15.12.2026)
        tasks: aufgabenFuerApp(tasks),
        dokumente: dokumente.map((d) => ohneFelder(d, INTERNE_FELDER.dokument)),
        ...(mitteilungen ? { mitteilungen } : {}),
        ...(news ? { news } : {}),
      },
    });
  } catch (e) {
    sendError(res, e, 'api/app-data');
  }
}
