// Krok 8.4: text z PDF po stranách přes pdfjs-dist (čistý JavaScript, bez dalších programů).
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { textStran, type StranaPdf } from './pdf-text';

export * from './pdf-text';

const balicek = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
export const cMapUrl = pathToFileURL(path.join(balicek, 'cmaps') + path.sep).href;
export const standardFontDataUrl = pathToFileURL(path.join(balicek, 'standard_fonts') + path.sep).href;
// Dekodéry obrázků JBIG2 a JPEG 2000 a barevné profily. Bez nich pdfjs v Node nevykreslí textovou vrstvu
// skenů z kopírek, které ukládají text jako JBIG2 nad obrázkem pozadí. Potřebuje je OCR. WebAssembly
// pdfjs v Node z adresy file:// nenačte a použije záložní dekodér v JavaScriptu ze stejné složky.
export const wasmUrl = pathToFileURL(path.join(balicek, 'wasm') + path.sep).href;
export const iccUrl = pathToFileURL(path.join(balicek, 'iccs') + path.sep).href;

export async function textPdf(data: Uint8Array): Promise<StranaPdf[]> {
  const uloha = getDocument({
    data,
    cMapUrl,
    cMapPacked: true,
    standardFontDataUrl,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const dokument = await uloha.promise;
  try {
    return await textStran(dokument);
  } finally {
    await uloha.destroy();
  }
}
