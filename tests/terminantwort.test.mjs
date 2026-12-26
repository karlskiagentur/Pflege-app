// Antwort des Büros auf eine Terminanfrage. Wunsch der Geschäftsleitung (26.12.2026): „Ich brauch aber eine Option bei
// Terminanfragen das ich das ablehnen kann oder einen Text hinzufügen kann und einen neuen Termin gleich zurücksenden kann“.
// Geprüft wird der ganze Weg: Zeile in „Terminanfragen“ -> /api/push-event (Typ „terminantwort“, api/_terminantwort.js)
// -> Klienten-App (Nachricht bzw. Karte im Planer) -> Antwort des Klienten (api/service-submit.js) -> Zeile des Büros und
// Pflegekraft; dazu das Skript der Airtable-Automation (airtable/terminantwort-senden.js).
// Airtable, Web-Push und der Mailversand sind Attrappen; alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import webpush from 'web-push';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';

airtableAttrappe(async () => antwort(404, {}));
process.env.RESEND_API_KEY = 'attrappe-kein-echter-schluessel';
process.env.INFO_EMAIL = 'buero@example.invalid';
process.env.ALERT_EMAIL = 'alarm@example.invalid';

const pushes = [];
const ablauf = []; // Reihenfolge der Schreibzugriffe und Pushs
let pushStoerung = null;
webpush.setVapidDetails = () => {};
webpush.sendNotification = async (sub, payload) => {
  if (pushStoerung) await pushStoerung(sub);
  const p = { an: sub.endpoint.split('/').pop(), ...JSON.parse(payload) };
  ablauf.push(`push:${p.an}`);
  pushes.push(p);
  return { statusCode: 201 };
};

const M = await import('../api/_terminantwort.js');
const { SPALTE: S, ANTWORT, STATUS, OHNE_PUSH, einstellungen, terminantwortSenden, anfragenNachfuehren } = M;
const { MELDUNG_OFFEN, TEXT_AN_KLIENT, ohneKlientenText, heuteBerlin } = await import('../api/_freigabe.js');
const { plusTage } = await import('../api/_lohn.js');
const { warteschlange } = await import('../api/_takt.js');
const { default: pushEvent } = await import('../api/push-event.js');
const { default: serviceSubmit, TERMIN_GEAENDERT } = await import('../api/service-submit.js');
const { default: maTermine } = await import('../api/ma-termine.js');
const { default: appData } = await import('../api/app-data.js');
einstellungen.abstandMs = 0;
einstellungen.nachholMs = 0;

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const T = {
  PATIENTEN: 'tbl5uUUSgC9p10BHQ', PERSONAL: 'tbl3pMfhOLYPsQ5jF', BESUCHE: 'tblXJOSz4LaJCG10M',
  ANFRAGEN: 'tblabkgCUxZmRzz6h', MITTEILUNGEN: 'tblQYvzkhvBnDyXdv',
};
// „Jetzt“ = Sa 26.12.2026, 22:41 Uhr (Berlin)
const JETZT = Date.parse('2026-12-26T21:41:00Z');
const STEMPEL = '26.12.2026, 22:41 Uhr';
const KLIENT = 'recKlientKurt0001', FREMD = 'recKlientFrida002';
const ANNA = 'recPflegeAnna0001', BERT = 'recPflegeBert0002', CORA = 'recPflegeCora0003';
const ZEILE = 'recAnfrageZeile01';
const K_TOKEN = 'KlientToken_antwort_abcdefghijklmnopqrstuvwxyz';
const M_TOKEN = 'MaToken_antwort_abcdefghijklmnopqrstuvwxyz';
const abo = (n) => JSON.stringify({ endpoint: `https://push.example.invalid/${n}`, keys: { p256dh: 'p', auth: 'a' } });

const zeile = (felder = {}) => ({ id: ZEILE, fields: {
  [S.art]: 'Neue Anfrage', [S.betreff]: 'Arztbesuch', [S.klient]: [KLIENT], [S.wunschDatum]: '2027-01-05', [S.wunschZeit]: '10:00',
  [S.status]: 'Neu', ...felder,
} });
const aenderung = (besuchId, felder = {}) => zeile({
  [S.art]: 'Terminänderung', [S.betreff]: 'Terminänderung: Grundpflege am 2027-01-04', [S.wunschDatum]: undefined, [S.wunschZeit]: undefined, [S.termin]: [besuchId], ...felder,
});
// Einsatz im Dienstplan am Mo 04.01.2027, 08:00–09:00 Uhr (Winterzeit)
const besuch = (id, felder = {}) => ({ id, createdTime: '2026-12-20T08:00:00.000Z', fields: {
  'Tätigkeit': 'Grundpflege', Datum: '2027-01-04', Von: '08:00', Bis: '09:00', Uhrzeit: '2027-01-04T07:00:00.000Z', Dauer_Soll: 3600,
  Status: 'Änderungswunsch', Push_senden: 'Gesendet', Patient: [KLIENT], PatientID_live: [KLIENT], Patient_Name: ['Kurt Kunde'],
  Pfleger: [ANNA], Pfleger_ID: [ANNA], ...felder,
} });

// Zustandsbehaftete Attrappe. „Terminanfragen“ liest und schreibt der Server über Feld-IDs, den Dienstplan über Namen;
// die Verknüpfung Einsatz <-> Anfrage steht wie in Airtable immer auf beiden Seiten.
function welt({ zeilen = [], besuche = [], klient = {}, stoerung = null } = {}) {
  const tabellen = {
    [T.ANFRAGEN]: new Map(zeilen.map((x) => [x.id, structuredClone(x)])),
    [T.BESUCHE]: new Map(besuche.map((x) => [x.id, structuredClone(x)])),
    [T.PATIENTEN]: new Map([
      [KLIENT, { id: KLIENT, fields: { Name: 'Kurt Kunde', Session_Token: K_TOKEN, Zuletzt_aktiv: new Date().toISOString(), Push_Subscription: abo('klient'), ...klient } }],
      [FREMD, { id: FREMD, fields: { Name: 'Frida Fremd', Push_Subscription: abo('fremd') } }],
    ]),
    [T.PERSONAL]: new Map([
      [ANNA, { id: ANNA, fields: { Name: 'Anna B.', Aktiv: true, Push_Subscription: abo('anna'), Session_Token: M_TOKEN } }],
      [BERT, { id: BERT, fields: { Name: 'Bert C.', Aktiv: true, Push_Subscription: abo('bert') } }],
      [CORA, { id: CORA, fields: { Name: 'Cora D.', Aktiv: true, Push_Subscription: abo('cora') } }],
    ]),
    [T.MITTEILUNGEN]: new Map(),
  };
  const log = { patches: [], posts: [], mails: [], lesen: [] };
  ablauf.length = 0; pushes.length = 0; pushStoerung = null;
  let nr = 0;
  const verknuepfen = (besuchId, zeilenIds) => { for (const z of zeilenIds || []) {
    const r = tabellen[T.ANFRAGEN].get(z); if (r) r.fields[S.termin] = [...new Set([...(r.fields[S.termin] || []), besuchId])];
  } };
  log.protokoll = airtableAttrappe(async (a) => {
    if (a.host === 'api.resend.com') { log.mails.push(a.body); return antwort(200, {}); }
    const id = a.url.pathname.split('/')[4] || '';
    if (stoerung) { const r = await stoerung(a, id); if (r) return r; }
    const tab = tabellen[a.tabelle];
    if (!tab) return antwort(200, { records: [] });
    if (a.methode === 'POST') {
      nr += 1;
      const neu = { id: `recNeu${a.tabelle.slice(3, 5)}${String(nr).padStart(9, '0')}`, createdTime: new Date().toISOString(), fields: { ...a.body.fields } };
      if (a.tabelle === T.BESUCHE) { neu.fields.PatientID_live = neu.fields.Patient; neu.fields.Pfleger_ID = neu.fields.Pfleger; neu.fields.Patient_Name = ['Kurt Kunde']; verknuepfen(neu.id, neu.fields.Terminanfragen); }
      tab.set(neu.id, neu);
      log.posts.push({ tabelle: a.tabelle, id: neu.id, fields: a.body.fields, typecast: a.body.typecast });
      ablauf.push(`post:${a.tabelle}`);
      return antwort(200, { id: neu.id, fields: a.body.fields });
    }
    if (!id) return antwort(200, { records: [...tab.values()].filter((r) => (a.formel.includes('Session_Token') ? a.formel.includes(r.fields.Session_Token) && r.fields.Session_Token : true)).map((r) => structuredClone(r)) });
    const r = tab.get(id);
    if (!r) return antwort(404, {});
    if (a.methode === 'PATCH') {
      for (const [k, v] of Object.entries(a.body.fields)) { if (v === false || v === null || (Array.isArray(v) && !v.length)) delete r.fields[k]; else r.fields[k] = v; }
      log.patches.push({ tabelle: a.tabelle, id, fields: a.body.fields });
      ablauf.push(`patch:${a.tabelle}:${Object.keys(a.body.fields).join(',')}`);
      return antwort(200, { id, fields: a.body.fields });
    }
    log.lesen.push({ tabelle: a.tabelle, id, query: a.url.search });
    return antwort(200, structuredClone(r));
  });
  return {
    tabellen, log,
    zeile: (id = ZEILE) => tabellen[T.ANFRAGEN].get(id).fields,
    besuch: (id) => (tabellen[T.BESUCHE].get(id) || {}).fields,
    besuche: () => [...tabellen[T.BESUCHE].values()],
    nachrichten: () => log.posts.filter((p) => p.tabelle === T.MITTEILUNGEN).map((p) => p.fields),
    anlagen: () => log.posts.filter((p) => p.tabelle === T.BESUCHE).map((p) => p.fields),
    schritte: () => log.patches.filter((p) => p.tabelle === T.ANFRAGEN).map((p) => p.fields[S.antwort]),
    alarme: () => log.mails.filter((m) => /🚨/.test(m.subject)),
    kopien: () => log.mails.filter((m) => /Info-Kopie/.test(m.subject)),
  };
}
const an = (wer) => pushes.filter((p) => p.an === wer).map(({ an: _wer, ...p }) => p);

// ================================================================ Zeitangaben und Termin
test('Berliner Zeit: Sommer- und Winterzeit wie in den Automationen „Zeitfenster …“ (sonst schrieben sie den Einsatz sofort um)', () => {
  assert.equal(M.berlinZeitpunkt('2027-01-05', '10:00'), '2027-01-05T09:00:00.000Z', 'Winterzeit');
  assert.equal(M.berlinZeitpunkt('2027-07-05', '10:00'), '2027-07-05T08:00:00.000Z', 'Sommerzeit');
  // Rechenweg der Automation (Zeitfenster bei neuem Termin / Zeitfenster-Sync)
  const automation = (datum, von) => {
    const [Y, Mo, D] = datum.split('-').map(Number); const [h, mi] = von.split(':').map(Number);
    const guess = Date.UTC(Y, Mo - 1, D, h, mi); const p = new Date(guess);
    const off = new Date(p.toLocaleString('en-US', { timeZone: 'Europe/Berlin' })) - new Date(p.toLocaleString('en-US', { timeZone: 'UTC' }));
    return new Date(guess - off).toISOString();
  };
  for (const tag of ['2026-12-28', '2027-03-27', '2027-03-28', '2027-03-29', '2027-10-30', '2027-10-31', '2027-11-01', '2028-02-29']) {
    for (const uhrzeit of ['06:00', '10:15', '22:00']) assert.equal(M.berlinZeitpunkt(tag, uhrzeit), automation(tag, uhrzeit), `${tag} ${uhrzeit}`);
  }
});

const lesen = (felder) => M.anfrageLesen(zeile(felder));
test('Neuer Termin: Es gilt, was eingetragen ist – Leeres heißt „wie gewünscht“', () => {
  const alles = { [S.neuAm]: '2027-01-06', [S.neuVon]: '11:00', [S.neuBis]: '12:30', [S.mitarbeiter]: [ANNA] };
  assert.deepEqual(M.terminPlanen(lesen(alles), null, JETZT), { datum: '2027-01-06', von: '11:00', bis: '12:30', beginn: '2027-01-06T10:00:00.000Z', dauerSek: 5400, mitarbeiter: [ANNA] });
  // Wunsch übernehmen: nur Ende und Mitarbeiter eintragen
  const wieGewuenscht = M.terminPlanen(lesen({ [S.neuBis]: '11:00', [S.mitarbeiter]: [ANNA] }), null, JETZT);
  assert.deepEqual([wieGewuenscht.datum, wieGewuenscht.von, wieGewuenscht.bis], ['2027-01-05', '10:00', '11:00']);
  // nur der Tag anders
  assert.equal(M.terminPlanen(lesen({ [S.neuAm]: '2027-01-07', [S.neuBis]: '11:00', [S.mitarbeiter]: [ANNA] }), null, JETZT).von, '10:00');
  // Auswahl kommt je nach Weg auch als Objekt, Verknüpfungen auch als { id }
  assert.equal(M.terminPlanen(lesen({ ...alles, [S.neuVon]: { name: '11:00' }, [S.mitarbeiter]: [{ id: BERT, name: 'Bert C.' }] }), null, JETZT).mitarbeiter[0], BERT);
});

test('Neuer Termin: Was fehlt oder nicht passt, sagt der Server im Klartext', () => {
  const hinweis = (felder, bisher = null) => M.terminPlanen(lesen(felder), bisher, JETZT).hinweis;
  assert.equal(hinweis({ [S.wunschDatum]: undefined, [S.wunschZeit]: undefined }), 'Bitte noch eintragen: „Neuer Termin am“, „Neuer Termin von“, „Neuer Termin bis“ und „Mitarbeiter“. Danach die Antwort noch einmal wählen.');
  assert.equal(hinweis({}), 'Bitte noch eintragen: „Neuer Termin bis“ und „Mitarbeiter“. Danach die Antwort noch einmal wählen.');
  assert.equal(hinweis({ [S.neuBis]: '11:00' }), 'Bitte noch eintragen: „Mitarbeiter“. Danach die Antwort noch einmal wählen.');
  // Wunschzeit, die der Dienstplan nicht kennt (nur Viertelstunden, 06:00–22:00 Uhr): bitte selbst wählen
  for (const krumm of ['10:10', '05:45', '22:15', 'vormittags']) assert.match(hinweis({ [S.wunschZeit]: krumm, [S.neuBis]: '11:00', [S.mitarbeiter]: [ANNA] }), /^Bitte noch eintragen: „Neuer Termin von“\./, krumm);
  assert.match(hinweis({ [S.neuVon]: '11:00', [S.neuBis]: '11:00', [S.mitarbeiter]: [ANNA] }), /^„Neuer Termin bis“ \(11:00\) muss später sein als „Neuer Termin von“ \(11:00\)\./);
  assert.match(hinweis({ [S.neuAm]: '2026-12-26', [S.neuVon]: '10:00', [S.neuBis]: '11:00', [S.mitarbeiter]: [ANNA] }), /^Der neue Termin \(Sa, 26\.12\.2026, 10:00–11:00 Uhr\) liegt in der Vergangenheit\./);
});

test('Neuer Termin zu einem bestehenden Einsatz: Leeres heißt „wie bisher“ – Tag, Beginn, Dauer und Mitarbeiter', () => {
  const plan = (felder, b = besuch('recBesuchTest0001').fields) => { const t = M.terminPlanen(M.anfrageLesen(aenderung('recBesuchTest0001', felder)), b, JETZT); return t.hinweis || [t.datum, t.von, t.bis, ...t.mitarbeiter]; };
  assert.deepEqual(plan({ [S.neuAm]: '2027-01-05' }), ['2027-01-05', '08:00', '09:00', ANNA], 'nur der Tag');
  assert.deepEqual(plan({ [S.neuVon]: '14:00' }), ['2027-01-04', '14:00', '15:00', ANNA], 'nur die Uhrzeit – gleiche Dauer');
  assert.deepEqual(plan({ [S.neuVon]: '14:00', [S.neuBis]: '16:00', [S.mitarbeiter]: [BERT] }), ['2027-01-04', '14:00', '16:00', BERT]);
  // Dauer nur in „Dauer_Soll“, Beginn nur in „Uhrzeit“ (Altbestand)
  assert.deepEqual(plan({ [S.neuAm]: '2027-01-05' }, besuch('x', { Von: undefined, Bis: undefined, Dauer_Soll: 5400 }).fields), ['2027-01-05', '08:00', '09:30', ANNA]);
  // Ende läge nach 22 Uhr bzw. Einsatz ohne Dauer: bitte eintragen
  assert.match(plan({ [S.neuVon]: '21:45' }), /„Neuer Termin bis“/);
  assert.match(plan({ [S.neuAm]: '2027-01-05' }, besuch('x', { Bis: undefined, Dauer_Soll: undefined }).fields), /„Neuer Termin bis“/);
  assert.match(plan({ [S.neuAm]: '2027-01-05' }, besuch('x', { Pfleger: undefined }).fields), /„Mitarbeiter“/, 'ohne Mitarbeiter geht kein Termin raus');
});

test('Verschieben lässt sich nur, was noch bevorsteht – Vergangenes und Erfasstes gehört in den Zeitnachweis', () => {
  const v = (felder, jetzt = JETZT) => M.verschiebbar(besuch('x', felder).fields, jetzt);
  assert.equal(v({}), true);
  assert.equal(v({}, Date.parse('2027-01-04T06:59:00Z')), true, 'eine Minute vorher');
  assert.equal(v({}, Date.parse('2027-01-04T07:00:00Z')), false, 'Beginn erreicht');
  assert.equal(v({ Status: 'Abgesagt' }), false);
  assert.equal(v({ Hervorhebung: 'Storniert' }), false);
  assert.equal(v({ Dauer_Ist: 3600 }), false);
  assert.equal(v({ Erledigt_Am: '2026-12-26T10:00:00.000Z' }), false);
  assert.equal(v({ Von: undefined, Uhrzeit: undefined }), true, 'nur ein Datum, ab heute');
  assert.equal(v({ Von: undefined, Uhrzeit: undefined, Datum: '2026-12-26' }), true, 'heute, ohne Uhrzeit');
  assert.equal(v({ Von: undefined, Uhrzeit: undefined, Datum: '2026-12-25' }), false);
  assert.equal(v({ Von: undefined, Uhrzeit: undefined, Datum: undefined }), true);
  assert.equal(M.verschiebbar(undefined, JETZT), true);
});

// ================================================================ „Absage senden“
test('Absage: Nachricht auf der Startseite des Klienten, Push, Zeile „Abgelehnt“ – nichts im Dienstplan', async () => {
  const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage })] });
  assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'ok', push: true });
  const text = 'Ihr Wunschtermin am Dienstag, 05.01.2027 um 10:00 Uhr („Arztbesuch“) ist leider nicht möglich.\n\nBitte rufen Sie uns an oder schlagen Sie in der App einen anderen Termin vor.';
  assert.deepEqual(w.nachrichten(), [{ Titel: 'Zu Ihrer Terminanfrage für den 05.01.2027', Nachricht: text, Gesendeter_Text: text,
    Gesendet_Am: '2026-12-26T21:41:00.000Z', Status: 'Gesendet', Betroffener_Patient: [KLIENT] }]);
  assert.deepEqual(an('klient'), [{ title: 'Zu Ihrer Terminanfrage für den 05.01.2027', body: text.replace('\n\n', ' '), ziel: 'nachrichten' }]);
  assert.deepEqual(w.schritte(), [ANTWORT.laeuft, ANTWORT.gesendet], 'erst die Sperre, dann der Endstand');
  assert.equal(w.zeile()[S.status], STATUS.abgelehnt);
  assert.equal(w.zeile()[S.stand], `Absage gesendet am ${STEMPEL}.`);
  assert.deepEqual(w.anlagen(), []);
  assert.equal(pushes.length, 1);
  assert.equal(w.kopien().length, 1);
  assert.match(w.kopien()[0].text, /^Empfänger: Klient\n\nZu Ihrer Terminanfrage/);
  assert.equal(w.alarme().length, 0);
  // Reihenfolge: Sperre vor allem anderen, die Nachricht steht vor dem Push in der App
  assert.deepEqual(ablauf.map((x) => x.split(':').slice(0, 2).join(':')), [`patch:${T.ANFRAGEN}`, `post:${T.MITTEILUNGEN}`, 'push:klient', `patch:${T.ANFRAGEN}`]);
});

test('Absage mit Text: Der Text des Büros ersetzt den Standardsatz (Absätze bleiben, Zeilenenden vereinheitlicht)', async () => {
  const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage, [S.text]: '  An dem Tag sind alle unterwegs.\r\nGern in der Woche danach!  ' })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.nachrichten()[0].Gesendeter_Text, 'Ihr Wunschtermin am Dienstag, 05.01.2027 um 10:00 Uhr („Arztbesuch“) ist leider nicht möglich.\n\nAn dem Tag sind alle unterwegs.\nGern in der Woche danach!');
});

test('Absage ohne Tag, Uhrzeit oder Grund: Der Satz kommt ohne Lücken aus', () => {
  const t = (felder) => M.absageText(lesen(felder)).split('\n')[0];
  assert.equal(t({ [S.wunschZeit]: undefined, [S.betreff]: 'Terminanfrage' }), 'Ihr Wunschtermin am Dienstag, 05.01.2027 ist leider nicht möglich.');
  assert.equal(t({ [S.wunschDatum]: undefined }), 'Ihr Wunschtermin („Arztbesuch“) ist leider nicht möglich.');
  assert.equal(t({ [S.wunschDatum]: undefined, [S.betreff]: '' }), 'Ihr Wunschtermin ist leider nicht möglich.');
  assert.equal(M.nachrichtTitel(lesen({ [S.wunschDatum]: undefined })), 'Zu Ihrer Terminanfrage');
});

test('Absage nach einem eigenen Vorschlag: Der offene Vorschlag wird im Dienstplan abgesagt, der Klient erfährt es', async () => {
  const B = 'recVorschlag00001';
  for (const status of ['Anfrage', 'Änderungswunsch']) {
    const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage, [S.status]: 'In Bearbeitung', [S.termin]: [B] })],
      besuche: [besuch(B, { 'Tätigkeit': 'Arztbesuch', Status: status, [MELDUNG_OFFEN]: true })] });
    await terminantwortSenden(ZEILE, JETZT);
    assert.equal(w.besuch(B).Status, 'Abgesagt', status);
    assert.match(w.nachrichten()[0].Gesendeter_Text, /^Der vorgeschlagene Termin am Montag, 04\.01\.2027, 08:00 bis 09:00 Uhr \(„Arztbesuch“\) ist leider doch nicht möglich\.\n\nBitte rufen Sie uns an/);
    assert.equal(w.zeile()[S.status], STATUS.abgelehnt);
    assert.deepEqual(an('anna'), [], 'die Pflegekraft wusste von dem Vorschlag nichts');
  }
});

test('Absage zu einem schon zugesagten Termin: nicht über diese Zeile, sondern im Dienstplan – nichts wird gesendet', async () => {
  const B = 'recVorschlag00001';
  const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage, [S.termin]: [B], [S.status]: 'Übernommen' })], besuche: [besuch(B, { Status: 'Bestätigt' })] });
  assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'skipped', grund: 'Angaben fehlen' });
  assert.equal(w.zeile()[S.stand], 'Nicht gesendet: Der Klient hat den Termin am Mo, 04.01.2027, 08:00–09:00 Uhr schon bestätigt. Zum Absagen bitte den Einsatz im Dienstplan auf „Abgesagt“ stellen.');
  assert.equal(w.zeile()[S.antwort], ANTWORT.nichtGesendet);
  assert.equal(w.zeile()[S.status], 'Übernommen');
  assert.equal(w.besuch(B).Status, 'Bestätigt');
  assert.equal(w.log.posts.length + pushes.length + w.alarme().length, 0);
});

// ================================================================ „Nur Text senden“
test('Nur Text: Nachricht + Push, die Anfrage bleibt offen („In Bearbeitung“), der Dienstplan unberührt', async () => {
  const B = 'recBesuchTest0001';
  const w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.text, [S.text]: 'Wir rufen Sie morgen an.' })], besuche: [besuch(B)] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.deepEqual([w.nachrichten()[0].Titel, w.nachrichten()[0].Gesendeter_Text], ['Zu Ihrem Änderungswunsch', 'Wir rufen Sie morgen an.']);
  assert.deepEqual(an('klient'), [{ title: 'Zu Ihrem Änderungswunsch', body: 'Wir rufen Sie morgen an.', ziel: 'nachrichten' }]);
  assert.equal(w.zeile()[S.status], STATUS.inBearbeitung);
  assert.equal(w.zeile()[S.stand], `Text gesendet am ${STEMPEL}.`);
  assert.equal(w.besuch(B).Status, 'Änderungswunsch');
  assert.equal(pushes.length, 1);
  // Status, die das Büro schon weitergestellt hat, bleiben stehen
  for (const status of ['In Bearbeitung', 'Übernommen', 'Abgelehnt']) {
    const x = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.text, [S.text]: 'Noch etwas.', [S.status]: status })] });
    await terminantwortSenden(ZEILE, JETZT);
    assert.equal(x.zeile()[S.status], status);
  }
});

test('Nur Text ohne Text: Hinweis in der Zeile, nichts gesendet, kein Alarm', async () => {
  const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.text, [S.text]: '  \n ' })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.zeile()[S.stand], 'Nicht gesendet: Bitte zuerst in „Text an Klient“ schreiben, was der Klient lesen soll. Danach die Antwort noch einmal wählen.');
  assert.deepEqual([w.zeile()[S.antwort], w.zeile()[S.status]], [ANTWORT.nichtGesendet, 'Neu']);
  assert.equal(w.log.posts.length + pushes.length + w.log.mails.length, 0);
});

// ================================================================ „Neuen Termin senden“
const NEU = { [S.antwort]: ANTWORT.termin, [S.neuAm]: '2027-01-06', [S.neuVon]: '11:00', [S.neuBis]: '12:00', [S.mitarbeiter]: [ANNA], [S.text]: 'Am Dienstag geht es leider nicht.' };
test('Neuer Termin auf eine neue Anfrage: vollständiger Einsatz „Anfrage“ im Dienstplan, Karte und Push für den Klienten, die Pflegekraft wartet', async () => {
  const w = welt({ zeilen: [zeile(NEU)] });
  assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'ok', push: true });
  assert.deepEqual(w.anlagen(), [{
    Datum: '2027-01-06', Von: '11:00', Bis: '12:00', Uhrzeit: '2027-01-06T10:00:00.000Z', Dauer_Soll: 3600, Pfleger: [ANNA],
    Status: 'Anfrage', Push_senden: 'Gesendet', [MELDUNG_OFFEN]: true, 'Tätigkeit': 'Arztbesuch', Patient: [KLIENT], Terminanfragen: [ZEILE],
    [TEXT_AN_KLIENT]: 'Am Dienstag geht es leider nicht.',
  }]);
  assert.deepEqual(an('klient'), [{ title: 'Antwort auf Ihre Terminanfrage', ziel: 'termine',
    body: 'Terminvorschlag: Mittwoch, 06.01.2027, 11:00 bis 12:00 Uhr („Arztbesuch“). Am Dienstag geht es leider nicht. Passt Ihnen das? Bitte in der App antworten.' }]);
  assert.deepEqual(an('anna'), [], 'erst nach der Zusage (Regel vom 14.12.2026)');
  assert.deepEqual(w.nachrichten(), [], 'der Vorschlag steht im Planer, nicht zusätzlich als Nachricht');
  assert.deepEqual(w.zeile()[S.termin], [w.besuche()[0].id], 'die Zeile führt zum Einsatz');
  assert.deepEqual([w.zeile()[S.antwort], w.zeile()[S.status]], [ANTWORT.gesendet, STATUS.inBearbeitung]);
  assert.equal(w.zeile()[S.stand], `Neuer Termin gesendet am ${STEMPEL}: Mi, 06.01.2027, 11:00–12:00 Uhr. Wartet auf die Antwort des Klienten.`);
});

test('Push zum Vorschlag: Der Text des Büros endet als Satz; fragt er selbst, fragt der Push nicht doppelt', () => {
  const t = { datum: '2027-01-06', von: '11:00', bis: '12:00' };
  const ende = (text) => M.vorschlagPush(lesen({ [S.text]: text }), t, '').text.replace('Terminvorschlag: Mittwoch, 06.01.2027, 11:00 bis 12:00 Uhr. ', '');
  assert.equal(ende('Bis dann'), 'Bis dann. Passt Ihnen das? Bitte in der App antworten.');
  assert.equal(ende('Bis dann!'), 'Bis dann! Passt Ihnen das? Bitte in der App antworten.');
  assert.equal(ende('Geht es auch so?'), 'Geht es auch so? Bitte in der App antworten.');
  assert.equal(ende(undefined), 'Passt Ihnen das? Bitte in der App antworten.');
});

test('Neuer Termin ohne Text und ohne Grund: Tätigkeit „Unterstützung“ (wie in der App), kein leeres Textfeld', async () => {
  const w = welt({ zeilen: [zeile({ ...NEU, [S.text]: undefined, [S.betreff]: 'Terminanfrage' })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.anlagen()[0]['Tätigkeit'], 'Unterstützung');
  assert.equal(TEXT_AN_KLIENT in w.anlagen()[0], false);
  assert.equal(an('klient')[0].body, 'Terminvorschlag: Mittwoch, 06.01.2027, 11:00 bis 12:00 Uhr („Unterstützung“). Passt Ihnen das? Bitte in der App antworten.');
});

test('Fehlende Angaben: Zeile „Nicht gesendet“ mit Klartext, Status unverändert, nichts angelegt, kein Alarm', async () => {
  const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.termin })] });
  assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'skipped', grund: 'Angaben fehlen' });
  assert.equal(w.zeile()[S.stand], 'Nicht gesendet: Bitte noch eintragen: „Neuer Termin bis“ und „Mitarbeiter“. Danach die Antwort noch einmal wählen.');
  assert.deepEqual([w.zeile()[S.antwort], w.zeile()[S.status]], [ANTWORT.nichtGesendet, 'Neu']);
  assert.equal(w.log.posts.length + pushes.length + w.log.mails.length, 0);
  // Büro ergänzt und wählt noch einmal -> geht raus
  Object.assign(w.zeile(), { [S.neuBis]: '11:00', [S.mitarbeiter]: [ANNA], [S.antwort]: ANTWORT.termin });
  assert.equal((await terminantwortSenden(ZEILE, JETZT)).status, 'ok');
  assert.equal(w.anlagen()[0].Datum, '2027-01-05', 'Wunschtag und -uhrzeit übernommen');
});

test('Vorschlag berichtigen: Derselbe Einsatz wird verschoben (kein zweiter), ein weggelassener Text verschwindet', async () => {
  const w = welt({ zeilen: [zeile(NEU)] });
  await terminantwortSenden(ZEILE, JETZT);
  const id = w.besuche()[0].id;
  Object.assign(w.zeile(), { [S.antwort]: ANTWORT.termin, [S.neuVon]: '14:00', [S.neuBis]: '15:30', [S.text]: undefined });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.besuche().length, 1);
  const f = w.besuch(id);
  assert.deepEqual([f.Datum, f.Von, f.Bis, f.Uhrzeit, f.Dauer_Soll, f.Status, f[TEXT_AN_KLIENT]], ['2027-01-06', '14:00', '15:30', '2027-01-06T13:00:00.000Z', 5400, 'Anfrage', undefined]);
  assert.equal(f['Tätigkeit'], 'Arztbesuch');
  assert.equal(an('klient').length, 2);
  assert.deepEqual(an('anna'), [], 'sie weiß weiter von nichts');
});

test('Doppeltes Auslösen: Nur der erste Aufruf sendet – nacheinander und gleichzeitig', async () => {
  const w = welt({ zeilen: [zeile(NEU)] });
  const [a, b] = await Promise.all([terminantwortSenden(ZEILE, JETZT), terminantwortSenden(ZEILE, JETZT)]);
  assert.deepEqual([a.status, b], ['ok', { status: 'skipped', grund: 'Keine Antwort zum Senden gewählt' }]);
  assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'skipped', grund: 'Keine Antwort zum Senden gewählt' });
  assert.equal(w.anlagen().length, 1);
  assert.equal(an('klient').length, 1);
  for (const wahl of [undefined, ANTWORT.laeuft, ANTWORT.gesendet, ANTWORT.nichtGesendet, 'Senden']) {
    const x = welt({ zeilen: [zeile({ ...NEU, [S.antwort]: wahl })] });
    assert.equal((await terminantwortSenden(ZEILE, JETZT)).status, 'skipped', String(wahl));
    assert.equal(x.log.posts.length + x.log.patches.length + pushes.length, 0);
  }
  welt();
  assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'skipped', grund: 'Anfrage nicht gefunden' });
});

// ================================================================ Terminänderung (Klient wollte einen Einsatz verschieben)
test('Änderungswunsch, neuer Termin: Der Einsatz wird verschoben; die Pflegekraft erfährt, dass die alte Zeit entfällt', async () => {
  const B = 'recBesuchTest0001';
  const w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.termin, [S.neuAm]: '2027-01-05', [S.text]: 'Passt das besser?' })], besuche: [besuch(B)] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.besuche().length, 1);
  assert.deepEqual(w.log.patches.filter((p) => p.id === B).map((p) => p.fields), [{
    Datum: '2027-01-05', Von: '08:00', Bis: '09:00', Uhrzeit: '2027-01-05T07:00:00.000Z', Dauer_Soll: 3600, Pfleger: [ANNA],
    Status: 'Anfrage', Push_senden: 'Gesendet', [MELDUNG_OFFEN]: true, [TEXT_AN_KLIENT]: 'Passt das besser?',
  }], 'ein Schreibzugriff mit allem');
  assert.deepEqual(an('klient'), [{ title: 'Antwort auf Ihren Änderungswunsch', ziel: 'termine',
    body: 'Terminvorschlag: Dienstag, 05.01.2027, 08:00 bis 09:00 Uhr („Grundpflege“). Passt das besser? Bitte in der App antworten.' }]);
  assert.deepEqual(an('anna'), [{ title: 'Einsatz wird verschoben', ziel: 'plan',
    body: 'Grundpflege bei Kurt Kunde am Mo, 04.01. um 08:00 Uhr entfällt. Ein neuer Termin kommt als eigene Meldung, sobald der Klient zugesagt hat.' }]);
  assert.deepEqual([w.zeile()[S.status], w.zeile()[S.antwort]], [STATUS.inBearbeitung, ANTWORT.gesendet]);
});

test('Änderungswunsch, neuer Termin mit anderer Pflegekraft: Für die bisherige ist der Einsatz abgesagt, die neue wartet; die Vertretung gilt nicht weiter', async () => {
  const B = 'recBesuchTest0001';
  const w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.termin, [S.neuVon]: '10:00', [S.mitarbeiter]: [BERT] })], besuche: [besuch(B, { Pfleger_Ersatz: [CORA] })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.deepEqual([w.besuch(B).Pfleger, w.besuch(B).Pfleger_Ersatz, w.besuch(B).Bis], [[BERT], undefined, '11:00']);
  const abgesagt = [{ title: 'Einsatz abgesagt', body: 'Grundpflege bei Kurt Kunde am Mo, 04.01. um 08:00 Uhr wurde abgesagt.', ziel: 'plan' }];
  assert.deepEqual([an('anna'), an('cora'), an('bert')], [abgesagt, abgesagt, []]);
  // ohne neuen Mitarbeiter bleibt die Vertretung eingeteilt und bekommt dieselbe Meldung wie die Kollegin
  const x = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.termin, [S.neuVon]: '10:00' })], besuche: [besuch(B, { Pfleger_Ersatz: [CORA] })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.deepEqual(x.besuch(B).Pfleger_Ersatz, [CORA]);
  assert.deepEqual([an('anna')[0].title, an('cora')[0].title], ['Einsatz wird verschoben', 'Einsatz wird verschoben']);
});

test('Änderungswunsch zu einem Vorschlag, von dem die Pflegekraft noch nichts weiß: Sie hört auch jetzt nichts', async () => {
  const B = 'recBesuchTest0001';
  for (const felder of [{ [S.antwort]: ANTWORT.termin, [S.neuVon]: '10:00' }, { [S.antwort]: ANTWORT.absage }]) {
    const w = welt({ zeilen: [aenderung(B, felder)], besuche: [besuch(B, { [MELDUNG_OFFEN]: true })] });
    await terminantwortSenden(ZEILE, JETZT);
    assert.deepEqual(an('anna'), []);
    assert.equal(w.besuch(B)[MELDUNG_OFFEN], true);
    assert.equal(w.besuch(B).Status, 'Anfrage', 'der Klient sieht wieder die Knöpfe');
  }
  assert.match(an('klient')[0].body, /^Ein anderer Termin ist leider nicht möglich\. Unser Vorschlag bleibt: Montag, 04\.01\.2027, 08:00 bis 09:00 Uhr \(„Grundpflege“\)\. Passt er Ihnen doch, bestätigen Sie ihn bitte in der App unter „Planer“\./);
});

test('Änderungswunsch ablehnen: Der Termin bleibt, der Klient kann ihn wieder bestätigen, die Pflegekraft erfährt es', async () => {
  const B = 'recBesuchTest0001';
  const w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.absage, [S.text]: 'Unsere Tour ist voll.' })], besuche: [besuch(B)] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.deepEqual(w.log.patches.filter((p) => p.id === B).map((p) => p.fields), [{ Status: 'Geplant' }], 'nur der Status – Zeit und Mitarbeiter bleiben');
  assert.equal(w.nachrichten()[0].Titel, 'Zu Ihrem Änderungswunsch');
  assert.equal(w.nachrichten()[0].Gesendeter_Text, 'Eine Änderung ist leider nicht möglich. Ihr Termin bleibt wie geplant: Montag, 04.01.2027, 08:00 bis 09:00 Uhr („Grundpflege“).\n\nUnsere Tour ist voll.');
  assert.deepEqual(an('anna'), [{ title: 'Einsatz bleibt wie geplant', body: 'Grundpflege bei Kurt Kunde am Mo, 04.01. um 08:00 Uhr: Der Termin bleibt bestehen.', ziel: 'plan' }]);
  assert.equal(w.zeile()[S.status], STATUS.abgelehnt);
});

test('Änderungswunsch ablehnen, den das Büro im Dienstplan schon geklärt hat: Der Einsatz bleibt unberührt, die Pflegekraft bekommt nichts Doppeltes', async () => {
  const B = 'recBesuchTest0001';
  for (const status of ['Bestätigt', 'Geplant']) {
    const w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.absage })], besuche: [besuch(B, { Status: status })] });
    await terminantwortSenden(ZEILE, JETZT);
    assert.equal(w.besuch(B).Status, status);
    assert.match(w.nachrichten()[0].Gesendeter_Text, /Ihr Termin bleibt wie geplant: Montag, 04\.01\.2027/);
    assert.deepEqual(an('anna'), []);
  }
});

test('Änderungswunsch ablehnen, obwohl der Termin abgesagt oder schon ein Vorschlag unterwegs ist: Hinweis statt falscher Nachricht', async () => {
  const B = 'recBesuchTest0001';
  let w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.absage })], besuche: [besuch(B, { Status: 'Abgesagt' })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.zeile()[S.stand], 'Nicht gesendet: Der Termin am Mo, 04.01.2027, 08:00–09:00 Uhr ist im Dienstplan schon abgesagt. Bitte „Nur Text senden“ oder „Neuen Termin senden“ wählen.');
  w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.absage, [S.status]: 'In Bearbeitung' })], besuche: [besuch(B, { Status: 'Anfrage', [MELDUNG_OFFEN]: true })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.match(w.zeile()[S.stand], /^Nicht gesendet: Der Klient hat dazu schon den Vorschlag Mo, 04\.01\.2027, 08:00–09:00 Uhr bekommen\. Bitte „Neuen Termin senden“/);
  assert.equal(w.besuch(B).Status, 'Anfrage');
  assert.equal(w.log.posts.length + pushes.length, 0);
});

test('Änderungswunsch zu einem inzwischen vergangenen Einsatz: Er bleibt, wie er ist; der neue Termin wird ein eigener Einsatz', async () => {
  const B = 'recBesuchTest0001';
  const frueher = besuch(B, { Datum: '2026-12-22', Uhrzeit: '2026-12-22T07:00:00.000Z' });
  let w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.termin, [S.neuAm]: '2026-12-29' })], besuche: [frueher] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.log.patches.filter((p) => p.id === B).length, 0, 'der vergangene Einsatz gehört in den Zeitnachweis');
  assert.deepEqual([w.anlagen()[0].Datum, w.anlagen()[0].Von, w.anlagen()[0].Bis, w.anlagen()[0]['Tätigkeit'], w.anlagen()[0].Pfleger], ['2026-12-29', '08:00', '09:00', 'Grundpflege', [ANNA]]);
  assert.deepEqual(an('anna'), [], 'zu einem vergangenen Einsatz kommt keine Meldung');
  assert.match(w.zeile()[S.stand], /Der frühere Einsatz \(Di, 22\.12\.2026, 08:00–09:00 Uhr\) bleibt unverändert im Dienstplan\.$/);
  // zweiter Versuch: der neue Einsatz wird verschoben, kein dritter angelegt
  Object.assign(w.zeile(), { [S.antwort]: ANTWORT.termin, [S.neuAm]: '2026-12-30' });
  await terminantwortSenden(ZEILE, JETZT);
  assert.deepEqual(w.besuche().map((b) => b.fields.Datum), ['2026-12-22', '2026-12-30']);
  // Absage: ohne „bleibt wie geplant“ – aber der alte Einsatz hängt nicht mehr auf „Änderungswunsch“ fest
  w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.absage })], besuche: [frueher] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.match(w.nachrichten()[0].Gesendeter_Text, /^Ihr Änderungswunsch ist leider nicht möglich\.\n\nBitte rufen Sie uns an/);
  assert.equal(w.besuch(B).Status, 'Geplant');
  assert.deepEqual(an('anna'), []);
});

test('Neuer Termin gleich dem alten: Hinweis – sonst fragte die App nach demselben Termin und die Pflegekraft verlöre ihn', async () => {
  const B = 'recBesuchTest0001';
  const w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.termin })], besuche: [besuch(B)] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.match(w.zeile()[S.stand], /^Nicht gesendet: Das ist derselbe Termin wie bisher\./);
  assert.equal(w.log.patches.filter((p) => p.id === B).length + pushes.length, 0);
  // nur eine andere Pflegekraft: das ist ein neuer Vorschlag
  Object.assign(w.zeile(), { [S.antwort]: ANTWORT.termin, [S.mitarbeiter]: [BERT] });
  assert.equal((await terminantwortSenden(ZEILE, JETZT)).status, 'ok');
});

test('Falsch verknüpfter Einsatz: Der Termin eines anderen Klienten wird nie genannt oder verschoben', async () => {
  const B = 'recBesuchTest0001';
  for (const auftrag of [ANTWORT.termin, ANTWORT.absage]) {
    const w = welt({ zeilen: [aenderung(B, { ...NEU, [S.antwort]: auftrag })], besuche: [besuch(B, { Patient: [FREMD] })] });
    await terminantwortSenden(ZEILE, JETZT);
    assert.match(w.zeile()[S.stand], /gehört nicht zu diesem Klienten/);
    assert.equal(w.zeile()[S.stand].includes('04.01.'), false);
    assert.equal(w.log.patches.filter((p) => p.tabelle === T.BESUCHE).length + w.log.posts.length + pushes.length, 0);
  }
  const ohne = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage, [S.klient]: undefined })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(ohne.zeile()[S.stand], 'Nicht gesendet: In dieser Zeile ist kein Klient eingetragen.');
});

test('Gelöschter Einsatz: Die Verknüpfung ins Leere stört nicht', async () => {
  const w = welt({ zeilen: [aenderung('recGibtEsNicht001', { ...NEU })] });
  assert.equal((await terminantwortSenden(ZEILE, JETZT)).status, 'ok');
  assert.equal(w.anlagen().length, 1);
});

// ================================================================ Klient ohne Push, Störungen
test('Klient ohne Benachrichtigungen (kein Abo, abgelaufen, kaputt): Antwort steht in der App, das Büro soll anrufen', async () => {
  const faelle = [
    [{ Push_Subscription: undefined }, null, 0],
    [{ Push_Subscription: '{kaputt' }, null, 1],
    [{}, () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); }, 0],
    [{}, () => { throw Object.assign(new Error('zu viele'), { statusCode: 429 }); }, 0],
    [{}, () => { throw new Error('Netz weg'); }, 1],
  ];
  for (const [klient, stoerung, alarme] of faelle) {
    const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage })], klient });
    pushStoerung = stoerung;
    assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'ok', push: false });
    assert.equal(w.nachrichten().length, 1);
    assert.equal(w.zeile()[S.stand], `Absage gesendet am ${STEMPEL}. ${OHNE_PUSH}`);
    assert.equal(w.zeile()[S.antwort], ANTWORT.gesendet);
    assert.equal(w.kopien().length, 0, 'Info-Kopie nur bei zugestelltem Push');
    assert.equal(w.alarme().length, alarme);
  }
});

test('Langer Text: Der Push bleibt kurz (Größengrenze), in der App steht alles', async () => {
  const lang = 'Sehr ausführlich. '.repeat(400).trim();
  const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.text, [S.text]: lang })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(w.nachrichten()[0].Gesendeter_Text, lang);
  assert.ok(an('klient')[0].body.length <= 600 && an('klient')[0].body.endsWith('…'));
  const x = welt({ zeilen: [zeile({ ...NEU, [S.text]: lang })] });
  await terminantwortSenden(ZEILE, JETZT);
  assert.equal(x.anlagen()[0][TEXT_AN_KLIENT], lang);
  assert.ok(an('klient')[0].body.length < 450);
  assert.match(an('klient')[0].body, /… Passt Ihnen das\? Bitte in der App antworten\.$/, 'die Bitte um Antwort bleibt stehen');
});

const rufe = async (recordId = ZEILE, type = 'terminantwort') => { // Airtable-Automation -> /api/push-event
  const res = antwortObjekt();
  await pushEvent({ method: 'POST', headers: {}, body: { type, recordId } }, res);
  return res;
};
test('Technischer Fehler vor dem Senden: Zeile „Nicht gesendet“, Alarm, 500 – ein zweiter Versuch gelingt', async () => {
  let kaputt = true;
  const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage })], stoerung: (a) => (kaputt && a.tabelle === T.MITTEILUNGEN && a.methode === 'POST' ? antwort(503, {}) : null) });
  const res = await rufe();
  assert.equal(res.statusCode, 500);
  assert.equal(w.zeile()[S.antwort], ANTWORT.nichtGesendet);
  assert.match(w.zeile()[S.stand], /^Nicht gesendet \(.* Uhr\): Das hat technisch gerade nicht geklappt\. Bitte in einer Minute noch einmal wählen\./);
  assert.equal(w.zeile()[S.status], 'Neu');
  assert.equal(pushes.length, 0);
  assert.equal(w.alarme().length, 1);
  assert.equal(/Kurt|Arztbesuch/.test(JSON.stringify(w.alarme())), false, 'keine Angaben zum Klienten im Alarm');
  kaputt = false;
  w.zeile()[S.antwort] = ANTWORT.absage;
  assert.equal((await rufe()).statusCode, 200);
  assert.equal(w.zeile()[S.antwort], ANTWORT.gesendet);
});

test('Einsatz angelegt, aber Airtable meldet einen Fehler: Der zweite Versuch findet ihn und legt keinen zweiten an', async () => {
  let kaputt = true;
  const w = welt({ zeilen: [zeile(NEU)] });
  // Der Einsatz entsteht, die Antwort von Airtable geht verloren
  const echt = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { const r = await echt(url, opts); return kaputt && String(url).includes(T.BESUCHE) && opts.method === 'POST' ? antwort(504, {}) : r; };
  assert.equal((await rufe()).statusCode, 500);
  assert.equal(w.besuche().length, 1);
  kaputt = false;
  w.zeile()[S.antwort] = ANTWORT.termin;
  assert.equal((await rufe()).statusCode, 200);
  assert.equal(w.besuche().length, 1);
  assert.equal(an('klient').length, 1);
});

test('Nur der Vermerk scheitert: Die Antwort gilt als gesendet – einmal nachholen, sonst Alarm (nie „Nicht gesendet“)', async () => {
  for (const [ausfaelle, alarme, endstand] of [[1, 0, ANTWORT.gesendet], [2, 1, ANTWORT.laeuft]]) {
    let offen = ausfaelle;
    const w = welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage })],
      stoerung: (a) => { if (a.methode === 'PATCH' && a.body.fields[S.antwort] === ANTWORT.gesendet && offen > 0) { offen -= 1; return antwort(429, {}); } return null; } });
    assert.deepEqual(await terminantwortSenden(ZEILE, JETZT), { status: 'ok', push: true });
    assert.equal(w.zeile()[S.antwort], endstand);
    assert.equal(w.nachrichten().length, 1);
    assert.equal(w.alarme().length, alarme);
  }
});

test('Meldung an die Pflegekraft scheitert: Der Klient hat seine Antwort, die Zeile ist fertig, der Betreiber wird alarmiert', async () => {
  const B = 'recBesuchTest0001';
  const w = welt({ zeilen: [aenderung(B, { [S.antwort]: ANTWORT.absage })], besuche: [besuch(B, { Pfleger_Ersatz: [CORA] })], stoerung: (a, id) => (id === ANNA ? antwort(500, {}) : null) });
  assert.equal((await terminantwortSenden(ZEILE, JETZT)).status, 'ok');
  assert.equal(w.zeile()[S.antwort], ANTWORT.gesendet);
  assert.equal(an('cora').length, 1, 'die Vertretung bekommt ihre Meldung trotzdem');
  assert.equal(w.alarme().length, 1);
});

test('Warteschlange: Mehrere Antworten laufen nacheinander; ein Fehler hält die folgenden nicht auf', async () => {
  const nacheinander = warteschlange();
  const log = [];
  const arbeit = (n, wirft) => async () => { log.push(`+${n}`); await new Promise((r) => setTimeout(r, 5)); log.push(`-${n}`); if (wirft) throw new Error(n); return n; };
  const e = await Promise.allSettled([nacheinander(arbeit('a')), nacheinander(arbeit('b', true)), nacheinander(arbeit('c'))]);
  assert.deepEqual(log, ['+a', '-a', '+b', '-b', '+c', '-c']);
  assert.deepEqual(e.map((x) => x.status), ['fulfilled', 'rejected', 'fulfilled']);
});

test('Airtable-Takt: höchstens vier Anfragen je Sekunde', async () => {
  einstellungen.abstandMs = 40;
  try {
    const zeiten = [];
    welt({ zeilen: [zeile({ [S.antwort]: ANTWORT.absage })], stoerung: () => { zeiten.push(performance.now()); return null; } });
    await terminantwortSenden(ZEILE, JETZT);
    assert.ok(zeiten.length >= 5);
    for (let i = 1; i < zeiten.length; i++) assert.ok(zeiten[i] - zeiten[i - 1] >= 35, `${i}: ${zeiten[i] - zeiten[i - 1]} ms`);
  } finally { einstellungen.abstandMs = 0; }
  assert.match(lies('api/_terminantwort.js'), /einstellungen = \{ abstandMs: 250, nachholMs: 1500 \}/);
});

// ================================================================ Der Klient antwortet
const HEUTE = heuteBerlin();
const inTagen = (n) => plusTage(HEUTE, n);
const kuenftig = (id, n, felder = {}) => besuch(id, { Datum: inTagen(n), Uhrzeit: M.berlinZeitpunkt(inTagen(n), '08:00'), Status: 'Anfrage', [MELDUNG_OFFEN]: true, ...felder });
const klientTippt = async (typ, recordId, mehr = {}) => {
  const res = antwortObjekt();
  await serviceSubmit(anfrage({ method: 'POST', token: K_TOKEN, body: { typ, recordId, nachricht: 'Verschiebung gewünscht', ...mehr } }), res);
  return res;
};
const BEANTWORTET = { [S.antwort]: ANTWORT.gesendet, [S.status]: 'In Bearbeitung', [S.stand]: 'Neuer Termin gesendet am …' };

test('Klient sagt zu: Einsatz „Bestätigt“, Pflegekraft „Neuer Einsatz“, die Zeile des Büros steht auf „Übernommen“', async () => {
  const B = 'recVorschlag00001';
  const w = welt({ zeilen: [zeile({ ...BEANTWORTET, [S.termin]: [B] })], besuche: [kuenftig(B, 5, { Terminanfragen: [ZEILE], [TEXT_AN_KLIENT]: 'Gern!' })] });
  const res = await klientTippt('Termin_bestatigen', B, { uhrzeit: w.besuch(B).Uhrzeit });
  assert.deepEqual([res.statusCode, res.body], [200, { status: 'success' }]);
  assert.equal(w.besuch(B).Status, 'Bestätigt');
  assert.deepEqual(an('anna').map((p) => p.title), ['Neuer Einsatz']);
  assert.equal(w.zeile()[S.status], STATUS.uebernommen);
  assert.match(w.zeile()[S.stand], new RegExp(`^Klient hat zugesagt am \\d{2}\\.\\d{2}\\.\\d{4}, \\d{2}:\\d{2} Uhr: ${M.terminKurz({ datum: inTagen(5), von: '08:00', bis: '09:00' }).replace(/\./g, '\\.')}\\.$`));
  assert.equal(w.zeile()[S.antwort], ANTWORT.gesendet);
});

test('Klient möchte ändern: neue Zeile „Terminänderung“, die beantwortete ist erledigt und verweist darauf', async () => {
  const B = 'recVorschlag00001';
  const w = welt({ zeilen: [zeile({ ...BEANTWORTET, [S.termin]: [B] })], besuche: [kuenftig(B, 5, { Terminanfragen: [ZEILE] })] });
  assert.equal((await klientTippt('Terminverschiebung', B)).statusCode, 200);
  assert.equal(w.besuch(B).Status, 'Änderungswunsch');
  assert.equal(w.log.posts.filter((p) => p.tabelle === T.ANFRAGEN).length, 1);
  assert.equal(w.zeile()[S.status], STATUS.uebernommen);
  assert.match(w.zeile()[S.stand], /^Klient möchte einen anderen Termin \(.* Uhr\) – weiter in der neuen Zeile „Terminänderung“\.$/);
});

test('Nur Zeilen, die auf diesem Weg beantwortet und noch offen sind, werden nachgeführt – alles andere pflegt das Büro', async () => {
  const B = 'recVorschlag00001';
  const faelle = { recZeileA00000001: { ...BEANTWORTET }, recZeileB00000002: { [S.status]: 'In Bearbeitung' }, recZeileC00000003: { [S.antwort]: ANTWORT.gesendet, [S.status]: 'Abgelehnt' },
    recZeileD00000004: { [S.antwort]: ANTWORT.nichtGesendet, [S.status]: 'In Bearbeitung' } };
  const zeilen = Object.entries(faelle).map(([id, f]) => ({ ...zeile(f), id }));
  const w = welt({ zeilen, besuche: [kuenftig(B, 5, { Terminanfragen: ['recGibtEsNicht001', ...Object.keys(faelle)] })] });
  await klientTippt('Termin_bestatigen', B);
  assert.deepEqual(Object.keys(faelle).map((id) => w.zeile(id)[S.status]), ['Übernommen', 'In Bearbeitung', 'Abgelehnt', 'In Bearbeitung']);
  // Einsatz ohne Verknüpfung: kein einziger zusätzlicher Aufruf
  const x = welt({ besuche: [kuenftig(B, 5)] });
  await klientTippt('Termin_bestatigen', B);
  assert.equal(x.log.protokoll.aufrufe.filter((a) => a.tabelle === T.ANFRAGEN).length, 0);
});

test('Sagt der Klient am Telefon zu: „Bestätigt“ und „Senden“ im Dienstplan erledigt auch die Zeile', async () => {
  const B = 'recVorschlag00001';
  const lage = (felder) => welt({ zeilen: [zeile({ ...BEANTWORTET, [S.termin]: [B] })], besuche: [kuenftig(B, 5, { Terminanfragen: [ZEILE], Push_senden: 'Senden', ...felder })] });
  let w = lage({ Status: 'Bestätigt' });
  assert.equal((await rufe(B, 'besuch')).statusCode, 200);
  assert.equal(w.zeile()[S.status], STATUS.uebernommen);
  assert.match(w.zeile()[S.stand], /^Vom Büro im Dienstplan bestätigt am .* Uhr: .*, 08:00–09:00 Uhr\.$/);
  assert.deepEqual([an('klient').length, an('anna').map((p) => p.title)], [1, ['Neuer Einsatz']], 'die Meldungen wie bisher');
  // Noch offen (Status „Anfrage“) oder ohne „Senden“: Die Zeile wartet weiter
  w = lage({});
  await rufe(B, 'besuch');
  assert.equal(w.zeile()[S.status], STATUS.inBearbeitung);
  w = lage({ Status: 'Bestätigt', Push_senden: 'Gesendet' });
  await rufe(B, 'besuch');
  assert.equal(w.zeile()[S.status], STATUS.inBearbeitung);
});

test('Nachführen stört den Klienten nie: Fehler und Zeitüberschreitung geben einen Alarm, seine Antwort steht', async () => {
  const B = 'recVorschlag00001';
  const lage = (stoerung) => welt({ zeilen: [zeile({ ...BEANTWORTET, [S.termin]: [B] })], besuche: [kuenftig(B, 5, { Terminanfragen: [ZEILE] })], stoerung });
  let w = lage((a, id) => (id === ZEILE ? antwort(503, {}) : null));
  assert.equal((await klientTippt('Termin_bestatigen', B)).statusCode, 200);
  assert.equal(w.besuch(B).Status, 'Bestätigt');
  assert.equal(w.alarme().length, 1);
  w = lage(null);
  const echt = globalThis.fetch;
  globalThis.fetch = (url, opts) => (String(url).includes(ZEILE) ? new Promise((r) => { setTimeout(() => r(echt(url, opts)), 80); }) : echt(url, opts));
  assert.equal(await anfragenNachfuehren(w.tabellen[T.BESUCHE].get(B), 'zugesagt', { fristMs: 20 }), 0);
  assert.equal(w.alarme().length, 1);
  assert.equal(await anfragenNachfuehren(null, 'zugesagt'), 0);
  assert.equal(await anfragenNachfuehren({ fields: { Terminanfragen: 'unsinn' } }, 'aendern'), 0);
  await new Promise((r) => { setTimeout(r, 120); }); // die verspätete Arbeit läuft folgenlos aus
});

test('„Termin ok“ gilt für die Uhrzeit auf der Karte: Hat das Büro den Vorschlag inzwischen berichtigt, sagt der Klient nichts Falsches zu', async () => {
  const B = 'recVorschlag00001';
  const w = welt({ besuche: [kuenftig(B, 5)] });
  const res = await klientTippt('Termin_bestatigen', B, { uhrzeit: M.berlinZeitpunkt(inTagen(5), '10:00') });
  assert.deepEqual([res.statusCode, res.body], [409, { status: 'error', message: TERMIN_GEAENDERT, grund: 'geaendert' }]);
  assert.equal(w.besuch(B).Status, 'Anfrage');
  assert.equal(w.log.patches.length + pushes.length + w.log.mails.length, 0);
  // gleiche Uhrzeit, ältere App ohne Uhrzeit, unlesbare Angabe: wie bisher
  for (const uhrzeit of [w.besuch(B).Uhrzeit, w.besuch(B).Uhrzeit.replace('.000Z', 'Z'), undefined, '', 'Unsinn']) {
    welt({ besuche: [kuenftig(B, 5)] });
    assert.equal((await klientTippt('Termin_bestatigen', B, { uhrzeit })).statusCode, 200, String(uhrzeit));
  }
});

// ================================================================ Was die Apps bekommen
test('Der Text geht nur an den Klienten: Die Mitarbeiter-App bekommt ihn nicht', async () => {
  const B = 'recVorschlag00001';
  welt({ besuche: [kuenftig(B, 5, { Status: 'Bestätigt', [MELDUNG_OFFEN]: undefined, [TEXT_AN_KLIENT]: 'Nur für Sie', Terminanfragen: [ZEILE] })] });
  let res = antwortObjekt();
  await maTermine({ method: 'POST', headers: { authorization: `Bearer ${M_TOKEN}` }, body: { format: 2 } }, res);
  assert.equal(res.body.termine.length, 1);
  assert.equal(JSON.stringify(res.body).includes('Nur für Sie'), false);
  assert.equal(TEXT_AN_KLIENT in res.body.termine[0].fields, false);
  res = antwortObjekt();
  await appData({ method: 'GET', headers: { authorization: `Bearer ${K_TOKEN}` }, query: {} }, res);
  assert.equal(res.body.data.besuche[0].fields[TEXT_AN_KLIENT], 'Nur für Sie');
  assert.equal('Terminanfragen' in res.body.data.besuche[0].fields, false, 'der Verweis auf die Zeile des Büros ist intern');
  const satz = { id: 'x', fields: { A: 1, [TEXT_AN_KLIENT]: 't' } };
  assert.deepEqual(ohneKlientenText(satz), { id: 'x', fields: { A: 1 } });
  assert.equal(satz.fields[TEXT_AN_KLIENT], 't', 'das Original bleibt');
  assert.equal(ohneKlientenText(null), null);
});

test('„Senden“ im Dienstplan leert einen alten Vorschlagstext – im selben Schreibzugriff wie die Freigabe', async () => {
  const B = 'recVorschlag00001';
  const senden = async (felder) => { const w = welt({ besuche: [kuenftig(B, 5, { Push_senden: 'Senden', ...felder })] }); await rufe(B, 'besuch'); return w.log.patches.map((p) => p.fields); };
  assert.deepEqual(await senden({ Status: 'Bestätigt', [MELDUNG_OFFEN]: undefined, [TEXT_AN_KLIENT]: 'alt' }), [{ Push_senden: 'Gesendet', [TEXT_AN_KLIENT]: null }]);
  assert.deepEqual(await senden({ Status: 'Bestätigt', [TEXT_AN_KLIENT]: 'alt' }), [{ Push_senden: 'Gesendet', [MELDUNG_OFFEN]: false, [TEXT_AN_KLIENT]: null }]);
  assert.deepEqual(await senden({ [TEXT_AN_KLIENT]: 'alt' }), [{ Push_senden: 'Gesendet', [MELDUNG_OFFEN]: true, [TEXT_AN_KLIENT]: null }]);
  // ohne Text unverändert
  assert.deepEqual(await senden({ Status: 'Bestätigt', [MELDUNG_OFFEN]: undefined }), [{ Push_senden: 'Gesendet' }]);
});

// ---------------------------------------------------------------- Klienten-App (src/termine.ts, App.tsx)
const js = ts.transpileModule(lies('src/termine.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const TT = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
test('Klienten-App: Der Text steht auf der Karte, solange der Termin angeboten oder angenommen ist', () => {
  const t = { id: 'x', fields: { [TEXT_AN_KLIENT]: ' Gern!\nBis dann. ' } };
  assert.deepEqual(['antworten', 'angenommen', 'wartet', 'abgesagt'].map((k) => TT.textVomBuero(t, k)), ['Gern!\nBis dann.', 'Gern!\nBis dann.', '', '']);
  assert.equal(TT.textVomBuero({ id: 'x', fields: {} }, 'antworten'), '');
  assert.equal(TT.textVomBuero(null, 'antworten'), '');
});

test('Klienten-App: Eben Getipptes gilt nur, bis der Server den Termin nach dem Speichern neu geliefert hat', () => {
  assert.deepEqual(TT.ueberholteAntworten({ a: 100, b: 200, c: 300 }, 200), ['a', 'b']);
  assert.deepEqual(TT.ueberholteAntworten({}, 200), []);
  const app = lies('src/App.tsx');
  assert.equal(app.split('terminAntwortRef.current[recordId] = Date.now();').length - 1, 2, 'nach „Termin ok“ und nach „Termin ändern“');
  assert.match(app, /const ueberholt = ueberholteAntworten\(terminAntwortRef\.current, now\);/);
  assert.ok(app.indexOf('ueberholteAntworten(terminAntwortRef.current, now)') > app.indexOf('setBesuche(sortedBesuche);'), 'erst die neuen Daten, dann die Merker');
});

test('Klienten-App: Text über den Knöpfen, roter Punkt am „Planer“, Hinweis bei geänderter Uhrzeit', () => {
  const app = lies('src/App.tsx');
  const planer = app.slice(app.indexOf('const renderPlaner = () => ('), app.indexOf('const renderHochladen = () => {'));
  assert.ok(planer.indexOf('{bueroText && (') > 0 && planer.indexOf('{bueroText && (') < planer.indexOf("{karte === 'abgesagt' ? ("), 'der Text steht vor Frage und Knöpfen');
  assert.match(planer, /Nachricht vom Pflegedienst<\/p>/);
  assert.match(planer, /<p className="[^"]*whitespace-pre-line break-words[^"]*">\{bueroText\}<\/p>/, 'Absätze bleiben, lange Wörter brechen um');
  assert.ok(planer.includes("onClick={() => handleTerminConfirm(b.id, unbox(getValue(b, 'Uhrzeit')))}"));
  assert.match(app, /typ: 'Termin_bestatigen', recordId: recordId, uhrzeit: uhrzeit \|\| undefined \}/);
  assert.match(app, /\{t\.id === 'planer' && anfrageOffen && \(/);
  assert.match(app, /const anfrageOffen = upcomingBesuche\.some\(\(b\) => anfrageVomBuero\(b\)/);
  assert.ok(app.includes("if (geaendert) alert('Der Pflegedienst hat diesen Termin inzwischen geändert. Bitte sehen Sie ihn sich noch einmal an.');"));
});

// ================================================================ Skript der Airtable-Automation
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const SKRIPT = lies('airtable/terminantwort-senden.js');
class FesteUhr extends Date { constructor(...a) { if (a.length) super(...a); else super(JETZT); } static now() { return JETZT; } }
const seit = (ms) => `Wird gesendet … (seit ${new Date(ms).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} Uhr)`;
// Nachbau der Skriptumgebung: input.config() nur einmal, bei selectRecordsAsync nur die angeforderten Felder
function skriptWelt(zeilen, server) {
  const log = { aufrufe: [], geschrieben: [] };
  const satz = (id, f, geladen) => ({ id, getCellValue: (k) => { if (geladen && !geladen.includes(k)) throw new Error(`Feld ${k} nicht geladen`); return f[k] === undefined ? null : f[k]; } });
  const base = { getTable: (id) => { assert.equal(id, T.ANFRAGEN); return {
    selectRecordAsync: async (rid) => (zeilen[rid] ? satz(rid, { ...zeilen[rid] }) : null),
    selectRecordsAsync: async (o) => ({ records: Object.entries(zeilen).map(([rid, f]) => satz(rid, { ...f }, o.fields)) }),
    updateRecordAsync: async (rid, f) => { log.geschrieben.push([rid, f]); Object.assign(zeilen[rid], f); },
  }; } };
  const lauf = (eingaben = { recordId: ZEILE }) => {
    let gelesen = 0;
    const input = { config: () => { gelesen += 1; if (gelesen > 1) throw new Error('input.config() zweimal'); return eingaben; } };
    const f = async (url, o) => { log.aufrufe.push([url, o]); return server(zeilen); };
    return new AsyncFunction('base', 'input', 'fetch', 'Date', SKRIPT)(base, input, f, FesteUhr);
  };
  return { log, zeilen, lauf };
}
const wahl = (name) => ({ name });
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

test('Automation: zeigt sofort „Wird gesendet“, meldet nur Typ und ID an den Server und lässt dessen Ergebnis stehen', async () => {
  for (const auftrag of [ANTWORT.absage, ANTWORT.termin, ANTWORT.text]) {
    const w = skriptWelt({ [ZEILE]: { [S.antwort]: wahl(auftrag) } }, (z) => { Object.assign(z[ZEILE], { [S.antwort]: wahl(ANTWORT.gesendet), [S.stand]: 'Absage gesendet am …' }); return ok({ status: 'ok', push: true }); });
    await w.lauf();
    assert.deepEqual(w.log.geschrieben, [[ZEILE, { [S.stand]: seit(JETZT) }]]);
    assert.deepEqual(w.log.aufrufe, [['https://pflege-app-roan.vercel.app/api/push-event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'terminantwort', recordId: ZEILE }) }]]);
    assert.equal(w.zeilen[ZEILE][S.stand], 'Absage gesendet am …');
  }
  // „Nicht gesendet: Bitte noch eintragen …“ ist kein Fehllauf
  const x = skriptWelt({ [ZEILE]: { [S.antwort]: wahl(ANTWORT.termin) } }, (z) => { z[ZEILE][S.antwort] = wahl(ANTWORT.nichtGesendet); return ok({ status: 'skipped', grund: 'Angaben fehlen' }); });
  await x.lauf();
  assert.equal(x.zeilen[ZEILE][S.antwort].name, ANTWORT.nichtGesendet);
});

test('Automation: ohne gewählten Auftrag passiert nichts; eine gelöschte Zeile stört nicht', async () => {
  for (const auftrag of [null, wahl(ANTWORT.gesendet), wahl(ANTWORT.nichtGesendet), wahl(ANTWORT.laeuft)]) {
    const w = skriptWelt({ [ZEILE]: { [S.antwort]: auftrag } }, () => { throw new Error('darf nicht'); });
    await w.lauf();
    assert.equal(w.log.geschrieben.length + w.log.aufrufe.length, 0);
  }
  await skriptWelt({}, () => { throw new Error('darf nicht'); }).lauf();
  await skriptWelt({}, () => { throw new Error('darf nicht'); }).lauf({ recordId: ZEILE, ergebnis: 'fehler' });
});

test('Automation: höchstens fünf Antworten gleichzeitig; alte, hängen gebliebene Vermerke zählen nicht', async () => {
  const weitere = (n, minuten = 0, auftrag = ANTWORT.absage) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`recWeitere${minuten}x${i}`, { [S.antwort]: wahl(auftrag), [S.stand]: seit(JETZT - minuten * 60000) }]));
  const fertig = (z) => { z[ZEILE][S.antwort] = wahl(ANTWORT.gesendet); return ok({ status: 'ok' }); };
  let w = skriptWelt({ [ZEILE]: { [S.antwort]: wahl(ANTWORT.absage) }, ...weitere(4, 1), ...weitere(9, 5), ...weitere(9, 0, ANTWORT.gesendet) }, fertig);
  await w.lauf();
  assert.equal(w.log.aufrufe.length, 1, 'fünf insgesamt sind erlaubt');
  w = skriptWelt({ [ZEILE]: { [S.antwort]: wahl(ANTWORT.absage) }, ...weitere(3, 0), ...weitere(2, 4) }, fertig);
  await w.lauf();
  assert.equal(w.log.aufrufe.length, 0);
  assert.equal(w.zeilen[ZEILE][S.antwort].name, ANTWORT.nichtGesendet);
  assert.match(w.zeilen[ZEILE][S.stand], /Bitte höchstens 5 auf einmal/);
});

test('Automation: Server meldet einen Fehler oder erledigt den Auftrag nicht -> Lauf schlägt fehl, der Fehler-Zweig sagt dem Büro, was zu tun ist', async () => {
  const faelle = [
    [() => ({ ok: false, status: 500 }), /Server antwortet mit 500/, /^Nicht gesendet: Der Server war gerade nicht erreichbar\./],
    [() => { throw new Error('fetch failed'); }, /fetch failed/, /^Nicht gesendet: Der Server war gerade nicht erreichbar\./],
    [() => ok({ status: 'skipped', grund: 'Unbekannter type' }), /nicht abgeschlossen/, /^Nicht gesendet: Der Server war gerade nicht erreichbar\./], // älterer Server-Stand
    [(z) => { z[ZEILE][S.antwort] = wahl(ANTWORT.laeuft); return { ok: false, status: 504 }; }, /504/, /^Es ist nicht sicher, ob die Antwort angekommen ist\./],
    [(z) => { z[ZEILE][S.antwort] = wahl(ANTWORT.laeuft); return ok({ status: 'skipped' }); }, /nicht abgeschlossen/, /^Es ist nicht sicher/],
  ];
  for (const [server, fehler, text] of faelle) {
    const w = skriptWelt({ [ZEILE]: { [S.antwort]: wahl(ANTWORT.termin) } }, server);
    await assert.rejects(w.lauf(), fehler);
    await w.lauf({ recordId: ZEILE, ergebnis: 'fehler' });
    assert.equal(w.zeilen[ZEILE][S.antwort].name, ANTWORT.nichtGesendet);
    assert.match(w.zeilen[ZEILE][S.stand], text);
  }
  // Hat der Server den Grund schon eingetragen, bleibt er stehen
  const w = skriptWelt({ [ZEILE]: { [S.antwort]: wahl(ANTWORT.nichtGesendet), [S.stand]: 'Nicht gesendet (…): technisch' } }, null);
  await w.lauf({ recordId: ZEILE, ergebnis: 'fehler' });
  assert.equal(w.log.geschrieben.length, 0);
});

test('Automation: Ist die Antwort gesendet und fehlt nur der Vermerk, trägt sie ihn nach', async () => {
  const w = skriptWelt({ [ZEILE]: { [S.antwort]: wahl(ANTWORT.absage) } }, (z) => { z[ZEILE][S.antwort] = wahl(ANTWORT.laeuft); return ok({ status: 'ok', push: true }); });
  await w.lauf();
  assert.deepEqual([w.zeilen[ZEILE][S.antwort].name, w.zeilen[ZEILE][S.stand]], [ANTWORT.gesendet, `Gesendet am ${STEMPEL}.`]);
});

// ================================================================ Abgrenzung
test('Abgrenzung: gleiche Spalten und Auswahl in Server und Skript, kein Schlüssel, keine Namen im Protokoll, kein Löschen', () => {
  assert.ok(SKRIPT.includes(`const ANTWORT = '${S.antwort}';`) && SKRIPT.includes(`const STAND = '${S.stand}';`) && SKRIPT.includes(`const TABELLE = '${T.ANFRAGEN}';`));
  assert.ok(SKRIPT.includes(`const AUFTRAEGE = ['${ANTWORT.absage}', '${ANTWORT.termin}', '${ANTWORT.text}'];`));
  assert.equal(/secret|schl(ü|ue)ssel\s*=/i.test(SKRIPT), false);
  assert.equal(new Set(Object.values(S)).size, Object.keys(S).length, 'jede Spalte hat ihre eigene ID');
  const modul = lies('api/_terminantwort.js');
  assert.equal(/console\./.test(modul), false);
  assert.equal(/DELETE/.test(modul), false, 'archivieren statt löschen');
  for (const alarm of modul.matchAll(/reportError\(([^;]+)\);/g)) assert.equal(/betreff|klient\.|a\.text|plan\.text|Patient_Name|titel/i.test(alarm[1]), false, alarm[1].slice(0, 80));
  // Den Auftrag nimmt nur /api/push-event entgegen, die Antwort des Klienten nur /api/service-submit
  const nutzer = readdirSync(new URL('../api/', import.meta.url)).filter((d) => d.endsWith('.js') && lies(`api/${d}`).includes("from './_terminantwort.js'"));
  assert.deepEqual(nutzer, ['push-event.js', 'service-submit.js']);
});
