jest.mock("../src/services/aiService");
const mongoose = require("mongoose");
const aiService = require("../src/services/aiService");
const Document = require("../src/models/Document");
const Conversation = require("../src/models/Conversation");
const { app, request, registerUser, uploadPdf, PDF_BYTES } = require("./helpers");

beforeEach(() => {
  aiService.startProcessing.mockResolvedValue({ data: { accepted: true } });
  aiService.deleteChunks.mockResolvedValue({ data: { deleted: 3 } });
});

async function gridFsCount() {
  return mongoose.connection.db.collection("pdfs.files").countDocuments();
}

describe("upload", () => {
  test("stores the PDF, creates a parsing document and starts processing", async () => {
    const { token } = await registerUser();
    const res = await uploadPdf(token);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("parsing");
    expect(aiService.startProcessing).toHaveBeenCalledWith(res.body.documentId);
    expect(await gridFsCount()).toBe(1);
  });

  test("marks the document failed if the AI service can't be reached", async () => {
    aiService.startProcessing.mockRejectedValue(new Error("ECONNREFUSED"));
    const { token } = await registerUser();
    const res = await uploadPdf(token);
    await new Promise((r) => setTimeout(r, 50));
    const doc = await Document.findById(res.body.documentId);
    expect(doc.status).toBe("failed");
    expect(doc.errorMessage).toMatch(/Could not start processing/);
  });

  test("rejects a non-PDF content type with 400", async () => {
    const { token } = await registerUser();
    const res = await uploadPdf(token, { buffer: Buffer.from("hello"), filename: "a.txt", contentType: "text/plain" });
    expect(res.status).toBe(400);
    expect(await gridFsCount()).toBe(0);
  });

  test("rejects a file that claims to be a PDF but isn't (magic bytes)", async () => {
    const { token } = await registerUser();
    const res = await uploadPdf(token, { buffer: Buffer.from("just text, not a pdf at all") });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not a valid PDF/i);
  });

  test("rejects an empty file", async () => {
    const { token } = await registerUser();
    const res = await uploadPdf(token, { buffer: Buffer.alloc(0) });
    expect(res.status).toBe(400);
  });

  test("rejects a file over 20MB with 413", async () => {
    const { token } = await registerUser();
    const big = Buffer.concat([PDF_BYTES, Buffer.alloc(20 * 1024 * 1024 + 1)]);
    const res = await uploadPdf(token, { buffer: big });
    expect(res.status).toBe(413);
    expect(await gridFsCount()).toBe(0);
  });
});

describe("ownership", () => {
  test("user B can't see, download, query, read history of, or delete user A's document", async () => {
    const a = await registerUser();
    const b = await registerUser();
    const { documentId } = (await uploadPdf(a.token)).body;
    await Document.findByIdAndUpdate(documentId, { status: "ready" });

    const asB = (req) => req.set("Authorization", `Bearer ${b.token}`);
    expect((await asB(request(app).get(`/api/documents/${documentId}`))).status).toBe(404);
    expect((await asB(request(app).get(`/api/documents/${documentId}/file`))).status).toBe(404);
    expect((await asB(request(app).delete(`/api/documents/${documentId}`))).status).toBe(404);
    expect((await asB(request(app).post(`/api/chat/${documentId}/query`).send({ question: "hi" }))).status).toBe(404);
    expect((await asB(request(app).get(`/api/documents/${documentId}/retry`))).status).toBe(404);
    expect((await asB(request(app).post(`/api/documents/${documentId}/retry`))).status).toBe(404);

    const list = await asB(request(app).get("/api/documents"));
    expect(list.body).toEqual([]);

    // Still there for its owner.
    const own = await request(app).get(`/api/documents/${documentId}`).set("Authorization", `Bearer ${a.token}`);
    expect(own.status).toBe(200);
  });

  test("history is per user: B sees nothing and B's clear doesn't touch A's history", async () => {
    const a = await registerUser();
    const b = await registerUser();
    const { documentId } = (await uploadPdf(a.token)).body;
    await Conversation.create({
      userId: a.user.id,
      docId: documentId,
      messages: [{ role: "user", content: "q" }, { role: "assistant", content: "a" }],
    });

    const bHistory = await request(app).get(`/api/chat/${documentId}/history`).set("Authorization", `Bearer ${b.token}`);
    expect(bHistory.status).toBe(404);
    const bClear = await request(app).delete(`/api/chat/${documentId}/history`).set("Authorization", `Bearer ${b.token}`);
    expect(bClear.status).toBe(404);
    expect(await Conversation.countDocuments({ docId: documentId })).toBe(1);
  });

  test("the file endpoint streams the PDF to its owner", async () => {
    const { token } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;
    const res = await request(app)
      .get(`/api/documents/${documentId}/file`)
      .set("Authorization", `Bearer ${token}`)
      .buffer(true)
      .parse((r, cb) => {
        const parts = [];
        r.on("data", (c) => parts.push(c));
        r.on("end", () => cb(null, Buffer.concat(parts)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    expect(Buffer.compare(res.body, PDF_BYTES)).toBe(0);
  });

  test("malformed ids return 404, not 500", async () => {
    const { token } = await registerUser();
    const res = await request(app).get("/api/documents/not-an-id").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });
});

// Regression (bug #5): documents could not be deleted.
describe("delete", () => {
  test("removes the record, the file, its conversations and its chunks", async () => {
    const { token, user } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;
    await Conversation.create({ userId: user.id, docId: documentId, messages: [{ role: "user", content: "q" }] });

    const res = await request(app).delete(`/api/documents/${documentId}`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(204);
    expect(aiService.deleteChunks).toHaveBeenCalledWith(documentId);
    expect(await Document.findById(documentId)).toBeNull();
    expect(await Conversation.countDocuments({ docId: documentId })).toBe(0);
    expect(await gridFsCount()).toBe(0);
  });

  test("keeps everything if chunk deletion fails, so the user can retry", async () => {
    aiService.deleteChunks.mockRejectedValue(new Error("down"));
    const { token } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;

    const res = await request(app).delete(`/api/documents/${documentId}`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(502);
    expect(await Document.findById(documentId)).not.toBeNull();
    expect(await gridFsCount()).toBe(1);
  });
});

describe("retry", () => {
  test("a failed document can be retried by its owner", async () => {
    const { token } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;
    await Document.findByIdAndUpdate(documentId, { status: "failed", errorMessage: "boom" });
    aiService.startProcessing.mockClear();

    const res = await request(app).post(`/api/documents/${documentId}/retry`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(202);
    const doc = await Document.findById(documentId);
    expect(doc.status).toBe("parsing");
    expect(doc.errorMessage).toBeUndefined();
    expect(aiService.startProcessing).toHaveBeenCalledWith(documentId);
  });

  test("a ready document can't be retried", async () => {
    const { token } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;
    await Document.findByIdAndUpdate(documentId, { status: "ready" });
    const res = await request(app).post(`/api/documents/${documentId}/retry`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
  });
});

describe("stuck processing sweep", () => {
  test("documents stuck in parsing past the timeout are marked failed", async () => {
    const { sweepStuckDocuments } = require("../src/services/stuckSweep");
    const { token } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;
    const fresh = (await uploadPdf(token)).body.documentId;
    await Document.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(documentId) },
      { $set: { updatedAt: new Date(Date.now() - 60 * 60 * 1000) } }
    );

    const swept = await sweepStuckDocuments(15 * 60 * 1000);
    expect(swept).toBe(1);
    expect((await Document.findById(documentId)).status).toBe("failed");
    expect((await Document.findById(documentId)).errorMessage).toMatch(/took too long/);
    expect((await Document.findById(fresh)).status).toBe("parsing");
  });
});

describe("internal routes", () => {
  test("require the shared secret", async () => {
    const { token } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;

    const none = await request(app).get(`/api/documents/${documentId}/file/internal`);
    expect(none.status).toBe(401);
    const wrong = await request(app)
      .patch(`/api/documents/${documentId}/status/internal`)
      .set("x-internal-secret", "nope")
      .send({ status: "ready" });
    expect(wrong.status).toBe(401);

    const ok = await request(app)
      .patch(`/api/documents/${documentId}/status/internal`)
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ status: "ready", pageCount: 5 });
    expect(ok.status).toBe(200);
    expect((await Document.findById(documentId)).pageCount).toBe(5);
  });

  test("a ready report clears an earlier error message", async () => {
    const { token } = await registerUser();
    const { documentId } = (await uploadPdf(token)).body;
    await Document.findByIdAndUpdate(documentId, { status: "failed", errorMessage: "old" });
    await request(app)
      .patch(`/api/documents/${documentId}/status/internal`)
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ status: "ready", pageCount: 2 });
    expect((await Document.findById(documentId)).errorMessage).toBeUndefined();
  });
});
