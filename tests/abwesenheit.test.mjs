// Reiter „Abwesenheit“ der Mitarbeiter-App (Wunsch Karl 29.11.2026, vorher „Urlaub“): Urlaub beantragen oder
// krank melden; Urlaubstage ohne gesetzliche Feiertage. Prüft src/abwesenheit.ts (mit dem TypeScript-Compiler
// übersetzt), die Endpunkte /api/urlaub-antrag und /api/urlaub-liste (Airtable-Attrappe) und den Einbau in
// App.tsx. Alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import urlaubAntrag, { ARTEN } from '../api/urlaub-antrag.js';
import urlaubListe from '../api/urlaub-liste.js';
import { tagPlus } from '../api/_feiertage.js';

const quelle = readFileSync(new URL('../src/abwesenheit.ts', import.meta.url), 'utf8');
let js = ts.transpileModule(quelle, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
js = js.replace("'../api/_feiertage'", JSON.stringify(new URL('../api/_feiertage.js', import.meta.url).href));
const W = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');

// ---------------------------------------------------------------- Texte und Prüfungen (src/abwesenheit.ts)
test('Status für die Pflegekraft: Krank heißt „Gemeldet“ / „Eingetragen“ / „Nicht eingetragen“', () => {
  assert.deepEqual([...W.ABWESENHEIT_ARTEN], ['Urlaub', 'Krank']);
  assert.deepEqual(ARTEN, ['Urlaub', 'Krank'], 'gleiche Arten wie der Server');
  for (const [art, status, text] of [
    ['Urlaub', 'Beantragt', 'Beantragt'], ['Urlaub', 'Genehmigt', 'Genehmigt'], ['Urlaub', 'Abgelehnt', 'Abgelehnt'],
    ['Krank', 'Beantragt', 'Gemeldet'], ['Krank', 'Genehmigt', 'Eingetragen'], ['Krank', 'Abgelehnt', 'Nicht eingetragen'],
    [undefined, undefined, 'Beantragt'], ['Krank', '', 'Gemeldet'], ['irgendwas', 'Genehmigt', 'Genehmigt'],
  ]) assert.equal(W.statusText(art, status), text, `${art}/${status}`);
  assert.equal(W.statusFarbe('Genehmigt'), 'gruen');
  assert.equal(W.statusFarbe('Abgelehnt'), 'rot');
  assert.equal(W.statusFarbe('Beantragt'), 'offen');
  assert.equal(W.artVon('Krank'), 'Krank');
  for (const v of ['Urlaub', '', null, undefined, 'krank', { name: 'Krank' }]) assert.equal(W.artVon(v), 'Urlaub', JSON.stringify(v));
});

test('Tage in der Liste: Urlaub ohne Feiertage (mit Hinweis), Krank jeder Tag', () => {
  assert.deepEqual(W.tageText('Urlaub', '2026-12-23', '2026-12-31'), { haupt: '7 Urlaubstage', zusatz: 'ohne Feiertage: 25.12., 26.12.' });
  assert.deepEqual(W.tageText('Urlaub', '2027-05-24', '2027-05-28'), { haupt: '4 Urlaubstage', zusatz: 'ohne Feiertag: 27.05.' });
  assert.deepEqual(W.tageText('Urlaub', '2026-12-28', '2026-12-28'), { haupt: '1 Urlaubstag', zusatz: '' });
  assert.deepEqual(W.tageText('Urlaub', '2026-12-25', '2026-12-25'), { haupt: '0 Urlaubstage', zusatz: 'ohne Feiertag: 25.12.' });
  assert.deepEqual(W.tageText('Krank', '2026-12-23', '2026-12-31'), { haupt: '9 Tage krank', zusatz: '' });
  assert.deepEqual(W.tageText('Krank', '2026-12-23', '2026-12-23'), { haupt: '1 Tag krank', zusatz: '' });
  assert.deepEqual(W.tageText(undefined, '2026-12-23', '2026-12-31').haupt, '7 Urlaubstage', 'ältere Einträge = Urlaub');
  assert.deepEqual(W.tageText('Urlaub', '', ''), { haupt: '', zusatz: '' });
});

test('Hinweis unter dem Formular und Prüfungen wie auf dem Server', () => {
  assert.equal(W.vorschauText('Urlaub', '2026-12-23', '2026-12-31'),
    'Das sind 7 Urlaubstage. 25.12. (1. Weihnachtstag) und 26.12. (2. Weihnachtstag) sind Feiertage und zählen nicht.');
  assert.equal(W.vorschauText('Urlaub', '2026-12-21', '2027-01-02'),
    'Das sind 10 Urlaubstage. 25.12. (1. Weihnachtstag), 26.12. (2. Weihnachtstag) und 01.01. (Neujahr) sind Feiertage und zählen nicht.');
  assert.equal(W.vorschauText('Urlaub', '2027-05-24', '2027-05-28'), 'Das sind 4 Urlaubstage. 27.05. (Fronleichnam) ist ein Feiertag und zählt nicht.');
  assert.equal(W.vorschauText('Urlaub', '2026-12-28', '2026-12-28'), 'Das ist 1 Urlaubstag.');
  assert.equal(W.vorschauText('Krank', '2026-12-01', '2026-12-03'), 'Krank für 3 Tage. Das Büro bekommt deine Meldung sofort.');
  assert.equal(W.vorschauText('Urlaub', '2026-12-31', '2026-12-23'), '');
  assert.equal(W.eingabeFehler('2026-12-31', '2026-12-23'), '„Bis“ liegt vor „Von“ – bitte die Daten prüfen.');
  assert.equal(W.eingabeFehler('2026-01-01', '2026-03-31'), 'Bitte höchstens 62 Tage auf einmal eintragen.');
  assert.equal(W.eingabeFehler('2026-12-23', '2026-12-31'), '');
  assert.equal(W.eingabeFehler('', '2026-12-31'), '', 'noch nicht ausgefüllt = kein Fehler');
  assert.equal(W.heuteLokal(new Date(2026, 10, 30, 23, 59)), '2026-11-30');
  assert.equal(W.heuteLokal(new Date(2027, 0, 1, 0, 0)), '2027-01-01');
});

// ---------------------------------------------------------------- Server (/api/urlaub-antrag, /api/urlaub-liste)
const TOKEN = 'MaToken_abwesenheit_abcdefghijklmnopqrstuvwxyz';
const MA = { id: 'recMaAbwesend0001', fields: { Name: 'Erika M.', Aktiv: true, Session_Token: TOKEN } };
const URLAUB = 'tbltiTbieKAxp4pSQ';
const heute = new Date().toISOString().slice(0, 10);
const tag = (n) => tagPlus(heute, n);

function server({ artFehlt = false, eintraege = [] } = {}) {
  const angelegt = [];
  const protokoll = airtableAttrappe(async (a) => {
    if (a.tabelle === 'tbl3pMfhOLYPsQ5jF') return antwort(200, { records: a.formel.includes(TOKEN) ? [MA] : [] });
    if (a.tabelle === URLAUB && a.methode === 'POST') {
      if (artFehlt && 'Art' in a.body.fields) return antwort(422, { error: { type: 'UNKNOWN_FIELD_NAME', message: 'Unknown field name: "Art"' } });
      angelegt.push(a.body.fields);
      return antwort(200, { id: 'recNeuerEintrag01', fields: a.body.fields });
    }
    if (a.tabelle === URLAUB) return antwort(200, { records: eintraege });
    return antwort(404, {});
  });
  return { angelegt, protokoll };
}
const senden = async (body, token = TOKEN) => {
  const res = antwortObjekt();
  await urlaubAntrag(anfrage({ method: 'POST', token, body }), res);
  return res;
};

test('Krank melden und Urlaub beantragen: Art, Name und ID kommen vom Server, Status „Beantragt“', async () => {
  const s = server();
  let res = await senden({ art: 'Krank', von: tag(0), bis: tag(2), notiz: 'AU folgt', mitarbeiterId: 'recFremderMa00001', Mitarbeiter: 'Max M.' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { status: 'success', id: 'recNeuerEintrag01' });
  res = await senden({ von: tag(30), bis: tag(39) });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(s.angelegt, [
    { Mitarbeiter: 'Erika M.', Mitarbeiter_ID: MA.id, Von: tag(0), Bis: tag(2), Status: 'Beantragt', Art: 'Krank', Notiz: 'AU folgt' },
    { Mitarbeiter: 'Erika M.', Mitarbeiter_ID: MA.id, Von: tag(30), Bis: tag(39), Status: 'Beantragt', Art: 'Urlaub' },
  ]);
});

test('Prüfungen: Art, Datum, „Bis vor Von“, höchstens 62 Tage, plausible Jahre – ohne Anmeldung nichts', async () => {
  const s = server();
  for (const [body, meldung] of [
    [{ art: 'Gleitzeit', von: tag(1), bis: tag(2) }, 'Art muss Urlaub oder Krank sein'],
    [{ art: 'Krank', von: '01.12.2026', bis: tag(2) }, 'von und bis müssen Datumsangaben sein (YYYY-MM-DD)'],
    [{ art: 'Krank', von: tag(3), bis: tag(1) }, '„Bis“ liegt vor „Von“ – bitte die Daten prüfen.'],
    [{ von: tag(1), bis: tag(63) }, 'Bitte höchstens 62 Tage auf einmal eintragen.'],
    [{ von: tag(1200), bis: tag(1201) }, 'Bitte das Datum prüfen (höchstens 1 Jahr zurück, 2 Jahre voraus).'],
    [{ art: 'Krank', von: tag(-400), bis: tag(-399) }, 'Bitte das Datum prüfen (höchstens 1 Jahr zurück, 2 Jahre voraus).'],
  ]) {
    const res = await senden(body);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
    assert.equal(res.body.message, meldung);
  }
  assert.equal((await senden({ art: 'Krank', von: tag(0), bis: tag(0) }, 'falsch')).statusCode, 401);
  assert.equal(s.angelegt.length, 0);
});

test('Fehlt das Feld „Art“ in Airtable: Urlaub geht wie früher durch, eine Krankmeldung wird nie zum Urlaub', async () => {
  const s = server({ artFehlt: true });
  const urlaub = await senden({ art: 'Urlaub', von: tag(10), bis: tag(12) });
  assert.equal(urlaub.statusCode, 200);
  assert.deepEqual(s.angelegt, [{ Mitarbeiter: 'Erika M.', Mitarbeiter_ID: MA.id, Von: tag(10), Bis: tag(12), Status: 'Beantragt' }]);
  const krank = await senden({ art: 'Krank', von: tag(0), bis: tag(1) });
  assert.equal(krank.statusCode, 503);
  assert.equal(krank.body.message, 'Krankmeldung gerade nicht möglich – bitte im Büro melden.');
  assert.equal(s.angelegt.length, 1, 'keine Krankmeldung als Urlaub angelegt');
});

test('Liste: Art je Eintrag (ältere ohne Art = Urlaub), neueste zuerst, nur eigene Einträge', async () => {
  const s = server({ eintraege: [
    { id: 'recEintragAlt0001', fields: { Von: '2026-10-26', Bis: '2026-10-30', Status: 'Genehmigt' } },
    { id: 'recEintragKrank01', fields: { Von: '2026-12-01', Bis: '2026-12-02', Status: 'Beantragt', Art: 'Krank', Notiz: 'AU folgt' } },
    { id: 'recEintragUrlaub1', fields: { Von: '2026-12-23', Bis: '2026-12-31', Art: 'Urlaub' } },
  ] });
  const res = antwortObjekt();
  await urlaubListe(anfrage({ method: 'POST', token: TOKEN }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, [
    { id: 'recEintragUrlaub1', art: 'Urlaub', von: '2026-12-23', bis: '2026-12-31', status: 'Beantragt', notiz: '' },
    { id: 'recEintragKrank01', art: 'Krank', von: '2026-12-01', bis: '2026-12-02', status: 'Beantragt', notiz: 'AU folgt' },
    { id: 'recEintragAlt0001', art: 'Urlaub', von: '2026-10-26', bis: '2026-10-30', status: 'Genehmigt', notiz: '' },
  ]);
  const abfrage = s.protokoll.aufrufe.find((a) => a.tabelle === URLAUB);
  assert.equal(abfrage.formel, `{Mitarbeiter_ID} = '${MA.id}'`, 'nur die Einträge des angemeldeten Mitarbeiters');
});

// ---------------------------------------------------------------- Einbau in App.tsx
test('App.tsx: Reiter heißt „Abwesenheit“, Formular mit Urlaub/Krank, sendet die Art, zeigt Feiertage', () => {
  assert.ok(app.includes("{ id: 'urlaub', icon: CalendarOff, label: 'Abwesenheit' }"), 'Reiterleiste');
  assert.ok(!app.includes("label: 'Urlaub' }, { id: 'lohn'"), 'alter Name in der Mitarbeiter-Leiste');
  const a = app.indexOf('{/* TAB: ABWESENHEIT');
  const e = app.indexOf('{/* TAB: ADRESSEN (Meine Klienten)');
  assert.ok(a > 0 && e > a);
  const reiter = app.slice(a, e);
  assert.ok(reiter.includes('<h2 className="text-3xl font-black text-[#3A3A3A]">Abwesenheit</h2>'));
  assert.ok(!reiter.includes('Urlaubsplanung'));
  assert.ok(reiter.includes('ABWESENHEIT_ARTEN.map((art) =>') && reiter.includes('onClick={() => waehleUrlaubArt(art)}'));
  assert.ok(reiter.includes("{urlaubArt === 'Krank' ? 'KRANK SEIT' : 'VON WANN'}"));
  assert.ok(reiter.includes("{urlaubArt === 'Krank' ? 'Krankmeldung senden' : 'Urlaub beantragen'}"));
  // Krank: Notiz ohne Diagnose (Gesundheitsdaten nur so weit nötig)
  assert.ok(reiter.includes("placeholder={urlaubArt === 'Krank' ? 'Notiz (optional) – bitte keine Diagnose' : 'Notiz (optional)'}"));
  assert.ok(reiter.includes('vorschauText(urlaubArt, urlaubVon, urlaubBis)') && reiter.includes('eingabeFehler(urlaubVon, urlaubBis)'));
  assert.ok(reiter.includes('const tage = tageText(art, u.von, u.bis);') && reiter.includes('{statusText(art, u.status)}'));
  assert.ok(app.includes('body: JSON.stringify({ art, von: urlaubVon, bis: urlaubBis, notiz: urlaubNotiz }),'));
  assert.ok(!/alert\('Fehler beim (Laden der Urlaubsanträge|Senden des Urlaubsantrags)/.test(app), 'Fehler stehen im Reiter, kein alert');
  // Abmelden verwirft auch das Formular (nächster Nutzer am Gerät sieht nichts)
  assert.ok(app.includes("setUrlaubVon(''); setUrlaubBis(''); setUrlaubNotiz(''); setUrlaubArt('Urlaub'); setUrlaubFehler('');\n    maLetzterAbrufRef.current = 0;"));
  // Klienten-App unverändert (eigener Reiter „Urlaub“ für Abwesenheiten des Klienten). Seit dem 14.12.2026 kann
  // rechts daneben der Reiter „News“ stehen (tests/news.test.mjs) – die Liste endet deshalb nicht mehr bei „Urlaub“.
  assert.ok(app.includes("{ id: 'urlaub', icon: Plane, label: 'Urlaub' },"));
});
