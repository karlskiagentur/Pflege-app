// Schutzbremse gegen Dauer-Aufrufe (Vorgabe Karl 30.12.2026): Ein Bot – oder jemand, der dauernd klickt oder sich
// anzumelden versucht – soll weder das Monatskontingent von Airtable noch das Tageskontingent der E-Mails leeren.
//
// Die normale Nutzung merkt davon nichts. Gezählt wird nur, was es dort nicht gibt: erfundene Sitzungsschlüssel,
// lange Reihen von Anmeldeversuchen, Aufrufe mit unbekannten Datensätzen und ein einzelnes Konto, das hunderte Male
// hintereinander lädt. Greift eine Bremse, antwortet der Server, ohne Airtable zu fragen – und nie mit „abgemeldet“:
// Das würde eine App mit gültiger Sitzung hinauswerfen.
//
// Die Zähler liegen im Arbeitsspeicher der laufenden Funktion: kein neuer Dienst, keine Adresse wird gespeichert oder
// gemailt. Das reicht, weil ein Dauer-Angriff die Funktion wach hält. Die gröbere Sperre davor (Anfragen je Adresse)
// ist die Firewall bei Vercel. Was tun, wenn die Bremse meldet: claude/Schutzbremse.md
//
// Diese Datei enthält nur Zähler und Grenzen; angewendet werden sie in api/_lib.js.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const MINUTE = 60 * 1000;
export const STUNDE = 60 * MINUTE;

// Bewusst weit über der normalen Nutzung. Zum Vergleich, Dezember 2026: sonst höchstens 7 Anmeldungen in einer Stunde
// (einmal hat jemand 30-mal vergeblich getippt), höchstens 88 Aufrufe am ganzen Tag von einem Internetanschluss.
export const GRENZE = Object.freeze({
  schluessel: 20,        // unbekannte Sitzungsschlüssel je Schnittstelle in 10 Minuten
  konto: 400,            // Aufrufe eines angemeldeten Kontos je Schnittstelle in 6 Stunden
  anlegen: 60,           // … wenn die Schnittstelle etwas anlegt (und damit E-Mails auslöst)
  anmeldungNummer: 20,   // Anmeldeversuche mit derselben Nummer in 15 Minuten, auch gelungene
  anmeldung: 40,         // Fehlversuche von einem Anschluss in 15 Minuten (auch eine Schulung im Büro-WLAN läuft durch)
  anmeldungGesamt: 150,  // Fehlversuche insgesamt in 15 Minuten
  datensatz: 20,         // unbekannte Datensätze von einem Anschluss in 10 Minuten
  datensatzGesamt: 100,  // unbekannte Datensätze insgesamt in 10 Minuten
  alarmeJeTag: 20,       // Alarm-Mails einer Funktion in 24 Stunden (Kontingent: 100 am Tag für alles)
  alarmeJeAnschluss: 5,  // davon aus Fehlermeldungen der Apps, je Anschluss und Stunde
  bremsMailsJeTag: 5,    // Mails der Schutzbremse selbst, je Funktion in 24 Stunden
});

// Zählt je Schlüssel in einem festen Zeitfenster ab dem ersten Ereignis. Höchstens „max“ Schlüssel, das älteste
// Fenster fällt zuerst heraus: Auch ein Angriff mit immer neuen Adressen füllt den Arbeitsspeicher nicht.
export function zaehler(fensterMs, max = 5000) {
  const fenster = new Map(); // Schlüssel -> { ab, anzahl }
  const laufendes = (schluessel) => {
    const f = fenster.get(schluessel);
    return f && Date.now() - f.ab < fensterMs ? f : null;
  };
  return {
    stand(schluessel) { const f = laufendes(schluessel); return f ? f.anzahl : 0; },
    plus(schluessel) {
      let f = laufendes(schluessel);
      if (!f) {
        f = { ab: Date.now(), anzahl: 0 };
        fenster.delete(schluessel); // neu einreihen, damit die Reihenfolge dem Alter entspricht
        fenster.set(schluessel, f);
        if (fenster.size > max) fenster.delete(fenster.keys().next().value);
      }
      f.anzahl += 1;
      return f.anzahl;
    },
    minus(schluessel) { const f = laufendes(schluessel); if (f && f.anzahl > 0) f.anzahl -= 1; },
    leeren() { fenster.clear(); },
  };
}

// Gekürzter Prüfwert: So liegen weder Sitzungsschlüssel noch Internetadressen im Klartext im Arbeitsspeicher.
export const pruefwert = (text) => createHash('sha256').update(String(text)).digest('base64url').slice(0, 22);

// Sitzungsschlüssel: 40 zufällige Zeichen wie bisher, dahinter ein Siegel aus 16 Zeichen. Der Server erkennt daran
// ohne Airtable-Abfrage, dass er den Schlüssel selbst ausgestellt hat – wer sich mitten in einem Angriff neu anmeldet,
// kommt deshalb sofort durch. Das Siegel ist nur ein Vorrang und nie ein Ausweis: Ob die Sitzung gilt, sagt allein der
// Datensatz in Airtable. Ältere Schlüssel ohne Siegel und solche, deren Geheimnis inzwischen gewechselt hat, bleiben gültig.
const siegel = (zufall, geheimnis) => createHmac('sha256', `sitzungssiegel ${geheimnis}`).update(zufall).digest('base64url').slice(0, 16);
export function neuerSchluessel(geheimnis) {
  const zufall = randomBytes(30).toString('base64url');
  return zufall + siegel(zufall, geheimnis);
}
export function selbstAusgestellt(schluessel, geheimnis) {
  if (!geheimnis || !/^[A-Za-z0-9_-]{56}$/.test(schluessel)) return false;
  return timingSafeEqual(Buffer.from(schluessel.slice(40)), Buffer.from(siegel(schluessel.slice(0, 40), geheimnis)));
}

// Der Internetanschluss, von dem die Anfrage kommt, als Prüfwert. Vercel setzt den Kopf selbst und überschreibt einen
// mitgeschickten Wert, er lässt sich also nicht fälschen. Ohne Kopf (lokal, Tests) leer: Dann zählt kein Anschluss.
export function anschluss(req) {
  const h = (req && req.headers) || {};
  const adresse = String(h['x-real-ip'] || h['x-forwarded-for'] || '').split(',')[0].trim();
  return adresse ? pruefwert(adresse) : '';
}

// Name der Schnittstelle („app-data“) aus der Adresse der Anfrage. Bei Vercel hat jede ihren eigenen Arbeitsspeicher;
// der Name sorgt dafür, dass auch dort getrennt gezählt wird, wo alle in einem Prozess laufen (Prüfstand).
export function schnittstelle(req) {
  const m = /^\/+api\/+([a-z0-9_-]+)/i.exec(String((req && req.url) || ''));
  return m ? m[1].toLowerCase() : '';
}

// Fehler der Schutzbremse. Status 429: sendError macht daraus „Bitte kurz erneut versuchen“ (503) ohne Alarm.
export const gebremst = () => Object.assign(new Error('Schutzbremse'), { status: 429 });
