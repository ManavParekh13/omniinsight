const express = require("express");
const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const Document = require("../models/Document");
const { requireAuth } = require("../middleware/auth");
const aiService = require("../services/aiService");
const asyncHandler = require("../utils/asyncHandler");
const { createLineSplitter } = require("../utils/ndjson");
const { validateQuestion } = require("../utils/validation");

const streamIdleMs = () => Number(process.env.STREAM_IDLE_MS) || 60000;

function sendEvent(res, event) {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

// History and queries are only for the document's owner; anyone else gets 404.
const requireOwnedDocument = asyncHandler(async (req, res, next) => {
  const doc = await Document.findOne({ _id: req.params.docId, userId: req.userId });
  if (!doc) return res.status(404).json({ error: "Document not found" });
  req.document = doc;
  next();
});

// POST /api/chat/:docId/query
// FastAPI streams newline-delimited JSON ({type: "sources" | "token" | "error", ...}); this relays
// each event to the browser as an SSE `data:` frame, ends with {type: "done"}, and saves the
// exchange if the answer completed.
async function relayQuery(req, res) {
  const { docId } = req.params;
  const problem = validateQuestion(req.body?.question);
  if (problem) return res.status(400).json({ error: problem });
  const question = req.body.question.trim();

  if (req.document.status !== "ready") {
    return res.status(409).json({ error: `Document is not ready yet (status: ${req.document.status})` });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  let fullAnswer = "";
  let sourceChunks = [];
  let failed = false;
  let finished = false;
  let idleTimer;

  // If the browser goes away, stop the upstream request too.
  const abort = new AbortController();
  res.on("close", () => {
    clearTimeout(idleTimer);
    if (!finished) abort.abort();
  });

  const splitter = createLineSplitter((line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      console.error("Dropping malformed event from AI service");
      return;
    }
    if (event.type === "token") fullAnswer += event.content;
    if (event.type === "sources") sourceChunks = event.chunks || [];
    if (event.type === "error") failed = true;
    sendEvent(res, event);
  });

  const fail = (message) => {
    failed = true;
    sendEvent(res, { type: "error", message });
    finish();
  };

  async function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(idleTimer);
    splitter.flush();
    // Only a complete answer is saved; a failed or empty one would just clutter the history.
    if (!failed && fullAnswer.trim()) {
      try {
        await Conversation.findOneAndUpdate(
          { userId: req.userId, docId },
          {
            $push: {
              messages: [
                { role: "user", content: question },
                { role: "assistant", content: fullAnswer, sourceChunks },
              ],
            },
          },
          { upsert: true }
        );
      } catch (err) {
        console.error("Saving conversation failed:", err.message);
      }
    }
    sendEvent(res, { type: "done" });
    res.end();
  }

  // The request timeout only covers waiting for the response to start. If the stream then stalls,
  // give up after STREAM_IDLE_MS of silence instead of leaving the user watching "…" forever.
  const idleMs = streamIdleMs();
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (finished) return;
      console.error("AI service stream went quiet; giving up");
      abort.abort();
      fail("The answer stalled. Try asking again.");
    }, idleMs);
  };

  try {
    const upstream = await aiService.streamQuery(docId, question, abort.signal);
    resetIdle();
    upstream.data.on("data", (chunk) => {
      resetIdle();
      splitter.push(chunk);
    });
    upstream.data.on("end", finish);
    upstream.data.on("error", (err) => {
      if (abort.signal.aborted) return;
      console.error("AI service stream error:", err.message);
      fail("Something went wrong generating the answer.");
    });
  } catch (err) {
    if (abort.signal.aborted) return;
    console.error("AI service request failed:", err.message);
    fail("Could not reach the AI service. It may be waking up; try again in a minute.");
  }
}

module.exports = function chatRouter({ queryLimiter }) {
  const router = express.Router();

  router.param("docId", (req, res, next, id) => {
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: "Document not found" });
    next();
  });

  router.post("/:docId/query", requireAuth, queryLimiter, requireOwnedDocument, asyncHandler(relayQuery));

  // GET /api/chat/:docId/history
  router.get(
    "/:docId/history",
    requireAuth,
    requireOwnedDocument,
    asyncHandler(async (req, res) => {
      const convo = await Conversation.findOne({ userId: req.userId, docId: req.params.docId });
      res.json(convo?.messages || []);
    })
  );

  // DELETE /api/chat/:docId/history — "new conversation": clears this user's history for the document.
  router.delete(
    "/:docId/history",
    requireAuth,
    requireOwnedDocument,
    asyncHandler(async (req, res) => {
      await Conversation.deleteOne({ userId: req.userId, docId: req.params.docId });
      res.status(204).end();
    })
  );

  return router;
};
