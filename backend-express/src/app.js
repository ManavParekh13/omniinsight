const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const multer = require("multer");

const authRouter = require("./routes/auth");
const documentsRouter = require("./routes/documents");
const chatRouter = require("./routes/chat");
const { createRateLimiters } = require("./middleware/rateLimit");

// Builds the app without connecting to MongoDB or listening, so tests can import it.
// options.rateLimits: overrides for the limiters, or false to disable them.
function createApp({ rateLimits } = {}) {
  const app = express();
  const limiters = createRateLimiters(rateLimits);

  // Behind Render/Vercel the client IP is in X-Forwarded-For. Without this, every user would share
  // the proxy's IP and one busy user would rate-limit everyone. Set TRUST_PROXY to the hop count.
  if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: process.env.FRONTEND_URL, credentials: true }));
  app.use(express.json({ limit: "16kb" }));
  app.use(cookieParser());

  app.use("/api/auth", authRouter(limiters));
  app.use("/api/documents", documentsRouter(limiters));
  app.use("/api/chat", chatRouter(limiters));

  app.get("/health", (req, res) => res.json({ status: "ok" }));
  app.get("/api/health", (req, res) => res.json({ status: "ok" }));

  app.use((req, res) => res.status(404).json({ error: "Not found" }));

  // Central error handler. Client errors keep their message; server errors are logged here and the
  // client gets a generic message, never a stack trace or internal detail.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.expose || status < 500 ? err.message : "Internal server error";

    if (err instanceof multer.MulterError) {
      status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      message = err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 20MB)." : err.message;
    }
    if (err.type === "entity.too.large") message = "Request body is too large.";
    if (err.type === "entity.parse.failed") message = "Malformed JSON body.";

    if (status >= 500) console.error(`${req.method} ${req.path} failed:`, err.stack || err.message);
    if (res.headersSent) return res.end();
    res.status(status).json({ error: message });
  });

  return app;
}

module.exports = { createApp };
