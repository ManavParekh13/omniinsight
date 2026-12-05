import { useState, useRef, useEffect } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight } from "lucide-react";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import api from "../lib/api";

// Bundled with the app rather than loaded from a CDN, so the viewer has no third-party dependency.
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

// The file endpoint needs the Authorization header, which a plain URL handed to the viewer can't
// carry. So the PDF is fetched through the API client and passed to the viewer as an object URL.
function useAuthorizedPdf(docId) {
  const [state, setState] = useState({ url: null, error: null });

  useEffect(() => {
    let objectUrl = null;
    let cancelled = false;
    setState({ url: null, error: null });

    api
      .get(`/documents/${docId}/file`, { responseType: "blob" })
      .then((res) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(res.data);
        setState({ url: objectUrl, error: null });
      })
      .catch(() => !cancelled && setState({ url: null, error: "Couldn't load this PDF." }));

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId]);

  return state;
}

function useElementWidth(ref) {
  const [width, setWidth] = useState(null);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

// jumpTo: {page, at} — `at` changes on every click, so citing the same page twice still flashes.
export default function PdfPane({ docId, jumpTo }) {
  const { url, error } = useAuthorizedPdf(docId);
  const [numPages, setNumPages] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [flash, setFlash] = useState(false);
  const containerRef = useRef(null);
  const width = useElementWidth(containerRef);

  useEffect(() => {
    if (!jumpTo) return;
    const target = numPages ? Math.min(Math.max(1, jumpTo.page), numPages) : jumpTo.page;
    setPageNumber(target);
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 1200);
    return () => clearTimeout(t);
  }, [jumpTo, numPages]);

  const message = (text, tone = "text-ink/50") => <p className={`text-sm ${tone} font-sans mt-10`}>{text}</p>;

  return (
    <div className="flex flex-col h-full bg-ink/5">
      <div className="flex items-center justify-between px-4 py-2 bg-white border-b border-ink/10">
        <button
          onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
          disabled={pageNumber <= 1}
          className="p-1 disabled:opacity-30"
          aria-label="Previous page"
        >
          <ChevronLeft size={18} />
        </button>
        <span className="font-mono text-xs text-ink/60" aria-live="polite">
          Page {pageNumber} {numPages ? `of ${numPages}` : ""}
        </span>
        <button
          onClick={() => setPageNumber((p) => Math.min(numPages || p, p + 1))}
          disabled={pageNumber >= (numPages || 1)}
          className="p-1 disabled:opacity-30"
          aria-label="Next page"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      <div
        ref={containerRef}
        data-testid="pdf-scroll"
        className={`flex-1 overflow-auto flex justify-center p-6 transition-colors ${flash ? "bg-gold/10" : ""}`}
      >
        {error && message(error, "text-brick")}
        {!error && !url && message("Loading document…")}
        {url && (
          <Document
            file={url}
            onLoadSuccess={({ numPages }) => setNumPages(numPages)}
            loading={message("Loading document…")}
            error={message("Couldn't load this PDF.", "text-brick")}
          >
            <Page pageNumber={pageNumber} width={width ? Math.max(width - 48, 200) : 600} />
          </Document>
        )}
      </div>
    </div>
  );
}
