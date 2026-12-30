import webpush from 'web-push';
import { airtable, fetchAll, sendInfoCopy, reportError, datensatzErlaubt, datensatzErgebnis, TABLES } from './_lib.js';
import { lohnUploadPush } from './_lohn.js';
import { terminantwortSenden, anfragenNachfuehren } from './_terminantwort.js';
import { pushNutzlast, einsatzZeitText, einsatzBei, mitarbeiterEinsatzText } from './_push.js';
import { MITTEILUNGEN, zielgruppeNormal, mitteilungText } from './_mitteilungen.js';
import { abwesenheit } from './_zeitkonto.js';
import { fuerMitarbeiterSichtbar, vorAbsageSichtbar, heuteBerlin, MELDUNG_OFFEN, meldungOffen, anfrageLaeuft, TEXT_AN_KLIENT } from './_freigabe.js';

// Die Texte für die Pflegekraft stehen in api/_push.js; von hier weiter erreichbar wie bisher.
export { mitarbeiterEinsatzText };

// Push-Ereignisse aus den Airtable-Automationen: { type, recordId }.
//   besuch         Termin freigegeben (Push_senden = "Senden") -> Klient + eingeplanter Mitarbeiter
//                  (erst damit sieht die Pflegekraft einen künftigen Einsatz, api/_freigabe.js)
//                  (Urlaub/Abwesenheit, eigene Zeile ohne Klient: nur der Mitarbeiter)
//                  (Status "Anfrage" = Terminanfrage an den Klienten: NUR der Klient. Die Pflegekraft erfährt
//                  erst nach der Bestätigung davon - Haken "MA_Meldung_offen", api/_freigabe.js; bestätigt der
//                  Klient in der App, meldet es /api/service-submit über api/_bestaetigung.js)
//   absage         Termin abgesagt (Status "Abgesagt")         -> eingeplanter Mitarbeiter (nur wenn er
//                  den Einsatz schon sehen konnte - nicht bei noch nicht freigegebener Planung und nicht
//                  bei einer Terminanfrage, von der er noch nichts weiß)
//   dokument       Dokument freigegeben                         -> Klient
//   mitteilung     Mitteilung auf "Senden"                      -> laut Zielgruppe + Verknüpfte
//   terminanfrage  Anfrage eines Klienten (E-Mail ans Büro)     -> bei Änderungswunsch: Mitarbeiter des Termins
//   terminantwort  Antwort des Büros auf eine solche Anfrage    -> Klient (Absage, neuer Termin oder Text;
//                  legt auch den Vorschlag im Dienstplan an, api/_terminantwort.js)
//   lohnabrechnung Lohnabrechnung hochgeladen                   -> der Mitarbeiter (api/_lohn.js)
// Jeder Push trägt ein Ziel (siehe api/_push.js): ein Tipp darauf öffnet in der App genau die
// Ansicht, in der der Inhalt steht. Inhalte kommen immer aus dem Datensatz, nie aus dem
// Aufruf - und jeder Typ hat eine eigene Sperre gegen wiederholtes Auslösen.

// VAPID/web-push-Konfiguration (Env VAPID_PRIVATE_KEY). Pushs gehen nur über diese Route und api/_push.js:
// Inhalte immer aus dem Datensatz. Die früheren Relays /api/send-push und /api/send-push-pfleger (ohne
// Anmeldung, beliebiger Text) sind seit der Gesamtprüfung 29.11.2026 entfernt.
const VAPID_PUBLIC_KEY =
  'BGsTbCfunMpxOpMNTuMy9S5ERDA1yUi3mYhWa5zkBOXrcCnDxLSaYt4ixweedP7zhP4sOUG3--ZrjssD0W2daFo';
webpush.setVapidDetails(
  'mailto:soulstories.love@gmail.com',
  VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

const TITLE = 'Wunschlos Pflege';
export const ABSAGE_SPERRE_MS = 10 * 60 * 1000; // höchstens ein Absage-Push je Einsatz in 10 Min.

// Lookup-/Link-Felder tolerant auslesen
const firstLink = (v) => (Array.isArray(v) ? v[0] : v);
const val = (v) => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));
const txt = (v) => {
  const x = val(v);
  return String(x && typeof x === 'object' && 'name' in x ? x.name : x);
};
const linkIds = (v) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean))];

// de-DE Datum + Uhrzeit (deutsche Zeitzone, damit die Uhrzeit stimmt) - Klienten-Texte
function fmt(v) {
  const raw = val(v);
  if (!raw) return '';
  const d = new Date(raw);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('de-DE', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin',
  });
}

// Datensatz laden. Nicht gefunden (404) -> null (fachlich leer);
// echte Fehler (Airtable nicht erreichbar, 429, 5xx) werfen weiter -> 500.
async function loadRec(table, id) {
  if (!id) return null;
  try {
    return await airtable(`${table}/${id}`);
  } catch (e) {
    if (e && e.status === 404) return null;
    throw e;
  }
}

// Empfänger: Abo (JSON-Text) -> Push-Inhalt. Dasselbe Abo bekommt nur EINEN Push.
function aboVon(rec) {
  const abo = rec && rec.fields && rec.fields.Push_Subscription;
  if (!abo) return '';
  return typeof abo === 'string' ? abo : JSON.stringify(abo);
}
function hinzufuegen(empfaenger, rec, nutzlast) {
  const abo = aboVon(rec);
  if (abo && !empfaenger.has(abo)) empfaenger.set(abo, nutzlast);
}
const aktiv = (rec) => !!(rec && rec.fields && rec.fields.Aktiv);

// Endpoint gekürzt fürs Log (letzte ~12 Zeichen genügen zur Unterscheidung)
const kurzEndpoint = (sub) => {
  try { const e = JSON.parse(sub).endpoint || ''; return '...' + e.slice(-12); } catch { return '?'; }
};

// Versendet an alle Empfänger, sammelt je Abo ein Detail-Ergebnis (fürs Airtable-Log)
async function sendToAll(empfaenger) {
  let gesendet = 0, fehlgeschlagen = 0;
  const details = [];
  for (const [s, payload] of empfaenger) {
    const endpointKurz = kurzEndpoint(s);
    try {
      const r = await webpush.sendNotification(JSON.parse(s), payload);
      gesendet++;
      details.push({ endpointKurz, code: (r && r.statusCode) || 201 });
    } catch (err) {
      fehlgeschlagen++;
      const code = err && err.statusCode;
      const eintrag = { endpointKurz, code: code || 'ERR' };
      if (code === 404 || code === 410) {
        eintrag.hinweis = 'Abo abgelaufen - Benachrichtigungen in der App neu aktivieren';
      } else {
        eintrag.fehler = String((err && err.message) || err);
      }
      console.error('Push fehlgeschlagen:', endpointKurz, code, err && err.body);
      details.push(eintrag);
    }
  }
  return { gesendet, fehlgeschlagen, details };
}

// Mitarbeiter eines Einsatzes (eingeplant + ggf. Vertretung), nur aktive, ohne Doppelte.
async function einsatzMitarbeiter(f) {
  const liste = [];
  for (const id of linkIds([...linkIds(f.Pfleger), ...linkIds(f.Pfleger_Ersatz)])) {
    const p = await loadRec(TABLES.PERSONAL, id);
    if (aktiv(p)) liste.push(p);
  }
  return liste;
}

// Freigabe sofort belegen: „Push senden“ auf „Gesendet“ - VOR dem Laden der Empfänger und dem Versand.
// Die Automationen melden bei jedem Lauf alle Zeilen mit „Senden“ (selbstheilend). Setzt das Büro mehrere
// Zeilen gleichzeitig auf „Senden“, laufen mehrere Meldungen parallel; wurde erst nach dem Versand
// markiert, sah jeder Lauf die Zeile noch auf „Senden“ und schickte den Push erneut (doppelte
// Meldungen an Klient und Pflegekraft). Schlägt danach etwas fehl, wird der Betreiber alarmiert; es gibt
// bewusst kein automatisches Zurücksetzen auf „Senden“ (das würde die Automation ohne Ende auslösen).
// zusatz: weitere Felder im SELBEN Schreibzugriff - der Haken „MA_Meldung_offen“ einer Terminanfrage (gesetzt
// oder entfernt, api/_freigabe.js). Nimmt Airtable das Feld nicht an (422, z. B. umbenannt oder gelöscht), wird
// nur die Freigabe belegt und der Betreiber alarmiert; die Antwort false sagt dem Aufrufer: ohne Haken weiter.
async function freigabeBelegen(tabelle, id, zusatz = null) {
  const schreiben = (fields) => airtable(`${tabelle}/${id}`, { method: 'PATCH', body: JSON.stringify({ fields }) });
  if (!zusatz) { await schreiben({ Push_senden: 'Gesendet' }); return true; }
  try {
    await schreiben({ Push_senden: 'Gesendet', ...zusatz });
    return true;
  } catch (e) {
    if (!e || e.status !== 422) throw e;
    reportError('api/push-event', `Besuche: Feld ${Object.keys(zusatz).join(', ')} lässt sich nicht schreiben (fehlt oder umbenannt?) - Freigabe ohne den Haken belegt, Terminanfragen laufen wie früher`, { status: e.status });
    await schreiben({ Push_senden: 'Gesendet' });
    return false;
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ status: 'error', message: 'Nur POST' }); return; }

  const { type, recordId, ereignis } = req.body || {};

  // Leere/kaputte Payloads (z.B. Airtable-Testläufe) sind kein Fehler
  if (!type || !recordId) {
    res.status(200).json({ status: 'skipped', grund: 'Ungültiger Aufruf' }); return;
  }
  if (!/^rec[A-Za-z0-9]{14}$/.test(String(recordId))) {
    res.status(200).json({ status: 'skipped', grund: 'Ungültige ID' }); return;
  }
  // Schutzbremse (api/_bremse.js): Wer reihenweise IDs rät, wird abgewiesen – Airtable selbst schickt nur echte.
  if (!datensatzErlaubt(req)) { res.status(429).json({ status: 'error', message: 'Zu viele unbekannte Datensätze' }); return; }
  const ereignisLaden = async (tabelle) => {
    const rec = await loadRec(tabelle, recordId);
    datensatzErgebnis(req, !!rec);
    return rec;
  };
  const antworten = (ergebnis) => {
    datensatzErgebnis(req, !/nicht gefunden$/.test(String(ergebnis.grund || '')));
    res.status(200).json(ergebnis);
  };

  try {
    // Lohnabrechnung hochgeladen -> Push an den Mitarbeiter (eigene Regeln in api/_lohn.js:
    // nur einmal je Eintrag, nur frische Uploads, nur an den zugeordneten Mitarbeiter).
    if (type === 'lohnabrechnung') {
      antworten(await lohnUploadPush(recordId, Date.now()));
      return;
    }

    // Antwort des Büros auf eine Terminanfrage (Spalte „Antwort an Klient“): eigene Regeln in api/_terminantwort.js.
    if (type === 'terminantwort') {
      antworten(await terminantwortSenden(recordId));
      return;
    }

    const empfaenger = new Map();
    let message = '';
    let infoKopie = null; // { typ, empfaenger } -> Info-Kopie ans Büro (nur besuch/dokument/mitteilung)
    let gateTable = null; // Besuche/Dokumente: Push nur nach bewusster Freigabe (Push_senden='Senden')
    let leerGrund = 'Kein Push-Abo (als Gesendet markiert)';

    if (type === 'besuch') {
      const rec = await ereignisLaden(TABLES.BESUCHE);
      if (!rec) { res.status(200).json({ status: 'skipped', grund: 'Besuch nicht gefunden' }); return; }
      const f = rec.fields || {};
      // Bestaetigungs-Gate: Push nur, wenn der Mitarbeiter im Interface aktiv freigegeben hat.
      if (txt(f.Push_senden) !== 'Senden') { res.status(200).json({ status: 'skipped', grund: 'Push nicht freigegeben' }); return; }
      gateTable = TABLES.BESUCHE;
      // Anlass serverseitig aus dem Datensatz ableiten - der Freigabe-Trigger
      // (Push_senden='Senden') kennt den Anlass nicht. Status/Hervorhebung sind
      // die verlässliche Quelle; ein explizit übergebenes ereignis bleibt Fallback.
      const status = txt(f.Status);
      const marker = txt(f.Hervorhebung);
      let anlass = ereignis || 'Neu';
      if (status === 'Abgesagt' || marker === 'Storniert') anlass = 'Abgesagt';
      else if (marker === 'Änderung') anlass = 'Geändert';
      const istAbwesenheit = !!abwesenheit(f);
      const patientIds = f.Patient || [];
      if (!istAbwesenheit && patientIds.length === 0) { res.status(200).json({ status: 'skipped', grund: 'Kein Klient verknüpft' }); return; }
      // Terminanfrage an den Klienten (Status „Anfrage“ - Wunsch der Geschäftsleitung 14.12.2026, Regel in
      // api/_freigabe.js): Der Klient wird gefragt, die Pflegekraft erfährt erst nach der Bestätigung davon. Der
      // Haken „MA_Meldung_offen“ hält das am Einsatz fest - im SELBEN Schreibzugriff wie „Gesendet“, also bevor
      // irgendein Push rausgeht. offen: Der Haken steht schon (die Pflegekraft weiß von dem Einsatz noch nichts).
      const offen = !istAbwesenheit && meldungOffen(f);
      // Die Pflegekraft wartet bei Status „Anfrage“ - mit zwei Ausnahmen wie bisher: Das Büro meldet eine Absage,
      // oder es ändert einen Einsatz, den sie schon kennt (Hervorhebung „Änderung“, kein Haken): Die Änderung
      // muss sie sofort erfahren, sonst steht sie zur alten Zeit vor der Tür.
      const maSollWarten = !istAbwesenheit && status === 'Anfrage' && anlass !== 'Abgesagt' && (anlass !== 'Geändert' || offen);
      // Wird eine Anfrage abgesagt, von der die Pflegekraft nie erfahren hat, geht sie auch die Absage nichts an.
      const maGrundsaetzlich = status !== 'Abgesagt' && !(offen && anlass === 'Abgesagt');
      // Informiert dieses „Senden“ die Pflegekraft (das Büro hat z. B. nach einem Anruf selbst auf „Bestätigt“
      // gestellt), kommt der Haken wieder weg.
      let zusatz = null;
      if (maSollWarten) zusatz = { [MELDUNG_OFFEN]: true };
      else if (offen && maGrundsaetzlich) zusatz = { [MELDUNG_OFFEN]: false };
      // Der Text zu einem früheren Terminvorschlag (api/_terminantwort.js) gehört nicht zu dem, was das Büro dem Klienten
      // jetzt aus dem Dienstplan schickt - im selben Schreibzugriff leeren.
      if (f[TEXT_AN_KLIENT]) zusatz = { ...zusatz, [TEXT_AN_KLIENT]: null };
      const gemerkt = await freigabeBelegen(gateTable, recordId, zusatz);
      // Haken nicht speicherbar: Der Einsatz stünde dann ohne jede Meldung in der App der Pflegekraft - lieber
      // wie früher sofort informieren (der Betreiber ist alarmiert).
      const maWartet = maSollWarten && gemerkt;
      const maJetzt = maGrundsaetzlich && !maWartet;
      // Das Büro bestätigt einen Vorschlag aus „Terminanfragen“ selbst (z. B. nach einem Anruf): Dessen Zeile ist erledigt.
      if (status === 'Bestätigt') await anfragenNachfuehren(rec, 'bestaetigt');
      // Urlaub/Abwesenheit (eigene Zeile ohne Klient, Spalte „Abwesend/Urlaub“): Push nur an die
      // Pflegekraft („Urlaub eingetragen – Urlaub am Mo, 09.11.“), nie an einen Klienten. Danach
      // steht die Freigabe auf „Gesendet“ (bleibt nicht auf „Senden“ hängen).
      if (istAbwesenheit) {
        message = '';
        if (status !== 'Abgesagt') { // Absage meldet schon „Push an Pfleger bei Stornierung“
          const ma = mitarbeiterEinsatzText(anlass, f);
          message = ma.text;
          const nutzlast = pushNutzlast(ma.titel, ma.text, 'plan');
          for (const p of await einsatzMitarbeiter(f)) hinzufuegen(empfaenger, p, nutzlast);
        }
        infoKopie = { typ: 'Urlaub/Abwesenheit', empfaenger: 'zugeteilter Mitarbeiter' };
        leerGrund = 'Kein Push-Abo beim Mitarbeiter (Eintrag steht im Dienstplan und in der App)';
      } else {
        const taetigkeit = txt(f['Tätigkeit']) || 'Unterstützung';
        const wann = fmt(f['Uhrzeit']);
        if (anlass === 'Abgesagt') {
          message = `Ihr Termin "${taetigkeit}" wurde abgesagt.`;
        } else if (anlass === 'Geändert') {
          message = `Ihr Termin "${taetigkeit}" wurde geändert` + (wann ? ` - neuer Termin: ${wann}.` : '.');
        } else if (status === 'Anfrage') {
          // Das Büro fragt, ob der Termin passt: Der Klient antwortet in der App („Termin ok“ / „Termin ändern“).
          message = `Terminanfrage: "${taetigkeit}"` + (wann ? ` am ${wann}` : '') + '. Bitte in der App bestätigen oder ändern.';
        } else {
          message = `Neuer Termin: "${taetigkeit}"` + (wann ? ` am ${wann}` : '');
        }
        hinzufuegen(empfaenger, await loadRec(TABLES.PATIENTEN, patientIds[0]), pushNutzlast(TITLE, message, 'termine'));
        // Zusätzlich die Mitarbeiter des Einsatzes - mit eigenem Text (Einsatz, Klient,
        // Datum, Uhrzeit). Ist der Termin bereits "Abgesagt", hat sie die Automation
        // "Push an Pfleger bei Stornierung" schon informiert (kein zweiter Push). Bei einer Terminanfrage
        // an den Klienten bekommen sie hier nichts - ihre Meldung kommt mit der Bestätigung.
        const vorher = empfaenger.size;
        if (maJetzt) {
          // Stand der Haken noch, kennt die Pflegekraft den Einsatz nicht: Für sie ist er neu - auch wenn das
          // Büro dem Klienten gerade eine Änderung meldet.
          const ma = mitarbeiterEinsatzText(offen && anlass === 'Geändert' ? 'Neu' : anlass, f);
          const nutzlast = pushNutzlast(ma.titel, ma.text, 'plan');
          for (const p of await einsatzMitarbeiter(f)) hinzufuegen(empfaenger, p, nutzlast);
        }
        let kopieAn = empfaenger.size > vorher ? 'Klient + zugeteilter Mitarbeiter' : 'Klient';
        if (maWartet) kopieAn = 'Klient (zugeteilter Mitarbeiter erst nach der Bestätigung)';
        infoKopie = { typ: 'Termin', empfaenger: kopieAn };
      }

    } else if (type === 'absage') {
      // Termin auf "Abgesagt" -> Push an die Mitarbeiter des Einsatzes (Automation
      // "Push an Pfleger bei Stornierung"). Sperre: höchstens ein Push je Einsatz in 10 Minuten.
      const rec = await ereignisLaden(TABLES.BESUCHE);
      if (!rec) { res.status(200).json({ status: 'skipped', grund: 'Besuch nicht gefunden' }); return; }
      const f = rec.fields || {};
      if (txt(f.Status) !== 'Abgesagt') { res.status(200).json({ status: 'skipped', grund: 'Termin nicht abgesagt' }); return; }
      // Noch nicht freigegebene Planung (api/_freigabe.js): Die Pflegekraft kennt den Einsatz nicht -
      // eine Absage wäre die erste Meldung dazu. Kein Push, keine Sperre.
      // Dasselbe gilt für eine künftige Terminanfrage an den Klienten, von der die Pflegekraft noch nichts weiß.
      // Maßgeblich ist, ob sie den Einsatz VOR der Absage sehen konnte (eine Anfrage für heute stand im Tagesplan).
      if (!vorAbsageSichtbar(f, heuteBerlin())) {
        res.status(200).json({ status: 'skipped', grund: anfrageLaeuft(f) ? 'Pflegekraft wusste von der Terminanfrage noch nichts' : 'Einsatz war noch nicht freigegeben' }); return;
      }
      const zuletzt = Date.parse(txt(f.Push_Absage_MA_Am));
      if (Number.isFinite(zuletzt) && Date.now() - zuletzt < ABSAGE_SPERRE_MS) {
        res.status(200).json({ status: 'skipped', grund: 'Bereits benachrichtigt' }); return;
      }
      // Sperre zuerst setzen (verhindert Doppel-Pushs bei zeitgleichen Auslösungen). Fehlt
      // das Feld, geht der Push trotzdem raus - der Betreiber wird alarmiert.
      // Stand der Haken „MA_Meldung_offen“ noch (offene Anfrage für heute - sie stand im Tagesplan), kommt er im
      // selben Schreibzugriff weg: Mit dieser Meldung weiß die Pflegekraft Bescheid, und der Einsatz bleibt als
      // „abgesagt“ in ihrem Plan stehen, statt kommentarlos zu verschwinden.
      const sperre = { Push_Absage_MA_Am: new Date().toISOString() };
      if (meldungOffen(f)) sperre[MELDUNG_OFFEN] = false;
      try {
        await airtable(`${TABLES.BESUCHE}/${recordId}`, {
          method: 'PATCH', body: JSON.stringify({ fields: sperre }),
        });
      } catch (e) {
        if (!e || e.status !== 422) throw e;
        reportError('api/push-event', `Besuche: Feld ${Object.keys(sperre).join(' oder ')} fehlt - Absage-Push ohne Sperre`, { status: e.status });
      }
      const ma = mitarbeiterEinsatzText('Abgesagt', f);
      message = ma.text;
      const nutzlast = pushNutzlast(ma.titel, ma.text, 'plan');
      for (const p of await einsatzMitarbeiter(f)) hinzufuegen(empfaenger, p, nutzlast);
      leerGrund = 'Kein Push-Abo';

    } else if (type === 'dokument') {
      const rec = await ereignisLaden(TABLES.DOKUMENTE);
      if (!rec) { res.status(200).json({ status: 'skipped', grund: 'Dokument nicht gefunden' }); return; }
      const f = rec.fields || {};
      // Bestaetigungs-Gate: Push nur, wenn der Mitarbeiter im Interface aktiv freigegeben hat.
      if (txt(f.Push_senden) !== 'Senden') { res.status(200).json({ status: 'skipped', grund: 'Push nicht freigegeben' }); return; }
      gateTable = TABLES.DOKUMENTE;
      const patientIds = f.Patient || [];
      if (patientIds.length === 0) { res.status(200).json({ status: 'skipped', grund: 'Kein Klient verknüpft' }); return; }
      await freigabeBelegen(gateTable, recordId);
      message = `Neue(r) ${txt(f.Typ)} für Sie verfügbar - jetzt in der App ansehen.`;
      hinzufuegen(empfaenger, await loadRec(TABLES.PATIENTEN, patientIds[0]), pushNutzlast(TITLE, message, 'dokumente'));
      infoKopie = { typ: 'Dokument', empfaenger: 'Klient' };

    } else if (type === 'terminanfrage') {
      // Klient -> Pflegedienst (Vorgabe Karl 28.10.): JEDE Anfrage geht als E-Mail an
      // app@wunschlos-pflege.de (eigene Automation „E-Mail: Terminanfrage (Klient)“).
      // Zusätzlich bekommt bei einem ÄNDERUNGSWUNSCH zu einem bestehenden Termin der
      // Mitarbeiter dieses Termins einen Push (Klient, Termin, Datum, Uhrzeit); in seiner App
      // ist der Termin als „Änderungswunsch“ markiert. Neue Terminwünsche haben noch keinen
      // Mitarbeiter -> nur E-Mail. Doppel-Schutz: Buero_benachrichtigt (vor dem Versand gesetzt).
      const rec = await ereignisLaden(TABLES.TERMINANFRAGEN);
      if (!rec) { res.status(200).json({ status: 'skipped', grund: 'Anfrage nicht gefunden' }); return; }
      const f = rec.fields || {};
      if (f.Buero_benachrichtigt) { res.status(200).json({ status: 'skipped', grund: 'Bereits benachrichtigt' }); return; }
      await airtable(`${TABLES.TERMINANFRAGEN}/${recordId}`, {
        method: 'PATCH', body: JSON.stringify({ fields: { Buero_benachrichtigt: true } }),
      });
      if (txt(f.Art) !== 'Terminänderung') {
        res.status(200).json({ status: 'skipped', grund: 'Neue Terminanfrage: nur E-Mail ans Büro' }); return;
      }
      const besuch = await loadRec(TABLES.BESUCHE, firstLink(f.Betroffener_Termin));
      if (!besuch) { res.status(200).json({ status: 'skipped', grund: 'Kein betroffener Termin' }); return; }
      const bf = besuch.fields || {};
      // Noch nicht freigegebene Planung: Die Pflegekraft kennt den Einsatz nicht (E-Mail ans Büro läuft).
      // Ebenso bei einer Terminanfrage des Büros, die der Klient ändern möchte: Die Pflegekraft weiß davon noch nichts.
      if (!fuerMitarbeiterSichtbar(bf, heuteBerlin())) {
        res.status(200).json({ status: 'skipped', grund: anfrageLaeuft(bf) ? 'Terminanfrage noch nicht bestätigt: nur E-Mail ans Büro' : 'Einsatz noch nicht freigegeben: nur E-Mail ans Büro' }); return;
      }
      const wann = einsatzZeitText(bf);
      message = `${einsatzBei(bf)}${wann ? ` ${wann}` : ''}: Der Klient wünscht eine Änderung. Das Büro klärt den neuen Termin.`;
      const nutzlast = pushNutzlast('Änderungswunsch', message, 'plan');
      for (const p of await einsatzMitarbeiter(bf)) hinzufuegen(empfaenger, p, nutzlast);
      leerGrund = 'Kein Push-Abo beim Mitarbeiter des Termins (E-Mail ans Büro läuft)';

    } else if (type === 'mitteilung') {
      const rec = await ereignisLaden(MITTEILUNGEN);
      if (!rec) { res.status(200).json({ status: 'skipped', grund: 'Mitteilung nicht gefunden' }); return; }
      const f = rec.fields || {};
      // Nur auf "Senden" (bewusste Freigabe im Büro); danach steht sie auf "Gesendet" -
      // ein erneuter Aufruf verschickt nichts. Erneut senden = Status wieder auf "Senden".
      if (txt(f.Status) !== 'Senden') { res.status(200).json({ status: 'skipped', grund: 'Nicht zum Senden freigegeben' }); return; }
      const ziel = zielgruppeNormal(f.Zielgruppe);

      // Empfänger einsammeln: Ausfall/Ersatz und betroffener Klient immer, dazu die Zielgruppe.
      const namen = { ausfall: [], ersatz: [] };
      const personen = []; // Datensätze (Personal/Patienten), deren Abo den Push bekommt
      for (const [art, liste] of [['ausfall', f.Ausfall_Mitarbeiter], ['ersatz', f.Ersatz_Mitarbeiter]]) {
        for (const id of linkIds(liste)) {
          const p = await loadRec(TABLES.PERSONAL, id);
          const name = p && p.fields && p.fields.Name;
          if (name) namen[art].push(String(name).trim());
          if (p) personen.push(p);
        }
      }
      const betroffen = firstLink(f.Betroffener_Patient);
      if (betroffen) {
        const p = await loadRec(TABLES.PATIENTEN, betroffen);
        if (p) personen.push(p);
      }
      if (ziel === 'Alle Mitarbeiter' || ziel === 'Alle gesamt') {
        (await fetchAll(TABLES.PERSONAL, 'fields%5B%5D=Push_Subscription&fields%5B%5D=Aktiv'))
          .filter(aktiv).forEach((p) => personen.push(p));
      }
      if (ziel === 'Alle Patienten' || ziel === 'Alle gesamt') {
        (await fetchAll(TABLES.PATIENTEN, 'fields%5B%5D=Push_Subscription')).forEach((p) => personen.push(p));
      }
      const hatPublikum = personen.length > 0
        || ['Alle Mitarbeiter', 'Alle Patienten', 'Alle gesamt'].includes(ziel);
      if (!hatPublikum) {
        // Status NICHT auf "Gesendet": sonst hinge sie als versendet fest, obwohl niemand sie bekam.
        res.status(200).json({ status: 'skipped', grund: 'Keine Empfänger' }); return;
      }

      message = mitteilungText(f, namen);
      if (!message) message = txt(f.Titel).trim();
      if (!message) { res.status(200).json({ status: 'skipped', grund: 'Kein Text' }); return; }

      // ZUERST als gesendet ablegen (mit Text + Zeitpunkt): Wer auf den Push tippt, findet
      // die Mitteilung sofort in der App. Fehlen die neuen Felder, wird nur der Status gesetzt.
      try {
        await airtable(`${MITTEILUNGEN}/${recordId}`, {
          method: 'PATCH',
          body: JSON.stringify({ fields: { Status: 'Gesendet', Gesendet_Am: new Date().toISOString(), Gesendeter_Text: message } }),
        });
      } catch (e) {
        if (!e || e.status !== 422) throw e;
        reportError('api/push-event', 'Mitteilungen: Felder Gesendet_Am/Gesendeter_Text fehlen - nur Status gesetzt', { status: e.status });
        await airtable(`${MITTEILUNGEN}/${recordId}`, {
          method: 'PATCH', body: JSON.stringify({ fields: { Status: 'Gesendet' } }),
        });
      }

      const nutzlast = pushNutzlast(txt(f.Titel).trim() || TITLE, message, 'nachrichten');
      personen.forEach((p) => hinzufuegen(empfaenger, p, nutzlast));
      infoKopie = { typ: 'Mitteilung', empfaenger: ziel || 'Empfänger laut Zielgruppe' };
      leerGrund = 'Kein Push-Abo (Mitteilung steht in der App)';

    } else {
      res.status(200).json({ status: 'skipped', grund: 'Unbekannter type' }); return;
    }

    // Keine Push-Empfänger -> skipped.
    if (empfaenger.size === 0) {
      // Kein Empfaenger-Abo: Die Freigabe steht schon auf „Gesendet“ (freigabeBelegen) - sie
      // bleibt nicht auf „Senden“ hängen und löst nicht erneut aus.
      res.status(200).json({ status: 'skipped', grund: leerGrund }); return;
    }

    // Besuche/Dokumente: Die Freigabe steht schon vor dem Versand auf „Gesendet“ (freigabeBelegen).
    const { gesendet, fehlgeschlagen, details } = await sendToAll(empfaenger);

    // Info-Kopie ans Büro: eine Sammelkopie je erfolgreich ausgelöstem Push
    // (besuch/dokument/mitteilung). Enthält den exakten Push-Text, keine PINs/Token.
    if (infoKopie && gesendet > 0) {
      await sendInfoCopy(`📩 Info-Kopie: ${infoKopie.typ}`, `Empfänger: ${infoKopie.empfaenger}\n\n${message}`);
    }

    res.status(200).json({ status: 'ok', gesendet, fehlgeschlagen, details });
  } catch (e) {
    // Nur echte technische Fehler landen hier (Airtable nicht erreichbar, Env fehlt, ...)
    console.error('push-event Fehler:', { type, recordId, message: String((e && e.message) || e) });
    reportError('api/push-event', (e && e.message) || e, { type });
    res.status(500).json({ status: 'error', message: String((e && e.message) || e) });
  }
}
