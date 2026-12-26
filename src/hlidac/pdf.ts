// Čtení PDF ve Workeru. Worker nemá vlákna ani souborový systém: jádro pdfjs proto běží přímo v hlavním vlákně.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as jadro from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { textStran } from '../../nastroje/index/pdf-text';

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = jadro;

export async function textPdf(data: Uint8Array) {
  const uloha = getDocument({ data, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const dokument = await uloha.promise;
  try {
    return await textStran(dokument);
  } finally {
    await uloha.destroy();
  }
}
