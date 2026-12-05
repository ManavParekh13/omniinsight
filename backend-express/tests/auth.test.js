const { app, request, registerUser } = require("./helpers");

function refreshCookie(res) {
  return (res.headers["set-cookie"] || []).find((c) => c.startsWith("refreshToken="));
}

describe("auth", () => {
  test("register returns an access token and sets an httpOnly refresh cookie", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "New@Test.dev", password: "password123", name: "N" });
    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.email).toBe("new@test.dev");
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(refreshCookie(res)).toMatch(/HttpOnly/);
  });

  // Regression (bug #4): a Secure cookie is dropped on plain-HTTP localhost, so outside
  // production the cookie must not be Secure.
  test("refresh cookie is not Secure outside production", async () => {
    const res = await request(app).post("/api/auth/register").send({ email: "c@test.dev", password: "password123" });
    expect(refreshCookie(res)).not.toMatch(/Secure/);
    expect(refreshCookie(res)).toMatch(/SameSite=Strict/);
    expect(refreshCookie(res)).toMatch(/Path=\/api\/auth/);
  });

  test("refresh cookie is Secure in production", async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const res = await request(app).post("/api/auth/register").send({ email: "p@test.dev", password: "password123" });
      expect(refreshCookie(res)).toMatch(/Secure/);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  test("rejects duplicate email and short password", async () => {
    await registerUser("dup@test.dev");
    const dup = await request(app).post("/api/auth/register").send({ email: "dup@test.dev", password: "password123" });
    expect(dup.status).toBe(409);
    const short = await request(app).post("/api/auth/register").send({ email: "s@test.dev", password: "short" });
    expect(short.status).toBe(400);
  });

  test("login succeeds with the right password and fails with the wrong one", async () => {
    await registerUser("login@test.dev");
    const ok = await request(app).post("/api/auth/login").send({ email: "LOGIN@test.dev", password: "password123" });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();

    const bad = await request(app).post("/api/auth/login").send({ email: "login@test.dev", password: "wrong-password" });
    expect(bad.status).toBe(401);
    const unknown = await request(app).post("/api/auth/login").send({ email: "nobody@test.dev", password: "password123" });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error).toBe(bad.body.error); // no user enumeration via different messages
  });

  test("refresh rotates the token; the old one is then rejected", async () => {
    const { agent } = await registerUser();
    const first = await agent.post("/api/auth/refresh");
    expect(first.status).toBe(200);
    expect(first.body.accessToken).toBeTruthy();
    expect(first.body.user.email).toBeTruthy();

    const oldCookie = refreshCookie(first); // the agent now holds the *new* token
    const second = await agent.post("/api/auth/refresh");
    expect(second.status).toBe(200);

    // Replaying the first rotated token must fail.
    const replay = await request(app).post("/api/auth/refresh").set("Cookie", oldCookie.split(";")[0]);
    expect(replay.status).toBe(401);
  });

  test("logout revokes the refresh token and clears the cookie", async () => {
    const { agent } = await registerUser();
    const out = await agent.post("/api/auth/logout");
    expect(out.status).toBe(200);
    expect(refreshCookie(out)).toMatch(/refreshToken=;/);
    const after = await agent.post("/api/auth/refresh");
    expect(after.status).toBe(401);
  });

  test("protected routes require a valid access token", async () => {
    expect((await request(app).get("/api/documents")).status).toBe(401);
    const bad = await request(app).get("/api/documents").set("Authorization", "Bearer not-a-token");
    expect(bad.status).toBe(401);
  });
});
