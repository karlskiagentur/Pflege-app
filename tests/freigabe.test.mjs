// Freigabe von Einsätzen (api/_freigabe.js, Meldung der Geschäftsleitung 29.11.2026): Künftige Einsätze sieht
// die Pflegekraft erst nach „Senden“ - vorher keine App-Anzeige, keine „Neu“-Markierung, kein Push. Dazu:
// „Senden“ mehrerer Zeilen gleichzeitig verschickt jede Meldung nur einmal.
// Airtable und Web-Push sind Attrappen; alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import { airtableAttrappe, antwort, antwortObjekt, anfrage, kurzWarten } from './_hilfen.mjs';
import { FREIGABE_WERTE, freigegeben, einsatzTag, fuerMitarbeiterSichtbar, heuteBerlin } from '../api/_freigabe.js';
import { plusTage } from '../api/_lohn.js';

const pushes = [];
const ablauf = [];
webpush.setVapidDetails = () => {};
webpush.sendNotification = async (sub, payload) => { ablauf.push('push'); pushes.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); return { statusCode: 201 }; };
const { default: pushEvent } = await import('../api/push-event.js');
const { default: maTermine } = await import('../api/ma-termine.js');

const T = { PATIENTEN: 'tbl5uUUSgC9p10BHQ', PERSONAL: 'tbl3pMfhOLYPsQ5jF', BESUCHE: 'tblXJOSz4LaJCG10M', DOKUMENTE: 'tblKoScXr5PeI8HKl', TERMINANFRAGEN: 'tblabkgCUxZmRzz6h' };
const MA = 'recMaFreigabe0001', PAT = 'recPatFreigabe001', TOKEN = 'MaToken_freigabe_abcdefghijklmnopqrstuvwxyz';
const abo = (n) => JSON.stringify({ endpoint: `https://push.example.invalid/${n}`, keys: { p256dh: 'p', auth: 'a' } });
const PERSONAL = { id: MA, fields: { Name: 'Erika M.', Aktiv: true, Rolle: 'Pflegekraft', Push_Subscription: abo('ma'), Session_Token: TOKEN } };
const PATIENT = { id: PAT, fields: { Name: 'Kurt Kunde', Push_Subscription: abo('pat') } };

// Termine relativ zu heute (deutsche Zeit), damit die Prüfungen an jedem Tag gelten
const HEUTE = heuteBerlin();
const tag = (n) => plusTage(HEUTE, n);
let nr = 0;
const einsatz = (n, felder = {}) => {
  nr += 1;
  const datum = tag(n);
  return { id: `recFreigabe${String(nr).padStart(6, '0')}`, createdTime: '2026-11-29T09:00:00.000Z', fields: {
    'Tätigkeit': 'Betreuung', Datum: datum, Von: '09:00', Bis: '10:00', Uhrzeit: new Date(`${datum}T09:00:00+01:00`).toISOString(),
    Status: 'Bestätigt', Patient: [PAT], Patient_Name: ['Kurt Kunde'], Pfleger: [MA], Pfleger_ID: [MA], Pfleger_Name: ['Erika M.'], ...felder,
  } };
};

// ---------------------------------------------------------------- Regel
test('freigegeben: „Senden“ oder „Gesendet“ - in jeder Form, die Airtable liefert', () => {
  assert.deepEqual(FREIGABE_WERTE, ['Senden', 'Gesendet']);
  for (const v of ['Senden', 'Gesendet', ['Gesendet'], { name: 'Senden' }, [{ name: 'Gesendet' }], ' Senden ']) assert.equal(freigegeben({ Push_senden: v }), true, JSON.stringify(v));
  for (const v of [undefined, null, '', 'senden', 'Entwurf', [], {}, 0]) assert.equal(freigegeben({ Push_senden: v }), false, JSON.stringify(v));
  assert.equal(freigegeben(null), false);
});

test('einsatzTag: Datum zuerst, sonst Uhrzeit in deutscher Zeit (auch über Mitternacht)', () => {
  assert.equal(einsatzTag({ Datum: '2026-12-01', Uhrzeit: '2026-11-30T23:30:00.000Z' }), '2026-12-01');
  assert.equal(einsatzTag({ Datum: ['2026-12-01'] }), '2026-12-01');
  assert.equal(einsatzTag({ Uhrzeit: '2026-11-30T23:30:00.000Z' }), '2026-12-01'); // 00:30 Uhr deutscher Zeit
  assert.equal(einsatzTag({ Uhrzeit: '2026-07-31T22:30:00.000Z' }), '2026-08-01'); // Sommerzeit
  assert.equal(einsatzTag({ Uhrzeit: '2026-11-30T22:30:00.000Z' }), '2026-11-30'); // 23:30 Uhr
  for (const f of [{}, null, { Datum: 'kaputt' }, { Uhrzeit: 'kaputt' }, { Datum: '' }]) assert.equal(einsatzTag(f), '', JSON.stringify(f));
});

test('Regel: künftige Einsätze erst nach „Senden“; heute, vergangen, Ist-Zeit, Urlaub und ohne Datum immer', () => {
  const heute = '2026-11-29';
  const plan = { Datum: '2026-11-30', Patient: [PAT], Status: 'Bestätigt' };
  assert.equal(fuerMitarbeiterSichtbar(plan, heute), false, 'Planung für morgen ohne Senden');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Status: 'Anfrage' }, heute), false, 'Status allein gibt nicht frei');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Push_senden: 'Senden' }, heute), true);
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Push_senden: 'Gesendet' }, heute), true);
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Datum: '2027-03-01' }, heute), false, 'weit in der Zukunft');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Datum: heute }, heute), true, 'heute: Plan des Tages steht immer');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Datum: '2026-11-28' }, heute), true, 'gestern');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Datum: '2026-10-01' }, heute), true, 'Zeitnachweis');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Dauer_Ist: 3600 }, heute), true, 'Ist-Zeit erfasst');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Erledigt_Am: '2026-11-29T10:00:00.000Z' }, heute), true);
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, Dauer_Ist: 0 }, heute), false, '0:00 ist keine Ist-Zeit');
  assert.equal(fuerMitarbeiterSichtbar({ Datum: '2026-12-21', 'Abwesend/Urlaub': 'Urlaub', Pfleger: [MA] }, heute), true, 'Urlaub ohne Klient');
  assert.equal(fuerMitarbeiterSichtbar({ ...plan, 'Abwesend/Urlaub': 'Urlaub' }, heute), false, 'Einsatz MIT Klient bleibt ein Einsatz');
  assert.equal(fuerMitarbeiterSichtbar({ Datum: '2026-11-30', Status: 'Bestätigt' }, heute), false, 'Zeile ohne Klient und ohne Abwesenheit: Planung');
  assert.equal(fuerMitarbeiterSichtbar({ Patient: [PAT] }, heute), true, 'ohne Datum: wie bisher');
  // Uhrzeit über Mitternacht: 23:30 Uhr heute ist heute, 00:30 Uhr ist morgen
  assert.equal(fuerMitarbeiterSichtbar({ Patient: [PAT], Uhrzeit: '2026-11-29T22:30:00.000Z' }, heute), true);
  assert.equal(fuerMitarbeiterSichtbar({ Patient: [PAT], Uhrzeit: '2026-11-29T23:30:00.000Z' }, heute), false);
  // unbrauchbares „heute“ oder kaputte Daten: wie bisher sichtbar, nie ein Fehler
  for (const h of [undefined, null, '', '29.11.2026', 'heute']) assert.equal(fuerMitarbeiterSichtbar(plan, h), true, String(h));
  for (const f of [null, undefined, 'x', 7]) assert.equal(fuerMitarbeiterSichtbar(f, heute), true);
});

test('heuteBerlin: Kalendertag in deutscher Zeit (UTC-Abend ist dort schon morgen)', () => {
  assert.equal(heuteBerlin(Date.parse('2026-11-29T22:59:00.000Z')), '2026-11-29');
  assert.equal(heuteBerlin(Date.parse('2026-11-29T23:00:00.000Z')), '2026-11-30');
  assert.equal(heuteBerlin(Date.parse('2026-06-30T22:00:00.000Z')), '2026-07-01');
  assert.match(heuteBerlin(), /^\d{4}-\d{2}-\d{2}$/);
});

// ---------------------------------------------------------------- Mitarbeiter-App (/api/ma-termine)
function maWelt(besuche) {
  return airtableAttrappe(async (a) => {
    if (a.tabelle === T.PERSONAL) return antwort(200, { records: a.formel.includes(TOKEN) ? [PERSONAL] : [] });
    if (a.tabelle === T.BESUCHE) return antwort(200, { records: besuche });
    return antwort(200, { records: [] });
  });
}
const abrufen = async (body) => {
  const res = antwortObjekt();
  await maTermine({ ...anfrage({ method: 'POST', token: TOKEN }), body }, res);
  assert.equal(res.statusCode, 200);
  return res.body;
};

test('Mitarbeiter-App: Planung ohne „Senden“ fehlt - nach „Senden“ ist der Einsatz da; alles andere wie bisher', async () => {
  const entwurfMorgen = einsatz(1, { Status: '' });
  const entwurfNaechsteWoche = einsatz(8, { Status: 'Anfrage' });
  const gesendet = einsatz(2, { Push_senden: 'Gesendet' });
  const geradeSenden = einsatz(3, { Push_senden: 'Senden' });
  const heuteOhne = einsatz(0);
  const gesternOhne = einsatz(-1, { Dauer_Ist: 3600, Erledigt_Am: '2026-11-28T10:00:00.000Z' });
  const vergangenOhne = einsatz(-20);
  const urlaub = { id: 'recFreigUrlaub001', fields: { Datum: tag(5), 'Abwesend/Urlaub': 'Urlaub', 'Tätigkeit': 'Urlaub', Status: 'Bestätigt', Pfleger: [MA], Pfleger_ID: [MA] } };
  const ohneDatum = { id: 'recFreigOhneDat01', fields: { 'Tätigkeit': 'Betreuung', Patient: [PAT], Pfleger_ID: [MA] } };
  const alle = [entwurfMorgen, entwurfNaechsteWoche, gesendet, geradeSenden, heuteOhne, gesternOhne, vergangenOhne, urlaub, ohneDatum];
  const erwartet = [gesendet, geradeSenden, heuteOhne, gesternOhne, vergangenOhne, urlaub, ohneDatum].map((r) => r.id);

  maWelt(alle);
  const format2 = await abrufen({ format: 2, neuigkeiten: true });
  assert.deepEqual(format2.termine.map((r) => r.id), erwartet);
  maWelt(alle);
  const zeitnachweis = await abrufen({}); // ältere Form (Array) für den Zeitnachweis
  assert.deepEqual(zeitnachweis.map((r) => r.id), erwartet);
  assert.ok(!JSON.stringify(format2).includes(entwurfMorgen.id) && !JSON.stringify(format2).includes(entwurfNaechsteWoche.id));

  // Büro klickt „Senden“: beim nächsten Abruf ist der Einsatz da
  maWelt([...alle.slice(1), { ...entwurfMorgen, fields: { ...entwurfMorgen.fields, Status: 'Bestätigt', Push_senden: 'Senden' } }]);
  assert.ok((await abrufen({ format: 2 })).termine.some((r) => r.id === entwurfMorgen.id));
});

// ---------------------------------------------------------------- Pushs (/api/push-event)
// Zustandsbehaftete Attrappe: PATCHs ändern den Datensatz, Lesen/Schreiben dauert (wie Airtable) etwas.
function pushWelt({ besuch, dokument, anfrage: terminanfrage, verzoegerung = 0 } = {}) {
  const daten = { [T.BESUCHE]: besuch && structuredClone(besuch), [T.DOKUMENTE]: dokument && structuredClone(dokument), [T.TERMINANFRAGEN]: terminanfrage && structuredClone(terminanfrage) };
  const log = { patches: [] };
  ablauf.length = 0;
  pushes.length = 0;
  airtableAttrappe(async (a) => {
    if (verzoegerung) await kurzWarten(verzoegerung);
    const id = a.url.pathname.split('/')[4];
    if (a.methode === 'PATCH') {
      const ziel = daten[a.tabelle];
      if (ziel && ziel.id === id) Object.assign(ziel.fields, a.body.fields);
      log.patches.push({ tabelle: a.tabelle, fields: a.body.fields });
      ablauf.push(`patch:${a.tabelle}:${Object.keys(a.body.fields).join(',')}`);
      return antwort(200, { id, fields: a.body.fields });
    }
    if (daten[a.tabelle] && id === daten[a.tabelle].id) return antwort(200, structuredClone(daten[a.tabelle]));
    if (a.tabelle === T.PERSONAL) return id ? (id === MA ? antwort(200, PERSONAL) : antwort(404, {})) : antwort(200, { records: [PERSONAL] });
    if (a.tabelle === T.PATIENTEN) return id ? (id === PAT ? antwort(200, PATIENT) : antwort(404, {})) : antwort(200, { records: [PATIENT] });
    return antwort(404, {});
  });
  return { daten, log };
}
const senden = async (type, recordId) => {
  const res = antwortObjekt();
  await pushEvent({ method: 'POST', headers: {}, body: { type, recordId } }, res);
  return res;
};
const ziele = () => pushes.map((p) => p.endpoint.split('/').pop()).sort();

test('Absage einer noch nicht freigegebenen Planung: kein Push, keine Sperre', async () => {
  const entwurf = einsatz(4, { Status: 'Abgesagt' });
  const w = pushWelt({ besuch: entwurf });
  const res = await senden('absage', entwurf.id);
  assert.equal(res.body.status, 'skipped');
  assert.equal(res.body.grund, 'Einsatz war noch nicht freigegeben');
  assert.deepEqual(pushes, []);
  assert.deepEqual(w.log.patches, [], 'keine Sperre gesetzt');
});

test('Absage nach der Freigabe, Absage heute und Absage eines Urlaubs: Push wie bisher', async () => {
  for (const [name, b] of [
    ['freigegeben', einsatz(4, { Status: 'Abgesagt', Push_senden: 'Gesendet' })],
    ['heute ohne Senden', einsatz(0, { Status: 'Abgesagt' })],
    ['vergangen', einsatz(-3, { Status: 'Abgesagt' })],
    ['Urlaub', { id: 'recFreigUrlaub002', fields: { Datum: tag(6), 'Abwesend/Urlaub': 'Urlaub', Status: 'Abgesagt', Pfleger: [MA] } }],
  ]) {
    pushWelt({ besuch: b });
    const res = await senden('absage', b.id);
    assert.equal(res.body.status, 'ok', name);
    assert.deepEqual(ziele(), ['ma'], name);
    assert.deepEqual(ablauf, ['patch:tblXJOSz4LaJCG10M:Push_Absage_MA_Am', 'push'], name);
  }
});

test('„Senden“: erst als „Gesendet“ markieren, dann Klient und Pflegekraft benachrichtigen', async () => {
  const b = einsatz(2, { Push_senden: 'Senden' });
  const w = pushWelt({ besuch: b });
  const res = await senden('besuch', b.id);
  assert.equal(res.body.status, 'ok');
  assert.deepEqual(ziele(), ['ma', 'pat']);
  assert.deepEqual(ablauf, ['patch:tblXJOSz4LaJCG10M:Push_senden', 'push', 'push']);
  assert.deepEqual(w.log.patches, [{ tabelle: T.BESUCHE, fields: { Push_senden: 'Gesendet' } }], 'genau ein Schreibzugriff');
  assert.equal(w.daten[T.BESUCHE].fields.Push_senden, 'Gesendet');
  // nochmal ausgelöst (selbstheilende Automation): nichts mehr
  const zweiter = await senden('besuch', b.id);
  assert.equal(zweiter.body.grund, 'Push nicht freigegeben');
  assert.equal(pushes.length, 2);
});

test('„Senden“ für mehrere Zeilen: parallele Automationsläufe schicken jede Meldung nur einmal', async () => {
  // So laufen die Automationen: Jede Zeile auf „Senden“ startet einen Lauf, jeder Lauf meldet ALLE
  // Zeilen mit „Senden“ - hier drei Läufe im Abstand von 60 ms, Airtable antwortet nach je 25 ms.
  const b = einsatz(2, { Push_senden: 'Senden' });
  const w = pushWelt({ besuch: b, verzoegerung: 25 });
  const ergebnisse = await Promise.all([0, 60, 120].map(async (start) => { await kurzWarten(start); return senden('besuch', b.id); }));
  assert.deepEqual(ergebnisse.map((r) => r.body.status).sort(), ['ok', 'skipped', 'skipped']);
  assert.deepEqual(ziele(), ['ma', 'pat'], 'je Empfänger genau ein Push');
  assert.equal(w.log.patches.length, 1);
});

test('„Senden“ ohne Klient (keine Abwesenheit): bleibt wie bisher unberührt; ohne Push-Abo: einmal „Gesendet“', async () => {
  const ohneKlient = { id: 'recFreigOhneKli01', fields: { Datum: tag(2), Status: 'Bestätigt', Pfleger: [MA], Push_senden: 'Senden' } };
  let w = pushWelt({ besuch: ohneKlient });
  assert.equal((await senden('besuch', ohneKlient.id)).body.grund, 'Kein Klient verknüpft');
  assert.deepEqual(w.log.patches, []);
  const ohneAbo = einsatz(2, { Push_senden: 'Senden', Pfleger: ['recMaFreigabe0404'] });
  const patientOhneAbo = { ...PATIENT, fields: { Name: 'Kurt Kunde' } };
  w = pushWelt({ besuch: ohneAbo });
  airtableAttrappe(async (a) => {
    const id = a.url.pathname.split('/')[4];
    if (a.methode === 'PATCH') { w.log.patches.push({ tabelle: a.tabelle, fields: a.body.fields }); return antwort(200, { id, fields: a.body.fields }); }
    if (a.tabelle === T.BESUCHE) return antwort(200, ohneAbo);
    if (a.tabelle === T.PATIENTEN) return antwort(200, patientOhneAbo);
    return antwort(404, {});
  });
  const res = await senden('besuch', ohneAbo.id);
  assert.equal(res.body.status, 'skipped');
  assert.deepEqual(w.log.patches, [{ tabelle: T.BESUCHE, fields: { Push_senden: 'Gesendet' } }]);
});

test('Dokument auf „Senden“: erst markieren, dann Push - auch parallel nur einmal', async () => {
  const dok = { id: 'recFreigDokument1', fields: { Typ: 'Rechnung', Patient: [PAT], Push_senden: 'Senden' } };
  const w = pushWelt({ dokument: dok, verzoegerung: 25 });
  const ergebnisse = await Promise.all([0, 60].map(async (start) => { await kurzWarten(start); return senden('dokument', dok.id); }));
  assert.deepEqual(ergebnisse.map((r) => r.body.status).sort(), ['ok', 'skipped']);
  assert.deepEqual(ziele(), ['pat']);
  assert.deepEqual(ablauf, ['patch:tblKoScXr5PeI8HKl:Push_senden', 'push']);
  assert.equal(w.daten[T.DOKUMENTE].fields.Push_senden, 'Gesendet');
});

test('Änderungswunsch eines Klienten zu noch nicht freigegebener Planung: kein Push an die Pflegekraft', async () => {
  const entwurf = einsatz(5);
  const anfrage1 = { id: 'recFreigAnfrage01', fields: { Art: 'Terminänderung', Betroffener_Termin: [entwurf.id] } };
  pushWelt({ besuch: entwurf, anfrage: anfrage1 });
  const res = await senden('terminanfrage', anfrage1.id);
  assert.equal(res.body.status, 'skipped');
  assert.match(res.body.grund, /noch nicht freigegeben/);
  assert.deepEqual(pushes, []);
  const freigegebenerEinsatz = einsatz(5, { Push_senden: 'Gesendet' });
  const anfrage2 = { id: 'recFreigAnfrage02', fields: { Art: 'Terminänderung', Betroffener_Termin: [freigegebenerEinsatz.id] } };
  pushWelt({ besuch: freigegebenerEinsatz, anfrage: anfrage2 });
  assert.equal((await senden('terminanfrage', anfrage2.id)).body.status, 'ok');
  assert.deepEqual(ziele(), ['ma']);
});
