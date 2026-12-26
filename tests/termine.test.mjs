// Besuchs-Planer der Klienten-App (Meldung der Geschäftsleitung 29.11.2026): Eine Terminanfrage des Büros
// (Status „Anfrage“) lässt sich annehmen oder ändern; abgesagte Termine zeigen keine Knöpfe und lassen sich
// auch über den Server nicht wieder bestätigen. Prüft src/termine.ts (mit dem TypeScript-Compiler übersetzt),
// den Einbau in App.tsx und /api/service-submit (Airtable-Attrappe). Alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import serviceSubmit, { TERMIN_ABGESAGT } from '../api/service-submit.js';

const quelle = readFileSync(new URL('../src/termine.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(quelle, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const T = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');

// So legt die App einen Termin ab (Felder direkt am Objekt, Werte schon ausgepackt).
const termin = (felder = {}) => ({ id: 'recTerminTest0001', Tätigkeit: 'Grundpflege', Uhrzeit: '2026-12-01T08:00:00.000Z', Status: 'Geplant', ...felder });
const HEUTE = new Date('2026-11-29T00:00:00');

// ---------------------------------------------------------------- Karte eines Termins (src/termine.ts)
test('Anfrage des Büros: Knöpfe „Termin ok“ / „Termin ändern“ (vorher „Warten auf Rückmeldung“ ohne Knöpfe)', () => {
  assert.equal(T.terminKarte(termin({ Status: 'Anfrage' })), 'antworten');
  assert.equal(T.anfrageVomBuero(termin({ Status: 'Anfrage' })), true);
  // auch mit einer Notiz des Büros und als Airtable-Datensatz (Werte unter fields, Auswahl als { name })
  assert.equal(T.terminKarte(termin({ Status: 'Anfrage', Notiz_Patient: 'Bitte Haustür offen lassen' })), 'antworten');
  assert.equal(T.terminKarte({ id: 'recTerminTest0002', fields: { Uhrzeit: '2026-12-01T08:00:00.000Z', Status: { name: 'Anfrage' } } }), 'antworten');
  assert.equal(T.terminKarte({ id: 'recTerminTest0003', fields: { Uhrzeit: ['2026-12-01T08:00:00.000Z'], Status: ['Anfrage'] } }), 'antworten');
  // wie bisher: Geplant / ohne Status -> Knöpfe
  assert.equal(T.terminKarte(termin()), 'antworten');
  assert.equal(T.terminKarte(termin({ Status: '' })), 'antworten');
  assert.equal(T.anfrageVomBuero(termin()), false, 'Hinweis „Der Pflegedienst fragt …“ nur bei einer Anfrage');
});

test('Alter Wunschtermin des Klienten („Anfrage“ ohne Uhrzeit, „Terminanfrage App“, „Wunschtermin:“) wartet weiter aufs Büro', () => {
  for (const alt of [
    termin({ Status: 'Anfrage', Uhrzeit: '' }),
    termin({ Status: 'Anfrage', Uhrzeit: undefined }),
    termin({ Status: 'Anfrage', Tätigkeit: 'Terminanfrage App' }),
    termin({ Status: 'Anfrage', Notiz_Patient: 'Wunschtermin: 03.12.2026 um 10:00 Uhr\nGrund: Arzt' }),
  ]) {
    assert.equal(T.eigenerWunschtermin(alt), true, JSON.stringify(alt));
    assert.equal(T.anfrageVomBuero(alt), false);
    assert.equal(T.terminKarte(alt), 'wartet');
  }
  // dieselben Merkmale ohne Status „Anfrage“ sind kein Wunschtermin
  assert.equal(T.eigenerWunschtermin(termin({ Tätigkeit: 'Terminanfrage App' })), false);
  assert.equal(T.eigenerWunschtermin(termin({ Status: 'Bestätigt', Uhrzeit: '' })), false);
});

test('Bestätigt, Änderungswunsch, gerade getippt und abgesagt', () => {
  assert.equal(T.terminKarte(termin({ Status: 'Bestätigt' })), 'angenommen');
  assert.equal(T.terminKarte(termin({ Status: 'Änderungswunsch' })), 'wartet');
  assert.equal(T.terminKarte(termin({ Status: 'Anfrage' }), { bestaetigt: true }), 'angenommen', 'eben „Termin ok“ getippt');
  assert.equal(T.terminKarte(termin({ Status: 'Anfrage' }), { geaendert: true }), 'wartet', 'eben „Termin ändern“ gesendet');
  // Abgesagt: nie Knöpfe - auch nicht, wenn gerade „Termin ok“ getippt wurde (Absage kam dazwischen)
  assert.equal(T.terminKarte(termin({ Status: 'Abgesagt' })), 'abgesagt');
  assert.equal(T.terminKarte(termin({ Status: 'Abgesagt' }), { bestaetigt: true, geaendert: true }), 'abgesagt');
  assert.equal(T.terminKarte({ fields: { Status: { name: 'Abgesagt' } } }), 'abgesagt');
  assert.equal(T.terminKarte(null), 'antworten', 'ohne Daten nie ein Fehler');
});

test('Anstehend oder vergangen: Anfrage des Büros nach Datum, Wartendes immer oben', () => {
  const morgen = termin({ Status: 'Anfrage', Uhrzeit: '2026-11-30T08:00:00.000Z' });
  const gestern = termin({ Status: 'Anfrage', Uhrzeit: '2026-11-28T08:00:00.000Z' });
  assert.deepEqual([T.terminAnstehend(morgen, HEUTE), T.terminVergangen(morgen, HEUTE)], [true, false]);
  assert.deepEqual([T.terminAnstehend(gestern, HEUTE), T.terminVergangen(gestern, HEUTE)], [false, true],
    'vorher stand eine alte Anfrage für immer oben');
  // heute 0:00 Uhr zählt noch als anstehend
  assert.equal(T.terminAnstehend(termin({ Uhrzeit: HEUTE.toISOString() }), HEUTE), true);
  // Wartendes immer oben, auch mit vergangenem Datum; alter Wunschtermin ohne Uhrzeit ebenso
  const aenderung = termin({ Status: 'Änderungswunsch', Uhrzeit: '2026-11-20T08:00:00.000Z' });
  assert.deepEqual([T.terminAnstehend(aenderung, HEUTE), T.terminVergangen(aenderung, HEUTE)], [true, false]);
  const wunsch = termin({ Status: 'Anfrage', Uhrzeit: '' });
  assert.deepEqual([T.terminAnstehend(wunsch, HEUTE), T.terminVergangen(wunsch, HEUTE)], [true, false]);
  // ohne (gültige) Uhrzeit und nicht wartend: weder noch (wie bisher)
  for (const t of [termin({ Uhrzeit: '' }), termin({ Uhrzeit: 'kein Datum' })]) {
    assert.deepEqual([T.terminAnstehend(t, HEUTE), T.terminVergangen(t, HEUTE)], [false, false]);
  }
});

// ---------------------------------------------------------------- Einbau in App.tsx
test('App.tsx: Planer nutzt src/termine.ts – Knöpfe bei Anfrage, Hinweis „abgesagt“, 409 verständlich', () => {
  assert.ok(app.includes("import { terminKarte, terminAnstehend, terminVergangen, anfrageVomBuero, textVomBuero, ueberholteAntworten } from './termine';"));
  assert.ok(app.includes('const upcomingBesuche = besuche.filter((b) => terminAnstehend(b, today));'));
  assert.ok(app.includes('const pastBesuche = besuche.filter((b) => terminVergangen(b, today));'));
  const a = app.indexOf('const renderPlaner = () => (');
  const e = app.indexOf('const renderHochladen = () => {');
  assert.ok(a > 0 && e > a);
  const planer = app.slice(a, e);
  assert.ok(planer.includes('const karte = terminKarte(b, { bestaetigt: confirmedTermine.includes(b.id), geaendert: pendingChanges.includes(b.id) });'));
  assert.ok(planer.includes("{karte === 'abgesagt' ? (") && planer.includes('Termin abgesagt</div>'));
  assert.ok(planer.includes(") : karte === 'angenommen' ? (") && planer.includes(") : karte === 'wartet' ? ("));
  assert.ok(planer.includes('{anfrageVomBuero(b) && (') && planer.includes('Der Pflegedienst fragt: Passt Ihnen dieser Termin?'));
  assert.ok(planer.includes('>Termin ok</button>') && planer.includes('>Termin ändern</button>'));
  // die alte Regel („Anfrage“ = warten, ohne Knöpfe) ist weg
  assert.ok(!planer.includes("getValue(b, 'Status') === \"Anfrage\""));
  assert.ok(!app.includes("if (status === 'Anfrage' || status === 'Änderungswunsch') return true;"));
  // 409 vom Server: verständlicher Hinweis statt technischer Fehlermeldung
  assert.equal(app.split("alert(res.status === 409 ? 'Dieser Termin wurde inzwischen abgesagt.'").length - 1, 2, 'Bestätigen und Ändern');
});

// ---------------------------------------------------------------- /api/service-submit
const TOKEN = 'KlientToken_termine_abcdefghijklmnopqrstuvwxyz';
const PAT = { id: 'recPatTermine0001', fields: { Name: 'Erika Musterfrau', Session_Token: TOKEN } };
const BESUCHE = 'tblXJOSz4LaJCG10M', PATIENTEN = 'tbl5uUUSgC9p10BHQ', TERMINANFRAGEN = 'tblabkgCUxZmRzz6h';

function server(besuch) {
  const log = { patches: [], posts: [] };
  log.protokoll = airtableAttrappe(async (a) => {
    if (a.tabelle === PATIENTEN) return antwort(200, { records: a.formel.includes(TOKEN) ? [PAT] : [] });
    if (a.tabelle === BESUCHE && a.methode === 'GET') return antwort(200, besuch);
    if (a.tabelle === BESUCHE && a.methode === 'PATCH') { log.patches.push(a.body.fields); return antwort(200, { id: besuch.id, fields: a.body.fields }); }
    if (a.tabelle === TERMINANFRAGEN && a.methode === 'POST') { log.posts.push(a.body.fields); return antwort(200, { id: 'recAnfrageNeu0001' }); }
    return antwort(404, {});
  });
  return log;
}
// Vom Büro freigegeben („Gesendet“): Nur solche künftigen Termine sieht der Klient und kann darauf antworten
// (api/_freigabe.js, tests/klient-freigabe.test.mjs).
const besuch = (felder) => ({ id: 'recBesuchTermin01', fields: { 'Tätigkeit': 'Grundpflege', Datum: '2026-12-01', PatientID_live: [PAT.id], Push_senden: 'Gesendet', ...felder } });
async function senden(body) {
  const res = antwortObjekt();
  await serviceSubmit(anfrage({ method: 'POST', token: TOKEN, body: { recordId: 'recBesuchTermin01', ...body } }), res);
  return res;
}

test('Server: Anfrage des Büros bestätigen -> „Bestätigt“; ändern -> „Änderungswunsch“ + Eintrag in „Terminanfragen“', async () => {
  let s = server(besuch({ Status: 'Anfrage' }));
  let res = await senden({ typ: 'Termin_bestatigen' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(s.patches, [{ Status: 'Bestätigt' }]);
  s = server(besuch({ Status: 'Anfrage' }));
  res = await senden({ typ: 'Terminverschiebung', nachricht: 'Verschiebung gewünscht von 01.12.2026 auf 02.12.2026' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(s.patches, [{ Status: 'Änderungswunsch', Notiz_Patient: 'Verschiebung gewünscht von 01.12.2026 auf 02.12.2026' }]);
  assert.equal(s.posts.length, 1);
  assert.equal(s.posts[0].Art, 'Terminänderung');
});

test('Server: abgesagten Termin weder bestätigen noch verschieben (409, nichts geschrieben)', async () => {
  for (const status of ['Abgesagt', { name: 'Abgesagt' }]) {
    for (const typ of ['Termin_bestatigen', 'Terminverschiebung']) {
      const s = server(besuch({ Status: status }));
      const res = await senden({ typ, nachricht: 'Verschiebung gewünscht' });
      assert.equal(res.statusCode, 409, typ);
      assert.deepEqual(res.body, { status: 'error', message: TERMIN_ABGESAGT });
      assert.deepEqual(s.patches, [], 'kein Schreibzugriff auf den Termin');
      assert.deepEqual(s.posts, [], 'kein Eintrag in „Terminanfragen“');
    }
  }
  assert.equal(TERMIN_ABGESAGT, 'Dieser Termin wurde abgesagt.');
  // fremder Termin bleibt 403 (IDOR-Schutz unverändert)
  const s = server(besuch({ Status: 'Anfrage', PatientID_live: ['recFremderPat0001'] }));
  const res = await senden({ typ: 'Termin_bestatigen' });
  assert.equal(res.statusCode, 403);
  assert.deepEqual(s.patches, []);
});
