const request = require("supertest");
const { createApp } = require("../src/app");

// Rate limits are off here; rateLimit.test.js covers them with its own app.
const app = createApp({ rateLimits: false });

// A minimal valid PDF (header + trailer), enough for magic-byte and MIME checks.
const PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");

async function registerUser(email = `user${Math.random().toString(36).slice(2)}@test.dev`) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/register").send({ email, password: "password123", name: "Test" });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, token: res.body.accessToken, user: res.body.user, email };
}

function uploadPdf(token, { buffer = PDF_BYTES, filename = "report.pdf", contentType = "application/pdf" } = {}) {
  return request(app)
    .post("/api/documents/upload")
    .set("Authorization", `Bearer ${token}`)
    .attach("file", buffer, { filename, contentType });
}

module.exports = { app, request, registerUser, uploadPdf, PDF_BYTES };
