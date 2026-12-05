import { useCallback, useState } from "react";
import { UploadCloud, FileText } from "lucide-react";
import api from "../lib/api";

const MAX_BYTES = 20 * 1024 * 1024;

export default function Uploader({ onUploaded }) {
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);

  const handleFile = useCallback(
    async (file) => {
      if (!file) return;
      // Quick checks for a friendlier message; the server checks the real file contents too.
      if (file.type !== "application/pdf") {
        setError("Only PDF files are supported right now.");
        return;
      }
      if (file.size === 0) {
        setError("That file is empty.");
        return;
      }
      if (file.size > MAX_BYTES) {
        setError("That file is larger than 20MB.");
        return;
      }
      setError(null);
      setUploading(true);
      const formData = new FormData();
      formData.append("file", file);
      try {
        const { data } = await api.post("/documents/upload", formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        onUploaded(data.documentId);
      } catch (err) {
        setError(err.response?.data?.error || "Upload failed — try again.");
      } finally {
        setUploading(false);
      }
    },
    [onUploaded]
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        handleFile(e.dataTransfer.files[0]);
      }}
      className={`border-2 border-dashed rounded-lg p-10 text-center transition-colors
        ${dragActive ? "border-indigo bg-indigo/5" : "border-ink/20 bg-white"}`}
    >
      {uploading ? (
        <div className="flex flex-col items-center gap-2 text-ink/70">
          <FileText className="animate-pulse" size={32} />
          <p className="font-sans text-sm">Uploading and starting analysis…</p>
        </div>
      ) : (
        <>
          <UploadCloud className="mx-auto mb-3 text-indigo" size={32} />
          <p className="font-display text-lg text-ink mb-1">Drop a document to begin</p>
          <p className="font-sans text-sm text-ink/60 mb-4">or</p>
          <label className="inline-block px-4 py-2 bg-ink text-paper rounded-md text-sm font-sans cursor-pointer hover:bg-ink/90 transition-colors">
            Choose a PDF
            <input
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => {
                handleFile(e.target.files[0]);
                e.target.value = ""; // allow choosing the same file again
              }}
            />
          </label>
        </>
      )}
      {error && <p className="mt-3 text-sm text-brick font-sans">{error}</p>}
    </div>
  );
}
