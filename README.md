# thyleads

Next.js (App Router) application. Runs as a **long-running Node server on GCP** (not serverless). Data lives in a self-hosted MongoDB on GCP.

## Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Required environment (`.env.local`):

- `MONGO_URI` — MongoDB connection string
- plus the app's other service keys (Google OAuth, Smartlead, etc.)

## Production (GCP)

The app is built as a self-contained server (`output: "standalone"` in `next.config.ts`).

Plain VM:

```bash
npm ci
npm run build
npm run start            # next start on $PORT (default 3000)
# or, using the standalone bundle:
npm run start:standalone # node .next/standalone/server.js
```

Docker (Compute Engine / GKE):

```bash
docker build -t thyleads .
docker run -p 3000:3000 --env-file .env.local thyleads
```

Node 24 is required (see `.nvmrc` / `engines`).

## Architecture notes

- Single long-running process → module-level in-memory caches (`src/lib/server-cache.ts`) and background syncs (`src/lib/background-sync.ts`) are reliable. Do not introduce Vercel/serverless-only patterns.
- Tab reads are DB-first; external (Smartlead / Google Sheets) syncs run in the background off the request path.
