const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const { Readable } = require("stream");
const Document = require("../models/Document");
const Conversation = require("../models/Conversation");
const { requireAuth } = require("../middleware/auth");
const { requireInternalSecret } = require("../middleware/internalAuth");
const { getGridFsBucket } = require("../config/db");
const aiService = require("../services/aiService");
const asyncHandler = require("../utils/asyncHandler");

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

// Memory storage: the file is buffered briefly, then streamed straight into GridFS. Nothing touches
// local disk, which matters because free-tier hosts wipe local disk on every restart.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== "application/pdf") return cb(badRequest("Only PDF files are supported."));
    cb(null, true);
  },
});

// The MIME type and extension come from the client and prove nothing. A real PDF starts with
// "%PDF-" (the spec allows a little leading junk, so look in the first 1KB).
function looksLikePdf(buffer) {
  return buffer.subarray(0, 1024).includes("%PDF-");
}

// Multer decodes filenames as latin1; re-decode as UTF-8, drop path parts and cap the length.
function cleanFilename(name) {
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  const base = decoded.split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, "").trim();
  return (base || "document.pdf").slice(0, 200);
}

function writeToGridFs(buffer, filename, userId) {
  return new Promise((resolve, reject) => {
    const uploadStream = getGridFsBucket().openUploadStream(filename, {
      metadata: { userId, mimetype: "application/pdf" },
    });
    uploadStream.on("finish", () => resolve(uploadStream.id));
    uploadStream.on("error", reject);
    Readable.from(buffer).pipe(uploadStream);
  });
}

async function startProcessing(doc) {
  try {
    await aiService.startProcessing(doc._id.toString());
  } catch (err) {
    console.error(`Processing trigger failed for ${doc._id}:`, err.message);
    await Document.findByIdAndUpdate(doc._id, {
      status: "failed",
      errorMessage: "Could not start processing. The AI service may be waking up; try again shortly.",
    });
  }
}

module.exports = function documentsRouter({ uploadLimiter }) {
  const router = express.Router();

  // A malformed id can't match any document; answer 404 instead of letting Mongoose throw.
  router.param("id", (req, res, next, id) => {
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: "Document not found" });
    next();
  });

  const findOwned = (req) => Document.findOne({ _id: req.params.id, userId: req.userId });

  // POST /api/documents/upload
  router.post(
    "/upload",
    requireAuth,
    uploadLimiter,
    upload.single("file"),
    asyncHandler(async (req, res) => {
      if (!req.file) throw badRequest("No file uploaded.");
      if (req.file.size === 0) throw badRequest("The file is empty.");
      if (!looksLikePdf(req.file.buffer)) throw badRequest("This file is not a valid PDF.");

      const filename = cleanFilename(req.file.originalname);
      const gridFsFileId = await writeToGridFs(req.file.buffer, filename, req.userId);
      const doc = await Document.create({
        userId: req.userId,
        filename,
        gridFsFileId,
        sizeBytes: req.file.size,
        status: "parsing",
      });

      res.status(201).json({ documentId: doc._id, status: doc.status });

      // Fire-and-forget: the frontend polls for status, so the response doesn't wait for FastAPI.
      startProcessing(doc);
    })
  );

  // GET /api/documents — current user's documents (dashboard list + status polling)
  router.get(
    "/",
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await Document.find({ userId: req.userId }).sort({ createdAt: -1 }));
    })
  );

  // GET /api/documents/:id
  router.get(
    "/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      const doc = await findOwned(req);
      if (!doc) return res.status(404).json({ error: "Document not found" });
      res.json(doc);
    })
  );

  // GET /api/documents/:id/file — the raw PDF for the viewer
  router.get(
    "/:id/file",
    requireAuth,
    asyncHandler(async (req, res) => {
      const doc = await findOwned(req);
      if (!doc) return res.status(404).json({ error: "Document not found" });

      res.set("Content-Type", "application/pdf");
      res.set("Cache-Control", "private, no-store");
      getGridFsBucket()
        .openDownloadStream(doc.gridFsFileId)
        .on("error", (err) => {
          console.error(`GridFS read failed for ${doc._id}:`, err.message);
          if (!res.headersSent) res.status(500).json({ error: "Could not read file" });
          else res.end();
        })
        .pipe(res);
    })
  );

  // POST /api/documents/:id/retry — re-run processing for a failed document.
  router.post(
    "/:id/retry",
    requireAuth,
    asyncHandler(async (req, res) => {
      const doc = await findOwned(req);
      if (!doc) return res.status(404).json({ error: "Document not found" });
      if (doc.status !== "failed") return res.status(409).json({ error: "Only failed documents can be retried." });

      doc.status = "parsing";
      doc.errorMessage = undefined;
      doc.processingNote = undefined;
      await doc.save();
      res.status(202).json({ documentId: doc._id, status: doc.status });
      startProcessing(doc);
    })
  );

  // DELETE /api/documents/:id — removes the document, its file, its conversations and its chunks.
  router.delete(
    "/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      const doc = await findOwned(req);
      if (!doc) return res.status(404).json({ error: "Document not found" });

      // Chunks first: if the AI service can't be reached, nothing is deleted and the user can
      // retry, rather than ending up with orphaned vectors nobody can reach.
      try {
        await aiService.deleteChunks(doc._id.toString());
      } catch (err) {
        console.error(`Chunk deletion failed for ${doc._id}:`, err.message);
        return res.status(502).json({ error: "Could not delete the document's search data. Try again shortly." });
      }

      try {
        await getGridFsBucket().delete(doc.gridFsFileId);
      } catch (err) {
        if (!/FileNotFound|File not found/i.test(err.message)) throw err;
      }
      await Conversation.deleteMany({ docId: doc._id });
      await doc.deleteOne();
      res.status(204).end();
    })
  );

  // ─── Internal routes (FastAPI → Express only, never called by the frontend) ───

  // GET /api/documents/:id/file/internal — raw PDF bytes for the processing pipeline.
  // No user scoping (FastAPI has no user session); protected by the shared secret instead.
  router.get(
    "/:id/file/internal",
    requireInternalSecret,
    asyncHandler(async (req, res) => {
      const doc = await Document.findById(req.params.id);
      if (!doc) return res.status(404).json({ error: "Document not found" });

      res.set("Content-Type", "application/pdf");
      getGridFsBucket()
        .openDownloadStream(doc.gridFsFileId)
        .on("error", () => (res.headersSent ? res.end() : res.status(500).end()))
        .pipe(res);
    })
  );

  // PATCH /api/documents/:id/status/internal — FastAPI reports progress and results here.
  router.patch(
    "/:id/status/internal",
    requireInternalSecret,
    asyncHandler(async (req, res) => {
      const { status, pageCount, note, errorMessage } = req.body || {};

      const validStatuses = ["parsing", "embedding", "ready", "failed"];
      if (!validStatuses.includes(status)) return res.status(400).json({ error: `Invalid status: ${status}` });

      const set = { status };
      const unset = {};
      if (Number.isInteger(pageCount) && pageCount >= 0) set.pageCount = pageCount;
      if (status === "failed") set.errorMessage = String(errorMessage || "Processing failed.").slice(0, 300);
      else unset.errorMessage = "";
      if (note) set.processingNote = String(note).slice(0, 300);

      const doc = await Document.findByIdAndUpdate(req.params.id, { $set: set, $unset: unset }, { new: true });
      if (!doc) return res.status(404).json({ error: "Document not found" });
      res.json({ updated: true, status: doc.status });
    })
  );

  return router;
};
