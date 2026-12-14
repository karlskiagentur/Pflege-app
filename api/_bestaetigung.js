// Terminanfrage an den Klienten: Die Pflegekraft erfährt erst NACH der Bestätigung davon.
// Wunsch der Geschäftsleitung (14.12.2026) - Regel und Haken „MA_Meldung_offen“ stehen in api/_freigabe.js.
//
// Zwei Aufgaben. Beide dürfen den eigentlichen Vorgang nie stören: kein Fehler nach außen, Alarm an den Betreiber.
//   nachBestaetigungMelden  Der Klient hat in seiner App auf „Termin ok“ getippt (/api/service-submit): Die
//                           eingeplante Pflegekraft bekommt jetzt ihre Meldung „Neuer Einsatz“ (Push, ein Tipp
//                           öffnet den Tagesplan), das Büro wie bei jedem Push eine Info-Kopie.
//   meldungenAbhaken        Das Büro hat eine Anfrage von Hand auf „Bestätigt“ gestellt, ohne „Senden“ zu drücken:
//                           Die Pflegekraft sieht den Einsatz dann in ihrer App. Sobald er dorthin ausgeliefert
//                           ist (/api/ma-termine), kennt sie ihn - der Haken kommt weg. Damit gilt eine spätere
//                           Absage wieder als Absage eines bekannten Einsatzes (Push „Einsatz abgesagt“).
// Drückt das Büro nach einem Anruf „Bestätigt“ UND „Senden“, meldet wie immer api/push-event.js.
import { airtable, sendInfoCopy, reportError, TABLES } from './_lib.js';
import { pushAnMitarbeiter, mitarbeiterEinsatzText } from './_push.js';
import { MELDUNG_OFFEN, meldungOffen, anfrageLaeuft, einsatzTag, heuteBerlin } from './_freigabe.js';

// So lange darf die Meldung an die Pflegekraft höchstens dauern. Danach bekommt der Klient seine Antwort
// („Termin angenommen“) trotzdem - gespeichert ist die Bestätigung da längst.
export const MELDE_FRIST_MS = 6000;
// Höchstens so viele Haken je Abruf abhaken (hält den Abruf kurz; der Rest folgt beim nächsten Abruf).
export const ABHAKEN_HOECHSTENS = 5;

const linkIds = (v) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean))];
const fehlerText = (e) => String((e && e.message) || e).slice(0, 300);

// Mitarbeiter-Datensatz laden; inzwischen gelöscht (404) -> null. Alles andere wirft.
async function mitarbeiterLaden(id) {
  try {
    return await airtable(`${TABLES.PERSONAL}/${id}`);
  } catch (e) {
    if (e && e.status === 404) return null;
    throw e;
  }
}

async function melden(fields, jetzt) {
  const f = fields && typeof fields === 'object' ? fields : {};
  // Bestätigung eines vergangenen Termins: keine Meldung „Neuer Einsatz“ mehr.
  const tag = einsatzTag(f);
  if (tag && tag < heuteBerlin(jetzt)) return { gemeldet: 0, grund: 'Termin liegt in der Vergangenheit' };
  const ids = linkIds([...linkIds(f.Pfleger), ...linkIds(f.Pfleger_Ersatz)]);
  if (ids.length === 0) return { gemeldet: 0, grund: 'Kein Mitarbeiter eingeplant' };
  // Für die Pflegekraft ist der Einsatz neu - sie hat bisher nichts davon gesehen.
  const ma = mitarbeiterEinsatzText('Neu', f);
  let gemeldet = 0;
  let fehler = null;
  for (const id of ids) {
    try {
      const person = await mitarbeiterLaden(id);
      // pushAnMitarbeiter prüft selbst: nur aktive Mitarbeiter mit Push-Abo.
      if (person && (await pushAnMitarbeiter(person, ma.titel, ma.text, 'plan')).gesendet) gemeldet += 1;
    } catch (e) {
      fehler = e; // die übrigen Empfänger trotzdem versuchen
    }
  }
  // Info-Kopie ans Büro wie bei jedem ausgelösten Push (api/push-event.js): exakter Push-Text, keine PINs/Token.
  if (gemeldet > 0) {
    await sendInfoCopy('📩 Info-Kopie: Termin bestätigt',
      `Empfänger: zugeteilter Mitarbeiter\nAnlass: Der Klient hat den Termin in der App bestätigt.\n\n${ma.titel}: ${ma.text}`);
  }
  return fehler ? { gemeldet, fehler } : { gemeldet };
}

/**
 * Der Klient hat eine Terminanfrage des Büros bestätigt: Meldung „Neuer Einsatz“ an die eingeplante Pflegekraft.
 * besuch: der Einsatz, wie er VOR der Bestätigung geladen wurde (Status und Haken sind da schon gespeichert).
 * Wirft nie und wartet höchstens fristMs. Ergebnis: { gemeldet, grund? } - gemeldet = Zahl der zugestellten Pushs.
 */
export async function nachBestaetigungMelden(besuch, { jetzt = Date.now(), fristMs = MELDE_FRIST_MS } = {}) {
  let wecker;
  try {
    const frist = new Promise((fertig) => { wecker = setTimeout(() => fertig({ gemeldet: 0, zuLangsam: true }), fristMs); });
    // Promise.race hört beiden zu: Scheitert der Auftrag erst nach der Frist, bleibt das folgenlos.
    const ergebnis = await Promise.race([melden(besuch && besuch.fields, jetzt), frist]);
    if (ergebnis.zuLangsam) {
      reportError('api/service-submit', `Termin bestätigt, aber die Meldung an die Pflegekraft dauerte länger als ${fristMs} ms - bitte prüfen, ob sie angekommen ist`, {});
      return { gemeldet: 0, grund: 'Zeit überschritten' };
    }
    if (ergebnis.fehler) {
      reportError('api/service-submit', `Termin bestätigt, aber die Meldung an die Pflegekraft ist fehlgeschlagen: ${fehlerText(ergebnis.fehler)}`,
        { status: ergebnis.fehler && ergebnis.fehler.status, gemeldet: ergebnis.gemeldet });
      return { gemeldet: ergebnis.gemeldet, grund: 'Fehler beim Melden' };
    }
    return ergebnis;
  } catch (e) {
    // Sicherheitsnetz für Unerwartetes (Zustellfehler je Empfänger fängt melden() selbst ab, siehe oben).
    try { reportError('api/service-submit', `Meldung an die Pflegekraft nach der Bestätigung: ${fehlerText(e)}`, {}); } catch (_) { /* nie stören */ }
    return { gemeldet: 0, grund: 'Fehler beim Melden' };
  } finally {
    clearTimeout(wecker);
  }
}

/**
 * Bestätigte Einsätze, die gerade an die App der Pflegekraft gehen und deren Haken noch steht: Haken entfernen.
 * termine: die Einsätze, die /api/ma-termine ausliefert (schon nach Sichtbarkeit gefiltert).
 * Wirft nie. Ergebnis: Zahl der entfernten Haken.
 */
export async function meldungenAbhaken(termine) {
  try {
    const faellig = (Array.isArray(termine) ? termine : [])
      .filter((t) => t && typeof t.id === 'string' && meldungOffen(t.fields) && !anfrageLaeuft(t.fields))
      .slice(0, ABHAKEN_HOECHSTENS);
    if (faellig.length === 0) return 0;
    let entfernt = 0;
    let fehler = null;
    for (const t of faellig) {
      try {
        await airtable(`${TABLES.BESUCHE}/${t.id}`, { method: 'PATCH', body: JSON.stringify({ fields: { [MELDUNG_OFFEN]: false } }) });
        entfernt += 1;
      } catch (e) {
        fehler = e;
      }
    }
    if (fehler) {
      reportError('api/ma-termine', `Besuche: Haken ${MELDUNG_OFFEN} ließ sich nicht entfernen: ${fehlerText(fehler)}`, { status: fehler.status, entfernt });
    }
    return entfernt;
  } catch (e) {
    try { reportError('api/ma-termine', `Haken ${MELDUNG_OFFEN} abhaken: ${fehlerText(e)}`, {}); } catch (_) { /* nie stören */ }
    return 0;
  }
}
