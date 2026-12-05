jest.mock("../src/services/aiService");
const request = require("supertest");
const aiService = require("../src/services/aiService");
const { createApp } = require("../src/app");
const { PDF_BYTES } = require("./helpers");

const minute = 60 * 1000;

describe("rate limiting", () => {
  test("login is limited per IP", async () => {
    const app = createApp({ rateLimits: { auth: { windowMs: minute, max: 3 } } });
    const attempt = () => request(app).post("/api/auth/login").send({ email: "x@test.dev", password: "wrong-pass" });
    for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Too many sign-in attempts/);
  });

  test("questions are limited per IP", async () => {
    const app = createApp({ rateLimits: { query: { windowMs: minute, max: 2 } } });
    const { body } = await request(app).post("/api/auth/register").send({ email: "q@test.dev", password: "password123" });
    const ask = () =>
      request(app)
        .post("/api/chat/64b000000000000000000000/query")
        .set("Authorization", `Bearer ${body.accessToken}`)
        .send({ question: "hi" });
    expect((await ask()).status).toBe(404);
    expect((await ask()).status).toBe(404);
    expect((await ask()).status).toBe(429);
  });

  test("uploads are limited per IP", async () => {
    aiService.startProcessing.mockResolvedValue({ data: {} });
    const app = createApp({ rateLimits: { upload: { windowMs: minute, max: 1 } } });
    const { body } = await request(app).post("/api/auth/register").send({ email: "u@test.dev", password: "password123" });
    const send = () =>
      request(app)
        .post("/api/documents/upload")
        .set("Authorization", `Bearer ${body.accessToken}`)
        .attach("file", PDF_BYTES, { filename: "a.pdf", contentType: "application/pdf" });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(429);
  });
});

describe("request hardening", () => {
  const app = createApp({ rateLimits: false });

  test("oversized JSON bodies are rejected with 413", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "a@test.dev", password: "x".repeat(20000) });
    expect(res.status).toBe(413);
  });

  test("malformed JSON gets a 400 without internals", async () => {
    const res = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Malformed JSON body." });
  });

  test("unknown routes return JSON 404", async () => {
    const res = await request(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Not found");
  });

  test("server errors don't leak details", async () => {
    const Document = require("../src/models/Document");
    const spy = jest.spyOn(Document, "find").mockImplementation(() => {
      throw new Error("secret internal detail");
    });
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const { body } = await request(app).post("/api/auth/register").send({ email: "e@test.dev", password: "password123" });
    const res = await request(app).get("/api/documents").set("Authorization", `Bearer ${body.accessToken}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Internal server error" });
    spy.mockRestore();
    errSpy.mockRestore();
  });

  test("security headers are set", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
