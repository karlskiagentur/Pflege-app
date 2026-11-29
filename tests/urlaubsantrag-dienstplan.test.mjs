// Skript der Airtable-Automation „Urlaubsantrag → Dienstplan“ (airtable/urlaubsantrag-dienstplan.js) gegen eine
// nachgebaute Airtable-Skriptumgebung (base, input, output). Wunsch Karl 29.11.2026: Feiertage sind kein
// Urlaubstag, Krankmeldungen kommen als „Krank“ in den Dienstplan. Alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const QUELLE = readFileSync(new URL('../airtable/urlaubsantrag-dienstplan.js', import.meta.url), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

const T = { antraege: 'tbltiTbieKAxp4pSQ', besuche: 'tblXJOSz4LaJCG10M', personal: 'tbl3pMfhOLYPsQ5jF' };
const A = { status: 'fldnWU2ly0Mjx4X4A', von: 'fld8fUNjcmMMGYKiJ', bis: 'fldWGqybNlIWqsq7A', name: 'fldI7FX7EX0ls8HZD',
  maId: 'fldBlIiOZsYoVsFlZ', rueckmeldung: 'fldabe8mHKckf9ts0', art: 'fld5lyDoJC2cOTpps' };
const B = { pfleger: 'fldasrpKuOJ7zciaL', ersatz: 'fldKqMWl516aH3Rrc', datum: 'fldKTHjR3FGXwVy5y', abw: 'fldkAQXj5N2z59kB1',
  taetigkeit: 'fld2c1atVRcffslDA', status: 'fldVcwxrTmzYU1ko2', patient: 'fldAkYHFbY07NzCMi', antrag: 'fld9coRuR8oK73awh' };
const P = { name: 'fld8SZxbFR0l5CpWt', aktiv: 'fldZMKSFJ73AkKtW6' };
const ALLE_ARTEN = ['Urlaub', 'Gleitzeit', 'Krank', 'Abwesend', 'Feiertag'];

const MA = 'recMaAbwesend0001', MA2 = 'recMaAbwesend0002', ANTRAG = 'recAntragTest0001', KLIENT = 'recKlientTest0001';
const sel = (name) => ({ name });

// Nachbau der Airtable-Skriptumgebung: Zellwerte wie im Skript (Auswahl { name }, Verknüpfung [{ id }]).
function welt({ antrag = {}, besuche = [], personal, arten = ALLE_ARTEN, mitArtFeld = true } = {}) {
  let nr = 0;
  const log = { neu: [], geaendert: [], geloescht: [] };
  const tabelle = (zeilen, { felder = null, auswahl = {} } = {}) => {
    const daten = new Map(zeilen.map((z) => [z.id, { ...z.fields }]));
    const satz = (id) => ({ id, getCellValue: (f) => { const k = typeof f === 'string' ? f : f.id; const v = daten.get(id)[k]; return v === undefined ? null : v; } });
    const pruefen = (fields) => {
      for (const [feld, erlaubt] of Object.entries(auswahl)) {
        if (feld in fields && fields[feld] && !erlaubt.includes(fields[feld].name)) {
          throw new Error(`Feld ${feld}: Auswahl „${fields[feld].name}“ gibt es nicht`);
        }
      }
    };
    return {
      daten,
      // wie table.fields der Skriptumgebung (nur bei Tabellen mit bekannter Feldliste)
      fields: (felder || []).map((id) => ({ id })),
      getField: (id) => {
        if (felder && !felder.includes(id)) throw new Error(`Kein Feld ${id}`);
        return { id, options: auswahl[id] ? { choices: auswahl[id].map((name) => ({ name })) } : null };
      },
      selectRecordAsync: async (id) => (daten.has(id) ? satz(id) : null),
      selectRecordsAsync: async () => ({ records: [...daten.keys()].map(satz) }),
      createRecordsAsync: async (liste) => {
        assert.ok(liste.length <= 50, 'höchstens 50 je Aufruf');
        return liste.map(({ fields }) => {
          pruefen(fields);
          nr += 1;
          const id = `recNeuerSatz${String(nr).padStart(5, '0')}`;
          daten.set(id, { ...fields });
          log.neu.push({ id, ...fields });
          return id;
        });
      },
      updateRecordsAsync: async (liste) => {
        assert.ok(liste.length <= 50, 'höchstens 50 je Aufruf');
        for (const { id, fields } of liste) {
          assert.ok(daten.has(id), `unbekannter Datensatz ${id}`);
          pruefen(fields);
          Object.assign(daten.get(id), fields);
          log.geaendert.push({ id, ...fields });
        }
      },
      updateRecordAsync: async (id, fields) => { Object.assign(daten.get(id), fields); },
      deleteRecordsAsync: async (ids) => { for (const id of ids) { daten.delete(id); log.geloescht.push(id); } },
    };
  };
  const antragFelder = [A.status, A.von, A.bis, A.name, A.maId, A.rueckmeldung, ...(mitArtFeld ? [A.art] : [])];
  const tabellen = {
    [T.antraege]: tabelle([{ id: ANTRAG, fields: antrag }], { felder: antragFelder }),
    [T.besuche]: tabelle(besuche, { auswahl: { [B.abw]: arten, [B.status]: ['Bestätigt', 'Abgesagt', 'Geplant', 'Anfrage'] } }),
    [T.personal]: tabelle(personal || [
      { id: MA, fields: { [P.name]: 'Erika M.', [P.aktiv]: true } },
      { id: MA2, fields: { [P.name]: 'Max M.', [P.aktiv]: true } },
    ]),
  };
  return { base: { getTable: (id) => tabellen[id] }, besuche: tabellen[T.besuche].daten, antraege: tabellen[T.antraege].daten, log };
}

async function lauf(w) {
  const ausgabe = {};
  await new AsyncFunction('input', 'base', 'output', QUELLE)(
    { config: () => ({ recordId: ANTRAG }) }, w.base, { set: (k, v) => { ausgabe[k] = v; } });
  const rueck = String(w.antraege.get(ANTRAG)[A.rueckmeldung] || '').replace(/ · Stand \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/, '');
  return { rueck, ergebnis: ausgabe.ergebnis ? JSON.parse(ausgabe.ergebnis) : null };
}

const antrag = (von, bis, status = 'Genehmigt', art = null, extra = {}) => ({
  [A.status]: sel(status), [A.von]: von, [A.bis]: bis, [A.name]: 'Erika M.', [A.maId]: MA, ...(art ? { [A.art]: sel(art) } : {}), ...extra,
});
let zeilenNr = 0;
const zeile = (datum, abw, felder = {}) => {
  zeilenNr += 1;
  return { id: `recZeile${String(zeilenNr).padStart(9, '0')}`, fields: {
    [B.pfleger]: [{ id: MA }], [B.datum]: datum, [B.abw]: abw ? sel(abw) : null, [B.taetigkeit]: abw || 'Betreuung',
    [B.status]: sel('Bestätigt'), ...felder,
  } };
};
// Dienstplan-Zeilen dieses Eintrags: Datum -> „Art · Tätigkeit · Status“
const plan = (w) => Object.fromEntries([...w.besuche.values()]
  .filter((f) => f[B.antrag] === ANTRAG)
  .map((f) => [f[B.datum], `${f[B.abw] && f[B.abw].name} · ${f[B.taetigkeit]} · ${f[B.status].name}`])
  .sort());

test('Urlaub über Weihnachten: Feiertage als „Feiertag“, kein Urlaubstag – zweiter Lauf ändert nichts', async () => {
  const w = welt({ antrag: antrag('2026-12-23', '2026-12-31', 'Genehmigt', 'Urlaub') });
  const { rueck } = await lauf(w);
  assert.deepEqual(plan(w), {
    '2026-12-23': 'Urlaub · Urlaub · Bestätigt', '2026-12-24': 'Urlaub · Urlaub · Bestätigt',
    '2026-12-25': 'Feiertag · 1. Weihnachtstag · Bestätigt', '2026-12-26': 'Feiertag · 2. Weihnachtstag · Bestätigt',
    '2026-12-27': 'Urlaub · Urlaub · Bestätigt', '2026-12-28': 'Urlaub · Urlaub · Bestätigt', '2026-12-29': 'Urlaub · Urlaub · Bestätigt',
    '2026-12-30': 'Urlaub · Urlaub · Bestätigt', '2026-12-31': 'Urlaub · Urlaub · Bestätigt',
  });
  assert.ok([...w.besuche.values()].every((f) => f[B.pfleger][0].id === MA && !f[B.patient]), 'Zeilen ohne Klient beim Mitarbeiter');
  assert.equal(rueck, 'Im Dienstplan: 7 Urlaubstage (23.12.–31.12.2026) · Feiertag, kein Urlaubstag: 25.12. 1. Weihnachtstag, 26.12. 2. Weihnachtstag');
  const vorher = w.log.neu.length;
  const zweiter = await lauf(w);
  assert.equal(w.log.neu.length, vorher, 'nichts doppelt');
  assert.equal(w.log.geaendert.length, 0);
  assert.equal(zweiter.rueck, rueck);
});

test('Ohne Art (ältere Einträge, Büro) gilt Urlaub; fehlt das Feld „Art“ ganz, ebenso', async () => {
  let w = welt({ antrag: antrag('2026-12-24', '2026-12-26') });
  assert.equal((await lauf(w)).rueck, 'Im Dienstplan: 1 Urlaubstag (24.12.–26.12.2026) · Feiertag, kein Urlaubstag: 25.12. 1. Weihnachtstag, 26.12. 2. Weihnachtstag');
  w = welt({ antrag: antrag('2026-12-24', '2026-12-24'), mitArtFeld: false });
  assert.equal((await lauf(w)).rueck, 'Im Dienstplan: 1 Urlaubstag (24.12.2026)');
  assert.deepEqual(plan(w), { '2026-12-24': 'Urlaub · Urlaub · Bestätigt' });
});

test('Krankmeldung: jeder Tag „Krank“ (auch Feiertage), Hinweis auf Einsätze – Vertretung klären', async () => {
  const einsatz = zeile('2026-12-28', null, { [B.patient]: [{ id: KLIENT }] });
  const vertretung = zeile('2026-12-29', null, { [B.patient]: [{ id: KLIENT }], [B.pfleger]: [{ id: MA2 }], [B.ersatz]: [{ id: MA }] });
  const abgesagt = zeile('2026-12-30', null, { [B.patient]: [{ id: KLIENT }], [B.status]: sel('Abgesagt') });
  const w = welt({ antrag: antrag('2026-12-24', '2026-12-30', 'Genehmigt', 'Krank'), besuche: [einsatz, vertretung, abgesagt] });
  const { rueck } = await lauf(w);
  assert.deepEqual(Object.values(plan(w)), Array(7).fill('Krank · Krank · Bestätigt'));
  assert.deepEqual(Object.keys(plan(w)), ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30']);
  assert.equal(rueck, 'Im Dienstplan: Krank, 7 Tage (24.12.–30.12.2026) · Achtung: Einsätze am 28.12., 29.12. – Vertretung klären');
  assert.equal(w.besuche.get(einsatz.id)[B.status].name, 'Bestätigt', 'Einsätze bleiben unangetastet');
});

test('Bestehender Urlaub mit Feiertag (Fronleichnam 2027): die Zeile wird zu „Feiertag“, nichts neu', async () => {
  const alt = ['2027-05-24', '2027-05-25', '2027-05-26', '2027-05-27', '2027-05-28']
    .map((d) => zeile(d, 'Urlaub', { [B.antrag]: ANTRAG }));
  const w = welt({ antrag: antrag('2027-05-24', '2027-05-28'), besuche: alt });
  const { rueck } = await lauf(w);
  assert.equal(w.log.neu.length, 0);
  assert.deepEqual(w.log.geaendert, [{ id: alt[3].id, [B.abw]: sel('Feiertag'), [B.taetigkeit]: 'Fronleichnam' }]);
  assert.equal(rueck, 'Im Dienstplan: 4 Urlaubstage (24.05.–28.05.2027) · Feiertag, kein Urlaubstag: 27.05. Fronleichnam');
});

test('Art geändert (Urlaub → Krank): die Zeilen werden umgestellt, nicht verdoppelt', async () => {
  const w = welt({ antrag: antrag('2026-12-24', '2026-12-26', 'Genehmigt', 'Urlaub') });
  await lauf(w);
  w.antraege.get(ANTRAG)[A.art] = sel('Krank');
  const { rueck } = await lauf(w);
  assert.deepEqual(plan(w), {
    '2026-12-24': 'Krank · Krank · Bestätigt', '2026-12-25': 'Krank · Krank · Bestätigt', '2026-12-26': 'Krank · Krank · Bestätigt',
  });
  assert.equal(rueck, 'Im Dienstplan: Krank, 3 Tage (24.12.–26.12.2026)');
  assert.equal(w.besuche.size, 3);
});

test('Abgelehnt: Zeilen auf „Abgesagt“ (archivieren statt löschen) – wieder genehmigt: wieder „Bestätigt“', async () => {
  const w = welt({ antrag: antrag('2026-12-24', '2026-12-26', 'Genehmigt', 'Krank') });
  await lauf(w);
  w.antraege.get(ANTRAG)[A.status] = sel('Abgelehnt');
  assert.equal((await lauf(w)).rueck, 'Nicht genehmigt – 3 Tage im Dienstplan auf „Abgesagt“ gesetzt');
  assert.deepEqual(Object.values(plan(w)), Array(3).fill('Krank · Krank · Abgesagt'));
  assert.equal(w.log.geloescht.length, 0);
  w.antraege.get(ANTRAG)[A.status] = sel('Genehmigt');
  const neuVorher = w.log.neu.length;
  await lauf(w);
  assert.deepEqual(Object.values(plan(w)), Array(3).fill('Krank · Krank · Bestätigt'));
  assert.equal(w.log.neu.length, neuVorher, 'keine neuen Zeilen');
  // verkürzt: der wegfallende Tag wird archiviert
  w.antraege.get(ANTRAG)[A.bis] = '2026-12-25';
  assert.equal((await lauf(w)).rueck, 'Im Dienstplan: Krank, 2 Tage (24.12.–25.12.2026)');
  assert.equal(plan(w)['2026-12-26'], 'Krank · Krank · Abgesagt');
});

test('Vom Büro eingetragene Zeile derselben Art wird übernommen; eine andere Abwesenheit am Tag wird nicht verdoppelt', async () => {
  const buero = zeile('2026-12-28', 'Urlaub');
  const krankImUrlaub = zeile('2026-12-29', 'Krank');
  const fremd = zeile('2026-12-30', 'Urlaub', { [B.antrag]: 'recAndererAntrag1' });
  const w = welt({ antrag: antrag('2026-12-28', '2026-12-31', 'Genehmigt', 'Urlaub'), besuche: [buero, krankImUrlaub, fremd] });
  const { rueck, ergebnis } = await lauf(w);
  assert.equal(w.besuche.get(buero.id)[B.antrag], ANTRAG, 'übernommen');
  assert.equal(w.besuche.get(krankImUrlaub.id)[B.abw].name, 'Krank', 'Büro-Eintrag unverändert');
  assert.deepEqual(w.log.neu.map((z) => z[B.datum]), ['2026-12-31'], 'nur der freie Tag ist neu');
  assert.equal(ergebnis.andererAntrag, 1);
  assert.equal(rueck, 'Im Dienstplan: 4 Urlaubstage (28.12.–31.12.2026) · Schon anders eingetragen: 29.12. – bitte prüfen');
});

test('Gibt es die Auswahl „Feiertag“ nicht: „Abwesend“ mit dem Feiertag als Grund – nie ein Fehler', async () => {
  const w = welt({ antrag: antrag('2026-12-24', '2026-12-26', 'Genehmigt', 'Urlaub'), arten: ['Urlaub', 'Gleitzeit', 'Krank', 'Abwesend'] });
  const { rueck } = await lauf(w);
  assert.deepEqual(plan(w), {
    '2026-12-24': 'Urlaub · Urlaub · Bestätigt',
    '2026-12-25': 'Abwesend · Feiertag (1. Weihnachtstag) · Bestätigt',
    '2026-12-26': 'Abwesend · Feiertag (2. Weihnachtstag) · Bestätigt',
  });
  assert.match(rueck, /^Im Dienstplan: 1 Urlaubstag /);
});

test('Unklare Angaben: nichts im Dienstplan ändern, nur Hinweis; Mitarbeiter über den Kurznamen', async () => {
  let w = welt({ antrag: antrag('2026-12-31', '2026-12-24') });
  assert.equal((await lauf(w)).rueck, 'Bis liegt vor Von – bitte prüfen. Nichts im Dienstplan geändert.');
  assert.equal(w.besuche.size, 0);
  w = welt({ antrag: antrag('2026-01-01', '2026-03-31') });
  assert.equal((await lauf(w)).rueck, 'Zeitraum länger als 62 Tage – bitte Von/Bis prüfen. Nichts im Dienstplan geändert.');
  w = welt({ antrag: antrag('', '', 'Genehmigt', 'Krank') });
  assert.equal((await lauf(w)).rueck, 'Von und Bis bitte eintragen – erst dann kommt „Krank“ in den Dienstplan.');
  w = welt({ antrag: antrag('2026-12-24', '2026-12-24', 'Genehmigt', 'Urlaub', { [A.maId]: '' }) });
  await lauf(w);
  assert.equal(w.antraege.get(ANTRAG)[A.maId], MA, 'Mitarbeiter_ID nachgetragen (dann sieht er den Eintrag in der App)');
  w = welt({ antrag: antrag('2026-12-24', '2026-12-24', 'Genehmigt', 'Urlaub', { [A.maId]: '', [A.name]: 'Niemand X.' }) });
  assert.match((await lauf(w)).rueck, /^Mitarbeiter nicht gefunden/);
  assert.equal(w.besuche.size, 0);
  w = welt({ antrag: antrag('2026-12-24', '2026-12-26', 'Beantragt', 'Krank') });
  assert.equal((await lauf(w)).rueck, '');
  assert.equal(w.besuche.size, 0, 'Beantragt/Gemeldet: noch nichts im Dienstplan');
});
