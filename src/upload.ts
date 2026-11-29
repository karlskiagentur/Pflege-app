// Klienten-App „Eigenes Dokument hochladen“: Dateien vor dem Senden vorbereiten (Gesamtprüfung 29.11.2026).
//
// Gefunden auf dem Prüfstand:
//   1. Die Auswahl erlaubt mehrere Dateien („3 ausgewählt“), gesendet wurde aber nur die erste – ohne Hinweis.
//      Jetzt geht jede ausgewählte Datei als eigenes Dokument ans Büro (App.tsx submitData).
//   2. Handyfotos (meist 2–8 MB) scheiterten: Die Datei geht als Base64 (+33 %) an /api/upload-document, und
//      Vercel nimmt höchstens 4,5 MB je Anfrage an (Airtable höchstens 5 MB je Datei). Die Meldung lautete
//      „Server antwortete mit 413: Request Entity Too Large“. Jetzt werden Fotos vorher verkleinert
//      (längste Kante 2000 px, JPEG) – für Rechnungen und Nachweise gut lesbar, meist unter 1 MB.
//   PDFs werden nicht verändert; über 3 MB gibt es einen verständlichen Hinweis statt eines Fehlers.

export const MAX_DATEI_BYTES = 3_000_000;        // nach dem Verkleinern; als Base64 rund 4 MB (< 4,5 MB)
export const VERKLEINERN_AB_BYTES = 1_500_000;   // kleinere JPEG/PNG gehen unverändert
export const ZU_GROSS_TEXT = 'Diese Datei ist zu groß zum Senden (höchstens 3 MB). Bitte ein Foto davon machen oder die Unterlagen im Büro abgeben.';

/** Fehler mit einem Text, der so dem Klienten gezeigt wird. */
export class UploadFehler extends Error {}

export type Vorbereitung = 'direkt' | 'verkleinern' | 'zu_gross';

/** Was mit einer Datei vor dem Senden passiert (reine Funktion, getestet). */
export function vorbereitung(datei: { type?: string; size: number }): Vorbereitung {
  const typ = String(datei.type || '').toLowerCase();
  const bild = typ.startsWith('image/');
  if (bild && (datei.size > VERKLEINERN_AB_BYTES || !/^image\/(jpeg|png)$/.test(typ))) return 'verkleinern';
  return datei.size > MAX_DATEI_BYTES ? 'zu_gross' : 'direkt';
}

/** Neuer Dateiname nach dem Umrechnen in JPEG („Foto.HEIC“ -> „Foto.jpg“). */
export function jpegName(name: string): string {
  const basis = String(name || 'Foto').replace(/\.[A-Za-z0-9]{2,5}$/, '') || 'Foto';
  return `${basis}.jpg`;
}

async function bildLaden(datei: Blob): Promise<{ breite: number; hoehe: number; zeichne: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; freigeben: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(datei, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { breite: bmp.width, hoehe: bmp.height, zeichne: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h), freigeben: () => bmp.close() };
    } catch { /* manche Browser kennen das Format nur über <img> */ }
  }
  const url = URL.createObjectURL(datei);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { breite: img.naturalWidth, hoehe: img.naturalHeight, zeichne: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), freigeben: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Foto auf höchstens maxKante Pixel (längste Seite) verkleinern und als JPEG liefern. */
export async function bildVerkleinern(datei: Blob, maxKante = 2000, qualitaet = 0.82): Promise<Blob> {
  const bild = await bildLaden(datei);
  try {
    const faktor = Math.min(1, maxKante / Math.max(bild.breite, bild.hoehe, 1));
    const w = Math.max(1, Math.round(bild.breite * faktor));
    const h = Math.max(1, Math.round(bild.hoehe * faktor));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kein Zeichenbereich');
    ctx.fillStyle = '#ffffff'; // durchsichtige PNG -> weißer Hintergrund statt schwarz
    ctx.fillRect(0, 0, w, h);
    bild.zeichne(ctx, w, h);
    return await new Promise<Blob>((ok, fehler) => canvas.toBlob((b) => (b ? ok(b) : fehler(new Error('Bild nicht umrechenbar'))), 'image/jpeg', qualitaet));
  } finally {
    bild.freigeben();
  }
}

function blobZuBase64(blob: Blob): Promise<string> {
  return new Promise((ok, fehler) => {
    const leser = new FileReader();
    leser.onload = () => {
      const s = String(leser.result || '');
      const komma = s.indexOf(',');
      ok(komma >= 0 ? s.slice(komma + 1) : s);
    };
    leser.onerror = () => fehler(leser.error);
    leser.readAsDataURL(blob);
  });
}

/** Datei sendefertig machen. Wirft UploadFehler mit einem Klartext, wenn sie zu groß bleibt. */
export async function dateiVorbereiten(datei: File): Promise<{ name: string; type: string; base64: string }> {
  let blob: Blob = datei;
  let name = datei.name || 'Dokument';
  let type = datei.type || 'application/octet-stream';
  if (vorbereitung(datei) === 'verkleinern') {
    try {
      let klein = await bildVerkleinern(datei);
      if (klein.size > MAX_DATEI_BYTES) klein = await bildVerkleinern(datei, 1600, 0.7);
      blob = klein;
      name = jpegName(name);
      type = 'image/jpeg';
    } catch {
      // Format lässt sich hier nicht umrechnen (z. B. HEIC außerhalb von Safari): unverändert senden, wenn es passt
      blob = datei;
    }
  }
  if (blob.size > MAX_DATEI_BYTES) throw new UploadFehler(ZU_GROSS_TEXT);
  return { name, type, base64: await blobZuBase64(blob) };
}
