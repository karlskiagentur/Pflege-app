// Der Vermerk „Digitale Rechnungen deaktivieren“ im Reiter „Upload“ der Klienten-App ist weg (Wunsch Karl, 15.12.2026:
// die digitale Rechnung ist mit den Klienten geklärt). Mit ihm der Dialog „Wirklich deaktivieren?“ und der Aufruf
// „Widerruf“ an den Server. Der Server nimmt den Widerruf übergangsweise weiter an – ein Gerät mit der alten
// App-Fassung läuft sonst in einen Fehler, bis es die neue Fassung geladen hat. Alle Daten frei erfunden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { airtableAttrappe, antwort, antwortObjekt, anfrage } from './_hilfen.mjs';
import serviceSubmit from '../api/service-submit.js';

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const PATIENTEN = 'tbl5uUUSgC9p10BHQ';
const TOKEN = 'KlientToken_rechnung_abcdefghijklmnopqrst';
const PAT = { id: 'recPatRechnung0001', fields: { Name: 'Erika Musterfrau', Session_Token: TOKEN } };

test('Klienten-App: kein Vermerk „Digitale Rechnungen deaktivieren“, kein Dialog, kein Widerruf-Aufruf mehr', () => {
  assert.equal(app.includes('Digitale Rechnungen deaktivieren'), false, 'der rote Vermerk unter den Dokumenten');
  assert.equal(app.includes('Digitale Rechnungen aktivieren'), false);
  assert.equal(app.includes("'revoke-consent'"), false, 'der Dialog „Wirklich deaktivieren?“ und sein Knopf');
  assert.equal(app.includes('Wirklich deaktivieren?'), false);
  assert.equal(app.includes('Ja, widerrufen'), false);
  assert.equal(app.includes('handleRevokeConsent'), false);
  assert.equal(app.includes('Widerruf_Digitale_Rechnung'), false, 'die App schickt keinen Widerruf mehr');
  assert.equal(app.includes('Sie erhalten Rechnungen zukünftig per Post'), false);
  // der Reiter „Upload“ endet mit dem Knopf „So funktioniert's“ (und dem stillgelegten KI-Block) – ohne Trennlinie und Vermerk darunter
  const upload = app.slice(app.indexOf('const renderHochladen = () => {'), app.indexOf('const renderUrlaub = () => ('));
  assert.ok(upload.includes("So funktioniert's"));
  assert.equal(/border-t border-gray-100 pt-6/.test(upload), false, 'die Trennlinie über dem Vermerk ist mit weg');
  // die übrigen Dialoge gibt es weiter
  for (const dialog of ["'folder'", "'upload'", "'video'", "'ki-telefon'", "'new-appointment'", "'lohn-choice'", "'sign'"]) {
    assert.ok(app.includes(`activeModal === ${dialog}`), dialog);
  }
});

test('Server: Widerruf aus einer alten App-Fassung wird übergangsweise weiter angenommen (kein Fehler auf dem Gerät)', async () => {
  const schreib = [];
  airtableAttrappe(async (a) => {
    if (a.tabelle !== PATIENTEN) return antwort(404, { error: 'NOT_FOUND' });
    if (a.methode === 'GET') return antwort(200, { records: a.formel.includes(TOKEN) ? [PAT] : [] });
    schreib.push({ id: a.url.pathname.split('/')[4], methode: a.methode, body: a.body });
    return antwort(200, { id: PAT.id, fields: a.body && a.body.fields });
  });
  const res = antwortObjekt();
  await serviceSubmit(anfrage({ method: 'POST', token: TOKEN, body: { typ: 'Widerruf_Digitale_Rechnung', nachricht: 'Der Patient hat die Einwilligung für digitale Rechnungen widerrufen.' } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'success');
  assert.equal(schreib.length, 1);
  assert.equal(schreib[0].id, PAT.id, 'nur der eigene Datensatz');
  assert.equal(schreib[0].methode, 'PATCH');
  assert.match(String(schreib[0].body.fields.Digitale_Rechnung_Widerrufen_Am), /^\d{4}-\d{2}-\d{2}$/);
});
