// Aufgaben in der Klienten-App: Der Klient darf eine Aufgabe nur ABHAKEN. Wieder öffnen („Offen“) kann sie nur der
// Pflegedienst in Airtable (Wunsch Karl, 15.12.2026 – vorher konnten beide Seiten in beide Richtungen stellen).
// Geprüft wird die Schnittstelle /api/update-task (Airtable ist eine Attrappe, alle Daten frei erfunden) und der
// Einbau in App.tsx. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import updateTask, { NUR_PFLEGEDIENST, STATUS_ERLEDIGT } from '../api/update-task.js';

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const PATIENTEN = 'tbl5uUUSgC9p10BHQ';
const AUFGABEN = 'tbllNVrLFPfjRltL4';
const TOKEN = 'KlientToken_aufgaben_abcdefghijklmnopqrstu';
const PAT = { id: 'recPatAufgabe0001', fields: { Name: 'Erika Musterfrau', Session_Token: TOKEN } };
const EIGENE_OFFEN = 'recAufgabeOffen01';
const EIGENE_ERLEDIGT = 'recAufgabeFertig1';
const FREMDE = 'recAufgabeFremd01';

// Welt mit zwei eigenen Aufgaben (eine offen, eine erledigt) und einer fremden. Zählt Lese- und Schreibzugriffe.
function welt() {
  const log = { lesen: 0, schreib: [] };
  airtableAttrappe(async (a) => {
    if (a.tabelle === PATIENTEN) return antwort(200, { records: a.formel.includes(TOKEN) ? [PAT] : [] });
    if (a.tabelle !== AUFGABEN) return antwort(404, { error: 'NOT_FOUND' });
    const id = a.url.pathname.split('/')[4];
    if (a.methode === 'GET') {
      log.lesen += 1;
      if (id === EIGENE_OFFEN) return antwort(200, { id, fields: { Aufgabentext: 'Leistungsnachweis unterschreiben', Status: 'Offen', PatientID_live: [PAT.id] } });
      if (id === EIGENE_ERLEDIGT) return antwort(200, { id, fields: { Aufgabentext: 'Versichertenkarte vorzeigen', Status: { id: 'selErledigt000001', name: 'Erledigt' }, PatientID_live: [PAT.id] } });
      if (id === FREMDE) return antwort(200, { id, fields: { Aufgabentext: 'Aufgabe von Hans', Status: 'Offen', PatientID_live: ['recPatAnderer0001'] } });
      return antwort(404, { error: 'NOT_FOUND' });
    }
    log.schreib.push({ id, methode: a.methode, body: a.body });
    return antwort(200, { id, fields: a.body && a.body.fields });
  });
  return log;
}
async function aufruf(body, token = TOKEN) {
  const res = antwortObjekt();
  await updateTask(anfrage({ method: 'POST', token, body }), res);
  return res;
}
async function ohneAlarm(fn) {
  const echt = console.error; const meldungen = [];
  console.error = (...x) => meldungen.push(x.join(' '));
  try { return { wert: await fn(), alarme: meldungen.filter((m) => /ALERT/.test(m)) }; } finally { console.error = echt; }
}

test('Abhaken: done=true setzt die eigene Aufgabe auf „Erledigt“ – genau ein Schreibzugriff', async () => {
  const log = welt();
  const res = await aufruf({ taskId: EIGENE_OFFEN, done: true });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'success');
  assert.deepEqual(log.schreib, [{ id: EIGENE_OFFEN, methode: 'PATCH', body: { fields: { Status: 'Erledigt' }, typecast: true } }]);
  assert.equal(STATUS_ERLEDIGT, 'Erledigt');
});

test('Wieder öffnen: done=false wird abgelehnt (403, verständliche Meldung) – nichts gelesen, nichts geschrieben', async () => {
  const log = welt();
  const lauf = await ohneAlarm(() => aufruf({ taskId: EIGENE_OFFEN, done: false }));
  assert.equal(lauf.wert.statusCode, 403);
  assert.equal(lauf.wert.body.message, NUR_PFLEGEDIENST);
  assert.equal(NUR_PFLEGEDIENST, 'Erledigte Aufgaben kann nur der Pflegedienst wieder öffnen.');
  assert.equal(log.lesen, 0, 'die Aufgabe wird gar nicht erst gelesen');
  assert.deepEqual(log.schreib, []);
  assert.equal(lauf.alarme.length, 0, 'kein Alarm – das ist kein technischer Fehler');
  // auch für die schon erledigte und für eine fremde Aufgabe: dieselbe Antwort, kein Zugriff auf Airtable
  for (const id of [EIGENE_ERLEDIGT, FREMDE, 'recGibtEsNicht001']) {
    const r = await aufruf({ taskId: id, done: false });
    assert.equal(r.statusCode, 403, id);
    assert.equal(r.body.message, NUR_PFLEGEDIENST, id);
  }
  assert.equal(log.lesen, 0);
  assert.deepEqual(log.schreib, []);
});

test('Nur ein echtes true zählt: fehlendes, textliches oder anderes „done“ -> 400, nichts geschrieben', async () => {
  const log = welt();
  for (const done of [undefined, null, 'true', 'false', 1, 0, 'Erledigt', {}, []]) {
    const r = await aufruf(done === undefined ? { taskId: EIGENE_OFFEN } : { taskId: EIGENE_OFFEN, done });
    assert.equal(r.statusCode, 400, JSON.stringify(done));
    assert.equal(r.body.message, 'Ungültige Angabe');
  }
  const leer = antwortObjekt();
  await updateTask({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: undefined, query: {} }, leer);
  assert.equal(leer.statusCode, 400);
  assert.equal(log.lesen, 0);
  assert.deepEqual(log.schreib, []);
});

test('Schon erledigt (zweimal getippt oder das Büro war schneller): 200, aber kein Schreibzugriff', async () => {
  const log = welt();
  const res = await aufruf({ taskId: EIGENE_ERLEDIGT, done: true });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, 'success');
  assert.equal(log.lesen, 1);
  assert.deepEqual(log.schreib, []);
});

test('Fremde Aufgabe abhaken -> 403 „Kein Zugriff“ (wie bisher), nichts geschrieben; ohne Token 401', async () => {
  const log = welt();
  const fremd = await aufruf({ taskId: FREMDE, done: true });
  assert.equal(fremd.statusCode, 403);
  assert.equal(fremd.body.message, 'Kein Zugriff');
  assert.deepEqual(log.schreib, []);
  const kaputt = await aufruf({ taskId: 'keine-id', done: true });
  assert.equal(kaputt.statusCode, 400);
  const ohne = await aufruf({ taskId: EIGENE_OFFEN, done: true }, null);
  assert.equal(ohne.statusCode, 401);
  assert.deepEqual(log.schreib, []);
});

test('Einbau in der App: erledigte Aufgaben sind keine Knöpfe mehr, offene werden nur abgehakt', () => {
  const start = app.indexOf('Aufgaben ({openTasksCount} offen)');
  const liste = app.slice(start, app.indexOf('Keine Aufgaben aktuell.', start));
  assert.ok(start > 0 && liste.length > 0);
  // erledigt: eine Zeile ohne Knopf; offen: Knopf, der nur abhakt
  assert.match(liste, /t\.done \? \(\s*\/\/[^\n]*\n\s*<div key=\{t\.id\} className="w-full flex items-center gap-3 text-left" aria-label=\{`\$\{t\.text\} – erledigt`\}>/);
  assert.match(liste, /<button key=\{t\.id\} type="button" onClick=\{\(\) => taskErledigen\(t\.id\)\}/);
  assert.equal(/onClick=\{\(\) => taskErledigen/.test(liste.slice(liste.indexOf('t.done ? ('), liste.indexOf(') : ('))), false, 'die erledigte Zeile hat keinen Klick');
  assert.equal(/toggleTask|done: !|!currentStatus/.test(app), false, 'kein Umschalten in beide Richtungen mehr');
  // die Funktion schickt immer done: true, überspringt schon erledigte, und nimmt bei einem Fehler den Haken zurück
  const von = app.indexOf('const taskErledigen = async (id: string) => {');
  const fn = app.slice(von, app.indexOf('const handleTerminConfirm', von));
  assert.ok(fn.includes("if (tasks.some(t => t.id === id && t.done)) return;"));
  assert.ok(fn.includes("body: JSON.stringify({ taskId: id, done: true, token: token })"));
  assert.ok(fn.includes("setTasks(prev => prev.map(t => t.id === id ? { ...t, done: true } : t));"));
  assert.ok(fn.includes("setTasks(prev => prev.map(t => t.id === id ? { ...t, done: false } : t));"));
  assert.ok(fn.includes("alert('Diese Aufgabe gibt es nicht mehr. Die Ansicht wird aktualisiert.');"));
  assert.equal((app.match(/\/api\/update-task/g) || []).length, 1);
});

test('Einbau in der App: „weitere anzeigen“ zeigt wirklich alle Aufgaben (vorher blieb es bei fünf)', () => {
  assert.ok(app.includes('tasks.slice(0, showAllTasks ? tasks.length : 5).map((t) =>'));
  assert.equal(/tasks\.slice\(0,\s*5\)/.test(app), false);
  assert.ok(app.includes('onClick={() => setShowAllTasks(!showAllTasks)}'));
});
