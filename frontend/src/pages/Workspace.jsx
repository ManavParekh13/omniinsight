import { useCallback, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import PdfPane from "../components/PdfPane";
import ChatDrawer from "../components/ChatDrawer";
import { useDocument } from "../hooks/useDocuments";

export default function Workspace() {
  const { docId } = useParams();
  const { data: doc, isError } = useDocument(docId);
  const [jumpTo, setJumpTo] = useState(null);
  const jumpToPage = useCallback((page) => setJumpTo({ page, at: Date.now() }), []);

  if (isError) {
    return (
      <div className="max-w-md mx-auto px-6 py-24 text-center">
        <p className="font-display text-xl text-ink">Document not found</p>
        <Link to="/" className="inline-block mt-4 text-sm font-sans text-indigo hover:underline">
          Back to your documents
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen">
      <header className="flex items-center gap-3 px-4 py-2 border-b border-ink/10 bg-white shrink-0">
        <Link to="/" className="p-1 text-ink/60 hover:text-ink" aria-label="Back to dashboard">
          <ArrowLeft size={18} />
        </Link>
        <h1 className="font-display text-sm font-semibold text-ink truncate">{doc?.filename || "Loading…"}</h1>
      </header>

      <div className="flex flex-1 min-h-0">
        <div className="w-[60%] min-h-0">
          <PdfPane docId={docId} jumpTo={jumpTo} />
        </div>
        <div className="w-[40%] min-h-0">
          <ChatDrawer docId={docId} onJumpToPage={jumpToPage} />
        </div>
      </div>
    </div>
  );
}
