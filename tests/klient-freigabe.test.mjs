// Klienten-App: künftige Einsätze erst nach „Senden“ (api/_freigabe.js fuerKlientSichtbar). Vorgabe Karl
// (30.11.2026): „Korrigiere auch das Klienten das zu früh sehen. Das darf nicht sein!“ - bis dahin sah der Klient
// jeden Einsatz, sobald das Büro ihn im Dienstplan angelegt hatte. Gleiche Regel wie in der Mitarbeiter-App
// (tests/freigabe.test.mjs), ohne die Ausnahme für Urlaub/Abwesenheit.
// Airtable ist eine Attrappe; alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import { fuerKlientSichtbar, fuerMitarbeiterSichtbar, heuteBerlin } from '../api/_freigabe.js';
import { plusTage } from '../api/_lohn.js';
import { NICHT_MEHR_DA } from '../api/_lib.js';
import appData from '../api/app-data.js';
import serviceSubmit, { TERMIN_ABGESAGT } from '../api/service-submit.js';

const T = {
  PATIENTEN: 'tbl5uUUSgC9p10BHQ', BESUCHE: 'tblXJOSz4LaJCG10M', AUFGABEN: 'tbllNVrLFPfjRltL4',
  DOKUMENTE: 'tblKoScXr5PeI8HKl', KONTAKTE: 'tbl0rLFTYlqNwDigk', TERMINANFRAGEN: 'tblabkgCUxZmRzz6h',
};
const TOKEN = 'KlientToken_freigabe_abcdefghijklmnopqrstuvwxyz';
const PID = 'recPatKlFreigabe1';
// „Zuletzt aktiv“ frisch: kein Schreibzugriff beim Laden (hält die Attrappe einfach)
const patient = () => ({ id: PID, fields: { Name: 'Erika Musterfrau', Session_Token: TOKEN, Zuletzt_aktiv: new Date().toISOString() } });

// Termine relativ zu heute (deutsche Zeit), damit die Prüfungen an jedem Tag gelten
const HEUTE = heuteBerlin();
const tag = (n) => plusTage(HEUTE, n);
let nr = 0;
const einsatz = (n, felder = {}) => {
  nr += 1;
  const datum = tag(n);
  return { id: `recKlFreigabe${String(nr).padStart(4, '0')}`, createdTime: '2026-11-30T09:00:00.000Z', fields: {
    'Tätigkeit': 'Betreuung', Datum: datum, Von: '09:00', Bis: '10:00', Uhrzeit: new Date(`${datum}T09:00:00+01:00`).toISOString(),
    Status: 'Bestätigt', Patient: [PID], PatientID_live: [PID], Pfleger_Name: ['Testa P.'], ...felder,
  } };
};

// ---------------------------------------------------------------- Regel
test('Regel Klient: künftige Einsätze erst nach „Senden“; heute, vergangen, Ist-Zeit und ohne Datum immer', () => {
  const heute = '2026-11-30';
  const plan = { Datum: '2026-12-01', Patient: [PID], Status: 'Bestätigt' };
  assert.equal(fuerKlientSichtbar(plan, heute), false, 'Planung für morgen ohne Senden');
  for (const status of ['Geplant', 'Anfrage', 'Bestätigt', 'Abgesagt', 'Änderungswunsch', { name: 'Anfrage' }]) {
    assert.equal(fuerKlientSichtbar({ ...plan, Status: status }, heute), false, `Status ${JSON.stringify(status)} allein gibt nicht frei`);
  }
  for (const v of ['Senden', 'Gesendet', { name: 'Gesendet' }, ['Senden']]) {
    assert.equal(fuerKlientSichtbar({ ...plan, Push_senden: v }, heute), true, JSON.stringify(v));
  }
  assert.equal(fuerKlientSichtbar({ ...plan, Datum: '2027-06-01' }, heute), false, 'weit in der Zukunft');
  assert.equal(fuerKlientSichtbar({ ...plan, Datum: heute }, heute), true, 'heute: wie bei der Pflegekraft immer sichtbar');
  assert.equal(fuerKlientSichtbar({ ...plan, Datum: '2026-11-29' }, heute), true, 'gestern');
  assert.equal(fuerKlientSichtbar({ ...plan, Datum: '2026-10-01' }, heute), true, 'vergangene Besuche');
  assert.equal(fuerKlientSichtbar({ ...plan, Dauer_Ist: 3600 }, heute), true, 'Ist-Zeit erfasst');
  assert.equal(fuerKlientSichtbar({ ...plan, Erledigt_Am: '2026-11-30T10:00:00.000Z' }, heute), true);
  assert.equal(fuerKlientSichtbar({ ...plan, Dauer_Ist: 0 }, heute), false, '0:00 ist keine Ist-Zeit');
  assert.equal(fuerKlientSichtbar({ Patient: [PID] }, heute), true, 'ohne Datum: wie bisher');
  // Uhrzeit über Mitternacht: 23:30 Uhr heute ist heute, 00:30 Uhr ist morgen
  assert.equal(fuerKlientSichtbar({ Patient: [PID], Uhrzeit: '2026-11-30T22:30:00.000Z' }, heute), true);
  assert.equal(fuerKlientSichtbar({ Patient: [PID], Uhrzeit: '2026-11-30T23:30:00.000Z' }, heute), false);
  // unbrauchbares „heute“ oder kaputte Daten: wie bisher sichtbar, nie ein Fehler
  for (const h of [undefined, null, '', '30.11.2026', 'heute']) assert.equal(fuerKlientSichtbar(plan, h), true, String(h));
  for (const f of [null, undefined, 'x', 7]) assert.equal(fuerKlientSichtbar(f, heute), true);
});

test('Regel Klient: Urlaub/Abwesenheit gibt für den Klienten nichts frei (Unterschied zur Mitarbeiter-App)', () => {
  const heute = '2026-11-30';
  const urlaubsZeile = { Datum: '2026-12-21', 'Abwesend/Urlaub': 'Urlaub', Pfleger: ['recMaFreigabe0001'] };
  assert.equal(fuerMitarbeiterSichtbar(urlaubsZeile, heute), true, 'Pflegekraft sieht ihren Urlaub ohne „Senden“');
  assert.equal(fuerKlientSichtbar(urlaubsZeile, heute), false);
  const mitKlient = { Datum: '2026-12-01', Patient: [PID], 'Abwesend/Urlaub': 'Urlaub', Status: 'Geplant' };
  assert.equal(fuerKlientSichtbar(mitKlient, heute), false, 'versehentlich am Einsatz eingetragen: bleibt Planung');
  assert.equal(fuerKlientSichtbar({ ...mitKlient, Push_senden: 'Gesendet' }, heute), true);
});

// ---------------------------------------------------------------- /api/app-data
function welt(besuche) {
  return airtableAttrappe(async (a) => {
    if (a.tabelle === T.PATIENTEN && a.methode === 'GET') return antwort(200, { records: a.formel.includes(TOKEN) ? [patient()] : [] });
    if (a.methode !== 'GET') return antwort(500, { error: 'UNERWARTETER_SCHREIBZUGRIFF' });
    if (a.tabelle === T.BESUCHE) return antwort(200, { records: besuche });
    if ([T.AUFGABEN, T.DOKUMENTE, T.KONTAKTE].includes(a.tabelle)) return antwort(200, { records: [] });
    return antwort(404, { error: 'NOT_FOUND' });
  });
}

test('app-data: Planung ohne „Senden“ geht nicht an das Gerät des Klienten - freigegebene, heutige und vergangene schon', async () => {
  const e = {
    morgen: einsatz(1),
    spaeter: einsatz(30, { Status: 'Anfrage' }),
    urlaubAmEinsatz: einsatz(1, { 'Abwesend/Urlaub': 'Urlaub' }),
    abgesagtUngesendet: einsatz(2, { Status: 'Abgesagt' }),
    senden: einsatz(2, { Push_senden: 'Senden' }),
    gesendet: einsatz(3, { Push_senden: { name: 'Gesendet' }, Status: 'Abgesagt' }),
    anfrageGesendet: einsatz(4, { Push_senden: 'Gesendet', Status: 'Anfrage' }),
    heute: einsatz(0),
    gestern: einsatz(-1),
    erledigt: einsatz(-7, { Dauer_Ist: 3600, Erledigt_Am: '2026-11-23T10:00:00.000Z' }),
  };
  const protokoll = welt(Object.values(e));
  const res = antwortObjekt();
  await appData(anfrage({ token: TOKEN }), res);
  assert.equal(res.statusCode, 200);
  const ids = res.body.data.besuche.map((b) => b.id).sort();
  const erwartet = [e.senden, e.gesendet, e.anfrageGesendet, e.heute, e.gestern, e.erledigt].map((b) => b.id).sort();
  assert.deepEqual(ids, erwartet);
  for (const versteckt of [e.morgen, e.spaeter, e.urlaubAmEinsatz, e.abgesagtUngesendet]) {
    assert.equal(JSON.stringify(res.body).includes(versteckt.id), false, `${versteckt.id} darf nicht übertragen werden`);
  }
  // Interne Felder bleiben weg (die Freigabe-Spalte selbst geht nie an die App)
  for (const b of res.body.data.besuche) {
    assert.equal('Push_senden' in b.fields, false);
    assert.equal('Abwesend/Urlaub' in b.fields, false);
  }
  assert.equal(protokoll.aufrufe.filter((a) => a.methode !== 'GET').length, 0, 'Laden schreibt nichts');
});

test('app-data: nach „Senden“ ist der Termin beim nächsten Laden da', async () => {
  const plan = einsatz(5);
  welt([plan]);
  let res = antwortObjekt();
  await appData(anfrage({ token: TOKEN }), res);
  assert.deepEqual(res.body.data.besuche, []);
  welt([{ ...plan, fields: { ...plan.fields, Push_senden: 'Gesendet' } }]);
  res = antwortObjekt();
  await appData(anfrage({ token: TOKEN }), res);
  assert.deepEqual(res.body.data.besuche.map((b) => b.id), [plan.id]);
  assert.equal(res.body.data.besuche[0].fields['Tätigkeit'], 'Betreuung');
});

// ---------------------------------------------------------------- /api/service-submit („Termin ok“ / „Termin ändern“)
function server(besuch) {
  const log = { patches: [], posts: [] };
  airtableAttrappe(async (a) => {
    if (a.tabelle === T.PATIENTEN) return antwort(200, { records: a.formel.includes(TOKEN) ? [patient()] : [] });
    if (a.tabelle === T.BESUCHE && a.methode === 'GET') return antwort(200, besuch);
    if (a.tabelle === T.BESUCHE && a.methode === 'PATCH') { log.patches.push(a.body.fields); return antwort(200, { id: besuch.id, fields: a.body.fields }); }
    if (a.tabelle === T.TERMINANFRAGEN && a.methode === 'POST') { log.posts.push(a.body.fields); return antwort(200, { id: 'recAnfrageNeu0001' }); }
    return antwort(404, {});
  });
  return log;
}
async function senden(besuch, typ) {
  const res = antwortObjekt();
  await serviceSubmit(anfrage({ method: 'POST', token: TOKEN, body: { typ, recordId: besuch.id, nachricht: 'Lieber am Nachmittag' } }), res);
  return res;
}

test('Termin ok / Termin ändern zu Planung ohne „Senden“: 404 wie ein gelöschter Termin, nichts geschrieben, kein Alarm', async () => {
  const fehler = console.error; const meldungen = []; console.error = (...x) => meldungen.push(x.join(' '));
  try {
    for (const felder of [{}, { Status: 'Anfrage' }, { Status: 'Abgesagt' }]) {
      for (const typ of ['Termin_bestatigen', 'Terminverschiebung']) {
        const plan = einsatz(2, felder);
        const log = server(plan);
        const res = await senden(plan, typ);
        assert.equal(res.statusCode, 404, `${typ} ${JSON.stringify(felder)}`);
        assert.deepEqual(res.body, { status: 'error', message: NICHT_MEHR_DA });
        assert.deepEqual(log.patches, [], 'kein Schreibzugriff auf den Termin');
        assert.deepEqual(log.posts, [], 'kein Eintrag in „Terminanfragen“');
      }
    }
    assert.equal(meldungen.filter((m) => /ALERT/.test(m)).length, 0, 'kein Alarm');
  } finally { console.error = fehler; }
});

test('Termin ok / Termin ändern: freigegebene und heutige Termine wie bisher; abgesagte freigegebene 409', async () => {
  for (const b of [einsatz(2, { Push_senden: 'Gesendet', Status: 'Anfrage' }), einsatz(0, { Status: 'Anfrage' })]) {
    let log = server(b);
    let res = await senden(b, 'Termin_bestatigen');
    assert.equal(res.statusCode, 200, b.fields.Datum);
    assert.deepEqual(log.patches, [{ Status: 'Bestätigt' }]);
    log = server(b);
    res = await senden(b, 'Terminverschiebung');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(log.patches, [{ Status: 'Änderungswunsch', Notiz_Patient: 'Lieber am Nachmittag' }]);
    assert.equal(log.posts.length, 1);
  }
  const abgesagt = einsatz(2, { Push_senden: 'Gesendet', Status: 'Abgesagt' });
  const log = server(abgesagt);
  const res = await senden(abgesagt, 'Termin_bestatigen');
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, { status: 'error', message: TERMIN_ABGESAGT });
  assert.deepEqual(log.patches, []);
  // fremder Termin bleibt 403 (IDOR-Schutz vor der Freigabe-Prüfung)
  const fremd = einsatz(2, { PatientID_live: ['recFremderPat0001'] });
  const log2 = server(fremd);
  const res2 = await senden(fremd, 'Termin_bestatigen');
  assert.equal(res2.statusCode, 403);
  assert.deepEqual(log2.patches, []);
});
