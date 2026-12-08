# Harvin AI Chrome extension

"Harvin AI: Contact & Company Lookup" opens as a Chrome side panel (full height, right side of the window; drag its
edge to make it wider). Click the Harvin icon in the toolbar to open it.

- **LinkedIn profiles** (`linkedin.com/in/…`): shows the person (name, headline, current title and company,
  location) and lets you reveal their email and phone number. Reveals go through the portal's reveal engine
  (`POST /api/extension/contact` → `src/lib/enterprise/reveal.ts`), so they use the workspace's credits and free
  reveals, are remembered (revealing the same person again is free) and show up in Data Building → Activity as
  "… · Chrome extension". Phone lookups that take a while show "Still searching" and the panel checks again
  every 8 seconds.
- **Any other website**: "Look up this website" shows the company and its tech stack
  (`POST /api/extension/scan`). It can read the tab Harvin was opened on; on another tab, click the toolbar
  icon there first.

## Free use and sign-in

Without signing in, each browser gets 10 profile lookups, 5 email reveals and 2 phone reveals
(`src/lib/extension-trial.ts`). The panel sends a random device ID (`X-Harvin-Device`); usage is also capped
per IP at 3x those numbers, so reinstalling doesn't reset it. Free reveals run through the normal reveal engine
against the house workspace `harvin_extension_free`, which only spends from its free-reveal pool; a reveal that
finds nothing is given back.

After that the panel asks you to sign in. "Sign in with Harvin" opens the normal Harvin login
(`/extension/connect?ext=<extension id>`: Google, Microsoft, email and password, email code or magic link).
The login route itself issues the extension a key (`extensionGrant` in `src/lib/extension-auth.ts`), the page
hands it to the extension (`externally_connectable` + `onMessageExternal` in `background.js`) and the tab
closes. The portal stores only a SHA-256 of the key (`ExtensionToken`, expires after 90 days unused); sign out
deletes it.

The store build talks to `https://harvin.ai/dashboard`; an unpacked (local) build talks to
`http://localhost:3100/dashboard`.

## Develop

- **Try it locally:** run the portal on port 3100, then chrome://extensions → Developer mode → Load unpacked →
  pick this folder.
- **Check:** `npm run check` (panel wiring, permissions, lint).
- **Package:** bump `version` in `manifest.json`, then `npm run build` → `dist/harvin-extension-<version>.zip`.
- **Publish:** upload the zip in the Chrome Web Store developer dashboard; copy and permission reasons are in
  `store/STORE_LISTING.md`.

Permissions: `sidePanel`, `activeTab`, `scripting`, `storage`, and one host permission,
`https://www.linkedin.com/*`, so the panel can follow you between LinkedIn profiles. The host permission means
the Web Store runs an in-depth review on this version.

Not part of the web app build: excluded from the app's lint and from the Docker image.
