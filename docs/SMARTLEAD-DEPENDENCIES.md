# Smartlead Dependencies

What this platform relies on Smartlead for, what it does not, and what would break if
Smartlead went away.

Audited from the codebase on 2026-08-17 (`stage` branch). 101 source files reference
Smartlead; the whole integration funnels through one client, **`src/lib/smartlead.ts`**
(~1,690 lines). Nothing else talks to their API directly.

> Client-facing UI must never say "Smartlead" — it is presented as in-built sending
> infrastructure. This document is internal.

---

## 1. The short answer

Smartlead is the **email sending and receiving engine**. We do not send campaign email,
receive replies, or run mailbox warm-up ourselves — Smartlead does all three, and we
read the results back.

Everything else — accounts, leads, enrichment, the tech scanner, watchlists, meetings,
onboarding, org/seats, reporting UI — is ours and would survive without them.

**One credential:** `SMARTLEAD_API_KEY`, stored in the `thyleads-app-env` secret
(Secret Manager, project `thyleads-dashboard`). Missing it throws
`"SMARTLEAD_API_KEY is not configured"` on the first call.

**One webhook secret:** `INBOX_WEBHOOK_SECRET`, same place, for inbound reply events.

---

## 2. Hard dependencies — these stop working without Smartlead

| # | Capability | Where it lives | What Smartlead does |
|---|---|---|---|
| 1 | **Sending campaign email** | the campaign itself | Every outbound email in every sequence is sent by Smartlead from mailboxes connected in their account. We never put campaign mail on the wire. |
| 2 | **Receiving replies** | `api/inbox/webhook/smartlead`, `lib/inbox-sync.ts` | Replies land in Smartlead's inbox and reach us by webhook (`EMAIL_REPLY` events) plus a pull-based sync. We have no IMAP connection of our own. |
| 3 | **Mailbox warm-up** | Mailboxes tab | Warm-up status, reputation, daily ramp, progress %, spam counts — all computed by Smartlead. We only display it. |
| 4 | **Mailbox health (SMTP/IMAP)** | Mailboxes tab | Connection success/failure, provider bans (Google/Microsoft), and the unblock action are Smartlead's. |
| 5 | **Campaign analytics** | Campaign cards, Performance, Reports | sent / opens / replies / positive / bounces / unsubscribes / blocks, plus by-date series. Reports' date ranges use `analytics-by-date`. |
| 6 | **Lead status inside a campaign** | Lead lists, funnel | not-started / in-progress / completed / blocked per lead — Smartlead's per-campaign lead state. |
| 7 | **Reply categorisation** | Inbox categories, pipeline | Lead categories (interested, not interested, …) live in Smartlead; setting one in our Inbox writes back to them. |
| 8 | **Campaign scheduling / throttling** | Campaign settings | Sending window, timezone, days, per-mailbox daily limits, delays between steps. |
| 9 | **Campaign lifecycle** | Campaign wizard, status controls | Create, rename, duplicate, delete, start/pause/stop — all proxied to Smartlead. |
| 10 | **Sequence storage** | Sequences editor | Steps, subjects, bodies and delays are pushed to and read back from Smartlead. |
| 11 | **Mailbox↔campaign assignment** | Campaign settings | Which mailboxes send a given campaign. |
| 12 | **Manual reply / forward from Inbox** | Inbox thread | Primary path is `reply-email-thread` so the reply threads correctly from the original mailbox. (SMTP fallback exists — see §6.) |
| 13 | **Scheduled sends** | `lib/scheduled-send.ts` | Queued replies go out via Smartlead at the scheduled time. |
| 14 | **Imported templates** | Templates tab | Templates with `source: "smartlead-import"` are harvested from live campaign sequences. |
| 15 | **Attachments on replies** | `api/inbox/attachment/[id]` | Served from Smartlead's message history. |

---

## 3. The API surface we actually call

Base: `https://server.smartlead.ai/api/v1` — 23 distinct endpoints.

**Reads**
```
GET  /campaigns                                   list all campaigns
GET  /campaigns/{id}                              one campaign
GET  /campaigns/{id}/analytics                    lifetime counters
GET  /campaigns/{id}/analytics-by-date            date-ranged counters  (Reports)
GET  /campaigns/{id}/sequences                    sequence steps
GET  /campaigns/{id}/email-accounts               mailboxes on a campaign
GET  /campaigns/{id}/schedule                     sending window
GET  /campaigns/{id}/settings                     general settings
GET  /campaigns/{id}/statistics                   per-lead stats
GET  /campaigns/{id}/leads                        leads in a campaign
GET  /campaigns/{id}/leads/{leadId}               one lead
GET  /campaigns/{id}/leads/{leadId}/message-history  full thread
GET  /email-accounts/                             every mailbox
GET  /email-accounts/{id}                         one mailbox
GET  /leads/{id}  ·  /leads/?email=               lead lookup
GET  /leads/fetch-categories                      reply category list
```

**Writes**
```
POST   /campaigns/create                          create campaign
POST   /campaigns/{id}/sequences                  push sequence steps
POST   /campaigns/{id}/leads                      add leads (batched 1000)
DELETE /campaigns/{id}/leads/{leadId}             remove a lead
POST   /campaigns/{id}/email-accounts             assign / unassign mailboxes
POST   /campaigns/{id}/schedule                   update sending window
POST   /campaigns/{id}/settings                   update settings / rename
POST   /campaigns/{id}/status                     start / pause / stop
DELETE /campaigns/{id}                            delete campaign
POST   /campaigns/{id}/reply-email-thread         send a reply
POST   /campaigns/{id}/leads/{leadId}/category    set reply category
POST   /email-accounts/{id}                       update daily limit
POST   /email-accounts/reconnect-failed-email-accounts   unblock a mailbox
```

---

## 4. Rate limiting — the operational constraint

Smartlead's cap is the single biggest constraint on this integration.

- **Shared limiter:** 300 calls / 60s window, tracked in Redis across every server
  process (`SHARED_RATE_LIMIT`, `RATE_WINDOW_MS` in `smartlead.ts`).
- **Concurrency cap:** 6 in-flight calls (`MAX_CONCURRENCY`).
- **Global cooldown:** a 429 trips a 5–60s cooldown; background reads fail fast rather
  than queue behind it.
- **Rule, learned the hard way:** *never* await a live Smartlead call inside a request
  handler. A slow call can freeze every user for 30–60s. Interactive paths read from
  Mongo; Smartlead is refreshed in the background.

Probes for diagnosing limits: `api/smartlead/rate`, `api/smartlead/rate-probe`.

> Dead code worth knowing about: `buildDailyTrend()` in
> `api/client-campaigns/[id]/route.ts` fans out one `analytics-by-date` call **per day**
> in the range. It is currently defined but never called. Wiring it into a request
> handler would put 30–90 live Smartlead calls on a page load and breach the rule above —
> if you need that trend, feed it from `CampaignSnapshot` instead.

---

## 5. What we cache so the product stays usable

Their data is mirrored into Mongo, and the UI reads the mirror — not the API.

| Collection | Holds | Read by |
|---|---|---|
| `CampaignSnapshot` | per-campaign analytics, sequences, lead stats | Campaign Details — the `GET` handler reads **only** this collection; it marks `requestedAt` and the worker refreshes from Smartlead out of band |
| `CampaignsListSnapshot` | campaign list | Campaigns tab |
| `SmartleadCache` | generic keyed response cache | `lib/route-cache.ts` |
| `InboxThread` / `InboxMessage` / `InboxAttachment` | replies, threads, files | Inbox |
| `InboxSyncState` | sync cursors | inbox background sync |
| `Template` (`source: smartlead-import`) | harvested sequences | Templates |
| `Lead` / `AccountLeadLink` | campaign lead state | Leads, funnel |

Counters flow through **one** merge point, `lib/campaign-analytics-store.ts`
(monotonic merge — counters only ever go up), so cards and Performance can't disagree.

**Consequence:** if Smartlead is down, the dashboard keeps rendering the last synced
state. It goes stale, not blank. Writes (send, reply, status change) fail immediately.

---

## 6. Partial fallbacks that already exist

- **Inbox reply via SMTP** — if the Smartlead reply path is unavailable, the Inbox can
  send through our own SMTP (`lib/mailer.ts`). Threading and per-mailbox identity are
  weaker; it is a fallback, not a replacement.
- **LinkedIn is independent** — HeyReach (`lib/heyreach.ts`) is a separate engine with
  no Smartlead dependency. The Email/LinkedIn toggle switches between them.

---

## 7. What has no Smartlead dependency at all

These keep working fully if Smartlead disappears:

- Accounts & Leads ingestion (Google Sheets sync, CSV upload, dedupe, rejected rows)
- Account identity/domain mapping, lead↔account linking
- Verified Database, Watchlists, Look-a-like, Account Intelligence
- **Tech Scanner** (`lib/techscan/*` — self-contained engine)
- Meeting Details / pipeline UI (pipeline *rows* auto-created from Inbox categories do
  depend on Smartlead reply categories)
- Onboarding & intake forms, client portal access, org/seats/invites
- Transactional email (portal credentials, invites, OTPs) — our own SMTP
- Attendance, members, reports *rendering* (the numbers inside come from Smartlead)

---

## 8. Blast radius if the API key were revoked today

**Immediately broken:** creating/editing/starting campaigns, sending, replying from
Inbox, changing categories or daily limits, mailbox unblock, template import.

**Degrades to stale:** every campaign metric, lead status, mailbox health/warm-up,
Reports numbers — frozen at the last successful sync.

**Unaffected:** everything in §7.

**Single point of failure:** one account, one API key, one vendor. There is no second
email provider configured for campaign sending.

---

## 9. Files to look at first

```
src/lib/smartlead.ts                     the entire API client + rate limiter
src/lib/campaign-analytics-store.ts      single merge point for counters
src/lib/campaign-sync.ts                 campaign → CampaignSnapshot
src/lib/inbox-sync.ts                    threads, messages, categories
src/lib/inbox-background-sync.ts         periodic inbox pull
src/lib/master-leads-sync.ts             all-campaign lead harvest
src/lib/templates-sync.ts                sequence → Template import
src/lib/mailbox-health.ts                mailbox issue derivation
src/lib/scheduled-send.ts                queued replies
src/app/api/inbox/webhook/smartlead/     inbound reply webhook
src/app/api/smartlead/**                 thin proxies to their API
```
