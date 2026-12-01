# Harvin Chrome extension

The "Harvin: Company & Tech Stack Lookup" extension: click it on any website to see the company (category,
sub-category, business model, app presence, offline stores, region, what it's known for) and its tech stack. It
calls the portal's `POST /api/extension/scan` (company facts: src/lib/site-profile.ts, cached per domain in
`site_profiles`).

- **Try it locally:** chrome://extensions → Developer mode → Load unpacked → pick this folder. It talks to
  `https://portal-thyleads.com`; to use a local portal, enter its address under Portal address when signing in
  (not `localhost:3000` while the marketing site is running there).
- **Check:** `npm run check` (popup wiring + lint).
- **Package:** bump `version` in `manifest.json`, then `npm run build` → `dist/harvin-extension-<version>.zip`.
- **Publish:** upload the zip in the Chrome Web Store developer dashboard; copy and permissions text are in
  `store/STORE_LISTING.md`.

No host permissions: `POST /api/extension/scan` answers chrome-extension:// origins with CORS headers; adding a host permission sends the extension to in-depth review.

Not part of the web app build: excluded from the app's lint and from the Docker image.
