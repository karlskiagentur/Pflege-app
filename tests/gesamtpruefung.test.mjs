// Funde der Gesamtprüfung vom 29.11.2026 (Prüfstand: echte App + echte Schnittstellen + nachgebaute Datenbank,
// beide Apps vollständig durchgespielt). Jeder Test hier hält einen Fund fest, damit er nicht zurückkommt.
// Alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import patientLogin, { kundenNrKandidaten } from '../api/patient-login.js';
import serviceSubmit from '../api/service-submit.js';
import updateTask from '../api/update-task.js';
import meldungSenden, { MELDUNG_TYPEN } from '../api/meldung-senden.js';
import { NICHT_MEHR_DA } from '../api/_lib.js';

const ladeTs = async (pfad) => {
  const quelle = readFileSync(new URL(pfad, import.meta.url), 'utf8');
  const js = ts.transpileModule(quelle, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
};
const A = await ladeTs('../src/anmeldung.ts');
const U = await ladeTs('../src/upload.ts');
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const PATIENTEN = 'tbl5uUUSgC9p10BHQ', PERSONAL = 'tbl3pMfhOLYPsQ5jF', BESUCHE = 'tblXJOSz4LaJCG10M', AUFGABEN = 'tbllNVrLFPfjRltL4', MELDUNGEN = 'tblnl3Zc4L1OLTNkH';

// ---------------------------------------------------------------- Anmeldung: verständliche Meldungen
test('Anmeldung: gesperrt, Störung und falsche Eingabe haben eigene Meldungen (vorher immer „Passwort ist falsch“)', () => {
  assert.equal(A.anmeldeFehlerText(401, 'Konto vorübergehend gesperrt', 'klient'), A.GESPERRT_TEXT);
  assert.equal(A.anmeldeFehlerText(401, 'Konto vorübergehend gesperrt', 'mitarbeiter'), A.GESPERRT_TEXT);
  assert.equal(A.anmeldeFehlerText(500, 'Interner Fehler. Bitte später erneut versuchen.', 'klient'), A.STOERUNG_TEXT);
  assert.equal(A.anmeldeFehlerText(503, 'Bitte kurz erneut versuchen', 'mitarbeiter'), A.STOERUNG_TEXT);
  assert.equal(A.anmeldeFehlerText(504, undefined, 'klient'), A.STOERUNG_TEXT);
  assert.match(A.anmeldeFehlerText(401, 'Login fehlgeschlagen', 'klient'), /^Kunden-Nr\. oder PIN stimmt nicht/);
  assert.match(A.anmeldeFehlerText(401, 'Login fehlgeschlagen', 'mitarbeiter'), /^Mitarbeiter-ID oder PIN stimmt nicht/);
  // beide Formulare nutzen sie; die alten Pauschaltexte sind weg
  assert.equal(app.includes("anmeldeFehlerText(res.status, data && data.message, 'klient')"), true);
  assert.equal(app.includes("anmeldeFehlerText(res.status, data && data.message, 'mitarbeiter')"), true);
  assert.equal(app.includes('Das eingegebene Passwort ist falsch'), false);
  assert.equal(app.includes('Name oder Code nicht korrekt'), false);
});

test('Anmeldung: Kunden-Nr ohne führende Nullen wird gefunden („L7“ = L00007)', async () => {
  assert.deepEqual(kundenNrKandidaten('L7'), ['L00007']);
  assert.deepEqual(kundenNrKandidaten('7'), ['L00007']);
  assert.deepEqual(kundenNrKandidaten('L00007'), ['L00007']);
  assert.deepEqual(kundenNrKandidaten('L0'), ['L00000']); // Testklient
  assert.deepEqual(kundenNrKandidaten('L123456'), ['L123456']); // längere Nummern unverändert
  assert.deepEqual(kundenNrKandidaten('X7'), []);
  const formeln = [];
  airtableAttrappe(async (a) => {
    if (a.tabelle === PATIENTEN && a.methode === 'GET') {
      formeln.push(a.formel);
      return antwort(200, { records: a.formel.includes("{Kunden_Nr}='L00007'") ? [{ id: 'recKlientLogin007', fields: { Kunden_Nr: 'L00007', Login_Code: 4242 } }] : [] });
    }
    if (a.tabelle === PATIENTEN && a.methode === 'PATCH') return antwort(200, { id: 'recKlientLogin007', fields: {} });
    return antwort(404, {});
  });
  const res = antwortObjekt();
  await patientLogin({ method: 'POST', headers: {}, body: { name: 'L7', code: '4242' } }, res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.patientId, 'recKlientLogin007');
  assert.match(formeln[0], /\{Kunden_Nr\}='L7'/); // exakte Eingabe bleibt Kandidat
});

// ---------------------------------------------------------------- Gelöschte Datensätze: 404 statt 500 + Alarm
const TOKEN = 'KlientToken_gesamtpruefung_abcdefghijklmnop';
const PAT = { id: 'recPatGesamt00001', fields: { Name: 'Erika Musterfrau', Session_Token: TOKEN } };
function geloeschteWelt() {
  const log = { schreib: 0 };
  airtableAttrappe(async (a) => {
    if (a.tabelle === PATIENTEN) return antwort(200, { records: a.formel.includes(TOKEN) ? [PAT] : [] });
    if (a.methode === 'GET') return antwort(404, { error: 'NOT_FOUND' });
    log.schreib += 1;
    return antwort(200, {});
  });
  return log;
}
test('Klient tippt auf einen inzwischen gelöschten Termin / eine gelöschte Aufgabe -> 404, nichts geschrieben', async () => {
  const fehler = console.error; const meldungen = []; console.error = (...x) => meldungen.push(x.join(' '));
  try {
    for (const typ of ['Termin_bestatigen', 'Terminverschiebung']) {
      const log = geloeschteWelt();
      const res = antwortObjekt();
      await serviceSubmit(anfrage({ method: 'POST', token: TOKEN, body: { typ, recordId: 'recGeloescht00001', nachricht: 'x' } }), res);
      assert.equal(res.statusCode, 404, typ);
      assert.equal(res.body.message, NICHT_MEHR_DA);
      assert.equal(log.schreib, 0);
    }
    const log = geloeschteWelt();
    const res = antwortObjekt();
    await updateTask(anfrage({ method: 'POST', token: TOKEN, body: { taskId: 'recGeloescht00002', done: true } }), res);
    assert.equal(res.statusCode, 404);
    assert.equal(log.schreib, 0);
    assert.equal(meldungen.filter((m) => /ALERT/.test(m)).length, 0, 'kein Alarm');
  } finally { console.error = fehler; }
  // Die App meldet es verständlich und lädt neu (Termin bestätigen, Termin ändern, Aufgabe)
  assert.equal(app.split("if (res.status === 409 || res.status === 404) {").length - 1, 2);
  assert.equal(app.split("'Diesen Termin gibt es nicht mehr. Die Ansicht wird aktualisiert.'").length - 1, 2);
  assert.equal(app.includes("alert('Diese Aufgabe gibt es nicht mehr. Die Ansicht wird aktualisiert.');"), true);
  void AUFGABEN; void BESUCHE;
});

// ---------------------------------------------------------------- Meldung: unbekannter Typ -> „Sonstiges“
test('Meldung mit unbekanntem Typ geht als „Sonstiges“ durch (vorher 500 + Alarm)', async () => {
  const MA = { id: 'recMaGesamt000001', fields: { Name: 'Testa P.', Aktiv: true, Session_Token: 'MaToken_gesamtpruefung_abcdefghijkl' } };
  const posts = [];
  airtableAttrappe(async (a) => {
    if (a.tabelle === PERSONAL) return antwort(200, { records: a.formel.includes(MA.fields.Session_Token) ? [MA] : [] });
    if (a.tabelle === MELDUNGEN && a.methode === 'POST') { posts.push(a.body.fields); return antwort(200, { id: 'recMeldungNeu0001' }); }
    return antwort(404, {});
  });
  for (const typ of ['Unbekannt', '', undefined, 'Planungsfehler']) {
    const res = antwortObjekt();
    await meldungSenden(anfrage({ method: 'POST', token: MA.fields.Session_Token, body: { typ, notiz: 'x' } }), res);
    assert.equal(res.statusCode, 200);
  }
  assert.deepEqual(posts.map((p) => p.Typ), ['Sonstiges', 'Sonstiges', 'Sonstiges', 'Planungsfehler']);
  assert.deepEqual(MELDUNG_TYPEN, ['Kunde nicht angetroffen', 'Planungsfehler', 'Einsatzprobleme', 'Sonstiges']);
});

// ---------------------------------------------------------------- Upload: alle Dateien, Fotos verkleinert
test('Upload: Fotos über 1,5 MB oder in anderen Formaten werden verkleinert, große PDFs abgefangen', () => {
  assert.equal(U.vorbereitung({ type: 'image/jpeg', size: 4_200_000 }), 'verkleinern'); // Handyfoto
  assert.equal(U.vorbereitung({ type: 'image/png', size: 900_000 }), 'direkt');
  assert.equal(U.vorbereitung({ type: 'image/heic', size: 900_000 }), 'verkleinern');
  assert.equal(U.vorbereitung({ type: 'application/pdf', size: 2_000_000 }), 'direkt');
  assert.equal(U.vorbereitung({ type: 'application/pdf', size: 3_500_000 }), 'zu_gross');
  assert.equal(U.vorbereitung({ type: '', size: 10 }), 'direkt');
  assert.equal(U.jpegName('IMG_1234.HEIC'), 'IMG_1234.jpg');
  assert.equal(U.jpegName('Rechnung.Foto.png'), 'Rechnung.Foto.jpg');
  assert.equal(U.jpegName(''), 'Foto.jpg');
  // 3 MB als Base64 (+33 %) bleiben unter der Vercel-Grenze von 4,5 MB je Anfrage
  assert.ok(Math.ceil(U.MAX_DATEI_BYTES / 3) * 4 + 1000 < 4.5 * 1024 * 1024);
  assert.match(U.ZU_GROSS_TEXT, /höchstens 3 MB/);
});

test('Upload: jede ausgewählte Datei wird gesendet (vorher nur die erste), Meldungen ohne Technik', () => {
  const teil = app.slice(app.indexOf('const submitData = async'), app.indexOf('const handleBannerClick'));
  assert.equal(teil.includes('selectedFiles[0]'), false);
  assert.match(teil, /for \(let i = 0; i < anzahl; i\+\+\) \{\s*const datei = await dateiVorbereiten\(selectedFiles\[i\]\);/);
  assert.match(teil, /res\.status === 413 \? ZU_GROSS_TEXT/);
  assert.match(teil, /\$\{i\} von \$\{anzahl\} Dateien wurden gesendet\./);
  assert.match(teil, /alert\(err instanceof UploadFehler \? err\.message : 'Fehler beim Absenden: ' \+ err\.message\);/);
});

// ---------------------------------------------------------------- Knöpfe zeigen keinen alten „Erfolgreich“-Stand
test('Nach einer Terminanfrage zeigt der Upload-Knopf „Absenden“, nicht „Erfolgreich!“', () => {
  const anfrageTeil = app.slice(app.indexOf('const handleNewTerminRequest'), app.indexOf('const submitData = async'));
  assert.equal(anfrageTeil.includes("setSentStatus('success')"), false);
  assert.equal(anfrageTeil.includes("setSentStatus('idle')"), true);
  assert.equal(app.includes("onClick={() => { setSentStatus('idle'); setActiveModal('upload'); }}"), true);
});

// ---------------------------------------------------------------- Urlaub (Klient): Bis nicht vor Von
test('Urlaub der Klienten: „Bis“ vor „Von“ lässt sich nicht senden', () => {
  assert.equal(app.includes('min={urlaubStart || undefined}'), true);
  assert.equal(app.includes('disabled={isSending || !urlaubStart || !urlaubEnde || urlaubEnde < urlaubStart}'), true);
  assert.equal(app.includes('„Bis wann“ liegt vor „Von wann“ – bitte das Datum prüfen.'), true);
});

// ---------------------------------------------------------------- 320 px (z. B. iPhone mit vergrößerter Anzeige)
test('Schmale Bildschirme: Kopfzeile der Mitarbeiter-App passt, Abmelden bleibt sichtbar', () => {
  assert.equal(app.includes('className="h-9 min-[375px]:h-11 w-auto shrink-0"'), true);
  assert.equal(app.includes('className="hidden min-[375px]:block text-xs font-bold italic truncate max-w-[7rem]"'), true);
  assert.equal(app.includes('<p className="font-black text-lg leading-tight break-words">'), true);
  // „ÄNDERUNGSWUNSCH DES PATIENTEN“ in der Liste „Demnächst“ ragte 2 px über den Rand
  assert.equal(app.includes('text-right max-w-[80px] leading-tight break-words hyphens-auto'), true);
});
