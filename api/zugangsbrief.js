import { airtable, sendError, esc, hookErlaubt } from './_lib.js';
import {
  ZUGANG, AUFTRAG_FEHLER, AUFTRAG_VERSAND, istSenden, personAusFeldern, neuePin, pinAusFeld, briefDateiname, taktgeber,
} from './_zugang.js';
import { erstelleZugangsbriefPdf } from './_zugangsbrief.js';
import { kundenNrKandidaten } from './patient-login.js';

// Interner Hook (Airtable-Automation „Zugangsbrief = Senden“ -> Webhook), KEIN Session-Token-Flow:
// Auth über das gemeinsame Secret im Header X-Hook-Secret (gleiche Env wie Stundenzettel und
// Wochendienstplan). Wunsch der Geschäftsleitung 13.12.2026: Sobald das Büro bei einem Klienten oder
// Mitarbeiter in der Spalte „Zugangsbrief“ die Auswahl „Senden“ wählt, geht der Zugangsbrief als PDF
// (QR-Code, Anmelde-Nummer, PIN) per E-Mail an info@wunschlos-pflege.de.
//
// Dieser Endpoint erzeugt den Brief, legt ihn im internen Feld „Zugangsbrief_PDF“ des Datensatzes ab
// und stellt die Spalte danach auf „Wird gesendet“. Den Versand übernimmt Airtable selbst (Automation
// „Zugangsbrief senden …“: E-Mail mit dem Anhang, danach „Gesendet“ und Feld wieder leer) – so verlässt
// der Brief Airtable nur Richtung Postfach des Pflegedienstes, und es kommt kein weiterer Dienst ins Spiel.
//
// Regeln:
//  - Gearbeitet wird nur, wenn die Spalte beim frischen Lesen wirklich auf „Senden“ steht.
//  - Eine vorhandene PIN bleibt, wie sie ist. Nur wer noch keine hat, bekommt eine neue (6 Ziffern,
//    kryptografisch sicher); sie wird gespeichert, BEVOR der Brief entsteht. Danach wird der Datensatz
//    noch einmal gelesen: Der Brief zeigt immer die PIN, die wirklich gespeichert ist.
//  - Was im Büro behebbar ist (Name fehlt, Kunden-Nr fehlt/doppelt, Mitarbeiter nicht aktiv), steht als
//    Klartext in „Zugangsbrief Stand“, die Spalte springt auf „Fehler“ – ohne Alarm an den Betreiber.
//  - Der Endpoint liefert NIE Daten zurück, nur Status-JSON; PIN, Name und Anschrift stehen in keiner
//    Antwort, keinem Log und keinem Alarm.

// Vercel: Der Aufruf darf bis zu 60 Sekunden dauern. Ein Brief braucht wenige Sekunden; warten mehrere
// (höchstens fünf gleichzeitig, siehe airtable/zugangsbrief-erstellen.js), kommt der letzte entsprechend
// später an die Reihe. Die Automation selbst wartet höchstens 30 Sekunden auf die Antwort.
export const config = { maxDuration: 60 };

const BASE = process.env.AIRTABLE_BASE_ID || 'appI0GYyx7yq85YLH';
const AT_TOKEN = process.env.AIRTABLE_TOKEN || process.env.AIRTABLE_API_KEY;

// abstandMs: Mindestabstand zwischen zwei Anfragen dieses Endpoints an Airtable. Airtable erlaubt
//   5 Anfragen je Sekunde und Base (sonst 30 Sekunden Sperre – für beide Apps). Mit 250 ms bleiben es
//   höchstens 4 je Sekunde, auch wenn mehrere Briefe gleichzeitig angefordert werden. (Massenaufträge
//   fängt schon die Automation ab: höchstens fünf Briefe gleichzeitig, airtable/zugangsbrief-erstellen.js.)
// takt: wartet vor jeder Anfrage an Airtable, bis dieser Abstand zur vorigen eingehalten ist.
export const einstellungen = { abstandMs: 250 };
einstellungen.takt = taktgeber(() => einstellungen.abstandMs);
const imTakt = () => einstellungen.takt();

// Briefe nacheinander: Mehrere Aufrufe in derselben Server-Instanz laufen hintereinander, nie
// gleichzeitig. Ein gescheiterter Brief hält die folgenden nicht auf (die Schlange selbst scheitert nie).
let schlange = Promise.resolve();
function nacheinander(arbeit) {
  const lauf = schlange.then(arbeit);
  schlange = lauf.catch(() => {});
  return lauf;
}

const BERLIN = 'Europe/Berlin';
/** Datum im Brief: „13.12.2026“ (deutsche Zeit). */
export const briefDatum = (jetzt) => new Date(jetzt).toLocaleDateString('de-DE', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: BERLIN,
});
/** Zeitangabe für die Spalte „Zugangsbrief Stand“: „13.12.2026, 08:15 Uhr“ (deutsche Zeit). */
export const zeitText = (jetzt) => `${new Date(jetzt).toLocaleString('de-DE', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: BERLIN,
})} Uhr`;

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ status: 'error', message: 'Nur POST' }); return; }
  if (!hookErlaubt(req)) { res.status(401).json({ status: 'error' }); return; }

  const recordId = String((req.body && req.body.recordId) || '');
  const art = String((req.body && req.body.art) || '');
  if (!/^rec[A-Za-z0-9]{14,}$/.test(recordId) || !Object.hasOwn(ZUGANG, art)) {
    res.status(400).json({ status: 'error', message: 'recordId und art nötig' }); return;
  }
  await nacheinander(() => brief(art, recordId, res));
}

async function brief(art, recordId, res) {
  const z = ZUGANG[art];
  const pfad = `${z.tabelle}/${recordId}`;
  const jetzt = Date.now();
  const zeit = zeitText(jetzt);
  // Jede Anfrage an Airtable im Takt (siehe einstellungen.abstandMs).
  const frage = async (ziel, optionen) => { await imTakt(); return airtable(ziel, optionen); };
  // Gelesen und geschrieben wird über Feld-IDs (umbenennungsfest).
  const lies = () => frage(`${pfad}?returnFieldsByFieldId=true`);
  const schreibe = (fields) => frage(pfad, { method: 'PATCH', body: JSON.stringify({ fields }) });
  // offen = Der Auftrag gehört diesem Aufruf (die Spalte stand beim Lesen auf „Senden“) und hat noch keinen
  // Endstand. Nur dann darf der Fehlerpfad den Datensatz anfassen.
  let offen = false;

  try {
    // 1) Datensatz frisch lesen. Inzwischen gelöscht -> nichts zu tun (kein Fehler, kein Alarm).
    let datensatz;
    try {
      datensatz = await lies();
    } catch (e) {
      if (e && e.status === 404) { res.status(200).json({ status: 'skipped' }); return; }
      throw e;
    }
    const f = datensatz.fields || {};

    // 2) Nur wenn die Spalte wirklich auf „Senden“ steht (ein doppelter oder verspäteter Aufruf bewirkt nichts).
    if (!istSenden(f[z.auftrag])) { res.status(200).json({ status: 'skipped' }); return; }
    offen = true;

    // 3) Angaben prüfen. Was das Büro selbst beheben kann, steht als Klartext in „Zugangsbrief Stand“.
    const ablehnen = async (grund) => {
      await schreibe({ [z.auftrag]: AUFTRAG_FEHLER, [z.stand]: `Nicht gesendet (${zeit}): ${grund}` });
      offen = false;
      res.status(200).json({ status: 'rejected' });
    };
    const angaben = personAusFeldern(art, f);
    if (angaben.fehler) { await ablehnen(angaben.fehler); return; }

    // 3b) Klient: Die Anmeldung sucht die Kunden-Nr (api/patient-login.js) und nimmt den ersten Treffer.
    //     Gesucht wird hier genau so – findet die Suche nicht genau DIESEN einen Klienten, käme er mit
    //     dem Brief nicht in seinen Zugang (oder in einen fremden). Dann lieber kein Brief.
    if (art === 'klient') {
      const kandidaten = [...new Set([angaben.person.nummer, ...kundenNrKandidaten(angaben.person.nummer)])];
      const formel = encodeURIComponent(`OR(${kandidaten.map((k) => `{Kunden_Nr}='${esc(k)}'`).join(',')})`);
      const treffer = await frage(`${z.tabelle}?filterByFormula=${formel}&maxRecords=3&fields%5B%5D=Kunden_Nr`);
      const ids = (treffer.records || []).map((r) => r.id);
      if (ids.length !== 1 || ids[0] !== recordId) {
        await ablehnen(ids.length > 1
          ? 'Die Kunden-Nr ist mehrfach vergeben. Jede Nummer darf nur bei einem Klienten stehen (auch „L42“ und „L00042“ gelten als dieselbe).'
          : 'Die Kunden-Nr wird bei der Anmeldung nicht gefunden. Bitte die Kunden-Nr prüfen.');
        return;
      }
    }

    // 4) PIN: vorhandene bleibt; sonst neue vergeben, speichern und den Datensatz noch einmal lesen.
    //    In den Brief kommt, was danach wirklich im Feld steht – nie eine PIN, die nicht gespeichert ist.
    let pin = angaben.pin.pin;
    if (angaben.pin.leer) {
      await schreibe({ [z.pin]: Number(neuePin()) });
      const gespeichert = pinAusFeld(((await lies()).fields || {})[z.pin]);
      if (!gespeichert.pin) throw new Error('Zugangsbrief: neue PIN wurde nicht gespeichert');
      pin = gespeichert.pin;
    }

    // 5) Brief erzeugen (Datum in deutscher Zeit)
    const bytes = await erstelleZugangsbriefPdf({ ...angaben.person, pin, datum: briefDatum(jetzt) });

    // 6) Lag noch ein älterer Brief im Feld (ein früherer Versand kam nicht zum Abschluss), zuerst leeren –
    //    die E-Mail trägt nur den neuen Brief.
    if (Array.isArray(f[z.pdf]) && f[z.pdf].length > 0) await schreibe({ [z.pdf]: [] });

    // 7) Brief im internen Feld ablegen
    await imTakt();
    const up = await fetch(`https://content.airtable.com/v0/${BASE}/${recordId}/${z.pdf}/uploadAttachment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${AT_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contentType: 'application/pdf',
        filename: briefDateiname(art, angaben.person.nummer),
        file: Buffer.from(bytes).toString('base64'),
      }),
    });
    if (!up.ok) {
      const e = new Error('Upload fehlgeschlagen');
      e.status = up.status;
      e.detail = await up.json().catch(() => ({}));
      throw e;
    }

    // 8) „Wird gesendet“ – bewusst der LETZTE Schreibzugriff und erst, wenn der Brief vollständig abgelegt
    //    ist: Auf diese Auswahl wartet die Automation „Zugangsbrief senden …“ (E-Mail mit dem Anhang,
    //    danach „Gesendet“ und Feld wieder leer).
    await schreibe({
      [z.auftrag]: AUFTRAG_VERSAND,
      [z.stand]: `Brief erstellt (${zeit}) – die E-Mail an das Büro folgt in wenigen Sekunden.${angaben.anschriftFehlt ? ' Hinweis: Die Anschrift ist unvollständig.' : ''}`,
    });
    offen = false; // übergeben: Ab hier gehört der Datensatz der Versand-Automation

    // Bewusst keine Angaben zur Person in der Antwort - nur Status.
    res.status(200).json({ status: 'success' });
  } catch (e) {
    // Offener Auftrag: Spalte -> „Fehler“ mit Hinweis, ein schon abgelegter Brief wird wieder entfernt
    // (best effort). War der Datensatz gar nicht lesbar oder ist der Auftrag schon abgeschlossen, bleibt er
    // unberührt – ein Brief, der gerade verschickt wird, darf nicht auf „Fehler“ springen; die Spalte stellt
    // dann der Fehler-Zweig der Automation ein. Danach der Standard-Fehlerpfad (Alarm-Mail, 429 -> 503,
    // keine Airtable-Details an den Aufrufer).
    if (offen) {
      try {
        await schreibe({
          [z.auftrag]: AUFTRAG_FEHLER,
          [z.stand]: `Technischer Fehler (${zeit}) – bitte später noch einmal „Senden“ wählen. Der Betreiber ist informiert.`,
          [z.pdf]: [],
        });
      } catch (_) { /* Statuspflege darf den Fehlerpfad nicht stören */ }
    }
    sendError(res, e, 'api/zugangsbrief');
  }
}
