import { airtable, requireAuth, ownOr403, sendError, reportError, handledPreflight, TABLES, NICHT_MEHR_DA } from './_lib.js';
import { fuerKlientSichtbar, heuteBerlin, MELDUNG_OFFEN, meldungOffen } from './_freigabe.js';
import { nachBestaetigungMelden } from './_bestaetigung.js';
import { anfragenNachfuehren } from './_terminantwort.js';

const URLAUB = 'tblPfBhWtAg9GEhWb'; // Patienten-Urlaub
const TERMINANFRAGEN = 'tblabkgCUxZmRzz6h'; // Inbox für Klienten-Terminwünsche (nicht der Dienstplan)

// Abgesagte Termine lassen sich in der App weder bestätigen noch verschieben (Meldung 29.11.2026): „Termin ok“
// würde einen vom Büro abgesagten Termin sonst wieder auf „Bestätigt“ setzen. Die App zeigt dafür keine Knöpfe
// (src/termine.ts); das hier schützt z. B. eine Ansicht, die vor der Absage geladen wurde.
export const TERMIN_ABGESAGT = 'Dieser Termin wurde abgesagt.';
// „Termin ok“ gilt für die Uhrzeit, die der Klient auf seiner Karte sieht (die App schickt sie mit). Hat das Büro den
// Termin seitdem verschoben – z. B. einen Vorschlag berichtigt (api/_terminantwort.js) –, hätte er sonst unbemerkt eine
// andere Zeit zugesagt. Ältere App-Stände schicken keine Uhrzeit: Für sie bleibt es wie bisher.
export const TERMIN_GEAENDERT = 'Dieser Termin wurde inzwischen geändert.';
const andereUhrzeit = (rec, gesehen) => Math.abs(Date.parse(String(gesehen || '')) - Date.parse(String(rec.fields.Uhrzeit || ''))) >= 60000; // eine Angabe fehlt: NaN, also nein
const statusVon = (rec) => {
  const v = rec && rec.fields ? rec.fields.Status : '';
  return String((v && typeof v === 'object' ? v.name : v) || '').trim();
};

// Noch nicht freigegebene Planung (künftig, ohne „Senden“, api/_freigabe.js): Für den Klienten gibt es den Termin
// noch nicht - die App zeigt ihn nicht (/api/app-data). Kommt trotzdem eine Antwort darauf (z. B. aus einer
// Ansicht von vor dem Update), gilt dieselbe Antwort wie bei einem gelöschten Termin: 404, nichts geschrieben,
// kein Alarm. Die App meldet „Diesen Termin gibt es nicht mehr“ und lädt neu.
function nochPlanung(res, rec) {
  if (fuerKlientSichtbar(rec && rec.fields, heuteBerlin())) return false;
  res.status(404).json({ status: 'error', message: NICHT_MEHR_DA });
  return true;
}

// Ersetzt den n8n-Webhook "service_submit" – vollständig auf Vercel, ohne n8n.
// Erwartet JSON (kein FormData mehr):
//   { token, typ, recordId?, nachricht?, betreff?, wunschDatum?, wunschZeit?, uhrzeit? }
export default async function handler(req, res) {
  if (handledPreflight(req, res)) return;
  if (req.method !== 'POST') { res.status(405).json({ status: 'error', message: 'Nur POST' }); return; }
  try {
    const patient = await requireAuth(req, res);
    if (!patient) return;

    const { typ, recordId, nachricht, betreff, wunschDatum, wunschZeit, uhrzeit } = req.body || {};
    const t = String(typ || '');

    // Terminbestätigung: eigener Besuch -> Status "Bestätigt"
    if (t.includes('Termin_bestatigen')) {
      const rec = await ownOr403(res, TABLES.BESUCHE, recordId, patient.id);
      if (!rec) return;
      if (nochPlanung(res, rec)) return;
      if (statusVon(rec) === 'Abgesagt') { res.status(409).json({ status: 'error', message: TERMIN_ABGESAGT }); return; }
      if (andereUhrzeit(rec, uhrzeit)) { res.status(409).json({ status: 'error', message: TERMIN_GEAENDERT, grund: 'geaendert' }); return; }
      const speichern = (fields) => airtable(`${TABLES.BESUCHE}/${recordId}`, { method: 'PATCH', body: JSON.stringify({ fields }) });
      // Terminanfrage des Büros (Haken „MA_Meldung_offen“, api/_freigabe.js - Wunsch der Geschäftsleitung
      // 14.12.2026): Die Pflegekraft weiß von dem Einsatz noch nichts. Mit der Bestätigung des Klienten bekommt
      // sie ihre Meldung „Neuer Einsatz“ - genau eine: Der Haken kommt im SELBEN Schreibzugriff wie der Status
      // weg, ein weiteres „Termin ok“ meldet nichts mehr. Ohne Haken bleibt alles wie bisher.
      if (!meldungOffen(rec.fields)) {
        await speichern({ Status: 'Bestätigt' });
      } else {
        try {
          await speichern({ Status: 'Bestätigt', [MELDUNG_OFFEN]: false });
        } catch (e) {
          // Feld inzwischen umbenannt/gelöscht: Die Bestätigung des Klienten zählt trotzdem (Alarm an den Betreiber).
          if (!e || e.status !== 422) throw e;
          reportError('api/service-submit', `Besuche: Feld ${MELDUNG_OFFEN} lässt sich nicht schreiben (fehlt oder umbenannt?) - Termin ohne den Haken bestätigt`, { status: e.status });
          await speichern({ Status: 'Bestätigt' });
        }
      }
      // Beides stört die Bestätigung nie: wirft nicht, wartet höchstens einige Sekunden, meldet Fehler selbst.
      //  - Meldung „Neuer Einsatz“ an die Pflegekraft (nur mit Haken, siehe oben)
      //  - War der Termin ein Vorschlag aus „Terminanfragen“: Die Zeile des Büros steht danach auf „Übernommen“.
      await Promise.all([meldungOffen(rec.fields) ? nachBestaetigungMelden(rec) : null, anfragenNachfuehren(rec, 'zugesagt')]);
      res.status(200).json({ status: 'success' }); return;
    }

    // Terminverschiebung: eigener Besuch -> Status "Änderungswunsch" + Notiz
    if (t.includes('Terminverschiebung')) {
      const rec = await ownOr403(res, TABLES.BESUCHE, recordId, patient.id);
      if (!rec) return;
      if (nochPlanung(res, rec)) return;
      if (statusVon(rec) === 'Abgesagt') { res.status(409).json({ status: 'error', message: TERMIN_ABGESAGT }); return; }
      await airtable(`${TABLES.BESUCHE}/${recordId}`, {
        method: 'PATCH',
        body: JSON.stringify({ fields: { Status: 'Änderungswunsch', Notiz_Patient: String(nachricht || '').slice(0, 2000) } }),
      });
      // Zusätzlich als Eintrag in die Inbox "Terminanfragen" (Art: Terminänderung),
      // damit der Pflegedienst den Änderungswunsch dort zentral sieht und den
      // betroffenen Termin direkt anklicken kann – nicht nur als Markierung im Dienstplan.
      const rf = rec.fields || {};
      const betreff = `Terminänderung: ${String(rf['Tätigkeit'] || 'Termin')}${rf['Datum'] ? ' am ' + rf['Datum'] : ''}`.slice(0, 200);
      await airtable(TERMINANFRAGEN, {
        method: 'POST',
        body: JSON.stringify({ fields: {
          Art: 'Terminänderung',
          Betreff: betreff,
          Klient: [patient.id],
          Nachricht: String(nachricht || '').slice(0, 2000),
          Betroffener_Termin: [recordId],
          Status: 'Neu',
        }, typecast: true }),
      });
      // War der Termin ein Vorschlag aus „Terminanfragen“: Die beantwortete Zeile ist erledigt, es geht in der neuen weiter.
      await anfragenNachfuehren(rec, 'aendern');
      res.status(200).json({ status: 'success' }); return;
    }

    // Neue Terminanfrage: KOMMT NICHT in den Dienstplan (Besuche), sondern in die
    // separate Inbox-Tabelle "Terminanfragen". Der Pflegedienst prüft sie dort und
    // legt erst nach Zuweisung eines Mitarbeiters einen echten Einsatz an. So
    // entstehen keine Einsätze ohne Mitarbeiter im Dienstplan.
    if (t.includes('Terminanfrage')) {
      const fields = {
        Art: 'Neue Anfrage',
        Betreff: String(betreff || 'Terminanfrage').slice(0, 200),
        Klient: [patient.id],
        Nachricht: String(nachricht || '').slice(0, 2000),
        Status: 'Neu',
      };
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(wunschDatum || ''))) fields.Wunsch_Datum = wunschDatum;
      if (wunschZeit) fields.Wunsch_Zeit = String(wunschZeit).slice(0, 20);
      const data = await airtable(TERMINANFRAGEN, {
        method: 'POST', body: JSON.stringify({ fields, typecast: true }),
      });
      res.status(200).json({ status: 'success', id: data.id }); return;
    }

    // Widerruf digitale Rechnung: Datum am eigenen Patienten-Record setzen
    if (t.includes('Widerruf')) {
      await airtable(`${TABLES.PATIENTEN}/${patient.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ fields: { Digitale_Rechnung_Widerrufen_Am: new Date().toISOString().slice(0, 10) }, typecast: true }),
      });
      res.status(200).json({ status: 'success' }); return;
    }

    // Urlaubsmeldung des Patienten: neuer Urlaub-Record
    if (t.includes('Urlaub')) {
      const data = await airtable(URLAUB, {
        method: 'POST',
        body: JSON.stringify({ fields: { Status: 'Neu', Patient: [patient.id], Zeitraum: String(nachricht || '').slice(0, 500) }, typecast: true }),
      });
      res.status(200).json({ status: 'success', id: data.id }); return;
    }

    res.status(400).json({ status: 'error', message: 'Unbekannter Typ' });
  } catch (e) {
    sendError(res, e, 'api/service-submit');
  }
}
