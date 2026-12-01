// ── The run engine ────────────────────────────────────────────────────────────
//
// A researcher looking for accounts searches, skims the listicles that come back, notes
// the brands they name, finds each brand's site and decides. That is a loop, and this is
// the loop. The popup only starts it and watches.
//
// It lives in the service worker rather than the popup because the popup closes the moment
// it loses focus and a run is minutes long. State is written to storage after every step,
// so a worker shut down mid-run resumes instead of starting over.
//
// Two findings from watching real pages shaped this, and both contradict the obvious design:
//
//  1. Listicles do not link to the brands they name. A page titled "Top 100 D2C Brands In
//     India" linked out to seven domains — five of them its own citations and one the
//     WordPress theme vendor. The brands were plain text. So brands are read as NAMES and
//     resolved to sites separately.
//  2. A name cannot be turned into a domain by guessing. "boAt" guesses to boat.com, which
//     is a yacht brokerage; the real site is boat-lifestyle.com. Every name is resolved by
//     searching, the way a person would.

const STATE = 'run';

/**
 * Where searching happens.
 *
 * DuckDuckGo's HTML endpoint, not Google. It returns the same listicles — better ones, on
 * the query this was tested against — serves plain HTML with no consent interstitial, and
 * does not challenge a run that makes thirty searches in a row. Resolving names is most of
 * a run's searching, so the engine that tolerates volume is the one to build on.
 */
const SEARCH_URL = (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;

/**
 * Sites that write about companies rather than being one.
 *
 * Never evaluated as prospects and never resolved to: a search for a brand name that lands
 * on its Wikipedia page has not found the brand.
 */
const PUBLISHERS = /(^|\.)(wikipedia|wikiwand|medium|linkedin|youtube|facebook|instagram|twitter|x|reddit|quora|pinterest|substack|blogspot|wordpress|tumblr|forbes|inc42|yourstory|entrackr|techcrunch|economictimes|indiatimes|livemint|business-standard|moneycontrol|hindustantimes|financialexpress|cnbc|bloomberg|reuters|statista|crunchbase|tracxn|owler|zaubacorp|glassdoor|indeed|ambitionbox|justdial|startuptalky|indiaretailing|mckinsey|bain|deloitte|pwc|kpmg|google|apple|microsoft|play\.google|apps\.apple)\./i;

/** Marketplaces. A brand's listing on one is not the brand's own site. */
const MARKETPLACES = /(^|\.)(amazon|flipkart|myntra|ajio|nykaa|meesho|snapdeal|paytmmall|tatacliq|jiomart|bigbasket|blinkit|zepto|swiggy|zomato|etsy|ebay|alibaba|indiamart|walmart|target|shopify|bigcartel)\./i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));



/**
 * How much of a run is bounded, and by what.
 *
 * Not by how many accounts it may find — that is the researcher's call and they set it as
 * a target, or leave it blank to run until the search is exhausted. What stays bounded is
 * the machinery: how many tabs are open at once, how wide each page is allowed to expand
 * the queue, and how much is held in memory before being written down.
 *
 * `lanes` is the one number that decides whether a large run is hours or days. Each company
 * costs two tab visits — one to find its site, one to judge it — at roughly seven seconds
 * each, so a serial run manages about 250 companies an hour. Four lanes make that a
 * thousand. More than about six and the search engine starts refusing, which costs more in
 * backoff than the extra lane wins.
 */
const LIMITS = {
  lanes: 4,
  resultsPerSearch: 8,
  namesPerList: 40,
  harvestPerPage: 25,
  // The queue is a working set, not a plan: dropping surplus candidates is free because
  // the next listicle supplies more, whereas an unbounded array is the thing that stops a
  // long run dead.
  queue: 20000,
  // Results are written down in blocks rather than kept whole, so the cost of recording
  // the ten-thousandth account is the same as the first.
  // Small on purpose. A block is only written when it is full, and everything not yet
  // written lives in a service worker Chrome may end at any moment — so this is the number
  // of finished companies a shutdown is allowed to cost.
  chunk: 20,
};


// ── reading a search page ─────────────────────────────────────────────────────

function readSearchFn() {
  const text = (document.body.innerText || '').toLowerCase();

  /**
   * Two different refusals, and they need opposite responses.
   *
   * A throttle is the engine saying "not so fast" — waiting clears it and nobody needs to
   * be interrupted. A challenge is a page asking a person to prove something, and no amount
   * of waiting answers it; the tab has to be handed over. Telling them apart is whether
   * there is something on the page to interact with.
   */
  const refused = text.includes('unfortunately, bots use duckduckgo too')
    || text.includes('unusual traffic')
    || text.includes('anomaly')
    || location.pathname.startsWith('/sorry')
    || location.hostname.startsWith('consent.');

  if (refused) {
    const interactive = !!document.querySelector(
      'iframe[src*="captcha"], iframe[src*="challenge"], iframe[title*="captcha" i], ' +
      'input[name*="anomaly" i], input[type="checkbox"], button[type="submit"], form[action*="anomaly" i]',
    );
    return { blocked: interactive ? 'challenge' : 'throttled', links: [] };
  }

  // A results page with no results is the quiet version of the same thing.
  const anchors = document.querySelectorAll('a[href]').length;
  if (anchors < 3 && text.length < 400) return { blocked: 'throttled', links: [] };

  const seen = new Set();
  const links = [];
  for (const a of document.querySelectorAll('a[href]')) {
    let u;
    try { u = new URL(a.href); } catch (e) { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    let host = u.hostname.replace(/^www\./, '');
    // Results are served through a redirect that carries the real URL in a parameter.
    if (host.endsWith('duckduckgo.com') && u.pathname.startsWith('/l/')) {
      const real = u.searchParams.get('uddg');
      if (!real) continue;
      try { u = new URL(real); host = u.hostname.replace(/^www\./, ''); } catch (e) { continue; }
    }
    if (/duckduckgo\.com$/.test(host) || !host) continue;
    if (seen.has(host)) continue;
    seen.add(host);
    links.push({ url: u.href, host, title: (a.textContent || '').trim().slice(0, 120) });
  }
  return { blocked: '', links };
}

// ── reading a page ────────────────────────────────────────────────────────────

/**
 * Everything worth knowing about a page, in one injection.
 *
 * Combined because opening a tab is the expensive part of a run: a page gives up its
 * technology evidence, the companies it links to AND the companies it merely names, and
 * the caller decides afterwards which of the three it was worth opening for.
 */
function readPageFn() {
  const out = { url: location.href, title: document.title || '', blocked: '' };

  let html = document.documentElement.outerHTML;
  html = html.replace(/<script(?![^>]*\bsrc\b)[^>]*>[\s\S]*?<\/script>/gi, '').slice(0, 600000);
  out.html = html;

  const meta = {};
  document.querySelectorAll('meta[content]').forEach((m) => {
    const key = (m.getAttribute('name') || m.getAttribute('property') || '').toLowerCase();
    if (key) meta[key] = m.getAttribute('content');
  });
  out.meta = meta;

  // Probes are functions, never eval'd strings: many storefronts forbid eval in their CSP,
  // where every check would throw and every technology would read as absent.
  const checks = [
    ['shopify', () => window.Shopify], ['stripe', () => window.Stripe],
    ['razorpay', () => window.Razorpay], ['payu', () => window.bolt || window.PayU],
    ['cashfree', () => window.Cashfree],
    ['clevertap', () => window.clevertap], ['moengage', () => window.moe || window.Moengage],
    ['webengage', () => window.webengage],
    ['klaviyo', () => window.klpiframe || document.querySelector('[class*=klaviyo]')],
    ['intercom', () => window.Intercom], ['hubspot', () => window.HubSpotConversations || window._hsq],
    ['gtm', () => window.gtag || window.google_tag_manager], ['dataLayer', () => window.dataLayer],
    ['facebookPixel', () => window.fbq], ['tiktokPixel', () => window.ttq],
    ['pinterest', () => window.pintrk], ['hotjar', () => window.hj || window._hjSettings],
    ['clarity', () => window.clarity], ['mixpanel', () => window.mixpanel],
    ['amplitude', () => window.amplitude], ['segment', () => window.analytics && window.analytics.identify],
  ];
  const jsGlobals = {};
  for (const [key, probe] of checks) {
    try { if (probe()) jsGlobals[key] = true; } catch (e) { /* absent */ }
  }
  out.jsGlobals = jsGlobals;
  out.scriptSrcs = [...document.querySelectorAll('script[src]')].map((s) => s.src).slice(0, 200);
  try {
    out.networkUrls = performance.getEntriesByType('resource').map((e) => e.name).slice(0, 400);
  } catch (e) { out.networkUrls = []; }
  // A detection source in its own right: several platforms are identifiable only by the
  // cookie they set, and the tech scanner already knows how to read them.
  try { out.cookies = document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter(Boolean).map((n) => `${n}=`).join('; '); } catch (e) { out.cookies = ''; }

  /**
   * The three places a company states where it is registered.
   *
   * None of them survive being read out of raw HTML: schema.org markup is inside a script
   * tag, the footer is at the end of a document that gets truncated, and both are often
   * written by JavaScript after load. Pulled out explicitly they are small, reliable, and
   * the difference between knowing a company's head office and guessing from its currency.
   */
  const org = [];
  for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(el.textContent || '{}');
      for (const node of Array.isArray(data) ? data : [data, ...(data['@graph'] || [])]) {
        const addr = node && node.address;
        if (!addr) continue;
        for (const a of Array.isArray(addr) ? addr : [addr]) {
          if (a && typeof a === 'object') org.push([a.addressCountry, a.addressRegion, a.addressLocality, a.postalCode].filter(Boolean).join(', '));
        }
      }
    } catch (e) { /* a malformed block is not worth failing a page over */ }
  }
  out.orgAddress = org.filter(Boolean).slice(0, 4).join(' | ');

  const footers = [...document.querySelectorAll('footer, [class*="footer" i], [id*="footer" i]')]
    .map((f) => (f.innerText || '').trim()).filter(Boolean).join(' ');
  const body = (document.body.innerText || '');
  // The footer if the page has one, otherwise the end of the page, which is where a footer
  // would have been.
  out.footerText = (footers || body.slice(-5000)).replace(/\s+/g, ' ').slice(0, 6000);

  // Where this page points, by domain.
  const here = location.hostname.replace(/^www\./, '');
  const linked = new Map();
  for (const a of document.querySelectorAll('a[href]')) {
    let u;
    try { u = new URL(a.href); } catch (e) { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const host = u.hostname.replace(/^www\./, '');
    if (!host || host === here || host.endsWith(`.${here}`)) continue;
    if (!linked.has(host)) linked.set(host, `${u.protocol}//${u.hostname}/`);
  }
  out.outbound = [...linked.entries()].map(([host, url]) => ({ host, url }));

  // ── the companies this page only names ──
  //
  // The part that matters, because the brands on a listicle are text. Two shapes cover
  // nearly all of them: a blog numbers its brands in headings, and a tracker lays them out
  // in a repeated card.
  // Brands live in the article. Navigation, footers, phone-number country pickers and
  // cookie banners are repeated short title-case text too — which is how a run once spent
  // its budget looking up "United States" and "Privacy Policy" as companies.
  const ROOT = document.querySelector('main, article, [role="main"], .post-content, .entry-content, .article-content') || document.body;
  const BANNED_TAG = /^(NAV|HEADER|FOOTER|ASIDE|SELECT|OPTION|FORM|BUTTON|LABEL)$/;
  /**
   * Kept deliberately short, and anchored at both ends.
   *
   * Every CMS names its scaffolding with these words and a suffix. "tag" matched
   * WordPress's own tag-<slug> post classes and banned entire articles; "widget" then
   * matched HubSpot's hs_cos_wrapper_widget_* and banned 28 of the 61 headings on a page
   * listing 25 brands. The structural tags above already catch real navigation, so this
   * only needs the handful of things a tag cannot express.
   */
  const BANNED_CLASS = /(^|[-_ ])(navbar|navigation|breadcrumb|country|phone|flag|iti|dropdown|cookie|consent|newsletter|pagination|sidebar)([-_ ]|$)/i;
  // Stops at the container, never above it: the root was chosen as the content, so its own
  // classes must not disqualify what is inside it.
  const inChrome = (el) => {
    for (let n = el; n && n !== ROOT; n = n.parentElement) {
      if (BANNED_TAG.test(n.tagName)) return true;
      const c = (n.className || '').toString();
      if (c && BANNED_CLASS.test(c)) return true;
    }
    return false;
  };

  const STOP = /^(home|about|blog|contact|menu|search|share|next|prev(ious)?|more|read more|subscribe|login|sign ?up|privacy|terms|faq|all|new|top|best|categor(y|ies)|tags?|comments?|reply|name|email|website|save|post|related|recent|popular|follow|facebook|twitter|instagram|linkedin|youtube|pinterest|copyright|today|archive|glossary|reports|threads|india|key takeaways|table of contents|conclusion|introduction|summary|faqs|products|learn|how it works|disclaimer|terms of use|privacy policy|refund policy|shipping policy|explore)$/i;
  // Text that describes a group of companies rather than naming one.
  const LABEL = /\b(brands?|companies|startups?|list|database|category|categories|sector|industry|market|report|news|funding|guide|blog)$/i;
  const NOISE = /^(\d+\s*(brands?|editions?|categories|companies)|updated|daily|listed|ipo|soon)$/i;

  const clean = (raw) => {
    let t = (raw || '').trim().replace(/\s+/g, ' ');
    t = t.replace(/^[#\d]+\s*[.)\-–:]\s*/, '').trim();   // "1. Bewakoof" → "Bewakoof"
    return t.split(/\s+[–—|]\s+|:\s/)[0].trim().replace(/\s*\|\s*$/, '');
  };
  const looksLikeName = (t) => {
    if (t.length < 2 || t.length > 40) return false;
    if (STOP.test(t) || NOISE.test(t) || LABEL.test(t)) return false;
    if (!/[a-z]/.test(t)) return false;                  // ALL-CAPS is a category label
    if (/^\d+$/.test(t)) return false;
    const words = t.split(/\s+/);
    if (words.length > 5) return false;
    // "Organised fitness chain." is a description; "Cult.fit" is a name ending in a TLD.
    if (/\.$/.test(t) && words.length >= 2) return false;
    // An article's section headings are questions; a company's name never is.
    if (/\?$/.test(t)) return false;
    // Non-Latin script is a locale picker, not a roster of Indian brands.
    if (/[\u0600-\u06FF\u0400-\u04FF\u4E00-\u9FFF]/.test(t)) return false;
    return /^[A-Z0-9]/.test(t) || /^[a-z]+[A-Z]/.test(t);
  };

  const headingNames = [];
  for (const h of ROOT.querySelectorAll('h1,h2,h3,h4,h5')) {
    if (inChrome(h)) continue;
    const t = clean(h.textContent);
    if (looksLikeName(t)) headingNames.push(t);
  }

  // Cards: leaf elements sharing one tag+class signature. Several such groups exist on a
  // tracker page — the brand column, the category column — and they are told apart by
  // repetition. Categories repeat (0.40 unique on the page this was built against);
  // brand names are nearly all distinct (0.97).
  const groups = new Map();
  for (const el of ROOT.querySelectorAll('*')) {
    if (el.children.length !== 0) continue;
    if (inChrome(el)) continue;
    const t = clean(el.textContent);
    if (!looksLikeName(t)) continue;
    const sig = `${el.tagName}|${(el.className || '').toString().slice(0, 70)}`;
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig).push(t);
  }
  let best = [];
  let bestUniq = 0;
  for (const values of groups.values()) {
    const uniq = new Set(values);
    if (values.length < 8 || uniq.size / values.length < 0.7) continue;
    if (uniq.size > bestUniq) { bestUniq = uniq.size; best = [...uniq]; }
  }

  const names = [];
  const seenName = new Set();
  for (const n of [...best, ...headingNames]) {
    const key = n.toLowerCase();
    if (seenName.has(key)) continue;
    seenName.add(key);
    names.push(n);
  }
  out.names = names.slice(0, 60);

  // Said by the page about itself: an article type, a dated path, a blog or news section.
  const path = location.pathname.toLowerCase();
  out.editorial = (meta['og:type'] || '').toLowerCase() === 'article'
    || /\/(blog|news|article|insights?|resources?|press|stories|story|posts?|guides?)\//.test(path)
    || /\/20\d\d\/\d{1,2}\//.test(path)
    || !!document.querySelector('article time, [itemprop="datePublished"], .post-date, .entry-date');

  return out;
}


/**
 * Funding and revenue, read off a search results page.
 *
 * Not from the company's own site, because a homepage almost never says either — checked
 * across six real brands and not one stated a figure. What does say them is the coverage:
 * a funding round is news, and the snippet under a search result carries the number.
 *
 * Only ever what a snippet states, with the sentence it came from kept alongside. A figure
 * a researcher cannot trace is worse than none: they will verify it regardless, and now
 * they are verifying it against nothing.
 */
function readMoneyFn() {
  const text = (document.body.innerText || '').toLowerCase();
  if (text.includes('unfortunately, bots use duckduckgo too') || text.includes('anomaly')) {
    return { blocked: 'throttled' };
  }

  const snippets = [...document.querySelectorAll('.result__snippet, .result__body, .result')]
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length > 30)
    .slice(0, 12);

  // A digit is required first: [\d.,]+ happily matched the ellipsis in a truncated
  // snippet and reported a company's funding as "rs ...".
  const MONEY = /(?:\$|₹|£|€|usd|inr|rs\.?)\s?\d[\d.,]*\s?(?:k|m|mn|bn|billion|million|thousand|lakh|crore|cr)?/gi;
  const FUNDING = /raised|funding|series\s+[a-e]|seed round|investment|valuation/gi;
  const REVENUE = /revenue|turnover|\barr\b|\bgmv\b|run rate|topline/gi;

  /**
   * Attribute a number to the thing it is actually about.
   *
   * A snippet that says "Funding, Valuation & Revenue" sits beside one figure, and matching
   * on either word returns that figure for both — which reported a company's funding as its
   * revenue. So every amount is assigned to whichever of the two words is nearest to it,
   * and an amount equidistant between them is claimed by neither.
   */
  const attribute = (snippet) => {
    const amounts = [...snippet.matchAll(MONEY)].map((m) => ({ text: m[0].trim(), at: m.index }));
    const fund = [...snippet.matchAll(FUNDING)].map((m) => m.index);
    const rev = [...snippet.matchAll(REVENUE)].map((m) => m.index);
    const nearest = (positions, at) => positions.reduce((best, p) => Math.min(best, Math.abs(p - at)), Infinity);

    const out = { funding: '', revenue: '' };
    for (const a of amounts) {
      const df = nearest(fund, a.at);
      const dr = nearest(rev, a.at);
      if (df === Infinity && dr === Infinity) continue;
      if (Math.abs(df - dr) < 8) continue;              // too close to call
      if (df < dr && !out.funding) out.funding = a.text;
      if (dr < df && !out.revenue) out.revenue = a.text;
    }
    return out;
  };

  const found = { funding: { amount: '', evidence: '' }, revenue: { amount: '', evidence: '' } };
  for (const snippet of snippets) {
    const a = attribute(snippet);
    if (a.funding && !found.funding.amount) found.funding = { amount: a.funding, evidence: snippet.slice(0, 200) };
    if (a.revenue && !found.revenue.amount) found.revenue = { amount: a.revenue, evidence: snippet.slice(0, 200) };
    if (found.funding.amount && found.revenue.amount) break;
  }

  return { blocked: '', funding: found.funding, revenue: found.revenue };
}

// ── driving a tab ─────────────────────────────────────────────────────────────

function waitForLoad(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    const onUpdated = (id, info) => { if (id === tabId && info.status === 'complete') finish(); };
    // A page that never stops loading still has a DOM worth reading, so this resolves
    // rather than rejecting.
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((t) => { if (t && t.status === 'complete') finish(); }).catch(finish);
  });
}

/** The window the run works in, so it never buries the tabs the person is using. */
let windowPromise = null;

async function runWindow() {
  for (;;) {
    /**
     * One window, however many lanes ask for it.
     *
     * Four lanes reach this at the same moment, all find no window recorded yet, and all
     * create one — which is why a run opened four Chrome windows instead of filling tabs
     * in one. Storage cannot arbitrate that: the check and the write are separated by an
     * await, and every lane is already past the check. An in-memory promise can: the first
     * caller starts the window, the rest await the same promise and get the same id.
     */
    if (!windowPromise) {
      windowPromise = chrome.windows
        .create({ url: 'about:blank', focused: false, width: 1200, height: 860 })
        .then(async (win) => { await setState({ windowId: win.id }); return win.id; });
    }
    const pending = windowPromise;
    const id = await pending;

    const alive = await chrome.windows.get(id).catch(() => null);
    if (alive) return id;
    // Somebody closed it mid-run. Only the lane that first noticed clears the promise, or
    // several lanes each start a replacement.
    if (windowPromise === pending) windowPromise = null;
  }
}

async function visit(url, fn, settleMs, keepIfBlocked = false) {
  const windowId = await runWindow();
  const tab = await chrome.tabs.create({ url, active: false, windowId });
  let keep = false;
  bump('opened');
  try {
    await waitForLoad(tab.id, 30000);
    // Tags attach after load, not before it. This pause is where CleverTap and MoEngage
    // show up; without it a page running both reads as running neither.
    await sleep(settleMs);
    const [hit] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: fn });
    const result = hit && hit.result;
    // A challenge page is the one thing that must not be tidied away: closing it is why
    // "solve it and press Resume" used to point at a window with nothing in it.
    if (keepIfBlocked && result && result.blocked === 'challenge') {
      keep = true;
      return { ...result, tabId: tab.id, windowId };
    }
    return result;
  } finally {
    if (!keep) await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function portal(path, body) {
  const st = await getState();
  const res = await fetch(st.api + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : undefined);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Portal returned ${res.status}`);
  return json;
}

// ── state ─────────────────────────────────────────────────────────────────────
//
// Split in two, because the old shape could not survive a long run. Every step used to
// rewrite the whole run — counters, queue, seen-set and every result so far — so recording
// the ten-thousandth account meant serialising ten thousand accounts. At a few hundred it
// is invisible; at scale it is the whole cost of the run.
//
// Now the small, hot part is written often and the bulk is written once. Results go into
// numbered blocks that are never read back during the run. The queue and the seen-set live
// in memory and are snapshotted occasionally — enough to resume, not enough to be the
// bottleneck.

const CHUNK_KEY = (n) => `run_results_${n}`;

/**
 * Counters live here, not in storage.
 *
 * Four lanes calling setState({ evaluated: st.evaluated + 1 }) is a read-modify-write race
 * — two lanes read ten, both write eleven, and one company silently never happened. Held
 * in memory they are incremented synchronously, which on a single-threaded runtime is
 * atomic, and written down as a whole.
 */
const C = { opened: 0, evaluated: 0, found: 0, searched: 0, resolved: 0, skippedKnown: 0 };
const bump = (key, by = 1) => { C[key] += by; return C[key]; };

let Q = [];                 // the working queue
let SEEN = new Set();       // domains and names already dealt with
let BUFFER = [];            // results not yet written to a block
let chunkCount = 0;
let inFlight = 0;

async function getState() {
  return (await chrome.storage.local.get(STATE))[STATE] || { status: 'idle' };
}

/** The hot state only: counters, status, the note. Never the results. */
async function setState(patch) {
  const next = { ...(await getState()), ...C, ...patch, queued: Q.length };
  await chrome.storage.local.set({ [STATE]: next });
  // Nobody listening is the normal case — the popup is usually closed — not an error.
  chrome.runtime.sendMessage({ type: 'state', state: next }).catch(() => {});
  return next;
}

/** Write the buffered results as one block and forget them. */
async function flushResults(force = false) {
  if (BUFFER.length === 0) return;
  if (!force && BUFFER.length < LIMITS.chunk) return;
  const key = CHUNK_KEY(chunkCount);
  await chrome.storage.local.set({ [key]: BUFFER });
  chunkCount += 1;
  BUFFER = [];
  await setState({ chunks: chunkCount });
}

/** Every result, read back only when a run ends. */
async function allResults() {
  const keys = Array.from({ length: chunkCount }, (_, i) => CHUNK_KEY(i));
  const stored = keys.length ? await chrome.storage.local.get(keys) : {};
  const out = [];
  for (const k of keys) for (const r of stored[k] || []) out.push(r);
  return out.concat(BUFFER);
}

async function clearResults() {
  const st = await getState();
  const keys = Array.from({ length: st.chunks || 0 }, (_, i) => CHUNK_KEY(i));
  if (keys.length) await chrome.storage.local.remove(keys);
  chunkCount = 0;
  BUFFER = [];
}

/**
 * Put the queue and seen-set somewhere a restarted worker can find them.
 *
 * Occasional on purpose: losing a few minutes of queue to a crash costs one re-search,
 * whereas writing twenty thousand strings after every page costs the whole run.
 */
let lastSnapshot = 0;

/**
 * Write the queue down often enough that losing it does not matter.
 *
 * It used to be saved in two places — after mining a listicle, and at the end — so a run
 * judging companies for twenty minutes saved nothing the whole time. Chrome ends an idle
 * service worker whenever it likes, and the watchdog that restarts one restores whatever
 * was last written: an hour-old queue, or none at all, which reads as a finished run. That
 * is the "it stopped by itself".
 *
 * Time-based rather than per-item, because the queue and the seen-set are large and writing
 * them after every company would cost more than the run.
 */
async function maybeSnapshot(force = false) {
  if (!force && Date.now() - lastSnapshot < 15000) return;
  lastSnapshot = Date.now();
  await snapshot();
}

async function snapshot() {
  await chrome.storage.local.set({
    run_queue: Q.slice(0, LIMITS.queue),
    run_seen: Array.from(SEEN),
  });
}

async function restore() {
  const got = await chrome.storage.local.get(['run_queue', 'run_seen', STATE]);
  // A restarted worker has zeroed counters and a run that is not zero.
  for (const k of Object.keys(C)) C[k] = (got[STATE] || {})[k] || 0;
  Q = Array.isArray(got.run_queue) ? got.run_queue : [];
  SEEN = new Set(Array.isArray(got.run_seen) ? got.run_seen : []);
  chunkCount = (got[STATE] || {}).chunks || 0;
  BUFFER = [];
}

// ── the loop ──────────────────────────────────────────────────────────────────

/**
 * What to do next.
 *
 * Searching comes first, all of it, before a single company is opened: a run given twenty
 * keywords would otherwise spend its whole effort on whatever the first one turned up.
 * After that, finishing beats starting — a company ready to judge outranks a name to look
 * up, which outranks another page to read — or one listicle's worth of names expands the
 * queue faster than anything gets decided.
 */
const PRIORITY = ['search', 'company', 'resolve', 'page'];

/** Among items of the same kind, take the one from the least-used keyword, so twenty
 *  questions get twenty answers rather than the first one answered twenty times. */
function takeNext(viaCount) {
  for (const kind of PRIORITY) {
    let best = -1;
    let bestUses = Infinity;
    for (let i = 0; i < Q.length; i++) {
      if (Q[i].kind !== kind) continue;
      const uses = viaCount[Q[i].via || ''] || 0;
      if (uses < bestUses) { bestUses = uses; best = i; }
    }
    if (best >= 0) return Q.splice(best, 1)[0];
  }
  return null;
}

const enqueue = (item) => { if (Q.length < LIMITS.queue) Q.push(item); };

let running = false;
let restoredOnce = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const st0 = await getState();
    if (st0.status !== 'running') return;
    if (Q.length === 0 && !(st0.queries || []).length) return;

    // Lanes work the same queue. JavaScript runs one of them at a time between awaits, so
    // taking an item is atomic and needs no lock — only the discipline of taking it in one
    // synchronous step.
    const lanes = Array.from({ length: LIMITS.lanes }, () => lane());
    await Promise.all(lanes);
  } finally {
    running = false;
  }
}

async function lane() {
  for (;;) {
    const st = await getState();
    if (st.status !== 'running') return;

    // A target is what the researcher asked for, not a limit on what is possible. Blank
    // means run until the search is exhausted.
    if (st.target && C.found >= st.target) { await finish(`Found the ${st.target} accounts you asked for.`); return; }

    /**
     * Taking work and declaring yourself busy must be one step.
     *
     * These were separated by an await, so a lane could take the last item and another lane
     * would see an empty queue with nobody working and end the run — while the first lane
     * was still holding the item it had just taken.
     */
    const item = takeNext(st.viaCount || {});
    if (item) inFlight += 1;

    if (!item) {
      if (inFlight > 0) { await sleep(400); continue; }
      // An empty queue in a worker that has just started is a lost queue, not a finished
      // run. Ask storage once before believing it.
      if (!restoredOnce) {
        restoredOnce = true;
        await restore();
        if (Q.length > 0) continue;
      }
      await finish('');
      return;
    }

    const viaCount = { ...(st.viaCount || {}) };
    if (item.kind !== 'search') viaCount[item.via || ''] = (viaCount[item.via || ''] || 0) + 1;
    await setState({ viaCount, queued: Q.length, note: describe(item) });

    try {
      if (item.kind === 'search') await doSearch(item);
      else if (item.kind === 'resolve') await doResolve(item);
      else await doPage(item);
    } catch (e) {
      // A bot check has already paused the run and re-queued the item; recording it would
      // bury the reason under a false error. Anything else is one dead site, which must
      // not end a run.
      if (e.message !== 'blocked') {
        const now = await getState();
        await setState({ errors: [...(now.errors || []), `${item.host || item.name || item.value}: ${e.message}`].slice(-25) });
      }
    } finally {
      inFlight -= 1;
    }

    await maybeSnapshot();

    // Paced per lane, so four lanes look like four people working rather than a flood.
    await sleep(700 + Math.random() * 900);
  }
}

function describe(item) {
  if (item.kind === 'search') return `Searching: ${item.value}`;
  if (item.kind === 'resolve') return `Looking up ${item.name}`;
  return `Opening ${item.host || item.value}`;
}

/**
 * What to do when the search engine says no.
 *
 * Resolving names is most of a run's searching, so throttling is a question of when rather
 * than whether. Backing off and trying again is almost always enough — stopping and asking
 * a person on the first refusal would make a long run unusable. Only a block that survives
 * three waits is treated as a real bot check, which is the one thing this must never
 * answer on its own.
 */
async function backOff(item) {
  const st = await getState();
  const n = (st.blockCount || 0) + 1;
  if (n >= 3) {
    // Three waits and still refused. Treat it as something only a person can clear, and
    // let the next search open a tab that stays open for them.
    enqueue(item);
    await setState({
      status: 'paused', blockCount: n, needsHuman: true,
      note: 'The search engine keeps refusing. Press Resume to open it so you can clear the check yourself.',
    });
    throw new Error('blocked');
  }
  const wait = 30000 * n;
  enqueue(item);
  await setState({ blockCount: n, note: `Search engine is throttling — waiting ${wait / 1000}s, then carrying on.` });
  await sleep(wait);
  throw new Error('blocked');
}

/**
 * Hand the challenge to the person, in the tab that is showing it.
 *
 * Everything about this is deliberate. The tab stays open because it is the thing to be
 * solved. The window is brought to the front and the tab made active, because a run window
 * is deliberately unfocused and a check nobody can see is a run that has silently stopped.
 * The item goes back on the queue so nothing is lost. And the run pauses rather than
 * retrying, because a challenge exists precisely to stop automatic retries — answering one
 * is the person's to do, never this.
 */
async function handToHuman(item, res) {
  enqueue(item);
  const st = await getState();

  // One challenge tab is enough. Lanes that arrive later have nothing to add.
  if (st.challengeTabId) {
    await chrome.tabs.remove(res.tabId).catch(() => {});
    throw new Error('blocked');
  }

  await chrome.windows.update(res.windowId, { focused: true, drawAttention: true }).catch(() => {});
  await chrome.tabs.update(res.tabId, { active: true }).catch(() => {});

  await setState({
    status: 'paused',
    needsHuman: true,
    challengeTabId: res.tabId,
    note: 'The search engine is asking for a bot check. It is open in the run window — clear it there, then press Resume. I will not answer it for you.',
  });
  throw new Error('blocked');
}

/**
 * Is the challenge actually gone?
 *
 * Asked on Resume rather than assumed, because resuming into the same wall burns the
 * backoff counter and ends with the run stopped for good.
 */
async function challengeCleared() {
  const st = await getState();
  if (!st.challengeTabId) return true;
  try {
    const [hit] = await chrome.scripting.executeScript({ target: { tabId: st.challengeTabId }, func: readSearchFn });
    const still = hit && hit.result && hit.result.blocked;
    if (still) return false;
  } catch (e) {
    // The tab is gone — closed by hand, which is a fair way of saying "I have dealt with it".
  }
  await chrome.tabs.remove(st.challengeTabId).catch(() => {});
  await setState({ challengeTabId: null, needsHuman: false, blockCount: 0 });
  return true;
}

async function doSearch(item) {
  const res = await visit(SEARCH_URL(item.value), readSearchFn, 900, true);
  if (!res) throw new Error('Search page unreadable');
  if (res.blocked === 'challenge') await handToHuman(item, res);
  if (res.blocked) await backOff(item);

  for (const link of (res.links || []).slice(0, LIMITS.resultsPerSearch)) {
    if (SEEN.has(link.host) || MARKETPLACES.test(`.${link.host}`)) continue;
    SEEN.add(link.host);
    enqueue({ kind: 'page', value: link.url, host: link.host, via: item.value, title: link.title });
  }
  bump('searched');
  await setState({ blockCount: 0 });
}

/**
 * Turn a company's name into its website, by searching for it.
 *
 * Guessing was tried and is not sound: slug-plus-.com sends "boAt" to a yacht brokerage,
 * and half the brands worth finding render their title in JavaScript, so a fetch cannot
 * even check the guess. A search costs one more tab and gets it right.
 */
async function doResolve(item) {
  const st = await getState();
  const where = st.country ? ` ${st.country}` : '';
  const res = await visit(SEARCH_URL(`${item.name} official site${where}`), readSearchFn, 900, true);
  if (!res) throw new Error('Search page unreadable');
  if (res.blocked === 'challenge') await handToHuman(item, res);
  if (res.blocked) await backOff(item);

  for (const link of res.links || []) {
    if (PUBLISHERS.test(`.${link.host}`) || MARKETPLACES.test(`.${link.host}`)) continue;
    // Already queued from another list. Try the next result rather than abandoning the
    // lookup — the first hit being familiar says nothing about the second.
    if (SEEN.has(link.host)) continue;
    SEEN.add(link.host);
    enqueue({ kind: 'company', value: link.url, host: link.host, via: item.via, title: item.name });
    bump('resolved');
    await setState({ blockCount: 0 });
    return;
  }
  await setState({ note: `No site found for ${item.name}` });
}

async function doPage(item) {
  const res = await visit(item.value, readPageFn, 2000);
  if (!res) throw new Error('Page unreadable');

  const outbound = res.outbound || [];
  const names = res.names || [];
  // An article or an agency write-up is a source of names, never a prospect — so it gets
  // mined rather than judged, however many commerce-shaped words it contains. An item that
  // arrived already resolved is never re-mined: that is how a run reads the same article twice.
  const isList = item.kind !== 'company'
    && (res.editorial || PUBLISHERS.test(`.${item.host}`) || outbound.length >= 15 || names.length >= 8);

  if (isList) {
    for (const link of outbound.slice(0, LIMITS.harvestPerPage)) {
      if (SEEN.has(link.host) || PUBLISHERS.test(`.${link.host}`) || MARKETPLACES.test(`.${link.host}`)) continue;
      SEEN.add(link.host);
      enqueue({ kind: 'company', value: link.url, host: link.host, via: item.via, title: '' });
    }

    const fresh = names.filter((n) => {
      const key = `name:${n.toLowerCase()}`;
      if (SEEN.has(key)) return false;
      SEEN.add(key);
      return true;
    });

    // Ask the client's book before spending two tabs per name looking for a site they
    // already have. This is the single biggest thing between a run and a page of results
    // the researcher has seen before.
    const now = await getState();
    let already = [];
    try {
      const known = await portal('/api/accounts-finder/known', { actor: now.actor, projectId: now.projectId, names: fresh });
      already = (known.known || []).map((n) => n.toLowerCase());
    } catch (e) { /* the check is an optimisation; a run without it still works */ }

    const unknown = fresh.filter((n) => !already.includes(n.toLowerCase()));
    for (const name of unknown.slice(0, LIMITS.namesPerList)) enqueue({ kind: 'resolve', name, via: item.via });

    bump('skippedKnown', already.length);
    await setState({ note: `${item.host}: ${names.length} named, ${already.length} already yours, ${unknown.length} to look up` });
    await maybeSnapshot(true);
    return;
  }

  const evidence = {
    url: res.url, title: res.title, html: res.html, meta: res.meta,
    jsGlobals: res.jsGlobals, scriptSrcs: res.scriptSrcs, networkUrls: res.networkUrls, cookies: res.cookies,
    orgAddress: res.orgAddress, footerText: res.footerText,
  };
  const now = await getState();
  const inspected = await portal('/api/accounts-finder/inspect', {
    actor: now.actor, projectId: now.projectId, evidence,
    geo: now.geo || '',
    // The search that led here. A company reached by mining a listicle is judged against
    // the keyword that found the listicle, not against the listicle's other categories.
    keyword: now.strictKeywords === false ? '' : (item.via || ''),
  });
  const verdict = inspected.verdict || {};
  if (verdict.error) throw new Error(verdict.error);
  const tech = inspected.tech || {};
  const cat = inspected.category || {};

  const q = inspected.qualification || {};

  /**
   * One extra search, and only for companies that made it through.
   *
   * It costs a tab, so it is spent where it changes a decision: a disqualified company's
   * funding is of no interest to anybody.
   */
  let money = { funding: { amount: '', evidence: '' }, revenue: { amount: '', evidence: '' } };
  if (q.status === 'Qualified' && verdict.company) {
    try {
      const found = await visit(SEARCH_URL(`"${verdict.company}" total funding raised revenue`), readMoneyFn, 900);
      if (found && !found.blocked) money = { funding: found.funding || money.funding, revenue: found.revenue || money.revenue };
    } catch (e) { /* a figure is a bonus, never a reason to lose the company */ }
  }
  const dash = (v) => (v === 0 || v ? String(v) : 'Not specified');
  BUFFER.push({
    Company: verdict.company || '',
    Domain: verdict.domain || '',
    Website: res.url || '',
    'ICP status': q.status || 'Review',
    Priority: q.priority || '—',
    Recommendation: q.recommendation || '',
    'Fit rationale': q.rationale || '',
    Industry: cat.category || verdict.industry || 'Not specified',
    'Sub-category': cat.subCategory || 'Not specified',
    Country: cat.region || verdict.country || 'Not specified',
    Headquarters: (inspected.geo || {}).headquarters || 'Not established',
    'Total funding': (inspected.firmographics || {}).funding || money.funding.amount || 'Not stated',
    Revenue: (inspected.firmographics || {}).revenue || money.revenue.amount || 'Not stated',
    'Business model': dash(cat.businessModel),
    'App presence': dash(cat.appPresence),
    'Store signal': dash(cat.offlineStores),
    'D2C score': verdict.d2c ? verdict.d2c.score : '',
    'Relevance score': verdict.relevance ? verdict.relevance.score : '',
    'Digital signals': verdict.relevance ? (verdict.relevance.matched || []).join('; ') : '',
    'Engagement tools': (verdict.engagement || []).map((x) => x.label).join('; ') || 'Not detected',
    'Commerce signals': (verdict.commerce || []).map((x) => x.label).join('; ') || 'Not detected',
    'Source list': item.via || '',
    'Source label': item.title || 'Not specified',
    Captured: new Date().toISOString().slice(0, 10),
    // Kept alongside for the popup, never written to the sheet.
    recommend: verdict.recommend,
    fit_score: (verdict.fit || {}).score,
    engagement: (verdict.engagement || []).map((x) => x.label).join('; '),
    reasons: (verdict.reasons || []).join(' '),
  });
  await flushResults();

  bump('evaluated');
  if (verdict.recommend === 'add') bump('found');
  await setState({ note: `${verdict.company}: ${verdict.recommend === 'add' ? 'worth adding' : (verdict.reasons || [])[0] || 'skip'}` });
}

/**
 * Close the run down, and write the CSV.
 *
 * Exported in batches. Twenty thousand rows is about ten megabytes of JSON, which is one
 * request a server is entitled to refuse and one failure that would lose the whole run —
 * so the first batch creates the file and the rest are appended to it.
 */
async function finish(note) {
  const st = await getState();
  if (st.status === 'done') return;
  await setState({ status: 'done', note: note || 'Finishing — writing the CSV…' });
  await flushResults(true);

  const rows = (await allResults()).filter((r) => r.recommend === 'add');
  C.found = rows.length;

  /**
   * The CSV is built here and stored, so saving it never depends on the server.
   *
   * Production runs two instances behind a load balancer: a run's second batch lands on the
   * other machine from its first and appends to a file that is not there. The portal write
   * is still attempted because it is genuinely useful when running locally — it drops the
   * file straight into the working tree — but a run that found ten thousand accounts must
   * not report failure because a server declined to keep a file.
   */
  const csv = toCsv(rows);
  await chrome.storage.local.set({ run_csv: csv });

  let csvPath = '';
  let csvError = '';
  if (rows.length) {
    try {
      const BATCH = 500;
      for (let i = 0; i < rows.length; i += BATCH) {
        const out = await portal('/api/accounts-finder/export', {
          actor: st.actor, projectId: st.projectId,
          rows: rows.slice(i, i + BATCH),
          append: i > 0 ? csvPath : '',
        });
        if (out.written === false) { csvError = out.reason || 'the portal does not keep files'; break; }
        csvPath = out.relativePath || out.path || csvPath;
        await setState({ note: `Writing the CSV — ${Math.min(i + BATCH, rows.length).toLocaleString()} of ${rows.length.toLocaleString()}` });
      }
    } catch (e) { csvError = e.message; }
  }

  await setState({ status: 'done', note: note || '', csvPath, csvError, csvRows: rows.length, finishedAt: Date.now() });
  const win = (await getState()).windowId;
  windowPromise = null;
  if (win) await chrome.windows.remove(win).catch(() => {});
  await setState({ windowId: null });
  await snapshot();
  chrome.alarms.clear('watchdog');
}

/** The same columns the portal writes, so a file saved either way is the same file. */
const CSV_COLUMNS = [
  'Company', 'Domain', 'Website', 'ICP status', 'Priority', 'Recommendation', 'Fit rationale',
  'Industry', 'Sub-category', 'Country', 'Headquarters', 'Total funding', 'Revenue',
  'Business model', 'App presence', 'Store signal',
  'D2C score', 'Relevance score', 'Digital signals', 'Engagement tools', 'Commerce signals',
  'Source list', 'Source label', 'Captured',
];

function toCsv(rows) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  // CRLF, as the standard says and as the spreadsheet this replaces produces.
  return [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(','))].join('\r\n');
}

// ── messages from the popup ───────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    try {
      if (msg.type === 'ping') return reply({ ok: true, version: chrome.runtime.getManifest().version });
      if (msg.type === 'state') {
        const st = await getState();
        return reply({ ...st, queued: st.status === 'running' ? Q.length : (st.queued || 0) });
      }

      if (msg.type === 'recent') {
        // The last few hits, for the popup to show. Read from the blocks rather than kept
        // in the hot state, which is what makes a twenty-thousand-row run affordable.
        const all = await allResults();
        return reply({ results: all.filter((r) => r.recommend === 'add').slice(-40) });
      }

      if (msg.type === 'start') {
        const queries = (msg.queries || []).map((q) => String(q).trim()).filter(Boolean);
        if (!queries.length) return reply({ error: 'Give me at least one thing to search for.' });

        await clearResults();
        await chrome.storage.local.remove(['run_queue', 'run_seen']);
        for (const k of Object.keys(C)) C[k] = 0;
        windowPromise = null;
        restoredOnce = false;
        lastSnapshot = 0;
        Q = queries.map((q) => ({ kind: 'search', value: q, via: q }));
        SEEN = new Set();
        BUFFER = [];
        chunkCount = 0;

        const target = Math.max(0, Number(msg.target) || 0);
        await chrome.storage.local.set({ actor: msg.actor, api: msg.api, projectId: msg.projectId });
        await chrome.storage.local.set({
          [STATE]: {
            status: 'running', actor: msg.actor, api: msg.api,
            projectId: msg.projectId, clientName: msg.clientName, country: msg.country || '',
            geo: msg.geo || '',
            strictKeywords: msg.strictKeywords !== false,
            queries, target, chunks: 0, viaCount: {}, errors: [],
            opened: 0, evaluated: 0, found: 0, searched: 0, resolved: 0, skippedKnown: 0,
            queued: Q.length, note: 'Starting…', startedAt: Date.now(),
            needsHuman: false, challengeTabId: null,
            csvPath: '', csvError: '', windowId: null,
          },
        });
        chrome.alarms.create('watchdog', { periodInMinutes: 1 });
        tick();
        return reply(await getState());
      }

      if (msg.type === 'stop') { await finish('Stopped.'); return reply(await getState()); }
      if (msg.type === 'resume') {
        const st = await getState();
        if (st.challengeTabId) {
          // Reopen it if it was tidied away, so "press Resume" always has something to show.
          const alive = await chrome.tabs.get(st.challengeTabId).catch(() => null);
          if (alive) {
            await chrome.windows.update(alive.windowId, { focused: true }).catch(() => {});
            await chrome.tabs.update(st.challengeTabId, { active: true }).catch(() => {});
          }
          if (!(await challengeCleared())) {
            await setState({ note: 'The check is still there — clear it in the run window, then press Resume again.' });
            return reply(await getState());
          }
        }
        restoredOnce = false;
        if (Q.length === 0) await restore();
        await setState({ status: 'running', needsHuman: false, note: 'Resuming…' });
        tick();
        return reply(await getState());
      }

      if (msg.type === 'addAll') {
        const st = await getState();
        // Qualified is the meaningful filter now: "worth adding" says a company is
        // commercially interesting, ICP status says it is interesting to THIS client.
        const keep = (await allResults()).filter((r) => (r['ICP status'] || '') === 'Qualified' || (!r['ICP status'] && r.recommend === 'add'));
        let added = 0;
        const failed = [];
        for (const r of keep) {
          try {
            await portal('/api/accounts-finder/add', {
              // The row's keys are the sheet's column names; reading the old lowercase
              // ones sent an undefined domain and the endpoint rejected every account.
              actor: st.actor, projectId: st.projectId,
              domain: r.Domain || r.domain,
              company: r.Company || r.company,
              industry: r.Industry || r.industry,
              country: r.Country || r.country,
            });
            added++;
            if (added % 50 === 0) await setState({ note: `Filing accounts — ${added} of ${keep.length}` });
          } catch (e) { failed.push(`${r.domain}: ${e.message}`); }
        }
        await setState({ note: `Filed ${added} account${added === 1 ? '' : 's'} into Data Building.` });
        return reply({ added, failed: failed.slice(0, 5) });
      }

      reply({ error: 'Unknown request' });
    } catch (e) {
      // Never leave the popup waiting on a reply that is not coming.
      reply({ error: e && e.message ? e.message : String(e) });
    }
  })();
  return true;
});

// A worker shut down mid-run leaves the state saying "running" with nothing running, and
// its queue in memory that no longer exists. The watchdog is what makes that recoverable:
// it reloads the snapshot and picks the run back up.
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'watchdog') return;
  const st = await getState();
  if (st.status === 'running' && !running) {
    if (Q.length === 0) await restore();
    tick();
  } else if (st.status !== 'running') {
    chrome.alarms.clear('watchdog');
  }
});
