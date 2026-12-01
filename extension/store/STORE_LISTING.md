# Chrome Web Store listing: Harvin (v5.1.0)

Use this copy when you upload `harvin-extension-5.1.0.zip` (built by `npm run build` in this folder, see ../README.md).

## Visibility

**Private (thyleads.com only) or Unlisted, not Public.** Signing in is "type your portal email": the
portal trusts that email and has no password check, so anyone with the extension could act as any portal
user, superadmin included. Keep it inside the team until the portal has real extension sign-in.

## Name
```
Harvin: Company & Tech Stack Lookup
```

## Short description (132 characters max)
```
See the company behind any website and its full tech stack: category, business model, app presence, stores and region.
```

## Detailed description
```
Harvin shows you who is behind the website you're on, in one click.

COMPANY
• Category and sub-category, from what the company actually does
• What it's known for, in one line
• Business model: SaaS, D2C brand, marketplace, omnichannel retail and more
• App presence on iOS and Android
• Offline stores
• Region and head office

TECH STACK
• Every technology detected on the page, grouped: ecommerce platform, payments, analytics, CRM and engagement, CDN, frameworks and more
• Real logos and versions where the site exposes them

Needs a Harvin team account.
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
| `activeTab`, `scripting` | Read the page you clicked Harvin on (HTML, script and network URLs, meta tags) to detect its technologies and company details. Only after you click the icon. |
| `storage` | Remember your Harvin email and light/dark choice on your machine. |

No host permissions: the Harvin portal allows the extension to call it (CORS), so the extension never asks for access to websites. That keeps it out of the in-depth review that host permissions trigger.

Single purpose: show the company and technology stack behind the website you're viewing.

## Data disclosure (Privacy practices tab)

Tick **Website content** only. What leaves the browser, only when you click the Harvin icon, and only to the Harvin portal:
- the page's URL, title, meta tags, HTML without inline scripts, script and network URLs, and cookie **names** (never cookie values);
- your Harvin email.

Nothing is sold or shared with third parties. Pages you don't scan are never read.
Certify: not sold, not used for unrelated purposes, not used for credit decisions.

## Images
- Icon: `icons/icon128.png`
- Screenshots (1280×800): take them from the new design: a company card with its facts, and a long tech stack. The PNGs in this folder show the old v1 design and the dashboard; don't reuse them as they are.

## URLs
- Privacy policy: https://www.harvin.ai/privacy (check it covers the data listed above)
- Support / website: https://www.harvin.ai
