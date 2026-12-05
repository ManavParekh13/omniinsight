// Refresh-token cookie settings.
//
// `secure` is on in production only: browsers drop Secure cookies set over plain HTTP, which broke
// login on http://localhost in some browsers. `sameSite` defaults to "strict", which works because
// the production frontend proxies /api to Express (same origin). If the frontend and API ever sit on
// different sites, set COOKIE_SAMESITE=none (which forces secure).
const REFRESH_COOKIE = "refreshToken";
const REFRESH_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

function refreshCookieOptions() {
  const sameSite = (process.env.COOKIE_SAMESITE || "strict").toLowerCase();
  const secure = sameSite === "none" || process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: "/api/auth", // only sent to the auth endpoints that need it
  };
}

function setRefreshCookie(res, token) {
  return res.cookie(REFRESH_COOKIE, token, { ...refreshCookieOptions(), maxAge: REFRESH_MAX_AGE_MS });
}

function clearRefreshCookie(res) {
  return res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
}

module.exports = { REFRESH_COOKIE, refreshCookieOptions, setRefreshCookie, clearRefreshCookie };
