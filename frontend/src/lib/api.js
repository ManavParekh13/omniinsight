import axios from "axios";

// "/api" by default: in development Vite proxies it to Express, and in production the host
// (Vercel) rewrites it to the API. Same origin in both cases, so the refresh cookie just works.
export const API_URL = import.meta.env.VITE_API_URL || "/api";

const api = axios.create({ baseURL: API_URL, withCredentials: true });

// The access token lives in memory only (never localStorage), so a page reload loses it; the
// session is restored from the httpOnly refresh cookie by refreshSession().
let accessToken = null;
export function setAccessToken(token) {
  accessToken = token;
}

// Called when a refresh fails mid-session, so the auth state can drop to signed-out (and the route
// guard redirects to /login) without a full page reload.
let onSessionExpired = () => {};
export function setSessionExpiredHandler(fn) {
  onSessionExpired = fn;
}

// The refresh token rotates on every use, so two refreshes in flight at once would make the second
// one present an already-used token and get rejected. All callers share one in-flight request.
let refreshPromise = null;
export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${API_URL}/auth/refresh`, null, { withCredentials: true })
      .then(({ data }) => {
        setAccessToken(data.accessToken);
        return data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

// On a 401 (expired access token), refresh once and retry the original request once.
api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const isAuthCall = original?.url?.startsWith("/auth/");
    if (error.response?.status === 401 && original && !original._retry && !isAuthCall) {
      original._retry = true;
      try {
        await refreshSession();
      } catch {
        setAccessToken(null);
        onSessionExpired();
        return Promise.reject(error);
      }
      original.headers.Authorization = `Bearer ${accessToken}`;
      return api(original);
    }
    return Promise.reject(error);
  }
);

// fetch() with the same auth and refresh-once behaviour, for the chat stream: only fetch exposes
// the response body as a ReadableStream in the browser.
export async function authFetch(path, options = {}) {
  const send = () =>
    fetch(`${API_URL}${path}`, {
      ...options,
      credentials: "include",
      headers: { ...options.headers, Authorization: `Bearer ${accessToken || ""}` },
    });

  let res = await send();
  if (res.status === 401) {
    try {
      await refreshSession();
    } catch {
      setAccessToken(null);
      onSessionExpired();
      return res;
    }
    res = await send();
  }
  return res;
}

export default api;
