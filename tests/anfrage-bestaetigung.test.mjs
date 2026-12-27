// Terminanfrage an den Klienten: Die Pflegekraft erfährt erst NACH der Bestätigung davon.
// Meldung der Geschäftsleitung (14.12.2026): „Wenn ich den Klienten eine Anfrage sende und den zuständigen
// Mitarbeiter hinzufüge, bekommt der Mitarbeiter auch die Meldung mit der Anfrage. Kannst du das so einstellen dass
// der Mitarbeiter nur eine Meldung bekommt wenn der Klient bestätigt hat. Sonst kommen die Mitarbeiter
// durcheinander“.
// Geprüft wird der ganze Weg: Regel (api/_freigabe.js), „Senden“ (api/push-event.js), Bestätigung des Klienten
// (api/service-submit.js, api/_bestaetigung.js), Mitarbeiter-App (api/ma-termine.js), Klienten-App (api/app-data.js).
// Airtable, Web-Push und der Mailversand sind Attrappen; alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import { readFileSync } from 'node:fs';
import { airtableAttrappe, antwort, antwortObjekt, anfrage, kurzWarten } from './_hilfen.mjs';

// Mailversand in dieser Datei sichtbar machen: Der Schlüssel ist erfunden, jeder Aufruf landet in der Attrappe
// (globalThis.fetch ist ab hier ersetzt) - es geht nichts ins Netz.
airtableAttrappe(async () => antwort(404, {}));
process.env.RESEND_API_KEY = 'attrappe-kein-echter-schluessel';
process.env.INFO_EMAIL = 'buero@example.invalid';
process.env.ALERT_EMAIL = 'alarm@example.invalid';

const pushes = [];
const ablauf = []; // Reihenfolge von Schreibzugriffen, Pushs und Mails
let pushStoerung = null; // (abo) => wirft oder wartet: Push-Dienst gestört
webpush.setVapidDetails = () => {};
webpush.sendNotification = async (sub, payload) => {
  if (pushStoerung) await pushStoerung(sub);
  ablauf.push('push');
  pushes.push({ an: sub.endpoint.split('/').pop(), ...JSON.parse(payload) });
  return { statusCode: 201 };
};

const { MELDUNG_OFFEN, meldungOffen, anfrageLaeuft, fuerMitarbeiterSichtbar, vorAbsageSichtbar, fuerKlientSichtbar, heuteBerlin } = await import('../api/_freigabe.js');
const { plusTage } = await import('../api/_lohn.js');
const { default: pushEvent } = await import('../api/push-event.js');
const { default: maTermine } = await import('../api/ma-termine.js');
const { default: serviceSubmit } = await import('../api/service-submit.js');
const { default: appData, INTERNE_FELDER } = await import('../api/app-data.js');
const { nachBestaetigungMelden, meldungenAbhaken, MELDE_FRIST_MS, ABHAKEN_HOECHSTENS } = await import('../api/_bestaetigung.js');

const T = {
  PATIENTEN: 'tbl5uUUSgC9p10BHQ', PERSONAL: 'tbl3pMfhOLYPsQ5jF', BESUCHE: 'tblXJOSz4LaJCG10M',
  TERMINANFRAGEN: 'tblabkgCUxZmRzz6h', AUFGABEN: 'tbllNVrLFPfjRltL4', DOKUMENTE: 'tblKoScXr5PeI8HKl', KONTAKTE: 'tbl0rLFTYlqNwDigk',
};
const MA = 'recPflegeAnna0001', MA2 = 'recPflegeBert0002', MA_AUS = 'recPflegeCora0003', MA_OHNE = 'recPflegeDirk0004';
const PID = 'recKlientKurt0001';
const K_TOKEN = 'KlientToken_anfrage_abcdefghijklmnopqrstuvwxyz';
const M_TOKEN = 'MaToken_anfrage_abcdefghijklmnopqrstuvwxyz';
const abo = (n) => JSON.stringify({ endpoint: `https://push.example.invalid/${n}`, keys: { p256dh: 'p', auth: 'a' } });
const PERSONAL = {
  [MA]: { id: MA, fields: { Name: 'Anna B.', Aktiv: true, Rolle: 'Pflegekraft', Push_Subscription: abo('anna'), Session_Token: M_TOKEN } },
  [MA2]: { id: MA2, fields: { Name: 'Bert C.', Aktiv: true, Rolle: 'Pflegekraft', Push_Subscription: abo('bert') } },
  [MA_AUS]: { id: MA_AUS, fields: { Name: 'Cora D.', Aktiv: false, Push_Subscription: abo('cora') } },
  [MA_OHNE]: { id: MA_OHNE, fields: { Name: 'Dirk E.', Aktiv: true } },
};
const klient = (felder = {}) => ({ id: PID, fields: { Name: 'Kurt Kunde', Session_Token: K_TOKEN, Zuletzt_aktiv: new Date().toISOString(), Push_Subscription: abo('klient'), ...felder } });

// Termine relativ zu heute (deutsche Zeit), damit die Prüfungen an jedem Tag gelten
const HEUTE = heuteBerlin();
const tag = (n) => plusTage(HEUTE, n);
let nr = 0;
const einsatz = (n, felder = {}) => {
  nr += 1;
  const datum = tag(n);
  return { id: `recAnfrageB${String(nr).padStart(6, '0')}`, createdTime: '2026-12-14T08:00:00.000Z', fields: {
    'Tätigkeit': 'Betreuung', Datum: datum, Von: '09:00', Bis: '10:00', Uhrzeit: new Date(`${datum}T09:00:00+01:00`).toISOString(),
    Status: 'Anfrage', Patient: [PID], PatientID_live: [PID], Patient_Name: ['Kurt Kunde'],
    Pfleger: [MA], Pfleger_ID: [MA], Pfleger_Name: ['Anna B.'], ...felder,
  } };
};
// So schreibt die App der Pflegekraft den Zeitpunkt: „am Di, 15.12. um 09:00 Uhr“
const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const wann = (n) => {
  const [j, m, t] = tag(n).split('-').map(Number);
  return `am ${WOCHENTAGE[new Date(Date.UTC(j, m - 1, t)).getUTCDay()]}, ${String(t).padStart(2, '0')}.${String(m).padStart(2, '0')}. um 09:00 Uhr`;
};

// Zustandsbehaftete Attrappe: Schreibzugriffe ändern die Datensätze (ein entfernter Haken fehlt danach im
// Datensatz - genau wie in Airtable), Mails landen im Protokoll.
function welt({ besuche = [], anfragen = [], personal = PERSONAL, kunde = klient(), stoerung = null } = {}) {
  const daten = { besuche: besuche.map((b) => structuredClone(b)), anfragen: anfragen.map((b) => structuredClone(b)) };
  const log = { patches: [], posts: [], mails: [], personalAbrufe: 0 };
  ablauf.length = 0;
  pushes.length = 0;
  pushStoerung = null;
  log.protokoll = airtableAttrappe(async (a) => {
    if (a.host === 'api.resend.com') { log.mails.push(a.body); ablauf.push('mail'); return antwort(200, { id: 'mail' }); }
    const id = a.url.pathname.split('/')[4] || '';
    if (stoerung) { const r = await stoerung(a, id); if (r) return r; }
    if (a.tabelle === T.PATIENTEN) {
      if (id) return id === kunde.id ? antwort(200, kunde) : antwort(404, {});
      return antwort(200, { records: a.formel.includes(K_TOKEN) ? [kunde] : [] });
    }
    if (a.tabelle === T.PERSONAL) {
      if (!id) return antwort(200, { records: a.formel.includes(M_TOKEN) ? [personal[MA]] : [] });
      log.personalAbrufe += 1;
      return personal[id] ? antwort(200, personal[id]) : antwort(404, {});
    }
    if (a.tabelle === T.BESUCHE) {
      if (!id) return antwort(200, { records: daten.besuche.map((b) => structuredClone(b)) });
      const b = daten.besuche.find((x) => x.id === id);
      if (!b) return antwort(404, {});
      if (a.methode === 'PATCH') {
        for (const [k, v] of Object.entries(a.body.fields)) { if (v === false || v === null) delete b.fields[k]; else b.fields[k] = v; }
        log.patches.push({ id, fields: a.body.fields });
        ablauf.push(`patch:${Object.keys(a.body.fields).join(',')}`);
        return antwort(200, { id, fields: a.body.fields });
      }
      return antwort(200, structuredClone(b));
    }
    if (a.tabelle === T.TERMINANFRAGEN) {
      if (a.methode === 'POST') {
        const neu = { id: `recAnfrage${String(daten.anfragen.length + 1).padStart(7, '0')}`, fields: { ...a.body.fields } };
        daten.anfragen.push(neu);
        log.posts.push(a.body.fields);
        return antwort(200, { id: neu.id });
      }
      const r = daten.anfragen.find((x) => x.id === id);
      if (!r) return antwort(404, {});
      if (a.methode === 'PATCH') { Object.assign(r.fields, a.body.fields); ablauf.push(`patch-anfrage:${Object.keys(a.body.fields).join(',')}`); return antwort(200, { id, fields: a.body.fields }); }
      return antwort(200, structuredClone(r));
    }
    return antwort(200, { records: [] }); // Aufgaben, Dokumente, Kontakte, Mitteilungen, Lohn: leer
  });
  return { daten, log, besuch: (id) => daten.besuche.find((x) => x.id === id) };
}

// --- Aufrufe wie im Betrieb ---------------------------------------------------------------------------------
const automation = async (type, recordId) => { // Airtable-Automation -> /api/push-event
  const res = antwortObjekt();
  await pushEvent({ method: 'POST', headers: {}, body: { type, recordId } }, res);
  return res;
};
const klientTippt = async (typ, recordId, nachricht = 'Lieber am Nachmittag') => { // Klienten-App -> /api/service-submit
  const res = antwortObjekt();
  await serviceSubmit(anfrage({ method: 'POST', token: K_TOKEN, body: { typ, recordId, nachricht } }), res);
  return res;
};
const pflegeApp = async (body = { format: 2 }) => { // Mitarbeiter-App -> /api/ma-termine
  const res = antwortObjekt();
  await maTermine({ ...anfrage({ method: 'POST', token: M_TOKEN }), body }, res);
  assert.equal(res.statusCode, 200);
  return Array.isArray(res.body) ? res.body : res.body.termine;
};
const klientenApp = async () => { // Klienten-App -> /api/app-data
  const res = antwortObjekt();
  await appData(anfrage({ token: K_TOKEN }), res);
  assert.equal(res.statusCode, 200);
  return res.body.data.besuche;
};
// Alarme und Fehlerzeilen einfangen (die Tests bleiben still; geprüft wird über die Alarm-Mails)
async function still(fn) {
  const e = console.error, w = console.warn;
  console.error = () => {}; console.warn = () => {};
  try { return await fn(); } finally { console.error = e; console.warn = w; }
}
const alarme = (log) => log.mails.filter((m) => m.to[0] === 'alarm@example.invalid');
const infoKopien = (log) => log.mails.filter((m) => m.to[0] === 'buero@example.invalid');
const an = () => pushes.map((p) => p.an).sort();

// ================================================================ Regel
test('Haken „MA_Meldung_offen“: nur ein echtes true zählt', () => {
  assert.equal(MELDUNG_OFFEN, 'MA_Meldung_offen');
  assert.equal(meldungOffen({ MA_Meldung_offen: true }), true);
  for (const v of [undefined, null, false, 'true', 'ja', 1, [true], { name: 'true' }, '']) assert.equal(meldungOffen({ MA_Meldung_offen: v }), false, JSON.stringify(v));
  for (const f of [null, undefined, 'x', 7, []]) assert.equal(meldungOffen(f), false);
});

test('Anfrage läuft: Haken gesetzt und (noch) nicht „Bestätigt“ - in jeder Form, die Airtable liefert', () => {
  for (const status of ['Anfrage', 'Änderungswunsch', 'Geplant', 'Abgesagt', '', undefined, { name: 'Anfrage' }, ['Anfrage']]) {
    assert.equal(anfrageLaeuft({ MA_Meldung_offen: true, Status: status }), true, JSON.stringify(status));
    assert.equal(anfrageLaeuft({ Status: status }), false, `ohne Haken ${JSON.stringify(status)}`);
  }
  for (const status of ['Bestätigt', { name: 'Bestätigt' }, ['Bestätigt'], ' Bestätigt ']) assert.equal(anfrageLaeuft({ MA_Meldung_offen: true, Status: status }), false, JSON.stringify(status));
  for (const f of [null, undefined, 'x']) assert.equal(anfrageLaeuft(f), false);
});

test('Regel Pflegekraft: Eine künftige Terminanfrage sieht sie erst nach der Bestätigung - heute und früher steht alles im Plan', () => {
  const heute = '2026-12-14';
  const anfrageMorgen = { Datum: '2026-12-15', Patient: [PID], Status: 'Anfrage', Push_senden: 'Gesendet', MA_Meldung_offen: true };
  assert.equal(fuerMitarbeiterSichtbar(anfrageMorgen, heute), false, 'Anfrage an den Klienten läuft');
  for (const status of ['Änderungswunsch', 'Geplant', 'Abgesagt', { name: 'Anfrage' }]) {
    assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Status: status }, heute), false, JSON.stringify(status));
  }
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Status: 'Bestätigt' }, heute), true, 'bestätigt: sichtbar, auch wenn der Haken noch steht');
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Status: { name: 'Bestätigt' } }, heute), true);
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Datum: '2027-02-01' }, heute), false, 'weit in der Zukunft');
  // ohne Haken alles wie bisher: Auch eine Anfrage, die vor dem Update verschickt wurde, bleibt sichtbar
  const { MA_Meldung_offen: _, ...ohneHaken } = anfrageMorgen;
  assert.equal(fuerMitarbeiterSichtbar(ohneHaken, heute), true);
  for (const v of [false, 'true', 1, null]) assert.equal(fuerMitarbeiterSichtbar({ ...ohneHaken, MA_Meldung_offen: v }, heute), true, JSON.stringify(v));
  // heute, gestern, erfasste Ist-Zeit, ohne Datum: wie immer sichtbar (der Plan des Tages muss stehen)
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Datum: heute }, heute), true, 'heute');
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Datum: '2026-12-13' }, heute), true, 'gestern');
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Dauer_Ist: 1800 }, heute), true, 'Ist-Zeit erfasst');
  const { Datum: __, ...ohneDatum } = anfrageMorgen;
  assert.equal(fuerMitarbeiterSichtbar(ohneDatum, heute), true, 'ohne Datum');
  for (const h of [undefined, '', '14.12.2026']) assert.equal(fuerMitarbeiterSichtbar(anfrageMorgen, h), true, `unbrauchbares heute ${h}`);
  // ohne „Senden“ bleibt es Planung - mit oder ohne Haken
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Push_senden: '' }, heute), false);
  assert.equal(fuerMitarbeiterSichtbar({ ...anfrageMorgen, Push_senden: '', Status: 'Bestätigt' }, heute), false);
  // Urlaub/Abwesenheit ohne Klient kennt keine Anfrage
  assert.equal(fuerMitarbeiterSichtbar({ Datum: '2026-12-21', 'Abwesend/Urlaub': 'Urlaub', Pfleger: [MA], MA_Meldung_offen: true, Status: 'Anfrage' }, heute), true);
});

test('Regel Pflegekraft: Eine abgesagte Anfrage, von der sie nie erfuhr, steht auch am Einsatztag nicht als „abgesagt“ in ihrem Plan', () => {
  const heute = '2026-12-14';
  const abgesagtHeute = { Datum: heute, Patient: [PID], Status: 'Abgesagt', Push_senden: 'Gesendet', MA_Meldung_offen: true };
  assert.equal(fuerMitarbeiterSichtbar(abgesagtHeute, heute), false, 'abgesagte Anfrage von heute');
  assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, Status: { name: 'Abgesagt' } }, heute), false);
  assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, Push_senden: '' }, heute), false);
  // alles andere von heute steht wie immer im Plan
  for (const status of ['Anfrage', 'Änderungswunsch', 'Geplant', 'Bestätigt', '']) assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, Status: status }, heute), true, status);
  for (const v of [undefined, false, 'true', 1]) assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, MA_Meldung_offen: v }, heute), true, `ohne Haken: bekannte Absage bleibt im Tagesplan (${v})`);
  assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, 'Abwesend/Urlaub': 'Krank' }, heute), true, 'als „Krank“ eingetragen: gehört zur Abwesenheit der Pflegekraft');
  assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, 'Abwesend/Urlaub': { name: 'Urlaub' } }, heute), true);
  assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, Dauer_Ist: 1800 }, heute), true, 'Ist-Zeit erfasst');
  assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, Datum: '2026-12-13' }, heute), true, 'gestern: Zeitnachweis wie bisher');
  assert.equal(fuerMitarbeiterSichtbar({ ...abgesagtHeute, Datum: '2026-12-15' }, heute), false, 'morgen: Anfrage war nie bekannt');
  // ohne Datum oder ohne brauchbares „heute“: wie bisher sichtbar, nie ein Fehler
  const { Datum: _, ...ohneDatum } = abgesagtHeute;
  for (const h of [heute, undefined, null, '', '14.12.2026']) assert.equal(fuerMitarbeiterSichtbar(ohneDatum, h), true, `ohne Datum, heute=${h}`);
  for (const h of [undefined, null, '', '14.12.2026']) assert.equal(fuerMitarbeiterSichtbar(abgesagtHeute, h), true, `heute=${h}`);
});

test('Absage melden? Maßgeblich ist, ob die Pflegekraft den Einsatz VOR der Absage sehen konnte', () => {
  const heute = '2026-12-14';
  const basis = { Patient: [PID], Status: 'Abgesagt', Push_senden: 'Gesendet' };
  assert.equal(vorAbsageSichtbar({ ...basis, Datum: '2026-12-15', MA_Meldung_offen: true }, heute), false, 'künftige Anfrage: Sie kannte sie nicht');
  assert.equal(vorAbsageSichtbar({ ...basis, Datum: heute, MA_Meldung_offen: true }, heute), true, 'Anfrage für heute stand im Tagesplan');
  assert.equal(vorAbsageSichtbar({ ...basis, Datum: '2026-12-13', MA_Meldung_offen: true }, heute), true, 'gestern');
  assert.equal(vorAbsageSichtbar({ ...basis, Datum: '2026-12-15' }, heute), true, 'bekannter Einsatz (kein Haken)');
  assert.equal(vorAbsageSichtbar({ ...basis, Datum: '2026-12-15', Push_senden: '' }, heute), false, 'Planung ohne „Senden“');
  assert.equal(vorAbsageSichtbar({ ...basis, Datum: heute, Push_senden: '' }, heute), true, 'heute');
  assert.equal(vorAbsageSichtbar({ Datum: '2026-12-21', 'Abwesend/Urlaub': 'Urlaub', Status: 'Abgesagt' }, heute), true, 'Urlaub ohne Klient');
  for (const f of [null, undefined, 'x', 7]) assert.equal(vorAbsageSichtbar(f, heute), true);
  // die Eingabe bleibt unverändert
  const eingabe = { ...basis, Datum: heute, MA_Meldung_offen: true };
  vorAbsageSichtbar(eingabe, heute);
  assert.deepEqual(eingabe, { ...basis, Datum: heute, MA_Meldung_offen: true });
});

test('Regel Klient: Der Haken ändert für den Klienten nichts - er sieht seine Anfrage und kann antworten', () => {
  const heute = '2026-12-14';
  for (const status of ['Anfrage', 'Änderungswunsch', 'Bestätigt', 'Abgesagt']) {
    assert.equal(fuerKlientSichtbar({ Datum: '2026-12-15', Patient: [PID], Status: status, Push_senden: 'Gesendet', MA_Meldung_offen: true }, heute), true, status);
  }
  assert.equal(fuerKlientSichtbar({ Datum: '2026-12-15', Patient: [PID], Status: 'Anfrage', MA_Meldung_offen: true }, heute), false, 'ohne „Senden“ weiter Planung');
});

// ================================================================ „Senden“ einer Terminanfrage (/api/push-event)
test('„Senden“ mit Status „Anfrage“: nur der Klient bekommt die Anfrage - die Pflegekraft nichts; der Haken steht vor dem ersten Push', async () => {
  const b = einsatz(3, { Push_senden: 'Senden' });
  const w = welt({ besuche: [b] });
  const res = await automation('besuch', b.id);
  assert.equal(res.body.status, 'ok');
  assert.deepEqual(an(), ['klient'], 'kein Push an die Pflegekraft');
  assert.match(pushes[0].body, /^Terminanfrage: "Betreuung" am \d{2}\.\d{2}\.\d{4}, 09:00\. Bitte in der App bestätigen oder ändern\.$/);
  assert.equal(pushes[0].ziel, 'termine');
  assert.deepEqual(w.log.patches, [{ id: b.id, fields: { Push_senden: 'Gesendet', MA_Meldung_offen: true } }], 'genau ein Schreibzugriff');
  assert.deepEqual(ablauf, ['patch:Push_senden,MA_Meldung_offen', 'push', 'mail'], 'erst merken, dann melden');
  assert.equal(w.log.personalAbrufe, 0, 'der Mitarbeiter wird gar nicht erst geladen');
  assert.equal(w.besuch(b.id).fields.MA_Meldung_offen, true);
  // Info-Kopie ans Büro: sagt, dass die Pflegekraft noch wartet
  assert.equal(infoKopien(w.log).length, 1);
  assert.equal(infoKopien(w.log)[0].subject, '📩 Info-Kopie: Termin');
  assert.match(infoKopien(w.log)[0].text, /^Empfänger: Klient \(zugeteilter Mitarbeiter erst nach der Bestätigung\)\n\nTerminanfrage: /);
  assert.equal(alarme(w.log).length, 0);
  // selbstheilende Automation meldet die Zeile noch einmal: nichts mehr
  assert.equal((await automation('besuch', b.id)).body.grund, 'Push nicht freigegeben');
  assert.deepEqual(an(), ['klient']);
});

test('„Senden“ mit Status „Anfrage“: Hervorhebung „Neu“, „Zusatz“ oder leer - immer wartet die Pflegekraft; auch ohne Push-Abo des Klienten steht der Haken', async () => {
  for (const hervorhebung of ['Neu', 'Zusatz', '', { name: 'Neu' }]) {
    const b = einsatz(2, { Push_senden: 'Senden', Hervorhebung: hervorhebung });
    const w = welt({ besuche: [b] });
    assert.equal((await automation('besuch', b.id)).body.status, 'ok', JSON.stringify(hervorhebung));
    assert.deepEqual(an(), ['klient'], JSON.stringify(hervorhebung));
    assert.equal(w.besuch(b.id).fields.MA_Meldung_offen, true);
  }
  // Klient ohne Push-Abo (viele Senioren): Die Anfrage steht in seiner App - die Pflegekraft wartet trotzdem
  const b = einsatz(2, { Push_senden: 'Senden' });
  const w = welt({ besuche: [b], kunde: klient({ Push_Subscription: '' }) });
  const res = await automation('besuch', b.id);
  assert.equal(res.body.status, 'skipped');
  assert.deepEqual(pushes, []);
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet', MA_Meldung_offen: true }]);
  assert.equal(infoKopien(w.log).length, 0, 'ohne Push keine Info-Kopie (wie bisher)');
});

test('Anfrage für heute: Auch hier wartet der Push - der Einsatz steht aber wie alles von heute im Tagesplan', async () => {
  const b = einsatz(0, { Push_senden: 'Senden' });
  const w = welt({ besuche: [b] });
  await automation('besuch', b.id);
  assert.deepEqual(an(), ['klient']);
  assert.equal(w.besuch(b.id).fields.MA_Meldung_offen, true);
  assert.deepEqual((await pflegeApp()).map((t) => t.id), [b.id], 'Tagesplan vollständig');
  assert.deepEqual(w.log.patches.length, 1, 'der Abruf hakt eine offene Anfrage nicht ab');
});

test('Erneute Anfrage (Haken steht schon): wieder nur der Klient, der Haken bleibt', async () => {
  const b = einsatz(4, { Push_senden: 'Senden', MA_Meldung_offen: true });
  const w = welt({ besuche: [b] });
  await automation('besuch', b.id);
  assert.deepEqual(an(), ['klient']);
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet', MA_Meldung_offen: true }]);
  // auch wenn das Büro die neue Uhrzeit als „Änderung“ markiert: Die Pflegekraft weiß noch von nichts - sie wartet weiter
  const b2 = einsatz(4, { Push_senden: 'Senden', MA_Meldung_offen: true, Hervorhebung: 'Änderung' });
  const w2 = welt({ besuche: [b2] });
  await automation('besuch', b2.id);
  assert.deepEqual(an(), ['klient']);
  assert.match(pushes[0].body, /^Ihr Termin "Betreuung" wurde geändert - neuer Termin: /, 'Text für den Klienten wie bisher');
  assert.equal(w2.besuch(b2.id).fields.MA_Meldung_offen, true);
  assert.equal(w2.log.personalAbrufe, 0);
});

test('Änderung eines Einsatzes, den die Pflegekraft schon kennt (Status „Anfrage“ + „Änderung“, kein Haken): Sie erfährt es wie bisher sofort', async () => {
  const b = einsatz(4, { Push_senden: 'Senden', Hervorhebung: 'Änderung' });
  const w = welt({ besuche: [b] });
  const res = await automation('besuch', b.id);
  assert.equal(res.body.status, 'ok');
  assert.deepEqual(an(), ['anna', 'klient']);
  const ma = pushes.find((p) => p.an === 'anna');
  assert.equal(ma.title, 'Einsatz geändert');
  assert.equal(ma.body, `Betreuung bei Kurt Kunde ist jetzt ${wann(4)}.`);
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet' }], 'kein Haken');
  assert.match(infoKopien(w.log)[0].text, /^Empfänger: Klient \+ zugeteilter Mitarbeiter\n/);
});

test('Absage über „Senden“ (Hervorhebung „Storniert“): mit Haken erfährt die Pflegekraft nichts - ohne Haken wie bisher „Einsatz abgesagt“', async () => {
  const offen = einsatz(4, { Push_senden: 'Senden', Hervorhebung: 'Storniert', MA_Meldung_offen: true });
  const w = welt({ besuche: [offen] });
  await automation('besuch', offen.id);
  assert.deepEqual(an(), ['klient']);
  assert.equal(pushes[0].body, 'Ihr Termin "Betreuung" wurde abgesagt.');
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet' }], 'Haken bleibt unberührt');
  assert.equal(w.besuch(offen.id).fields.MA_Meldung_offen, true);
  const bekannt = einsatz(4, { Push_senden: 'Senden', Hervorhebung: 'Storniert' });
  welt({ besuche: [bekannt] });
  await automation('besuch', bekannt.id);
  assert.deepEqual(an(), ['anna', 'klient']);
  assert.equal(pushes.find((p) => p.an === 'anna').title, 'Einsatz abgesagt');
});

test('Feld „MA_Meldung_offen“ fehlt in Airtable (422): Anfrage läuft wie früher - Pflegekraft sofort informiert, Betreiber alarmiert', async () => {
  const b = einsatz(3, { Push_senden: 'Senden' });
  const w = welt({ besuche: [b], stoerung: (a) => (a.methode === 'PATCH' && a.body.fields && MELDUNG_OFFEN in a.body.fields ? antwort(422, { error: { type: 'UNKNOWN_FIELD_NAME' } }) : null) });
  const res = await still(() => automation('besuch', b.id));
  assert.equal(res.body.status, 'ok');
  assert.deepEqual(an(), ['anna', 'klient'], 'ohne Haken stünde der Einsatz stumm in der App - dann lieber wie früher melden');
  assert.equal(pushes.find((p) => p.an === 'anna').title, 'Neuer Einsatz');
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet' }], 'Freigabe trotzdem belegt');
  assert.equal(w.besuch(b.id).fields.Push_senden, 'Gesendet');
  assert.equal(alarme(w.log).length, 1);
  assert.match(alarme(w.log)[0].text, /MA_Meldung_offen lässt sich nicht schreiben/);
  assert.equal(JSON.stringify(alarme(w.log)).includes('Kurt'), false, 'kein Name im Alarm');
  assert.match(infoKopien(w.log)[0].text, /^Empfänger: Klient \+ zugeteilter Mitarbeiter\n/);
});

test('Airtable gestört beim Merken (500): wie bisher ein Fehler, kein einziger Push - nur „Feld fehlt“ (422) weicht aus', async () => {
  for (const status of [500, 503, 403]) {
    const b = einsatz(3, { Push_senden: 'Senden' });
    // nur der Schreibzugriff MIT Haken scheitert: Ein Ausweichen „ohne Haken“ würde hier fälschlich gelingen
    const w = welt({ besuche: [b], stoerung: (a) => (a.methode === 'PATCH' && MELDUNG_OFFEN in a.body.fields ? antwort(status, {}) : null) });
    const res = await still(() => automation('besuch', b.id));
    assert.equal(res.statusCode, 500, String(status));
    assert.deepEqual(pushes, [], String(status));
    assert.deepEqual(w.log.patches, [], 'kein zweiter Schreibversuch');
    assert.equal(w.besuch(b.id).fields.Push_senden, 'Senden', 'bleibt auf „Senden“ - die Automation meldet die Zeile erneut');
  }
});

test('Büro bestätigt selbst und drückt „Senden“ (z. B. nach einem Anruf): Klient und Pflegekraft je eine Meldung, der Haken ist weg', async () => {
  for (const status of ['Bestätigt', 'Geplant']) {
    const b = einsatz(3, { Push_senden: 'Senden', Status: status, MA_Meldung_offen: true });
    const w = welt({ besuche: [b] });
    const res = await automation('besuch', b.id);
    assert.equal(res.body.status, 'ok', status);
    assert.deepEqual(an(), ['anna', 'klient'], status);
    assert.match(pushes.find((p) => p.an === 'klient').body, /^Neuer Termin: "Betreuung" am /);
    assert.deepEqual([pushes.find((p) => p.an === 'anna').title, pushes.find((p) => p.an === 'anna').body, pushes.find((p) => p.an === 'anna').ziel],
      ['Neuer Einsatz', `Betreuung bei Kurt Kunde ${wann(3)}.`, 'plan']);
    assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet', MA_Meldung_offen: false }], 'ein Schreibzugriff');
    assert.deepEqual(ablauf.slice(0, 1), ['patch:Push_senden,MA_Meldung_offen']);
    assert.equal(MELDUNG_OFFEN in w.besuch(b.id).fields, false);
    assert.deepEqual((await pflegeApp()).map((t) => t.id), [b.id], 'jetzt in der App der Pflegekraft');
  }
});

test('Büro bestätigt mit neuer Uhrzeit („Änderung“) und drückt „Senden“: Für die Pflegekraft ist der Einsatz neu, nicht „geändert“', async () => {
  const b = einsatz(3, { Push_senden: 'Senden', Status: 'Bestätigt', Hervorhebung: 'Änderung', MA_Meldung_offen: true });
  welt({ besuche: [b] });
  await automation('besuch', b.id);
  assert.match(pushes.find((p) => p.an === 'klient').body, /^Ihr Termin "Betreuung" wurde geändert - neuer Termin: /);
  assert.deepEqual([pushes.find((p) => p.an === 'anna').title, pushes.find((p) => p.an === 'anna').body], ['Neuer Einsatz', `Betreuung bei Kurt Kunde ${wann(3)}.`]);
  // ohne Haken (sie kennt den Einsatz): wie bisher „Einsatz geändert“
  const bekannt = einsatz(3, { Push_senden: 'Senden', Status: 'Bestätigt', Hervorhebung: 'Änderung' });
  const w = welt({ besuche: [bekannt] });
  await automation('besuch', bekannt.id);
  assert.equal(pushes.find((p) => p.an === 'anna').title, 'Einsatz geändert');
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet' }]);
});

test('Alles ohne Anfrage bleibt, wie es war: „Senden“ schreibt nur „Gesendet“, Klient und Pflegekraft bekommen ihre Meldung', async () => {
  for (const felder of [{ Status: 'Bestätigt' }, { Status: 'Geplant' }, { Status: 'Änderungswunsch' }, { Status: '' }, { Status: 'Bestätigt', MA_Meldung_offen: false }]) {
    const b = einsatz(2, { Push_senden: 'Senden', ...felder });
    const w = welt({ besuche: [b] });
    await automation('besuch', b.id);
    assert.deepEqual(an(), ['anna', 'klient'], JSON.stringify(felder));
    assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet' }], JSON.stringify(felder));
  }
  // schon abgesagt: nur der Klient (die Pflegekraft hat die Absage über die eigene Automation)
  const abgesagt = einsatz(2, { Push_senden: 'Senden', Status: 'Abgesagt', MA_Meldung_offen: true });
  const w = welt({ besuche: [abgesagt] });
  await automation('besuch', abgesagt.id);
  assert.deepEqual(an(), ['klient']);
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet' }]);
  // Urlaub/Abwesenheit kennt keine Anfrage: wie bisher nur die Pflegekraft, nur „Gesendet“
  const urlaub = { id: 'recAnfrageUrlaub1', fields: { Datum: tag(5), 'Abwesend/Urlaub': 'Urlaub', 'Tätigkeit': 'Urlaub', Status: 'Anfrage', Pfleger: [MA], Push_senden: 'Senden', MA_Meldung_offen: true } };
  const w2 = welt({ besuche: [urlaub] });
  await automation('besuch', urlaub.id);
  assert.deepEqual(pushes.map((p) => [p.an, p.title]), [['anna', 'Urlaub eingetragen']]);
  assert.deepEqual(w2.log.patches.map((p) => p.fields), [{ Push_senden: 'Gesendet' }]);
});

// ================================================================ Absage / Änderungswunsch während der Anfrage
test('Anfrage wird abgesagt, bevor der Klient zugesagt hat: kein Push an die Pflegekraft, keine Sperre - heute und nach der Bestätigung wie bisher', async () => {
  const offen = einsatz(4, { Status: 'Abgesagt', Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const w = welt({ besuche: [offen] });
  const res = await automation('absage', offen.id);
  assert.equal(res.body.status, 'skipped');
  assert.equal(res.body.grund, 'Pflegekraft wusste von der Terminanfrage noch nichts');
  assert.deepEqual(pushes, []);
  assert.deepEqual(w.log.patches, [], 'keine Sperre gesetzt');
  // ohne Freigabe UND ohne Haken bleibt der bisherige Grund
  const planung = einsatz(4, { Status: 'Abgesagt' });
  welt({ besuche: [planung] });
  assert.equal((await automation('absage', planung.id)).body.grund, 'Einsatz war noch nicht freigegeben');
  // heute stand die Anfrage im Tagesplan: Die Absage muss ankommen - und der Einsatz bleibt als „abgesagt“ stehen
  const heute = einsatz(0, { Status: 'Abgesagt', Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const wh = welt({ besuche: [heute] });
  assert.deepEqual(await pflegeApp(), [], 'bis die Absage gemeldet ist, zeigt der Plan keine abgesagte Karte');
  assert.equal((await automation('absage', heute.id)).body.status, 'ok');
  assert.deepEqual(pushes.map((p) => [p.an, p.title]), [['anna', 'Einsatz abgesagt']]);
  assert.deepEqual(wh.log.patches.map((p) => Object.keys(p.fields)), [['Push_Absage_MA_Am', 'MA_Meldung_offen']], 'Sperre und Haken in einem Schreibzugriff');
  assert.equal(wh.log.patches[0].fields.MA_Meldung_offen, false);
  assert.deepEqual(ablauf, ['patch:Push_Absage_MA_Am,MA_Meldung_offen', 'push'], 'erst merken, dann melden');
  assert.deepEqual((await pflegeApp()).map((t) => [t.id, t.fields.Status]), [[heute.id, 'Abgesagt']], 'steht als abgesagt im Tagesplan');
  // Sperre nicht schreibbar (422): Die Absage geht trotzdem raus (wie bisher), der Betreiber wird alarmiert
  const wf = welt({ besuche: [heute], stoerung: (a) => (a.methode === 'PATCH' ? antwort(422, { error: { type: 'UNKNOWN_FIELD_NAME' } }) : null) });
  assert.equal((await still(() => automation('absage', heute.id))).body.status, 'ok');
  assert.deepEqual(an(), ['anna']);
  assert.equal(alarme(wf.log).length, 1);
  assert.match(alarme(wf.log)[0].text, /Push_Absage_MA_Am oder MA_Meldung_offen fehlt - Absage-Push ohne Sperre/);
  // Haken weg (Pflegekraft ist informiert): Absage wie bisher
  const bekannt = einsatz(4, { Status: 'Abgesagt', Push_senden: 'Gesendet' });
  welt({ besuche: [bekannt] });
  assert.equal((await automation('absage', bekannt.id)).body.status, 'ok');
  assert.deepEqual(an(), ['anna']);
});

test('Klient möchte die angefragte Zeit ändern: E-Mail ans Büro läuft, die Pflegekraft erfährt nichts - heute und ohne Haken wie bisher', async () => {
  const offen = einsatz(4, { Status: 'Änderungswunsch', Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const w = welt({ besuche: [offen], anfragen: [{ id: 'recAnfrage0000001', fields: { Art: 'Terminänderung', Betroffener_Termin: [offen.id] } }] });
  const res = await automation('terminanfrage', 'recAnfrage0000001');
  assert.equal(res.body.status, 'skipped');
  assert.equal(res.body.grund, 'Terminanfrage noch nicht bestätigt: nur E-Mail ans Büro');
  assert.deepEqual(pushes, []);
  assert.equal(w.daten.anfragen[0].fields.Buero_benachrichtigt, true, 'Doppel-Schutz wie bisher gesetzt');
  for (const b of [einsatz(0, { Status: 'Änderungswunsch', Push_senden: 'Gesendet', MA_Meldung_offen: true }), einsatz(4, { Status: 'Änderungswunsch', Push_senden: 'Gesendet' })]) {
    welt({ besuche: [b], anfragen: [{ id: 'recAnfrage0000001', fields: { Art: 'Terminänderung', Betroffener_Termin: [b.id] } }] });
    assert.equal((await automation('terminanfrage', 'recAnfrage0000001')).body.status, 'ok');
    assert.deepEqual(pushes.map((p) => [p.an, p.title]), [['anna', 'Änderungswunsch']]);
  }
});

// ================================================================ Mitarbeiter-App (/api/ma-termine)
test('Mitarbeiter-App: Eine laufende Anfrage (ab morgen) fehlt - bestätigte, heutige und alle übrigen Einsätze sind da', async () => {
  const e = {
    anfrage: einsatz(2, { Push_senden: 'Gesendet', MA_Meldung_offen: true }),
    aenderungswunsch: einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Status: 'Änderungswunsch' }),
    abgesagt: einsatz(4, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Status: 'Abgesagt' }),
    anfrageHeute: einsatz(0, { Push_senden: 'Gesendet', MA_Meldung_offen: true }),
    anfrageAlt: einsatz(5, { Push_senden: 'Gesendet' }), // vor dem Update verschickt: kein Haken, bleibt sichtbar
    normal: einsatz(2, { Push_senden: 'Gesendet', Status: 'Bestätigt' }),
    gestern: einsatz(-1, { Push_senden: 'Gesendet', MA_Meldung_offen: true }),
    // „Bestätigt“ mit Haken, aber ohne Freigabe (Push senden leer): bleibt Planung - nicht ausgeliefert, nicht abgehakt
    planung: einsatz(3, { Status: 'Bestätigt', MA_Meldung_offen: true }),
    // abgesagte Anfrage, von der sie nie erfuhr: auch am Einsatztag keine Karte - außer das Büro trägt „Krank“ ein
    abgesagtHeute: einsatz(0, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Status: 'Abgesagt' }),
    abgesagtHeuteKrank: einsatz(0, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Status: 'Abgesagt', 'Abwesend/Urlaub': 'Krank' }),
    abgesagtHeuteBekannt: einsatz(0, { Push_senden: 'Gesendet', Status: 'Abgesagt' }),
    abgesagtGestern: einsatz(-1, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Status: 'Abgesagt' }),
  };
  const w = welt({ besuche: Object.values(e) });
  const erwartet = [e.anfrageHeute, e.anfrageAlt, e.normal, e.gestern, e.abgesagtHeuteKrank, e.abgesagtHeuteBekannt, e.abgesagtGestern].map((b) => b.id);
  assert.deepEqual((await pflegeApp({ format: 2, neuigkeiten: true })).map((t) => t.id), erwartet);
  assert.deepEqual((await pflegeApp({})).map((t) => t.id), erwartet, 'ältere Form (Array) genauso');
  assert.equal(w.log.protokoll.aufrufe.filter((a) => a.methode !== 'GET').length, 0, 'Abruf schreibt nichts');
});

test('Mitarbeiter-App: Stellt das Büro von Hand auf „Bestätigt“ (ohne „Senden“), ist der Einsatz da - mit der Auslieferung kommt der Haken weg', async () => {
  const b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const w = welt({ besuche: [b] });
  assert.deepEqual(await pflegeApp(), [], 'Anfrage läuft');
  w.besuch(b.id).fields.Status = 'Bestätigt'; // Büro im Dienstplan
  assert.deepEqual((await pflegeApp()).map((t) => t.id), [b.id]);
  assert.deepEqual(w.log.patches, [{ id: b.id, fields: { MA_Meldung_offen: false } }], 'Haken entfernt');
  assert.deepEqual((await pflegeApp()).map((t) => t.id), [b.id]);
  assert.equal(w.log.patches.length, 1, 'beim nächsten Abruf nichts mehr zu tun');
  assert.deepEqual(pushes, [], 'ohne „Senden“ kein Push (wie bei jeder Änderung im Dienstplan)');
  // Sagt das Büro später ab, ist es die Absage eines bekannten Einsatzes: Push „Einsatz abgesagt“
  w.besuch(b.id).fields.Status = 'Abgesagt';
  assert.equal((await automation('absage', b.id)).body.status, 'ok');
  assert.deepEqual(pushes.map((p) => [p.an, p.title]), [['anna', 'Einsatz abgesagt']]);
  assert.deepEqual((await pflegeApp()).map((t) => t.id), [b.id], 'bleibt als abgesagt in ihrem Plan');
});

test('Mitarbeiter-App: Haken abhaken stört den Abruf nie (Airtable-Fehler -> Alarm, Einsätze kommen) und bleibt klein (höchstens fünf je Abruf)', async () => {
  const viele = Array.from({ length: 7 }, (_, i) => einsatz(2 + i, { Push_senden: 'Gesendet', Status: 'Bestätigt', MA_Meldung_offen: true }));
  let w = welt({ besuche: viele });
  assert.equal((await pflegeApp()).length, 7);
  assert.equal(ABHAKEN_HOECHSTENS, 5);
  assert.equal(w.log.patches.length, 5);
  assert.equal((await pflegeApp()).length, 7);
  assert.equal(w.log.patches.length, 7, 'der Rest beim nächsten Abruf');
  w = welt({ besuche: viele.slice(0, 2), stoerung: (a) => (a.methode === 'PATCH' ? antwort(500, {}) : null) });
  const termine = await still(() => pflegeApp());
  assert.equal(termine.length, 2, 'Einsätze kommen trotzdem');
  assert.equal(alarme(w.log).length, 1, 'ein Alarm je Abruf, nicht je Einsatz');
  assert.match(alarme(w.log)[0].subject, /api\/ma-termine/);
  assert.equal(JSON.stringify(alarme(w.log)).includes('Kurt'), false);
  // direkt: kaputte Eingaben sind kein Fehler
  for (const x of [null, undefined, 'x', [null, {}, { id: 7, fields: { MA_Meldung_offen: true, Status: 'Bestätigt' } }]]) assert.equal(await meldungenAbhaken(x), 0);
});

// ================================================================ Klient bestätigt in der App (/api/service-submit)
test('Klient tippt „Termin ok“: Jetzt bekommt die Pflegekraft genau eine Meldung „Neuer Einsatz“ - erst speichern, dann melden', async () => {
  const b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const w = welt({ besuche: [b] });
  const res = await klientTippt('Termin_bestatigen', b.id);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { status: 'success' }, 'Antwort an den Klienten unverändert');
  assert.deepEqual(w.log.patches, [{ id: b.id, fields: { Status: 'Bestätigt', MA_Meldung_offen: false } }], 'ein Schreibzugriff: Status und Haken');
  assert.deepEqual(pushes, [{ an: 'anna', title: 'Neuer Einsatz', body: `Betreuung bei Kurt Kunde ${wann(3)}.`, ziel: 'plan' }]);
  assert.deepEqual(ablauf, ['patch:Status,MA_Meldung_offen', 'push', 'mail']);
  // Info-Kopie ans Büro wie bei jedem Push
  assert.deepEqual(infoKopien(w.log).map((m) => [m.subject, m.text]), [['📩 Info-Kopie: Termin bestätigt',
    `Empfänger: zugeteilter Mitarbeiter\nAnlass: Der Klient hat den Termin in der App bestätigt.\n\nNeuer Einsatz: Betreuung bei Kurt Kunde ${wann(3)}.`]]);
  assert.equal(alarme(w.log).length, 0);
  // danach steht er in ihrer App; ein zweites „Termin ok“ meldet nichts mehr
  assert.deepEqual((await pflegeApp()).map((t) => [t.id, t.fields.Status]), [[b.id, 'Bestätigt']]);
  const nochmal = await klientTippt('Termin_bestatigen', b.id);
  assert.equal(nochmal.statusCode, 200);
  assert.equal(pushes.length, 1, 'genau eine Meldung');
  assert.deepEqual(w.log.patches[1], { id: b.id, fields: { Status: 'Bestätigt' } });
});

test('„Termin ok“ ohne Haken (normale Termine, Anfragen von vor dem Update): wie bisher nur der Status - kein Push, kein Mitarbeiter geladen', async () => {
  for (const felder of [{}, { Status: 'Geplant' }, { MA_Meldung_offen: false }, { MA_Meldung_offen: 'true' }]) {
    const b = einsatz(3, { Push_senden: 'Gesendet', ...felder });
    const w = welt({ besuche: [b] });
    const res = await klientTippt('Termin_bestatigen', b.id);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Status: 'Bestätigt' }], JSON.stringify(felder));
    assert.deepEqual(pushes, []);
    assert.equal(w.log.personalAbrufe, 0);
    assert.deepEqual(w.log.mails, []);
  }
});

test('„Termin ok“: eingeplante Pflegekraft und Vertretung bekommen die Meldung - ausgeschiedene, gelöschte und solche ohne Push-Abo nicht', async () => {
  const b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Pfleger: [MA, MA_AUS], Pfleger_Ersatz: [MA2, MA, MA_OHNE, 'recPflegeWeg00005'] });
  const w = welt({ besuche: [b] });
  assert.equal((await klientTippt('Termin_bestatigen', b.id)).statusCode, 200);
  assert.deepEqual(an(), ['anna', 'bert'], 'jede nur einmal');
  assert.equal(infoKopien(w.log).length, 1, 'eine Sammelkopie');
  // niemand erreichbar: Bestätigung zählt, keine Meldung, keine Info-Kopie, kein Alarm
  for (const pfleger of [[MA_OHNE], [MA_AUS], ['recPflegeWeg00005'], []]) {
    const c = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Pfleger: pfleger });
    const w2 = welt({ besuche: [c] });
    assert.equal((await klientTippt('Termin_bestatigen', c.id)).statusCode, 200, JSON.stringify(pfleger));
    assert.deepEqual(w2.log.patches.map((p) => p.fields), [{ Status: 'Bestätigt', MA_Meldung_offen: false }]);
    assert.deepEqual(pushes, []);
    assert.deepEqual(w2.log.mails, []);
    assert.deepEqual((await pflegeApp()).map((t) => t.id), [c.id], 'in der App steht der Einsatz trotzdem');
  }
});

test('„Termin ok“: Für die Pflegekraft ist der Einsatz immer neu (auch mit „Änderung“); für vergangene Termine gibt es keine Meldung mehr', async () => {
  const b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Hervorhebung: 'Änderung' });
  welt({ besuche: [b] });
  await klientTippt('Termin_bestatigen', b.id);
  assert.deepEqual(pushes.map((p) => p.title), ['Neuer Einsatz']);
  const heute = einsatz(0, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  welt({ besuche: [heute] });
  await klientTippt('Termin_bestatigen', heute.id);
  assert.deepEqual(pushes.map((p) => [p.an, p.body]), [['anna', `Betreuung bei Kurt Kunde ${wann(0)}.`]], 'heute: Meldung kommt');
  const gestern = einsatz(-1, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const w = welt({ besuche: [gestern] });
  assert.equal((await klientTippt('Termin_bestatigen', gestern.id)).statusCode, 200);
  assert.deepEqual(pushes, []);
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Status: 'Bestätigt', MA_Meldung_offen: false }]);
  assert.equal(w.log.personalAbrufe, 0);
});

test('„Termin ok“ zählt immer: Push-Dienst oder Airtable gestört -> der Klient bekommt „angenommen“, der Betreiber einen Alarm', async () => {
  // Push-Dienst nicht erreichbar (Netzfehler ohne Statuscode)
  let b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Pfleger_Ersatz: [MA2] });
  let w = welt({ besuche: [b] });
  pushStoerung = (sub) => { if (sub.endpoint.endsWith('/anna')) throw new Error('getaddrinfo ENOTFOUND push.example.invalid'); };
  let res = await still(() => klientTippt('Termin_bestatigen', b.id));
  assert.deepEqual([res.statusCode, res.body], [200, { status: 'success' }]);
  assert.equal(w.besuch(b.id).fields.Status, 'Bestätigt');
  assert.deepEqual(an(), ['bert'], 'die Vertretung bekommt ihre Meldung trotzdem');
  assert.equal(alarme(w.log).length, 1);
  assert.match(alarme(w.log)[0].text, /Termin bestätigt, aber die Meldung an die Pflegekraft ist fehlgeschlagen/);
  assert.equal(JSON.stringify(alarme(w.log)).includes('Kurt'), false, 'kein Name im Alarm');
  // Push-Dienst lehnt ab (Abo abgelaufen): kein Alarm, kein Fehler
  b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  w = welt({ besuche: [b] });
  pushStoerung = () => { const e = new Error('Gone'); e.statusCode = 410; throw e; };
  res = await still(() => klientTippt('Termin_bestatigen', b.id));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(pushes, []);
  assert.equal(alarme(w.log).length, 0);
  // Mitarbeiter lässt sich nicht laden (Airtable 500)
  b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  w = welt({ besuche: [b], stoerung: (a, id) => (a.tabelle === T.PERSONAL && id ? antwort(500, {}) : null) });
  res = await still(() => klientTippt('Termin_bestatigen', b.id));
  assert.deepEqual([res.statusCode, res.body], [200, { status: 'success' }]);
  assert.equal(w.besuch(b.id).fields.Status, 'Bestätigt');
  assert.equal(alarme(w.log).length, 1);
});

test('„Termin ok“: Feld fehlt beim Speichern (422) -> Status trotzdem gespeichert, Meldung geht raus, Alarm; anderer Fehler -> wie bisher 500, keine Meldung', async () => {
  let b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  let w = welt({ besuche: [b], stoerung: (a) => (a.methode === 'PATCH' && MELDUNG_OFFEN in a.body.fields ? antwort(422, { error: { type: 'UNKNOWN_FIELD_NAME' } }) : null) });
  let res = await still(() => klientTippt('Termin_bestatigen', b.id));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Status: 'Bestätigt' }]);
  assert.deepEqual(an(), ['anna']);
  assert.equal(alarme(w.log).length, 1);
  assert.match(alarme(w.log)[0].text, /MA_Meldung_offen lässt sich nicht schreiben/);
  for (const status of [500, 403]) {
    b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
    // nur der Schreibzugriff MIT Haken scheitert: Ein Ausweichen „ohne Haken“ würde hier fälschlich gelingen
    w = welt({ besuche: [b], stoerung: (a) => (a.methode === 'PATCH' && MELDUNG_OFFEN in a.body.fields ? antwort(status, {}) : null) });
    res = await still(() => klientTippt('Termin_bestatigen', b.id));
    assert.equal(res.statusCode, 500, String(status));
    assert.deepEqual(pushes, [], 'nicht gespeichert -> nichts gemeldet');
    assert.deepEqual(w.log.patches, [], 'kein zweiter Schreibversuch');
    assert.equal(w.besuch(b.id).fields.Status, 'Anfrage');
  }
});

test('Meldung nach der Bestätigung wartet höchstens die Frist: hängt der Push-Dienst, geht es weiter (Alarm) - ein später Fehler bleibt folgenlos', async () => {
  assert.equal(MELDE_FRIST_MS, 6000);
  const b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const w = welt({ besuche: [b] });
  let spaeterFehler;
  pushStoerung = () => new Promise((_, ablehnen) => { spaeterFehler = () => ablehnen(new Error('zu spät')); });
  const start = Date.now();
  const ergebnis = await still(() => nachBestaetigungMelden(b, { fristMs: 40 }));
  assert.ok(Date.now() - start < 1000);
  assert.deepEqual(ergebnis, { gemeldet: 0, grund: 'Zeit überschritten' });
  assert.equal(alarme(w.log).length, 1);
  assert.match(alarme(w.log)[0].text, /dauerte länger als 40 ms/);
  spaeterFehler(); // der hängende Push scheitert nach der Frist: darf nichts mehr auslösen
  await kurzWarten(20);
  assert.equal(alarme(w.log).length, 1);
  // kaputte Eingaben: nie ein Fehler
  for (const x of [null, undefined, {}, { fields: null }, { fields: 'x' }]) assert.equal((await nachBestaetigungMelden(x)).gemeldet, 0);
  // Der Wecker für die Frist bleibt nie stehen (auch nicht, wenn die Meldung sofort durch ist)
  const w3 = welt({ besuche: [b] });
  const gestellt = []; const gestoppt = [];
  const echtStellen = globalThis.setTimeout, echtStoppen = globalThis.clearTimeout;
  globalThis.setTimeout = (...a) => { const h = echtStellen(...a); gestellt.push(h); return h; };
  globalThis.clearTimeout = (h) => { gestoppt.push(h); return echtStoppen(h); };
  try {
    assert.deepEqual(await nachBestaetigungMelden(b), { gemeldet: 1 });
  } finally { globalThis.setTimeout = echtStellen; globalThis.clearTimeout = echtStoppen; }
  assert.equal(gestellt.length, 1);
  assert.deepEqual(gestoppt, gestellt, 'Wecker gestoppt');
  assert.equal(alarme(w3.log).length, 0);
  // Sicherheitsnetz: Selbst ein Programmfehler beim Melden dringt nicht nach außen - er wird gemeldet
  const w2 = welt({ besuche: [b] });
  const kaputt = { fields: { Datum: tag(3), get Pfleger() { throw new Error('unerwartet'); } } };
  assert.deepEqual(await still(() => nachBestaetigungMelden(kaputt)), { gemeldet: 0, grund: 'Fehler beim Melden' });
  assert.equal(alarme(w2.log).length, 1);
  assert.match(alarme(w2.log)[0].text, /Meldung an die Pflegekraft nach der Bestätigung: unerwartet/);
});

test('„Termin ändern“ zu einer Anfrage: Status „Änderungswunsch“ wie bisher - der Haken bleibt, keine Meldung an die Pflegekraft', async () => {
  const b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  const w = welt({ besuche: [b] });
  const res = await klientTippt('Terminverschiebung', b.id);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(w.log.patches.map((p) => p.fields), [{ Status: 'Änderungswunsch', Notiz_Patient: 'Lieber am Nachmittag' }]);
  assert.equal(w.log.posts.length, 1);
  assert.equal(w.besuch(b.id).fields.MA_Meldung_offen, true);
  assert.deepEqual(pushes, []);
  assert.deepEqual(await pflegeApp(), [], 'weiter nicht in der App der Pflegekraft');
  // die Automation meldet den Eintrag: nur E-Mail ans Büro, kein Push an die Pflegekraft
  const meldung = await automation('terminanfrage', w.daten.anfragen[0].id);
  assert.equal(meldung.body.grund, 'Terminanfrage noch nicht bestätigt: nur E-Mail ans Büro');
  assert.deepEqual(pushes, []);
});

test('Schutz unverändert: abgesagte Anfrage lässt sich nicht bestätigen (409), fremde nicht (403) - nie eine Meldung', async () => {
  const abgesagt = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true, Status: 'Abgesagt' });
  let w = welt({ besuche: [abgesagt] });
  assert.equal((await klientTippt('Termin_bestatigen', abgesagt.id)).statusCode, 409);
  const fremd = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true, PatientID_live: ['recKlientFremd001'] });
  w = welt({ besuche: [fremd] });
  assert.equal((await klientTippt('Termin_bestatigen', fremd.id)).statusCode, 403);
  const planung = einsatz(3, { MA_Meldung_offen: true }); // ohne „Senden“: für den Klienten gibt es den Termin nicht
  w = welt({ besuche: [planung] });
  assert.equal((await klientTippt('Termin_bestatigen', planung.id)).statusCode, 404);
  assert.deepEqual(w.log.patches, []);
  assert.deepEqual(pushes, []);
});

// ================================================================ Klienten-App (/api/app-data)
test('Klienten-App: Die Anfrage ist da (mit Knöpfen) - der Haken selbst geht nie an das Gerät des Klienten', async () => {
  const b = einsatz(3, { Push_senden: 'Gesendet', MA_Meldung_offen: true });
  welt({ besuche: [b] });
  const besuche = await klientenApp();
  assert.deepEqual(besuche.map((x) => [x.id, x.fields.Status]), [[b.id, 'Anfrage']]);
  assert.equal(MELDUNG_OFFEN in besuche[0].fields, false);
  assert.equal(JSON.stringify(besuche).includes('MA_Meldung'), false);
  assert.ok(INTERNE_FELDER.besuch.includes(MELDUNG_OFFEN));
});

// ================================================================ Der ganze Weg
test('Ablauf wie im Betrieb: Anfrage -> Klient sagt zu -> EINE Meldung an die Pflegekraft -> spätere Absage kommt an', async () => {
  const b = einsatz(6, { Push_senden: 'Senden' });
  const w = welt({ besuche: [b] });
  // 1. Büro: Status „Anfrage“, Mitarbeiter eingetragen, „Senden“
  await automation('besuch', b.id);
  assert.deepEqual(pushes.map((p) => p.an), ['klient']);
  assert.deepEqual(await pflegeApp(), [], 'Pflegekraft: nichts im Plan');
  assert.deepEqual((await klientenApp()).map((x) => x.fields.Status), ['Anfrage'], 'Klient: Anfrage mit Knöpfen');
  // 2. Klient tippt „Termin ok“
  assert.equal((await klientTippt('Termin_bestatigen', b.id)).statusCode, 200);
  assert.deepEqual(pushes.map((p) => [p.an, p.title]), [['klient', 'Wunschlos Pflege'], ['anna', 'Neuer Einsatz']]);
  assert.deepEqual((await pflegeApp()).map((t) => t.fields.Status), ['Bestätigt']);
  assert.equal(MELDUNG_OFFEN in w.besuch(b.id).fields, false);
  // 3. Später sagt das Büro ab: Die Pflegekraft kennt den Einsatz -> Absage-Push wie bisher
  w.besuch(b.id).fields.Status = 'Abgesagt';
  assert.equal((await automation('absage', b.id)).body.status, 'ok');
  assert.deepEqual(pushes.map((p) => [p.an, p.title]), [['klient', 'Wunschlos Pflege'], ['anna', 'Neuer Einsatz'], ['anna', 'Einsatz abgesagt']]);
  assert.equal(alarme(w.log).length, 0);
});

test('Ablauf wie im Betrieb: Klient möchte ändern -> Büro fragt mit neuer Zeit erneut -> Klient sagt zu -> bis dahin hört die Pflegekraft nichts', async () => {
  const b = einsatz(6, { Push_senden: 'Senden' });
  const w = welt({ besuche: [b] });
  await automation('besuch', b.id);
  await klientTippt('Terminverschiebung', b.id);
  await automation('terminanfrage', w.daten.anfragen[0].id);
  assert.deepEqual(pushes.map((p) => p.an), ['klient']);
  assert.deepEqual(await pflegeApp(), []);
  // Büro: neue Uhrzeit, wieder „Anfrage“ + „Senden“
  Object.assign(w.besuch(b.id).fields, { Status: 'Anfrage', Von: '14:00', Uhrzeit: new Date(`${tag(6)}T14:00:00+01:00`).toISOString(), Push_senden: 'Senden' });
  await automation('besuch', b.id);
  assert.deepEqual(pushes.map((p) => p.an), ['klient', 'klient']);
  assert.deepEqual(await pflegeApp(), []);
  await klientTippt('Termin_bestatigen', b.id);
  assert.deepEqual(pushes.filter((p) => p.an === 'anna').map((p) => [p.title, p.body]), [['Neuer Einsatz', `Betreuung bei Kurt Kunde ${wann(6).replace('09:00', '14:00')}.`]], 'genau eine Meldung, mit der endgültigen Zeit');
  assert.deepEqual((await pflegeApp()).map((t) => t.id), [b.id]);
});

test('Ablauf wie im Betrieb: Anfrage wird abgesagt, ohne dass der Klient zugesagt hat -> die Pflegekraft hat nie etwas davon gesehen oder gehört', async () => {
  const b = einsatz(6, { Push_senden: 'Senden' });
  const w = welt({ besuche: [b] });
  await automation('besuch', b.id);
  w.besuch(b.id).fields.Status = 'Abgesagt';
  assert.equal((await automation('absage', b.id)).body.status, 'skipped');
  assert.deepEqual(await pflegeApp(), []);
  assert.deepEqual(pushes.map((p) => p.an), ['klient']);
  assert.equal((await klientTippt('Termin_bestatigen', b.id)).statusCode, 409, 'abgesagt bleibt abgesagt');
  assert.deepEqual(pushes.map((p) => p.an), ['klient']);
  // Der Einsatztag kommt: Auch dann steht keine abgesagte Karte eines Einsatzes im Plan, den sie nie kannte
  Object.assign(w.besuch(b.id).fields, { Datum: tag(0), Uhrzeit: new Date(`${tag(0)}T09:00:00+01:00`).toISOString() });
  assert.deepEqual(await pflegeApp(), []);
  assert.deepEqual((await klientenApp()).map((x) => x.fields.Status), ['Abgesagt'], 'der Klient sieht seine Absage');
  assert.equal(w.log.patches.length, 1, 'nur das „Senden“ hat geschrieben');
});

// ================================================================ Abgrenzung
test('Abgrenzung: kein Aufruf-Typ für die Bestätigung, keine Namen im Protokoll - und die Apps lesen den Haken nicht', () => {
  const lies = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const bestaetigung = lies('../api/_bestaetigung.js');
  assert.equal(/console\.(log|info|debug)/.test(bestaetigung), false, 'nichts wird protokolliert');
  assert.equal(/Patient_Name|Klient_Name/.test(bestaetigung), false, 'der Baustein fasst keine Namen an (Texte baut api/_push.js)');
  // /api/push-event kennt genau diese Typen (ein Aufruf „bestätigt“ von außen ist nicht nötig; „terminantwort“: 26.12.2026)
  const pe = lies('../api/push-event.js');
  assert.deepEqual([...pe.matchAll(/type === '([a-z]+)'/g)].map((m) => m[1]).sort(), ['absage', 'besuch', 'dokument', 'lohnabrechnung', 'mitteilung', 'terminanfrage', 'terminantwort']);
  // Die Apps lesen den Haken nicht: Die Regel gilt allein auf dem Server
  for (const datei of ['../src/App.tsx', '../src/neuigkeiten.ts', '../src/termine.ts', '../public/sw.js']) assert.equal(lies(datei).includes('MA_Meldung'), false, datei);
});
