// Rücksicht auf die Grenze von Airtable: höchstens 5 Anfragen je Sekunde und Base, sonst 30 Sekunden Sperre - für beide
// Apps. Genutzt von den Hooks, die mehrere Schreibzugriffe hintereinander brauchen (api/zugangsbrief.js,
// api/_terminantwort.js). Reine Logik ohne Netz.

/**
 * Liefert eine Funktion, die zwischen zwei Durchläufen mindestens abstandMs() Millisekunden lässt –
 * gemessen von Beginn zu Beginn, ohne unnötiges Warten. Uhr und Warten sind austauschbar, damit die
 * Tests ohne echte Wartezeit und unabhängig von der Auslastung des Rechners laufen.
 */
export function taktgeber(abstandMs, uhr = () => Date.now(), warte = (ms) => new Promise((fertig) => { setTimeout(fertig, ms); })) {
  let letzter = -Infinity;
  return async function imTakt() {
    const rest = letzter + abstandMs() - uhr();
    if (rest > 0) await warte(rest);
    letzter = uhr();
  };
}

/**
 * Warteschlange: Aufträge in derselben Server-Instanz laufen nacheinander, nie gleichzeitig. Ein gescheiterter
 * Auftrag hält die folgenden nicht auf (sein Fehler geht nur an den eigenen Aufrufer).
 */
export function warteschlange() {
  let schlange = Promise.resolve();
  return function nacheinander(arbeit) {
    const lauf = schlange.then(arbeit);
    schlange = lauf.catch(() => {});
    return lauf;
  };
}
