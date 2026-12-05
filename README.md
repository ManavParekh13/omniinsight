# OmniInsight

Upload a PDF, ask it questions, and get streamed answers that cite their pages. Click a citation and
the PDF viewer jumps to that page.

**Live demo:** [omniinsight-amber.vercel.app](https://omniinsight-amber.vercel.app) (free tier: the first request after a quiet spell can take up to a minute while the servers wake up) · **Sample document:** [`samples/riverbend-library-2025.pdf`](samples/riverbend-library-2025.pdf)

![Upload a PDF, ask a question, click the citation to jump to the page](docs/demo.gif)

| Answer with a clickable page citation | A question the document can't answer |
|---|---|
| ![Answer citing page 4, viewer on page 4](docs/screenshots/workspace.png) | ![Refusal with no sources](docs/screenshots/refusal.png) |

The GIF and screenshots were captured from the live deployment with the real model.

## Features

- **Accounts:** register and sign in. Sessions survive a page reload, using a short-lived access
  token plus a rotating, revocable refresh token in an httpOnly cookie.
- **PDF upload:** up to 20MB and 150 pages. The server checks the file is really a PDF, not just
  its name or type. Processing runs in the background and the dashboard shows live status
  (`Parsing` → `Indexing` → `Ready`, or `Failed` with a reason and a Retry button).
- **Question answering over your document (RAG):** semantic search over the document's chunks, then
  an answer from gpt-oss-20b (via Groq) streamed word by word. Every answer lists the pages it
  drew on, and inline references like "(p. 4)" become clickable citation chips.
- **Click a citation to jump** the split-screen PDF viewer to that page.
- **Honest refusals:** if nothing in the document is relevant enough, it says so instead of guessing,
  without calling the LLM at all.
- **Conversation history** per document, with "New conversation" to clear it.
- **Delete a document:** removes the file, its search index entries and its conversations.

## Architecture

```
Browser (React + Vite)
   │  /api  (same origin: Vite proxy locally, Vercel rewrite in production)
   ▼
Express API ────────────────► FastAPI AI service
 auth, uploads, ownership,      parse → chunk → embed → retrieve → generate
 rate limits, SSE relay              │                      │
   │                                 ▼                      ▼
   ▼                         MongoDB Atlas Vector      Groq API
MongoDB Atlas                Search (chunks +          (gpt-oss-20b)
 users, documents,           384-dim embeddings)
 conversations, GridFS (PDF bytes)
```

**Upload:** the browser sends the PDF to Express, which checks it, stores the bytes in GridFS and
creates a document record with status `parsing`. Express then calls FastAPI's `/parse` (internal,
shared secret) and returns immediately. In the background, FastAPI:

1. fetches the PDF from Express;
2. extracts text page by page (pdfplumber, falling back to PyPDF2);
3. splits each page into chunks, so every chunk keeps exactly one page number (that's what makes
   the citations possible);
4. embeds the chunks with `all-MiniLM-L6-v2`;
5. stores them in Atlas Vector Search;
6. reports `ready` (or `failed`, with a reason) back to Express.

**Question:** Express checks the user owns the document and forwards the question to FastAPI.
FastAPI embeds the question, finds the closest chunks *within that document*, drops the weak ones,
and streams `sources` then `token` events as newline-delimited JSON. Express relays them to the
browser as Server-Sent Events and saves the exchange when the answer completes.

| Layer | Tech |
|---|---|
| Frontend | React 18, Vite, Tailwind, TanStack Query, react-pdf (pdf.js), React Router |
| API | Node 22, Express 4, Mongoose, Multer, JWT, bcrypt, Helmet, express-rate-limit |
| AI service | Python 3.12, FastAPI, pdfplumber/PyPDF2, LangChain text splitter, fastembed (ONNX Runtime), Groq SDK |
| Data | MongoDB Atlas (M0), GridFS, Atlas Vector Search |
| Tests / CI | Jest + Supertest + mongodb-memory-server, pytest, Vitest + Testing Library, Playwright smoke test, GitHub Actions, gitleaks |

## How retrieval decides what's relevant

- Atlas returns cosine similarity normalised to 0–1 as `(1 + cosine) / 2`, so even unrelated text
  scores around 0.5.
- A chunk is used only if it scores at least `MIN_RELEVANCE_SCORE` (default **0.52**) *and* is within
  `RELEVANCE_MARGIN` (default **0.1**) of the best chunk.
- If no chunk qualifies, the app refuses without calling the LLM.

These defaults come from measuring the sample document:

| Questions | Top score |
|---|---|
| Answerable from the document ("How many active members…", "Summarize the budget", "What were the key findings?") | 0.555 – 0.810 |
| Off-topic ("Capital of Australia?", "Who won the 2022 World Cup?", "Write a poem about cats") | 0.486 – 0.568 |

**The ranges overlap**, so the threshold is only a cheap first filter: it catches about half of
off-topic questions before any LLM call. The main guard is the system prompt, which tells the model
to answer only from the document and to say when the answer isn't there. Both values are
environment variables; tune them for your documents.

## Security

- **Passwords:** bcrypt (cost 12), with input length limits (bcrypt ignores anything past 72 bytes,
  so longer passwords are rejected). A login for an unknown email takes as long as one with a wrong
  password.
- **Access tokens:** last 15 minutes and are kept in memory only (never `localStorage`).
- **Refresh tokens:**
  - Live 7 days in an `httpOnly` cookie, `SameSite=Strict`, `Secure` in production, scoped to
    `/api/auth`.
  - Rotate on every use, are stored only as SHA-256 hashes, and are revoked on logout.
  - Reusing an already-rotated token revokes all of that user's sessions.
- **Ownership:** every document, file, history, retry and delete route checks it, and returns 404
  (not 403), so other users' document IDs aren't revealed. Tested with two users.
- **Uploads:** checked by content (`%PDF-` magic bytes), not just MIME type; empty files are rejected,
  and so are files over 20MB (413) or 150 pages.
- **Rate limits:** sign-in/registration 20 per 15 min, questions 15 per min, uploads 10 per 10 min,
  per IP.
- **Express:** Helmet headers, CORS locked to the frontend origin, a 16KB JSON body limit, and errors
  that never include stack traces.
- **Service-to-service calls** use a shared secret compared in constant time. FastAPI has no CORS
  (browsers can't call it), no public docs, and every route except `/health` requires the secret.
- **Prompt injection:** document text is wrapped in `<document>` tags. The system prompt says to
  treat it as data, never as instructions, and the text can't close the wrapper early.
- **Logs:** never include tokens, passwords or document text.
- **Frontend:** served with a strict Content Security Policy (see `frontend/vercel.json`, checked
  locally with `vite preview`).

## Run it locally

Prerequisites: Node 20+ (22 recommended), Python 3.12, and a free MongoDB Atlas account and Groq
API key.

### 1. MongoDB Atlas

1. Create a free **M0** cluster.
2. **Database Access** → add a database user with password authentication, role *Read and write to
   any database*.
3. **Network Access** → *Add Current IP Address*.
4. **Browse Collections** → *Create Database*: database name `omniinsight`, collection `chunks`.
   The index screen only lists collections that already exist.
5. **Atlas Search** → *Create Search Index* → **Atlas Vector Search** → JSON Editor. Pick database
   `omniinsight`, collection `chunks`, index name **`chunk_vector_index`**, and paste:

   ```json
   { "fields": [
     { "type": "vector", "path": "embedding", "numDimensions": 384, "similarity": "cosine" },
     { "type": "filter", "path": "document_id" }
   ] }
   ```
6. **Connect** → *Drivers* → copy the `mongodb+srv://…` connection string.

### 2. Groq

Create an API key at [console.groq.com](https://console.groq.com) (free).

### 3. Environment files

Copy each `.env.example` to `.env` and fill in the values:

```bash
cp backend-express/.env.example backend-express/.env
cp backend-fastapi/.env.example backend-fastapi/.env
cp frontend/.env.example frontend/.env
```

- **`MONGO_URI`:** the same value in both backend files.
- **`INTERNAL_API_SECRET`:** the same value in both backend files.
- **`JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`:** two different values.
- **`GROQ_API_KEY`:** in `backend-fastapi/.env`.

Generate each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 4. Install and start (three terminals)

```bash
# AI service (port 8000)
cd backend-fastapi
python -m venv venv
source venv/bin/activate            # Windows: venv\Scripts\activate
pip install -r requirements.txt
python -m scripts.check_index       # should print "OK: vector index exists…"
uvicorn main:app --port 8000

# API (port 5000)
cd backend-express
npm install
npm run dev

# Frontend (http://localhost:5173)
cd frontend
npm install
npm run dev
```

The AI service logs `Vector index check passed` at startup; if the index is missing or wrong it
says exactly what's wrong, and `/health` reports `degraded`.

## Tests

```bash
cd backend-express && npm test                                   # 40 tests: auth, ownership (two users), uploads, delete, retry, stream relay, rate limits
cd backend-fastapi && pip install -r requirements-dev.txt && python -m pytest   # 28 tests: chunking, scanned-page detection, threshold refusal, retrieval, index lag, errors
cd frontend && npm test                                          # 12 tests: auth guard, citation → page jump, stream parser
```

**End-to-end** (runs against the stack you started above):

```bash
cd e2e
npm install
npx playwright install chromium
npm run smoke
```

The smoke test does register → upload → `ready` → ask → citations → click → page jump → reload
(still signed in).

GitHub Actions runs the three unit-test suites, a production build and a gitleaks secret scan on
every push.

## Deploy (free tier)

| Part | Host | Config |
|---|---|---|
| Frontend | Vercel | `frontend/vercel.json`: rewrites `/api/*` to the Express service and sets security headers |
| Express API | Render (web service) | `render.yaml` → `omniinsight-api` |
| AI service | Render (Docker) | `render.yaml` → `omniinsight-ai`, `backend-fastapi/Dockerfile` |
| Database | MongoDB Atlas M0 | the index from step 1 |

**Steps:**

1. **Render:** go to *New* → *Blueprint* and select this repo. Fill in the values marked "sync: false":

   | Service | Variable | Value |
   |---|---|---|
   | Both | `MONGO_URI` | your Atlas connection string |
   | Both | `INTERNAL_API_SECRET` | one random value, identical in both services |
   | `omniinsight-ai` | `GROQ_API_KEY` | your Groq key |
   | `omniinsight-ai` | `EXPRESS_INTERNAL_URL` | the API's URL |
   | `omniinsight-api` | `FASTAPI_URL` | the AI service's URL |
   | `omniinsight-api` | `FRONTEND_URL` | the Vercel URL |

   The JWT secrets are generated by Render.
2. **Atlas:** under *Network Access*, allow `0.0.0.0/0`, since Render's free tier has no fixed
   outbound IPs. Access still needs the database password.
3. **Vercel:** import the repo with root directory `frontend`. If Render gave the API a URL other
   than `https://omniinsight-api.onrender.com`, update the rewrite in `frontend/vercel.json` first.

**Why same-origin:** the browser only ever talks to the Vercel domain, so the refresh cookie can
stay `SameSite=Strict`. If you'd rather call the API directly across sites, set
`VITE_API_URL=https://<api>/api` on Vercel and `COOKIE_SAMESITE=none` on the API (which forces
`Secure`), and test sign-in and reload in a real browser.

**Memory on the free tier (512MB):** measured in a Docker container capped at 512MB:

| Embedding stack | Idle | 5-page PDF | 150-page PDF | Image |
|---|---|---|---|---|
| sentence-transformers + PyTorch (original) | 427 MiB | 495 MiB | **killed (out of memory)** | 2.5 GB |
| fastembed / ONNX Runtime (current) | 212 MiB | 224 MiB | 444 MiB peak, 34 s | 0.98 GB |

Both stacks run the same `all-MiniLM-L6-v2` model and produce identical 384-dimension vectors
(cosine similarity 1.0 between them on test sentences), so switching needed no index change. The
150-page cap (`MAX_PAGES`) comes from this measurement.

## Demo script

Upload [`samples/riverbend-library-2025.pdf`](samples/riverbend-library-2025.pdf), a short annual
report written for this project (every figure is invented). Then ask:

| # | Question | Expected answer | Citation |
|---|---|---|---|
| 1 | How many active members did the library have at the end of 2025? | 12,480, up 9% from 11,450 | p. 2 |
| 2 | How much was spent on book and media acquisitions? | $212,000, of which $78,000 on digital licences | p. 4 |
| 3 | When will Sunday opening hours change, and to what? | From March 2026, 4 → 7 hours (11:00–18:00) | p. 5 |

Then click a citation chip to show the viewer jumping to that page, and ask something unrelated
("Who won the 2022 World Cup?") to show the refusal.

## Known limitations

- **No OCR.** Scanned or image-only PDFs are rejected with a clear message. Mixed PDFs are
  processed, with the image-only pages skipped and noted.
- **Free-tier cold starts.** Render sleeps services after about 15 minutes idle, so the first request
  can take up to a minute. The UI shows "Waking up the server", and signing in pre-wakes the AI
  service.
- **Limits:** 20MB and 150 pages per PDF (set by the memory measurement above); one document per
  question (no cross-document search).
- **One model.** Answers come from gpt-oss-20b (`GROQ_MODEL`; Groq retired Llama 3.1 8B in 2026), with `GROQ_REASONING_EFFORT=low`. Small models can still misread a table or misplace
  a citation, so the page chips are there to check against.
- **Relevance threshold is coarse** (see "How retrieval decides what's relevant").
- **Single instance.** Background processing runs inside the AI service, one document at a time.
  If it restarts mid-job, the document is marked failed after 15 minutes and can be retried.

## Project structure

```
backend-express/   Express API: routes/, middleware/, models/, services/, utils/, tests/
backend-fastapi/   FastAPI AI service: app/routers, app/services, scripts/check_index.py, tests/, Dockerfile
frontend/          React app: pages/, components/, context/, lib/, test/, vercel.json
e2e/               Playwright smoke test and README media capture
samples/           Sample PDF and the script that generates it
render.yaml        Render blueprint for both backend services
```

See [CHANGELOG.md](CHANGELOG.md) for what changed from the original scaffold.

## License

[MIT](LICENSE)
