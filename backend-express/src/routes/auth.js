const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken } = require("../utils/jwt");
const { REFRESH_COOKIE, setRefreshCookie, clearRefreshCookie } = require("../utils/cookies");
const { validateCredentials } = require("../utils/validation");
const asyncHandler = require("../utils/asyncHandler");
const aiService = require("../services/aiService");

const MAX_SESSIONS = 10;

// Compared against when the email doesn't exist, so a login for an unknown email takes as long as
// one with a wrong password (no account enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

function publicUser(user) {
  return { id: user._id, email: user.email, name: user.name };
}

// Issues a new session: access token in the body, refresh token in the httpOnly cookie.
async function startSession(res, user, status = 200) {
  const refreshToken = signRefreshToken(user._id.toString());
  user.refreshTokenHashes = [...user.refreshTokenHashes, hashToken(refreshToken)].slice(-MAX_SESSIONS);
  await user.save();
  aiService.warmUp();
  setRefreshCookie(res, refreshToken)
    .status(status)
    .json({ accessToken: signAccessToken(user._id.toString()), user: publicUser(user) });
}

module.exports = function authRouter({ authLimiter }) {
  const router = express.Router();

  // POST /api/auth/register
  router.post(
    "/register",
    authLimiter,
    asyncHandler(async (req, res) => {
      const problem = validateCredentials(req.body || {}, { isRegistration: true });
      if (problem) return res.status(400).json({ error: problem });

      const email = req.body.email.trim().toLowerCase();
      if (await User.exists({ email })) return res.status(409).json({ error: "Email already registered" });

      const passwordHash = await bcrypt.hash(req.body.password, 12);
      let user;
      try {
        user = await User.create({ email, passwordHash, name: req.body.name?.trim() || undefined });
      } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: "Email already registered" });
        throw err;
      }
      await startSession(res, user, 201);
    })
  );

  // POST /api/auth/login
  router.post(
    "/login",
    authLimiter,
    asyncHandler(async (req, res) => {
      const problem = validateCredentials(req.body || {}, { isRegistration: false });
      if (problem) return res.status(400).json({ error: problem });

      const user = await User.findOne({ email: req.body.email.trim().toLowerCase() });
      const valid = await bcrypt.compare(req.body.password, user ? user.passwordHash : DUMMY_HASH);
      if (!user || !valid) return res.status(401).json({ error: "Invalid email or password" });

      await startSession(res, user);
    })
  );

  // POST /api/auth/refresh — rotates the refresh token and returns a new access token plus the
  // user, so the frontend can restore a session on page load with this single call.
  router.post(
    "/refresh",
    asyncHandler(async (req, res) => {
      const token = req.cookies[REFRESH_COOKIE];
      if (!token) return res.status(401).json({ error: "No refresh token" });

      let payload;
      try {
        payload = verifyRefreshToken(token);
      } catch {
        clearRefreshCookie(res);
        return res.status(401).json({ error: "Invalid or expired refresh token" });
      }

      const user = await User.findById(payload.sub);
      const tokenHash = hashToken(token);
      if (!user) {
        clearRefreshCookie(res);
        return res.status(401).json({ error: "Invalid refresh token" });
      }
      if (!user.refreshTokenHashes.includes(tokenHash)) {
        // A correctly signed token that is no longer on file was already rotated or logged out.
        // Seeing it again suggests it was stolen, so every session of this user is revoked.
        user.refreshTokenHashes = [];
        await user.save();
        clearRefreshCookie(res);
        return res.status(401).json({ error: "Refresh token reused; please sign in again" });
      }

      user.refreshTokenHashes = user.refreshTokenHashes.filter((h) => h !== tokenHash);
      await startSession(res, user);
    })
  );

  // POST /api/auth/logout — revokes this device's refresh token.
  router.post(
    "/logout",
    asyncHandler(async (req, res) => {
      const token = req.cookies[REFRESH_COOKIE];
      if (token) {
        try {
          const payload = verifyRefreshToken(token);
          await User.updateOne({ _id: payload.sub }, { $pull: { refreshTokenHashes: hashToken(token) } });
        } catch {
          // An invalid or expired token is already useless; logging out still succeeds.
        }
      }
      clearRefreshCookie(res).json({ message: "Logged out" });
    })
  );

  return router;
};
