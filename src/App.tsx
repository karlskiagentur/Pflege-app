import React, { useState, useEffect, useRef } from 'react';
import {
  LayoutDashboard, CalendarDays, Phone, User, RefreshCw, FileText,
  X, Upload, Mic, LogOut, Calendar as CalendarIcon,
  ChevronRight, Send, Euro, FileCheck, Plane, Play, Plus,
  CheckCircle2, Circle, ChevronDown, ChevronUp, Check, PlusCircle, AlertCircle, History, Bell, AlertTriangle, ExternalLink, Clock,
  Flag, UserX, CalendarX, MoreHorizontal, Download, Eye, PenLine, RotateCcw, MapPin, Navigation,
  CalendarOff, Thermometer, Info, Pin, Megaphone
} from 'lucide-react';

import { subscribeToPush, isPushSubscribed, subscribeMitarbeiter, VAPID_APP_SERVER_KEY, pushVomKontoLoesen, pushAboUebernehmen } from './push';
import { reportClientError, fetchWithTimeout } from './report';
import { anmeldeFehlerText } from './anmeldung';
// Erstes Laden nach der Anmeldung und beim Öffnen: nichts zeigen, was sich mit den Daten gleich wieder ändert.
import { ersteLadung, LADEKARTE_HOECHSTENS_MS } from './laden';
import { dateiVorbereiten, UploadFehler, ZU_GROSS_TEXT } from './upload';
import PdfVorschau from './PdfVorschau';
// Startseite vor der Anmeldung („Rundum umsorgt“) mit der Auswahl Klient/Mitarbeiter.
import Startseite from './Startseite';
import {
  zielAusAdresse, istPushZiel, ladeJson, speichereJson, einsatzStand, einsatzMarken, neueSchluessel,
  gesehenErgaenzen, datumMs, anzeigeZeit, type PushZiel, type EinsatzMarke,
} from './neuigkeiten';
// Abrechnungszeitraum (27. bis 26.) – dieselbe Regel wie Stundenzettel und Monatslauf auf dem Server.
import { abrechnungszeitraum, abrechnungsmonatFuer, monatPlus, imZeitraum, zeitraumText, abwesenheitsMinuten, abwesenheitBezahlt, abrechnenOhneLohn, einsaetzeAbgesagtText } from '../api/_abrechnung';
import { bezahlteAusfallTage, type BezahlterAusfallTag } from '../api/_zeitkonto';
// Reiter „Adressen“ (Meine Klienten) und der Google-Maps-Link zu einer Adresse.
import { klientenSicher, mapsUrl } from './klienten';
// Neue App-Version: Mitarbeiter-App startet beim Zurückkehren von selbst neu (oder zeigt den Hinweis).
import { bundleAus, maInArbeit, neustartVormerken, reiterMerken, reiterNachNeustart, sitzungsSpeicher } from './version';
// Reiter „Abwesenheit“: Urlaub (ohne Feiertage) oder Krank melden – Texte und Prüfungen.
import { ABWESENHEIT_ARTEN, artVon, statusText, statusFarbe, tageText, vorschauText, eingabeFehler, heuteLokal, type AbwesenheitArt } from './abwesenheit';
// Besuchs-Planer der Klienten-App: Anfrage des Büros annehmen oder ändern, abgesagte Termine ohne Knöpfe.
import { terminKarte, terminAnstehend, terminVergangen, anfrageVomBuero, textVomBuero, ueberholteAntworten } from './termine';
// Hinweise des Büros für die Pflegekraft: Einsatzhinweis (einmalig, am Einsatz) und Kundenhinweis (dauerhaft, beim
// Klienten) – nur Mitarbeiter-App.
import { einsatzHinweis, kundenHinweis, kundenHinweiseNachKlient } from '../api/_hinweis';
// Status-Karte der Klienten-Startseite: Leistungsgruppe des Klienten (Spalte hieß bisher „Pflegegrad“).
import { statusKarte } from './leistungsgruppe';
// News der Klienten-App: Reiter „News“ ganz rechts und Banner auf der Startseite.
import {
  newsListe, startBilder, reiterBilder, bildAlt, bildKlassen, telLink, absaetze, startAbsaetze, neueNews, bildMasse, newsGesehenSchluessel,
  NEWS_REITER, NEWS_REITER_NAME, NEWS_ABSCHNITT, NEWS_STEG_KLASSEN, type NewsEintrag, type NewsBild, type NewsAbsatz,
  // Infovideo im Reiter „News“ + kleiner Hinweis auf der Startseite
  startBanner, startVideo, videoMasse, videoFehlerMelden, videoAdresse, eckenKlassen, newsKartenId, videoFehlerSchluessel,
  NEWS_VIDEO_HINWEIS, NEWS_VIDEO_KLASSEN, type NewsVideo,
} from './news';

// Tipp auf einen Push öffnet die App mit /?ziel=… (public/sw.js): beim Start einmal lesen.
const START_ZIEL: PushZiel | null = typeof window !== 'undefined' ? zielAusAdresse(window.location.search) : null;
// Nach einem automatischen Neustart wegen neuer Version denselben Reiter wieder öffnen (src/version.ts).
const START_REITER = typeof window !== 'undefined' ? reiterNachNeustart(sitzungsSpeicher()) : null;
const TAG_MS = 24 * 60 * 60 * 1000;
const VOLL_ABSTAND_MS = 10 * 60 * 1000;   // Mitteilungen/Lohn höchstens alle 10 Min. mitladen
// Was auf dem Gerät als gesehen gemerkt wird (nur IDs/Prüfwerte, siehe neuigkeiten.ts).
type MaGesehen = { termine: Record<string, string> | null; mitteilungen: string[] | null; lohn: string[] | null };
const MA_GESEHEN_LEER: MaGesehen = { termine: null, mitteilungen: null, lohn: null };
const maGesehenSchluessel = (id: string) => `wl_ma_gesehen_${id}`;
const patGesehenSchluessel = (id: string) => `wl_pat_gesehen_${id}`;
function maGesehenLaden(id: string | null): MaGesehen {
  if (!id) return MA_GESEHEN_LEER;
  const g = ladeJson<any>(maGesehenSchluessel(id), null);
  return {
    termine: g && g.termine && typeof g.termine === 'object' && !Array.isArray(g.termine) ? g.termine : null,
    mitteilungen: g && Array.isArray(g.mitteilungen) ? g.mitteilungen : null,
    lohn: g && Array.isArray(g.lohn) ? g.lohn : null,
  };
}
const heuteBeginn = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const maTabFuerZiel = (z: PushZiel | null): 'uebersicht' | 'tagesplan' | 'lohn' | null =>
  z === 'plan' ? 'tagesplan' : z === 'lohn' ? 'lohn' : z === 'nachrichten' ? 'uebersicht' : null;
const patTabFuerZiel = (z: PushZiel | null): string | null =>
  z === 'termine' ? 'planer' : z === 'dokumente' ? 'hochladen' : z === 'nachrichten' ? 'dashboard' : null;

// Alle Patienten-Schreibpfade laufen jetzt über /api (Vercel) statt n8n.
// (n8n wird dadurch für die App überflüssig.)

// Dateien für JSON-Uploads (Base64, Fotos verkleinert): src/upload.ts

// Canvas auf den tatsächlich bemalten Bereich zuschneiden (kein leerer Rand),
// damit das PNG später proportional klein in die Box passt. null = leer.
function trimSignature(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d')!;
  const { width, height } = canvas;
  const img = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = 0, maxY = 0, found = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (img[(y * width + x) * 4 + 3] > 10) {
        found = true;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (!found) return null;
  const pad = 8;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(width, maxX + pad); maxY = Math.min(height, maxY + pad);
  const w = maxX - minX, h = maxY - minY;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d')!.drawImage(canvas, minX, minY, w, h, 0, 0, w, h);
  return out.toDataURL('image/png');
}

// Signaturfeld: Canvas an die angezeigte Größe gekoppelt (scharf + korrekte
// Koordinaten, auch im Querformat). Meldet die zugeschnittene Zeichnung per onChange.
function SignaturePad({ onChange, clearRef }: { onChange: (dataUrl: string | null) => void; clearRef?: React.MutableRefObject<(() => void) | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const hasDrawn = useRef(false);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const resize = () => {
      const r = c.getBoundingClientRect();
      c.width = r.width;
      c.height = r.height;
      // Zeichnung geht beim Umbrechen/Drehen verloren -> Eltern-State leeren
      if (hasDrawn.current) { hasDrawn.current = false; onChange(null); }
    };
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
    };
  }, []);

  const getPos = (e: any) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const point = e.touches ? e.touches[0] : e;
    return { x: point.clientX - rect.left, y: point.clientY - rect.top };
  };
  const start = (e: any) => { drawing.current = true; draw(e); };
  const end = () => {
    drawing.current = false;
    canvasRef.current!.getContext('2d')!.beginPath();
    // Zugeschnittene Signatur senden (nur bemalter Bereich, kein leerer Rand)
    if (hasDrawn.current) onChange(trimSignature(canvasRef.current!));
  };
  const draw = (e: any) => {
    if (!drawing.current) return;
    e.preventDefault();
    hasDrawn.current = true;
    const ctx = canvasRef.current!.getContext('2d')!;
    const { x, y } = getPos(e);
    ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#1a1a1a';
    ctx.lineTo(x, y); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y);
  };
  const clear = () => {
    const c = canvasRef.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    hasDrawn.current = false;
    onChange(null);
  };
  // "Löschen" liegt im Modal (eine Button-Reihe) und ruft hierüber clear auf
  if (clearRef) clearRef.current = clear;

  return (
    <canvas ref={canvasRef}
      className="border-2 border-dashed border-[#e0dccf] rounded-2xl bg-white touch-none w-full h-full min-h-[120px]"
      onMouseDown={start} onMouseMove={draw} onMouseUp={end} onMouseLeave={end}
      onTouchStart={start} onTouchMove={draw} onTouchEnd={end} />
  );
}

// --- HELFER ---
const unbox = (val: any): string => {
  if (val === undefined || val === null) return "";
  if (Array.isArray(val) && val.length > 0) return unbox(val[0]);
  if (Array.isArray(val) && val.length === 0) return "";
  if (typeof val === 'object') return "";
  return String(val);
};

const getValue = (item: any, fieldName: string) => {
    if (!item) return "";
    if (item[fieldName] !== undefined) return unbox(item[fieldName]);
    if (item.fields && item.fields[fieldName] !== undefined) return unbox(item.fields[fieldName]);
    return "";
};

// Anzeige-Variante: ein leerer Wert wird als "-" dargestellt. Lücken aus der
// Klientenliste bleiben in Airtable bewusst leer; der zuständige Pflegedienst-
// Mitarbeiter kann sie später ergänzen. Bis dahin zeigt die App ein "-" statt
// einer leeren Fläche (keine leeren/kaputt wirkenden Stellen in der Ansicht).
const getValueOr = (item: any, fieldName: string, fallback = "-") => {
    const v = getValue(item, fieldName);
    return v === "" ? fallback : v;
};

// --- URLAUB / ABWESENHEIT (Spalte „Abwesend/Urlaub“ im Dienstplan, Wunsch Pflegedienst 06.11.2026) ---
// Das Büro trägt dafür eine eigene Zeile OHNE Klient ein. Sie ist KEIN Einsatz: keine Ist-Zeit,
// kein „Problem melden“ (Server-Sicherung: /api/besuch-dauer lehnt die Erfassung ab).
// An einem Einsatz MIT Klient bleibt es ein Einsatz (z. B. für die Vertretung) - gleiche Regel
// wie api/_zeitkonto.js. Sagt das Büro die Einsätze einer Kranken ab und wählt dort „Krank“, zeigt
// die App sie im Plan wie jeden abgesagten Einsatz; als Krankheitstag zählt der Tag auf dem
// Stundenzettel (api/_zeitkonto.js, Regel 7) – dort eingetragene Stunden stehen auch in „Zeit“.
const abwesenheitVon = (t: any) =>
  getValue(t, 'Patient') || getValue(t, 'Patient_Name') ? '' : getValue(t, 'Abwesend/Urlaub').trim();
// Grund aus dem Feld Tätigkeit (z. B. „Arzttermin“) - ohne Wiederholung der Art, ohne Standardtext.
const abwesenheitsGrundVon = (t: any) => {
  const art = abwesenheitVon(t).toLowerCase();
  const g = getValue(t, 'Tätigkeit').trim();
  return g && g.toLowerCase() !== art && g !== 'Unterstützung' ? g : '';
};
// Zeitpunkt (ms) für Sortierung und Tageszuordnung: die Uhrzeit; eine ganztägige Abwesenheit
// ohne Uhrzeit zählt über ihr Datum (Tagesbeginn). Sonst NaN (wie bisher: keinem Tag zugeordnet).
const zeitpunktMs = (t: any): number => {
  const u = new Date(getValue(t, 'Uhrzeit')).getTime();
  if (Number.isFinite(u)) return u;
  const d = getValue(t, 'Datum');
  if (abwesenheitVon(t) && /^\d{4}-\d{2}-\d{2}/.test(d)) return new Date(`${d.slice(0, 10)}T00:00:00`).getTime();
  return NaN;
};

// Vom Büro wieder abgesagt (Status „Abgesagt“) - gleiche Regel wie bei Einsätzen in der App.
const abwesenheitAbgesagt = (t: any) => getValue(t, 'Status') === 'Abgesagt';

// --- „ABRECHNEN OHNE LOHN“ (Spalte im Dienstplan, Wunsch Geschäftsleitung 23.11.2026) ---
// Das Büro kreuzt die Spalte an einem Einsatz MIT Klient an: Der Einsatz bleibt im Plan, ist aber
// keine Arbeitszeit. Die App zeigt dort statt der Zeiterfassung „Ohne Zeiterfassung“ und zählt ihn
// in „Lohn / Zeit“ nie mit - auch nicht mit einer schon eingetragenen Zeit (Server-Sicherung:
// /api/besuch-dauer lehnt die Erfassung ab). Gleiche Regel wie der Stundenzettel
// (api/_zeitkonto.js, Regel 6; Feld und Prüfung: api/_abrechnung.js).
const ohneZeiterfassung = (t: any) =>
  !!(getValue(t, 'Patient') || getValue(t, 'Patient_Name')) && abrechnenOhneLohn(t && t.fields ? t.fields : t);

// Stunden eines Urlaubs-, Gleitzeit- oder Krankheitstags in Minuten (Spalte „Stunden
// Urlaub/Gleitzeit“, vom Büro eingetragen); null = nicht eingetragen, Krank ohne Stunden oder
// Abwesend (nie Stunden). Gleiche Regel wie der Stundenzettel (api/_abrechnung.js) - Von/Bis einer
// Abwesenheit ist nur das Zeitfenster.
const abwesenheitsStundenMin = (t: any): number | null =>
  abwesenheitVon(t) ? abwesenheitsMinuten(t && t.fields ? t.fields : t, abwesenheitVon(t)) : null;

// Abwesenheitstage aus ABGESAGTEN Einsätzen mit eingetragenen Stunden (so trägt das Büro Krankheit
// bei Teil-/Vollzeit ein; Regel 7 in api/_zeitkonto.js) – für die Ansicht „Zeit“, damit sie dieselben
// Stunden zeigt wie der Stundenzettel. Darf die App nie anhalten: Bei einem unerwarteten Fehler
// fehlen nur diese Zeilen, der Betreiber wird einmal benachrichtigt.
let ausfallTageFehlerGemeldet = false;
const ausfallTageSicher = (zeilen: any[]): BezahlterAusfallTag[] => {
  try {
    return bezahlteAusfallTage(zeilen);
  } catch (err) {
    if (!ausfallTageFehlerGemeldet) {
      ausfallTageFehlerGemeldet = true;
      reportClientError('zeitnachweis-ausfalltage', err, {});
    }
    return [];
  }
};

// --- HINWEISE DES BÜROS (Wunsch Geschäftsleitung 04.12. und 07.12.2026) ---
// Zwei Arten, beide nur für die Pflegekraft (Regel und Feldnamen: api/_hinweis.js):
//   Kundenhinweis (dauerhaft)  – steht beim Klienten und kommt mit jedem seiner Einsätze, z. B. Stockwerk oder Zugang.
//                                Ruhiger Kasten, gehört zur Adresse.
//   Einsatzhinweis (einmalig)  – Spalte am einzelnen Einsatz im Dienstplan, z. B. „Fenstertücher mitnehmen“.
//                                Gelber Kasten, fällt auf.
// Beide stehen auf jeder Einsatzkarte der Mitarbeiter-App direkt unter den Klientendaten (Übersicht, Tagesplan,
// „Demnächst“) – über die ganze Kartenbreite, damit der Text auch auf schmalen Bildschirmen (320 px) gut lesbar
// bleibt; der Kundenhinweis zuerst, darunter der Einsatzhinweis. Ohne Hinweis erscheint nichts.
// Trägt das Büro an einer Abwesenheits-Zeile (Urlaub, Krank …) einen Einsatzhinweis ein, steht er auf deren Karte –
// kein Text des Büros darf stillschweigend verloren gehen.
// Klienten bekommen keinen der beiden Hinweise (api/app-data.js entfernt die Spalten).
// Lange Texte und lange Wörter brechen um – die Karte wird höher, nie breiter. Die Schriftfarben sind so dunkel
// gewählt, dass der Text auch auf den blasseren Karten unter „Demnächst“ (75 % Deckkraft) gut lesbar bleibt.
function HinweisKasten({ art, text, klein = false }: { art: 'kunde' | 'einsatz'; text: string; klein?: boolean }) {
  const kunde = art === 'kunde';
  const Zeichen = kunde ? Pin : Info;
  return (
    <div className={`flex items-start gap-1.5 rounded-xl border px-3 py-2 text-left ${kunde ? 'bg-[#F6F1E9] border-[#DCCFBC] text-[#3A3A3A]' : 'bg-[#FFF8E1] border-[#F2D98B] text-[#4A3A00]'}`}>
      <Zeichen size={klein ? 13 : 14} className="mt-0.5 shrink-0" />
      <p className={`${klein ? 'text-[13px]' : 'text-sm'} leading-snug whitespace-pre-line min-w-0 [overflow-wrap:anywhere]`}>
        <span className="font-black">{kunde ? 'Kundenhinweis: ' : 'Einsatzhinweis: '}</span>{text}
      </p>
    </div>
  );
}

function EinsatzHinweis({ t, klein = false, rand = 'mt-3' }: { t: any; klein?: boolean; rand?: string }) {
  const felder = t && t.fields ? t.fields : t;
  const kunde = kundenHinweis(felder);
  const einsatz = einsatzHinweis(felder);
  if (!kunde && !einsatz) return null;
  return (
    <div className={`space-y-1.5 ${rand}`}>
      {kunde && <HinweisKasten art="kunde" text={kunde} klein={klein} />}
      {einsatz && <HinweisKasten art="einsatz" text={einsatz} klein={klein} />}
    </div>
  );
}

// --- STATUS-KARTE DER KLIENTEN-STARTSEITE (Wunsch Geschäftsleitung 09.12.2026) ---
// Zeigt die Leistungsgruppe des Klienten: Pflegegrad 1–5, Verordnung §38, Privatversichert oder Privatkunde – die
// Auswahl des Büros im Reiter „Klienten“. Die Spalte hieß bisher „Pflegegrad“; gelesen wird der neue und der alte
// Name. Bezeichnungen mit einem langen Wort stehen kleiner da und laufen nie über den Kartenrand; alle bisherigen
// sehen exakt aus wie vorher (Regel: src/leistungsgruppe.ts).
function StatusKarte({ klient }: { klient: any }) {
  const karte = statusKarte(klient);
  return (
    <div className="bg-[#d2c2ad] rounded-[2rem] p-7 text-white shadow-md flex justify-between items-center">
      <div className={karte.huelle}>
        <p className="text-[10px] uppercase font-bold opacity-80 mb-1 tracking-widest">Status</p>
        <h2 className={karte.schrift}>{karte.text}</h2>
      </div>
      <CalendarIcon size={28} className={karte.zeichen} />
    </div>
  );
}

function AbwesenheitKarte({ t, kompakt = false, marke = null }: { t: any; kompakt?: boolean; marke?: React.ReactNode }) {
  const art = abwesenheitVon(t);
  const grund = abwesenheitsGrundVon(t);
  const abgesagt = abwesenheitAbgesagt(t);
  const von = getValue(t, 'Von');
  const bis = getValue(t, 'Bis');
  const zeit = von && bis ? `${von} – ${bis} Uhr` : von ? `ab ${von} Uhr` : 'ganztägig';
  // vom Büro eingetragene Stunden (Urlaub, Gleitzeit; Krank nur, wenn eingetragen – z. B. „8:00 Std.“)
  const stundenMin = abwesenheitsStundenMin(t);
  const stunden = !abgesagt && stundenMin ? `${stdMin(stundenMin * 60)} Std.` : '';
  const stundenLang = abwesenheitBezahlt(art) ? `Auf dem Stundenzettel: ${stunden}` : `${stunden} aus dem Zeitkonto`;
  const ms = zeitpunktMs(t);
  const datum = Number.isFinite(ms) ? new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }) : '';
  const rahmen = abgesagt ? 'bg-gray-50 border border-gray-200' : 'bg-[#EAF2FB] border border-[#C9DDF2]';
  const artFarbe = abgesagt ? 'text-gray-400 line-through' : 'text-[#335F8F]';
  const hinweis = abgesagt ? 'Abgesagt' : 'Kein Einsatz';
  if (kompakt) {
    return (
      <div className={`rounded-[1.5rem] p-4 mb-2 ${rahmen}`}>
        <div className="flex items-center gap-3">
          <div className="text-center min-w-[52px]">
            <p className={`text-[13px] font-bold ${abgesagt ? 'text-gray-400' : 'text-[#335F8F]'}`}>{datum}</p>
          </div>
          <div className={`flex-1 border-l pl-3 text-left ${abgesagt ? 'border-gray-200' : 'border-[#C9DDF2]'}`}>
            <p className={`text-sm font-black ${artFarbe}`}>{art}</p>
            <p className="text-xs text-gray-500">{[grund, zeit, stunden].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {marke}
            <p className={`text-[9px] font-black uppercase tracking-wider ${abgesagt ? 'text-[#B5483C]' : 'text-[#335F8F]'}`}>{hinweis}</p>
          </div>
        </div>
        {/* HINWEIS DES BÜROS: falls es an dieser Zeile einen einträgt – sonst erscheint nichts */}
        <EinsatzHinweis t={t} klein />
      </div>
    );
  }
  return (
    <div className={`rounded-[2rem] shadow-sm mb-3 overflow-hidden border-l-4 ${rahmen} ${abgesagt ? 'border-l-gray-300' : 'border-l-[#335F8F]'}`}>
      <div className="p-6 text-left">
        {marke && <div className="flex justify-end -mt-2 mb-1">{marke}</div>}
        <p className={`text-[11px] font-black uppercase tracking-wide ${abgesagt ? 'text-gray-400' : 'text-[#335F8F]'}`}>{zeit}</p>
        <p className={`font-black text-2xl mt-1 ${abgesagt ? 'text-gray-400 line-through' : 'text-[#3A3A3A]'}`}>{art}</p>
        {grund && <p className="text-sm text-gray-500 mt-1">{grund}</p>}
        {stunden && <p className="text-sm font-bold text-[#335F8F] mt-1">{stundenLang}</p>}
        <p className="text-sm text-gray-500 mt-3">{abgesagt ? 'Vom Büro abgesagt.' : 'Kein Einsatz – vom Büro eingetragen.'}</p>
        {/* HINWEIS DES BÜROS: falls es an dieser Zeile einen einträgt – sonst erscheint nichts */}
        <EinsatzHinweis t={t} />
      </div>
    </div>
  );
}

// DATEI-EXTRAKTOR
const getFileUrl = (item: any, fieldName: string) => {
    if (!item) return "";
    let fileData = item[fieldName] || (item.fields ? item.fields[fieldName] : null);
    if (Array.isArray(fileData) && fileData.length > 0) {
        return fileData[0].url || "";
    }
    return "";
};

// Echter Dateiname des Anhangs (Fallback, damit der Name immer mit dem
// Original-Dateinamen vom hochladenden Pflegedienst beginnt).
const getFileName = (item: any, fieldName: string) => {
    if (!item) return "";
    let fileData = item[fieldName] || (item.fields ? item.fields[fieldName] : null);
    if (Array.isArray(fileData) && fileData.length > 0) {
        return fileData[0].filename || "";
    }
    return "";
};

// Weißes Logo im Kopfbereich: kommt von der Website des Pflegediensts. Ist die Website nicht
// erreichbar oder ändert sich die Bildadresse, springt die App auf die mitgelieferte weiße
// Logo-Variante um - und zeigt notfalls gar kein Bild statt eines kaputten Symbols.
const LOGO_WEISS_URL = "https://www.wunschlos-pflege.de/wp-content/uploads/2024/02/wunschlos-logo-white-400x96.png";
const logoErsatz = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.dataset.ersatz) { img.style.visibility = 'hidden'; return; }
    img.dataset.ersatz = '1';
    img.src = '/logo-weiss.png';
};

// Erstes Laden der Klienten-App, nach der Anmeldung und beim Öffnen (Regel: src/laden.ts). Solange die Daten fehlen,
// steht nur diese Karte da: noch kein Kopf, keine Reiter, keine leere Startseite. Danach ist die App auf einmal fertig.
// Nach „Anmelden“ bleibt die Karte einfach stehen, nur ihr Inhalt wechselt: Sie übernimmt die Höhe des Formulars (hoehe,
// je nach Gerät und Schrift um ein, zwei Pixel verschieden; beim Öffnen der App 0 = die übliche Höhe), und das Logo sitzt an
// derselben Stelle – 31 Pixel tiefer als der Innenrand, so hoch ist im Formular die Zeile „Zurück“.
// zuLange = Reserve, falls kein Abruf läuft (niemand bleibt hier hängen).
function Ladekarte({ hoehe, zuLange }: { hoehe: number; zuLange: () => void }) {
  const zuLangeRef = useRef(zuLange);
  zuLangeRef.current = zuLange;
  useEffect(() => {
    // Das weiße Logo der Kopfzeile schon holen - sonst erschiene es erst nach dem Rest der App.
    const logo = new Image();
    logo.src = LOGO_WEISS_URL;
    const reserve = window.setTimeout(() => zuLangeRef.current(), LADEKARTE_HOECHSTENS_MS);
    return () => window.clearTimeout(reserve);
  }, []);
  return (
    <div className="min-h-screen bg-[#F9F7F4] flex items-center justify-center p-6" role="status" aria-live="polite">
      <div style={{ minHeight: hoehe || 455 }} className="bg-white p-8 rounded-[3rem] shadow-xl w-full max-w-sm flex flex-col items-center text-center">
        <img src="/logo.png" alt="Wunschlos Pflege" width={842} height={212} className="w-48 h-auto mt-[31px]" />
        <div className="flex-1 flex flex-col items-center justify-center">
          <RefreshCw size={36} className="animate-spin text-[#b5a48b]" />
          <p className="mt-5 text-lg font-black text-[#3A3A3A]">Ihre Daten werden geladen …</p>
          <p className="mt-1 text-sm text-gray-400">Einen Moment bitte.</p>
        </div>
      </div>
    </div>
  );
}

// Hinweis „Neue Version verfügbar“ (Klienten- und Mitarbeiter-Ansicht): Ein Tipp lädt die App neu.
function NeueVersionHinweis() {
  return (
    <button
      onClick={() => window.location.reload()}
      className="fixed top-0 left-0 right-0 z-[110] bg-[#0F6E56] text-white p-6 shadow-2xl flex flex-col items-center justify-center animate-in slide-in-from-top duration-500 w-full text-center cursor-pointer border-b-4 border-white/30"
    >
        <div className="flex items-center gap-3 mb-1">
            <div className="bg-white/20 p-2.5 rounded-full"><RefreshCw size={26} /></div>
            <span className="font-black text-lg uppercase tracking-wide">Neue Version verfügbar</span>
        </div>
        <p className="text-sm opacity-90 font-bold underline decoration-2 underline-offset-4">Hier tippen zum Aktualisieren</p>
    </button>
  );
}

const formatDate = (raw: any, short = false) => {
  const val = unbox(raw);
  if (!val || val === "-") return "-";
  try {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
        if (short) { const days = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']; return days[d.getDay()]; }
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        return `${day}.${month}.${d.getFullYear()}`;
    }
    return val; 
  } catch { return val; }
};

const formatDateLong = (raw: any) => {
  const val = unbox(raw);
  if (!val || val === "-") return "-";
  try {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    }
    return val;
  } catch { return val; }
};

const formatMonat = (raw: any) => {
  const val = unbox(raw);
  if (!val) return "";
  const d = new Date(val);
  if (!isNaN(d.getTime())) return d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  return val; // schon "Juli 2026" o.ä. -> unverändert
};

// Sekunden -> "Std:Min" (z. B. 5430s -> "1:30"), für den Zeitnachweis.
const stdMin = (sec: any) => {
  const m = Math.round((Number(sec) || 0) / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

const formatTime = (raw: any) => {
  const val = unbox(raw);
  if (!val) return "--:--";
  try {
      if (val.includes('T') || val.includes('-')) { 
          const d = new Date(val);
          if (!isNaN(d.getTime())) {
              const hours = String(d.getHours()).padStart(2, '0');
              const minutes = String(d.getMinutes()).padStart(2, '0');
              return `${hours}:${minutes}`;
          }
      }
      if (val.includes(':')) return val.substring(0, 5);
      return val;
  } catch { return "--:--"; }
};
// Hinweis zur Lohnabrechnung: Dateien stehen 3 Monate bereit und werden danach automatisch
// gelöscht; ab 7 Tagen vorher (bald) wird der Hinweis hervorgehoben.
const lohnHinweis = (l: any): string => {
  if (!l || !l.loeschungAm) return '';
  if (typeof l.tageBisLoeschung === 'number' && l.tageBisLoeschung <= 0) return 'Wird in Kürze automatisch gelöscht – bitte jetzt herunterladen';
  if (l.bald) return `Wird am ${l.loeschungAm} gelöscht – bitte jetzt herunterladen`;
  return `Bereitgestellt am ${l.bereitgestellt} · wird am ${l.loeschungAm} automatisch gelöscht`;
};

// Geplante Dauer in Minuten (Vorbelegung der Ist-Zeit). Das Zeitfenster Von–Bis ist führend:
// Dauer_Soll wird per Automation nachgeführt und kann nach einer Änderung des Zeitfensters
// veraltet sein (z. B. 1:30 statt 0:15) - sonst würde eine falsche Zeit vorgeschlagen.
const getPlanMinuten = (item: any): number => {
  const zuMin = (s: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const von = zuMin(getValue(item, 'Von'));
  const bis = zuMin(getValue(item, 'Bis'));
  if (von !== null && bis !== null && bis > von) return bis - von;
  return Math.round((Number(getValue(item, 'Dauer_Soll') || getValue(item, 'Dauer')) || 0) / 60);
};

// Endzeit eines Termins, tolerant gegen Altdaten. Priorität:
// 1. Feld "Bis" (String "HH:mm") 2. Uhrzeit + Dauer_Soll (Sekunden)
// 3. Feld "Ende" 4. leer -> Karte zeigt nur die Startzeit.
const getEndzeit = (item: any): string => {
  const bis = getValue(item, 'Bis');
  if (bis && bis.includes(':')) return bis.substring(0, 5);
  const start = getValue(item, 'Uhrzeit');
  const dauerSek = Number(getValue(item, 'Dauer_Soll') || getValue(item, 'Dauer')) || 0;
  if (start && dauerSek > 0) {
    const d = new Date(start);
    if (!isNaN(d.getTime())) return formatTime(new Date(d.getTime() + dauerSek * 1000).toISOString());
  }
  const ende = getValue(item, 'Ende');
  if (ende) return formatTime(ende);
  return '';
};

// Endzeit für die Zeile „– 16:00“ unter der Anfangszeit (Übersicht und „Demnächst“ der Mitarbeiter-App): nur mit
// Anfangszeit und nur, wenn das Ende davon abweicht. „08:00 – 08:00“ wäre keine Zeitspanne (Einsatz ohne geplante
// Dauer) – dann bleibt es bei der Anfangszeit allein, wie bisher.
const getEndzeitZeile = (item: any): string => {
  const start = getValue(item, 'Uhrzeit');
  if (!start) return '';
  const ende = getEndzeit(item);
  return ende && ende !== formatTime(start) ? ende : '';
};

const formatDauer = (raw: any) => {
  const val = unbox(raw);
  if (!val) return "";
  // Airtable Duration kommt als Sekunden (Zahl). Fallback: "H:MM" String.
  let totalMin = 0;
  if (typeof raw === 'number' || /^\d+$/.test(val)) {
    totalMin = Math.round(Number(val) / 60); // Sekunden -> Minuten
  } else if (val.includes(':')) {
    const [h, m] = val.split(':');
    totalMin = (parseInt(h) || 0) * 60 + (parseInt(m) || 0);
  } else {
    return "";
  }
  if (totalMin <= 0) return "";
  const stunden = Math.floor(totalMin / 60);
  const minuten = totalMin % 60;
  if (stunden > 0 && minuten > 0) return `${stunden}h ${minuten}min`;
  if (stunden > 0) return `${stunden}h`;
  return `${minuten}min`;
};

const getDisplayTitle = (b: any) => {
  const title = getValue(b, 'Tätigkeit'); 
  const note = getValue(b, 'Notiz_Patient');
  const status = getValue(b, 'Status');
  
  if ((title === "Terminanfrage App" || status === "Anfrage") && note) {
     if (note.includes("Grund:")) return note.split("Grund:")[1].trim(); 
     if (note.includes("Wunschdatum")) return "Terminanfrage"; 
  }
  return title || "Unterstützung";
};

const getProposedDetails = (b: any) => {
    const note = getValue(b, 'Notiz_Patient');
    const status = getValue(b, 'Status');
    if (status === 'Anfrage' && note && note.includes("Wunschtermin:")) {
        try {
            const datePart = note.split("Wunschtermin:")[1].split("\n")[0].trim();
            let pDate = datePart;
            let pTime = "--:--";
            if (datePart.includes(" um ")) {
                const parts = datePart.split(" um ");
                pDate = parts[0];
                pTime = parts[1].replace(" Uhr", "");
            }
            return { date: pDate, time: pTime, isProposed: true };
        } catch (e) { return null; }
    }
    return null;
};

// --- NEWS DER KLIENTEN-APP (Wunsch Geschäftsleitung 14.12.2026) ---
// Reiter „News“ ganz rechts und Banner auf der Startseite (Regeln: src/news.ts, Daten: api/_news.js).
// Jedes Bild steht ganz und unverzerrt da: volle Breite der Karte, die Höhe folgt dem Bild – ein Querformat wird
// flach, ein Hochformat entsprechend höher. Bis zu zwei Bilder je Eintrag stehen untereinander, dazwischen ein
// sichtbarer beiger Steg (NewsSteg) mit gerundeten Bildecken, damit zwei Flyer nicht wie ein einziges großes Bild
// wirken. Lädt ein Bild nicht, fehlt es einfach (kein Fehlerbild, kein Loch, kein Steg) – die Karte bleibt mit dem
// Rest stehen.
type NewsBildFehler = { fehlt: Record<string, true>; melden: (url: string) => void };

function NewsBildAnzeige({ bild, alt, fehler, klassen }: { bild: NewsBild; alt: string; fehler: NewsBildFehler; klassen: string }) {
  return <img src={bild.url} alt={alt} {...bildMasse(bild)} decoding="async" className={klassen} onError={() => fehler.melden(bild.url)} />;
}

// Der Steg zwischen zwei Bildern: rein optisch (ein <span>, weil der Banner als Ganzes ein Knopf ist).
function NewsSteg() {
  return <span aria-hidden="true" className={NEWS_STEG_KLASSEN} />;
}

// Die Bilder eines Eintrags, von oben nach unten, zwischen zweien der Steg; was nicht lädt, wird ausgelassen (das
// nächste rückt nach oben – das oberste Bild hat nie einen Steg über sich, ein einzelnes Bild keine Rundung).
// versatz = Blätter, die in derselben Karte schon über den Bildern stehen (1 = ein Video): Dann bekommt auch das
// erste Bild einen Steg über sich und die zugewandten Ecken sind gerundet.
function NewsBilder({ bilder, alt, fehler, versatz = 0 }: { bilder: NewsBild[]; alt: string; fehler: NewsBildFehler; versatz?: number }) {
  const sichtbar = bilder.filter((b) => !fehler.fehlt[b.url]);
  return <>{sichtbar.map((b, i) => <React.Fragment key={b.url}>{i + versatz > 0 && <NewsSteg />}<NewsBildAnzeige bild={b} alt={bildAlt(alt, i)} fehler={fehler} klassen={bildKlassen(i + versatz, sichtbar.length + versatz)} /></React.Fragment>)}</>;
}

// --- INFOVIDEO IM REITER „NEWS“ (Wunsch Karl, 21.12.2026) ---
// Das Video steht als Standbild mit großem Abspielknopf in der Karte. Geladen wird erst nach dem Antippen
// (preload="none", kein automatischer Start): Wer das Video nicht ansieht, verbraucht dafür kein Datenvolumen.
// Die Datei kommt wie die Bilder direkt vom Datei-Server von Airtable; dessen Adressen gelten rund 2 Stunden.
// Scheitert das Abspielen, holt die App einmal frische Daten (neue Adresse) und versucht es an derselben Stelle
// erneut – erst wenn auch das scheitert, steht ein ruhiger Hinweis in der Karte (und der Betreiber bekommt eine
// Meldung, wenn es an der Datei liegt: videoFehlerMelden). Solange das Video läuft, bleibt seine Adresse stehen
// (eine neue Adresse würde das Abspielen zurücksetzen).
// Die Adresse steht in einem <source type="video/mp4">, nicht im src des Videos: Der Datei-Server von Airtable liefert
// hochgeladene Originaldateien ohne Videotyp („binary/octet-stream“, gemessen am 21.12.2026; Teilabrufe/206 kann er).
// Mit der Typangabe weiß das Handy – vor allem das iPhone – trotzdem, was es abspielen soll. Folge: Eine geänderte
// Adresse wirkt erst nach load() (quelleGeladenRef), und ein Fehlschlag beim Laden meldet sich am <source> ohne
// Fehlercode – er zählt als 4 (Quelle nicht abspielbar).
type NewsVideoDienste = {
  auffrischen: () => Promise<NewsEintrag[] | null>;   // frische News (neue Adressen); null = gerade nicht erreichbar
};
type NewsVideoZustand = 'bereit' | 'laedt' | 'laeuft' | 'fehler';
// Es läuft immer nur ein News-Video: Startet ein zweites, hält das erste an.
let laufendesNewsVideo: HTMLVideoElement | null = null;

function NewsVideoAnzeige({ video, titel, eintragId, dienste, ecken }: { video: NewsVideo; titel: string; eintragId: string; dienste: NewsVideoDienste; ecken: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const kastenRef = useRef<HTMLDivElement>(null);
  // bereit = Standbild mit Abspielknopf · laedt = angetippt, noch kein Bild · laeuft · fehler = geht gerade nicht
  const [zustand, setZustand] = useState<NewsVideoZustand>('bereit');
  const [quelle, setQuelle] = useState(video.url);
  const [geladen, setGeladen] = useState<{ breite: number; hoehe: number } | null>(null);
  const [ladeAuftrag, setLadeAuftrag] = useState(0);
  const gewolltRef = useRef(false);       // der Klient hat „Abspielen“ getippt und wartet auf das Video
  const aufgefrischtRef = useRef(false);  // nach diesem Tipp wurde die Adresse schon einmal neu geholt
  const frischRef = useRef(false);        // … und die frischen Daten kamen an (das Netz steht also)
  const positionRef = useRef(0);          // Stelle, an der es nach dem Auffrischen weitergeht
  const quelleGeladenRef = useRef(video.url); // Adresse, mit der das Video-Element gerade arbeitet
  const versuchRef = useRef(0);           // Nummer des laufenden Abspielversuchs
  const behandeltRef = useRef(0);         // für diesen Versuch ist ein Fehlschlag schon behandelt
  const lebtRef = useRef(true);
  const diensteRef = useRef(dienste);
  diensteRef.current = dienste;

  useEffect(() => {
    lebtRef.current = true;
    const v = ref.current;
    // App in den Hintergrund: anhalten (sonst liefe der Ton weiter).
    const beimVerlassen = () => { if (document.visibilityState === 'hidden' && ref.current) ref.current.pause(); };
    document.addEventListener('visibilitychange', beimVerlassen);
    return () => {
      lebtRef.current = false;
      document.removeEventListener('visibilitychange', beimVerlassen);
      if (laufendesNewsVideo === v) laufendesNewsVideo = null;
    };
  }, []);
  // Jede frische Antwort des Servers bringt eine neue Adresse: nur übernehmen, solange nichts lädt oder läuft.
  useEffect(() => {
    if (zustand === 'bereit' || zustand === 'fehler') setQuelle(video.url);
  }, [video.url, zustand]);
  // Geänderte Adresse am <source>: Das Video-Element bemerkt sie erst mit load().
  useEffect(() => {
    const v = ref.current;
    if (!v || quelleGeladenRef.current === quelle) return;
    quelleGeladenRef.current = quelle;
    try { v.load(); } catch (_) { /* dann meldet der nächste Tipp den Fehler */ }
  }, [quelle]);

  const abspielen = () => {
    const v = ref.current;
    if (!v) return;
    gewolltRef.current = true;
    versuchRef.current += 1;
    setZustand('laedt');
    // Nach einem Fehlschlag neu ansetzen: Ein Player im Fehlerzustand lädt von sich aus nichts mehr und meldet
    // auch keinen weiteren Fehler – der Tipp bliebe ohne jede Wirkung.
    if (v.error || v.networkState === 3) { try { v.load(); } catch (_) { /* dann meldet play() den Fehler */ } } // 3 = keine Quelle (Laden gescheitert)
    let p: Promise<void> | undefined;
    try { p = v.play(); } catch (_) { p = undefined; }
    // NotAllowedError: Das Gerät verlangt einen neuen Tipp (z. B. nach dem Auffrischen der Adresse) – dann steht
    // wieder der Abspielknopf da. AbortError: play() wurde durch Neuladen oder Pause abgelöst – kein Fehler. Alles
    // andere (z. B. NotSupportedError) ist ein Fehlschlag wie das error-Ereignis des Videos; beiFehler behandelt
    // jeden Versuch nur einmal, auch wenn beide Wege ihn melden.
    if (p && typeof p.catch === 'function') {
      p.catch((e: any) => {
        if (!lebtRef.current || !e || e.name === 'AbortError') return;
        if (e.name === 'NotAllowedError') { gewolltRef.current = false; setZustand('bereit'); return; }
        beiFehler();
      });
    }
  };
  // Tipp des Klienten (Abspielknopf oder „Erneut versuchen“): von vorn zählen. Danach das Video ganz ins Bild holen –
  // über die Fußleiste (scroll-mb-32), sonst lägen Bedienleiste und Untertitel dahinter. Steht es schon ganz im
  // Bild, bewegt sich nichts.
  const starten = () => {
    aufgefrischtRef.current = false; frischRef.current = false; positionRef.current = 0;
    abspielen();
    try { if (kastenRef.current) kastenRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) { /* ältere Browser: bleibt, wo es ist */ }
  };
  // Nach dem Auffrischen: mit der (vielleicht neuen) Adresse laden und weiterspielen.
  useEffect(() => {
    if (!ladeAuftrag) return;
    const v = ref.current;
    if (!v || !gewolltRef.current) return;
    v.load();
    abspielen();
  }, [ladeAuftrag]);

  const beiFehler = async () => {
    const v = ref.current;
    if (!v || !gewolltRef.current) return;
    // Fehlercode des Players; scheitert schon das Laden der Quelle, gibt es keinen (networkState 3) – das zählt als 4.
    const code = (v.error && v.error.code) || (v.networkState === 3 ? 4 : 0);
    if (code === 1) return; // abgebrochen (z. B. Reiterwechsel) – kein Fehler
    if (behandeltRef.current === versuchRef.current) return; // dieser Versuch ist schon behandelt
    behandeltRef.current = versuchRef.current;
    const meldung = String((v.error && v.error.message) || '').slice(0, 200);
    if (!aufgefrischtRef.current) {
      // Erster Fehlschlag: meist ist die Adresse abgelaufen – frische Daten holen und an derselben Stelle weiter.
      aufgefrischtRef.current = true;
      positionRef.current = v.currentTime || 0;
      const liste = await diensteRef.current.auffrischen();
      if (!lebtRef.current || !gewolltRef.current) return;
      frischRef.current = !!liste;
      const neu = videoAdresse(liste, video.id);
      if (neu) setQuelle(neu);
      setLadeAuftrag((n) => n + 1);
      return;
    }
    // Zweiter Fehlschlag: Hinweis in der Karte. Gemeldet wird nur, wenn es an der Datei liegt – und je Gerät und
    // Video ein einziges Mal (der Server drosselt zusätzlich).
    gewolltRef.current = false;
    setZustand('fehler');
    if (videoFehlerMelden(code, frischRef.current, navigator.onLine !== false) && !ladeJson<boolean>(videoFehlerSchluessel(video.id), false)) {
      speichereJson(videoFehlerSchluessel(video.id), true);
      reportClientError('news-video', `News-Video lässt sich nicht abspielen (Fehler ${code})`, { eintrag: eintragId, video: video.id, meldung });
    }
  };
  const beimSpielen = () => {
    const v = ref.current;
    if (laufendesNewsVideo && laufendesNewsVideo !== v) laufendesNewsVideo.pause();
    laufendesNewsVideo = v;
    setZustand('laeuft');
  };
  const beiMetadaten = () => {
    const v = ref.current;
    if (!v) return;
    if (v.videoWidth > 0 && v.videoHeight > 0) setGeladen((g) => (g && g.breite === v.videoWidth && g.hoehe === v.videoHeight ? g : { breite: v.videoWidth, hoehe: v.videoHeight }));
    if (positionRef.current > 0) {
      try { v.currentTime = positionRef.current; } catch (_) { /* Stelle nicht anspringbar: von vorn */ }
      positionRef.current = 0;
    }
  };
  // Zu Ende: wieder der große Abspielknopf (ein Tipp spielt von vorn).
  const beimEnde = () => { gewolltRef.current = false; setZustand('bereit'); };

  const masse = videoMasse(video, geladen);
  const massBekannt = !!(masse.width && masse.height);
  return (
    <div ref={kastenRef} className={`relative bg-black overflow-hidden scroll-mt-4 scroll-mb-32${ecken ? ` ${ecken}` : ''}`} data-news-video={zustand}>
      <video ref={ref} poster={video.poster ? video.poster.url : undefined} {...masse}
        preload="none" playsInline controls={zustand === 'laedt' || zustand === 'laeuft'}
        className={`${NEWS_VIDEO_KLASSEN}${massBekannt ? '' : ' aspect-video'}`}
        aria-label={titel ? `Video: ${titel}` : 'Video'}
        onPlaying={beimSpielen} onLoadedMetadata={beiMetadaten} onEnded={beimEnde} onError={beiFehler}>
        <source src={quelle} type="video/mp4" onError={beiFehler} />
      </video>
      {zustand === 'bereit' && (
        <button type="button" onClick={starten} aria-label={`Video abspielen${titel ? `: ${titel}` : ''}`} className="absolute inset-0 w-full h-full flex items-center justify-center bg-black/10 active:bg-black/25 transition-colors">
          <span className="w-20 h-20 rounded-full bg-white/95 text-[#b5a48b] shadow-2xl flex items-center justify-center"><Play size={36} fill="currentColor" strokeWidth={0} className="ml-1" /></span>
        </button>
      )}
      {zustand === 'fehler' && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/80 px-6 text-center">
          <p className="text-white text-sm font-bold leading-snug">Das Video lässt sich gerade nicht abspielen. Bitte später noch einmal versuchen.</p>
          <button type="button" onClick={starten} className="bg-white text-[#3A3A3A] px-5 py-3 rounded-2xl font-black uppercase text-xs tracking-wide active:scale-95 transition-all">Erneut versuchen</button>
        </div>
      )}
    </div>
  );
}

// Startseite: kleiner Hinweis auf ein neues Infovideo – ein Tipp öffnet den Reiter „News“ bei diesem Eintrag.
// Bewusst klein (Wunsch Karl): kein Bild, kein Video auf der Startseite – dort wird dafür nichts geladen.
// Er bleibt stehen, solange der Eintrag läuft – auch nach dem Ansehen (Vorgabe Karl, 21.12.2026 abends).
function NewsVideoHinweis({ eintrag, oeffnen }: { eintrag: NewsEintrag; oeffnen: () => void }) {
  return (
    <button type="button" onClick={oeffnen} aria-label={`${NEWS_VIDEO_HINWEIS}${eintrag.titel ? `: ${eintrag.titel}` : ''} – im Reiter ${NEWS_REITER_NAME} ansehen`} className="w-full flex items-center gap-4 text-left bg-white rounded-3xl p-4 shadow-sm border border-gray-100 active:opacity-80 transition-opacity">
      <span className="w-12 h-12 rounded-full bg-[#b5a48b] text-white flex items-center justify-center shrink-0"><Play size={20} fill="currentColor" strokeWidth={0} className="ml-0.5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-black uppercase tracking-widest text-[#b5a48b]">{NEWS_VIDEO_HINWEIS}</span>
        <span className="block font-black text-base leading-tight text-[#3A3A3A] line-clamp-2 [overflow-wrap:anywhere]">{eintrag.titel || 'Jetzt ansehen'}</span>
      </span>
      <ChevronRight size={20} className="text-gray-300 shrink-0" />
    </button>
  );
}

// Text unter dem Bild: Absätze normal, Zeilen mit „*“ klein als Fußnote. kurz = Startseite (höchstens vier Zeilen
// je Absatz – der ganze Text steht im Reiter).
function NewsAbsaetze({ teile, kurz = false }: { teile: NewsAbsatz[]; kurz?: boolean }) {
  return (
    <>
      {teile.map((a, i) => (a.fussnote
        ? <span key={i} className="block text-xs text-gray-400 mt-2 leading-snug [overflow-wrap:anywhere]">{a.text}</span>
        : <span key={i} className={`${kurz ? 'line-clamp-4' : 'block'} text-base text-gray-700 ${i === 0 ? 'mt-1' : 'mt-3'} leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]`}>{a.text}</span>))}
    </>
  );
}

// Startseite: der neueste Eintrag ohne Video als Banner (Bilder untereinander mit Steg, dann der Text). Ein Tipp
// öffnet den Reiter „News“, in dem alles steht. Darüber – solange ein Eintrag mit Video läuft – der kleine Hinweis
// darauf (video). Ohne Videos sieht der Abschnitt aus wie bisher.
function NewsBanner({ eintrag, video, fehler, oeffnen, videoOeffnen }: { eintrag: NewsEintrag | null; video: NewsEintrag | null; fehler: NewsBildFehler; oeffnen: () => void; videoOeffnen: () => void }) {
  return (
    <section className="space-y-4">
      <div className="flex justify-between items-center border-l-4 border-[#dccfbc] pl-4">
        <h3 className="font-black text-lg uppercase tracking-widest text-[10px] text-gray-400">{NEWS_ABSCHNITT}</h3>
      </div>
      {video && <NewsVideoHinweis eintrag={video} oeffnen={videoOeffnen} />}
      {eintrag && (
      <button type="button" onClick={oeffnen} aria-label={`${eintrag.titel || NEWS_ABSCHNITT} – im Reiter ${NEWS_REITER_NAME} ansehen`} className="block w-full text-left bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden active:opacity-80 transition-opacity">
        <NewsBilder bilder={startBilder(eintrag)} alt="" fehler={fehler} />
        <span className="block px-5 pt-4 pb-5">
          {eintrag.titel && <span className="block font-black text-lg leading-tight text-[#3A3A3A] [overflow-wrap:anywhere]">{eintrag.titel}</span>}
          <NewsAbsaetze teile={startAbsaetze(eintrag.text)} kurz />
          <span className="mt-3 flex items-center justify-end gap-1 text-[10px] font-black uppercase tracking-widest text-[#b5a48b]">Mehr unter {NEWS_REITER_NAME} <ChevronRight size={12} strokeWidth={3} /></span>
        </span>
      </button>
      )}
    </section>
  );
}

// Reiter „News“: ein Eintrag – zuoberst das Infovideo (wenn es eines gibt), dann die Bilder in voller Breite
// untereinander mit Steg, Titel, ganzer Text, mit Telefonnummer der Knopf „Anrufen“.
function NewsKarte({ eintrag, fehler, videoDienste }: { eintrag: NewsEintrag; fehler: NewsBildFehler; videoDienste: NewsVideoDienste }) {
  const anruf = telLink(eintrag);
  const bilder = reiterBilder(eintrag);
  const sichtbareBilder = bilder.filter((b) => !fehler.fehlt[b.url]).length;
  return (
    <article id={newsKartenId(eintrag.id)} className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
      {eintrag.video && <NewsVideoAnzeige key={eintrag.video.id} video={eintrag.video} titel={eintrag.titel} eintragId={eintrag.id} dienste={videoDienste} ecken={eckenKlassen(0, 1 + sichtbareBilder)} />}
      <NewsBilder bilder={bilder} alt={eintrag.titel} fehler={fehler} versatz={eintrag.video ? 1 : 0} />
      {(eintrag.titel || eintrag.text || anruf) && (
        <div className="px-5 pt-4 pb-5">
          {eintrag.titel && <h3 className="font-black text-lg leading-tight text-[#3A3A3A] [overflow-wrap:anywhere]">{eintrag.titel}</h3>}
          <NewsAbsaetze teile={absaetze(eintrag.text)} />
          {anruf && (
            <a href={anruf} className="w-full mt-4 bg-[#b5a48b] text-white py-4 rounded-2xl font-black uppercase text-sm tracking-wide shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2">
              <Phone size={18} strokeWidth={3} /> Anrufen
            </a>
          )}
        </div>
      )}
    </article>
  );
}

export default function App() {
  const [patientId, setPatientId] = useState<string | null>(localStorage.getItem('active_patient_id'));
  // „null“ als Text ist ein Überbleibsel alter Fassungen und kein Schlüssel: Damit wird nie geladen, also anmelden lassen.
  const [token, setToken] = useState<string | null>(() => {
    const gemerkt = localStorage.getItem('active_token');
    return gemerkt === 'null' ? null : gemerkt;
  });
  // Push-Status Patient: 'idle' = noch nicht aktiviert, 'granted' = aktiv, 'denied' = blockiert, 'install' = iOS ohne Home-Bildschirm-Installation
  const [patientPushStatus, setPatientPushStatus] = useState<'idle' | 'granted' | 'denied' | 'install'>('idle');
  const [fullName, setFullName] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const formularHoeheRef = useRef(0);           // Höhe des Anmeldeformulars – die Ladekarte übernimmt sie
  const [loginError, setLoginError] = useState<string | null>(null);

  const [loginMode, setLoginMode] = useState<'select' | 'patient' | 'mitarbeiter'>('select');
  const [mitarbeiterId, setMitarbeiterId] = useState<string | null>(localStorage.getItem('active_mitarbeiter_id'));
  const [mitarbeiterName, setMitarbeiterName] = useState<string>(localStorage.getItem('active_mitarbeiter_name') || '');
  const [mitarbeiterToken, setMitarbeiterToken] = useState<string | null>(localStorage.getItem('active_mitarbeiter_token'));
  const [mitarbeiterTermine, setMitarbeiterTermine] = useState<any[]>([]);
  const [mitarbeiterLoading, setMitarbeiterLoading] = useState(false);
  const [mitarbeiterError, setMitarbeiterError] = useState<string | null>(null);
  const [maFertigFuer, setMaFertigFuer] = useState<string | null>(null); // Konto, für das schon ein Abruf beendet ist (src/laden.ts)
  const maLaedtRef = useRef(false);             // Einsätze werden gerade geladen
  const maLetzterAbrufRef = useRef<number>(0);  // Zeitpunkt des letzten erfolgreichen Ladens
  // Ist-Dauer-Erfassung durch den Pfleger (pro Termin)
  const [dauerInput, setDauerInput] = useState<Record<string, string>>({});
  const [dauerSaving, setDauerSaving] = useState<string | null>(null);
  const [dauerConfirm, setDauerConfirm] = useState<{ besuchId: string; minuten: number } | null>(null);
  const [dauerHinweis, setDauerHinweis] = useState<Record<string, string>>({});
  const [mitarbeiterTab, setMitarbeiterTab] = useState<'uebersicht'|'tagesplan'|'adressen'|'urlaub'|'lohn'>(() => maTabFuerZiel(START_ZIEL) || START_REITER || 'uebersicht');
  // Neuigkeiten der Mitarbeiter-App: Mitteilungen + „gesehen“-Stand (NEU-Markierungen)
  const [maMitteilungen, setMaMitteilungen] = useState<any[]>([]);
  const [maGesehen, setMaGesehen] = useState<MaGesehen>(() => maGesehenLaden(localStorage.getItem('active_mitarbeiter_id')));
  const [maMitteilungenAlle, setMaMitteilungenAlle] = useState(false);
  const maLetzterVollRef = useRef<number>(0);   // letztes Laden inkl. Mitteilungen/Lohn
  const maVollNachholenRef = useRef(false);     // während eines Ladevorgangs angefordert
  const [meldungTermin, setMeldungTermin] = useState<any|null>(null);
  const [meldungTyp, setMeldungTyp] = useState<string>('');
  const [meldungNotiz, setMeldungNotiz] = useState('');
  const [meldungSending, setMeldungSending] = useState(false);
  const [meldungSent, setMeldungSent] = useState(false);
  const [urlaubVon, setUrlaubVon] = useState('');
  const [urlaubBis, setUrlaubBis] = useState('');
  const [urlaubNotiz, setUrlaubNotiz] = useState('');
  const [urlaubSending, setUrlaubSending] = useState(false);
  const [urlaubListe, setUrlaubListe] = useState<any[]>([]);
  const [urlaubLoading, setUrlaubLoading] = useState(false);
  const [urlaubArt, setUrlaubArt] = useState<AbwesenheitArt>('Urlaub');   // Reiter „Abwesenheit“: Urlaub oder Krank
  const [urlaubFehler, setUrlaubFehler] = useState('');                    // Hinweis unter dem Formular
  const [urlaubListeFehler, setUrlaubListeFehler] = useState(false);      // Einträge nicht ladbar
  const [lohnListe, setLohnListe] = useState<any[]>([]);
  // Lohn / Zeit: Bereichswahl + Live-Zeitnachweis (nur zur Laufzeit, nichts wird gespeichert)
  const [lohnBereich, setLohnBereich] = useState<'abrechnung' | 'zeit'>('abrechnung');
  const [zeitMonat, setZeitMonat] = useState<'aktuell' | 'vormonat'>('aktuell');
  const [zeitTermine, setZeitTermine] = useState<any[] | null>(null);
  const [zeitLoading, setZeitLoading] = useState(false);
  const [zeitFehler, setZeitFehler] = useState('');
  const [zeitStand, setZeitStand] = useState<Date | null>(null);
  const [lohnLoading, setLohnLoading] = useState(false);
  const [mitarbeiterPushStatus, setMitarbeiterPushStatus] = useState<'idle'|'subscribed'|'loading'|'denied'>('idle');
  const [mitarbeiterPushMsg, setMitarbeiterPushMsg] = useState<string>('');

  const [activeTab, setActiveTab] = useState(() => patTabFuerZiel(START_ZIEL) || 'dashboard');
  // Mitteilungen des Pflegedienstes in der Klienten-App (+ „gesehen“-Stand auf dem Gerät)
  const [patMitteilungen, setPatMitteilungen] = useState<any[]>([]);
  const [patGesehen, setPatGesehen] = useState<string[] | null>(() => {
    const id = localStorage.getItem('active_patient_id');
    const g = id ? ladeJson<any>(patGesehenSchluessel(id), null) : null;
    return Array.isArray(g) ? g : null;
  });
  const [patFruehereZeigen, setPatFruehereZeigen] = useState(false);
  const patMitteilungenStandRef = useRef<number>(0);
  const patMitteilungenErzwingenRef = useRef(false);
  // News (Reiter „News“ + Banner der Startseite): Liste vom Server, „angesehen“-Stand auf dem Gerät (nur Schlüssel),
  // Bilder, die nicht geladen werden konnten.
  const [patNews, setPatNews] = useState<NewsEintrag[]>([]);
  const [newsGesehen, setNewsGesehen] = useState<string[] | null>(() => {
    const id = localStorage.getItem('active_patient_id');
    const g = id ? ladeJson<any>(newsGesehenSchluessel(id), null) : null;
    return Array.isArray(g) ? g : null;
  });
  const [newsBildFehlt, setNewsBildFehlt] = useState<Record<string, true>>({});
  // Infovideos: der letzte Stand der News für das Auffrischen einer abgelaufenen Video-Adresse.
  const patNewsRef = useRef<NewsEintrag[]>([]);
  const newsStandRef = useRef<number>(0);
  const newsZielRef = useRef<string>('');
  const [loading, setLoading] = useState(false);
  const [fertigFuer, setFertigFuer] = useState<string | null>(null); // Klient, für den schon ein Abruf beendet ist (src/laden.ts)
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  // DATEN
  const [patientData, setPatientData] = useState<any>(null);
  const [contactData, setContactData] = useState<any[]>([]);
  const [besuche, setBesuche] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);

  // Gelesene Dokumente speichern
  const [seenDocIds, setSeenDocIds] = useState<string[]>(() => {
      // Robust gegen korruptes localStorage: sonst crasht der Mount = weißer Bildschirm.
      try {
        const saved = localStorage.getItem('seen_docs');
        const parsed = saved ? JSON.parse(saved) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
  });

  const [showAllTasks, setShowAllTasks] = useState(false);
  const [activeModal, setActiveModal] = useState<'folder' | 'upload' | 'video' | 'ki-telefon' | 'new-appointment' | 'lohn-choice' | 'sign' | null>(null);
  const [selectedLohn, setSelectedLohn] = useState<any>(null);
  const [lohnVorschau, setLohnVorschau] = useState<any>(null); // geöffnete Vorschau (PdfVorschau)
  const [signDoc, setSignDoc] = useState<any>(null);
  const [isSigning, setIsSigning] = useState(false);
  const [signaturStep, setSignaturStep] = useState<1 | 2>(1);
  const [sigKlient, setSigKlient] = useState<string | null>(null);
  const [sigBestaetigung, setSigBestaetigung] = useState<string | null>(null);
  const [isLandscape, setIsLandscape] = useState<boolean>(typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : true);
  const [lohnDownloading, setLohnDownloading] = useState(false);
  const [uploadContext, setUploadContext] = useState<'Rechnung' | 'Leistungsnachweis' | ''>(''); 
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [sentStatus, setSentStatus] = useState<'idle' | 'success' | 'error'>('idle');
  
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);
  const [newVersion, setNewVersion] = useState(false);

  // Versions-Check: prüft beim Öffnen / Zurückkehren in den Vordergrund / Tab-Wechsel,
  // ob eine neue App-Version live ist. Rein statischer Abgleich gegen index.html auf dem
  // Vercel-CDN (mit Cache-Bust-Parameter) – KEINE Airtable-/API-Last, skaliert für alle Klienten.
  // Kein Intervall-Polling. Bei neuer Version: Banner -> Nutzer lädt per Tipp selbst neu
  // (kein automatisches Neuladen, damit keine laufende Eingabe verloren geht).
  // Mitarbeiter-Ansicht (Wunsch Karl 27.11.2026, src/version.ts): Ist eine neue Version erkannt und gerade
  // nichts in Arbeit, startet die App beim Zurückkehren von selbst neu - höchstens einmal je Version - und
  // öffnet denselben Reiter wieder. Sonst bleibt es beim Hinweis. true = Neustart läuft.
  const neueVersionRef = useRef('');
  const autoNeustartRef = useRef<() => boolean>(() => false);
  autoNeustartRef.current = () => {
    const ziel = neueVersionRef.current;
    if (!ziel || !mitarbeiterId) return false; // Klienten-Ansicht und Anmeldung: wie bisher nur der Hinweis
    if (maInArbeit({
      dauerInput, dauerConfirm, dauerSaving, meldungOffen: meldungTermin, meldungSending,
      urlaubVon, urlaubBis, urlaubNotiz, urlaubSending, lohnVorschau, activeModal,
      pushLaedt: mitarbeiterPushStatus === 'loading',
    })) return false;
    const speicher = sitzungsSpeicher();
    if (!neustartVormerken(ziel, speicher)) return false;
    reiterMerken(mitarbeiterTab, speicher);
    window.location.reload();
    return true;
  };
  useEffect(() => {
    const aktuelleVersion = bundleAus(Array.from(document.querySelectorAll('script[type="module"][src]'))
      .map((t) => t.getAttribute('src') || '').find((src) => bundleAus(src)) || '');
    if (!aktuelleVersion) return;
    let laeuft = false;
    const pruefe = async () => {
      if (document.visibilityState !== 'visible') return;
      // Neue Version schon erkannt: nur noch prüfen, ob die Mitarbeiter-App jetzt neu starten kann.
      if (neueVersionRef.current) { autoNeustartRef.current(); return; }
      if (laeuft) return;
      laeuft = true;
      try {
        const res = await fetch('/index.html?vc=' + Date.now(), { cache: 'no-store' });
        if (!res.ok) return;
        const neu = bundleAus(await res.text());
        if (neu && neu !== aktuelleVersion) {
          neueVersionRef.current = neu;
          if (!autoNeustartRef.current()) setNewVersion(true);
        }
      } catch { /* offline o. Ä.: ignorieren, kein Fehler */ }
      finally { laeuft = false; }
    };
    const onVis = () => { if (document.visibilityState === 'visible') pruefe(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', pruefe);
    const t = window.setTimeout(pruefe, 4000); // einmal kurz nach dem Öffnen
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', pruefe);
      window.clearTimeout(t);
    };
  }, []);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const [showArchive, setShowArchive] = useState(false);

  const [confirmedTermine, setConfirmedTermine] = useState<string[]>([]);
  const [editingTermin, setEditingTermin] = useState<string | null>(null);
  const [pendingChanges, setPendingChanges] = useState<string[]>([]);
  const terminAntwortRef = useRef<Record<string, number>>({}); // Einsatz-ID -> wann der Server „ok“/„ändern“ gespeichert hat
  
  const [newTerminDate, setNewTerminDate] = useState(""); 
  const [newTerminTime, setNewTerminTime] = useState(""); 
  const [requestDate, setRequestDate] = useState("");
  const [requestTime, setRequestTime] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [urlaubStart, setUrlaubStart] = useState("");
  const [urlaubEnde, setUrlaubEnde] = useState("");

  const [kiPos, setKiPos] = useState({ x: 24, y: 120 });
  const isDragging = useRef(false);

  const besucheRef = useRef<any[]>([]);
  const isFetchingRef = useRef(false);
  const lastFetchTimeRef = useRef<number>(0);
  const sigClearRef = useRef<(() => void) | null>(null); 

  const handleDrag = (e: any) => {
    if (!isDragging.current) return;
    const clientX = e.type.includes('touch') ? e.touches[0].clientX : e.clientX;
    const clientY = e.type.includes('touch') ? e.touches[0].clientY : e.clientY;
    setKiPos({
      x: Math.max(10, window.innerWidth - clientX - 40),
      y: Math.max(10, window.innerHeight - clientY - 40)
    });
  };

  // --- FETCH LOGIC ---
  // quiet = automatische Aktualisierung (z. B. beim Zurückkehren in die App): keine
  // Fehlermeldung an den Klienten - die zuletzt geladenen Daten bleiben einfach sichtbar.
  const fetchData = async (force = false, background = false, quiet = false) => {
    const authToken = token || localStorage.getItem('active_token');
    if (!authToken || authToken === "null") return;

    if (isFetchingRef.current) return; 

    const now = Date.now();
    const CACHE_TIME = 15 * 60 * 1000; 
    if (!force && (now - lastFetchTimeRef.current < CACHE_TIME) && patientData) {
        return; 
    }
    
    isFetchingRef.current = true;
    if (!background) setLoading(true);
    if (!quiet) setErrorMsg(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000); 

    try {
        // Token im Authorization-Header statt in der URL (landet sonst in Logs/History).
        // Reine Verbindungsfehler (Funkloch, Handy wacht gerade auf) werden markiert.
        // Mitteilungen nur beim Start, nach einem Push oder höchstens alle 10 Min. mitladen.
        const mitMitteilungen = patMitteilungenErzwingenRef.current || !patMitteilungenStandRef.current
            || Date.now() - patMitteilungenStandRef.current > VOLL_ABSTAND_MS;
        const response = await fetch(`/api/app-data${mitMitteilungen ? '?mitteilungen=1' : ''}`, {
            signal: controller.signal,
            headers: { 'Authorization': `Bearer ${authToken}` }
        }).catch((err) => { throw Object.assign(err, { netzwerk: true }); });

        if (!response.ok) throw new Error(`Server Fehler: ${response.status}`);

        let json = await response.json();
        
        if (Array.isArray(json) && json.length > 0) {
            json = json[0];
        }

        // Token ungültig oder abgelaufen -> sauber ausloggen
        if (json && json.status === "unauthorized") {
            localStorage.clear();
            setPatientId(null);
            setToken(null);
            // Neustart leert garantiert alle Daten im Speicher (geteilte Geräte). Nur wenn die
            // Sitzung wirklich entfernt ist - sonst droht eine Neustart-Schleife.
            if (!localStorage.getItem('active_token')) window.location.reload();
            return;
        }

        clearTimeout(timeoutId);
        lastFetchTimeRef.current = Date.now();
        if (quiet) setErrorMsg(null); // Verbindung steht wieder -> alten Hinweis entfernen

        if (json.data) {
            if (json.data.patienten_daten) {
                const p = json.data.patienten_daten;
                setPatientData(p.fields ? p.fields : p);
            }

            const cData = json.data.kontakte || [];
            setContactData(cData);

            // Dokumente laden
            const dData = json.data.dokumente || [];
            setDocuments(dData.map((d:any) => ({
                id: d.id,
                Typ: getValue(d, 'Typ'),
                Dateiname: getValue(d, 'Dateiname') || getFileName(d, 'Datei'),
                Link: getFileUrl(d, 'Datei'),
                Richtung: getValue(d, 'Richtung'),
                Vom_Patienten_Gesehen: getValue(d, 'Vom_Patienten_Gesehen'),
                Vom_Patienten_Bestaetigt_Am: getValue(d, 'Vom_Patienten_Bestätigt_Am'),
                Datum: getValue(d, 'Datum') || getValue(d, 'Erstellt'),
                Bezahlt: getValue(d, 'Bezahlt') === 'true' || getValue(d, 'Bezahlt') === 'Bezahlt' || d.fields?.Bezahlt === true
            })));

            // Mitteilungen des Pflegedienstes (nur wenn mitgeliefert - sonst Stand behalten)
            if (Array.isArray(json.data.mitteilungen)) {
                const liste = json.data.mitteilungen;
                setPatMitteilungen(liste);
                patMitteilungenStandRef.current = Date.now();
                patMitteilungenErzwingenRef.current = false;
                // Erste Nutzung auf diesem Gerät: Stand übernehmen (nur frische bleiben neu)
                setPatGesehen((prev) => {
                    if (prev !== null) return prev;
                    const basis = liste.filter((m: any) => Date.now() - datumMs(m.datum) >= 3 * TAG_MS).map((m: any) => m.key);
                    if (patientId) speichereJson(patGesehenSchluessel(patientId), basis);
                    return basis;
                });
            }
            // News (kommen mit den Mitteilungen; nur wenn mitgeliefert - sonst Stand behalten).
            // Frische Liste = frische Bild-Adressen: Bilder, die vorhin nicht luden (Funkloch), bekommen einen neuen Versuch.
            if (Array.isArray(json.data.news)) {
                const liste = newsListe(json.data.news);
                patNewsRef.current = liste;
                newsStandRef.current = Date.now();
                setPatNews(liste);
                setNewsBildFehlt((p) => (Object.keys(p).length ? {} : p));
            }

            const bData = json.data.besuche || [];
            const mappedBesuche = bData.map((b: any) => {
                return { 
                    id: b.id, 
                    ...b,
                    Tätigkeit: getValue(b, 'Tätigkeit'), 
                    Uhrzeit: getValue(b, 'Uhrzeit'),
                    Status: getValue(b, 'Status'),
                    Notiz_Patient: getValue(b, 'Notiz_Patient'),
                    Pfleger_Name: getValue(b, 'Pfleger_Name')
                }; 
            });
            const sortedBesuche = mappedBesuche.sort((a:any, b:any) => {
                const dA = new Date(unbox(a.Uhrzeit)).getTime() || 0;
                const dB = new Date(unbox(b.Uhrzeit)).getTime() || 0;
                return dA - dB;
            });

            if (besucheRef.current.length > 0 && sortedBesuche.length > 0) {
                const changes: string[] = [];
                sortedBesuche.forEach((newItem: any) => {
                    const oldItem = besucheRef.current.find((old: any) => old.id === newItem.id);
                    if (!oldItem || unbox(oldItem.Status) !== unbox(newItem.Status)) {
                        changes.push(newItem.id);
                    }
                });
                if (changes.length > 0) {
                    if (background) setShowUpdateBanner(true);
                    else {
                        setHighlightedIds(changes);
                        setTimeout(() => setHighlightedIds([]), 180000);
                    }
                }
            }
            setBesuche(sortedBesuche);
            besucheRef.current = sortedBesuche;
            // Eben getippte Antworten sind in diesen Daten enthalten (src/termine.ts): Ab jetzt zählt der Stand des Servers.
            const ueberholt = ueberholteAntworten(terminAntwortRef.current, now);
            if (ueberholt.length > 0) {
                ueberholt.forEach((id) => { delete terminAntwortRef.current[id]; });
                setConfirmedTermine((prev) => prev.filter((id) => !ueberholt.includes(id)));
                setPendingChanges((prev) => prev.filter((id) => !ueberholt.includes(id)));
            }

            const tData = json.data.tasks || [];
            setTasks(tData.map((t: any) => {
                return { 
                    id: t.id, 
                    text: getValue(t, 'Aufgabentext') || "Aufgabe", 
                    done: getValue(t, 'Status') === "Erledigt" 
                };
            }));
        }

    } catch (e: any) {
        if (e.name === 'AbortError') {
            if (!background && !quiet) setErrorMsg("Zeitüberschreitung – bitte Internetverbindung prüfen und erneut laden.");
        } else {
            if (!background && !quiet) setErrorMsg("Ladefehler. Bitte erneut versuchen.");
            // Verbindungsaussetzer bei der automatischen Aktualisierung sind kein App-Fehler.
            if (!(quiet && e && e.netzwerk)) reportClientError('fetchData', e, { background, quiet });
        }
    } finally {
        clearTimeout(timeoutId);
        isFetchingRef.current = false;
        if (!background) setLoading(false);
        setFertigFuer(patientId); // mit Daten oder mit einem Fehler: Ab jetzt zeigt die App sich selbst
    }
  };

  // Auch auf den Schlüssel achten: Steht auf dem Gerät noch die Klienten-ID, aber kein Schlüssel mehr, ändert die
  // Anmeldung desselben Klienten nur ihn - ohne diesen zweiten Auslöser bliebe die App leer.
  useEffect(() => {
      if (patientId) fetchData(false);
  }, [patientId, token]);

  // Beim Zurückkehren in die App (z. B. Tipp auf eine Push-Nachricht) leise aktualisieren.
  // iOS und Android holen eine bereits geöffnete App nur in den Vordergrund, ohne sie neu
  // zu laden - ohne diesen Schritt sähe der Klient bis zum nächsten Tab-Wechsel den alten
  // Stand (z. B. ein gerade bereitgestelltes Dokument fehlt). Kein Polling: reagiert nur
  // auf das Öffnen der App, höchstens alle 45 s. Kurze Verzögerung, weil das Netz nach dem
  // Aufwachen des Handys (v. a. iOS) einen Moment braucht.
  const fetchDataRef = useRef(fetchData);
  fetchDataRef.current = fetchData;
  useEffect(() => {
      if (!patientId) return;
      let timer: number | undefined;
      const beimZurueckkehren = () => {
          if (document.visibilityState !== 'visible') return;
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
              if (Date.now() - lastFetchTimeRef.current > 45000) fetchDataRef.current(true, false, true);
          }, 800);
      };
      document.addEventListener('visibilitychange', beimZurueckkehren);
      window.addEventListener('focus', beimZurueckkehren);
      return () => {
          document.removeEventListener('visibilitychange', beimZurueckkehren);
          window.removeEventListener('focus', beimZurueckkehren);
          window.clearTimeout(timer);
      };
  }, [patientId]);

  // Geräte-Ausrichtung verfolgen (Signatur-Pad nur im Querformat)
  useEffect(() => {
      const update = () => setIsLandscape(window.innerWidth > window.innerHeight);
      window.addEventListener('resize', update);
      window.addEventListener('orientationchange', update);
      return () => {
          window.removeEventListener('resize', update);
          window.removeEventListener('orientationchange', update);
      };
  }, []);

  // App-Icon-Badge löschen, sobald die App geöffnet/sichtbar ist
  useEffect(() => {
      const clearBadge = () => {
          if ('clearAppBadge' in navigator) {
              (navigator as any).clearAppBadge().catch(() => {});
          }
      };
      clearBadge();
      const onVisible = () => { if (document.visibilityState === 'visible') clearBadge(); };
      document.addEventListener('visibilitychange', onVisible);
      return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Push-Status beim Login prüfen (kein automatisches Nachfragen)
  // iOS: Web-Push funktioniert NUR, wenn die App zum Home-Bildschirm hinzugefügt wurde.
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  useEffect(() => {
      if (!patientId) return;
      if (typeof Notification === 'undefined' || !('PushManager' in window)) {
          // iOS im Safari-Tab: Push-API existiert erst nach "Zum Home-Bildschirm"
          setPatientPushStatus(isIOS && !isStandalone ? 'install' : 'denied');
          return;
      }
      if (Notification.permission === 'denied') { setPatientPushStatus('denied'); return; }
      isPushSubscribed().then(subscribed => {
          const aktiv = subscribed && Notification.permission === 'granted';
          setPatientPushStatus(aktiv ? 'granted' : 'idle');
          // Abo dieses Geräts gehört ab jetzt diesem Klienten (auch wenn es von einem vorherigen
          // Konto stammt) - der Server entfernt es bei allen anderen Konten.
          if (aktiv) pushAboUebernehmen(token || localStorage.getItem('active_token'));
      });
  }, [patientId]);

  const aktivierePush = async () => {
      try {
          if (typeof Notification === 'undefined' || !('PushManager' in window)) {
              setPatientPushStatus(isIOS && !isStandalone ? 'install' : 'denied');
              return;
          }
          if (Notification.permission === 'denied') {
              setPatientPushStatus('denied');
              return;
          }
          const ok = await subscribeToPush(token!);
          if (ok) {
              setPatientPushStatus('granted');
          } else if ((Notification.permission as string) === 'denied') {
              setPatientPushStatus('denied');
          } else {
              alert('Ohne erlaubte Benachrichtigungen können wir Sie nicht über neue Termine oder Dokumente informieren.');
          }
      } catch (err: any) {
          console.error('Push-Aktivierung fehlgeschlagen:', err);
          alert('Benachrichtigungen konnten nicht aktiviert werden: ' + err.message);
      }
  };

  // Push-Abo hart erneuern (altes verwerfen, neu abonnieren, serverseitig speichern).
  // Funktioniert für Klient und Mitarbeiter - je nach übergebenem Token.
  const pushErneuern = async (authToken: string | null) => {
      if (!authToken) { alert('Bitte zuerst neu anmelden.'); return; }
      try {
          const reg = await navigator.serviceWorker.ready;
          const alt = await reg.pushManager.getSubscription();
          if (alt) { await alt.unsubscribe(); }
          const permission = await Notification.requestPermission();
          if (permission !== 'granted') {
              alert('Bitte Benachrichtigungen in den Geräte-Einstellungen erlauben.');
              return;
          }
          const sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: VAPID_APP_SERVER_KEY,
          });
          const res = await fetch('/api/save-subscription', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token: authToken, subscription: sub }),
          });
          if (!res.ok) throw new Error('Speichern fehlgeschlagen (' + res.status + ')');
          alert('Benachrichtigungen wurden erneuert.');
      } catch (err: any) {
          alert('Erneuern fehlgeschlagen: ' + err.message);
      }
  };

  // Dokument als gelesen markieren
  const markAsSeen = (id: string) => {
      const doc = documents.find(d => d.id === id);
      // Bereits serverseitig gesehen -> nichts tun (kein doppelter Call)
      if (doc && unbox(doc.Vom_Patienten_Gesehen)) return;
      // localStorage weiter pflegen (Alt-Kompatibilität)
      if (!seenDocIds.includes(id)) {
          const newSeen = [...seenDocIds, id];
          setSeenDocIds(newSeen);
          localStorage.setItem('seen_docs', JSON.stringify(newSeen));
      }
      // Optimistisch: Punkt/Badge reagiert sofort (Quelle der Wahrheit ist der Server)
      setDocuments(prev => prev.map(d => d.id === id ? { ...d, Vom_Patienten_Gesehen: 'true' } : d));
      // Server geräteübergreifend informieren, danach neu laden -> Badges verschwinden sofort
      fetch('/api/mark-seen', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token, documentId: id })
      }).then(() => fetchData(true)).catch(e => console.error(e));
  };

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); 
    const formular = e.currentTarget;
    setLoginError(null);

    setIsLoggingIn(true);
    try {
      const res = await fetch('/api/patient-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'L' + fullName, code: loginCode }) });
      const data = await res.json().catch(() => ({}));
      if (data.status === "success" && data.patientId && data.token) {
        localStorage.setItem('active_patient_id', data.patientId);
        localStorage.setItem('active_token', data.token);
        formularHoeheRef.current = formular.getBoundingClientRect().height;
        setPatientId(data.patientId);
        setToken(data.token);
      } else { 
          setLoginError(anmeldeFehlerText(res.status, data && data.message, 'klient')); // gesperrt / Störung / falsch (src/anmeldung.ts)
      }
    } catch (e) { setLoginError("Verbindungsfehler beim Login."); } finally { setIsLoggingIn(false); }
  };

  // Datei-Adresse einer Lohnabrechnung: über ihre ID (der Server prüft, dass sie dem
  // eingeloggten Mitarbeiter gehört und noch verfügbar ist) - die Airtable-URL bleibt intern.
  const lohnDateiUrl = (lohn: any, ansicht: boolean): string => {
    const authToken = mitarbeiterToken || localStorage.getItem('active_mitarbeiter_token') || '';
    if (lohn && lohn.lohnId) {
      return `/api/lohn-download?lohnId=${encodeURIComponent(lohn.lohnId)}&nr=${encodeURIComponent(String(lohn.nr || 0))}${ansicht ? '&ansicht=1' : ''}&token=${encodeURIComponent(authToken)}`;
    }
    const fileName = (lohn && lohn.name) || `Lohnabrechnung_${(lohn && lohn.zeitraum) || ''}.pdf`;
    return `/api/lohn-download?url=${encodeURIComponent((lohn && lohn.url) || '')}&name=${encodeURIComponent(fileName)}&token=${encodeURIComponent(authToken)}`;
  };

  const handleLohnDownload = async (lohn: any) => {
    setLohnDownloading(true);
    try {
        const endung = (/\.[A-Za-z0-9]{2,4}$/.exec(String(lohn.name || '')) || ['.pdf'])[0];
        const fileName = lohn.lohnId
          ? `${String(lohn.titel || 'Lohnabrechnung').replace(/\s+/g, '_')}${lohn.anzahl > 1 ? `_${Number(lohn.nr || 0) + 1}` : ''}${endung}`
          : (lohn.name || `Lohnabrechnung_${lohn.zeitraum || ''}.pdf`);
        const response = await fetchWithTimeout(lohnDateiUrl(lohn, false), {}, 30000);
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(response.status === 410 ? 'Diese Lohnabrechnung ist nicht mehr verfügbar.' : `Server antwortete mit ${response.status}: ${text}`);
        }
        const blob = await response.blob();
        const file = new File([blob], fileName, { type: blob.type || 'application/pdf' });

        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: 'Lohnabrechnung' });
        } else {
            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(blobUrl);
        }
        setActiveModal(null);
    } catch (err: any) {
        if (err.name !== 'AbortError') {
            console.error('Fehler beim Lohn-Download:', err);
            alert('Fehler beim Herunterladen: ' + err.message);
        }
    }
    setLohnDownloading(false);
  };

  // Vorschau einer Lohnabrechnung IN der App (src/PdfVorschau.tsx) statt window.open: In der
  // installierten App stand die PDF sonst ohne Browser-Leiste im App-Fenster - kein Weg zurück.
  // Ein eigener Verlaufseintrag sorgt dafür, dass auch die Zurück-Geste/-Taste (Android) nur
  // die Vorschau schließt und nicht die App verlässt.
  const lohnVorschauNr = useRef(0); // je Öffnen neu - ein später Rückfall schließt nie die nächste
  useEffect(() => {
    const zurueck = () => setLohnVorschau(null);
    window.addEventListener('popstate', zurueck);
    return () => window.removeEventListener('popstate', zurueck);
  }, []);
  const oeffneLohnVorschau = (lohn: any) => {
    lohnVorschauNr.current += 1;
    setActiveModal(null);
    setLohnVorschau({ ...lohn, vorschauNr: lohnVorschauNr.current });
    try { window.history.pushState({ wlVorschau: true }, ''); } catch { /* dann schließt nur der Knopf */ }
  };
  const schliesseLohnVorschau = () => {
    const nr = lohnVorschauNr.current;
    let eigenerEintrag = false;
    try { eigenerEintrag = !!(window.history.state && window.history.state.wlVorschau); } catch { /* ohne Verlauf */ }
    if (eigenerEintrag) {
      window.history.back(); // popstate schließt die Vorschau
      // Rückfall, falls popstate ausbleibt - aber nur für genau diese Vorschau
      window.setTimeout(() => setLohnVorschau((v: any) => (v && v.vorschauNr === nr ? null : v)), 400);
    } else {
      setLohnVorschau(null);
    }
  };

  // Rechnung aufs Handy laden (Dateien-App via Web-Share, sonst Blob-Download)
  const downloadRechnung = async (item: any) => {
    try {
        const name = item.dateiname || 'Rechnung.pdf';
        const authToken = token || localStorage.getItem('active_token') || '';
        const proxyUrl = `/api/lohn-download?url=${encodeURIComponent(item.url)}&name=${encodeURIComponent(name)}&token=${encodeURIComponent(authToken)}`;
        const res = await fetchWithTimeout(proxyUrl, {}, 30000);
        if (!res.ok) throw new Error(`Server antwortete mit ${res.status}`);
        const blob = await res.blob();
        const file = new File([blob], name, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: name });
        } else {
            const u = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = u; a.download = file.name;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(u);
        }
    } catch (err: any) {
        if (err.name !== 'AbortError') {
            console.error('Fehler beim Rechnungs-Download:', err);
            alert('Fehler beim Herunterladen: ' + err.message);
        }
    }
  };

  const openSignModal = (doc: any) => {
    setSignDoc(doc);
    setSignaturStep(1);
    setSigKlient(null);
    setSigBestaetigung(null);
    setActiveModal('sign');
  };
  const closeSignModal = () => {
    setActiveModal(null);
    setSignDoc(null);
    setSignaturStep(1);
    setSigKlient(null);
    setSigBestaetigung(null);
  };

  const handleSignSubmit = async () => {
    if (!signDoc || !token || !sigKlient) return;
    setIsSigning(true);
    try {
        const res = await fetch('/api/sign-document', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, originalDocumentId: signDoc.id, signaturKlient: sigKlient, signaturBestaetigung: sigBestaetigung }),
        });
        if (!res.ok) {
            const t = await res.text().catch(() => '');
            throw new Error(`Server antwortete mit ${res.status}: ${t}`);
        }
        closeSignModal();
        fetchData(true);
    } catch (err: any) {
        console.error('Bestätigung fehlgeschlagen:', err);
        alert('Fehler beim Absenden der Unterschriften: ' + err.message);
    }
    setIsSigning(false);
  };

  // Aufgabe abhaken – nur in diese Richtung: Zurück auf „Offen“ kann nur der Pflegedienst (Airtable); die
  // Schnittstelle lehnt alles andere ab (api/update-task.js). Erledigte Aufgaben sind in der Liste keine Knöpfe mehr.
  const taskErledigen = async (id: string) => {
    if (tasks.some(t => t.id === id && t.done)) return;
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done: true } : t));
    try {
      const res = await fetchWithTimeout('/api/update-task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ taskId: id, done: true, token: token }) });
      if (res.status === 404) { // inzwischen vom Büro gelöscht
        setTasks(prev => prev.filter(t => t.id !== id));
        alert('Diese Aufgabe gibt es nicht mehr. Die Ansicht wird aktualisiert.');
        fetchData(true);
        return;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Server antwortete mit ${res.status}: ${text}`);
      }
    } catch (err: any) {
      console.error('Fehler beim Aktualisieren der Aufgabe:', err);
      setTasks(prev => prev.map(t => t.id === id ? { ...t, done: false } : t));
      alert('Fehler beim Speichern der Aufgabe: ' + err.message);
    }
  };

  const handleTerminConfirm = async (recordId: string, uhrzeit: string) => {
    setConfirmedTermine([...confirmedTermine, recordId]);
    try {
        const res = await fetchWithTimeout('/api/service-submit', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token, typ: 'Termin_bestatigen', recordId: recordId, uhrzeit: uhrzeit || undefined }), // Uhrzeit, die der Klient gerade sieht
        });
        if (res.status === 409 || res.status === 404) { // inzwischen abgesagt, geändert bzw. gelöscht: verständlich melden, neu laden
            const geaendert = res.status === 409 && (await res.json().catch(() => null))?.grund === 'geaendert';
            setConfirmedTermine(prev => prev.filter(id => id !== recordId));
            if (geaendert) alert('Der Pflegedienst hat diesen Termin inzwischen geändert. Bitte sehen Sie ihn sich noch einmal an.');
            else alert(res.status === 409 ? 'Dieser Termin wurde inzwischen abgesagt.' : 'Diesen Termin gibt es nicht mehr. Die Ansicht wird aktualisiert.');
            fetchData(true);
            return;
        }
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`Server antwortete mit ${res.status}: ${text}`);
        }
        terminAntwortRef.current[recordId] = Date.now();
        setTimeout(() => fetchData(true), 1500);
    } catch (err: any) {
        console.error('Fehler beim Bestätigen des Termins:', err);
        setConfirmedTermine(prev => prev.filter(id => id !== recordId));
        alert('Fehler beim Bestätigen des Termins: ' + err.message);
    }
  };

  const handleTerminReschedule = async (recordId: string, oldDateRaw: string) => {
    if(!newTerminDate) return;
    setIsSending(true);
    setPendingChanges([...pendingChanges, recordId]);
    setEditingTermin(null);
    try {
        let nachricht = `Verschiebung gewünscht von ${formatDate(oldDateRaw)} auf ${formatDate(newTerminDate)}`;
        if (newTerminTime) nachricht += ` um ca. ${newTerminTime} Uhr`;
        const res = await fetchWithTimeout('/api/service-submit', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token, typ: 'Terminverschiebung', recordId: recordId, nachricht: nachricht }),
        });
        if (res.status === 409 || res.status === 404) { // inzwischen abgesagt bzw. gelöscht: verständlich melden, neu laden
            setPendingChanges(prev => prev.filter(id => id !== recordId));
            alert(res.status === 409 ? 'Dieser Termin wurde inzwischen abgesagt.' : 'Diesen Termin gibt es nicht mehr. Die Ansicht wird aktualisiert.');
            fetchData(true);
            setIsSending(false);
            return;
        }
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`Server antwortete mit ${res.status}: ${text}`);
        }
        terminAntwortRef.current[recordId] = Date.now();
        setNewTerminDate(""); setNewTerminTime("");
        setTimeout(() => fetchData(true), 1500);
    } catch (err: any) {
        console.error('Fehler bei Terminverschiebung:', err);
        setPendingChanges(prev => prev.filter(id => id !== recordId));
        alert('Fehler beim Senden der Terminänderung: ' + err.message);
    }
    setIsSending(false);
  };

  const handleNewTerminRequest = async () => {
      if(!requestDate) return;
      // Wichtig: Die Anfrage wird NICHT als (Geister-)Termin in die Liste geschrieben.
      // Sie geht in die separate Inbox „Terminanfragen“; der Pflegedienst legt darauf
      // erst nach Mitarbeiter-Zuweisung einen echten Termin an. Der Klient bekommt nur
      // eine Bestätigung.
      const saveDate = requestDate;
      const saveTime = requestTime;
      const saveReason = requestReason;
      setRequestDate(""); setRequestTime(""); setRequestReason("");
      setIsSending(true);
      try {
        let note = `Wunschtermin: ${formatDate(saveDate)}`;
        if (saveTime) note += ` um ${saveTime} Uhr`;
        const res = await fetchWithTimeout('/api/service-submit', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token: token, typ: 'Terminanfrage',
              betreff: saveReason || 'Terminanfrage',
              wunschDatum: saveDate, wunschZeit: saveTime || undefined,
              nachricht: note,
            }),
        });
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`Server antwortete mit ${res.status}: ${text}`);
        }
        setActiveModal(null);
        // Kein „success“: der Stand bliebe sonst stehen und der Upload-Knopf zeigte „Erfolgreich!“, der
        // Urlaub-Knopf „Eingetragen!“, bevor dort etwas gesendet wurde (Gesamtprüfung 29.11.2026).
        setSentStatus('idle');
        alert('Ihre Terminanfrage wurde übermittelt. Der Pflegedienst meldet sich bei Ihnen und trägt den Termin dann ein.');
      } catch (err: any) {
          console.error('Fehler bei Terminanfrage:', err);
          setSentStatus('error');
          alert('Fehler beim Senden der Terminanfrage: ' + err.message);
      }
      setIsSending(false);
  };

  const submitData = async (type: string, payload: string) => {
    setIsSending(true);
    try {
      if (activeModal === 'upload' && selectedFiles.length > 0) {
          // ALLE ausgewählten Dateien senden (vorher nur die erste), je Datei ein Dokument. Fotos werden vorher
          // verkleinert - Handyfotos lagen sonst über der 4,5-MB-Grenze je Anfrage (src/upload.ts).
          const anzahl = selectedFiles.length;
          for (let i = 0; i < anzahl; i++) {
              const datei = await dateiVorbereiten(selectedFiles[i]);
              const res = await fetchWithTimeout('/api/upload-document', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    token: token, typ: type.replace('-Upload', ''),
                    filename: datei.name, mimeType: datei.type, fileBase64: datei.base64,
                  }),
              }, 60000);
              if (!res.ok) {
                  const text = await res.text().catch(() => '');
                  const grund = res.status === 413 ? ZU_GROSS_TEXT : `Fehler beim Absenden (Server antwortete mit ${res.status}). ${text.slice(0, 120)}`;
                  throw new UploadFehler(i > 0 ? `${i} von ${anzahl} Dateien wurden gesendet. ${grund}` : grund);
              }
          }
      } else {
          const res = await fetchWithTimeout('/api/service-submit', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token: token, typ: type, nachricht: payload }),
          });
          if (!res.ok) {
              const text = await res.text().catch(() => '');
              throw new Error(`Server antwortete mit ${res.status}: ${text}`);
          }
      }
      setSentStatus('success');
      setTimeout(() => { if (activeModal === 'upload') setActiveModal('folder'); else setActiveModal(null); setSentStatus('idle'); setUrlaubStart(""); setUrlaubEnde(""); setSelectedFiles([]); fetchData(true); }, 1500);
    } catch (err: any) {
      console.error('Fehler beim Absenden:', err);
      setSentStatus('error');
      alert(err instanceof UploadFehler ? err.message : 'Fehler beim Absenden: ' + err.message);
    }
    setIsSending(false);
  };

  const handleBannerClick = () => {
      fetchData(true).then(() => setShowUpdateBanner(false));
  };

  // Login Screen
  // === MITARBEITER: Login, Termine, Push, Urlaub, Lohn (alles über /api) ===
  const handleMitarbeiterLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setIsLoggingIn(true);
    try {
      const res = await fetch('/api/ma-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: fullName, code: loginCode })
      });
      const data = await res.json().catch(() => ({}));
      if (data.status === "success" && data.mitarbeiterId) {
        localStorage.setItem('active_mitarbeiter_id', data.mitarbeiterId);
        localStorage.setItem('active_mitarbeiter_name', data.name || '');
        if (data.token) localStorage.setItem('active_mitarbeiter_token', data.token);
        setMitarbeiterId(data.mitarbeiterId);
        setMitarbeiterName(data.name || '');
        setMitarbeiterToken(data.token || null);
      } else {
        setLoginError(anmeldeFehlerText(res.status, data && data.message, 'mitarbeiter')); // gesperrt / Störung / falsch (src/anmeldung.ts)
      }
    } catch (e) {
      setLoginError("Verbindungsfehler beim Login.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Session abgelaufen/ungültig -> Mitarbeiter sauber ausloggen (statt leerer Liste).
  const logoutMitarbeiterAuth = () => {
    localStorage.removeItem('active_mitarbeiter_id');
    localStorage.removeItem('active_mitarbeiter_name');
    localStorage.removeItem('active_mitarbeiter_token');
    setMitarbeiterId(null);
    setMitarbeiterName('');
    setMitarbeiterToken(null);
    // Geladene Daten verwerfen - meldet sich am selben Gerät jemand anderes an,
    // darf er nichts vom vorherigen Konto sehen (Einsätze, Zeiten, Lohnunterlagen).
    setMitarbeiterTermine([]);
    setZeitTermine(null);
    setLohnListe([]);
    setUrlaubListe([]);
    setUrlaubVon(''); setUrlaubBis(''); setUrlaubNotiz(''); setUrlaubArt('Urlaub'); setUrlaubFehler('');
    maLetzterAbrufRef.current = 0;
    setLoginError('Ihre Sitzung ist abgelaufen. Bitte erneut anmelden.');
  };

  // Auth-Header für Mitarbeiter-Endpunkte.
  const maAuth = () => ({
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${mitarbeiterToken || localStorage.getItem('active_mitarbeiter_token') || ''}`,
  });

  // quiet = automatische Aktualisierung beim Zurückkehren in die App: kein Lade-Kreisel
  // statt der Liste und keine Fehlermeldung - die zuletzt geladenen Einsätze bleiben sichtbar.
  // voll = zusätzlich Mitteilungen + Lohnabrechnungen (App-Start, Tipp auf einen Push,
  // Rückkehr nach >10 Min., Aktualisieren-Knopf) - sonst nur die Einsätze (spart Abfragen).
  const fetchMitarbeiterTermine = async (quiet = false, voll = false) => {
    if (!mitarbeiterId) return;
    if (quiet && maLaedtRef.current) { // es läuft bereits eine Abfrage
      if (voll) maVollNachholenRef.current = true; // Neuigkeiten danach nachholen
      return;
    }
    maLaedtRef.current = true;
    if (!quiet) {
      setMitarbeiterLoading(true);
      setMitarbeiterError(null);
    }
    try {
      const res = await fetchWithTimeout('/api/ma-termine', {
        method: 'POST',
        headers: maAuth(),
        body: JSON.stringify({ format: 2, neuigkeiten: voll })
      }).catch((err) => { throw Object.assign(err, { netzwerk: true }); });
      if (res.status === 401) { logoutMitarbeiterAuth(); return; }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Server antwortete mit ${res.status}: ${text}`);
      }
      const data = await res.json();
      // Anzeigename aktuell halten (z. B. nach Kürzung auf "Vorname N." im Büro).
      const kopfName = res.headers.get('X-Mitarbeiter-Name');
      if (kopfName) {
        let neuerName = '';
        try { neuerName = decodeURIComponent(kopfName).trim(); } catch { neuerName = ''; }
        if (neuerName && neuerName !== mitarbeiterName) {
          try { localStorage.setItem('active_mitarbeiter_name', neuerName); } catch { /* Speicher gesperrt: nur Anzeige */ }
          setMitarbeiterName(neuerName);
        }
      }
      // Format 2: { termine, mitteilungen?, lohn? } - ein Array (ältere Server) geht weiter.
      const liste = Array.isArray(data) ? data : (data && Array.isArray(data.termine) ? data.termine : []);
      liste.sort((a: any, b: any) => {
        // Uhrzeit; ganztägige Abwesenheit über ihr Datum (zeitpunktMs), sonst wie bisher 0.
        const dA = zeitpunktMs(a) || 0;
        const dB = zeitpunktMs(b) || 0;
        return dA - dB;
      });
      setMitarbeiterTermine(liste);
      maLetzterAbrufRef.current = Date.now();
      // Erste Nutzung auf diesem Gerät: heutigen Stand übernehmen (keine NEU-Flut)
      setMaGesehen((prev) => (prev.termine !== null ? prev : maGesehenSpeichern({ ...prev, termine: einsatzStand(liste, heuteBeginn()) })));
      if (voll && data && !Array.isArray(data)) {
        maLetzterVollRef.current = Date.now();
        if (Array.isArray(data.mitteilungen)) {
          const neu: any[] = data.mitteilungen;
          setMaMitteilungen(neu);
          // Erste Nutzung: nur Mitteilungen der letzten 3 Tage gelten als neu
          setMaGesehen((prev) => (prev.mitteilungen !== null ? prev : maGesehenSpeichern({
            ...prev, mitteilungen: neu.filter((m) => Date.now() - datumMs(m.datum) >= 3 * TAG_MS).map((m) => m.key),
          })));
        }
        if (Array.isArray(data.lohn)) lohnUebernehmen(data.lohn);
      }
      if (quiet) setMitarbeiterError(null); // Verbindung steht wieder -> alten Hinweis entfernen
    } catch (err: any) {
      if (!quiet) {
        console.error('Fehler beim Laden der Termine:', err);
        setMitarbeiterError('Termine konnten nicht geladen werden. Bitte erneut versuchen.');
      }
      // Verbindungsaussetzer bei der automatischen Aktualisierung sind kein App-Fehler.
      if (!(quiet && err && (err.netzwerk || err.name === 'AbortError'))) reportClientError('ma-termine', err, { quiet });
    } finally {
      maLaedtRef.current = false;
      if (!quiet) setMitarbeiterLoading(false);
      setMaFertigFuer(mitarbeiterId);
      if (maVollNachholenRef.current) {
        maVollNachholenRef.current = false;
        window.setTimeout(() => maAbrufRef.current(true, true), 0);
      }
    }
  };

  // „Gesehen“-Stand der Mitarbeiter-App speichern (nur IDs/Prüfwerte, je Mitarbeiter).
  function maGesehenSpeichern(neu: MaGesehen): MaGesehen {
    if (mitarbeiterId) speichereJson(maGesehenSchluessel(mitarbeiterId), neu);
    return neu;
  }
  // Lohnabrechnungen übernehmen; erste Nutzung: nur die der letzten 14 Tage gelten als neu.
  function lohnUebernehmen(liste: any[]) {
    setLohnListe(liste);
    setMaGesehen((prev) => (prev.lohn !== null ? prev : maGesehenSpeichern({
      ...prev, lohn: liste.filter((l) => Date.now() - datumMs(l.bereitgestellt) >= 14 * TAG_MS).map((l) => l.id),
    })));
  }
  // Was in einer Ansicht angezeigt wurde, gilt beim Verlassen als gesehen (NEU verschwindet).
  const maGesehenMerken = (tab: string) => {
    setMaGesehen((prev) => {
      if (tab === 'tagesplan' && maLetzterAbrufRef.current > 0) {
        return maGesehenSpeichern({ ...prev, termine: einsatzStand(mitarbeiterTermine, heuteBeginn()) });
      }
      if (tab === 'uebersicht' && maMitteilungen.length > 0) {
        return maGesehenSpeichern({ ...prev, mitteilungen: gesehenErgaenzen(prev.mitteilungen, maMitteilungen.map((m) => m.key)) });
      }
      if (tab === 'lohn' && lohnListe.length > 0) {
        return maGesehenSpeichern({ ...prev, lohn: gesehenErgaenzen(prev.lohn, lohnListe.map((l) => l.id)) });
      }
      return prev;
    });
  };
  const maGesehenMerkenRef = useRef<() => void>(() => {});
  maGesehenMerkenRef.current = () => maGesehenMerken(mitarbeiterTab);
  const maVorherigerTabRef = useRef(mitarbeiterTab);
  useEffect(() => {
    if (maVorherigerTabRef.current !== mitarbeiterTab) maGesehenMerken(maVorherigerTabRef.current);
    maVorherigerTabRef.current = mitarbeiterTab;
  }, [mitarbeiterTab]);
  // Anderer Mitarbeiter angemeldet: dessen gemerkten Stand laden, Neuigkeiten neu holen.
  useEffect(() => {
    setMaGesehen(maGesehenLaden(mitarbeiterId));
    setMaMitteilungen([]);
    maLetzterVollRef.current = 0;
  }, [mitarbeiterId]);

  // Schritt 1: Eingabe validieren und Bestätigungs-Modal öffnen (danach ist die Zeit unveränderbar).
  const saveIstDauer = (besuchId: string, minutenStr: string) => {
    const minuten = parseInt(minutenStr, 10);
    if (!Number.isFinite(minuten) || minuten < 0) { alert('Bitte eine gültige Minutenzahl eingeben.'); return; }
    setDauerConfirm({ besuchId, minuten });
  };

  // Schritt 2: nach Bestätigung im Modal verbindlich speichern -> Airtable.
  const confirmIstDauer = async () => {
    if (!dauerConfirm) return;
    const { besuchId, minuten } = dauerConfirm;
    setDauerSaving(besuchId);
    try {
      const res = await fetchWithTimeout('/api/besuch-dauer', {
        method: 'POST',
        headers: maAuth(),
        body: JSON.stringify({ besuchId, minuten }),
      });
      if (res.status === 401) { logoutMitarbeiterAuth(); return; }
      if (res.status === 409) {
        // Bereits bestätigt (z.B. zweites Gerät / Doppel-Tap): kein Fehler, nur Hinweis + Sperre anzeigen.
        // Hat das Büro den Einsatz inzwischen auf „ohne Zeiterfassung“ gestellt (Spalte „Abrechnen ohne
        // Lohn“), zeigt die Karte das nach dem Neuladen selbst - „Bereits bestätigt“ wäre dann falsch.
        const grund = await res.json().then((j: any) => String((j && j.error) || '')).catch(() => '');
        if (grund !== 'ohne_zeiterfassung') {
          setDauerHinweis(prev => ({ ...prev, [besuchId]: 'Bereits bestätigt. Änderungen nur über das Büro.' }));
        }
        setDauerInput(prev => { const n = { ...prev }; delete n[besuchId]; return n; });
        setDauerConfirm(null);
        await fetchMitarbeiterTermine();
        return;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Server antwortete mit ${res.status}: ${text}`);
      }
      setDauerInput(prev => { const n = { ...prev }; delete n[besuchId]; return n; });
      setDauerConfirm(null);
      await fetchMitarbeiterTermine();
    } catch (err: any) {
      console.error('Fehler beim Speichern der Dauer:', err);
      alert('Dauer konnte nicht gespeichert werden: ' + err.message);
      reportClientError('besuch-dauer', err, {});
    } finally {
      setDauerSaving(null);
    }
  };

  useEffect(() => {
    if (mitarbeiterId && mitarbeiterName) fetchMitarbeiterTermine(false, Date.now() - maLetzterVollRef.current > 60000);
  }, [mitarbeiterId, mitarbeiterName]);

  // Beim Zurückkehren in die App (z. B. Tipp auf „Neuer Einsatz") Einsätze leise
  // aktualisieren - gleiche Regeln wie in der Klienten-App (kein Polling, max. alle 45 s).
  const maAbrufRef = useRef(fetchMitarbeiterTermine);
  maAbrufRef.current = fetchMitarbeiterTermine;

  // Adresse nach dem Start aufräumen (/?ziel=… wird nur einmal ausgewertet).
  useEffect(() => {
    if (!START_ZIEL) return;
    try { window.history.replaceState(null, '', window.location.pathname); } catch { /* nur Kosmetik */ }
  }, []);

  // Service Worker meldet: Push angekommen (App offen) bzw. Push angetippt (App war schon
  // offen) -> passende Ansicht öffnen und Neuigkeiten sofort laden.
  const pushNachrichtRef = useRef<(typ: string, ziel: PushZiel | null) => void>(() => {});
  pushNachrichtRef.current = (typ, ziel) => {
    if (mitarbeiterId) {
      if (typ === 'push-klick') {
        const tab = maTabFuerZiel(ziel);
        if (tab) { setMitarbeiterTab(tab); if (tab === 'lohn') setLohnBereich('abrechnung'); }
      }
      fetchMitarbeiterTermine(true, true);
    } else if (patientId) {
      patMitteilungenErzwingenRef.current = true;
      if (typ === 'push-klick') {
        const tab = patTabFuerZiel(ziel);
        if (tab) setActiveTab(tab);
        fetchData(true, false, true);
      } else {
        fetchData(true, true);
      }
    }
  };
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const beiNachricht = (e: MessageEvent) => {
      const d = (e && e.data) || {};
      if (d.typ !== 'push-klick' && d.typ !== 'push-eingang') return;
      pushNachrichtRef.current(d.typ, istPushZiel(d.ziel) ? d.ziel : null);
    };
    try { navigator.serviceWorker.addEventListener('message', beiNachricht); } catch { return; }
    return () => { try { navigator.serviceWorker.removeEventListener('message', beiNachricht); } catch { /* egal */ } };
  }, []);

  // Klienten-App: Mitteilungen als gelesen merken (Knopf „Verstanden“).
  const patMitteilungenGelesen = () => {
    setPatGesehen((prev) => {
      const neu = gesehenErgaenzen(prev, patMitteilungen.map((m) => m.key));
      if (patientId) speichereJson(patGesehenSchluessel(patientId), neu);
      return neu;
    });
  };
  // Anderer Klient angemeldet: dessen gemerkten Stand laden.
  useEffect(() => {
    const g = patientId ? ladeJson<any>(patGesehenSchluessel(patientId), null) : null;
    setPatGesehen(Array.isArray(g) ? g : null);
    setPatMitteilungen([]);
    patMitteilungenStandRef.current = 0;
    const n = patientId ? ladeJson<any>(newsGesehenSchluessel(patientId), null) : null;
    setNewsGesehen(Array.isArray(n) ? n : null);
    setPatNews([]);
    patNewsRef.current = [];
    newsStandRef.current = 0;
    setNewsBildFehlt({});
  }, [patientId]);
  // Reiter „News“ geöffnet: alle Einträge gelten als angesehen (der rote Punkt am Reiter verschwindet).
  useEffect(() => {
    if (activeTab !== NEWS_REITER || patNews.length === 0) return;
    const neu = neueNews(patNews, newsGesehen);
    if (neu.length === 0) return;
    const stand = gesehenErgaenzen(newsGesehen, neu);
    setNewsGesehen(stand);
    if (patientId) speichereJson(newsGesehenSchluessel(patientId), stand);
  }, [activeTab, patNews, newsGesehen, patientId]);
  // Kein laufender Eintrag mehr: Der Reiter verschwindet – wer ihn gerade offen hat, landet auf der Startseite.
  useEffect(() => {
    if (activeTab === NEWS_REITER && patNews.length === 0) setActiveTab('dashboard');
  }, [activeTab, patNews]);
  // Reiter „News“ öffnet immer von oben – ob über den Banner der Startseite oder über die Fußleiste. Ausnahme: Der
  // Hinweis „Neues Infovideo“ springt zur Karte mit dem Video (meist ist das ohnehin die oberste).
  useEffect(() => {
    if (activeTab !== NEWS_REITER) return;
    const ziel = newsZielRef.current;
    newsZielRef.current = '';
    const karte = ziel ? document.getElementById(newsKartenId(ziel)) : null;
    if (karte && karte.previousElementSibling && karte.previousElementSibling.tagName === 'ARTICLE') karte.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
  }, [activeTab]);
  // Tipp auf den Banner der Startseite: Reiter „News“ öffnen; Daten auffrischen wie bei jedem Reiterwechsel.
  const newsOeffnen = () => {
    setActiveTab(NEWS_REITER);
    if (Date.now() - lastFetchTimeRef.current > 45000) fetchData(true);
  };
  // Startseite: Banner = neuester Eintrag ohne Video; Hinweis = neuestes Infovideo – er bleibt, solange es läuft.
  const newsBannerEintrag = startBanner(patNews);
  const newsVideoEintrag = startVideo(patNews);
  // Tipp auf den Hinweis „Neues Infovideo“: Reiter „News“ bei diesem Eintrag öffnen.
  const newsVideoOeffnen = () => {
    newsZielRef.current = newsVideoEintrag ? newsVideoEintrag.id : '';
    newsOeffnen();
  };
  const newsVideoDienste: NewsVideoDienste = {
    // Frische News holen (neue Datei-Adressen von Airtable) – still, ohne Ladeanzeige und ohne Fehlermeldung.
    // Eine laufende Abfrage wird abgewartet (höchstens 10 s). null = keine frischen News bekommen.
    auffrischen: async () => {
      for (let i = 0; i < 40 && isFetchingRef.current; i++) await new Promise((r) => setTimeout(r, 250));
      const vorher = newsStandRef.current;
      patMitteilungenErzwingenRef.current = true; // News kommen nur zusammen mit den Mitteilungen
      try { await fetchDataRef.current(true, true, true); } catch (_) { /* fetchData meldet selbst */ }
      return newsStandRef.current > vorher ? patNewsRef.current : null;
    },
  };
  // Ein News-Bild lädt nicht (Funkloch, oder die Bild-Adresse von Airtable ist nach rund 2 Stunden abgelaufen): Die
  // Karte bleibt ohne Bild stehen. Mit den nächsten frischen Daten – nach mehr als 10 Minuten bei jedem Reiterwechsel
  // und jeder Rückkehr in die App – kommt eine neue Adresse und das Bild bekommt einen neuen Versuch. Hier wird
  // bewusst nichts nachgeladen und nichts gemeldet: Ein Funkloch auf vielen Geräten würde sonst Abfragen und
  // Alarm-Mails auslösen.
  const newsBildFehler: NewsBildFehler = {
    fehlt: newsBildFehlt,
    melden: (url) => setNewsBildFehlt((p) => (p[url] ? p : { ...p, [url]: true })),
  };
  useEffect(() => {
    if (!mitarbeiterId) return;
    let timer: number | undefined;
    const beimZurueckkehren = () => {
      if (document.visibilityState !== 'visible') {
        // App geht in den Hintergrund: was gerade angezeigt war, gilt als gesehen.
        maGesehenMerkenRef.current();
        return;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const voll = Date.now() - maLetzterVollRef.current > VOLL_ABSTAND_MS;
        if (voll || Date.now() - maLetzterAbrufRef.current > 45000) maAbrufRef.current(true, voll);
      }, 800);
    };
    document.addEventListener('visibilitychange', beimZurueckkehren);
    window.addEventListener('focus', beimZurueckkehren);
    return () => {
      document.removeEventListener('visibilitychange', beimZurueckkehren);
      window.removeEventListener('focus', beimZurueckkehren);
      window.clearTimeout(timer);
    };
  }, [mitarbeiterId]);

  useEffect(() => {
      if (!mitarbeiterId) return;
      isPushSubscribed().then(subscribed => {
          if (subscribed) setMitarbeiterPushStatus('subscribed');
          else if (typeof Notification !== 'undefined' && Notification.permission === 'denied') setMitarbeiterPushStatus('denied');
          else setMitarbeiterPushStatus('idle');
      });
  }, [mitarbeiterId]);

  const handleMitarbeiterPush = async () => {
      if (!mitarbeiterId) return;
      setMitarbeiterPushStatus('loading');
      const ok = await subscribeMitarbeiter(mitarbeiterId, mitarbeiterToken || undefined);
      setMitarbeiterPushStatus(ok ? 'subscribed' : 'denied');
      if (ok) {
        setMitarbeiterPushMsg('Verbindung aktualisiert ✓');
        setTimeout(() => setMitarbeiterPushMsg(''), 3000);
      }
  };

  useEffect(() => {
      if (!mitarbeiterId) return;
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      subscribeMitarbeiter(mitarbeiterId, mitarbeiterToken || undefined).catch((e) => console.log('Stiller Push-Sync fehlgeschlagen:', e));
  }, [mitarbeiterId]);

  const fetchUrlaubListe = async () => {
    if (!mitarbeiterId) return;
    setUrlaubLoading(true);
    try {
      const res = await fetchWithTimeout('/api/urlaub-liste', {
        method: 'POST',
        headers: maAuth(),
        body: JSON.stringify({}),
      });
      if (res.status === 401) { logoutMitarbeiterAuth(); return; }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Server antwortete mit ${res.status}: ${text}`);
      }
      const data = await res.json();
      setUrlaubListe(Array.isArray(data) ? data : []);
      setUrlaubListeFehler(false);
    } catch (err: any) {
      console.error('Fehler beim Laden der Abwesenheiten:', err);
      setUrlaubListeFehler(true);
      reportClientError('urlaub-liste', err, {});
    }
    finally { setUrlaubLoading(false); }
  };

  // Reiter „Abwesenheit“: Art wählen. Wer auf „Krank“ wechselt, bekommt heute als Vorschlag (änderbar).
  const waehleUrlaubArt = (art: AbwesenheitArt) => {
    setUrlaubArt(art);
    setUrlaubFehler('');
    if (art === 'Krank' && !urlaubVon && !urlaubBis) {
      const heute = heuteLokal();
      setUrlaubVon(heute);
      setUrlaubBis(heute);
    }
  };

  // Urlaub beantragen oder krank melden (/api/urlaub-antrag, Feld „Art“). Prüffehler stehen unter dem
  // Formular, technische Fehler gehen zusätzlich an den Betreiber.
  const handleUrlaubAntrag = async () => {
    const fehler = eingabeFehler(urlaubVon, urlaubBis);
    if (!urlaubVon || !urlaubBis || fehler) { setUrlaubFehler(fehler); return; }
    const art = urlaubArt;
    const was = art === 'Krank' ? 'Die Krankmeldung' : 'Der Urlaubsantrag';
    setUrlaubSending(true);
    setUrlaubFehler('');
    try {
      const res = await fetchWithTimeout('/api/urlaub-antrag', {
        method: 'POST',
        headers: maAuth(),
        body: JSON.stringify({ art, von: urlaubVon, bis: urlaubBis, notiz: urlaubNotiz }),
      });
      if (res.status === 401) { logoutMitarbeiterAuth(); return; }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const meldung = data && typeof data.message === 'string' ? data.message : '';
        // Prüffehler (400) und „gerade nicht möglich“ (503) erklärt der Server verständlich.
        if (meldung && (res.status === 400 || res.status === 503)) { setUrlaubFehler(meldung); return; }
        throw new Error(`Server antwortete mit ${res.status}: ${meldung}`);
      }
      setUrlaubVon(''); setUrlaubBis(''); setUrlaubNotiz(''); setUrlaubArt('Urlaub');
      await fetchUrlaubListe();
    } catch (err: any) {
      console.error(`Fehler beim Senden (${was}):`, err);
      setUrlaubFehler(`${was} konnte gerade nicht gesendet werden. Bitte gleich noch einmal versuchen${art === 'Krank' ? ' oder im Büro anrufen' : ''}.`);
      reportClientError('urlaub-antrag', err, { art });
    }
    finally { setUrlaubSending(false); }
  };

  const fetchLohnListe = async () => {
    if (!mitarbeiterId) return;
    setLohnLoading(true);
    try {
      const res = await fetchWithTimeout('/api/lohn-liste', {
        method: 'POST',
        headers: maAuth(),
        body: JSON.stringify({}),
      });
      if (res.status === 401) { logoutMitarbeiterAuth(); return; }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Server antwortete mit ${res.status}: ${text}`);
      }
      const data = await res.json();
      lohnUebernehmen(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error('Fehler beim Laden der Lohnliste:', err);
      alert('Fehler beim Laden der Lohnabrechnungen: ' + err.message);
    }
    finally { setLohnLoading(false); }
  };

  // Zeitnachweis: bei jedem Öffnen FRISCH laden (inkl. noch nicht geprüfter Zeiten).
  // Bewusst kein Dokument/PDF und kein Airtable-Write - reine Laufzeit-Ansicht.
  const fetchZeitnachweis = async () => {
    if (!mitarbeiterId) return;
    setZeitLoading(true);
    setZeitFehler('');
    try {
      const res = await fetchWithTimeout('/api/ma-termine', {
        method: 'POST',
        headers: maAuth(),
        body: JSON.stringify({}),
      });
      if (res.status === 401) { logoutMitarbeiterAuth(); return; }
      if (!res.ok) {
        throw new Error(`Server antwortete mit ${res.status}`);
      }
      const data = await res.json();
      setZeitTermine(Array.isArray(data) ? data : []);
      setZeitStand(new Date());
    } catch (err: any) {
      console.error('Fehler beim Laden des Zeitnachweises:', err);
      setZeitFehler('Der Zeitnachweis konnte nicht geladen werden. Bitte erneut versuchen.');
      reportClientError('zeitnachweis', err, {});
    } finally { setZeitLoading(false); }
  };

  if (mitarbeiterId) {
    const heute = new Date();
    heute.setHours(0,0,0,0);
    const morgen = new Date(heute);
    morgen.setDate(morgen.getDate() + 1);

    // Erstes Laden nach dem Öffnen (noch keine Einsätze im Speicher) - vom ersten Bild an, sonst stünde für einen
    // Augenblick „Heute keine Einsätze“ da. Ohne Namen wird nichts geladen (Auslöser oben), also auch nicht gewartet.
    const ersteLadungMa = ersteLadung({ daten: mitarbeiterTermine.length > 0, laeuft: mitarbeiterLoading,
      konto: mitarbeiterName ? mitarbeiterId : null, fertigFuer: maFertigFuer });

    // Zuordnung über zeitpunktMs: Uhrzeit, ganztägige Abwesenheit über ihr Datum (NaN = nirgends).
    const termineHeute = mitarbeiterTermine.filter(t => {
      const d = zeitpunktMs(t);
      return d >= heute.getTime() && d < morgen.getTime();
    });
    const termineZukunft = mitarbeiterTermine.filter(t => {
      const d = zeitpunktMs(t);
      return d >= morgen.getTime();
    });
    // Reiter „Adressen“: Klienten der letzten 10 Wochen und alle eingeplanten - berechnet aus den
    // ohnehin geladenen Einsätzen (src/klienten.ts), nur solange der Reiter offen ist. Nichts wird
    // gespeichert. Ein Fehler in den Daten zeigt einen Hinweis statt eines Absturzes und wird gemeldet
    // (reportClientError meldet denselben Fehler nur einmal je Sitzung).
    const adressen = mitarbeiterTab === 'adressen'
      ? klientenSicher(mitarbeiterTermine, { heuteBeginnMs: heute.getTime(), jetztMs: Date.now() })
      : { klienten: [], fehler: null };
    if (adressen.fehler) reportClientError('ma-adressen', adressen.fehler);
    const klienten = adressen.klienten;
    // Kundenhinweis (dauerhaft) je Klient – aus denselben Einsätzen, kein eigener Abruf (api/_hinweis.js).
    const kundenHinweise = mitarbeiterTab === 'adressen' ? kundenHinweiseNachKlient(mitarbeiterTermine) : new Map<string, string>();
    const klientTag = (ms: number) => (ms >= heute.getTime() && ms < morgen.getTime() ? 'Heute'
      : new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }));
    // Urlaub/Abwesenheit zählt nicht als Einsatz (Zähler oben); die Karte steht trotzdem in der Liste.
    const einsaetzeHeute = termineHeute.filter((t) => !abwesenheitVon(t));
    const abwesendHeute = termineHeute.filter((t) => !abwesenheitAbgesagt(t)).map(abwesenheitVon).find(Boolean) || '';
    const anzahlEinsaetze = (n: number) => (n === 1 ? '1 Einsatz' : `${n} Einsätze`);

    const heuteText = heute.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });

    // --- NEU-Markierungen (seit dem letzten Blick geändert; Stand liegt auf dem Gerät) ---
    const planMarken = einsatzMarken(mitarbeiterTermine, maGesehen.termine, heute.getTime());
    const planNeuAnzahl = Object.keys(planMarken).length;
    const neueMitteilungKeys = neueSchluessel(maMitteilungen, (m: any) => m.key, maGesehen.mitteilungen,
      (m: any) => Date.now() - datumMs(m.datum) < 3 * TAG_MS);
    const neueMitteilungen = maMitteilungen.filter((m) => neueMitteilungKeys.has(m.key));
    const lohnNeuIds = neueSchluessel(lohnListe, (l: any) => l.id, maGesehen.lohn,
      (l: any) => Date.now() - datumMs(l.bereitgestellt) < 14 * TAG_MS);
    const lohnNeu = lohnListe.filter((l) => lohnNeuIds.has(l.id));
    const markeText: Record<EinsatzMarke, string> = { neu: 'Neu', geaendert: 'Geändert', abgesagt: 'Abgesagt' };
    const markePill = (m?: EinsatzMarke) => (m ? (
      <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${m === 'abgesagt' ? 'bg-[#B5483C] text-white' : 'bg-[#E8890C] text-white'}`}>{markeText[m]}</span>
    ) : null);
    // Reiter wechseln; Einsätze nur nachladen, wenn der Stand älter als 45 s ist.
    const maZuReiter = (tab: 'uebersicht' | 'tagesplan' | 'adressen' | 'urlaub' | 'lohn') => {
      setMitarbeiterTab(tab);
      if (Date.now() - maLetzterAbrufRef.current > 45000) fetchMitarbeiterTermine(true);
      if (tab === 'urlaub') fetchUrlaubListe();
      else if (tab === 'lohn') { setLohnBereich('abrechnung'); fetchLohnListe(); }
    };

    // --- Zeitnachweis (Lohn / Zeit): erfasste Zeiten des gewählten Abrechnungsmonats ---
    // Abrechnungsmonat wie auf dem Stundenzettel: seit November 2026 vom 27. des Vormonats bis
    // zum 26. („Aktueller Monat“ ab dem 27. also schon der nächste). Regel: api/_abrechnung.js.
    const zeitJetzt = new Date();
    const zeitHeute = `${zeitJetzt.getFullYear()}-${String(zeitJetzt.getMonth() + 1).padStart(2, '0')}-${String(zeitJetzt.getDate()).padStart(2, '0')}`;
    const zeitAktuell = abrechnungsmonatFuer(zeitHeute);
    const zeitYm = zeitMonat === 'vormonat' ? monatPlus(zeitAktuell, -1) : zeitAktuell;
    const zeitZeitraum = abrechnungszeitraum(zeitYm);
    const zeitMonatLabel = new Date(`${zeitYm}-01T12:00:00`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    const zeitZeitraumLabel = zeitraumText(zeitZeitraum);
    // Nur ERFASSTE Einsätze zählen (Erledigt_Am gesetzt + Dauer_Ist vorhanden);
    // geplante Termine erscheinen nicht. Zuordnung über das Datum des Einsatzes.
    // Urlaub/Krank/Abwesenheit ist nie Arbeitszeit - wie auf dem Stundenzettel (api/_zeitkonto.js, Regel 5).
    const zeitReihenfolge = (a: any, b: any) => {
      const ka = `${getValue(a, 'Datum') || ''} ${getValue(a, 'Von') || formatTime(getValue(a, 'Uhrzeit'))}`;
      const kb = `${getValue(b, 'Datum') || ''} ${getValue(b, 'Von') || formatTime(getValue(b, 'Uhrzeit'))}`;
      return ka.localeCompare(kb);
    };
    const zeitEinsaetze = (zeitTermine || [])
      .filter((t) => !abwesenheitVon(t))
      .filter((t) => !ohneZeiterfassung(t)) // „Abrechnen ohne Lohn“: nie Arbeitszeit, auch mit eingetragener Zeit
      .filter((t) => getValue(t, 'Erledigt_Am') && Number(getValue(t, 'Dauer_Ist')) > 0)
      .filter((t) => imZeitraum(String(getValue(t, 'Datum') || '').slice(0, 10), zeitZeitraum));
    // Vom Büro eingetragene Stunden („Stunden Urlaub/Gleitzeit“) zählen wie auf dem Stundenzettel
    // zur Summe (Vorgabe 07.11.2026; Krank seit 25.11.2026): bezahlter Urlaub und Krank mit
    // eingetragenen Stunden (nicht Gleitzeit), nicht abgesagt, im Zeitraum - hier erst, wenn der Tag
    // vorbei ist (diese Ansicht zeigt nur Erfasstes; der fertige Zettel am 27. stimmt damit überein).
    const zeitAbwesenheiten = (zeitTermine || [])
      .filter((t) => abwesenheitBezahlt(abwesenheitVon(t)) && !abwesenheitAbgesagt(t) && (abwesenheitsStundenMin(t) || 0) > 0)
      .filter((t) => imZeitraum(String(getValue(t, 'Datum') || '').slice(0, 10), zeitZeitraum))
      .filter((t) => String(getValue(t, 'Datum') || '').slice(0, 10) < zeitHeute);
    // Ebenso die Stunden an ABGESAGTEN Einsätzen mit „Krank“ (Regel 7): ein Eintrag je Tag, gleiche
    // Zeitregel. Gibt es für den Tag eine eigene Zeile derselben Art, gilt nur diese (nichts doppelt).
    const zeitAusfallTage = ausfallTageSicher(zeitTermine || [])
      .filter((a) => imZeitraum(a.datum, zeitZeitraum) && a.datum < zeitHeute)
      .map((a) => ({ id: `ausfall-${a.datum}-${a.art}`, fields: { Datum: a.datum, Von: a.von }, ausfallTag: a }));
    const zeitZeilen = [...zeitEinsaetze, ...zeitAbwesenheiten, ...zeitAusfallTage].sort(zeitReihenfolge);
    const zeitSummeSec = zeitEinsaetze.reduce((s, t) => s + (Number(getValue(t, 'Dauer_Ist')) || 0), 0)
      + zeitAbwesenheiten.reduce((s, t) => s + (abwesenheitsStundenMin(t) || 0) * 60, 0)
      + zeitAusfallTage.reduce((s, t) => s + t.ausfallTag.min * 60, 0);
    const zeitTage: { datum: string; rows: any[] }[] = [];
    for (const t of zeitZeilen) {
      const d = String(getValue(t, 'Datum') || getValue(t, 'Uhrzeit') || '').slice(0, 10);
      const g = zeitTage.find((x) => x.datum === d);
      if (g) g.rows.push(t); else zeitTage.push({ datum: d, rows: [t] });
    }

    const getStatusBadge = (t: any) => {
      const status = getValue(t, 'Status');
      if (status === 'Bestätigt')
        return { text: 'BESTÄTIGT', icon: 'check', bg: '#e6f4ea', color: '#1e4620' };
      if (status === 'Änderungswunsch')
        return { text: 'ÄNDERUNGSWUNSCH DES PATIENTEN', icon: 'alert', bg: '#fce8e6', color: '#993C1D', strong: true };
      if (status === 'Anfrage')
        return { text: 'NEUE ANFRAGE', icon: 'clock', bg: '#fff7ed', color: '#854F0B' };
      if (status === 'Geplant')
        return { text: 'WARTET AUF BESTÄTIGUNG', icon: 'clock', bg: '#fff7ed', color: '#854F0B' };
      return { text: status || 'OFFEN', icon: 'clock', bg: '#f3f4f6', color: '#6b7280' };
    };

    const renderBadgeIcon = (icon: string) => {
      if (icon === 'check') return <Check size={14} strokeWidth={3} />;
      if (icon === 'alert') return <AlertTriangle size={14} strokeWidth={3} />;
      return <AlertCircle size={14} strokeWidth={3} />;
    };

    const handleSendMeldung = async () => {
      if (!meldungTermin || !meldungTyp) return;
      setMeldungSending(true);
      try {
        const patientId = (meldungTermin.fields && meldungTermin.fields.Patient
          && meldungTermin.fields.Patient[0]) || '';
        const besuchId = meldungTermin.id;
        const res = await fetchWithTimeout('/api/meldung-senden', {
          method: 'POST',
          headers: maAuth(),
          body: JSON.stringify({
            typ: meldungTyp,
            patientId: patientId,
            besuchId: besuchId,
            notiz: meldungNotiz,
          }),
        });
        if (res.status === 401) { logoutMitarbeiterAuth(); return; }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`Server antwortete mit ${res.status}: ${text}`);
        }
        setMeldungSent(true);
        setTimeout(() => {
          setMeldungTermin(null);
          setMeldungTyp('');
          setMeldungNotiz('');
          setMeldungSent(false);
        }, 1500);
      } catch (err: any) {
        console.error('Fehler beim Senden der Meldung:', err);
        alert('Fehler beim Senden der Meldung: ' + err.message);
      } finally {
        setMeldungSending(false);
      }
    };

    return (
    <div className="min-h-screen bg-white pb-32">
      {/* Neue Version: erscheint nur, wenn die App nicht von selbst neu starten konnte (src/version.ts) */}
      {newVersion && <NeueVersionHinweis />}
      <header className="py-4 px-4 min-[375px]:px-6 gap-2 bg-[#dccfbc] text-white flex justify-between items-center shadow-sm">
        <img src={LOGO_WEISS_URL} onError={logoErsatz} alt="Logo" className="h-9 min-[375px]:h-11 w-auto shrink-0" />
        <div className="flex items-center gap-2 min-[375px]:gap-3 min-w-0">
          <p className="hidden min-[375px]:block text-xs font-bold italic truncate max-w-[7rem]">{mitarbeiterName}</p>
          <button onClick={() => fetchMitarbeiterTermine(false, true)} className={`bg-white/20 p-3 rounded-full shrink-0 ${mitarbeiterLoading ? 'animate-spin' : ''}`}><RefreshCw size={20}/></button>
          <button onClick={async () => { await pushVomKontoLoesen(mitarbeiterToken || localStorage.getItem('active_mitarbeiter_token')); /* Gerät bekommt keine Pushs dieses Kontos mehr */ localStorage.removeItem('active_mitarbeiter_id'); localStorage.removeItem('active_mitarbeiter_name'); localStorage.removeItem('active_mitarbeiter_token'); setMitarbeiterId(null); setMitarbeiterName(''); setMitarbeiterToken(null); setLoginMode('select'); window.location.reload(); /* Neustart leert alle Daten im Speicher (geteilte Geräte) */ }} className="bg-white/20 p-3 rounded-full"><LogOut size={20}/></button>
        </div>
      </header>

      <main className="max-w-md mx-auto px-6 pt-6">
        {/* Fehler-Banner: Daten konnten nicht geladen werden (statt still leerer Liste) */}
        {mitarbeiterError && (
          <div className="mb-4 bg-[#F8E8E6] border border-[#E5B8B2] text-[#B5483C] rounded-2xl p-4 flex items-center justify-between gap-3">
            <span className="text-sm font-bold">{mitarbeiterError}</span>
            <button onClick={() => fetchMitarbeiterTermine(false, true)} className="text-xs font-black uppercase bg-white/70 rounded-full px-3 py-2 shrink-0">Erneut</button>
          </div>
        )}
        {/* TAB: START / NOTFALL */}
        {mitarbeiterTab === 'uebersicht' && (
          <div className="animate-in fade-in">
            {/* ÜBERSCHRIFT */}
            <div className="text-center mb-6">
              <div className="w-16 h-16 bg-[#F9F7F4] rounded-full flex items-center justify-center mx-auto mb-4"><CalendarDays size={32} className="text-[#b5a48b]" /></div>
              <h2 className="text-3xl font-black text-[#3A3A3A]">Übersicht</h2>
              <p className="text-xs text-gray-400 mt-1">Hallo {mitarbeiterName}, dein Tag im Blick.</p>
            </div>

            {/* NEU FÜR DICH: alles, was seit dem letzten Blick dazugekommen ist (auch ohne Push) */}
            {(neueMitteilungen.length > 0 || planNeuAnzahl > 0 || lohnNeu.length > 0) && (
              <div className="mb-6 bg-[#FFF4E5] border-2 border-[#F5C27A] rounded-[2rem] p-5">
                <p className="text-[11px] font-black tracking-wide text-[#9A5B00] mb-3 flex items-center gap-2"><Bell size={14}/> NEU FÜR DICH</p>
                {neueMitteilungen.map((m) => (
                  <div key={m.key} className="bg-white rounded-2xl p-4 mb-2">
                    <p className="text-sm font-black text-[#3A3A3A]">{m.titel}</p>
                    <p className="text-sm text-gray-600 mt-1 whitespace-pre-line leading-relaxed">{m.text}</p>
                    <p className="text-[10px] text-gray-400 mt-2">{anzeigeZeit(m.datum)}</p>
                  </div>
                ))}
                {planNeuAnzahl > 0 && (
                  <button onClick={() => maZuReiter('tagesplan')} className="w-full bg-white rounded-2xl p-4 mb-2 flex items-center justify-between gap-3 text-left active:scale-[0.98] transition-all">
                    <span className="text-sm font-black text-[#3A3A3A] flex items-center gap-2"><CalendarDays size={16} className="text-[#b5a48b]"/>{planNeuAnzahl === 1 ? '1 Änderung in deinem Plan' : `${planNeuAnzahl} Änderungen in deinem Plan`}</span>
                    <ChevronRight size={16} className="text-gray-400 shrink-0"/>
                  </button>
                )}
                {lohnNeu.map((l) => (
                  <button key={l.id} onClick={() => maZuReiter('lohn')} className="w-full bg-white rounded-2xl p-4 mb-2 flex items-center justify-between gap-3 text-left active:scale-[0.98] transition-all">
                    <span className="text-sm font-black text-[#3A3A3A] flex items-center gap-2"><Euro size={16} className="text-[#b5a48b]"/>{l.titel} ist da</span>
                    <ChevronRight size={16} className="text-gray-400 shrink-0"/>
                  </button>
                ))}
              </div>
            )}

            {/* TAGESPLAN-VORSCHAU */}
            <p className="text-[11px] font-black tracking-wide text-[#0F6E56] mb-2">
              HEUTE · {ersteLadungMa ? 'wird geladen …' : einsaetzeHeute.length === 0 ? (abwesendHeute || 'Heute keine Einsätze') : anzahlEinsaetze(einsaetzeHeute.length)}
            </p>
            {ersteLadungMa ? (
              /* Erstes Laden nach dem Öffnen: nicht kurz „keine Einsätze" anzeigen */
              <div className="bg-white rounded-2xl p-5 text-gray-400 text-center flex items-center justify-center gap-2">
                <RefreshCw size={16} className="animate-spin text-[#b5a48b]" /> Einsätze werden geladen …
              </div>
            ) : termineHeute.length === 0 ? (
              <div className="bg-white rounded-2xl p-5 text-gray-400 italic text-center">Heute keine Einsätze geplant.</div>
            ) : (
              <div className="space-y-3">
                {termineHeute.map((t) => {
                  if (abwesenheitVon(t)) return <AbwesenheitKarte key={t.id} t={t} kompakt marke={markePill(planMarken[t.id])} />;
                  const status = getValue(t, 'Status');
                  const isAbgesagt = status === 'Abgesagt';
                  const tile =
                    status === 'Bestätigt' ? { cls: 'bg-[#EEF6EE] border border-[#CBE3CB] border-l-4 border-l-[#5B9E5B] shadow-lg -translate-y-0.5', label: 'BESTÄTIGT', labelCls: 'text-[#3D7A3D]' }
                    : isAbgesagt ? { cls: 'bg-[#F8E8E6] border border-[#E5B8B2] border-l-4 border-l-[#B5483C] shadow-none', label: 'ABGESAGT', labelCls: 'text-[#B5483C]' }
                    : status === 'Änderungswunsch' ? { cls: 'bg-white border-2 border-[#D85A30]', label: 'ÄNDERUNG', labelCls: 'text-[#993C1D]' }
                    : { cls: 'bg-[#FAF5EE] border border-[#E8DCC8] shadow-sm', label: (status || 'GEPLANT').toUpperCase(), labelCls: 'text-gray-400' };
                  const endzeit = getEndzeitZeile(t);
                  return (
                    <div key={t.id} className={`rounded-2xl p-4 ${tile.cls}`}>
                      <div className="flex items-center gap-3">
                        {/* LINKS: Zeitspanne von – bis (ohne Endzeit: nur Start, wie bisher). „w-0 min-w-full“: Die Endzeit
                            macht die Spalte nie breiter – alles rechts davon steht in jeder Schrift exakt wie bisher. */}
                        <div className="min-w-[44px]">
                          <p className="text-sm font-bold text-gray-700">{formatTime(getValue(t, 'Uhrzeit'))}</p>
                          {endzeit && <p className="w-0 min-w-full text-xs font-bold text-gray-500 whitespace-nowrap">– {endzeit}</p>}
                        </div>
                        <div className="flex-1 text-left">
                          <p className={`text-sm font-black ${isAbgesagt ? 'line-through text-gray-400' : 'text-[#3A3A3A]'}`}>{getValueOr(t, 'Tätigkeit', 'Unterstützung')}</p>
                          <p className={`text-xs ${isAbgesagt ? 'line-through text-gray-400' : 'text-gray-500'}`}>{getValue(t, 'Patient_Name')}</p>
                          {getValue(t, 'Adresse_Klient') && (
                            <a href={mapsUrl(getValue(t, 'Adresse_Klient'))} target="_blank" rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-start gap-1 mt-1 text-[#0F6E56] active:opacity-60">
                              <MapPin size={12} className="mt-0.5 shrink-0" />
                              <span className="text-xs underline decoration-dotted leading-snug">{getValue(t, 'Adresse_Klient')}</span>
                            </a>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {markePill(planMarken[t.id])}
                          <span className={`text-[10px] font-black uppercase ${tile.labelCls}`}>{tile.label}</span>
                        </div>
                      </div>
                      {/* HINWEIS DES BÜROS: unter den Klientendaten, über die ganze Kartenbreite */}
                      <EinsatzHinweis t={t} klein />
                    </div>
                  );
                })}
              </div>
            )}
            <button
              onClick={() => maZuReiter('tagesplan')}
              className="w-full text-[#b5a48b] font-black uppercase text-[11px] flex items-center justify-center gap-2 py-3 mt-3"
            >
              <CalendarDays size={14}/> Vollständigen Tagesplan öffnen <ChevronRight size={14}/>
            </button>

            {/* MITTEILUNGEN des Pflegedienstes (30 Tage) - auch für alle ohne Push */}
            {maMitteilungen.length > 0 && (
              <div className="mt-8">
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-300 text-center">Mitteilungen</p>
                <div className="mt-3 space-y-2">
                  {(maMitteilungenAlle ? maMitteilungen : maMitteilungen.slice(0, 3)).map((m) => (
                    <div key={m.key} className="bg-white rounded-2xl border border-gray-100 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-black text-[#3A3A3A]">{m.titel}</p>
                        {neueMitteilungKeys.has(m.key) && <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-[#E8890C] text-white shrink-0">Neu</span>}
                      </div>
                      <p className="text-sm text-gray-600 mt-1 whitespace-pre-line leading-relaxed">{m.text}</p>
                      <p className="text-[10px] text-gray-400 mt-2">{anzeigeZeit(m.datum)}</p>
                    </div>
                  ))}
                </div>
                {maMitteilungen.length > 3 && (
                  <button onClick={() => setMaMitteilungenAlle(!maMitteilungenAlle)} className="w-full text-[#b5a48b] font-black uppercase text-[11px] py-3">
                    {maMitteilungenAlle ? 'Weniger anzeigen' : `Alle ${maMitteilungen.length} anzeigen`}
                  </button>
                )}
              </div>
            )}

            {/* NOTRUFE */}
            <div className="mt-8">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-300 text-center">Notrufe</p>
              <div className="mt-3 flex gap-3 mb-3">
                <a href="tel:112" className="flex-1 bg-[#FCEBEB] rounded-[1.5rem] p-4 text-center">
                  <p className="text-[11px] font-black tracking-wide text-[#791F1F]">RETTUNGSDIENST</p>
                  <p className="text-3xl font-black text-[#A32D2D]">112</p>
                </a>
                <a href="tel:110" className="flex-1 bg-[#E6F1FB] rounded-[1.5rem] p-4 text-center">
                  <p className="text-[11px] font-black tracking-wide text-[#0C447C]">POLIZEI</p>
                  <p className="text-3xl font-black text-[#185FA5]">110</p>
                </a>
              </div>
              <a href="tel:116117" className="flex items-center justify-between bg-[#F1EFE8] rounded-2xl p-4">
                <div>
                  <p className="text-[11px] text-gray-500">Ärztlicher Bereitschaftsdienst</p>
                  <p className="text-xl font-black text-gray-800">116 117</p>
                </div>
                <Phone size={24} className="text-gray-400" />
              </a>
            </div>

            {/* GEDÄCHTNISSTÜTZE / 5 W-FRAGEN */}
            <div className="mt-10">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-300 text-center">Gedächtnisstütze</p>
              <div className="mt-3">
                <div className="flex items-center gap-2 mb-3 text-[#993C1D]">
                  <Phone size={16} />
                  <h3 className="text-sm font-black">Die 5 W-Fragen beim Notruf</h3>
                </div>
                <div className="bg-white rounded-[2rem] border border-gray-100 overflow-hidden">
                  {[
                    ['WO?', 'Genaue Adresse des Klienten'],
                    ['WAS?', 'Was ist passiert?'],
                    ['WIE VIELE?', 'Anzahl betroffener Personen'],
                    ['WELCHE?', 'Welche Verletzungen oder Beschwerden?'],
                    ['WARTEN!', 'Auf Rückfragen der Leitstelle warten'],
                  ].map(([w, a], i, arr) => (
                    <div key={w} className={`flex gap-3 p-4 ${i < arr.length - 1 ? 'border-b border-gray-100' : ''}`}>
                      <p className="text-[13px] font-black text-[#993C1D] min-w-[80px]">{w}</p>
                      <p className="text-[13px] text-gray-500">{a}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* EINSTELLUNGEN / PUSH-KARTE */}
            <div className="mt-8">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-300 text-center mb-3">Einstellungen</p>
              <div className="bg-white rounded-[2rem] p-5 shadow-sm border border-gray-100">
                {mitarbeiterPushStatus === 'subscribed' ? (
                  <div className="flex flex-col items-center gap-1">
                    <div className="flex items-center justify-center gap-2 text-[#1e4620] font-bold text-sm">
                      <Check size={18} strokeWidth={3} /> Benachrichtigungen aktiv
                    </div>
                    <p className="text-xs text-gray-500 text-center mt-1">Falls Benachrichtigungen nicht mehr ankommen, hier erneuern.</p>
                    <button onClick={() => pushErneuern(mitarbeiterToken)} className="mt-1 text-xs font-black uppercase text-[#b5a48b] border border-[#dccfbc] rounded-full px-4 py-2 active:scale-95 transition-all">
                      Erneuern
                    </button>
                  </div>
                ) : mitarbeiterPushStatus === 'loading' ? (
                  <div className="flex justify-center py-2">
                    <RefreshCw size={20} className="animate-spin text-[#b5a48b]" />
                  </div>
                ) : mitarbeiterPushStatus === 'denied' ? (
                  <p className="text-center text-xs text-gray-500">
                    Benachrichtigungen sind blockiert. Bitte in den Browser-Einstellungen erlauben.
                  </p>
                ) : (
                  <button
                    onClick={handleMitarbeiterPush}
                    className="w-full bg-[#b5a48b] text-white py-4 rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                  >
                    <Bell size={18} /> Benachrichtigungen aktivieren
                  </button>
                )}
              </div>
              {mitarbeiterPushMsg && (
                <p className="text-center text-xs text-[#1e4620] font-bold mt-2">{mitarbeiterPushMsg}</p>
              )}
            </div>
          </div>
        )}

        {/* TAB: ABWESENHEIT (vorher „Urlaub“, Wunsch Karl 29.11.2026): Urlaub beantragen oder krank melden.
            Urlaubstage ohne gesetzliche Feiertage, Krank zählt jeden Tag (src/abwesenheit.ts). */}
        {mitarbeiterTab === 'urlaub' && (
          <div className="animate-in fade-in">
            <div className="text-center mb-6">
              <div className="w-16 h-16 bg-[#F9F7F4] rounded-full flex items-center justify-center mx-auto mb-4"><CalendarOff size={32} className="text-[#b5a48b]" /></div>
              <h2 className="text-3xl font-black text-[#3A3A3A]">Abwesenheit</h2>
              <p className="text-xs text-gray-400 mt-1">Urlaub beantragen oder krank melden – und den Stand sehen.</p>
            </div>

            {/* FORMULAR: zuerst die Art */}
            <div className="bg-white rounded-[2rem] p-6 shadow-sm border border-gray-100 mb-8 space-y-4">
              <div className="grid grid-cols-2 gap-2 bg-[#F9F7F4] p-1 rounded-2xl" role="radiogroup" aria-label="Art der Abwesenheit">
                {ABWESENHEIT_ARTEN.map((art) => (
                  <button key={art} type="button" role="radio" aria-checked={urlaubArt === art}
                    onClick={() => waehleUrlaubArt(art)}
                    className={`flex items-center justify-center gap-2 py-3 rounded-xl font-black text-sm transition-all ${urlaubArt === art ? (art === 'Krank' ? 'bg-[#993C1D] text-white shadow' : 'bg-[#b5a48b] text-white shadow') : 'text-gray-500'}`}>
                    {art === 'Krank' ? <Thermometer size={16} /> : <Plane size={16} />} {art}
                  </button>
                ))}
              </div>
              <div>
                <label className="text-[10px] font-black uppercase text-[#b5a48b]">{urlaubArt === 'Krank' ? 'KRANK SEIT' : 'VON WANN'}</label>
                <input type="date" value={urlaubVon} onChange={(e) => { setUrlaubVon(e.target.value); setUrlaubFehler(''); }}
                  style={{ colorScheme: 'light' }}
                  className="w-full bg-[#F9F7F4] rounded-xl p-3 mt-1 outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase text-[#b5a48b]">{urlaubArt === 'Krank' ? 'VORAUSSICHTLICH BIS' : 'BIS WANN'}</label>
                <input type="date" value={urlaubBis} min={urlaubVon || undefined} onChange={(e) => { setUrlaubBis(e.target.value); setUrlaubFehler(''); }}
                  style={{ colorScheme: 'light' }}
                  className="w-full bg-[#F9F7F4] rounded-xl p-3 mt-1 outline-none" />
              </div>
              {(urlaubFehler || eingabeFehler(urlaubVon, urlaubBis)) ? (
                <p role="alert" className="text-sm font-bold text-[#993C1D]">{urlaubFehler || eingabeFehler(urlaubVon, urlaubBis)}</p>
              ) : vorschauText(urlaubArt, urlaubVon, urlaubBis) ? (
                <p className="text-sm text-gray-600 bg-[#F9F7F4] rounded-xl p-3">{vorschauText(urlaubArt, urlaubVon, urlaubBis)}</p>
              ) : null}
              {/* Krank: Gesundheitsdaten nur so weit nötig (Art. 9 DSGVO) - der Zeitraum genügt, keine Diagnose. */}
              <textarea placeholder={urlaubArt === 'Krank' ? 'Notiz (optional) – bitte keine Diagnose' : 'Notiz (optional)'} value={urlaubNotiz}
                onChange={(e) => setUrlaubNotiz(e.target.value)}
                className="w-full bg-[#F9F7F4] rounded-xl p-3 outline-none min-h-[70px] resize-none" />
              <button onClick={handleUrlaubAntrag}
                disabled={!urlaubVon || !urlaubBis || urlaubSending || !!eingabeFehler(urlaubVon, urlaubBis)}
                className={`w-full ${urlaubArt === 'Krank' ? 'bg-[#993C1D]' : 'bg-[#b5a48b]'} text-white py-4 rounded-2xl font-black uppercase shadow-lg active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2`}>
                {urlaubSending ? <RefreshCw className="animate-spin" size={18}/> : <><Send size={16}/> {urlaubArt === 'Krank' ? 'Krankmeldung senden' : 'Urlaub beantragen'}</>}
              </button>
            </div>

            {/* MEINE EINTRÄGE */}
            <p className="text-[11px] font-black uppercase tracking-wide text-gray-400 mb-3">Meine Einträge</p>
            {urlaubLoading ? (
              <div className="flex justify-center py-6"><RefreshCw size={24} className="animate-spin text-[#b5a48b]" /></div>
            ) : urlaubListeFehler ? (
              <div className="bg-white rounded-2xl p-5 text-gray-500 text-center">Deine Einträge können gerade nicht geladen werden. Bitte später noch einmal öffnen.</div>
            ) : urlaubListe.length === 0 ? (
              <div className="bg-white rounded-2xl p-5 text-gray-400 italic text-center">Noch keine Einträge.</div>
            ) : (
              urlaubListe.map((u) => {
                const art = artVon(u.art);
                const tage = tageText(art, u.von, u.bis);
                const farbe = statusFarbe(u.status);
                const badge = farbe === 'gruen' ? 'text-[#0F6E56] bg-[#E1F5EE]' : farbe === 'rot' ? 'text-[#993C1D] bg-[#FAECE7]' : 'text-[#854F0B] bg-[#FAEEDA]';
                return (
                  <div key={u.id} className={`bg-white rounded-2xl border border-gray-100 p-4 mb-2 flex items-center justify-between gap-3 ${u.status === 'Abgelehnt' ? 'opacity-70' : ''}`}>
                    <div className="min-w-0">
                      <p className={`text-[10px] font-black uppercase flex items-center gap-1 ${art === 'Krank' ? 'text-[#993C1D]' : 'text-[#335F8F]'}`}>
                        {art === 'Krank' ? <Thermometer size={12} /> : <Plane size={12} />} {art}
                      </p>
                      <p className="text-sm font-bold text-gray-700">{formatDate(u.von)} – {formatDate(u.bis)}</p>
                      {tage.haupt && <p className="text-xs text-gray-400">{tage.haupt}{tage.zusatz ? ` · ${tage.zusatz}` : ''}</p>}
                    </div>
                    <span className={`shrink-0 text-[10px] font-black uppercase px-2.5 py-1 rounded-full ${badge}`}>{statusText(art, u.status)}</span>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB: ADRESSEN (Meine Klienten) - Adressen unabhängig vom einzelnen Einsatz */}
        {mitarbeiterTab === 'adressen' && (
          <div className="animate-in fade-in">
            <div className="text-center mb-6">
              <p className="text-[11px] font-black uppercase tracking-wide text-[#0F6E56]">Meine Klienten</p>
              <h2 className="text-2xl font-black text-[#3A3A3A] mt-1">{klienten.length === 0 ? 'Adressen' : klienten.length === 1 ? '1 Adresse' : `${klienten.length} Adressen`}</h2>
              <p className="text-xs text-gray-400 mt-2 px-6">Alle Klienten, bei denen du in den letzten 10 Wochen im Einsatz warst oder eingeplant bist. Tippe auf eine Adresse – die Route öffnet sich in Google Maps.</p>
            </div>
            {ersteLadungMa ? (
              /* Erstes Laden nach dem Öffnen: nicht kurz „keine Klienten" anzeigen */
              <div className="bg-white rounded-2xl p-5 text-gray-400 text-center flex items-center justify-center gap-2">
                <RefreshCw size={16} className="animate-spin text-[#b5a48b]" /> Adressen werden geladen …
              </div>
            ) : adressen.fehler ? (
              <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 p-8 text-center">
                <AlertCircle size={28} className="text-[#993C1D] mx-auto mb-3" />
                <p className="text-gray-500">Die Adressen können gerade nicht angezeigt werden. Im Plan steht die Adresse weiterhin bei jedem Einsatz.</p>
              </div>
            ) : klienten.length === 0 ? (
              /* Laden fehlgeschlagen: Der Hinweis mit „Erneut" steht oben - hier nicht „keine Klienten" behaupten */
              mitarbeiterError ? null : (
                <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 p-10 text-center">
                  <MapPin size={32} className="text-[#dccfbc] mx-auto mb-3" />
                  <p className="text-gray-400 italic">Noch keine Klienten. Sobald das Büro einen Einsatz für dich einträgt, steht die Adresse hier.</p>
                </div>
              )
            ) : (
              klienten.map((k) => (
                <div key={k.id} className="bg-white rounded-[1.5rem] shadow-sm border border-gray-100 p-4 mb-2 text-left">
                  <div className="flex items-center gap-2">
                    <User size={13} className="text-gray-400 shrink-0" />
                    <p className="font-black text-[#3A3A3A] leading-snug">{k.name || 'Klient'}</p>
                  </div>
                  {k.adresse ? (
                    <a href={mapsUrl(k.adresse)} target="_blank" rel="noopener noreferrer"
                      aria-label={`Route zu ${k.adresse} in Google Maps öffnen`}
                      className="flex items-center gap-2 mt-2 px-3 py-3 rounded-xl bg-[#E1F5EE] text-[#0F6E56] active:opacity-60">
                      <MapPin size={16} className="shrink-0" />
                      <span className="flex-1 text-sm font-bold leading-snug">{k.adresse}</span>
                      <Navigation size={16} className="shrink-0" />
                    </a>
                  ) : (
                    <p className="flex items-start gap-1.5 mt-2 text-sm text-[#993C1D]">
                      <AlertCircle size={14} className="mt-0.5 shrink-0" /> Adresse fehlt – bitte im Büro nachfragen.
                    </p>
                  )}
                  {/* KUNDENHINWEIS (dauerhaft): gehört zur Adresse – Stockwerk, Zugang, Klingel … */}
                  {kundenHinweise.get(k.id) && (
                    <div className="mt-2"><HinweisKasten art="kunde" text={kundenHinweise.get(k.id) || ''} /></div>
                  )}
                  <p className="text-[11px] text-gray-400 mt-2">
                    {k.naechsterMs !== null
                      ? `Nächster Einsatz: ${klientTag(k.naechsterMs)} · ${formatTime(new Date(k.naechsterMs).toISOString())} Uhr`
                      : k.letzterMs !== null ? `Zuletzt: ${klientTag(k.letzterMs)}` : ''}
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB: LOHN */}
        {mitarbeiterTab === 'lohn' && (
          <div className="animate-in fade-in">
            <div className="text-center mb-6">
              <div className="w-16 h-16 bg-[#F9F7F4] rounded-full flex items-center justify-center mx-auto mb-4"><Euro size={32} className="text-[#b5a48b]" /></div>
              <h2 className="text-3xl font-black text-[#3A3A3A]">Lohn / Zeit</h2>
              <p className="text-xs text-gray-400 mt-1">Abrechnungen und erfasste Zeiten.</p>
            </div>

            {/* Bereichswahl: Lohnabrechnungen | Zeitnachweis */}
            <div className="flex gap-1.5 bg-white rounded-[1.5rem] p-1.5 border border-gray-100 mb-4">
              <button onClick={() => setLohnBereich('abrechnung')}
                className={`flex-1 py-3.5 rounded-[1.2rem] font-black uppercase text-[11px] transition-all active:scale-95 ${lohnBereich === 'abrechnung' ? 'bg-[#b5a48b] text-white' : 'text-gray-400'}`}>
                Lohnabrechnungen
              </button>
              <button onClick={() => { setLohnBereich('zeit'); fetchZeitnachweis(); }}
                className={`flex-1 py-3.5 rounded-[1.2rem] font-black uppercase text-[11px] transition-all active:scale-95 ${lohnBereich === 'zeit' ? 'bg-[#b5a48b] text-white' : 'text-gray-400'}`}>
                Zeitnachweis
              </button>
            </div>

            {lohnBereich === 'abrechnung' && (lohnLoading ? (
              <div className="flex justify-center py-10"><RefreshCw size={24} className="animate-spin text-[#b5a48b]" /></div>
            ) : (
              <>
                <div className="bg-[#F9F7F4] rounded-[1.5rem] px-4 py-3 mb-3 text-[11px] text-gray-500 leading-relaxed">
                  Lohnabrechnungen stehen 3 Monate zum Herunterladen bereit und werden danach automatisch gelöscht. Bitte rechtzeitig auf dem Handy speichern.
                </div>
                {lohnListe.length === 0 ? (
                  <div className="bg-white rounded-[2rem] p-5 text-gray-400 italic text-center">Noch keine Lohnabrechnung verfügbar.</div>
                ) : (
                  lohnListe.map((l) => {
                    const dateien: any[] = Array.isArray(l.dateien) ? l.dateien : [];
                    return (
                      <div key={l.id} className={`bg-white rounded-[2rem] p-4 mb-2 ${lohnNeuIds.has(l.id) ? 'border-2 border-[#F5C27A]' : 'border border-gray-100'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold text-gray-700">{l.titel}</p>
                          {lohnNeuIds.has(l.id) && <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-[#E8890C] text-white shrink-0">Neu</span>}
                        </div>
                        <p className={`text-[11px] mt-0.5 mb-3 ${l.bald ? 'text-orange-600 font-bold' : 'text-gray-400'}`}>{lohnHinweis(l)}</p>
                        <div className="flex flex-wrap gap-2">
                          {dateien.map((d) => (
                            <button key={d.nr} onClick={() => { setSelectedLohn({ lohnId: l.id, nr: d.nr, name: d.name, anzahl: dateien.length, titel: l.titel }); setActiveModal('lohn-choice'); }}
                              className="flex-1 bg-[#b5a48b] text-white py-3 rounded-xl font-black uppercase text-[11px] flex items-center justify-center gap-1.5 active:scale-95 transition-all">
                              <Download size={14}/> {dateien.length > 1 ? `Datei ${d.nr + 1}` : 'Lohnabrechnung'}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            ))}

            {lohnBereich === 'zeit' && (
              <div className="animate-in fade-in">
                {/* Monatswahl: aktueller Monat | Vormonat */}
                <div className="flex gap-2 mb-3">
                  <button onClick={() => setZeitMonat('aktuell')}
                    className={`px-4 py-2.5 rounded-xl font-black uppercase text-[11px] border transition-all active:scale-95 ${zeitMonat === 'aktuell' ? 'bg-[#F1EFE8] text-[#b5a48b] border-[#b5a48b]' : 'bg-white text-gray-400 border-gray-200'}`}>
                    Aktueller Monat
                  </button>
                  <button onClick={() => setZeitMonat('vormonat')}
                    className={`px-4 py-2.5 rounded-xl font-black uppercase text-[11px] border transition-all active:scale-95 ${zeitMonat === 'vormonat' ? 'bg-[#F1EFE8] text-[#b5a48b] border-[#b5a48b]' : 'bg-white text-gray-400 border-gray-200'}`}>
                    Vormonat
                  </button>
                </div>

                {zeitLoading ? (
                  <div className="flex justify-center py-10"><RefreshCw size={24} className="animate-spin text-[#b5a48b]" /></div>
                ) : zeitFehler ? (
                  <div className="bg-white rounded-[2rem] p-5 text-center">
                    <p className="text-gray-500 mb-3">{zeitFehler}</p>
                    <button onClick={fetchZeitnachweis}
                      className="bg-[#b5a48b] text-white px-5 py-3 rounded-xl font-black uppercase text-[11px] active:scale-95 transition-all">
                      Erneut versuchen
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Kopf: Abrechnungsmonat (mit Zeitraum, z. B. 27.11.–26.12.2026) + Gesamtsumme */}
                    <div className="bg-white rounded-[2rem] border border-gray-100 p-5 mb-2 flex items-center justify-between">
                      <div>
                        <p className="font-black text-lg text-[#3A3A3A]">{zeitMonatLabel}</p>
                        <p className="text-[11px] font-bold text-gray-400">{zeitZeitraumLabel}</p>
                      </div>
                      <p className="font-black text-lg text-[#0F6E56]">{stdMin(zeitSummeSec)} Std.</p>
                    </div>

                    {zeitTage.length === 0 ? (
                      <div className="bg-white rounded-[2rem] p-5 text-gray-400 italic text-center">Für diesen Monat sind noch keine Zeiten erfasst.</div>
                    ) : (
                      zeitTage.map((tag) => (
                        <div key={tag.datum} className="bg-white rounded-[2rem] border border-gray-100 p-4 mb-2">
                          <p className="text-[11px] font-black uppercase text-gray-400 mb-2">
                            {new Date(`${tag.datum}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' })}
                          </p>
                          {tag.rows.map((t) => (t.ausfallTag ? (
                            // Krank an abgesagten Einsätzen (Regel 7): Art, Anzahl der Einsätze, eingetragene Stunden
                            <div key={t.id} className="flex items-center justify-between py-1.5 border-t border-gray-50 first:border-t-0">
                              <p className="text-sm font-bold text-[#335F8F]">{t.ausfallTag.art} · {einsaetzeAbgesagtText(t.ausfallTag.einsaetze)}</p>
                              <p className="text-sm font-black text-[#335F8F]">{stdMin(t.ausfallTag.min * 60)} Std.</p>
                            </div>
                          ) : abwesenheitVon(t) ? (
                            // bezahlter Urlaub / Krank mit Stunden: Art + vom Büro eingetragene Stunden (kein Einsatz)
                            <div key={t.id} className="flex items-center justify-between py-1.5 border-t border-gray-50 first:border-t-0">
                              <p className="text-sm font-bold text-[#335F8F]">{abwesenheitVon(t)}</p>
                              <p className="text-sm font-black text-[#335F8F]">{stdMin((abwesenheitsStundenMin(t) || 0) * 60)} Std.</p>
                            </div>
                          ) : (
                            <div key={t.id} className="flex items-center justify-between py-1.5 border-t border-gray-50 first:border-t-0">
                              <p className="text-sm text-gray-600">
                                {getValue(t, 'Von') && getValue(t, 'Bis')
                                  ? `${getValue(t, 'Von')} – ${getValue(t, 'Bis')}`
                                  : formatTime(getValue(t, 'Uhrzeit'))}
                              </p>
                              <p className="text-sm font-black text-[#3A3A3A]">{stdMin(getValue(t, 'Dauer_Ist'))} Std.</p>
                            </div>
                          )))}
                        </div>
                      ))
                    )}

                    {zeitStand && (
                      <p className="text-[10px] text-gray-400 mt-3 px-2 leading-relaxed">
                        Vorläufige Übersicht (Stand: {zeitStand.toLocaleDateString('de-DE')}, {zeitStand.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr).
                        Enthält auch noch nicht geprüfte Zeiten. Verbindlich ist der monatliche Stundenzettel.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB: TAGESPLAN */}
        {mitarbeiterTab === 'tagesplan' && (
        <>
        {mitarbeiterLoading ? (
          <div className="flex justify-center py-20"><RefreshCw size={32} className="animate-spin text-[#b5a48b]" /></div>
        ) : (
          <>
            {/* DATUMS-HEADER */}
            <div className="text-center mb-6">
              <p className="text-[11px] font-black uppercase tracking-wide text-[#0F6E56]">HEUTE · {heuteText}</p>
              <h2 className="text-2xl font-black text-[#3A3A3A] mt-1">{einsaetzeHeute.length === 0 && abwesendHeute ? abwesendHeute : anzahlEinsaetze(einsaetzeHeute.length)}</h2>
            </div>

            {/* HEUTE-TERMINE */}
            {termineHeute.length === 0 ? (
              <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 p-10 text-center">
                <CalendarDays size={32} className="text-[#dccfbc] mx-auto mb-3" />
                <p className="text-gray-400 italic">Heute keine Einsätze geplant.</p>
              </div>
            ) : (
              termineHeute.map((t) => {
                if (abwesenheitVon(t)) return <AbwesenheitKarte key={t.id} t={t} marke={markePill(planMarken[t.id])} />;
                const endzeit = getEndzeit(t);
                const ersatz = getValue(t, 'Pfleger_Ersatz_Name');
                const badge = getStatusBadge(t);
                const status = getValue(t, 'Status');
                const isAbgesagt = status === 'Abgesagt';
                const cardClasses = badge.strong
                  ? 'bg-white border-2 border-[#D85A30]'
                  : status === 'Bestätigt'
                    ? 'bg-[#EEF6EE] border border-[#CBE3CB] border-l-4 border-l-[#5B9E5B]'
                    : isAbgesagt
                      ? 'bg-[#F8E8E6] border border-[#E5B8B2] border-l-4 border-l-[#B5483C]'
                      : 'bg-[#FAF5EE] border border-[#E8DCC8] border-l-4 border-l-[#b5a48b]';
                const marke = planMarken[t.id];
                return (
                  <div key={t.id} className={`rounded-[2rem] shadow-sm mb-3 overflow-hidden ${cardClasses} ${marke ? 'ring-4 ring-[#F5C27A]' : ''}`}>
                    {marke && (
                      <div className="px-6 pt-4 -mb-3 flex justify-end">{markePill(marke)}</div>
                    )}
                    <div className="p-6 flex items-center gap-3">
                      {/* LINKS: Zeitspanne von - bis (ohne Endzeit: nur Start) */}
                      <div className="text-center min-w-[56px]">
                        <p className="text-xl font-bold text-gray-300">{formatTime(getValue(t, 'Uhrzeit'))}</p>
                        {endzeit && <p className="text-sm font-bold text-gray-300">– {endzeit}</p>}
                        <p className="text-[10px] text-gray-400 font-bold uppercase">UHR</p>
                      </div>
                      {/* MITTE: Inhalt */}
                      <div className="flex-1 border-l border-gray-100 pl-4 text-left">
                        <p className={`font-black text-lg mb-2 ${isAbgesagt ? 'line-through text-gray-400' : 'text-[#3A3A3A]'}`}>{getValueOr(t, 'Tätigkeit', 'Unterstützung')}</p>
                        <div className="flex items-center gap-2">
                          <User size={12} className="text-gray-400"/>
                          <p className={`text-sm ${isAbgesagt ? 'line-through text-gray-400' : 'text-gray-500'}`}>{getValue(t, 'Patient_Name')}</p>
                        </div>
                        {ersatz && (
                          <div className="flex items-center gap-1 mt-1 text-[#c2410c]">
                            <RefreshCw size={10} strokeWidth={3} />
                            <span className="text-[10px] font-black uppercase">Vertretung</span>
                          </div>
                        )}
                        {/* ADRESSE + MAPS: damit der Mitarbeiter weiß, wohin */}
                        {getValue(t, 'Adresse_Klient') && (
                          <a
                            href={mapsUrl(getValue(t, 'Adresse_Klient'))}
                            target="_blank" rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-start gap-1.5 mt-2 text-[#0F6E56] active:opacity-60"
                          >
                            <MapPin size={13} className="mt-0.5 shrink-0" />
                            <span className="text-sm underline decoration-dotted leading-snug">{getValue(t, 'Adresse_Klient')}</span>
                          </a>
                        )}
                      </div>
                    </div>
                    {/* HINWEIS DES BÜROS: unter den Klientendaten, über die ganze Kartenbreite */}
                    <EinsatzHinweis t={t} rand="mx-6 -mt-2 mb-5" />
                    {/* STATUS-BALKEN */}
                    <div style={{ backgroundColor: badge.bg, color: badge.color }} className="py-3 text-center font-black uppercase text-[10px] tracking-wider flex items-center justify-center gap-2">
                      {renderBadgeIcon(badge.icon)}
                      {badge.text}
                    </div>
                    {/* IST-DAUER: der Pfleger erfasst nach dem Termin die tatsächliche Dauer */}
                    <div className="border-t border-gray-100 px-6 py-4">
                      {(() => {
                        // „Abrechnen ohne Lohn“ (vom Büro angekreuzt): keine Zeiterfassung für diesen Einsatz.
                        if (ohneZeiterfassung(t)) {
                          return (
                            <div>
                              <p className="text-sm font-black text-[#6B40A1]">Ohne Zeiterfassung</p>
                              <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">Das Büro hat diesen Einsatz so eingetragen. Hier ist keine Zeit einzugeben.</p>
                            </div>
                          );
                        }
                        const istMin = Math.round((Number(getValue(t, 'Dauer_Ist')) || 0) / 60);
                        const planMin = getPlanMinuten(t);
                        // Gesperrt, sobald bestätigt (Dauer_Ist ODER Erledigt_Am gesetzt) - Korrekturen nur übers Büro.
                        const locked = istMin > 0 || !!getValue(t, 'Erledigt_Am');
                        if (locked) {
                          return (
                            <div>
                              <span className="text-sm font-black text-[#0F6E56] flex items-center gap-1.5">
                                Erfasst: {Math.floor(istMin / 60)}:{String(istMin % 60).padStart(2, '0')} <Check size={16}/>
                              </span>
                              {dauerHinweis[t.id] && (
                                <p className="text-[11px] text-gray-400 mt-1">{dauerHinweis[t.id]}</p>
                              )}
                            </div>
                          );
                        }
                        const val = dauerInput[t.id] ?? String(planMin || '');
                        return (
                          <div>
                            <p className="text-[11px] font-black uppercase text-gray-400 mb-2">Tatsächliche Dauer (Minuten)</p>
                            <div className="flex items-center gap-2">
                              <input type="number" inputMode="numeric" min={0} value={val}
                                onChange={(e) => setDauerInput(p => ({ ...p, [t.id]: e.target.value }))}
                                className="w-24 border-2 border-[#E8DCC8] rounded-xl px-3 py-3 text-lg font-bold text-center text-[#3A3A3A]" />
                              <button disabled={dauerSaving === t.id}
                                onClick={() => saveIstDauer(t.id, val)}
                                className="flex-1 bg-[#b5a48b] text-white py-3 rounded-xl font-black uppercase text-sm active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                              {dauerSaving === t.id ? <RefreshCw className="animate-spin" size={16}/> : <Check size={16}/>} Dauer speichern
                              </button>
                            </div>
                            {/* Vorgabe 30.10.2026: Ohne Bestätigung wird nichts berechnet (api/_zeitkonto.js). */}
                            <p className="text-[11px] text-gray-400 mt-2">Nur bestätigte Zeiten kommen auf den Stundenzettel.</p>
                        </div>
                        );
                      })()}
                    </div>
                    {/* PROBLEM MELDEN */}
                    <button onClick={() => { setMeldungTermin(t); setMeldungTyp(''); setMeldungNotiz(''); }}
                      className="w-full border-t border-gray-100 py-3 text-[12px] font-black text-[#993C1D] flex items-center justify-center gap-2 active:bg-gray-50 transition-colors">
                      <Flag size={14}/> Problem melden
                    </button>
                  </div>
                );
              })
            )}

            {/* DEMNÄCHST */}
            {termineZukunft.length > 0 && (
              <>
                <div className="border-t border-gray-200 mt-6 pt-4 flex items-center justify-center gap-1.5">
                  <ChevronDown size={14} className="text-gray-400" />
                  <p className="text-[12px] font-black uppercase tracking-wide text-gray-400">Demnächst ({termineZukunft.length})</p>
                </div>
                {termineZukunft.map((t) => {
                  if (abwesenheitVon(t)) return <AbwesenheitKarte key={t.id} t={t} kompakt marke={markePill(planMarken[t.id])} />;
                  const datumOben = new Date(getValue(t, 'Uhrzeit')).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric' });
                  const badge = getStatusBadge(t);
                  const marke = planMarken[t.id];
                  const endzeit = getEndzeitZeile(t);
                  return (
                    <div key={t.id} className={`rounded-[1.5rem] p-4 mb-2 ${marke ? 'bg-white border-2 border-[#F5C27A]' : 'bg-[#F9F7F4] border border-gray-100 opacity-75'}`}>
                      <div className="flex items-center gap-3">
                        {/* LINKS: Datum + Zeitspanne von – bis (ohne Endzeit: nur Start, wie bisher) */}
                        <div className="text-center min-w-[52px]">
                          <p className="text-[13px] text-gray-500">{datumOben}</p>
                          <p className="text-[13px] text-gray-500">{formatTime(getValue(t, 'Uhrzeit'))}</p>
                          {endzeit && <p className="text-[13px] text-gray-500 whitespace-nowrap">– {endzeit}</p>}
                        </div>
                        {/* MITTE: Inhalt */}
                        <div className="flex-1 border-l border-gray-200 pl-3 text-left">
                          <p className="text-sm font-bold text-gray-600">{getValueOr(t, 'Tätigkeit', 'Unterstützung')}</p>
                          <p className="text-xs text-gray-400">{getValue(t, 'Patient_Name')}</p>
                          {/* ADRESSE + MAPS auch bei künftigen Einsätzen */}
                          {getValue(t, 'Adresse_Klient') && (
                            <a href={mapsUrl(getValue(t, 'Adresse_Klient'))} target="_blank" rel="noopener noreferrer"
                              className="flex items-start gap-1 mt-1 text-[#0F6E56] active:opacity-60">
                              <MapPin size={12} className="mt-0.5 shrink-0" />
                              <span className="text-xs underline decoration-dotted leading-snug">{getValue(t, 'Adresse_Klient')}</span>
                            </a>
                          )}
                        </div>
                        {/* RECHTS: Markierung + Status-Label */}
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {markePill(marke)}
                          <p style={{ color: badge.color }} className="text-[9px] font-black uppercase tracking-wider text-right max-w-[80px] leading-tight break-words hyphens-auto">{badge.text}</p>
                        </div>
                      </div>
                      {/* HINWEIS DES BÜROS: unter den Klientendaten, über die ganze Kartenbreite */}
                      <EinsatzHinweis t={t} klein />
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
        </>
        )}
      </main>

      {/* IST-ZEIT BESTÄTIGEN */}
      {dauerConfirm && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setDauerConfirm(null)}></div>
          <div className="relative bg-white w-full max-w-md rounded-t-[3rem] p-8 shadow-2xl animate-in slide-in-from-bottom-10">
            <h3 className="text-xl font-black text-[#3A3A3A] mb-3">Ist-Zeit bestätigen</h3>
            <p className="text-sm text-gray-500 leading-relaxed mb-6">
              Ist-Zeit für diesen Einsatz: <span className="font-black text-[#3A3A3A]">{Math.floor(dauerConfirm.minuten / 60)} Std. {dauerConfirm.minuten % 60} Min.</span> — Stimmt das?
              Nach dem Bestätigen ist keine Änderung mehr möglich.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setDauerConfirm(null)}
                className="flex-1 border-2 border-[#E8DCC8] text-gray-500 py-4 rounded-2xl font-black uppercase text-sm active:scale-95 transition-all">
                Zurück
              </button>
              <button onClick={confirmIstDauer} disabled={dauerSaving !== null}
                className="flex-1 bg-[#b5a48b] text-white py-4 rounded-2xl font-black uppercase text-sm shadow-lg active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                {dauerSaving ? <RefreshCw className="animate-spin" size={16}/> : 'Ja, verbindlich speichern'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MITARBEITER-NAV */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white/95 border-t flex justify-around p-5 pb-11 z-50 rounded-t-[3rem] shadow-2xl">{[ { id: 'uebersicht', icon: Phone, label: 'Übersicht' }, { id: 'tagesplan', icon: CalendarDays, label: 'Plan' }, { id: 'adressen', icon: MapPin, label: 'Adressen' }, { id: 'urlaub', icon: CalendarOff, label: 'Abwesenheit' }, { id: 'lohn', icon: Euro, label: 'Lohn / Zeit' } ].map((tab) => (
        <button
            key={tab.id}
            onClick={() => maZuReiter(tab.id as 'uebersicht'|'tagesplan'|'adressen'|'urlaub'|'lohn')}
            className={`flex flex-col items-center gap-1.5 transition-all relative ${mitarbeiterTab === tab.id ? 'text-[#b5a48b] scale-110' : 'text-gray-300'}`}
        >
            <div className="relative">
                <tab.icon size={22} strokeWidth={mitarbeiterTab === tab.id ? 3 : 2} />
                {/* ROTER PUNKT: dort gibt es etwas Neues */}
                {((tab.id === 'tagesplan' && planNeuAnzahl > 0) || (tab.id === 'lohn' && lohnNeu.length > 0)
                  || (tab.id === 'uebersicht' && neueMitteilungen.length > 0)) && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-in zoom-in" />
                )}
            </div>
            <span className="text-[9px] font-black uppercase">{tab.label}</span>
        </button>
      ))}</nav>

      {/* MELDE-FENSTER */}
      {meldungTermin && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setMeldungTermin(null)}></div>
          <div className="relative bg-white w-full max-w-md rounded-t-[3rem] p-8 shadow-2xl animate-in slide-in-from-bottom-10">
            {meldungSent ? (
              <div className="py-10 text-center">
                <div className="w-16 h-16 bg-[#e6f4ea] rounded-full flex items-center justify-center mx-auto mb-4"><Check size={32} className="text-[#1e4620]" strokeWidth={3} /></div>
                <p className="font-black text-xl text-[#3A3A3A]">Meldung gesendet!</p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between mb-6">
                  <div className="text-left">
                    <h3 className="text-xl font-black text-[#3A3A3A]">Meldung zu diesem Einsatz</h3>
                    <p className="text-xs text-gray-400 mt-1">{getValueOr(meldungTermin, 'Tätigkeit', 'Unterstützung')} · {getValue(meldungTermin, 'Patient_Name')}</p>
                  </div>
                  <button onClick={() => setMeldungTermin(null)} className="p-2 -mr-2 -mt-2 text-gray-400"><X size={22}/></button>
                </div>

                <div className="space-y-2 mb-4">
                  <button onClick={() => setMeldungTyp('Kunde nicht angetroffen')} className={`w-full bg-[#FAECE7] rounded-2xl p-4 flex items-center gap-3 transition-all ${meldungTyp === 'Kunde nicht angetroffen' ? 'ring-2 ring-offset-1 ring-[#b5a48b]' : ''}`}>
                    <UserX size={20} className="text-[#993C1D]" />
                    <span className="text-[#712B13] font-bold">Kunde nicht angetroffen</span>
                  </button>
                  <button onClick={() => setMeldungTyp('Planungsfehler')} className={`w-full bg-[#FAEEDA] rounded-2xl p-4 flex items-center gap-3 transition-all ${meldungTyp === 'Planungsfehler' ? 'ring-2 ring-offset-1 ring-[#b5a48b]' : ''}`}>
                    <CalendarX size={20} className="text-[#854F0B]" />
                    <span className="text-[#633806] font-bold">Planungsfehler</span>
                  </button>
                  <button onClick={() => setMeldungTyp('Einsatzprobleme')} className={`w-full bg-[#FAEEDA] rounded-2xl p-4 flex items-center gap-3 transition-all ${meldungTyp === 'Einsatzprobleme' ? 'ring-2 ring-offset-1 ring-[#b5a48b]' : ''}`}>
                    <AlertTriangle size={20} className="text-[#854F0B]" />
                    <span className="text-[#633806] font-bold">Einsatzprobleme</span>
                  </button>
                  <button onClick={() => setMeldungTyp('Sonstiges')} className={`w-full bg-[#F1EFE8] rounded-2xl p-4 flex items-center gap-3 transition-all ${meldungTyp === 'Sonstiges' ? 'ring-2 ring-offset-1 ring-[#b5a48b]' : ''}`}>
                    <MoreHorizontal size={20} className="text-[#5F5E5A]" />
                    <span className="text-[#444441] font-bold">Sonstiges</span>
                  </button>
                </div>

                <textarea
                  placeholder="Notiz (optional)…"
                  value={meldungNotiz}
                  onChange={(e) => setMeldungNotiz(e.target.value)}
                  className="bg-[#F9F7F4] rounded-2xl p-4 w-full outline-none mb-4 min-h-[80px] resize-none"
                />

                <button
                  onClick={handleSendMeldung}
                  disabled={!meldungTyp || meldungSending}
                  className="w-full bg-[#b5a48b] text-white py-5 rounded-2xl font-black uppercase shadow-lg active:scale-95 transition-all disabled:opacity-50"
                >
                  {meldungSending ? <RefreshCw className="animate-spin mx-auto" /> : 'Senden'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* LOHN: VORSCHAU/DOWNLOAD-AUSWAHL */}
      {activeModal === 'lohn-choice' && selectedLohn && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center p-4 animate-in fade-in">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setActiveModal(null)}></div>
          <div className="bg-white w-full max-w-md rounded-[3rem] p-8 shadow-2xl relative animate-in slide-in-from-bottom-10 text-left">
            <button onClick={() => setActiveModal(null)} className="absolute top-6 right-6 p-2 bg-gray-100 rounded-full"><X size={20}/></button>
            <h3 className="text-xl font-black mb-6 pr-10 flex items-center gap-3"><Euro className="text-[#dccfbc]"/> {selectedLohn.titel || formatMonat(selectedLohn.zeitraum)}</h3>
            <div className="space-y-4">
              <button onClick={() => oeffneLohnVorschau(selectedLohn)} className="w-full bg-[#F9F7F4] text-[#b5a48b] py-5 rounded-2xl font-black uppercase flex items-center justify-center gap-2 active:scale-95 transition-all">
                <Eye size={18}/> Vorschau
              </button>
              <button onClick={() => handleLohnDownload(selectedLohn)} disabled={lohnDownloading} className="w-full bg-[#b5a48b] text-white py-5 rounded-2xl font-black uppercase shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 active:scale-95 transition-all">
                {lohnDownloading ? <RefreshCw className="animate-spin" size={18}/> : <Download size={18}/>} Herunterladen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LOHN: VORSCHAU IN DER APP (immer mit „Zurück") */}
      {lohnVorschau && (
        <PdfVorschau
          url={lohnDateiUrl(lohnVorschau, true)}
          titel={lohnVorschau.titel || formatMonat(lohnVorschau.zeitraum) || 'Lohnabrechnung'}
          onZurueck={schliesseLohnVorschau}
          onHerunterladen={() => handleLohnDownload(lohnVorschau)}
          laedtHerunter={lohnDownloading}
        />
      )}
    </div>
    );
  }


  // Startseite vor der Anmeldung: „Rundum umsorgt“ mit den Knöpfen „Ich bin Klient“ / „Ich bin Mitarbeiter“
  if ((!patientId || !token) && loginMode === 'select') return (
    <Startseite onKlient={() => setLoginMode('patient')} onMitarbeiter={() => setLoginMode('mitarbeiter')} />
  );

  if (!patientId || !token) return (
    <div className="min-h-screen bg-[#F9F7F4] flex items-center justify-center p-6">

        {/* LOGIN-FORMULAR (Patient ODER Mitarbeiter) */}
        {loginMode !== 'select' && (
          <form onSubmit={loginMode === 'mitarbeiter' ? handleMitarbeiterLogin : handleLogin} className="bg-white p-8 rounded-[3rem] shadow-xl w-full max-w-sm animate-in slide-in-from-right">

            <button
              type="button"
              onClick={() => { setLoginMode('select'); setLoginError(null); setFullName(''); setLoginCode(''); }}
              className="text-[10px] font-black uppercase text-gray-400 mb-4 flex items-center gap-1 hover:text-[#b5a48b] transition-colors"
            >
              <ChevronRight size={12} className="rotate-180" /> Zurück
            </button>

            <img src="/logo.png" alt="Logo" className="w-48 mx-auto mb-4" />

            <p className="text-center text-[10px] font-black uppercase tracking-widest text-[#b5a48b] mb-6">
              {loginMode === 'patient' ? 'Klienten-Login' : 'Mitarbeiter-Login'}
            </p>

            {loginMode === 'patient' ? (
              <div className="w-full flex items-stretch gap-2 mb-4">
                {/* Eigenes Kästchen mit fest vorgegebenem "L" – der Klient tippt nur die Ziffern seiner Kunden-Nr. */}
                <div className="bg-[#F9F7F4] rounded-2xl px-5 flex items-center justify-center text-2xl font-black text-[#b5a48b] select-none">L</div>
                <input type="text" inputMode="numeric" value={fullName} onChange={(e)=>setFullName(e.target.value.replace(/\D/g,''))} className="flex-1 min-w-0 bg-[#F9F7F4] p-5 rounded-2xl outline-none" placeholder="Kunden-Nr" required />
              </div>
            ) : (
              <input type="text" inputMode="numeric" value={fullName} onChange={(e)=>setFullName(e.target.value)} className="w-full bg-[#F9F7F4] p-5 rounded-2xl mb-4 outline-none" placeholder="Mitarbeiter-ID" required />
            )}
            <input type="password" value={loginCode} onChange={(e)=>setLoginCode(e.target.value)} className="w-full bg-[#F9F7F4] p-5 rounded-2xl mb-4 outline-none" placeholder="PIN" required />

            {loginError && (
                <div className="mb-4 p-3 bg-red-50 text-red-600 text-xs font-bold rounded-xl flex items-center gap-2 animate-pulse">
                    <AlertTriangle size={16}/> {loginError}
                </div>
            )}

            <button type="submit" disabled={isLoggingIn} className="w-full bg-[#b5a48b] text-white py-5 rounded-2xl font-bold uppercase shadow-lg active:scale-95 transition-all disabled:opacity-50">
                {isLoggingIn ? <RefreshCw className="animate-spin mx-auto"/> : 'Anmelden'}
            </button>

            <button
              type="button"
              onClick={() => { setLoginMode(loginMode === 'patient' ? 'mitarbeiter' : 'patient'); setLoginError(null); setFullName(''); setLoginCode(''); }}
              className="w-full text-center text-[10px] font-black uppercase tracking-widest text-[#b5a48b] mt-4 hover:opacity-70 transition-opacity"
            >
              {loginMode === 'patient' ? 'Als Mitarbeiter anmelden' : 'Als Klient anmelden'}
            </button>
          </form>
        )}
    </div>
  );

  // Noch keine Daten: nur die Ladekarte. Welche Reiter es gibt (News), der Name im Kopf und der Inhalt stehen erst mit
  // den Daten fest - die App erscheint deshalb auf einmal und fertig (src/laden.ts).
  if (ersteLadung({ daten: !!patientData, laeuft: loading, konto: patientId, fertigFuer })) return (
    <Ladekarte hoehe={formularHoeheRef.current} zuLange={() => { setFertigFuer(patientId); setLoading(false); }} />
  );

  const openTasksCount = tasks.filter(t => !t.done).length;
  // Bestätigte Originale ausblenden - sichtbar bleibt nur die unterschriebene Version
  const sichtbareDokumente = documents.filter(d =>
    !(unbox(d.Richtung) === 'Vom Pflegedienst' && unbox(d.Vom_Patienten_Bestaetigt_Am))
  );
  // Mitteilungen des Pflegedienstes: neu = noch nicht mit „Verstanden“ bestätigt
  const patNeuKeys = neueSchluessel(patMitteilungen, (m: any) => m.key, patGesehen,
    (m: any) => Date.now() - datumMs(m.datum) < 3 * TAG_MS);
  const patNeueMitteilungen = patMitteilungen.filter((m) => patNeuKeys.has(m.key));
  const patFruehereMitteilungen = patMitteilungen.filter((m) => !patNeuKeys.has(m.key));

  // Berechne ungelesene Dokumente (serverbasiert, geräteübergreifend) - einheitliche Definition
  const unseenDocs = sichtbareDokumente.filter(d =>
    (unbox(getValue(d, 'Typ')) === 'Rechnung' || unbox(getValue(d, 'Typ')) === 'Leistungsnachweis') &&
    unbox(getValue(d, 'Richtung')) === 'Vom Pflegedienst' &&
    !unbox(getValue(d, 'Vom_Patienten_Gesehen'))
  );
  const unseenDocsCount = unseenDocs.length;
  const unseenDocIds = unseenDocs.map(d => d.id);
  
  // Zähler pro Kategorie
  const unseenRechnungen = unseenDocs.filter(d => unbox(d.Typ) === 'Rechnung').length;
  const unseenNachweise = unseenDocs.filter(d => unbox(d.Typ) === 'Leistungsnachweis').length;

  const today = new Date();
  today.setHours(0,0,0,0);
  
  // Anstehend/vergangen (src/termine.ts): Was auf das Büro wartet (Änderungswunsch, alter Wunschtermin), steht
  // immer oben; jeder andere Termin - auch eine Anfrage des Büros - nach seinem Datum.
  const upcomingBesuche = besuche.filter((b) => terminAnstehend(b, today));
  const pastBesuche = besuche.filter((b) => terminVergangen(b, today));
  // Fragt das Büro nach einem Termin und steht die Antwort noch aus, trägt der Reiter „Planer“ einen roten Punkt.
  const anfrageOffen = upcomingBesuche.some((b) => anfrageVomBuero(b)
    && terminKarte(b, { bestaetigt: confirmedTermine.includes(b.id), geaendert: pendingChanges.includes(b.id) }) === 'antworten');

  const renderDashboard = () => (
    <div className="space-y-8 animate-in fade-in">
        {/* NACHRICHT VOM PFLEGEDIENST (Mitteilung/Ausfall) - bleibt, bis „Verstanden“ getippt ist */}
        {patNeueMitteilungen.length > 0 && (
            <div className="bg-[#FFF4E5] border-2 border-[#F5C27A] rounded-[2rem] p-6 shadow-sm">
                <div className="flex items-center gap-3 mb-4 text-[#9A5B00]">
                    <div className="bg-white p-2.5 rounded-full"><Bell size={22} /></div>
                    <span className="font-black text-lg">{patNeueMitteilungen.length === 1 ? 'Nachricht vom Pflegedienst' : 'Nachrichten vom Pflegedienst'}</span>
                </div>
                <div className="space-y-3">
                    {patNeueMitteilungen.map((m) => (
                        <div key={m.key} className="bg-white rounded-2xl p-4">
                            <p className="font-black text-[#3A3A3A]">{m.titel}</p>
                            <p className="text-base text-gray-700 mt-1 whitespace-pre-line leading-relaxed">{m.text}</p>
                            <p className="text-xs text-gray-400 mt-2">{anzeigeZeit(m.datum)}</p>
                        </div>
                    ))}
                </div>
                <button onClick={patMitteilungenGelesen} className="w-full mt-4 bg-[#b5a48b] text-white py-4 rounded-2xl font-black uppercase text-sm tracking-wide shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2">
                    <Check size={18} strokeWidth={3} /> Verstanden
                </button>
            </div>
        )}
        {patientPushStatus === 'idle' && (
            <div className="bg-[#F9F7F4] rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                    <Bell size={18} className="text-[#b5a48b] shrink-0" />
                    <span className="text-sm font-bold text-[#6b5f4e]">Aktivieren Sie Benachrichtigungen, um nichts zu verpassen</span>
                </div>
                <button onClick={aktivierePush} className="bg-[#b5a48b] text-white px-4 py-2 rounded-xl font-black text-xs uppercase shrink-0 active:scale-95 transition-all">Aktivieren</button>
            </div>
        )}
        {patientPushStatus === 'denied' && (
            <div className="bg-[#FAECE7] rounded-2xl p-4 flex items-center gap-2">
                <Bell size={18} className="text-[#993C1D] shrink-0" />
                <span className="text-sm font-bold text-[#993C1D]">
                    {isIOS
                        ? 'Benachrichtigungen sind blockiert. Bitte in den iPhone-Einstellungen unter "Wunschlos" > Mitteilungen erlauben.'
                        : 'Benachrichtigungen sind blockiert. Bitte in den Browser-Einstellungen für diese Website erlauben.'}
                </span>
            </div>
        )}
        {patientPushStatus === 'install' && (
            <div className="bg-[#F9F7F4] rounded-2xl p-4 flex items-center gap-2">
                <Bell size={18} className="text-[#b5a48b] shrink-0" />
                <span className="text-sm font-bold text-[#6b5f4e]">Für Benachrichtigungen: App über das Teilen-Symbol zum Home-Bildschirm hinzufügen und dort öffnen.</span>
            </div>
        )}
        {/* STATUS: Leistungsgruppe des Klienten (bisher Spalte „Pflegegrad“) */}
        <StatusKarte klient={patientData} />
        
        <section className="space-y-4">
            <div className="flex justify-between items-center border-l-4 border-[#dccfbc] pl-4">
                <h3 className="font-black text-lg uppercase tracking-widest text-[10px] text-gray-400">Aufgaben ({openTasksCount} offen)</h3>
            </div>
            <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 space-y-3">
                {tasks.length > 0 ? tasks.slice(0, showAllTasks ? tasks.length : 5).map((t) => (t.done ? (
                    // erledigt: kein Knopf mehr – wieder öffnen kann nur der Pflegedienst
                    <div key={t.id} className="w-full flex items-center gap-3 text-left" aria-label={`${t.text} – erledigt`}>
                        <CheckCircle2 size={24} className="text-[#dccfbc] shrink-0" />
                        <span className="text-sm text-gray-300 line-through">{t.text}</span>
                    </div>
                ) : (
                    <button key={t.id} type="button" onClick={() => taskErledigen(t.id)} className="w-full flex items-center gap-3 text-left active:opacity-70 transition-opacity group">
                        <Circle size={24} className="text-gray-200 shrink-0 group-hover:text-[#b5a48b]" />
                        <span className="text-sm font-bold text-gray-700">{t.text}</span>
                    </button>
                ))) : <p className="text-center text-gray-300 py-4 italic text-xs">Keine Aufgaben aktuell.</p>}
                {tasks.length > 5 && (
                    <button onClick={() => setShowAllTasks(!showAllTasks)} className="w-full text-center text-[10px] font-black uppercase text-[#b5a48b] pt-2 border-t mt-2 flex items-center justify-center gap-1">
                        {showAllTasks ? <><ChevronUp size={12}/> Weniger anzeigen</> : <><ChevronDown size={12}/> {tasks.length-5} weitere anzeigen</>}
                    </button>
                )}
            </div>
        </section>

        {/* NEWS: neuester Eintrag ohne Video als Banner, darüber ggf. der kleine Hinweis „Neues Infovideo“ - ein Tipp
            öffnet den Reiter „News“ (nur wenn ein Eintrag läuft) */}
        {(newsBannerEintrag || newsVideoEintrag) && (
            <NewsBanner eintrag={newsBannerEintrag} video={newsVideoEintrag} fehler={newsBildFehler} oeffnen={newsOeffnen} videoOeffnen={newsVideoOeffnen} />
        )}

        <section className="space-y-6">
            <h3 className="font-black text-lg border-l-4 border-[#dccfbc] pl-4 uppercase tracking-widest text-[10px] text-gray-400">Stammdaten</h3>
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 space-y-4 text-sm">
                <div className="flex justify-between border-b pb-2"><span>Geburtsdatum</span><span className="font-bold">{formatDateLong(getValue(patientData, 'Geburtsdatum'))}</span></div>
                <div className="flex justify-between border-b pb-2"><span>Versicherung</span><span className="font-bold">{getValueOr(patientData, 'Versicherung')}</span></div>
                <div><p className="text-gray-400">Anschrift</p><p className="font-bold text-[#3A3A3A]">{getValueOr(patientData, 'Anschrift')}</p></div>
            </div>
        </section>

        <section className="space-y-6">
            <h3 className="font-black text-lg border-l-4 border-[#dccfbc] pl-4 uppercase tracking-widest text-[10px] text-gray-400">Kontakte</h3>
            <div className="space-y-3">
                {contactData.map((c: any, i: number) => { 
                    return (
                        <div key={i} className="bg-white rounded-[2rem] p-4 flex items-center justify-between gap-3 shadow-sm border border-gray-100">
                            <div className="flex items-center gap-4 min-w-0">
                                <div className="w-12 h-12 shrink-0 bg-[#F9F7F4] rounded-2xl flex items-center justify-center font-black text-[#dccfbc] text-lg">{unbox(getValue(c, 'Name') || "?")[0]}</div>
                                <div className="text-left min-w-0"><p className="font-black text-lg leading-tight break-words">{getValue(c, 'Name')}</p><p className="text-[10px] font-bold text-gray-400 uppercase">{getValue(c, 'Rolle/Funktion')}</p></div>
                            </div>
                            {getValue(c, 'Telefon') && <a href={`tel:${getValue(c, 'Telefon')}`} className="bg-[#dccfbc]/10 p-3 rounded-full text-[#b5a48b] shrink-0"><Phone size={20} fill="#b5a48b" /></a>}
                        </div>
                    );
                })}
            </div>
        </section>

        {patientPushStatus === 'granted' && (
            <div className="bg-[#EEF6EE] rounded-2xl p-4">
                <div className="flex items-center gap-2">
                    <Check size={18} className="text-[#5B9E5B] shrink-0" strokeWidth={3} />
                    <span className="text-sm font-bold text-[#3f7a3f]">Benachrichtigungen sind aktiviert</span>
                </div>
                <p className="text-xs text-[#3f7a3f]/80 mt-2">Falls Benachrichtigungen nicht mehr ankommen, hier erneuern.</p>
                <button onClick={() => pushErneuern(token)} className="mt-2 text-xs font-black uppercase text-[#3f7a3f] border border-[#5B9E5B]/40 rounded-full px-4 py-2 active:scale-95 transition-all">Erneuern</button>
            </div>
        )}
        {/* FRÜHERE NACHRICHTEN (30 Tage) zum Nachlesen */}
        {patFruehereMitteilungen.length > 0 && (
            <div>
                <button onClick={() => setPatFruehereZeigen(!patFruehereZeigen)} className="w-full text-[#b5a48b] font-black uppercase text-xs flex items-center justify-center gap-2 py-2">
                    <Bell size={14} /> {patFruehereZeigen ? 'Frühere Nachrichten ausblenden' : `Frühere Nachrichten (${patFruehereMitteilungen.length})`}
                    {patFruehereZeigen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {patFruehereZeigen && (
                    <div className="space-y-2 mt-2">
                        {patFruehereMitteilungen.map((m) => (
                            <div key={m.key} className="bg-[#F9F7F4] rounded-2xl p-4">
                                <p className="font-black text-[#3A3A3A] text-sm">{m.titel}</p>
                                <p className="text-sm text-gray-600 mt-1 whitespace-pre-line leading-relaxed">{m.text}</p>
                                <p className="text-xs text-gray-400 mt-2">{anzeigeZeit(m.datum)}</p>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        )}
    </div>
  );

  // Reiter „News“: alle laufenden Einträge, der neueste zuerst.
  const renderNews = () => (
    <div className="space-y-6 animate-in fade-in pb-12">
        <div className="text-center mb-6">
            <div className="w-16 h-16 bg-[#F9F7F4] rounded-full flex items-center justify-center mx-auto mb-4"><Megaphone size={32} className="text-[#b5a48b]" /></div>
            <h2 className="text-3xl font-black">{NEWS_REITER_NAME}</h2>
            <p className="text-xs text-gray-400 mt-2 px-6">Aktuelles und Angebote für Sie.</p>
        </div>
        {patNews.map((n) => <NewsKarte key={n.id} eintrag={n} fehler={newsBildFehler} videoDienste={newsVideoDienste} />)}
    </div>
  );

  const renderPlaner = () => (
    <div className="space-y-6 animate-in fade-in pb-12">
        <div className="text-center mb-6">
            <div className="w-16 h-16 bg-[#F9F7F4] rounded-full flex items-center justify-center mx-auto mb-4"><CalendarDays size={32} className="text-[#b5a48b]" /></div>
            <h2 className="text-3xl font-black">Besuchs-Planer</h2>
            <p className="text-xs text-gray-400 mt-2 px-6">Ihre kommenden Termine & Einsätze.</p>
        </div>
        
        <div className="flex justify-center">
            <button onClick={() => setActiveModal('new-appointment')} className="bg-white py-3 px-6 rounded-full shadow-sm border border-[#F9F7F4] flex items-center gap-2 text-[#b5a48b] font-black text-[10px] uppercase tracking-widest active:scale-95 transition-all">
                <PlusCircle size={16} /> Termin anfragen
            </button>
        </div>
        
        {upcomingBesuche.map((b, i) => {
            const proposed = getProposedDetails(b);
            const showTime = getValue(b, 'Uhrzeit') ? formatTime(getValue(b, 'Uhrzeit')) : (proposed ? proposed.time : "--:--");
            const showDate = getValue(b, 'Uhrzeit') ? formatDate(getValue(b, 'Uhrzeit')) : (proposed ? proposed.date : "-");
            const isProposed = !getValue(b, 'Uhrzeit') && proposed;
            const isHighlighted = highlightedIds.includes(b.id);
            const endzeit = getValue(b, 'Uhrzeit') ? getEndzeit(b) : '';
            // Karte (src/termine.ts): Anfrage des Büros oder „Geplant“ -> Knöpfe; Änderungswunsch -> warten;
            // abgesagt -> nur der Hinweis (sonst setzte „Termin ok“ den Termin wieder auf „Bestätigt“).
            const karte = terminKarte(b, { bestaetigt: confirmedTermine.includes(b.id), geaendert: pendingChanges.includes(b.id) });
            const bueroText = textVomBuero(b, karte);

            return (
              <div key={b.id} className={`bg-white rounded-[2rem] shadow-sm border text-left overflow-hidden transition-all duration-700 ${isHighlighted ? 'border-[#b5a48b] ring-4 ring-[#b5a48b] ring-opacity-30 bg-[#FFFBEB] scale-105' : 'border-gray-100'}`}>
                <div className="p-6 flex items-center gap-6">
                    <div className="text-center min-w-[60px]">
                        <p className={`text-xl font-bold ${isProposed ? 'text-gray-400 italic' : 'text-gray-300'}`}>{showTime}</p>
                        {endzeit && <p className="text-sm font-bold text-gray-300">– {endzeit}</p>}
                        <p className="text-[10px] text-gray-400 font-bold uppercase">UHR</p>
                    </div>
                    <div className="flex-1 border-l border-gray-100 pl-5 text-left">
                        <p className="font-black text-[#3A3A3A] text-lg mb-2">{getDisplayTitle(b)}</p>
                        <div className="flex items-center gap-2"><User size={12} className="text-gray-400"/><p className="text-sm text-gray-500">{getValue(b, 'Pfleger_Name') || "Zuweisung folgt"}</p></div>
                        <p className={`text-[10px] mt-3 font-bold uppercase tracking-wider text-left ${isProposed ? 'text-gray-400 italic' : 'text-[#b5a48b]'}`}>Am {showDate}</p>
                    </div>
                </div>
                {/* Text des Büros zu einem Terminvorschlag (Antwort auf eine Terminanfrage) */}
                {bueroText && (
                    <div className="border-t border-gray-100 bg-[#F9F7F4] px-6 py-4 text-left">
                        <p className="text-xs font-black text-[#6b5f4e]">Nachricht vom Pflegedienst</p>
                        <p className="text-base text-[#3A3A3A] mt-1 whitespace-pre-line break-words leading-relaxed">{bueroText}</p>
                    </div>
                )}
                {karte === 'abgesagt' ? (
                    <div className="bg-gray-100 text-gray-500 py-4 text-center font-black uppercase text-xs flex items-center justify-center gap-2"><X size={16} strokeWidth={3}/> Termin abgesagt</div>
                ) : karte === 'angenommen' ? (
                    <div className="bg-[#e6f4ea] text-[#1e4620] py-4 text-center font-black uppercase text-xs flex items-center justify-center gap-2 animate-in slide-in-from-bottom-2"><Check size={16} strokeWidth={3}/> Termin angenommen</div>
                ) : karte === 'wartet' ? (
                    <div className="bg-[#fff7ed] text-[#c2410c] py-4 text-center font-black uppercase text-xs flex items-center justify-center gap-2 animate-in slide-in-from-bottom-2"><AlertCircle size={16} strokeWidth={3}/> Warten auf Rückmeldung</div>
                ) : editingTermin === b.id ? (
                    <div className="bg-[#fdfcfb] border-t p-4 animate-in slide-in-from-bottom-2">
                        <p className="text-[10px] font-black uppercase text-[#b5a48b] mb-2">Neuen Wunschtermin wählen:</p>
                        <div className="flex gap-2 mb-2">
                            <input type="date" value={newTerminDate} onChange={(e)=>setNewTerminDate(e.target.value)} className="bg-white border rounded-xl p-2 flex-1 text-sm outline-none min-w-0" style={{ colorScheme: 'light' }} />
                            <input type="time" value={newTerminTime} onChange={(e)=>setNewTerminTime(e.target.value)} className="bg-white border rounded-xl p-2 w-24 text-sm outline-none" style={{ colorScheme: 'light' }} />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button onClick={() => { setEditingTermin(null); setNewTerminTime(""); }} className="p-2 bg-gray-100 rounded-xl"><X size={18} className="text-gray-400"/></button>
                            <button onClick={() => handleTerminReschedule(b.id, unbox(getValue(b, 'Uhrzeit')))} className="px-4 py-2 bg-[#b5a48b] text-white rounded-xl font-bold text-xs uppercase flex-1">Senden</button>
                        </div>
                    </div>
                ) : (
                    <>
                    {anfrageVomBuero(b) && (
                        <p className="border-t border-gray-100 bg-[#fff7ed] text-[#854F0B] px-6 py-3 text-sm font-bold text-center">Der Pflegedienst fragt: Passt Ihnen dieser Termin?</p>
                    )}
                    <div className="flex border-t border-gray-100">
                        <button onClick={() => handleTerminConfirm(b.id, unbox(getValue(b, 'Uhrzeit')))} className="flex-1 bg-[#e6f4ea] hover:bg-[#d1e7d8] text-[#1e4620] py-4 font-black uppercase text-[10px] tracking-wider transition-colors border-r border-white">Termin ok</button>
                        <button onClick={() => setEditingTermin(b.id)} className="flex-1 bg-[#fce8e6] hover:bg-[#fadbd8] text-[#8a1c14] py-4 font-black uppercase text-[10px] tracking-wider transition-colors">Termin ändern</button>
                    </div>
                    </>
                )}
              </div>
            );
        })}

        {pastBesuche.length > 0 && (
            <div className="pt-8 text-center">
                <button onClick={() => setShowArchive(!showArchive)} className="text-[#b5a48b] font-black uppercase text-[10px] flex items-center justify-center gap-2 mx-auto active:opacity-50">
                    {showArchive ? <ChevronUp size={14}/> : <ChevronDown size={14}/>} Vergangene Besuche ({pastBesuche.length})
                </button>
                {showArchive && (
                    <div className="mt-4 space-y-4 animate-in fade-in slide-in-from-top-4">
                        {pastBesuche.slice().reverse().map((b, i) => (
                            <div key={b.id} className="bg-gray-50 rounded-[2rem] border border-gray-100 text-left overflow-hidden opacity-70 grayscale">
                                <div className="p-6 flex items-center gap-6">
                                    <div className="text-center min-w-[60px]"><p className="text-xl font-bold text-gray-400">{formatTime(getValue(b, 'Uhrzeit'))}</p></div>
                                    <div className="flex-1 border-l border-gray-200 pl-5 text-left"><p className="font-bold text-gray-500 text-lg mb-1">{getDisplayTitle(b)}</p><p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider text-left">War am {formatDate(getValue(b, 'Uhrzeit'))}</p></div><History size={20} className="text-gray-300 mr-2"/>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        )}
    </div>
  );

  const renderHochladen = () => {
    // FILTER: Nur Dokumente anzeigen, die zum aktuellen Context passen
    const filteredDocs = sichtbareDokumente.filter(d => unbox(d.Typ) === uploadContext);

    return (
        <div className="space-y-4 animate-in fade-in pb-12">
            <div className="text-center mb-6">
                <div className="w-16 h-16 bg-[#F9F7F4] rounded-full flex items-center justify-center mx-auto mb-4"><Upload size={32} className="text-[#b5a48b]" /></div>
                <h2 className="text-3xl font-black">Dokumente</h2>
                <p className="text-xs text-gray-400 mt-2 px-6">Ihr Archiv & Upload für Nachweise.</p>
            </div>
            
            {/* BUTTONS MIT BADGES */}
            <div className="flex flex-col gap-4">
                <button onClick={() => { setUploadContext('Leistungsnachweis'); setActiveModal('folder'); }} className="bg-white rounded-[2.2rem] p-6 shadow-sm border border-gray-50 flex items-center gap-5 active:scale-95 transition-all text-left relative">
                    <div className="bg-[#dccfbc]/20 p-4 rounded-2xl text-[#b5a48b]"><FileCheck size={32} /></div>
                    <div className="flex-1"><h3 className="font-black">Leistungsnachweise</h3><p className="text-[10px] text-gray-400 uppercase">Archiv & Upload</p></div>
                    <ChevronRight className="text-gray-300" />
                    {unseenNachweise > 0 && (
                        <div className="absolute top-4 right-4 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-pulse" />
                    )}
                </button>
                <button onClick={() => { setUploadContext('Rechnung'); setActiveModal('folder'); }} className="bg-white rounded-[2.2rem] p-6 shadow-sm border border-gray-50 flex items-center gap-5 active:scale-95 transition-all text-left relative">
                    <div className="bg-[#dccfbc]/20 p-4 rounded-2xl text-[#b5a48b]"><Euro size={32} /></div>
                    <div className="flex-1"><h3 className="font-black">Rechnungen</h3><p className="text-[10px] text-gray-400 uppercase">Archiv & Upload</p></div>
                    <ChevronRight className="text-gray-300" />
                    {unseenRechnungen > 0 && (
                        <div className="absolute top-4 right-4 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-pulse" />
                    )}
                </button>
            </div>

            <div className="flex flex-col items-center gap-3 mt-4 scale-110 origin-top">
                <button onClick={() => setActiveModal('video')} className="flex items-center gap-2 bg-white px-6 py-3 rounded-full shadow-md border text-[#b5a48b] text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all">
                    <Play size={14} fill="#b5a48b" /> So funktioniert's
                </button>
                
                {/* KI-Assistent deaktiviert */}
                {false && (
                <div className="bg-[#dccfbc]/10 rounded-[1.5rem] p-5 text-center w-full max-w-xs">
                    <p className="text-[#b5a48b] text-xs">Fragen zu Ihren Dokumenten?</p>
                    <button onClick={()=>setActiveModal('ki-telefon')} className="mt-1 text-[#b5a48b] font-black uppercase text-xs underline">KI-Assistent fragen</button>
                </div>
                )}
            </div>
            {/* Der frühere rote Vermerk zum Abschalten der digitalen Rechnung (Widerruf in der App) ist seit dem
                15.12.2026 weg – das ist mit den Klienten geklärt; wer etwas ändern will, ruft im Büro an. */}
        </div>
    );
  };

  const renderUrlaub = () => (
    <div className="space-y-6 animate-in fade-in">
        <div className="text-center mb-6">
            <div className="w-16 h-16 bg-[#F9F7F4] rounded-full flex items-center justify-center mx-auto mb-4"><Plane size={32} className="text-[#b5a48b]" /></div>
            <h2 className="text-3xl font-black">Urlaubsplanung</h2>
            <p className="text-xs text-gray-400 mt-2 px-6">Teilen Sie uns ihre Abwesenheiten mit.</p>
        </div>
        <div className="bg-white rounded-[3rem] p-8 shadow-xl border border-gray-100 space-y-6">
            <div className="space-y-2">
                <label className="text-[10px] font-black uppercase text-[#b5a48b]">Von wann</label>
                <div className="bg-[#F9F7F4] p-2 rounded-2xl flex items-center px-4"><CalendarIcon size={20} className="text-gray-400 mr-3"/><input type="date" value={urlaubStart} onChange={(e)=>setUrlaubStart(e.target.value)} className="bg-transparent w-full p-2 outline-none font-bold" style={{ colorScheme: 'light' }} /></div>
            </div>
            <div className="space-y-2">
                <label className="text-[10px] font-black uppercase text-[#b5a48b]">Bis wann</label>
                <div className="bg-[#F9F7F4] p-2 rounded-2xl flex items-center px-4"><CalendarIcon size={20} className="text-gray-400 mr-3"/><input type="date" value={urlaubEnde} min={urlaubStart || undefined} onChange={(e)=>setUrlaubEnde(e.target.value)} className="bg-transparent w-full p-2 outline-none font-bold" style={{ colorScheme: 'light' }} /></div>
            </div>
            <button onClick={() => submitData('Urlaubsmeldung', `Urlaub von ${formatDate(urlaubStart)} bis ${formatDate(urlaubEnde)}`)} disabled={isSending || !urlaubStart || !urlaubEnde || urlaubEnde < urlaubStart} className="w-full bg-[#b5a48b] text-white py-5 rounded-2xl font-black uppercase shadow-lg disabled:opacity-50 active:scale-95 transition-all flex items-center justify-center gap-3">
                {isSending ? <RefreshCw className="animate-spin" /> : <Send size={18} />} <span>{sentStatus === 'success' ? 'Eingetragen!' : 'Eintragen'}</span>
            </button>
        </div>
        {urlaubStart && urlaubEnde && urlaubEnde < urlaubStart && (
            <p role="alert" className="text-sm font-bold text-[#993C1D] text-center px-6">„Bis wann“ liegt vor „Von wann“ – bitte das Datum prüfen.</p>
        )}
        <p className="text-[10px] text-gray-300 text-center px-10">Hinweis: Einsätze pausieren in diesem Zeitraum.</p>
    </div>
  );

  return (
    <div className="min-h-screen bg-white pb-32 text-left select-none font-sans text-[#3A3A3A] motion-safe:animate-einblenden" onMouseMove={handleDrag} onTouchMove={handleDrag} onMouseUp={() => isDragging.current = false} onTouchEnd={() => isDragging.current = false}>
      
      {errorMsg && (
          // Schwebt unter dem Kopfbereich (vorher überdeckte die Meldung durch "relative" die
          // Knöpfe Aktualisieren/Abmelden) und bietet direkt "Erneut versuchen" an.
          <div className="fixed top-24 left-4 right-4 z-50 bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-2xl flex items-center gap-3 animate-in slide-in-from-top shadow-lg">
              <AlertTriangle size={24} className="shrink-0"/>
              <div className="flex-1 pr-4">
                  <strong className="font-bold">Verbindungsproblem</strong>
                  <span className="block text-xs mt-1">{errorMsg}</span>
                  <button onClick={() => fetchData(true)} className="mt-2 bg-white/80 text-red-700 rounded-full px-4 py-2 text-xs font-black uppercase active:scale-95 transition-all">Erneut versuchen</button>
              </div>
              <button onClick={() => setErrorMsg(null)} className="absolute top-2 right-2" aria-label="Hinweis schließen"><X size={16}/></button>
          </div>
      )}

      {newVersion && <NeueVersionHinweis />}

      {showUpdateBanner && (
          <button
            onClick={handleBannerClick}
            className="fixed top-0 left-0 right-0 z-[100] bg-[#3A3A3A] text-white p-8 shadow-2xl flex flex-col items-center justify-center animate-in slide-in-from-top duration-500 w-full text-center cursor-pointer border-b-4 border-[#b5a48b]"
          >
              <div className="flex items-center gap-3 mb-2">
                  <div className="bg-white/20 p-3 rounded-full animate-bounce"><Bell size={32} /></div>
                  <span className="font-black text-xl uppercase tracking-wide">Neuer Hinweis für Sie</span>
              </div>
              <p className="text-base opacity-90 font-bold underline decoration-2 underline-offset-4 text-[#b5a48b]">Hier tippen zum Aktualisieren</p>
          </button>
      )}

      <header className={`py-4 px-6 bg-[#dccfbc] text-white flex justify-between items-center shadow-sm transition-all duration-300 ${showUpdateBanner ? 'mt-32' : ''}`}>
        <img src={LOGO_WEISS_URL} onError={logoErsatz} alt="Logo" className="h-11" />
        <div className="flex flex-col items-end">
          <div className="flex items-center gap-3 mb-1.5">
             <button onClick={() => fetchData(true)} className={`bg-white/20 p-3 rounded-full ${loading ? 'animate-spin' : ''}`}><RefreshCw size={20}/></button>
             <button onClick={async () => { await pushVomKontoLoesen(token || localStorage.getItem('active_token')); /* Gerät bekommt keine Pushs dieses Kontos mehr */ localStorage.clear(); setPatientId(null); setToken(null); window.location.reload(); /* Neustart leert alle Daten im Speicher (geteilte Geräte) */ }} className="bg-white/20 p-3 rounded-full"><LogOut size={20}/></button>
          </div>
          <p className="text-xs font-bold italic">{getValue(patientData, 'Name')}</p>
        </div>
      </header>

      <main className="max-w-md mx-auto px-6 pt-6">
        {activeTab === 'dashboard' && renderDashboard()}
        {activeTab === 'planer' && renderPlaner()}
        {activeTab === 'hochladen' && renderHochladen()}
        {activeTab === 'urlaub' && renderUrlaub()}
        {activeTab === NEWS_REITER && renderNews()}
      </main>
      
      <nav className="fixed bottom-0 left-0 right-0 bg-white/95 border-t flex justify-around p-5 pb-11 z-50 rounded-t-[3rem] shadow-2xl">{[ { id: 'dashboard', icon: LayoutDashboard, label: 'Home' }, { id: 'planer', icon: CalendarDays, label: 'Planer' }, { id: 'hochladen', icon: Upload, label: 'Upload' }, { id: 'urlaub', icon: Plane, label: 'Urlaub' },
        // Reiter „News“ ganz rechts - nur solange ein Eintrag läuft (sonst bleibt die Fußleiste wie bisher).
        ...(patNews.length > 0 ? [{ id: NEWS_REITER, icon: Megaphone, label: NEWS_REITER_NAME }] : []) ].map((t) => (
        <button 
            key={t.id} 
            onClick={() => { setActiveTab(t.id); if (Date.now() - lastFetchTimeRef.current > 45000) fetchData(true); }}
            className={`flex flex-col items-center gap-1.5 transition-all relative ${activeTab === t.id ? 'text-[#b5a48b] scale-110' : 'text-gray-300'}`}
        >
            <div className="relative">
                <t.icon size={22} strokeWidth={activeTab === t.id ? 3 : 2} />
                
                {/* ROTER PUNKT (Nur ungelesene) */}
                {t.id === 'hochladen' && unseenDocsCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-in zoom-in" />
                )}
                {t.id === 'planer' && anfrageOffen && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-in zoom-in" />
                )}
                {t.id === 'dashboard' && patNeueMitteilungen.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-in zoom-in" />
                )}
                {t.id === NEWS_REITER && neueNews(patNews, newsGesehen).length > 0 && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-in zoom-in" />
                )}
            </div>
            <span className="text-[9px] font-black uppercase">{t.label}</span>
        </button>
      ))}</nav>
      
      {/* KI Button deaktiviert */}
      {false && (
      <button onMouseDown={() => isDragging.current = true} onTouchStart={() => isDragging.current = true} onClick={() => { if (!isDragging.current) setActiveModal('ki-telefon'); }} style={{ right: kiPos.x, bottom: kiPos.y, touchAction: 'none' }} className="fixed z-[60] w-20 h-20 bg-[#4ca5a2] rounded-full shadow-2xl flex flex-col items-center justify-center text-white border-2 border-white active:scale-90 transition-transform cursor-move"><Mic size={24} fill="white" /><span className="text-[9px] font-bold mt-0.5 leading-tight text-center">24h<br/>KI Hilfe</span></button>
      )}

      {activeModal && (<div className="fixed inset-0 z-[100] flex items-end justify-center p-4 animate-in fade-in"><div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setActiveModal(null)}></div>
         {activeModal === 'video' && (<div className="bg-black w-full max-w-md rounded-[2rem] overflow-hidden relative shadow-2xl animate-in zoom-in-95 flex items-center justify-center"><button onClick={()=>setActiveModal(null)} className="absolute top-4 right-4 bg-white/20 p-2 rounded-full text-white z-10"><X size={20}/></button>{/* Anleitungsvideo: selbst gehostet (Vercel CDN, kein Drittanbieter). Kein Autoplay,
             laedt erst beim Antippen (preload=metadata) - schont Datenvolumen der Klienten. */}
         <video src="/anleitung.mp4" poster="/anleitung-poster.jpg" controls playsInline autoPlay preload="metadata" className="w-full max-h-[80vh] object-contain"
             ref={(v) => {
               // Direkt ins Vollbild: iOS nativ (webkitEnterFullscreen), sonst requestFullscreen.
               // Klappt es nicht (alte Browser, Metadaten noch nicht da), bleibt das Modal als Fallback.
               if (!v || (v as any).dataset.fs) return;
               (v as any).dataset.fs = '1';
               const vollbild = () => {
                 v.play().catch(() => {});
                 const av = v as any;
                 try { if (av.webkitEnterFullscreen) av.webkitEnterFullscreen(); else if (v.requestFullscreen) v.requestFullscreen().catch(() => {}); } catch { /* Modal bleibt */ }
               };
               if (v.readyState >= 1) vollbild(); else v.addEventListener('loadedmetadata', vollbild, { once: true });
             }}
             onError={() => reportClientError('video-anleitung', 'Anleitungsvideo konnte nicht geladen werden')} /></div>)}
         
         {/* KI Modal deaktiviert */}
         {false && activeModal === 'ki-telefon' && (<div className="bg-white w-full max-w-md h-[85vh] rounded-[3rem] overflow-hidden relative animate-in slide-in-from-bottom-10"><iframe src="https://app.centrals.ai/centrals/embed/Pflegedienst" className="w-full h-full border-none" /><button onClick={()=>setActiveModal(null)} className="absolute top-6 right-6 bg-black/20 p-2 rounded-full text-white"><X/></button></div>)}

         {activeModal === 'new-appointment' && (<div className="bg-white w-full max-w-md rounded-[3rem] p-8 shadow-2xl relative animate-in slide-in-from-bottom-10 text-left"><button onClick={() => setActiveModal(null)} className="absolute top-6 right-6 p-2 bg-gray-100 rounded-full"><X size={20}/></button><div className="space-y-6"><h3 className="text-xl font-black flex items-center gap-3"><CalendarDays className="text-[#dccfbc]"/> Neuer Termin</h3><p className="text-xs text-gray-400">Schlagen Sie einen Tag vor. Wir bestätigen kurzfristig.</p><div className="space-y-2"><label className="text-[10px] font-black uppercase text-[#b5a48b]">Wunschdatum</label><input type="date" value={requestDate} onChange={(e)=>setRequestDate(e.target.value)} className="bg-[#F9F7F4] w-full p-4 rounded-2xl outline-none font-bold" style={{ colorScheme: 'light' }} /></div><div className="space-y-2"><label className="text-[10px] font-black uppercase text-[#b5a48b]">Uhrzeit (Optional)</label><input type="time" value={requestTime} onChange={(e)=>setRequestTime(e.target.value)} className="bg-[#F9F7F4] w-full p-4 rounded-2xl outline-none font-bold" style={{ colorScheme: 'light' }} /></div><div className="space-y-2"><label className="text-[10px] font-black uppercase text-[#b5a48b]">Grund (Tätigkeit)</label><input type="text" value={requestReason} onChange={(e)=>setRequestReason(e.target.value)} placeholder="z.B. Einkaufen, Arzt..." className="bg-[#F9F7F4] w-full p-4 rounded-2xl outline-none text-sm" /></div><button onClick={handleNewTerminRequest} disabled={isSending || !requestDate} className="w-full bg-[#b5a48b] text-white py-5 rounded-2xl font-black uppercase shadow-lg flex justify-center items-center gap-2">{isSending ? <RefreshCw className="animate-spin" size={16}/> : <Send size={16} />} {sentStatus === 'success' ? 'Anfrage gesendet!' : 'Anfrage senden'}</button></div></div>)}
         
         {activeModal === 'folder' && (
            <div className="bg-white w-full max-w-md max-h-[88vh] rounded-t-[3rem] p-6 shadow-2xl relative animate-in slide-in-from-bottom-10 flex flex-col">
                <div className="shrink-0 flex justify-between items-center mb-5">
                    <h3 className="text-2xl font-black">{uploadContext}</h3>
                    <button onClick={()=>setActiveModal(null)} className="bg-gray-100 p-2 rounded-full"><X size={20}/></button>
                </div>

                <div className="flex-1 overflow-y-auto overscroll-contain min-h-0 pr-1">
                    {uploadContext === 'Rechnung' ? (() => {
                        const rechnungen = sichtbareDokumente.filter(d => unbox(d.Typ) === 'Rechnung' && unbox(d.Richtung) === 'Vom Pflegedienst');
                        const offen = rechnungen.filter(d => !d.Bezahlt);
                        const bezahlt = rechnungen.filter(d => d.Bezahlt);
                        const RechnungCard = (doc: any, offenVariant: boolean) => (
                            <div key={doc.id} className={`rounded-2xl p-5 min-h-[88px] ${offenVariant
                                ? 'border-l-4 border-orange-400 bg-orange-50/40 border border-orange-100'
                                : 'bg-gray-50 border border-gray-100'}`}>
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-lg font-bold text-[#3A3A3A] truncate min-w-0">{unbox(doc.Dateiname) || 'Rechnung'}</p>
                                    {offenVariant
                                        ? <span className="shrink-0 text-sm font-black uppercase text-orange-700 bg-orange-100 px-3 py-1 rounded-full">Offen</span>
                                        : <span className="shrink-0 text-sm font-black uppercase text-green-800 bg-green-100 px-3 py-1 rounded-full">Bezahlt</span>}
                                </div>
                                {doc.Datum && <p className="text-sm text-[#6b5f4e] mt-1">{formatDate(doc.Datum)}</p>}
                                <div className="flex gap-3 mt-4">
                                    <button onClick={() => { markAsSeen(doc.id); window.open(doc.Link, '_blank'); }} className="flex-1 min-h-[48px] py-4 rounded-2xl bg-[#F9F7F4] text-[#6b5f4e] font-bold text-base flex items-center justify-center gap-2 active:scale-95 transition-all"><Eye size={18}/> Vorschau</button>
                                    <button onClick={() => { markAsSeen(doc.id); downloadRechnung({ url: doc.Link, dateiname: unbox(doc.Dateiname) }); }} className="flex-1 min-h-[48px] py-4 rounded-2xl bg-[#b5a48b] text-white font-bold text-base flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all"><Download size={18}/> Herunterladen</button>
                                </div>
                            </div>
                        );
                        return (
                            <div className="space-y-6">
                                {offen.length > 0 && (
                                    <div>
                                        <p className="text-sm font-black uppercase text-orange-600 mb-3">Noch zu bezahlen ({offen.length})</p>
                                        <div className="space-y-4">{offen.map(d => RechnungCard(d, true))}</div>
                                    </div>
                                )}
                                {bezahlt.length > 0 && (
                                    <div>
                                        <p className="text-sm font-black uppercase text-gray-400 mb-3">Archiv ({bezahlt.length})</p>
                                        <div className="space-y-4">{bezahlt.map(d => RechnungCard(d, false))}</div>
                                    </div>
                                )}
                                {rechnungen.length === 0 && (
                                    <div className="bg-gray-50 p-5 rounded-2xl flex items-center gap-4 opacity-60">
                                        <Euro className="text-gray-300"/>
                                        <p className="text-base font-bold text-gray-400">Noch keine Rechnungen</p>
                                    </div>
                                )}
                            </div>
                        );
                    })() : sichtbareDokumente.filter(d => unbox(d.Typ) === uploadContext).length > 0 ? (
                        <div className="space-y-4">
                            {sichtbareDokumente.filter(d => unbox(d.Typ) === uploadContext).map(doc => {
                                const isUnseen = unseenDocIds.includes(doc.id);
                                // Neu: Endung "_unterschrieben"; alt: Präfix "Unterschrieben_" (beides erkennen)
                                const dnLower = (unbox(doc.Dateiname) || '').toLowerCase();
                                const istUnterschrieben = dnLower.includes('_unterschrieben') || dnLower.startsWith('unterschrieben_');
                                const kannUnterschreiben = unbox(doc.Typ) === 'Leistungsnachweis' && unbox(doc.Richtung) === 'Vom Pflegedienst' && !doc.Vom_Patienten_Bestaetigt_Am;
                                return (
                                <div
                                    key={doc.id}
                                    className={`relative rounded-2xl p-5 min-h-[88px] border ${isUnseen ? 'border-[#b5a48b] bg-[#FFFBEB]' : 'border-gray-100 bg-white'}`}
                                >
                                    {isUnseen && <div className="absolute top-0 right-0 w-3 h-3 bg-red-500 rounded-full -mt-1 -mr-1 shadow-sm" />}
                                    <div className="flex items-start gap-3">
                                        <div className={`p-3 rounded-full shrink-0 ${isUnseen ? 'bg-[#b5a48b] text-white' : 'bg-[#dccfbc]/20 text-[#b5a48b]'}`}>
                                            <FileText size={22}/>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-lg font-bold text-[#3A3A3A] flex items-center gap-2">
                                                <span className="truncate min-w-0">{unbox(doc.Dateiname) || "Dokument"}</span>
                                                {isUnseen && (
                                                    <span className="inline-flex items-center gap-1 text-red-600 text-sm font-black uppercase shrink-0">
                                                        <span className="w-2 h-2 bg-red-500 rounded-full" /> Neu
                                                    </span>
                                                )}
                                            </p>
                                            {istUnterschrieben && (
                                                <p className="text-sm text-green-700 font-bold flex items-center gap-1 mt-1">
                                                    <Check size={16}/> Unterschrieben
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex gap-3 mt-4">
                                        <button onClick={() => { markAsSeen(doc.id); window.open(doc.Link, '_blank'); }} className="flex-1 min-h-[48px] py-4 rounded-2xl bg-[#F9F7F4] text-[#6b5f4e] font-bold text-base flex items-center justify-center gap-2 active:scale-95 transition-all"><Eye size={18}/> Öffnen</button>
                                        {kannUnterschreiben && (
                                            <button onClick={() => { markAsSeen(doc.id); openSignModal(doc); }} className="flex-1 min-h-[48px] py-4 rounded-2xl bg-[#b5a48b] text-white font-bold text-base flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all"><PenLine size={18}/> Unterschreiben</button>
                                        )}
                                    </div>
                                </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="bg-gray-50 p-5 rounded-2xl flex items-center gap-4 opacity-60">
                            <FileText className="text-gray-300"/>
                            <p className="text-base font-bold text-gray-400">Noch keine Dokumente</p>
                        </div>
                    )}

                    {/* Upload dezent, unter der Liste (nur falls der Patient selbst etwas einreicht) */}
                    <div className="mt-8 flex flex-col items-center">
                        <button onClick={() => { setSentStatus('idle'); setActiveModal('upload'); }} className="flex items-center gap-2 text-sm text-[#b5a48b] border border-[#e0dccf] px-4 py-2 rounded-full active:scale-95 transition-all">
                            <Plus size={16}/> Eigenes Dokument hochladen
                        </button>
                        <p className="text-xs text-gray-400 mt-2 text-center">Nur nötig, falls Sie selbst etwas einreichen möchten.</p>
                    </div>
                </div>
            </div>
         )}

         {activeModal === 'sign' && signDoc && (() => {
            const istZweiSchritt = unbox(signDoc.Typ) === 'Leistungsnachweis';
            const sigVorhanden = signaturStep === 1 ? !!sigKlient : !!sigBestaetigung;
            return (
            <div className="bg-white w-full max-w-2xl max-h-[95vh] rounded-t-[3rem] p-6 shadow-2xl relative animate-in slide-in-from-bottom-10 flex flex-col">
                <button onClick={closeSignModal} className="absolute top-5 right-5 p-2 bg-gray-100 rounded-full z-10"><X size={20}/></button>
                <div className="shrink-0">
                    {istZweiSchritt && <p className="text-[10px] font-black uppercase text-[#b5a48b]">Schritt {signaturStep} von 2</p>}
                    <h3 className="text-xl font-black mb-1 pr-10">{signaturStep === 1 ? 'Unterschrift des Klienten' : 'Bestätigung der erbrachten Leistungen'}</h3>
                    <p className="text-xs text-gray-400 mb-3 flex items-center gap-2">
                        {unbox(signDoc.Dateiname) || "Dokument"}
                        <a href={signDoc.Link} target="_blank" rel="noreferrer" className="text-[#b5a48b] font-black uppercase inline-flex items-center gap-1"><ExternalLink size={10}/> Ansehen</a>
                    </p>
                </div>

                <div className="flex-1 min-h-0 flex flex-col justify-center">
                    {!isLandscape ? (
                        <div className="bg-[#FAF3E9] rounded-2xl p-8 text-center">
                            <RotateCcw size={40} className="text-[#b5a48b] mx-auto mb-3" />
                            <p className="font-bold text-[#6b5f4e]">Bitte drehen Sie Ihr Gerät ins Querformat zum Unterschreiben.</p>
                        </div>
                    ) : signaturStep === 1 ? (
                        <SignaturePad key="klient" onChange={setSigKlient} clearRef={sigClearRef} />
                    ) : (
                        <SignaturePad key="bestaetigung" onChange={setSigBestaetigung} clearRef={sigClearRef} />
                    )}
                    {isLandscape && !sigVorhanden && (
                        <p className="text-[11px] text-gray-400 text-center mt-2 shrink-0">Bitte zuerst unterschreiben.</p>
                    )}
                </div>

                <div className="flex gap-3 mt-4 shrink-0">
                    {isLandscape && (
                        <button onClick={() => sigClearRef.current && sigClearRef.current()} className="flex-1 bg-[#F9F7F4] text-[#b5a48b] py-4 rounded-2xl font-black uppercase">Löschen</button>
                    )}
                    {signaturStep === 2 && (
                        <button onClick={() => setSignaturStep(1)} className="flex-1 bg-[#F9F7F4] text-[#b5a48b] py-4 rounded-2xl font-black uppercase">Zurück</button>
                    )}
                    {istZweiSchritt && signaturStep === 1 ? (
                        <button disabled={!sigKlient} onClick={() => setSignaturStep(2)} className="flex-1 bg-[#b5a48b] text-white py-4 rounded-2xl font-black uppercase disabled:opacity-40 active:scale-95 transition-all">Weiter</button>
                    ) : (
                        <button disabled={!sigVorhanden || isSigning} onClick={handleSignSubmit} className="flex-1 bg-[#b5a48b] text-white py-4 rounded-2xl font-black uppercase disabled:opacity-40 flex items-center justify-center gap-2 active:scale-95 transition-all">
                            {isSigning ? <RefreshCw className="animate-spin" size={18}/> : 'Bestätigen & Absenden'}
                        </button>
                    )}
                </div>
            </div>
            );
         })()}

         {activeModal === 'lohn-choice' && selectedLohn && (
            <div className="bg-white w-full max-w-md rounded-[3rem] p-8 shadow-2xl relative animate-in slide-in-from-bottom-10 text-left">
                <button onClick={() => setActiveModal(null)} className="absolute top-6 right-6 p-2 bg-gray-100 rounded-full"><X size={20}/></button>
                <div className="space-y-6">
                    <h3 className="text-xl font-black flex items-center gap-3"><Euro className="text-[#dccfbc]"/> {formatMonat(selectedLohn.zeitraum)}</h3>
                    <button onClick={() => { window.open(selectedLohn.url, '_blank'); setActiveModal(null); }} className="w-full bg-[#F9F7F4] text-[#3A3A3A] py-5 rounded-2xl font-black uppercase shadow-sm flex justify-center items-center gap-2 active:scale-95 transition-all">
                        <Eye size={18}/> Vorschau
                    </button>
                    <button onClick={() => handleLohnDownload(selectedLohn)} disabled={lohnDownloading} className="w-full bg-[#b5a48b] text-white py-5 rounded-2xl font-black uppercase shadow-lg flex justify-center items-center gap-2 disabled:opacity-50 active:scale-95 transition-all">
                        {lohnDownloading ? <RefreshCw className="animate-spin" size={18}/> : <Download size={18}/>} Herunterladen
                    </button>
                </div>
            </div>
         )}

         {activeModal === 'upload' && (<div className="bg-white w-full max-w-md rounded-[3rem] p-8 shadow-2xl relative animate-in slide-in-from-bottom-10 text-left"><button onClick={() => setActiveModal('folder')} className="absolute top-6 right-6 p-2 bg-gray-100 rounded-full"><X size={20}/></button><div className="space-y-6"><h3 className="text-xl font-black flex items-center gap-3">{uploadContext === 'Rechnung' ? <Euro className="text-[#dccfbc]"/> : <FileText className="text-[#dccfbc]"/>} Hochladen</h3><div className="border-2 border-dashed border-[#dccfbc] rounded-[2rem] p-8 text-center bg-[#F9F7F4] relative"><input type="file" multiple accept="image/*,.pdf" onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))} className="absolute inset-0 opacity-0 cursor-pointer" /><Upload className="mx-auto text-[#dccfbc] mb-2" size={32}/><p className="text-xs font-black text-[#b5a48b] uppercase tracking-widest">{selectedFiles.length > 0 ? `${selectedFiles.length} ausgewählt` : "Datei auswählen"}</p></div><button onClick={() => submitData(uploadContext + '-Upload', 'Dokument')} disabled={isSending || selectedFiles.length === 0} className="w-full bg-[#b5a48b] text-white py-5 rounded-2xl font-black uppercase shadow-lg flex justify-center items-center gap-2">{isSending && <RefreshCw className="animate-spin" size={16}/>}{sentStatus === 'success' ? 'Erfolgreich!' : 'Absenden'}</button></div></div>)}
      </div>)}
    </div>
  );
}
// Vercel Force Update Fix
