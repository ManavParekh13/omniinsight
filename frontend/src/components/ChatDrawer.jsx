import { useState, useRef, useEffect, useCallback } from "react";
import { Send, RotateCcw } from "lucide-react";
import CitationChip from "./CitationChip";
import api, { authFetch } from "../lib/api";
import { createSseParser } from "../lib/sse";
import { splitCitations } from "../lib/citations";

// One chip per retrieved page, in the order retrieval ranked them.
function uniquePages(sourceChunks = []) {
  return [...new Set(sourceChunks.map((c) => c.page))];
}

// Answer text with every inline citation like "(p. 4)" turned into a clickable chip.
function AnswerText({ text, onJump }) {
  return splitCitations(text).map((seg, i) =>
    seg.type === "text" ? (
      <span key={i}>{seg.value}</span>
    ) : (
      <span key={i} className="whitespace-nowrap">
        {seg.pages.map((page) => (
          <CitationChip key={page} page={page} onJump={onJump} />
        ))}
      </span>
    )
  );
}

export default function ChatDrawer({ docId, onJumpToPage }) {
  const [messages, setMessages] = useState([]); // {role, content, sourceChunks}
  const [historyState, setHistoryState] = useState("loading"); // loading | ready | error
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setHistoryState("loading");
    api
      .get(`/chat/${docId}/history`)
      .then(({ data }) => {
        if (cancelled) return;
        setMessages(data.map(({ role, content, sourceChunks }) => ({ role, content, sourceChunks })));
        setHistoryState("ready");
      })
      .catch(() => !cancelled && setHistoryState("error"));
    return () => {
      cancelled = true;
    };
  }, [docId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages]);

  // Replaces the last (assistant) message with an updated copy. State is never mutated in place:
  // React may call updaters twice in development, and mutation would then double every token.
  const updateLast = useCallback((fn) => {
    setMessages((prev) => [...prev.slice(0, -1), fn(prev[prev.length - 1])]);
  }, []);

  async function sendQuestion() {
    const question = input.trim();
    if (!question || streaming) return;

    setInput("");
    setMessages((prev) => [
      ...prev,
      { role: "user", content: question },
      { role: "assistant", content: "", sourceChunks: [] },
    ]);
    setStreaming(true);

    try {
      const res = await authFetch(`/chat/${docId}/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });

      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Couldn't reach the server. Try again.");
      }

      const parser = createSseParser((event) => {
        if (event.type === "token") updateLast((m) => ({ ...m, content: m.content + event.content }));
        if (event.type === "sources") updateLast((m) => ({ ...m, sourceChunks: event.chunks }));
        if (event.type === "error") updateLast((m) => ({ ...m, content: event.message, error: true }));
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
      parser.push(decoder.decode());
      parser.flush();
    } catch (err) {
      updateLast((m) => ({ ...m, content: err.message || "Something went wrong. Try again.", error: true }));
    } finally {
      setStreaming(false);
    }
  }

  async function newConversation() {
    if (streaming) return;
    try {
      await api.delete(`/chat/${docId}/history`);
      setMessages([]);
    } catch {
      // Keep the current messages if clearing failed.
    }
  }

  return (
    <div className="flex flex-col h-full bg-white border-l border-ink/10">
      <div className="px-4 py-3 border-b border-ink/10 flex items-center justify-between">
        <h2 className="font-display text-base font-semibold text-ink">Ask this document</h2>
        <button
          onClick={newConversation}
          disabled={streaming || messages.length === 0}
          className="flex items-center gap-1 text-xs font-sans text-ink/60 hover:text-indigo disabled:opacity-30"
        >
          <RotateCcw size={13} /> New conversation
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {historyState === "loading" && <p className="text-sm text-ink/50 font-sans">Loading conversation…</p>}
        {historyState === "error" && (
          <p className="text-sm text-brick font-sans">Couldn't load the earlier conversation.</p>
        )}
        {historyState !== "loading" && messages.length === 0 && (
          <p className="text-sm text-ink/50 font-sans italic">
            Try: "What are the key findings?" or "Summarize the methodology."
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : "text-left"}>
            <div
              data-role={m.role}
              className={`inline-block max-w-[90%] px-3 py-2 rounded-lg text-sm font-sans text-left whitespace-pre-wrap
                ${m.role === "user" ? "bg-indigo text-white" : "bg-paper text-ink border border-ink/10"}
                ${m.error ? "text-brick" : ""}`}
            >
              {m.role === "assistant" && !m.error ? (
                <AnswerText text={m.content} onJump={onJumpToPage} />
              ) : (
                m.content
              )}
              {!m.content && streaming && i === messages.length - 1 && "…"}
              {m.sourceChunks?.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-ink/10 pt-2">
                  <span className="text-xs text-ink/50 mr-1">Retrieved from</span>
                  {uniquePages(m.sourceChunks).map((page) => (
                    <CitationChip key={page} page={page} onJump={onJumpToPage} />
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <form
        className="p-3 border-t border-ink/10 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about this document…"
          aria-label="Question"
          maxLength={1000}
          className="flex-1 px-3 py-2 rounded-md border border-ink/15 text-sm font-sans focus:border-indigo outline-none"
          disabled={streaming}
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="px-3 py-2 bg-ink text-paper rounded-md disabled:opacity-40 hover:bg-ink/90 transition-colors"
          aria-label="Send question"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
