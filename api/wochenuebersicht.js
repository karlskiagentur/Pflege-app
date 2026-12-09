import { timingSafeEqual } from 'node:crypto';
import { airtable, fetchAll, fetchAllOptional, sendError, reportError, esc, TABLES } from './_lib.js';
import { wochenBereich, wocheZuDatum, BESUCHE_PFLICHTFELDER, BESUCHE_FELDER_OPTIONAL } from './_dienstplan.js';
import { baueWoche, erstelleWochenuebersichtPdf, MA_NAME_VOLLSTAENDIG_FELD } from './_wochenuebersicht.js';
import { LEISTUNGSGRUPPE_ABFRAGE, LEISTUNGSGRUPPE_FELD_ID, klientenMitVerordnung38 } from './_leistungsgruppe.js';
import { neuesteZuerst } from './stundenzettel.js';

// Interner Hook (Airtable-Automation "Status = Erstellen" -> Webhook), KEIN Session-Token-Flow:
// Auth über das gemeinsame Secret im Header X-Hook-Secret (gleiche Env wie der Stundenzettel).
// Erzeugt den Wochendienstplan ALLER Mitarbeiter als PDF (A4 quer) und hängt ihn an die Zeile
// der Tabelle "Wochendienstplan". Layout und Fachregeln: api/_wochenuebersicht.js.
//
// Der Endpoint liefert NIE Daten zurück, nur Status-JSON (das Blatt ist vertraulich).

const WOCHENPLAN = 'Wochendienstplan';  // Tabellenname (die ID trägt Claude nach dem Anlegen nach)
const DATEI_FELD = 'Datei';             // Anhang-Feld (uploadAttachment akzeptiert Feldnamen)

const BASE = process.env.AIRTABLE_BASE_ID || 'appI0GYyx7yq85YLH';
const AT_TOKEN = process.env.AIRTABLE_TOKEN || process.env.AIRTABLE_API_KEY;

/** Zeitkonstanter Vergleich des Hook-Secrets; fehlendes Env lehnt ebenfalls ab (nie offen). */
export function hookErlaubt(req) {
  const soll = String(process.env.STUNDENZETTEL_SECRET || '');
  const ist = String((req.headers && (req.headers['x-hook-secret'] || req.headers['X-Hook-Secret'])) || '');
  return soll.length >= 16 && ist.length === soll.length
    && timingSafeEqual(Buffer.from(ist), Buffer.from(soll));
}

/** "2026-11-09" + KW 46/2026 -> Dateiname "Wochendienstplan_2026-KW46.pdf" */
export const dateiname = (bereich) => `Wochendienstplan_${bereich.jahr}-KW${String(bereich.kw).padStart(2, '0')}.pdf`;

/** Airtable-Formel: alle Besuche der Woche (Datum im Bereich; ohne Mitarbeiter-Filter). */
export function wochenFormel(bereich) {
  const ab = `DATETIME_PARSE('${bereich.montag}', 'YYYY-MM-DD')`;
  const bis = `DATETIME_PARSE('${bereich.sonntag}', 'YYYY-MM-DD')`;
  return `AND({Datum}, IS_AFTER({Datum}, DATEADD(${ab}, -1, 'days')), IS_BEFORE({Datum}, DATEADD(${bis}, 1, 'days')))`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ status: 'error', message: 'Nur POST' }); return; }
  if (!hookErlaubt(req)) { res.status(401).json({ status: 'error' }); return; }

  const recordId = String((req.body && req.body.recordId) || '');
  if (!/^rec[A-Za-z0-9]{14,}$/.test(recordId)) {
    res.status(400).json({ status: 'error', message: 'recordId nötig' }); return;
  }

  try {
    // 1) Zeile der Tabelle "Wochendienstplan": Feld "Woche" (Datum) bestimmt die Woche;
    //    leer = laufende Woche.
    const zeile = await airtable(`${WOCHENPLAN}/${recordId}`);
    const zf = zeile.fields || {};
    const woche = String(zf.Woche || '').slice(0, 10);
    const bereich = /^\d{4}-\d{2}-\d{2}$/.test(woche) ? wocheZuDatum(woche) : wochenBereich(Date.now(), 0);

    // 2) Besuche der Woche (alle Mitarbeiter) + Personal. Nur die Felder, die das Blatt braucht.
    //    Optionale Spalten (z. B. „Abrechnen ohne Lohn“): fehlen sie in Airtable, entsteht das
    //    Blatt trotzdem – ohne diese Markierung, mit Alarm an den Betreiber.
    const besucheFelder = [...BESUCHE_PFLICHTFELDER, 'Pfleger_ID', 'Dauer_Ist', 'Ist_Stunden_Monat'];
    // Personal mit vollem Namen (nur für dieses Blatt). Fehlt das Feld (umbenannt/gelöscht),
    // entsteht das Blatt trotzdem mit den Kurznamen und der Betreiber bekommt einen Alarm.
    const personalFelder = 'fields%5B%5D=Name&fields%5B%5D=Aktiv';
    const personalLaden = async () => {
      try {
        return await fetchAll(TABLES.PERSONAL, `${personalFelder}&fields%5B%5D=${encodeURIComponent(MA_NAME_VOLLSTAENDIG_FELD)}`);
      } catch (e) {
        if (!e || e.status !== 422) throw e;
        try { reportError('api/wochenuebersicht', 'Feld "Name_Vollständig" (Personal) nicht lesbar - Blatt mit Kurznamen erzeugt', { status: e.status }); } catch (_) { /* Alarm darf das Blatt nicht verhindern */ }
        return fetchAll(TABLES.PERSONAL, personalFelder);
      }
    };
    const [besuche, personal] = await Promise.all([
      fetchAllOptional(
        TABLES.BESUCHE, `filterByFormula=${encodeURIComponent(wochenFormel(bereich))}`,
        besucheFelder, BESUCHE_FELDER_OPTIONAL, 'api/wochenuebersicht',
      ),
      personalLaden(),
    ]);

    // 2b) Klienten mit Leistungsgruppe „Verordnung §38“ – sie werden anders abgerechnet, ihre
    //     Einsätze tragen auf dem Blatt den Vermerk „§38“. Gelesen wird EINE Spalte der Klienten
    //     über ihre Feld-ID (umbenennungsfest), bewusst erst NACH den Einsätzen und nicht
    //     gleichzeitig (Airtable erlaubt 5 Anfragen je Sekunde). Gibt es die Spalte nicht mehr
    //     (422), entsteht das Blatt trotzdem – ohne Vermerk, mit Alarm an den Betreiber. Jeder
    //     andere Fehler (Überlast, Störung) läuft wie bei den Einsätzen in den Fehlerpfad: lieber
    //     „Fehler“ und ein zweiter Versuch als ein Blatt, auf dem der Vermerk still fehlt.
    const verordnung38Laden = async () => {
      try {
        return klientenMitVerordnung38(await fetchAll(TABLES.PATIENTEN, LEISTUNGSGRUPPE_ABFRAGE));
      } catch (e) {
        if (!e || e.status !== 422) throw e;
        try { reportError('api/wochenuebersicht', `Spalte "Leistungsgruppe" der Klienten (${LEISTUNGSGRUPPE_FELD_ID}) nicht lesbar - Blatt ohne Vermerk "§38" erzeugt`, { status: e.status }); } catch (_) { /* Alarm darf das Blatt nicht verhindern */ }
        return new Set();
      }
    };
    const verordnung38 = await verordnung38Laden();

    const jetzt = Date.now();
    const daten = baueWoche(besuche, personal, bereich, jetzt, verordnung38);
    const stand = new Date(jetzt).toLocaleString('de-DE', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'Europe/Berlin',
    });
    const bytes = await erstelleWochenuebersichtPdf({ ...daten, stand });

    // 3) PDF anhängen (uploadAttachment hängt hinten an, frühere Fassungen bleiben erhalten)
    const vorher = zf[DATEI_FELD] || [];
    const name = dateiname(bereich);
    const up = await fetch(`https://content.airtable.com/v0/${BASE}/${recordId}/${DATEI_FELD}/uploadAttachment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${AT_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentType: 'application/pdf', filename: name, file: Buffer.from(bytes).toString('base64') }),
    });
    if (!up.ok) {
      const e = new Error('Upload fehlgeschlagen');
      e.status = up.status;
      e.detail = await up.json().catch(() => ({}));
      throw e;
    }
    const nachher = (await up.json().catch(() => ({})))?.fields?.[DATEI_FELD] || [];

    // 4) Ergebnis in die Zeile schreiben: Titel, Stand, Status. Die neue Fassung nach vorne
    //    (uploadAttachment hängt hinten an; frühere bleiben als Anhang erhalten).
    const fields = {
      Titel: `Wochendienstplan KW ${bereich.kw}/${bereich.jahr}`,
      Stand: stand,
      Status: 'Erstellt',
    };
    const sortiert = neuesteZuerst(vorher, nachher);
    if (sortiert) fields[DATEI_FELD] = sortiert;
    await airtable(`${WOCHENPLAN}/${recordId}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields, typecast: true }),
    });

    // Bewusst keine Plandaten in der Antwort - nur Status (das Blatt ist vertraulich).
    res.status(200).json({
      status: 'success', kw: bereich.kw, jahr: bereich.jahr,
      mitarbeiter: daten.mitarbeiter.length, seiten: Math.max(1, Math.ceil(daten.mitarbeiter.length / 4)),
    });
  } catch (e) {
    // Status -> Fehler (best effort), dann Standard-Fehlerpfad (Alarm-Mail, 429 -> 503,
    // keine Airtable-Details an den Aufrufer).
    try {
      await airtable(`${WOCHENPLAN}/${recordId}`, {
        method: 'PATCH',
        body: JSON.stringify({ fields: { Status: 'Fehler' }, typecast: true }),
      });
    } catch (_) { /* Statuspflege darf den Fehlerpfad nicht stören */ }
    sendError(res, e, 'api/wochenuebersicht');
  }
}
