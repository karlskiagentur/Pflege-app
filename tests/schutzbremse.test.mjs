// Schutzbremse gegen Dauer-Aufrufe (Vorgabe Karl 30.12.2026): Ein Bot oder Dauerklicken darf weder das Kontingent von
// Airtable noch das der E-Mails leeren – und die normale Nutzung darf davon nichts merken. Alle Daten frei erfunden.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, kurzWarten } from './_hilfen.mjs';

process.env.AIRTABLE_TOKEN ||= 'test-airtable-token';
process.env.VAPID_PRIVATE_KEY ||= (await import('web-push')).default.generateVAPIDKeys().privateKey;
const { GRENZE, MINUTE, STUNDE, zaehler, anschluss, schnittstelle, pruefwert, neuerSchluessel, selbstAusgestellt } = await import('../api/_bremse.js');
const { bremseZuruecksetzen, reportError, sendProblem, sitzungsSchluessel, TABLES } = await import('../api/_lib.js');
const laden = async (name) => (await import(`../api/${name}.js`)).default;
const health = await import('../api/health.js');

const KLIENT = 'recKlientBremse01', PFLEGE = 'recPflegeBremse01';
const ALT_K = `AlteSitzungKlient_${'k'.repeat(22)}`, ALT_M = `AlteSitzungPflege_${'m'.repeat(22)}`; // ohne Siegel, 40 Zeichen
const zufall = () => randomBytes(30).toString('base64url');
const recId = () => `rec${randomBytes(20).toString('hex').slice(0, 14)}`;

// Kleine Datenbank: zwei Tabellen mit Konten, Rest leer. „stoerung“ lässt jede Abfrage scheitern.
let db, protokoll, mails, bueroMails, logs;
const echt = { warn: console.warn, error: console.error };
function datenbank() {
  db = {
    stoerung: 0,
    [TABLES.PATIENTEN]: [{ id: KLIENT, fields: { Kunden_Nr: 'L00042', Login_Code: 4242, Name: 'Kurt K.', Session_Token: ALT_K, Zuletzt_aktiv: new Date().toISOString() } }],
    [TABLES.PERSONAL]: [{ id: PFLEGE, fields: { Anmelde_ID: 70001, Login_Code: 5151, Name: 'Anna B.', Aktiv: true, Session_Token: ALT_M } }],
  };
  protokoll = airtableAttrappe(async (a) => {
    if (db.stoerung) return antwort(db.stoerung, { error: 'Störung' });
    const liste = db[a.tabelle];
    const id = a.url.pathname.split('/')[4];
    if (a.methode === 'PATCH') { const r = (liste || []).find((x) => x.id === id); if (r) Object.assign(r.fields, a.body.fields); return antwort(200, r || {}); }
    if (id) { const r = (liste || []).find((x) => x.id === id); return r ? antwort(200, r) : antwort(404, { error: 'NOT_FOUND' }); }
    if (a.formel === "{Session_Token} != ''") return antwort(200, { records: (liste || []).filter((r) => r.fields.Session_Token).map((r) => ({ id: r.id, fields: { Session_Token: r.fields.Session_Token } })) });
    const wert = (re) => { const m = re.exec(a.formel); return m && m[1]; };
    const token = wert(/^\{Session_Token\} = '(.*)'$/), nr = wert(/\{Kunden_Nr\}='([^']*)'\)$/), ma = wert(/^\{Anmelde_ID\} = (\d+)$/), rid = wert(/^RECORD_ID\(\) = '(.*)'$/);
    if (token) return antwort(200, { records: (liste || []).filter((r) => r.fields.Session_Token === token) });
    if (nr) return antwort(200, { records: liste.filter((r) => r.fields.Kunden_Nr === nr) });
    if (ma) return antwort(200, { records: liste.filter((r) => String(r.fields.Anmelde_ID) === ma) });
    if (rid) return antwort(200, { records: liste.filter((r) => r.id === rid).map((r) => ({ id: r.id, fields: r.druck || {} })) });
    return antwort(200, { records: [] });
  });
}
const abfragen = () => protokoll.aufrufe.length;

beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-30T22:00:00Z') });
  bremseZuruecksetzen(); health.pruefungVergessen(); datenbank();
  mails = []; bueroMails = []; logs = [];
  // Ohne RESEND_API_KEY schreibt der Server jede Mail nur ins Log: „[alert] …“ (Alarm) bzw. „[mail] …“ (ans Büro)
  console.warn = (...a) => { const art = String(a[0]); if (art.startsWith('[alert]')) mails.push(String(a[1])); else if (art.startsWith('[mail]')) bueroMails.push(String(a[1])); else logs.push(a.map(String).join(' ')); };
  console.error = (...a) => { logs.push(a.map(String).join(' ')); };
});
afterEach(() => { mock.timers.reset(); console.warn = echt.warn; console.error = echt.error; });

let adresse = 0;
const neueAdresse = () => { adresse += 1; return `10.${(adresse >> 16) & 255}.${(adresse >> 8) & 255}.${adresse & 255}`; };
async function ruf(name, { method = 'POST', token, body = {}, query = {}, von = '192.0.2.10', kopf = {} } = {}) {
  const res = antwortObjekt();
  const handler = name === 'health' ? health.default : await laden(name);
  await handler({ method, url: `/api/${name}`, headers: { 'x-real-ip': von, ...(token ? { authorization: `Bearer ${token}` } : {}), ...kopf }, body, query }, res);
  return res;
}
const ABO = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: 'a', auth: 'b' } };
// Alle Schnittstellen, die eine Sitzung verlangen, mit der kleinsten Anfrage, die bis zur Prüfung der Sitzung kommt.
const MIT_SITZUNG = {
  'app-data': (t) => ({ method: 'GET', token: t }),
  'ma-termine': (t) => ({ token: t, body: { format: 2 } }),
  'save-subscription': (t) => ({ body: { token: t, subscription: ABO } }),
  'lohn-download': (t) => ({ method: 'GET', query: { url: 'https://dl.airtable.com/x.pdf', token: t } }),
  'sign-document': (t) => ({ body: { token: t, originalDocumentId: KLIENT, signaturKlient: 'x' } }),
  'mark-seen': (t) => ({ token: t }), 'update-task': (t) => ({ token: t }), 'service-submit': (t) => ({ token: t }), 'upload-document': (t) => ({ token: t }),
  'meldung-senden': (t) => ({ token: t }), 'urlaub-antrag': (t) => ({ token: t }), 'urlaub-liste': (t) => ({ token: t }), 'abo-pfleger': (t) => ({ token: t }),
  'besuch-dauer': (t) => ({ token: t }), 'lohn-liste': (t) => ({ token: t }),
};

// ------------------------------------------------------------------------------------------------ Bausteine
test('Grenzen: genau die besprochenen Werte – wer eine ändert, ändert auch claude/Schutzbremse.md', () => {
  assert.deepEqual(GRENZE, {
    schluessel: 20, konto: 400, anlegen: 60, anmeldungNummer: 20, anmeldung: 40, anmeldungGesamt: 150, datensatz: 20, datensatzGesamt: 100,
    alarmeJeTag: 20, alarmeJeAnschluss: 5, bremsMailsJeTag: 5,
  });
  const doku = readFileSync(new URL('../claude/Schutzbremse.md', import.meta.url), 'utf8');
  for (const satz of ['20 in 10 Minuten je Schnittstelle', '400-mal in 6 Stunden je Schnittstelle (60-mal', '20-mal dieselbe Nummer in 15 Minuten', '40 in 15 Minuten', '150 in 15 Minuten', '20 am Tag je Funktion']) assert.ok(doku.includes(satz), satz);
});

test('Zähler: festes Zeitfenster, Abziehen nie unter null, das älteste Fenster fällt zuerst heraus', () => {
  const z = zaehler(10 * MINUTE, 3);
  assert.equal(z.stand('a'), 0);
  for (let i = 1; i <= 5; i++) assert.equal(z.plus('a'), i);
  z.minus('a'); assert.equal(z.stand('a'), 4);
  mock.timers.tick(10 * MINUTE - 1); assert.equal(z.plus('a'), 5);   // Fenster beginnt mit dem ersten Ereignis
  mock.timers.tick(1); assert.equal(z.stand('a'), 0); assert.equal(z.plus('a'), 1);
  z.minus('a'); z.minus('a'); z.minus('nie'); assert.equal(z.stand('a'), 0); assert.equal(z.plus('a'), 1);
  z.plus('b'); z.plus('c'); z.plus('d');                              // vier Schlüssel, Platz für drei
  assert.deepEqual(['a', 'b', 'c', 'd'].map((k) => z.stand(k)), [0, 1, 1, 1]);
  // ein neu begonnenes Fenster zählt als jung: Verdrängt wird das ältere von b, nicht das frische von a
  const y = zaehler(10 * MINUTE, 2);
  y.plus('a'); mock.timers.tick(5 * MINUTE); y.plus('b'); mock.timers.tick(5 * MINUTE); y.plus('a'); y.plus('c');
  assert.deepEqual(['a', 'b', 'c'].map((k) => y.stand(k)), [1, 0, 1]);
});

test('Anschluss und Schnittstelle: aus der Anfrage, ohne Klartext-Adresse; ohne Kopf zählt kein Anschluss', () => {
  assert.equal(anschluss({ headers: {} }), ''); assert.equal(anschluss({}), ''); assert.equal(anschluss(undefined), '');
  assert.equal(anschluss({ headers: { 'x-real-ip': '192.0.2.1' } }), pruefwert('192.0.2.1'));
  assert.equal(anschluss({ headers: { 'x-forwarded-for': '192.0.2.1, 10.0.0.1' } }), pruefwert('192.0.2.1'));
  assert.equal(anschluss({ headers: { 'x-real-ip': '192.0.2.1' } }).includes('192'), false);
  for (const u of ['/api/app-data', '/api/app-data?x=1', '/api/app-data/', '//api//app-data', '/API/App-Data', '/api/app-data.js']) assert.equal(schnittstelle({ url: u }), 'app-data', u);
  for (const u of ['', '/', undefined, '/index.html']) assert.equal(schnittstelle({ url: u }), '');
});

test('Siegel: erkennt eigene Sitzungsschlüssel ohne Abfrage – ist aber nie ein Ausweis', async () => {
  const g = 'geheimnis-a';
  const t = neuerSchluessel(g);
  assert.match(t, /^[A-Za-z0-9_-]{56}$/);
  assert.notEqual(neuerSchluessel(g), t);
  assert.equal(selbstAusgestellt(t, g), true);
  for (const [falsch, was] of [[zufall(), 'alt, ohne Siegel'], [zufall() + 'A'.repeat(16), 'geraten'], [`${t.slice(0, 55)}${t[55] === 'A' ? 'B' : 'A'}`, 'verändert'], [`${t[0] === 'A' ? 'B' : 'A'}${t.slice(1)}`, 'verändert'], ['', 'leer'], [`${t}x`, 'zu lang']]) assert.equal(selbstAusgestellt(falsch, g), false, was);
  assert.equal(selbstAusgestellt(t, 'geheimnis-b'), false); assert.equal(selbstAusgestellt(t, ''), false); assert.equal(selbstAusgestellt(t, undefined), false);
  assert.equal(selbstAusgestellt(neuerSchluessel(''), ''), false, 'ohne Geheimnis könnte jeder ein Siegel ausrechnen');
  // Siegel echt, Sitzung nicht (mehr) in Airtable: abgemeldet wie immer
  const r = await ruf('app-data', { method: 'GET', token: sitzungsSchluessel() });
  assert.deepEqual([r.statusCode, r.body], [200, { status: 'unauthorized' }]);
});

// ------------------------------------------------------------------------------------------------ Sitzungen
test('Bot mit erfundenen Sitzungsschlüsseln: an jeder Schnittstelle nach 20 Versuchen Schluss mit Abfragen', async () => {
  for (const [name, mit] of Object.entries(MIT_SITZUNG)) {
    bremseZuruecksetzen(); datenbank(); mails.length = 0;
    const status = [];
    for (let i = 0; i < 200; i++) status.push(await ruf(name, { ...mit(zufall()), von: neueAdresse() })); // jede Anfrage von woanders
    const jeVersuch = ['save-subscription', 'lohn-download'].includes(name) ? 2 : 1; // Klient oder Mitarbeiter
    assert.ok(abfragen() <= 20 * jeVersuch + jeVersuch, `${name}: ${abfragen()} Abfragen`);
    // die ersten 20 wie bisher; danach „bitte kurz erneut versuchen“ und NIE „abgemeldet“
    const abgemeldet = (r) => r.statusCode === 401 || (r.body && r.body.status === 'unauthorized');
    assert.equal(status.slice(0, 20).every(abgemeldet), true, name);
    assert.equal(status.slice(20).every((r) => r.statusCode === 503 && !abgemeldet(r)), true, `${name}: ${status[20].statusCode}`);
    assert.equal(mails.filter((m) => m.includes('Schutzbremse')).length, 1, `${name}: genau eine Mail`);
  }
});

test('Echte Nutzer mitten im Angriff: alte Sitzung, neue Sitzung und frische Anmeldung kommen sofort durch', async () => {
  for (let i = 0; i < 100; i++) { await ruf('app-data', { method: 'GET', token: zufall() }); await ruf('ma-termine', { token: zufall(), body: { format: 2 } }); }
  assert.equal((await ruf('app-data', { method: 'GET', token: ALT_K })).statusCode, 200);
  assert.ok((await ruf('app-data', { method: 'GET', token: ALT_K })).body.data);
  assert.equal((await ruf('ma-termine', { token: ALT_M, body: { format: 2 } })).statusCode, 200);
  // jetzt neu anmelden (der Schlüssel steht in keiner Liste) und sofort laden
  const k = await ruf('patient-login', { body: { name: 'L42', code: '4242' } });
  const m = await ruf('ma-login', { body: { name: '70001', code: '5151' } });
  assert.equal(k.statusCode, 200); assert.equal(m.statusCode, 200);
  assert.ok((await ruf('app-data', { method: 'GET', token: k.body.token })).body.data);
  assert.equal((await ruf('ma-termine', { token: m.body.token, body: { format: 2 } })).statusCode, 200);
  // die alte Sitzung ist damit abgelöst: während des Angriffs „kurz erneut versuchen“, danach sauber abgemeldet
  mock.timers.tick(10 * MINUTE);
  assert.deepEqual((await ruf('app-data', { method: 'GET', token: ALT_K })).body, { status: 'unauthorized' });
});

test('Ein Schwall gleichzeitiger erfundener Schlüssel: nicht mehr als 20 Abfragen; viele echte Nutzer gleichzeitig: alle durch, keine Mail', async () => {
  await Promise.all(Array.from({ length: 300 }, () => ruf('app-data', { method: 'GET', token: zufall() })));
  assert.ok(abfragen() <= 21, `${abfragen()}`);
  bremseZuruecksetzen(); datenbank(); mails.length = 0;
  db[TABLES.PERSONAL] = Array.from({ length: 80 }, (_, i) => ({ id: `recPflege${String(i).padStart(8, '0')}`, fields: { Name: `P${i}`, Aktiv: true, Session_Token: zufall() } }));
  const alle = await Promise.all(db[TABLES.PERSONAL].map((p) => ruf('urlaub-liste', { token: p.fields.Session_Token, von: '192.0.2.77' })));
  assert.equal(alle.every((r) => r.statusCode === 200), true);
  assert.equal(mails.length, 0);
});

test('Airtable gestört: zählt nicht als erfundener Schlüssel, danach läuft alles sofort weiter', async () => {
  db.stoerung = 429;
  for (let i = 0; i < 60; i++) assert.equal((await ruf('app-data', { method: 'GET', token: ALT_K })).statusCode, 503);
  db.stoerung = 0; mails.length = 0;
  assert.ok((await ruf('app-data', { method: 'GET', token: ALT_K })).body.data);
  assert.equal((await ruf('app-data', { method: 'GET', token: zufall() })).body.status, 'unauthorized');
  // Störung, während die Bremse schon greift: Die Liste lässt sich nicht laden -> „kurz erneut versuchen“, nach 10 Sekunden ein neuer Versuch
  for (let i = 0; i < 20; i++) await ruf('ma-termine', { token: zufall(), body: {} });
  db.stoerung = 429; const vorher = abfragen();
  for (let i = 0; i < 50; i++) assert.equal((await ruf('ma-termine', { token: ALT_M, body: {} })).statusCode, 503);
  assert.equal(abfragen() - vorher, 1);
  db.stoerung = 0; mock.timers.tick(10 * 1000);
  assert.equal((await ruf('ma-termine', { token: ALT_M, body: {} })).statusCode, 200);
});

test('Dauerklicken in einer angemeldeten App: nach 400 Aufrufen in 6 Stunden Pause, nur für dieses Konto und diese Schnittstelle', async () => {
  for (let i = 0; i < GRENZE.konto; i++) assert.equal((await ruf('urlaub-liste', { token: ALT_M })).statusCode, 200);
  assert.equal(mails.length, 0);
  assert.equal((await ruf('urlaub-liste', { token: ALT_M })).statusCode, 503);
  const vorher = abfragen();
  for (let i = 0; i < 500; i++) assert.equal((await ruf('urlaub-liste', { token: ALT_M })).statusCode, 503);
  assert.equal(abfragen(), vorher, 'keine einzige Abfrage mehr');
  assert.equal(mails.length, 1);
  // andere Konten an derselben Schnittstelle, andere Schnittstellen desselben Kontos: laufen weiter
  db[TABLES.PERSONAL].push({ id: 'recPflegeBremse02', fields: { Name: 'Berta C.', Aktiv: true, Session_Token: `Kollegin_${'b'.repeat(31)}` } });
  assert.equal((await ruf('urlaub-liste', { token: `Kollegin_${'b'.repeat(31)}` })).statusCode, 200);
  assert.equal((await ruf('ma-termine', { token: ALT_M, body: {} })).statusCode, 200);
  assert.ok((await ruf('app-data', { method: 'GET', token: ALT_K })).body.data);
  // neu anmelden hilft nicht: eine Abfrage, dann ist auch der neue Schlüssel in der Pause; alle 10 Minuten wird neu nachgesehen
  const neu = (await ruf('ma-login', { body: { name: '70001', code: '5151' } })).body.token; const stand = abfragen();
  for (let i = 0; i < 50; i++) assert.equal((await ruf('urlaub-liste', { token: neu })).statusCode, 503);
  assert.equal(abfragen() - stand, 1); assert.equal(mails.length, 1);
  mock.timers.tick(10 * MINUTE);
  for (let i = 0; i < 50; i++) assert.equal((await ruf('urlaub-liste', { token: neu })).statusCode, 503);
  assert.equal(abfragen() - stand, 2);
  mock.timers.tick(6 * STUNDE);
  assert.equal((await ruf('urlaub-liste', { token: neu })).statusCode, 200);
});

test('Ausgeschiedene Mitarbeiter: gültige Sitzung, aber sofort kein Zugriff mehr – zählt nicht als erfundener Schlüssel', async () => {
  delete db[TABLES.PERSONAL][0].fields.Aktiv; // Airtable liefert einen fehlenden Haken gar nicht mit
  for (let i = 0; i < 50; i++) assert.equal((await ruf('urlaub-liste', { token: ALT_M })).statusCode, 401);
  assert.equal(mails.length, 0);
});

test('Schnittstellen, die etwas anlegen: 60 Aufrufe je Konto in 6 Stunden; „Termin ok“ für einen ganzen Monat geht durch', async () => {
  for (const [name, token] of [['meldung-senden', ALT_M], ['urlaub-antrag', ALT_M], ['upload-document', ALT_K]]) {
    for (let i = 0; i < GRENZE.anlegen; i++) assert.notEqual((await ruf(name, { token })).statusCode, 503, `${name} ${i}`);
    assert.equal((await ruf(name, { token })).statusCode, 503, name);
  }
  for (let i = 0; i < 120; i++) assert.notEqual((await ruf('service-submit', { token: ALT_K, body: { typ: 'Termin_bestatigen', recordId: 'x' } })).statusCode, 503);
});

// ------------------------------------------------------------------------------------------------ Anmeldung
test('Anmeldung: 40 Fehlversuche von einem Anschluss in 15 Minuten, dann „gesperrt“ ohne Abfrage – andere Anschlüsse nicht', async () => {
  for (const [name, falsch, richtig] of [['patient-login', { name: 'L99999', code: '1' }, { name: 'L42', code: '4242' }], ['ma-login', { name: '99999', code: '1' }, { name: '70001', code: '5151' }]]) {
    bremseZuruecksetzen(); datenbank(); mails.length = 0;
    for (let i = 0; i < GRENZE.anmeldung; i++) assert.equal((await ruf(name, { body: { ...falsch, name: name === 'ma-login' ? String(80000 + i) : `L${80000 + i}` } })).statusCode, 401);
    const vorher = abfragen();
    for (let i = 0; i < 500; i++) { const r = await ruf(name, { body: { ...falsch, name: name === 'ma-login' ? String(90000 + i) : `L${90000 + i}` } }); assert.equal(r.statusCode, 429); assert.match(r.body.message, /gesperrt/); }
    assert.equal(abfragen(), vorher); assert.equal(vorher, GRENZE.anmeldung);
    assert.equal(mails.length, 1);
    assert.equal((await ruf(name, { body: richtig, von: '192.0.2.99' })).statusCode, 200, 'von zu Hause geht es');
    mock.timers.tick(15 * MINUTE);
    assert.equal((await ruf(name, { body: richtig })).statusCode, 200, 'nach 15 Minuten wieder frei');
  }
});

test('Meldung in der App bei gesperrtem Anschluss: „für 15 Minuten gesperrt“; bei breitem Angriff: „bitte in einer Minute noch einmal“', async () => {
  const js = ts.transpileModule(readFileSync(new URL('../src/anmeldung.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const A = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  for (let i = 0; i < GRENZE.anmeldung; i++) await ruf('patient-login', { body: { name: `L${80000 + i}`, code: '1' } });
  let r = await ruf('patient-login', { body: { name: 'L42', code: '4242' } });
  assert.equal(A.anmeldeFehlerText(r.statusCode, r.body.message, 'klient'), A.GESPERRT_TEXT);
  for (let i = GRENZE.anmeldung; i < GRENZE.anmeldungGesamt; i++) assert.equal((await ruf('patient-login', { body: { name: `L${80000 + i}`, code: '1' }, von: neueAdresse() })).statusCode, 401);
  r = await ruf('patient-login', { body: { name: 'L42', code: '4242' }, von: neueAdresse() });
  assert.equal(r.statusCode, 503); assert.equal(A.anmeldeFehlerText(r.statusCode, r.body.message, 'klient'), A.STOERUNG_TEXT);
  // wer angemeldet ist, merkt davon nichts; die andere App meldet sich weiter an
  assert.ok((await ruf('app-data', { method: 'GET', token: ALT_K })).body.data);
  assert.equal((await ruf('ma-login', { body: { name: '70001', code: '5151' }, von: neueAdresse() })).statusCode, 200);
});

test('Schulung im Büro: 38 Mitarbeiter im selben WLAN, jeder vertippt sich einmal – alle kommen hinein', async () => {
  db[TABLES.PERSONAL] = Array.from({ length: 38 }, (_, i) => ({ id: `recSchulung${String(i).padStart(6, '0')}`, fields: { Anmelde_ID: 71000 + i, Login_Code: 6000 + i, Name: `P${i}`, Aktiv: true } }));
  for (let i = 0; i < 38; i++) {
    assert.equal((await ruf('ma-login', { body: { name: String(71000 + i), code: '1' } })).statusCode, 401);
    const r = await ruf('ma-login', { body: { name: String(71000 + i), code: String(6000 + i) } });
    assert.equal(r.statusCode, 200, `Mitarbeiter ${i + 1}`);
    for (let j = 0; j < 8; j++) assert.equal((await ruf('ma-termine', { token: r.body.token, body: { format: 2, neuigkeiten: true } })).statusCode, 200);
  }
  assert.equal(mails.length, 0);
});

test('Dauerndes Einloggen mit derselben Nummer: 20-mal in 15 Minuten, dann ohne Abfrage „gesperrt“ – egal wie sie getippt ist und von wo', async () => {
  const formen = ['L42', '42', 'l042', 'L00042', '0000000042'];
  for (let i = 0; i < GRENZE.anmeldungNummer; i++) assert.equal((await ruf('patient-login', { body: { name: formen[i % 5], code: '4242' }, von: neueAdresse() })).statusCode, 200);
  const vorher = abfragen();
  for (let i = 0; i < 300; i++) assert.equal((await ruf('patient-login', { body: { name: formen[i % 5], code: i % 2 ? '4242' : '1' }, von: neueAdresse() })).statusCode, 429);
  assert.equal(abfragen(), vorher); assert.equal(mails.length, 1);
  assert.ok((await ruf('app-data', { method: 'GET', token: db[TABLES.PATIENTEN][0].fields.Session_Token })).body.data, 'die letzte Sitzung läuft weiter');
  for (let i = 0; i < GRENZE.anmeldungNummer; i++) assert.equal((await ruf('ma-login', { body: { name: i % 2 ? '70001' : '0070001', code: '5151' }, von: neueAdresse() })).statusCode, 200);
  assert.equal((await ruf('ma-login', { body: { name: '70001', code: '5151' } })).statusCode, 429);
  mock.timers.tick(15 * MINUTE);
  assert.equal((await ruf('patient-login', { body: { name: 'L42', code: '4242' } })).statusCode, 200);
});

test('Gelungene Anmeldungen und Störungen zählen für den Anschluss nicht als Fehlversuch', async () => {
  db[TABLES.PATIENTEN] = Array.from({ length: 100 }, (_, i) => ({ id: `recKlient${String(i).padStart(8, '0')}`, fields: { Kunden_Nr: `L${String(500 + i).padStart(5, '0')}`, Login_Code: 1000 + i } }));
  for (let i = 0; i < 100; i++) assert.equal((await ruf('patient-login', { body: { name: `L${500 + i}`, code: String(1000 + i) } })).statusCode, 200);
  db.stoerung = 500;
  for (let i = 0; i < 100; i++) assert.equal((await ruf('patient-login', { body: { name: `L${500 + i}`, code: String(1000 + i) } })).statusCode, 500);
  db.stoerung = 0;
  assert.equal((await ruf('patient-login', { body: { name: 'L500', code: '1000' } })).statusCode, 200);
});

// ------------------------------------------------------------------------------------------------ nur mit Datensatz-ID
test('Push-Auslöser: erfundene IDs nach 20 abgewiesen – Airtable selbst nie, auch wenn einzelne Datensätze schon gelöscht sind', async () => {
  for (const type of ['besuch', 'absage', 'dokument', 'terminanfrage', 'mitteilung', 'lohnabrechnung', 'terminantwort']) {
    bremseZuruecksetzen(); datenbank(); mails.length = 0;
    const st = [];
    for (let i = 0; i < 200; i++) st.push((await ruf('push-event', { body: { type, recordId: recId() } })).statusCode);
    assert.deepEqual([st.filter((s) => s === 200).length, st.filter((s) => s === 429).length], [20, 180], type);
    assert.equal(abfragen(), 20, type); assert.equal(mails.length, 1, type);
  }
  bremseZuruecksetzen(); datenbank();
  db[TABLES.BESUCHE] = [{ id: 'recBesuchBremse01', fields: { Push_senden: 'Gesendet' } }];
  for (let i = 0; i < 300; i++) { // zwei echte, eine gelöschte
    for (const id of ['recBesuchBremse01', 'recBesuchBremse01', recId()]) assert.equal((await ruf('push-event', { body: { type: 'besuch', recordId: id }, von: '198.51.100.1' })).statusCode, 200);
  }
});

test('Push-Auslöser, Angriff von vielen Anschlüssen: nach 100 unbekannten IDs nur noch bekannte Absender', async () => {
  db[TABLES.BESUCHE] = [{ id: 'recBesuchBremse01', fields: { Push_senden: 'Gesendet' } }];
  const echter = { body: { type: 'besuch', recordId: 'recBesuchBremse01' }, von: '198.51.100.1' };
  assert.equal((await ruf('push-event', echter)).statusCode, 200);
  for (let i = 0; i < 1000; i++) await ruf('push-event', { body: { type: 'besuch', recordId: recId() }, von: neueAdresse() });
  assert.equal(abfragen(), 1 + GRENZE.datensatzGesamt);
  assert.equal((await ruf('push-event', echter)).statusCode, 200);
  mock.timers.tick(10 * MINUTE);
  assert.equal((await ruf('push-event', { ...echter, von: neueAdresse() })).statusCode, 200);
});

test('Dienstplan-Druck: geratene IDs und Schlüssel nach 20 abgewiesen, verständliche Seite; das Büro druckt weiter', async () => {
  const { PERSONAL_FELDER: PF } = await import('../api/_dienstplan.js');
  const S = 's'.repeat(32);
  db[TABLES.PERSONAL][0].druck = { [PF.NAME]: 'Anna B.', [PF.AKTIV]: true, [PF.SCHLUESSEL]: S };
  for (const query of [() => ({ ma: recId() }), () => ({ ma: PFLEGE, t: randomBytes(24).toString('base64url') })]) {
    bremseZuruecksetzen(); const vorher = abfragen(); let letzte;
    for (let i = 0; i < 100; i++) letzte = await ruf('dienstplan-pdf', { method: 'GET', query: query() });
    assert.equal(abfragen() - vorher, 20); assert.equal(letzte.statusCode, 503); assert.match(letzte.body, /Bitte kurz warten/);
  }
  for (let i = 0; i < 60; i++) assert.equal((await ruf('dienstplan-pdf', { method: 'GET', query: { ma: PFLEGE, t: S }, von: '192.0.2.50' })).statusCode, 200);
});

test('Health-Check: höchstens eine Abfrage je Minute, auch bei gleichzeitigen Aufrufen; Störung wird gemeldet', async () => {
  const alle = await Promise.all(Array.from({ length: 200 }, () => ruf('health', { method: 'GET' })));
  assert.equal(abfragen(), 1);
  const { AIRTABLE_BASE_ID } = process.env; process.env.AIRTABLE_BASE_ID ||= 'appTest';
  assert.deepEqual([alle[0].body.checks.airtable, alle[0].body.time], [true, '2026-12-30T22:00:00.000Z']);
  mock.timers.tick(MINUTE); db.stoerung = 500;
  const r = await ruf('health', { method: 'GET' });
  assert.deepEqual([r.statusCode, r.body.status, r.body.checks.airtable, abfragen()], [503, 'degraded', false, 2]);
  mock.timers.tick(MINUTE); db.stoerung = 0;
  const ok = await ruf('health', { method: 'GET' });
  assert.deepEqual([ok.statusCode, ok.body.status], [200, 'ok']);
  if (AIRTABLE_BASE_ID === undefined) delete process.env.AIRTABLE_BASE_ID;
});

// ------------------------------------------------------------------------------------------------ E-Mails
test('Fehlermeldungen der Apps: erste sofort, gleiche höchstens alle 10 Minuten, 5 je Anschluss und Stunde, 20 am Tag – der Rest steht im Log', async () => {
  const melden = (message, von = '192.0.2.10') => ruf('report-error', { body: { source: 'frontend/test', message }, von });
  for (let i = 0; i < 50; i++) assert.deepEqual((await melden('derselbe Fehler')).body, { status: 'ok' });
  assert.equal(mails.length, 1); assert.equal(logs.filter((l) => l.includes('nur im Log') && l.includes('derselbe Fehler')).length, 49);
  mock.timers.tick(10 * MINUTE); await melden('derselbe Fehler'); assert.equal(mails.length, 2, 'nach 10 Minuten erneut');
  for (let i = 0; i < 50; i++) await melden(`Bot ${i}`);
  assert.equal(mails.length, 5, 'je Anschluss');
  await melden('anderes Handy', '192.0.2.11'); assert.equal(mails.length, 6);
  for (let i = 0; i < 300; i++) assert.equal((await melden(`verteilt ${i}`, neueAdresse())).statusCode, 200);
  assert.equal(mails.length, GRENZE.alarmeJeTag, 'am Tag');
});

test('Alarme des Servers: jeder andere Fehler sofort, derselbe nur alle 10 Minuten; „Kunde nicht angetroffen“ kommt immer an', async () => {
  for (let i = 0; i < 20; i++) reportError('api/test', 'Airtable-Fehler', {});
  reportError('api/test', 'anderer Fehler', {}); reportError('api/anders', 'Airtable-Fehler', {});
  await kurzWarten(5); assert.equal(mails.length, 3);
  for (let i = 0; i < 100; i++) reportError('api/test', `Fehler ${i}`, {});
  await kurzWarten(5); assert.equal(mails.length, GRENZE.alarmeJeTag);
  for (let i = 0; i < 50; i++) await sendProblem('⚠️ Kunde nicht angetroffen', `Test ${i}`);
  assert.equal(bueroMails.length, 50);
});

test('Mail der Schutzbremse: sofort, je Ursache höchstens alle 6 Stunden, ohne Namen, Adressen und Schlüssel', async () => {
  const { stdout } = await new Promise((fertig) => import('node:child_process').then(({ execFile }) => execFile(process.execPath, ['--input-type=module', '-e', `
    process.env.RESEND_API_KEY = 'x'; process.env.AIRTABLE_TOKEN = 'y';
    const mails = [];
    globalThis.fetch = async (url, o = {}) => { if (String(url).includes('resend')) { mails.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({}) }; }
      const f = new URL(url).searchParams.get('filterByFormula') || ''; return { ok: true, status: 200, json: async () => ({ records: f.includes('GueltigeSitzung') ? [{ id: 'recPflegeBremse01', fields: { Name: 'Anna B.', Aktiv: true } }] : [] }) }; };
    const lib = await import(${JSON.stringify(new URL('../api/_lib.js', import.meta.url).href)});
    const res = { status() { return this; }, json() {} };
    const req = (url) => ({ url, headers: { 'x-real-ip': '192.0.2.10' } });
    for (let i = 0; i < 100; i++) await lib.sitzung(req('/api/app-data'), 'Erfunden_' + 'x'.repeat(30) + i, [lib.TABLES.PATIENTEN]).catch(() => {});
    for (let i = 0; i < 100; i++) await lib.sitzung(req('/api/ma-termine'), 'GueltigeSitzung_' + 'x'.repeat(30), [lib.TABLES.PERSONAL], 50).catch(() => {});
    for (let i = 0; i < 100; i++) lib.anmeldungErlaubt(req('/api/ma-login'), res, 80000 + i);
    for (let i = 0; i < 100; i++) lib.anmeldungErlaubt({ url: '/api/patient-login', headers: {} }, res, 'L00042');
    for (let i = 0; i < 100; i++) { if (lib.datensatzErlaubt(req('/api/push-event'))) lib.datensatzErgebnis(req('/api/push-event'), false); }
    for (let i = 0; i < 100; i++) lib.reportError('api/test', 'Fehler ' + i, {});
    console.log(JSON.stringify(mails));`], { maxBuffer: 1e7 }, (e, out, err) => fertig({ stdout: out, err: e || err }))));
  const alle = JSON.parse(stdout.trim().split('\n').pop());
  const bremse = alle.filter((m) => m.subject.includes('Schutzbremse'));
  assert.equal(bremse.length, 5, bremse.map((m) => m.text.split('\n')[0]).join(' | '));
  for (const m of bremse) {
    assert.match(m.text, /Schnittstelle: \/api\/(app-data|ma-termine|ma-login|patient-login|push-event)\n/);
    assert.match(m.text, /abgewiesen und kosten kein Airtable-Kontingent/); assert.match(m.text, /Attack Mode/);
    assert.doesNotMatch(m.text, /192\.0\.2|Anna|Erfunden_|GueltigeSitzung/);
  }
  assert.ok(bremse.some((m) => m.text.includes('recPflegeBremse01') && m.text.includes('Mitarbeiter')), 'wer dauerklickt, steht als Datensatz-ID in der Mail');
  assert.ok(bremse.some((m) => m.text.includes('Mit der Nummer L00042') && m.text.includes('Hilfe mit seiner PIN')), 'wer sich dauernd anmeldet, steht mit seiner Nummer in der Mail');
  const fehler = alle.filter((m) => m.subject.includes('App-Fehler'));
  assert.equal(fehler.length, GRENZE.alarmeJeTag);
  assert.equal(fehler.filter((m) => m.text.includes('nur noch im Vercel-Log')).length, 1); assert.ok(fehler.at(-1).text.includes('nur noch im Vercel-Log'));
});

test('Angriff auf viele Nummern: höchstens fünf Mails der Schutzbremse am Tag, im Log steht jede Ursache', async () => {
  for (let i = 0; i < 40; i++) { // immer neue Nummern von immer neuen Anschlüssen, alle 15 Minuten von vorn
    for (let j = 0; j <= GRENZE.anmeldungNummer; j++) await ruf('patient-login', { body: { name: `L${10000 + i}`, code: '1' }, von: neueAdresse() });
    mock.timers.tick(15 * MINUTE);
  }
  assert.equal(mails.length, GRENZE.bremsMailsJeTag);
  assert.equal(logs.filter((l) => l.startsWith('[schutzbremse] patient-login Mit der Nummer L10')).length, 40);
});

// ------------------------------------------------------------------------------------------------ Bauplan
test('Bauplan: Sitzungen prüft nur api/_lib.js, jede offene Schnittstelle hat ihre Bremse', () => {
  const ordner = new URL('../api/', import.meta.url);
  const dateien = readdirSync(ordner).filter((f) => f.endsWith('.js'));
  for (const f of dateien) {
    const code = readFileSync(new URL(f, ordner), 'utf8');
    if (f !== '_lib.js') assert.doesNotMatch(code, /\{Session_Token\}/, `${f} sucht die Sitzung an der Bremse vorbei`);
    if (f.startsWith('_')) continue;
    // Jede Schnittstelle: Sitzung, Anmeldung, Datensatz-Bremse, Schlüssel – oder sie fragt Airtable höchstens einmal je Minute.
    assert.match(code, /sitzung\(req|requireAuth\(req|requireMitarbeiter\(req|anmeldungErlaubt\(req|datensatzErlaubt\(req|cronErlaubt\(req|hookErlaubt\(req|requireKarteKey\(req|_SECRET|alarmErlaubt\(|airtablePruefen\(/, `${f} ist ungebremst`);
  }
  assert.deepEqual(Object.keys(MIT_SITZUNG).sort(), dateien.filter((f) => !f.startsWith('_') && /await (sitzung|requireAuth|requireMitarbeiter)\(req|\(await sitzung\(req/.test(readFileSync(new URL(f, ordner), 'utf8'))).map((f) => f.replace('.js', '')).sort());
});
