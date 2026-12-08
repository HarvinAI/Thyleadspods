# Chrome Web Store listing: Harvin AI (v6.2.0)

Use this copy when you upload `harvin-extension-6.2.0.zip` (built by `npm run build` in this folder, see ../README.md).

Upload only after the portal deploy that adds `/api/extension/auth`, `/api/extension/contact`, `/api/extension/lookalike` and `/api/extension/watchlists` is live; older portals answer those calls with 404.

## Visibility

Public is fine from 6.0.0: sign-in now goes through the Harvin AI portal (Google, Microsoft, email code or magic link) and hands the extension a revocable token. The old "type your portal email" sign-in is gone.

## Name
```
Harvin AI: Contact & Company Lookup
```

## Short description (132 characters max)
```
Find the email and phone number of anyone on LinkedIn, and see the company and tech stack behind any website.
```

## Detailed description
```
Harvin AI opens in a side panel next to the page you're on, only on the tab where you click it.

ON LINKEDIN
• Work email and phone number for the person whose profile you're viewing
• Their full profile: headline, location, current role and how long they've held it, past roles, education, skills and certifications
• Their company: industry, size, head office, specialties and website
• Add them to a people watchlist in Harvin AI, or start a new one

ON ANY WEBSITE
• The company behind the site: category, business model, app presence, stores and region
• Its full tech stack, grouped by type, with logos
• Add the company to an account watchlist in Harvin AI, or start a new one
• One click to find similar companies and start a list in Harvin AI

FREE TO TRY
• 10 lookups, 5 emails and 2 phone numbers without an account
• Sign in to Harvin AI to keep going with your workspace credits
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
| `sidePanel` | Show Harvin AI in Chrome's side panel, opened only on the tab where you click the icon. |
| `activeTab`, `scripting` | Read the page you opened Harvin AI on: the LinkedIn profile's name, title and company, or a website's HTML, script URLs and meta tags for the tech stack. Only after you click the icon. |
| `storage` | Keep your Harvin AI sign-in token, free-trial counter and theme on your machine. |
| Host `https://www.linkedin.com/*` | Read the LinkedIn profile you're viewing so Harvin AI can look that person up, and follow you as you move between profiles in the same tab. |
| Optional hosts `https://*/*`, `http://*/*` | Asked for only when you scan a non-LinkedIn website's tech stack; Chrome shows a prompt and you can say no. |
| `externally_connectable` (Harvin AI portal) | Lets the Harvin AI portal hand the extension its sign-in token after you sign in there. |

Single purpose: look up the person or company on the page you're viewing.

## Data disclosure (Privacy practices tab)

Tick **Personally identifiable information**, **Authentication information** and **Website content**. What leaves the browser, only when you open Harvin AI on a tab, and only to the Harvin AI portal:
- on LinkedIn: the profile URL, name, title, company and location shown on the page;
- when you add to a watchlist: the person's profile details (and any email or phone you revealed) or the company's details shown in the panel;
- on other sites: the page's URL, title, meta tags, HTML without inline scripts, script and network URLs, and cookie **names** (never values);
- your Harvin AI sign-in token, or an anonymous device ID for the free trial.

Nothing is sold or shared with third parties. Pages where you don't open Harvin AI are never read.
Certify: not sold, not used for unrelated purposes, not used for credit decisions.

## Images
- Icon: `icons/icon128.png`
- Screenshots (1280×800): take new ones: a LinkedIn profile with the side panel showing email, phone and profile details; and a website with its tech stack. The PNGs in this folder are older designs.

## URLs
- Privacy policy: https://www.harvin.ai/privacy (check it covers contact lookups and the data listed above)
- Support / website: https://www.harvin.ai
