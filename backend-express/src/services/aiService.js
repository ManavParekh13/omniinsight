// All Express → FastAPI calls go through here so every one carries the shared secret.
const axios = require("axios");

// Generous timeouts: on free-tier hosting the AI service sleeps when idle and can take a minute or
// two to wake up. Uploads don't wait for /parse (it's fire-and-forget), so this costs users nothing.
const COLD_START_MS = 120000;

function client() {
  return axios.create({
    baseURL: process.env.FASTAPI_URL,
    headers: { "x-internal-secret": process.env.INTERNAL_API_SECRET },
  });
}

function startProcessing(documentId) {
  return client().post("/parse", { documentId }, { timeout: COLD_START_MS });
}

function streamQuery(documentId, question, signal) {
  return client().post("/query", { documentId, question }, { responseType: "stream", signal, timeout: COLD_START_MS });
}

function deleteChunks(documentId) {
  return client().delete(`/documents/${documentId}/chunks`, { timeout: COLD_START_MS });
}

// Called when someone signs in, so a sleeping AI service starts waking up while they're still on
// the dashboard rather than when they upload. Fire-and-forget, at most once every 5 minutes.
let lastWarmUp = 0;
function warmUp() {
  if (process.env.NODE_ENV === "test" || Date.now() - lastWarmUp < 5 * 60 * 1000) return;
  lastWarmUp = Date.now();
  client()
    .get("/health", { timeout: COLD_START_MS })
    .catch(() => {});
}

module.exports = { startProcessing, streamQuery, deleteChunks, warmUp };
