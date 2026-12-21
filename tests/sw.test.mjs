// Service Worker (public/sw.js): Push anzeigen, offene App informieren, Tipp öffnet die
// passende Ansicht. Läuft in einer nachgebauten Worker-Umgebung (node:vm), ohne Browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

function worker({ fenster = [] } = {}) {
  const handler = {};
  const log = { benachrichtigungen: [], geoeffnet: [], nachrichten: [], fokussiert: 0, badge: [] };
  const offen = fenster.map(() => ({
    focus() { log.fokussiert += 1; return Promise.resolve(this); },
    postMessage(m) { log.nachrichten.push(m); },
  }));
  const self = {
    addEventListener: (typ, fn) => { handler[typ] = fn; },
    registration: { showNotification: async (titel, optionen) => { log.benachrichtigungen.push({ titel, ...optionen }); } },
    navigator: { setAppBadge: async (n) => { log.badge.push(n); } },
    skipWaiting: () => Promise.resolve(),
    clients: null,
  };
  const clients = {
    matchAll: async () => offen,
    openWindow: async (url) => { log.geoeffnet.push(url); },
    claim: () => Promise.resolve(),
  };
  self.clients = clients;
  vm.runInNewContext(code, { self, clients, caches: { open: async () => ({ addAll: async () => {} }), keys: async () => [] }, URL, fetch: async () => ({}) });
  const ausloesen = async (typ, ereignis) => {
    let warten = Promise.resolve();
    handler[typ]({ ...ereignis, waitUntil: (p) => { warten = p; } });
    await warten;
  };
  return { log, ausloesen };
}
const pushEreignis = (daten) => ({ data: { json: () => daten } });
const klick = (daten) => ({ notification: { data: daten, close() {} } });

test('Push: Benachrichtigung mit Ziel; offene App wird sofort informiert', async () => {
  const { log, ausloesen } = worker({ fenster: [1] });
  await ausloesen('push', pushEreignis({ title: 'Einsatz abgesagt', body: 'Grundpflege …', ziel: 'plan' }));
  assert.equal(log.benachrichtigungen[0].titel, 'Einsatz abgesagt');
  assert.equal(log.benachrichtigungen[0].body, 'Grundpflege …');
  assert.deepEqual({ ...log.benachrichtigungen[0].data }, { ziel: 'plan' });
  assert.deepEqual(log.nachrichten.map((m) => ({ ...m })), [{ typ: 'push-eingang', ziel: 'plan' }]);
});

test('Push ohne/mit unbekanntem Ziel: Standardtext, kein Ziel', async () => {
  const { log, ausloesen } = worker();
  await ausloesen('push', pushEreignis({ ziel: 'javascript:alert(1)' }));
  assert.equal(log.benachrichtigungen[0].titel, 'Wunschlos Pflege');
  assert.equal(log.benachrichtigungen[0].body, 'Neue Information');
  assert.equal(log.benachrichtigungen[0].data.ziel, '');
  await ausloesen('push', { data: { json: () => { throw new Error('kein JSON'); } } });
  assert.equal(log.benachrichtigungen.length, 2);
});

test('Tipp: App geschlossen -> öffnet die passende Ansicht; unbekanntes Ziel -> Startseite', async () => {
  let w = worker();
  await w.ausloesen('notificationclick', klick({ ziel: 'lohn' }));
  assert.deepEqual(w.log.geoeffnet, ['/?ziel=lohn']);
  w = worker();
  await w.ausloesen('notificationclick', klick({ ziel: '../böse' }));
  assert.deepEqual(w.log.geoeffnet, ['/']);
  w = worker();
  await w.ausloesen('notificationclick', klick(undefined));
  assert.deepEqual(w.log.geoeffnet, ['/']);
});

test('Tipp: App schon offen -> nach vorne holen und Ziel mitteilen (kein zweites Fenster)', async () => {
  const { log, ausloesen } = worker({ fenster: [1] });
  await ausloesen('notificationclick', klick({ ziel: 'nachrichten' }));
  assert.equal(log.fokussiert, 1);
  assert.deepEqual(log.geoeffnet, []);
  assert.deepEqual(log.nachrichten.map((m) => ({ ...m })), [{ typ: 'push-klick', ziel: 'nachrichten' }]);
});

// --- Abrufe (fetch): Videos und Teilabrufe nie über den Worker (News-Videos vom Datei-Server von Airtable, 21.12.2026)
function abrufWorker() {
  const handler = {};
  const netz = [];
  const self = { addEventListener: (typ, fn) => { handler[typ] = fn; }, registration: {}, navigator: {}, skipWaiting: () => Promise.resolve(), clients: { claim: () => Promise.resolve() } };
  const caches = { open: async () => ({ addAll: async () => {}, put: async () => {} }), keys: async () => [], match: async () => undefined };
  vm.runInNewContext(code, { self, clients: self.clients, caches, URL, fetch: async (req) => { netz.push(req.url); return { status: 200, type: 'opaque', clone() { return this; } }; } });
  // true = der Worker hat die Anfrage beantwortet; false = der Browser lädt selbst (Standardverhalten)
  const abruf = async (url, { ziel = '', kopf = {}, methode = 'GET', modus = 'no-cors' } = {}) => {
    let antwort = null;
    const klein = Object.fromEntries(Object.entries(kopf).map(([k, v]) => [k.toLowerCase(), v]));
    handler.fetch({ request: { url, method: methode, mode: modus, destination: ziel, headers: { has: (k) => k.toLowerCase() in klein } }, respondWith: (p) => { antwort = p; } });
    if (antwort) await antwort;
    return antwort !== null;
  };
  return { abruf, netz };
}

test('Abrufe: Videos, Tonspuren und Teilabrufe (Range) laufen nie über den Worker – egal von welcher Adresse', async () => {
  const w = abrufWorker();
  const datei = 'https://dateien.example.invalid/v3/u/60/60/1797883200000/abc/def/ghi'; // wie bei Airtable: kein „.mp4“ am Ende
  assert.equal(await w.abruf(datei, { ziel: 'video' }), false, 'Ziel <video>');
  assert.equal(await w.abruf(datei, { ziel: 'video', kopf: { Range: 'bytes=0-1' } }), false);
  assert.equal(await w.abruf(datei, { ziel: 'audio' }), false, 'Ziel <audio>');
  assert.equal(await w.abruf(datei, { kopf: { Range: 'bytes=100-199' } }), false, 'Teilabruf ohne Ziel');
  assert.equal(await w.abruf('https://app.example.invalid/datei.pdf', { kopf: { range: 'bytes=0-65535' } }), false, 'Schreibweise des Kopfs egal');
  assert.deepEqual(w.netz, [], 'der Worker hat dafür nichts selbst geladen');
});

test('Abrufe: alles Übrige wie bisher – Bilder und Bausteine über den Worker, API, Versions-Check und .mp4 nie', async () => {
  const w = abrufWorker();
  // unverändert über den Worker (cache-first mit Nachladen): Bilder von fremden Adressen, eigene Bausteine
  assert.equal(await w.abruf('https://dateien.example.invalid/v3/u/60/60/1797883200000/abc/def/bild', { ziel: 'image' }), true);
  assert.equal(await w.abruf('https://app.example.invalid/assets/index-Muster.js', { ziel: 'script', modus: 'cors' }), true);
  assert.equal(await w.abruf('https://app.example.invalid/', { ziel: 'document', modus: 'navigate' }), true);
  assert.equal(w.netz.length, 3);
  // unverändert nie über den Worker
  assert.equal(await w.abruf('https://app.example.invalid/api/app-data?mitteilungen=1'), false);
  assert.equal(await w.abruf('https://app.example.invalid/index.html?vc=123'), false);
  assert.equal(await w.abruf('https://app.example.invalid/anleitung.mp4'), false);
  assert.equal(await w.abruf('https://app.example.invalid/api/upload-document', { methode: 'POST' }), false);
  assert.equal(w.netz.length, 3);
});
