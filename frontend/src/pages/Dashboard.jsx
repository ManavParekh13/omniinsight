import { useState } from "react";
import { Link } from "react-router-dom";
import { FileText, Loader2, AlertCircle, CheckCircle2, Trash2, LogOut, RotateCcw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import Uploader from "../components/Uploader";
import { useDocuments } from "../hooks/useDocuments";
import { useAuth } from "../context/AuthContext";
import api from "../lib/api";

const STATUS_META = {
  uploading: { icon: Loader2, label: "Uploading", spin: true, color: "text-gold" },
  parsing: { icon: Loader2, label: "Parsing", spin: true, color: "text-gold" },
  embedding: { icon: Loader2, label: "Indexing", spin: true, color: "text-gold" },
  ready: { icon: CheckCircle2, label: "Ready", spin: false, color: "text-indigo" },
  failed: { icon: AlertCircle, label: "Failed", spin: false, color: "text-brick" },
};

function DocumentRow({ doc, onChanged }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const meta = STATUS_META[doc.status] || STATUS_META.parsing;
  const Icon = meta.icon;
  const ready = doc.status === "ready";

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/documents/${doc._id}/retry`);
      onChanged();
    } catch (err) {
      setError(err.response?.data?.error || "Retry failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/documents/${doc._id}`);
      onChanged();
    } catch (err) {
      setError(err.response?.data?.error || "Delete failed. Try again.");
      setBusy(false);
      setConfirming(false);
    }
  }

  const name = <span className="font-sans text-sm text-ink truncate">{doc.filename}</span>;

  return (
    <li className="bg-white border border-ink/10 rounded-md">
      <div className="flex items-center gap-3 px-4 py-3">
        <FileText size={18} className="text-ink/40 shrink-0" />
        {ready ? (
          <Link to={`/documents/${doc._id}`} className="flex-1 min-w-0 truncate hover:text-indigo hover:underline">
            {name}
          </Link>
        ) : (
          <div className="flex-1 min-w-0 truncate opacity-80">{name}</div>
        )}
        <span className={`flex items-center gap-1.5 text-xs font-sans ${meta.color}`}>
          <Icon size={14} className={meta.spin ? "animate-spin" : ""} />
          {meta.label}
        </span>

        {doc.status === "failed" && !confirming && (
          <button
            onClick={retry}
            disabled={busy}
            className="flex items-center gap-1 text-xs font-sans text-indigo hover:underline disabled:opacity-50"
          >
            <RotateCcw size={13} /> {busy ? "Retrying…" : "Retry"}
          </button>
        )}

        {confirming ? (
          <span className="flex items-center gap-2 text-xs font-sans">
            <span className="text-ink/60">Delete?</span>
            <button onClick={remove} disabled={busy} className="text-brick font-medium hover:underline">
              {busy ? "Deleting…" : "Delete"}
            </button>
            <button onClick={() => setConfirming(false)} disabled={busy} className="text-ink/60 hover:underline">
              Cancel
            </button>
          </span>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            className="p-1 text-ink/40 hover:text-brick"
            aria-label={`Delete ${doc.filename}`}
            title="Delete"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>

      {(doc.status === "failed" && doc.errorMessage) || doc.processingNote || error ? (
        <div className="px-4 pb-3 -mt-1 pl-11 text-xs font-sans space-y-0.5">
          {doc.status === "failed" && doc.errorMessage && <p className="text-brick">{doc.errorMessage}</p>}
          {doc.processingNote && doc.status !== "failed" && <p className="text-ink/50">{doc.processingNote}</p>}
          {error && <p className="text-brick">{error}</p>}
        </div>
      ) : null}
    </li>
  );
}

export default function Dashboard() {
  const { data: documents = [], isLoading, isError } = useDocuments();
  const queryClient = useQueryClient();
  const { user, signOut } = useAuth();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["documents"] });

  return (
    <div className="max-w-3xl mx-auto px-6 py-12">
      <header className="mb-10 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-ink">OmniInsight</h1>
          <p className="font-sans text-ink/60 mt-1">
            Upload a report. Ask it anything. Every answer points back to the page.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0 pt-2">
          <span className="text-xs font-sans text-ink/50 truncate max-w-[12rem]">{user?.email}</span>
          <button
            onClick={signOut}
            className="flex items-center gap-1 text-xs font-sans text-ink/60 hover:text-indigo"
          >
            <LogOut size={13} /> Sign out
          </button>
        </div>
      </header>

      <Uploader onUploaded={refresh} />

      <section className="mt-10">
        <h2 className="font-sans text-sm font-medium uppercase tracking-wide text-ink/50 mb-3">Your documents</h2>

        {isLoading && <p className="text-sm text-ink/50 font-sans">Loading…</p>}
        {isError && <p className="text-sm text-brick font-sans">Couldn't load your documents.</p>}

        {!isLoading && !isError && documents.length === 0 && (
          <p className="text-sm text-ink/50 font-sans italic">Nothing uploaded yet — this is where your shelf fills in.</p>
        )}

        <ul className="space-y-2">
          {documents.map((doc) => (
            <DocumentRow key={doc._id} doc={doc} onChanged={refresh} />
          ))}
        </ul>
      </section>
    </div>
  );
}
