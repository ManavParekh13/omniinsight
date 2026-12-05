jest.mock("../src/services/aiService");
const { PassThrough } = require("stream");
const aiService = require("../src/services/aiService");
const Document = require("../src/models/Document");
const Conversation = require("../src/models/Conversation");
const { createLineSplitter } = require("../src/utils/ndjson");
const { app, request, registerUser, uploadPdf } = require("./helpers");

beforeEach(() => {
  aiService.startProcessing.mockResolvedValue({ data: {} });
});

// Feeds the given raw chunks to the proxy exactly as split, like a real network would.
function mockUpstream(chunks) {
  aiService.streamQuery.mockImplementation(async () => {
    const stream = new PassThrough();
    setImmediate(async () => {
      for (const c of chunks) {
        stream.write(c);
        await new Promise((r) => setTimeout(r, 5));
      }
      stream.end();
    });
    return { data: stream };
  });
}

function parseSse(text) {
  return text
    .split("\n\n")
    .filter((f) => f.startsWith("data: "))
    .map((f) => JSON.parse(f.slice(6)));
}

async function readyDocument() {
  const user = await registerUser();
  const { documentId } = (await uploadPdf(user.token)).body;
  await Document.findByIdAndUpdate(documentId, { status: "ready" });
  return { ...user, documentId };
}

function ask(token, documentId, question = "What is the budget?") {
  return request(app)
    .post(`/api/chat/${documentId}/query`)
    .set("Authorization", `Bearer ${token}`)
    .send({ question })
    .buffer(true)
    .parse((res, cb) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => cb(null, body));
    });
}

describe("ndjson line splitter", () => {
  test("reassembles lines split across chunks, including a split multi-byte character", () => {
    const lines = [];
    const splitter = createLineSplitter((l) => lines.push(l));
    const euro = Buffer.from("€"); // 3 bytes
    splitter.push(Buffer.from('{"a":1}\n{"b":"x'));
    splitter.push(Buffer.concat([euro.subarray(0, 1)]));
    splitter.push(Buffer.concat([euro.subarray(1), Buffer.from('"}\n{"c":')]));
    splitter.push(Buffer.from("3}"));
    splitter.flush();
    expect(lines.map((l) => JSON.parse(l))).toEqual([{ a: 1 }, { b: "x€" }, { c: 3 }]);
  });
});

describe("chat query stream", () => {
  // Regression (bug #7): events split across network chunks used to be dropped.
  test("relays every event even when lines are split across chunks", async () => {
    const { token, documentId } = await readyDocument();
    const sources = JSON.stringify({ type: "sources", chunks: [{ page: 4, text: "Budget", score: 0.9 }] });
    const t1 = JSON.stringify({ type: "token", content: "The budget was " });
    const t2 = JSON.stringify({ type: "token", content: "$1.84 million (p. 4)." });
    const raw = `${sources}\n${t1}\n${t2}\n`;
    // Split mid-line in three places, and leave the last line without a trailing newline.
    mockUpstream([raw.slice(0, 20), raw.slice(20, 90), raw.slice(90, raw.length - 10), raw.slice(raw.length - 10, -1)]);

    const res = await ask(token, documentId);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);

    const events = parseSse(res.body);
    expect(events.map((e) => e.type)).toEqual(["sources", "token", "token", "done"]);
    expect(events[1].content + events[2].content).toBe("The budget was $1.84 million (p. 4).");
  });

  // Regression (bug #6): the saved exchange is what the history endpoint returns.
  test("saves the exchange, which history then returns; clearing empties it", async () => {
    const { token, documentId } = await readyDocument();
    mockUpstream([
      JSON.stringify({ type: "sources", chunks: [{ page: 2, text: "Members", score: 0.8 }] }) + "\n",
      JSON.stringify({ type: "token", content: "12,480 (p. 2)." }) + "\n",
    ]);
    await ask(token, documentId, "How many members?");

    const history = await request(app).get(`/api/chat/${documentId}/history`).set("Authorization", `Bearer ${token}`);
    expect(history.body).toHaveLength(2);
    expect(history.body[0]).toMatchObject({ role: "user", content: "How many members?" });
    expect(history.body[1]).toMatchObject({ role: "assistant", content: "12,480 (p. 2)." });
    expect(history.body[1].sourceChunks[0].page).toBe(2);

    const cleared = await request(app).delete(`/api/chat/${documentId}/history`).set("Authorization", `Bearer ${token}`);
    expect(cleared.status).toBe(204);
    const after = await request(app).get(`/api/chat/${documentId}/history`).set("Authorization", `Bearer ${token}`);
    expect(after.body).toEqual([]);
  });

  test("does not save a failed answer and reports a friendly error", async () => {
    const { token, documentId } = await readyDocument();
    mockUpstream([JSON.stringify({ type: "error", message: "The AI model is busy right now." }) + "\n"]);
    const res = await ask(token, documentId);
    const events = parseSse(res.body);
    expect(events[0]).toEqual({ type: "error", message: "The AI model is busy right now." });
    expect(await Conversation.countDocuments({})).toBe(0);
  });

  test("reports an unreachable AI service as an error event", async () => {
    const { token, documentId } = await readyDocument();
    aiService.streamQuery.mockRejectedValue(new Error("ECONNREFUSED"));
    const res = await ask(token, documentId);
    const events = parseSse(res.body);
    expect(events[0].type).toBe("error");
    expect(events[0].message).toMatch(/Could not reach the AI service/);
  });

  test("gives up with an error if the upstream stream stalls", async () => {
    process.env.STREAM_IDLE_MS = "200";
    try {
      const { token, documentId } = await readyDocument();
      aiService.streamQuery.mockImplementation(async () => {
        const stream = new PassThrough();
        stream.write(JSON.stringify({ type: "sources", chunks: [] }) + "\n"); // then silence
        return { data: stream };
      });
      const res = await ask(token, documentId);
      const events = parseSse(res.body);
      expect(events.map((e) => e.type)).toEqual(["sources", "error", "done"]);
      expect(events[1].message).toMatch(/stalled/);
    } finally {
      delete process.env.STREAM_IDLE_MS;
    }
  });

  test("validates the question and the document state", async () => {
    const { token, documentId } = await readyDocument();
    const empty = await request(app)
      .post(`/api/chat/${documentId}/query`)
      .set("Authorization", `Bearer ${token}`)
      .send({ question: "   " });
    expect(empty.status).toBe(400);

    const long = await request(app)
      .post(`/api/chat/${documentId}/query`)
      .set("Authorization", `Bearer ${token}`)
      .send({ question: "x".repeat(1001) });
    expect(long.status).toBe(400);

    await Document.findByIdAndUpdate(documentId, { status: "parsing" });
    const notReady = await request(app)
      .post(`/api/chat/${documentId}/query`)
      .set("Authorization", `Bearer ${token}`)
      .send({ question: "hi" });
    expect(notReady.status).toBe(409);
  });
});
