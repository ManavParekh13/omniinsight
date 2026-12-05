const crypto = require("crypto");

// Guards routes that only FastAPI should call — never exposed to the browser/frontend.
// Uses a shared secret rather than a user JWT because these calls happen on behalf of the
// system, not a logged-in user, and FastAPI has no user session to attach.
function digest(value) {
  return crypto.createHash("sha256").update(String(value)).digest();
}

function requireInternalSecret(req, res, next) {
  const expected = process.env.INTERNAL_API_SECRET;
  const provided = req.headers["x-internal-secret"];
  // Hashing both sides gives equal-length buffers, so timingSafeEqual can compare them in
  // constant time without leaking the secret's length.
  if (!expected || !provided || !crypto.timingSafeEqual(digest(provided), digest(expected))) {
    return res.status(401).json({ error: "Unauthorized internal request" });
  }
  next();
}

module.exports = { requireInternalSecret };
