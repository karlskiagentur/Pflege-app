// Urlaubsantrag → Dienstplan – Skript der Airtable-Automation „Urlaubsantrag → Dienstplan“ (wflDo66OA0Z5QueuP).
// Quelle ist diese Datei im Repo: hier ändern, testen (tests/urlaubsantrag-dienstplan.test.mjs) und den Text
// unverändert in den Skript-Schritt der Automation übernehmen. Auslöser: Änderung von Status, Von, Bis,
// Mitarbeiter oder Art in „Mitarbeiter_Urlaub“; Eingabe recordId = ID des geänderten Eintrags.
//
// Ein GENEHMIGTER Eintrag steht im Dienstplan (Tabelle Besuche): je Kalendertag eine Zeile ohne Klient –
// genau wie vom Büro eingetragen (Wunsch Karl 07.11.2026: alle Kalendertage).
//   - Art „Urlaub“ (oder leer): „Urlaub“. Gesetzliche Feiertage (Baden-Württemberg) sind kein Urlaubstag
//     (Wunsch Karl 29.11.2026): dort steht „Feiertag“, der Name des Feiertags in „Tätigkeit“.
//   - Art „Krank“ (Krankmeldung aus der App, Wunsch Karl 29.11.2026): an jedem Tag „Krank“.
// Wird der Eintrag abgelehnt, zurückgestellt oder verkürzt, bekommen die von ihm angelegten Zeilen den Status
// „Abgesagt“ (archivieren statt löschen). Ändert sich die Art eines Tages (z. B. Urlaub → Krank), wird die
// Zeile umgestellt. Jede Zeile merkt sich im Feld „Urlaubsantrag“, zu welchem Eintrag sie gehört. Der Lauf
// rechnet den Soll-Stand jedes Mal neu aus – mehrfaches Laufen schadet nicht. Hat die Person an einem Tag
// schon eine andere Abwesenheit (z. B. Krank im Urlaub), legt er keine zweite an und nennt den Tag.
// Ruft keine externen Adressen auf.

const cfg = input.config();
const antragId = String(cfg.recordId || '');

const T = { antraege: 'tbltiTbieKAxp4pSQ', besuche: 'tblXJOSz4LaJCG10M', personal: 'tbl3pMfhOLYPsQ5jF' };
const A = {
  status: 'fldnWU2ly0Mjx4X4A', von: 'fld8fUNjcmMMGYKiJ', bis: 'fldWGqybNlIWqsq7A',
  name: 'fldI7FX7EX0ls8HZD', maId: 'fldBlIiOZsYoVsFlZ', rueckmeldung: 'fldabe8mHKckf9ts0',
  art: 'fld5lyDoJC2cOTpps',
};
const B = {
  pfleger: 'fldasrpKuOJ7zciaL', ersatz: 'fldKqMWl516aH3Rrc', datum: 'fldKTHjR3FGXwVy5y',
  abw: 'fldkAQXj5N2z59kB1', taetigkeit: 'fld2c1atVRcffslDA', status: 'fldVcwxrTmzYU1ko2',
  patient: 'fldAkYHFbY07NzCMi', antrag: 'fld9coRuR8oK73awh',
};
const P = { name: 'fld8SZxbFR0l5CpWt', aktiv: 'fldZMKSFJ73AkKtW6' };
const MAX_TAGE = 62; // Schutz vor Tippfehlern (z. B. falsches Jahr): längere Zeiträume trägt der Lauf nicht ein

const tA = base.getTable(T.antraege);
const tB = base.getTable(T.besuche);
const tP = base.getTable(T.personal);

const auswahl = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? String(v.name || '') : String(v || ''));
const text = (v) => String(v == null ? '' : v).trim();
const istDatum = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const datumDe = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const kurzDe = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const ids = (v) => (Array.isArray(v) ? v.map((x) => (x && x.id) || '').filter(Boolean) : []);
const stand = () => new Date().toLocaleString('de-DE', {
  timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

// <feiertage-bw>
// Ostersonntag nach der Gaußschen Osterformel (gregorianischer Kalender), als „JJJJ-MM-TT“.
function ostersonntag(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
  return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

// Kalendertag + n Tage („JJJJ-MM-TT“), in UTC gerechnet – ohne Sommerzeit-Fallen.
function tagPlus(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Gesetzliche Feiertage in Baden-Württemberg eines Jahres: [[„JJJJ-MM-TT“, Name], …] nach Datum.
function feiertageBW(jahr) {
  const ostern = ostersonntag(jahr);
  const j = String(jahr);
  return [
    [`${j}-01-01`, 'Neujahr'],
    [`${j}-01-06`, 'Heilige Drei Könige'],
    [tagPlus(ostern, -2), 'Karfreitag'],
    [tagPlus(ostern, 1), 'Ostermontag'],
    [`${j}-05-01`, 'Tag der Arbeit'],
    [tagPlus(ostern, 39), 'Christi Himmelfahrt'],
    [tagPlus(ostern, 50), 'Pfingstmontag'],
    [tagPlus(ostern, 60), 'Fronleichnam'],
    [`${j}-10-03`, 'Tag der Deutschen Einheit'],
    [`${j}-11-01`, 'Allerheiligen'],
    [`${j}-12-25`, '1. Weihnachtstag'],
    [`${j}-12-26`, '2. Weihnachtstag'],
  ].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

// Name des Feiertags an diesem Tag („JJJJ-MM-TT“), sonst ''. Fallen zwei auf einen Tag (z. B. 1. Mai und
// Christi Himmelfahrt 2008), stehen beide da.
function feiertagName(ymd) {
  const s = String(ymd || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  return feiertageBW(Number(s.slice(0, 4))).filter((f) => f[0] === s).map((f) => f[1]).join(' / ');
}
// </feiertage-bw>

// Alle Kalendertage von..bis (einschließlich), gerechnet in UTC ohne Zeitzonen-Fallen.
function kalendertage(von, bis) {
  const tage = [];
  for (let d = von; d <= bis && tage.length <= MAX_TAGE; d = tagPlus(d, 1)) tage.push(d);
  return tage;
}

async function inBloecken(liste, fn) {
  for (let i = 0; i < liste.length; i += 50) await fn(liste.slice(i, i + 50));
}

// Feld „Art“ (Urlaub/Krank, seit 29.11.2026). Fehlt es, gilt jeder Eintrag als Urlaub (wie bisher).
const artFeld = tA.fields.find((f) => f.id === A.art) || null;
// Gibt es im Dienstplan die Auswahl „Feiertag“? Sonst „Abwesend“ mit dem Feiertag als Grund (nie ein Fehler).
const abwFeld = tB.getField(B.abw);
const hatFeiertag = ((abwFeld.options && abwFeld.options.choices) || []).some((c) => c && c.name === 'Feiertag');

// Antrag frisch lesen (nicht aus dem Auslöser-Schnappschuss).
async function leseAntrag() {
  const r = await tA.selectRecordAsync(antragId);
  if (!r) return null;
  return {
    status: auswahl(r.getCellValue(A.status)),
    von: text(r.getCellValue(A.von)),
    bis: text(r.getCellValue(A.bis)),
    name: text(r.getCellValue(A.name)),
    maId: text(r.getCellValue(A.maId)),
    art: artFeld && auswahl(r.getCellValue(artFeld)) === 'Krank' ? 'Krank' : 'Urlaub',
  };
}
const signatur = (a) => (a ? [a.status, a.von, a.bis, a.name, a.maId, a.art].join('|') : '');

// Soll eines Tages: Auswahl in „Abwesend/Urlaub“ und Text für „Tätigkeit“.
function sollTag(art, d) {
  if (art === 'Krank') return { abw: 'Krank', taetigkeit: 'Krank' };
  const feiertag = feiertagName(d);
  if (feiertag) return hatFeiertag ? { abw: 'Feiertag', taetigkeit: feiertag } : { abw: 'Abwesend', taetigkeit: `Feiertag (${feiertag})` };
  return { abw: 'Urlaub', taetigkeit: 'Urlaub' };
}

// Mitarbeiter: zuerst Mitarbeiter_ID (setzt die App), sonst exakter Kurzname wie im Reiter „Mitarbeiter“.
async function findeMitarbeiter(a) {
  if (/^rec[A-Za-z0-9]{14}$/.test(a.maId)) {
    const r = await tP.selectRecordAsync(a.maId);
    if (r) return { id: r.id, perName: false };
  }
  if (!a.name) return null;
  const alle = (await tP.selectRecordsAsync({ fields: [P.name, P.aktiv] })).records;
  const treffer = alle.filter((r) => text(r.getCellValue(P.name)).toLowerCase() === a.name.toLowerCase());
  const aktive = treffer.filter((r) => !!r.getCellValue(P.aktiv));
  const r = aktive.length === 1 ? aktive[0] : (treffer.length === 1 ? treffer[0] : null);
  return r ? { id: r.id, perName: true } : null;
}

// Gleicht den Dienstplan mit dem Eintrag ab. Gibt die Rückmeldung für den Eintrag zurück.
async function abgleichen(a) {
  const genehmigt = a.status === 'Genehmigt';
  const ma = await findeMitarbeiter(a);

  // Bei genehmigtem Eintrag mit unklaren Angaben nichts ändern – nur Hinweis.
  if (genehmigt) {
    if (!ma) return { text: 'Mitarbeiter nicht gefunden – Name bitte genau wie im Reiter „Mitarbeiter“ eintragen (Kurzform „Vorname N.“). Nichts im Dienstplan geändert.' };
    if (!istDatum(a.von) || !istDatum(a.bis)) return { text: `Von und Bis bitte eintragen – erst dann kommt ${a.art === 'Krank' ? '„Krank“' : 'der Urlaub'} in den Dienstplan.` };
    if (a.bis < a.von) return { text: 'Bis liegt vor Von – bitte prüfen. Nichts im Dienstplan geändert.' };
  }
  const tage = genehmigt ? kalendertage(a.von, a.bis) : [];
  if (tage.length > MAX_TAGE) return { text: `Zeitraum länger als ${MAX_TAGE} Tage – bitte Von/Bis prüfen. Nichts im Dienstplan geändert.` };
  const soll = new Map(tage.map((d) => [d, sollTag(a.art, d)]));

  const alle = (await tB.selectRecordsAsync({
    fields: [B.pfleger, B.ersatz, B.datum, B.abw, B.status, B.patient, B.antrag, B.taetigkeit],
  })).records;
  const datum = (r) => text(r.getCellValue(B.datum));
  const aktiv = (r) => auswahl(r.getCellValue(B.status)) !== 'Abgesagt';
  const vonAntrag = (r) => text(r.getCellValue(B.antrag));
  const ohneKlient = (r) => ids(r.getCellValue(B.patient)).length === 0;
  const gehoertZu = (r, maId) => ids(r.getCellValue(B.pfleger)).includes(maId);
  const abwVon = (r) => auswahl(r.getCellValue(B.abw));

  const archivieren = [];   // eigene Zeilen, die nicht mehr gelten -> „Abgesagt“
  const aendern = [];       // eigene Zeilen: wieder „Bestätigt“ und/oder andere Art (z. B. Urlaub -> Feiertag)
  const doppelte = [];      // zweite aktive eigene Zeile am selben Tag (gleichzeitige Läufe) -> entfernen
  const abgedeckt = new Set();

  const passend = new Map();
  for (const r of alle) {
    if (vonAntrag(r) !== antragId) continue;
    const d = datum(r);
    if (ma && soll.has(d) && gehoertZu(r, ma.id)) {
      if (!passend.has(d)) passend.set(d, []);
      passend.get(d).push(r);
    } else if (aktiv(r)) {
      archivieren.push(r.id);
    }
  }
  for (const [d, zeilen] of passend) {
    zeilen.sort((x, y) => (x.id < y.id ? -1 : 1));
    const aktive = zeilen.filter(aktiv);
    const behalten = aktive[0] || zeilen[0];
    const s = soll.get(d);
    const felder = {};
    if (!aktiv(behalten)) felder[B.status] = { name: 'Bestätigt' };
    if (abwVon(behalten) !== s.abw) {
      felder[B.abw] = { name: s.abw };
      felder[B.taetigkeit] = s.taetigkeit;
    }
    if (Object.keys(felder).length) aendern.push({ id: behalten.id, fields: felder });
    for (const r of aktive) if (r.id !== behalten.id) doppelte.push(r.id);
    abgedeckt.add(d);
  }

  const neu = [];
  const uebernehmen = [];   // vom Büro eingetragene Zeile derselben Art ohne Antrag -> gehört ab jetzt zum Eintrag
  const andersBelegt = [];  // Tag hat schon eine andere Abwesenheit (z. B. Krank im Urlaub) -> nichts anlegen
  let andererAntrag = 0;    // Tag schon durch einen anderen Eintrag derselben Art belegt
  for (const d of tage) {
    if (abgedeckt.has(d)) continue;
    const s = soll.get(d);
    const vorhanden = alle.filter((r) => datum(r) === d && gehoertZu(r, ma.id) && ohneKlient(r) && aktiv(r)
      && abwVon(r) !== '' && vonAntrag(r) !== antragId);
    const gleich = vorhanden.find((r) => abwVon(r) === s.abw);
    if (gleich) {
      if (vonAntrag(gleich)) andererAntrag++;
      else uebernehmen.push(gleich.id);
      continue;
    }
    if (vorhanden.length) { andersBelegt.push(d); continue; }
    neu.push({ fields: {
      [B.pfleger]: [{ id: ma.id }], [B.datum]: d, [B.abw]: { name: s.abw },
      [B.taetigkeit]: s.taetigkeit, [B.status]: { name: 'Bestätigt' }, [B.antrag]: antragId,
    } });
  }

  await inBloecken(neu, (teil) => tB.createRecordsAsync(teil));
  const updates = [
    ...archivieren.map((id) => ({ id, fields: { [B.status]: { name: 'Abgesagt' } } })),
    ...aendern,
    ...uebernehmen.map((id) => ({ id, fields: { [B.antrag]: antragId } })),
  ];
  await inBloecken(updates, (teil) => tB.updateRecordsAsync(teil));
  await inBloecken(doppelte, (teil) => tB.deleteRecordsAsync(teil));

  // Einsätze mit Klient an diesen Tagen (als Pfleger oder Vertretung) -> Hinweis fürs Büro.
  const konflikte = genehmigt && ma ? [...new Set(alle
    .filter((r) => soll.has(datum(r)) && !ohneKlient(r) && aktiv(r)
      && (gehoertZu(r, ma.id) || ids(r.getCellValue(B.ersatz)).includes(ma.id)))
    .map(datum))].sort() : [];

  let rueck;
  if (genehmigt) {
    const zeitraum = tage.length === 1 ? datumDe(a.von) : `${kurzDe(a.von)}–${datumDe(a.bis)}`;
    if (a.art === 'Krank') {
      rueck = `Im Dienstplan: Krank, ${tage.length} ${tage.length === 1 ? 'Tag' : 'Tage'} (${zeitraum})`;
    } else {
      const feiertage = tage.filter((d) => soll.get(d).abw !== 'Urlaub');
      const u = tage.length - feiertage.length;
      rueck = `Im Dienstplan: ${u} ${u === 1 ? 'Urlaubstag' : 'Urlaubstage'} (${zeitraum})`;
      if (feiertage.length) {
        rueck += ` · Feiertag, kein Urlaubstag: ${feiertage.map((d) => `${kurzDe(d)} ${feiertagName(d)}`).join(', ')}`;
      }
    }
    if (andersBelegt.length) rueck += ` · Schon anders eingetragen: ${andersBelegt.map(kurzDe).join(', ')} – bitte prüfen`;
    if (konflikte.length) rueck += ` · Achtung: Einsätze am ${konflikte.map(kurzDe).join(', ')} – Vertretung klären`;
  } else if (archivieren.length) {
    rueck = `Nicht genehmigt – ${archivieren.length} ${archivieren.length === 1 ? 'Tag' : 'Tage'} im Dienstplan auf „Abgesagt“ gesetzt`;
  } else {
    rueck = a.status === 'Abgelehnt' ? 'Nicht im Dienstplan (abgelehnt)' : '';
  }
  return {
    text: rueck,
    maIdNachtragen: ma && ma.perName && !a.maId ? ma.id : '',
    zahlen: { neu: neu.length, archiviert: archivieren.length, geaendert: aendern.length,
      uebernommen: uebernehmen.length, doppelt: doppelte.length, andererAntrag,
      andersBelegt: andersBelegt.length, konflikte: konflikte.length },
  };
}

async function main() {
  let a = await leseAntrag();
  if (!a) { output.set('ergebnis', 'Antrag nicht gefunden'); return; }
  let ergebnis = null;
  // Bis zu 3 Durchgänge: Ändert sich der Eintrag während des Laufs, gilt der neueste Stand.
  for (let i = 0; i < 3; i++) {
    ergebnis = await abgleichen(a);
    const danach = await leseAntrag();
    if (!danach) { output.set('ergebnis', 'Antrag während des Laufs gelöscht'); return; }
    if (signatur(danach) === signatur(a)) break;
    a = danach;
  }
  const felder = { [A.rueckmeldung]: ergebnis.text ? `${ergebnis.text} · Stand ${stand()}` : '' };
  if (ergebnis.maIdNachtragen) felder[A.maId] = ergebnis.maIdNachtragen; // dann sieht der Mitarbeiter den Eintrag auch in der App
  await tA.updateRecordAsync(antragId, felder);
  output.set('ergebnis', JSON.stringify({ rueckmeldung: ergebnis.text, ...(ergebnis.zahlen || {}) }));
}

await main();
