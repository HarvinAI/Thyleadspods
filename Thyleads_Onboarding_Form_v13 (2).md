# Thyleads Client Onboarding Form (v13) — Designed for the Ingestion Engine

## How to use this form

This form is the single most important input to the engine that builds your project-specific outbound system. Every field is rated by impact:

- 🔴 **Critical** — engine fails or produces materially wrong output without this field
- 🟠 **High** — engine works but produces ~30-40% weaker output
- 🟡 **Useful** — improves quality on the margin

**The form is delivered in three sections, not one sitting.** Trying to fill 9 pages in one go produces hasty answers (we've seen this). Section A is filled at kickoff. Section B has a 5-day deadline. Section C has a 10-day deadline.

If a field is genuinely unknown, write "unknown" — don't leave blank. Blank fields go into the gaps_log with engine-default fallbacks; "unknown" fields get an explicit follow-up from the GTME.

---

## Section A — Company & Positioning (Day 0, ~30 min)

### A1. Company name 🔴
*Free text. Used as the canonical client identifier across all artifacts.*

> Example: Volopay

### A2. Company website 🔴
*Full URL with https://.*

> Example: https://www.volopay.com/

### A3. Primary product segment 🔴
*Single select. Maps to the Thyleads per-product scoring template.*

- [ ] MarTech (sells to CMO, VP Marketing, Head of Growth)
- [ ] HRTech (sells to CHRO, VP People, Head of HR)
- [ ] FinTech (sells to CFO, VP Finance, Finance Controller)
- [ ] SalesTech (sells to CRO, VP Sales)
- [ ] DevTools (sells to CTO, VP Engineering)
- [ ] Vertical SaaS — specify industry: ______
- [ ] Other — specify: ______

### A4. Company stage 🔴
*Single select. Determines persona archetype priority and angle library defaults.*

- [ ] Pre-seed / Seed (most likely founder-led)
- [ ] Series A (10-50 employees typically)
- [ ] Series B (50-200 employees typically)
- [ ] Series C+ (200-1000 employees)
- [ ] Listed / late-stage (1000+ employees)

### A5. Geographic split 🔴
*The engine is India-only by design. We need to know whether your buyers are India-headquartered, India-decisioned-but-foreign-parent, or global.*

- [ ] We sell ONLY in India to Indian-HQ companies (engine default; full v13 SKILL applies)
- [ ] We sell in India primarily, with some India offices of foreign-HQ companies (engine adds India-decisioned filter; some leads excluded if budget owner is overseas)
- [ ] We sell globally including India (engine restricts to India-HQ leads only for our outbound; your global outbound runs separately)
- [ ] We sell only outside India (Thyleads cannot serve this engagement; flag for sales team)

### A6. Your name and role 🔴
*Free text. Multiple stakeholders welcome.*

> Example: Soumya Ranjan Patra, Lead Sales Ops

### A7. Your email and contact number 🔴

### A8. Describe your product and the key problem it solves in plain English (1-2 sentences) 🔴
*This is the input for product positioning language. Avoid jargon. Write how a customer would describe it, not how the deck describes it.*

> Example: "Volopay helps Indian finance teams stop chasing receipts and reconciling spreadsheets. We give finance one place to manage every kind of company spend — cards, vendor payments, reimbursements — with automatic accounting sync."
>
> ❌ Bad answer: "Spend management platform that empowers visibility and control" (too jargony, doesn't say what it does)

### A9. What are your top 3 USPs? 🔴
*What do you do that competitors do worse or don't do at all? Be specific. "AI-powered" doesn't count; "syncs to Tally and Zoho automatically" does.*

> Example: "1. UPI + cards + AP all in one place (most competitors only do cards). 2. Auto-sync to Tally and Zoho without manual mapping. 3. Vendor payment automation including TDS handling."

### A10. Top 3 direct competitors 🔴
*Names and websites. Used for competitive intelligence layer + ICP exclusion (their customers may be your prospects).*

> Example: "Zaggle (https://www.zaggle.in), Happay (https://happay.com), Razorpay X (https://razorpay.com/x/)"

### A11. Top 2 indirect competitors 🟠
*Companies that solve a similar problem differently. Useful for competitor mention angles.*

> Example: "Itilite (travel-only), Rippling (broader HR-finance suite)"

### A12. What do prospects choose you over competitors for? 🔴
*The actual top 3 reasons buyers say yes to you, not your marketing positioning. If you don't know, ask 3 customers and come back.*

> Example: "1. UPI support that competitors don't have. 2. Tally/Zoho integration depth. 3. Indian customer support (not offshore)."

### A13. What are the most common objections in deals? 🔴
*The 3 biggest reasons prospects say no or push back. Used for body 2 angle library and objection-handling in copy.*

> Example: "1. SaaS fee (pricing) — they compare us to free alternatives. 2. Integration risk (will it break our Tally setup?). 3. Buy-in from accounting team (they're set in their ways)."

---

## Section B — Customers & Deals (Week 1, ~60 min)

This section is where most clients skip fields. Don't. The engine literally cannot work without these.

### B1. Top 5+ active customers, by target industry 🔴
*This is THE single most important field in the entire form. The engine uses this for:*
- *The social proof library (which customer to mention in which industry's outbound)*
- *The exclusion universe (your customers + their parent/sister brands cannot be prospects)*
- *Reverse-engineering your real ICP (what your customers actually look like)*

*If you list 0 customers, the engine cannot build social proof and your campaigns will read as generic. If you list customers without their industry, the engine cannot map them to outbound segments. Do not skip.*

| Customer name | Industry | Approx. employee count | Their main use case |
|---|---|---|---|
| Example: ACME Logistics | Logistics | 200 | Vendor payments + cards |
| | | | |
| | | | |

### B2. Champions at past customers (named individuals) 🟠
*People who advocated for you internally and would now move companies. The single highest-converting individual signal in outbound is "known champion just joined a new company." We track these.*

| Champion name | Their company at time of deal | Their current company (if known) | Their LinkedIn URL |
|---|---|---|---|
| | | | |
| | | | |

### B3. Last 5 deal closures — full breakdown per deal 🔴
*Critical for ICP reverse-engineering and angle calibration. ONE deal per row, not all 5 in one paragraph.*

#### Deal 1
- Industry: ______
- Company size (employees): ______
- Product/module purchased: ______
- Deal size (annual contract value or seats): ______
- Sales cycle length (days from first contact to close): ______
- Key pain point that drove the purchase: ______
- Job title of the Champion: ______
- Job title of the Economic Buyer (who signed): ______
- Top 1 objection raised, and how you overcame it: ______
- What signal/event was happening when they bought (e.g., new CFO, recent funding, audit failure)?: ______

#### Deal 2
*(same fields)*

#### Deal 3
*(same fields)*

#### Deal 4
*(same fields)*

#### Deal 5
*(same fields)*

### B4. Anti-ICP — companies that LOOK like fit but don't convert 🟠
*Almost every B2B SaaS has these patterns. Listing them prevents wasted Apollo credits and keeps positive reply rates high.*

> Example: "Indian D2C brands under 50 employees — they want us but can't afford the SaaS fee. Indian listed companies with internal ERPs — too entrenched to switch. Companies that recently switched from a competitor — they won't re-evaluate for 18+ months."

### B5. Sales cycle range 🟠
*Typical days from first reply to closed-won. Calibrates timing windows.*

- Fastest deal: ___ days
- Typical deal: ___ days
- Longest acceptable cycle: ___ days

### B6. Average deal size 🟡
*Annual contract value. Calibrates priority bucket thresholds.*

- Smallest customer ACV: ₹ ______
- Median customer ACV: ₹ ______
- Largest customer ACV: ₹ ______

---

## Section C — ICP, Triggers, Tooling (Week 2, ~45 min)

### C1. Industries you target — primary, secondary, never 🔴
*"All of the above" is not a valid answer. The engine cannot weight Layer 1 (Fit) without primary/secondary.*

**Primary industries (top 3, where 80% of revenue comes from):**
1. ______
2. ______
3. ______

**Secondary industries (next 3-5, opportunistic):**
1. ______
2. ______

**Industries to NEVER target:**
1. ______ (reason: ______)
2. ______ (reason: ______)

### C2. Company size ranges — primary, secondary, never 🔴
*Per industry if they differ.*

**Sweet spot (highest-converting size band):** ___ to ___ employees

**Acceptable secondary:** ___ to ___ employees

**Too small to bother:** under ___ employees (reason: typically can't afford / no budget owner / no buying committee)

**Too large to crack:** over ___ employees (reason: too long sales cycle / RFP-heavy / incumbent locked in)

### C3. Decision-maker personas — ranked by buying influence 🔴
*Rank in order: who actually decides? Who advocates? Who signs?*

**1. Champion (advocates internally, often the persona who searches for solutions):**
- Job titles: ______
- Why they advocate: ______
- What they're measured on (KPIs): ______

**2. Economic Buyer (signs the contract):**
- Job titles: ______
- What blocks them from signing: ______

**3. Technical Buyer (validates fit, evaluates integration):**
- Job titles: ______
- Their veto criteria: ______

### C4. Pain points your ICP feels — concrete examples, not abstractions 🔴
*"Tracking expenses" is too abstract. "Spending 6 hours a week reconciling card statements with Tally entries" is concrete and useful.*

Pain 1 (concrete): ______
Pain 2 (concrete): ______
Pain 3 (concrete): ______

### C5. Trigger events that cause prospects to start looking 🔴
*The engine ranks signal types based on this answer. Be specific.*

**Strongest triggers (your customers definitely bought after these):**
- [ ] New CFO / VP Finance joined (within 90 days)
- [ ] Recent funding round (Series A-B, deployed 3-12 months in)
- [ ] Hiring spike (e.g., 5+ finance roles in 90 days)
- [ ] Compliance event (DPDPA, RBI circular, audit finding)
- [ ] Geographic / office expansion
- [ ] Failed reconciliation / accounting error event (often unspoken but real)
- [ ] Switching from a specific competitor — name them: ______
- [ ] Other: ______

**Moderate triggers:**
- [ ] M&A activity (as acquirer)
- [ ] New product line / business unit launched
- [ ] Customer milestone (specific revenue/headcount threshold)
- [ ] Other: ______

### C6. Words and phrases your customers use about your product 🟠
*Extract from customer testimonials, sales call transcripts, support tickets. Use customer words, not marketing words. These become the highest-converting copy.*

> Example: "saves us 6 hours a week," "finally accounting team and ops team are on the same page," "no more end-of-month panic"
>
> ❌ Bad: "drives efficiency," "best-in-class platform," "innovative solution"

### C7. Compliance/regulatory triggers specific to your category 🟠
*For fintech: DPDPA enforcement, RBI circulars, GST changes. For HRTech: PF/ESI updates. For SaaS B2B: nothing usually. List the ones the engine should track as forced-buy windows.*

### C8. Indian press, conferences, podcasts your buyers consume 🟠
*Used to source axis 2 (lead-level) signals. Default Indian sources the engine uses: Inc42, Entrackr, MoneyControl, Livemint, ETtech, ETBrandEquity, ETHRWorld, ETCIO, ETCFO, SaaSBoomi, NASSCOM. Add anything specific to your buyer.*

> Example for fintech: "ET CFO, Mint Fintech, MoneyControl Banking, Fintech Today podcast, NPCI conferences"

### C9. What CONVERTS your inbound leads (qualitative) 🔴
*If you skipped this in v1 of the form: don't. The engine cannot calibrate the angle library without it. Look at the last 10 inbound leads that became customers vs the last 10 that ghosted. What's different?*

Pattern in convertors: ______
Pattern in ghosts: ______

### C10. Existing tooling we should know about 🟠
*Avoid duplicate tooling spend.*

- [ ] Apollo seats already? Yes / No. Number of seats: ___
- [ ] LinkedIn Sales Navigator? Yes / No
- [ ] Smartlead account already? Yes / No
- [ ] CRM in use: ______
- [ ] Outreach tool in use (other than Smartlead): ______
- [ ] Other relevant tools: ______

### C11. Best-performing subject lines or messages from past outbound (if any) 🟡
*Even one or two examples seeds the persona_subject_library. If you've never run outbound, leave blank.*

### C12. Specific competitors whose customers we should target 🟠
*If displacement is part of your strategy, list the competitors whose customers are your highest-priority prospects.*

---

## Section D — Engagement Targets (Day 0, ~10 min)

### D1. Meeting volume target per month 🔴
*This calibrates campaign cadence and lead volume per cycle.*

Target meetings per month: ___

**Working backward (engine fills this if blank):**
- Typical positive reply → meeting conversion: 30-40%
- Typical reply → positive reply: 20-30%
- Typical email → reply: 3-6%
- → Implied leads per month: ___ (calculated from target / conversion rates)
- → Implied campaigns per month: ___ (typically 1-3 of 50 leads each)

### D2. Who handles booked meetings 🔴
*Names, emails, calendar links. Required for handoff routing.*

| Name | Email | Calendar link | Geographies/segments they own |
|---|---|---|---|
| | | | |

### D3. SDR/AE on Thyleads side handling this account 🔴

Pod Lead / GTME: ______
SDR(s): ______

### D4. Acceptable sender domains 🟠
*Domain warmup status. Engine checks SPF/DKIM/DMARC before send.*

Sender domains: ______
Sender mailboxes: ______
Domain age (when first set up): ______

---

## Section E — Documents to Upload 🔴

These are not optional for the ingestion engine. Without them, the engine has no source material for product positioning, social proof, or competitive intelligence.

- [ ] Sales deck (PDF/PPTX) — required, primary product positioning source
- [ ] 2-3 case studies (PDF) — required, social proof + exclusion universe
- [ ] Customer testimonials (text or video transcripts) — required, voice-of-customer copy source
- [ ] Competitor analysis deck (if you have one) — high-value, calibrates competitive angles
- [ ] Last 12 months of past meetings (CSV: company, contact, date, outcome) — required for exclusion universe
- [ ] Active customer list (CSV: company, industry, ACV) — required for exclusion universe + social proof
- [ ] DNC list (CSV: companies you cannot contact for any reason) — required for exclusion universe
- [ ] Product demo recording or transcript (if available) — useful for technical buyer angles

---

## Section F — Operator Sign-off

By submitting this form, the operator confirms:

- [ ] All 🔴 critical fields are filled (not blank, not "unknown" without a reason)
- [ ] At least 5 active customers are listed in B1 with industry tags
- [ ] All 5 last-deal-closures rows in B3 are complete
- [ ] Anti-ICP is specified (at least 2 patterns)
- [ ] Required documents are uploaded in Section E

**Form submitted by:** ______
**Date:** ______
**Pod Lead approval:** ______

---

## What happens after submission

1. **Day 0 (form submitted):** Ingestion engine parses form + documents (~30 min). Surfaces gaps_log to operator.
2. **Day 1:** Engine produces draft `client_skill.md` + 5-10 sample emails (validation_seed). Operator reviews.
3. **Day 2-3:** Operator and engine iterate on the child SKILL based on validation_seed feedback. Material gaps from the form get filled.
4. **Day 4:** Sign-off on child SKILL. Lead Building (Step 2) begins. First campaign goes out within Day 7-10.
5. **Weekly thereafter:** Refinement loop runs every Monday based on prior week's outcomes + Fireflies transcripts.

---

## Common form-completion failures (from real Thyleads onboardings)

These are observed patterns where forms get filled hastily. The engine flags these and surfaces to the operator before proceeding.

| Failure pattern | What goes wrong | Fix |
|---|---|---|
| "All of the above" for industries | Engine cannot weight Layer 1 (Fit) | Force primary/secondary/never split |
| Top customers section blank | No social proof, no exclusion expansion | Block sign-off until 5+ customers listed with industries |
| Last 5 deals as one paragraph | Cannot reverse-engineer ICP | Force one-deal-per-row format |
| "Decision Maker" as the only persona | Can't differentiate Champion/Economic Buyer/Technical Buyer | Force 3-row split |
| Inbound conversion data blank | Can't calibrate baseline reply expectations | Engine uses Indian B2B median (3-6%) but flags as gap |
| "All sources" for press monitoring | Engine defaults to standard Indian list | Acceptable; flag for refinement after 200 sends |
| Meeting target blank | Cannot calculate campaign cadence | Block sign-off; this drives commercial terms |
| No documents uploaded | No product positioning, no social proof | Engine uses website + form text only; output 30-40% weaker |

---

*Form version: v13 (designed for Thyleads SKILL v13 ingestion layer). Last updated: 2026-Q2.*
