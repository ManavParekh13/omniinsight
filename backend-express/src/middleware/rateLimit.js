const rateLimit = require("express-rate-limit");

const passThrough = (req, res, next) => next();

function limiter({ windowMs, max, message }) {
  return rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error: message } });
}

const intFromEnv = (name, fallback) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Built per app instance (not at import time), so each app — and each test — gets its own counters.
// Pass `false` to disable them (used by tests that aren't about rate limiting).
function createRateLimiters(overrides = {}) {
  if (overrides === false) return { authLimiter: passThrough, queryLimiter: passThrough, uploadLimiter: passThrough };
  const cfg = {
    // Login/register: slows down password guessing.
    auth: { windowMs: 15 * 60 * 1000, max: intFromEnv("RATE_LIMIT_AUTH_MAX", 20) },
    // Questions trigger LLM calls.
    query: { windowMs: 60 * 1000, max: intFromEnv("RATE_LIMIT_QUERY_MAX", 15) },
    // Uploads trigger parsing and embedding.
    upload: { windowMs: 10 * 60 * 1000, max: intFromEnv("RATE_LIMIT_UPLOAD_MAX", 10) },
    ...overrides,
  };
  return {
    authLimiter: limiter({ ...cfg.auth, message: "Too many sign-in attempts. Try again in a few minutes." }),
    queryLimiter: limiter({ ...cfg.query, message: "Too many questions. Please wait a minute." }),
    uploadLimiter: limiter({ ...cfg.upload, message: "Too many uploads. Please try again shortly." }),
  };
}

module.exports = { createRateLimiters };
