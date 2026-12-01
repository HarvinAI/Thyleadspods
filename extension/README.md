# Harvin Chrome extension

The "Harvin — GTM & Tech Stack Intelligence" extension: scan the page you're on (tech stack, company, verdict
for a client) and Find accounts runs that feed a client's Data Building. It talks to the portal's
`/api/accounts-finder/*` routes.

- **Try it locally:** chrome://extensions → Developer mode → Load unpacked → pick this folder. Loaded unpacked,
  it talks to `http://localhost:3000`; installed from the store, to `https://portal-thyleads.com`.
- **Check:** `npm run check` (popup wiring + lint).
- **Package:** bump `version` in `manifest.json`, then `npm run build` → `dist/harvin-extension-<version>.zip`.
- **Publish:** upload the zip in the Chrome Web Store developer dashboard; copy and permissions text are in
  `store/STORE_LISTING.md`.

Not part of the web app build: excluded from the app's lint and from the Docker image.
