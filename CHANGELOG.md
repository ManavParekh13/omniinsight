# Changelog

## Deployed

- **Live** at https://omniinsight-amber.vercel.app: frontend on Vercel, API and AI service on Render's free tier, MongoDB Atlas M0.
- **Browser smoke test passes on the live site,** 7 of 7 steps: register, upload, ready, PDF renders, streamed answer with citations, citation jump, reload keeps the session. Answers stream through the Vercel rewrite in pieces rather than arriving all at once.
- **Added a README GIF and screenshots** captured from the live site with the real model. `e2e/capture.mjs` now waits for "Ready" and for the answer to finish before taking screenshots.

## Testing with the real model

- **Groq retired `llama-3.1-8b-instant`,** and no Llama chat model is offered any more. The default is now `openai/gpt-oss-20b`. It's an open-weight model; on the sample document it answers correctly, refuses off-topic questions, and quotes injected "ignore previous instructions" text as data rather than obeying it. `GROQ_MODEL` still selects the model.
- **The first question after "Ready" was refused.** Atlas Search indexes new chunks asynchronously, so a search right after the insert returned nothing. FastAPI now reports `ready` only once a vector search finds the document's last chunk (up to 60 seconds). Regression test: `tests/test_vector_store.py`.
- **`/health` reported a stale "degraded" on a freshly started machine.** "Never checked" was stored as 0, and the clock it's compared with counts from boot, so for the first minute after boot it served the startup result instead of checking. First seen on a fresh CI runner. Regression test in `tests/test_query.py`.
- **Some answers were cut off or empty on the live site.** gpt-oss reasons before it answers, and those hidden tokens count against the token limit: at the default effort it used 698 of 700 tokens and returned nothing. Reasoning effort is now `low` (7–90 reasoning tokens in testing) and the limit is 1,500 (`GROQ_REASONING_EFFORT`, `GROQ_MAX_TOKENS`). An empty answer now shows an error instead of a blank reply. Regression test in `tests/test_llm.py`.
- **Answers came back as Markdown** (`**bold**`), which the chat panel shows as plain text. The system prompt now asks for plain text with "- " lists.

## Phase F: presentation

- **Rewrote the README.** It now covers architecture, setup in order (including the Atlas index), tests, deployment, the demo script and known limitations.
- **Added a sample PDF and the script that generates it** (`samples/`).
- **Added `e2e/`:** a Playwright smoke test of the whole flow, plus a script that captures README screenshots and the GIF.
- **Removed dead code:** the unused `getAccessToken` and `EXPRESS_CALLBACK_URL`, and the unused `document_status` collection.
- **Added an MIT LICENSE.**

## Phase E: deployment

- **Added `render.yaml`** (Express web service plus the FastAPI Docker service) and `frontend/vercel.json`. The Vercel file rewrites `/api` so the app is same-origin and sets security headers including a CSP; `vite preview` serves the same headers locally.
- **Replaced sentence-transformers + PyTorch with fastembed (ONNX Runtime).** It runs the same `all-MiniLM-L6-v2` model and produces identical vectors. Measured under a 512MB limit, the PyTorch stack was killed for running out of memory on a 150-page PDF; the ONNX stack idles at 212 MiB and peaks at 444 MiB. The image went from 2.5GB to 0.98GB.
- **Baked the embedding model into the image and loaded it at startup,** so a cold start doesn't download it again.
- **Handled free-tier cold starts:**
  - Signing in wakes up the AI service.
  - Express waits up to 120 seconds for it to respond.
  - The UI shows "Waking up the server", with a Try again button if the API can't be reached.
- **Increased vector search candidates (50 → 200),** so long documents return consistent results.

## Phase D: tests and CI

- **Express:** 40 tests (Jest, Supertest, in-memory MongoDB). They cover auth, two-user ownership, upload validation, delete, retry, the stuck-document sweep, internal routes, the stream relay including split lines and stalls, rate limits, and request hardening.
- **FastAPI:** 24 tests (pytest). They cover per-page chunking, scanned-page detection, page limits, damaged PDFs, the threshold refusal (with the LLM mocked), the retrieval projection, friendly LLM errors, the injection wrapper and the secret check.
- **Frontend:** 12 tests (Vitest, Testing Library). They cover route guards and session restore, the citation-to-page jump, history loading, and the stream and citation parsers.
- **GitHub Actions** runs all three suites, the production build and a gitleaks history scan. The same commands were run on a clean copy of the repo in Linux containers.

## Phase C: hardening

- **Auth:**
  - Every refresh token now carries a random `jti`. Without it, two tokens issued for the same user in the same second were identical, so a "rotated" token could still work.
  - Refresh tokens are stored as SHA-256 hashes, capped at 10 sessions per user.
  - Reusing a rotated token revokes all of the user's sessions.
  - Login takes the same time for an unknown email as for a wrong password.
  - Input is validated, including bcrypt's 72-byte limit.
- **Rate limits:** built per app instance and configurable, with a strict limit on login/register. `trust proxy` is set via `TRUST_PROXY` so limits are per user, not per proxy.
- **Uploads:**
  - Checked by `%PDF-` magic bytes; empty files return 400, files over 20MB return 413.
  - Filenames are cleaned.
  - Multer upgraded to 2.x, which fixes published denial-of-service advisories.
- **Errors:** a 16KB JSON body limit, a JSON 404 for unknown routes, and a central error handler that never leaks stack traces.
- **Ownership** is checked on chat history too (it used to return an empty list instead of 404).
- **Service-to-service calls:** the internal secret is compared in constant time on both sides. FastAPI now requires it on every route except `/health`, and has no CORS and no public docs.
- **Processing:**
  - Heavy work runs off the event loop, one document at a time.
  - A new `embedding` status is reported.
  - Retries replace chunks instead of duplicating them.
  - Chunks of a document deleted mid-processing are cleaned up.
  - Errors reaching the user are clear (scanned PDF / OCR not supported, damaged or password-protected, too many pages).
- **Stuck documents:** a sweep marks documents stuck in processing as failed after 15 minutes, and a Retry button reprocesses failed ones.
- **LLM:**
  - Groq has a 30-second timeout and one retry.
  - Rate-limit, timeout, outage and bad-key errors become friendly messages, and failed answers aren't saved.
  - Express gives up on a stream that sends nothing for 60 seconds.
- **Relevance threshold:**
  - The original 0.45 never triggered, because Atlas normalises cosine scores to (1+cos)/2.
  - It's now `MIN_RELEVANCE_SCORE` (default 0.52, calibrated on the sample document) plus `RELEVANCE_MARGIN`.
  - Refusals no longer show unrelated sources.
- **Prompt injection:** document text is wrapped in `<document>` tags the text can't close, under a system prompt that says to treat it as data.
- **Frontend:**
  - Inline "(p. N)" citations are clickable.
  - The client checks file size before uploading.
  - react-router 7 and Vite 8 clear all `npm audit` findings.
  - pdf.js is lazy-loaded, cutting the main bundle from 638KB to 288KB.

## Phase B: known bugs fixed

| # | Bug | Fix | Regression check |
|---|-----|-----|------------------|
| 1 | PDF viewer got 401: it loaded the protected file URL without the token | `PdfPane` fetches the file through the API client (with `Authorization`), hands the blob to the viewer as an object URL and revokes it on unmount. The pdf.js worker is now bundled instead of loaded from a CDN. | Browser smoke test: PDF renders |
| 2 | Reloading the page logged you out | `AuthProvider` restores the session on load with one `POST /auth/refresh` (the refresh cookie) before any protected route renders, with a splash while it runs. Concurrent refreshes share one request, because the token rotates and a second parallel refresh would be rejected. The axios interceptor refreshes once and retries once on 401; the chat stream does the same. | Smoke test: reload keeps the session; `AuthGuard.test.jsx` |
| 3 | No redirect to login when signed out | `ProtectedRoute` and `GuestRoute`; signed-in users are sent away from `/login` | `AuthGuard.test.jsx` |
| 4 | Refresh cookie was `secure: true` everywhere, breaking login on plain-HTTP localhost in some browsers | `secure` only in production; `sameSite` from `COOKIE_SAMESITE` (default `strict`, since `/api` is same-origin in dev via the Vite proxy and in production via the Vercel rewrite); cookie path limited to `/api/auth` | `auth.test.js` |
| 5 | Documents couldn't be deleted | `DELETE /api/documents/:id` checks ownership, then deletes the chunks (internal FastAPI route), the GridFS file, the conversations and the record. If chunk deletion fails, nothing is deleted and the user can retry. Dashboard delete button with inline confirmation. | `documents.test.js`; manual check that chunks, file, record and conversation are all gone |
| 6 | Chat history wasn't loaded | The chat panel loads history on open; "New conversation" clears it (`DELETE /api/chat/:docId/history`) | `chat.test.js` |
| 7 | Stream lines split across network chunks were dropped | Express keeps the unfinished line (and any split UTF-8 character) until its newline arrives and flushes at the end; the browser parser does the same for SSE frames | `chat.test.js`, `sse.test.js` |
| 8 | Vector search loaded the full text (~3,200 chars) of every hit | Search projects only id, page, score and a 200-char snippet; full text is fetched only for the chunks that go into the prompt | `test_query.py` |

Also fixed while doing these:

- **Every streamed word appeared twice in the browser.** The chat panel mutated React state inside `setMessages`, and React runs updaters twice in development. Updates are now immutable.
- **Express requests could hang forever.** Async route errors (bad ids, DB errors) were never passed on in Express 4. All async handlers are now wrapped, and a malformed id returns 404.
- **An empty or failed answer left the chat response open.** It was saved anyway, failed validation, and `res.end()` was never reached. Only complete answers are saved, and the stream always ends with a `done` event.
- **There was no way to sign out.** Added a sign-out button to the dashboard.
- **Both services can now find the same database.** Express takes the database name from `MONGO_DB_NAME`, like FastAPI.
