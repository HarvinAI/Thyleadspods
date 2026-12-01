# Chrome Web Store listing: Harvin (v4.6.0)

Use this copy when you upload `harvin-extension-4.6.0.zip` (built by `npm run build` in this folder, see ../README.md).

## Visibility

**Private (thyleads.com only) or Unlisted, not Public.** Signing in is "type your portal email": the
portal trusts that email and has no password check, so anyone with the extension could act as any portal
user, superadmin included. Keep it inside the team until the portal has real extension sign-in.

## Name
```
Harvin — GTM & Tech Stack Intelligence
```

## Short description (132 characters max)
```
Scan any site's tech stack, judge the company as a prospect for your client, and find new accounts for Data Building.
```

## Detailed description
```
Harvin is the browser companion to the Harvin portal, for the team that builds account lists for clients.

THIS PAGE
• Detects the website's technology stack: ecommerce platform, payments, analytics, CRM and engagement tools, CDN and more
• Shows the company behind it: category, business model, head office, funding, revenue, app presence, offline stores and traffic
• Judges it against the client you pick: qualified or not, priority, D2C and relevance scores, fit to the client, with reasons
• Adds it to the client's Data Building in one click, and tells you if it's already known or on the do-not-contact list

FIND ACCOUNTS
• Suggests searches from the client's ideal customer profile; edit them, one per line
• Works through the search results in its own window, judges every company it opens, and keeps the ones that qualify
• Filter by head-office country, set a target count, and keep it strictly to your keywords
• Download the results as a CSV or add them all to the client's Data Building

Needs a Harvin portal account.
```

## Category
```
Productivity
```

## Language
```
English
```

## Permission justifications (Privacy practices tab)

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | Read the page you asked Harvin to scan (HTML, script and network URLs, meta tags) to detect its technologies and company details. |
| `tabs` | Know which tab is active, and open and drive the Find accounts window. |
| `storage`, `unlimitedStorage` | Keep your settings, the chosen client and a Find accounts run's results (runs can hold thousands of rows) on your machine. |
| `alarms` | Keep a long Find accounts run going while the popup is closed. |
| Host permission `<all_urls>` | Prospect websites can be on any domain, and Find accounts opens search results and the company sites they link to. |

Single purpose: research companies' websites as sales prospects for a Harvin client.

## Data disclosure (Privacy practices tab)

Tick **Website content** only. What leaves the browser, and only to the Harvin portal you signed in to:
- for the page being scanned (or each page a Find accounts run opens): its URL, title, meta tags, HTML without inline scripts, script and network URLs, footer text, and cookie **names** (never cookie values), used to detect technologies and company details;
- your portal email, the client you picked, and the companies you choose to add.

Nothing is sold or shared with third parties. Browsing outside a scan or a run is not read or recorded.
Certify: not sold, not used for unrelated purposes, not used for credit decisions.

## Images
- Icon: `icons/icon128.png`
- Screenshots (1280×800): take them from the new design: the This page verdict, the tech stack list, and a Find accounts run. The PNGs in this folder show the old v1 design and the dashboard; don't reuse them as they are.

## URLs
- Privacy policy: https://www.harvin.ai/privacy (check it covers the data listed above)
- Support / website: https://www.harvin.ai
