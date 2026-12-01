// Phase 163 — PDF pages drawn inside the app, for phones.
// Phone browsers cannot show a PDF inside a page the way desktop browsers do. The viewer used
// to hand the file to Google's docs viewer in an iframe, which on Android often answered with
// a download of a file called "viewer" and a blank screen. Here the file's bytes come from our
// own /api/filebox/download and every page is drawn on a canvas with pdf.js.
// Loaded lazily (FileBoxHost imports it with React.lazy), so pdf.js is fetched only when a PDF
// is opened on a phone.
import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
// `?worker` makes Vite emit the worker as a plain .js chunk (a raw .mjs asset can be served with
// the wrong content type, and then the browser refuses to start it).
import PdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker';
import { fetchFileBlob } from './fileBox';

let workerPort = null;
function ensureWorker() {
  if (!workerPort) { workerPort = new PdfWorker(); pdfjs.GlobalWorkerOptions.workerPort = workerPort; }
}

export default function PdfPages({ fileRef, onFail }) {
  const boxRef = useRef(null);
  const [state, setState] = useState({ status: 'loading', pages: 0 }); // loading | drawing | done | error

  useEffect(() => {
    let alive = true;
    let task = null;
    const box = boxRef.current;
    (async () => {
      try {
        const { blob } = await fetchFileBlob(fileRef);
        const data = new Uint8Array(await blob.arrayBuffer());
        if (!alive) return;
        ensureWorker();
        // standard_fonts: for PDFs that name a basic font (Helvetica, Times…) without embedding it.
        // useSystemFonts off + disableFontFace: letters are drawn as shapes from the PDF's / bundled
        // font. With browser-loaded fonts the text came out badly spaced when the font did not apply.
        task = pdfjs.getDocument({ data, standardFontDataUrl: '/pdfjs/standard_fonts/', useSystemFonts: false, disableFontFace: true });
        const pdf = await task.promise;
        if (!alive) return;
        setState({ status: 'drawing', pages: pdf.numPages });
        const cssWidth = Math.max(200, box.clientWidth - 16);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          if (!alive) return;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = '100%';
          canvas.style.height = 'auto';
          canvas.style.display = 'block';
          canvas.style.background = '#ffffff';
          canvas.style.marginBottom = '8px';
          canvas.style.boxShadow = '0 1px 3px rgba(0,0,0,0.2)';
          box.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          page.cleanup();
        }
        if (alive) setState(s => ({ ...s, status: 'done' }));
      } catch (e) {
        if (!alive) return;
        console.error('[PdfPages]', e);
        setState({ status: 'error', pages: 0 });
        onFail?.(e);
      }
    })();
    return () => {
      alive = false;
      try { task?.destroy(); } catch { /* already gone */ }
      if (box) box.replaceChildren();
    };
  }, [fileRef]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="w-full h-full overflow-auto" style={{ touchAction: 'pan-x pan-y pinch-zoom' }}>
      {state.status === 'loading' && <p className="text-slate-500 text-center p-8">טוען את הקובץ…</p>}
      {state.status === 'error' && (
        <p className="text-red-600 font-bold text-center p-8">לא הצלחתי להציג את הקובץ כאן. אפשר להוריד אותו או לפתוח אותו בדפדפן מהתפריט ⋮ למעלה.</p>
      )}
      <div ref={boxRef} className="p-2" />
    </div>
  );
}
