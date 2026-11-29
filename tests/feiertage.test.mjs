// Gesetzliche Feiertage (Baden-Württemberg) und Urlaubstage (api/_feiertage.js, Wunsch Karl 29.11.2026:
// Feiertage zählen bei Urlaub nicht mit). Keine Personendaten. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ostersonntag, tagPlus, feiertageBW, feiertagName, tageImZeitraum, abwesenheitTage, MAX_TAGE } from '../api/_feiertage.js';

test('Ostersonntag: bekannte Daten (auch frühester 22.03. und spätester 25.04.)', () => {
  const bekannt = {
    2000: '2000-04-23', 2008: '2008-03-23', 2011: '2011-04-24', 2019: '2019-04-21', 2024: '2024-03-31',
    2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28', 2028: '2028-04-16', 2029: '2029-04-01',
    2030: '2030-04-21', 2031: '2031-04-13', 2032: '2032-03-28', 2033: '2033-04-17', 2034: '2034-04-09',
    2035: '2035-03-25', 2038: '2038-04-25', 2285: '2285-03-22',
  };
  for (const [jahr, datum] of Object.entries(bekannt)) assert.equal(ostersonntag(Number(jahr)), datum, jahr);
  // Ostern ist immer ein Sonntag zwischen 22.03. und 25.04.
  for (let jahr = 1990; jahr <= 2100; jahr++) {
    const o = ostersonntag(jahr);
    assert.equal(new Date(`${o}T12:00:00Z`).getUTCDay(), 0, `${jahr}: kein Sonntag`);
    assert.ok(o.slice(5) >= '03-22' && o.slice(5) <= '04-25', `${jahr}: ${o}`);
  }
});

test('Feiertage Baden-Württemberg 2026 und 2027 (§ 1 Feiertagsgesetz BW + 3. Oktober)', () => {
  assert.deepEqual(feiertageBW(2026), [
    ['2026-01-01', 'Neujahr'], ['2026-01-06', 'Heilige Drei Könige'], ['2026-04-03', 'Karfreitag'],
    ['2026-04-06', 'Ostermontag'], ['2026-05-01', 'Tag der Arbeit'], ['2026-05-14', 'Christi Himmelfahrt'],
    ['2026-05-25', 'Pfingstmontag'], ['2026-06-04', 'Fronleichnam'], ['2026-10-03', 'Tag der Deutschen Einheit'],
    ['2026-11-01', 'Allerheiligen'], ['2026-12-25', '1. Weihnachtstag'], ['2026-12-26', '2. Weihnachtstag'],
  ]);
  assert.deepEqual(feiertageBW(2027).map((f) => f[0]), [
    '2027-01-01', '2027-01-06', '2027-03-26', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17',
    '2027-05-27', '2027-10-03', '2027-11-01', '2027-12-25', '2027-12-26',
  ]);
  for (let jahr = 2000; jahr <= 2100; jahr++) assert.equal(feiertageBW(jahr).length, 12, String(jahr));
});

test('Kein gesetzlicher Feiertag in BW: Heiligabend, Silvester, Ostersonntag, Pfingstsonntag, Gründonnerstag, 31.10., Buß- und Bettag', () => {
  for (const d of ['2026-12-24', '2026-12-31', '2026-04-05', '2026-05-24', '2026-04-02', '2026-10-31', '2026-11-18', '2026-08-15', '2026-11-30']) {
    assert.equal(feiertagName(d), '', d);
  }
  assert.equal(feiertagName('2026-12-25'), '1. Weihnachtstag');
  assert.equal(feiertagName('2027-05-27'), 'Fronleichnam');
  assert.equal(feiertagName('2008-05-01'), 'Tag der Arbeit / Christi Himmelfahrt', 'zwei Feiertage an einem Tag');
  for (const kaputt of ['', null, undefined, '25.12.2026', '2026-12-25T00:00:00Z', 20261225]) assert.equal(feiertagName(kaputt), '', String(kaputt));
});

test('tagPlus und tageImZeitraum: über Monats-/Jahreswechsel und Zeitumstellung, Grenzen', () => {
  assert.equal(tagPlus('2026-12-31', 1), '2027-01-01');
  assert.equal(tagPlus('2026-03-29', 1), '2026-03-30');
  assert.equal(tagPlus('2026-10-25', -1), '2026-10-24');
  assert.deepEqual(tageImZeitraum('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(tageImZeitraum('2026-12-24', '2026-12-24'), ['2026-12-24']);
  assert.equal(tageImZeitraum('2026-01-01', tagPlus('2026-01-01', MAX_TAGE - 1)).length, MAX_TAGE);
  assert.deepEqual(tageImZeitraum('2026-01-01', tagPlus('2026-01-01', MAX_TAGE)), [], 'mehr als 62 Tage');
  for (const [von, bis] of [['2026-12-31', '2026-12-30'], ['', '2026-12-30'], ['2026-02-30', '2026-03-02'], ['x', 'y'], [null, undefined]]) {
    assert.deepEqual(tageImZeitraum(von, bis), [], `${von}..${bis}`);
  }
});

test('Urlaubstage: Kalendertage ohne Feiertage – das Beispiel Weihnachten', () => {
  assert.deepEqual(abwesenheitTage('Urlaub', '2026-12-23', '2026-12-31'), {
    gueltig: true, kalendertage: 9, tage: 7,
    feiertage: [{ datum: '2026-12-25', name: '1. Weihnachtstag' }, { datum: '2026-12-26', name: '2. Weihnachtstag' }],
  });
  const jahreswechsel = abwesenheitTage('Urlaub', '2026-12-21', '2027-01-02');
  assert.equal(jahreswechsel.kalendertage, 13);
  assert.equal(jahreswechsel.tage, 10);
  assert.deepEqual(jahreswechsel.feiertage.map((f) => f.datum), ['2026-12-25', '2026-12-26', '2027-01-01']);
  assert.equal(abwesenheitTage('Urlaub', '2027-05-24', '2027-05-28').tage, 4, 'Fronleichnam 27.05.2027');
  assert.deepEqual(abwesenheitTage('Urlaub', '2026-12-25', '2026-12-25'), { gueltig: true, kalendertage: 1, tage: 0, feiertage: [{ datum: '2026-12-25', name: '1. Weihnachtstag' }] });
  assert.equal(abwesenheitTage('Urlaub', '2026-12-28', '2026-12-31').tage, 4, 'Heiligabend/Silvester-Woche ohne Feiertag');
  assert.equal(abwesenheitTage(undefined, '2026-12-23', '2026-12-31').tage, 7, 'ohne Art = Urlaub');
});

test('Krank: jeder Kalendertag zählt (auch Feiertage); ungültig = 0', () => {
  assert.deepEqual(abwesenheitTage('Krank', '2026-12-23', '2026-12-31'), { gueltig: true, kalendertage: 9, tage: 9, feiertage: [] });
  assert.deepEqual(abwesenheitTage('Krank', '2026-12-31', '2026-12-23'), { gueltig: false, kalendertage: 0, tage: 0, feiertage: [] });
  assert.deepEqual(abwesenheitTage('Urlaub', '', ''), { gueltig: false, kalendertage: 0, tage: 0, feiertage: [] });
});

test('Kern der Feiertage steht wortgleich im Skript der Automation „Urlaubsantrag → Dienstplan“', () => {
  const kern = (text) => {
    const a = text.indexOf('// <feiertage-bw>');
    const e = text.indexOf('// </feiertage-bw>');
    assert.ok(a >= 0 && e > a, 'Markierungen fehlen');
    return text.slice(a, e);
  };
  const modul = readFileSync(new URL('../api/_feiertage.js', import.meta.url), 'utf8');
  const skript = readFileSync(new URL('../airtable/urlaubsantrag-dienstplan.js', import.meta.url), 'utf8');
  assert.equal(kern(skript), kern(modul));
});
