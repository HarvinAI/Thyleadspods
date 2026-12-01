// ── Harvin — GTM & Tech Stack Intelligence ────────────────────────────────
//
// Two ways to use one scan. "This page" reads the tab you are on — its stack, what the
// company sells, and whether the client you picked should be talking to them. "Find
// accounts" sends the same machinery out to look for companies you do not have yet.
//
// The work happens in the service worker, so closing this window stops nothing.

const MANIFEST = chrome.runtime.getManifest();
const DEFAULT_API = 'https://portal-thyleads.com';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PANES = ['loading-state', 'error-state', 'setup', 'page', 'idle', 'run', 'done'];
function show(id, { title, sub } = {}) {
  for (const p of PANES) $(p).classList.toggle('hidden', p !== id);
  $('modes').classList.toggle('hidden', ['setup', 'error-state', 'loading-state'].includes(id));
  if (id === 'loading-state') {
    $('loading-title').textContent = title || 'Scanning technologies…';
    $('loading-sub').textContent = sub || 'Analyzing tech stack, store data & company info';
  }
}

let settings = { actor: '', api: DEFAULT_API, projectId: '' };
let mode = 'page';
let pageVerdict = null;

// ── header ────────────────────────────────────────────────────────────────

(async () => {
  const { theme } = await chrome.storage.local.get('theme');
  const dark = theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.body.classList.toggle('dark', dark);
})();

$('theme-btn').addEventListener('click', () => {
  const dark = document.body.classList.toggle('dark');
  void chrome.storage.local.set({ theme: dark ? 'dark' : 'light' });
});

$('refresh-btn').addEventListener('click', () => boot());

// ── talking to the portal ─────────────────────────────────────────────────

/** A fetch that always settles: a portal that accepts the connection and then says
 *  nothing is indistinguishable from a hang, and a hang has no error message. */
async function api(path, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const res = await fetch(settings.api + path, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal }
      : { signal: ctl.signal });
    const json = await res.json().catch(() => ({}));
    if (res.status === 404 && !json.error) throw new Error(`${settings.api} isn't a Harvin portal: it has no ${path.split('?')[0]}.|Press Change portal and sign in again; it defaults to ${DEFAULT_API}. For a local portal, enter the address it runs on.`);
    if (!res.ok) throw new Error(json.error || `the portal returned ${res.status}`);
    return json;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`${settings.api} did not answer within 45 seconds`);
    if (e instanceof TypeError) throw new Error(`could not reach ${settings.api}`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Talk to the run engine.
 *
 * Rejects rather than hangs when the service worker is not there, which happens for one
 * mundane reason worth naming: Chrome re-reads this file every time the popup opens but
 * keeps the manifest until the extension is reloaded, so new popup code can end up talking
 * to an old manifest that declares no worker at all.
 */
async function send(msg) {
  try {
    const res = await chrome.runtime.sendMessage(msg);
    if (res === undefined) throw new Error('no reply');
    return res;
  } catch (e) {
    if (!MANIFEST.background) {
      throw new Error(`Chrome is still running version ${MANIFEST.version} of this extension, which has no background worker.|Open chrome://extensions and press Reload on Harvin.`);
    }
    throw new Error(`The background worker is not responding.|Open chrome://extensions, press Reload on Harvin, and check its service worker for errors. (${e.message})`);
  }
}

function fail(message, hint) {
  $('error-text').textContent = message;
  $('error-hint').textContent = hint || '';
  show('error-state');
}

// ── reading the page ──────────────────────────────────────────────────────

/**
 * The same capture the run loop performs on every page it opens, so a verdict asked for by
 * hand and one a run produced come from identical evidence — cookies included, which the
 * tech scanner reads and nothing else here does.
 */
async function readCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:/.test(tab.url || '')) throw new Error('Open a website first — Harvin only reads http(s) pages.');
  const [hit] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const meta = {};
      document.querySelectorAll('meta[content]').forEach((m) => {
        const k = (m.getAttribute('name') || m.getAttribute('property') || '').toLowerCase();
        if (k) meta[k] = m.getAttribute('content');
      });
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
      for (const [k, probe] of checks) { try { if (probe()) jsGlobals[k] = true; } catch (e) { /* absent */ } }
      let networkUrls = [];
      try { networkUrls = performance.getEntriesByType('resource').map((e) => e.name).slice(0, 400); } catch (e) {}
      let cookies = '';
      try { cookies = document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter(Boolean).map((n) => `${n}=`).join('; '); } catch (e) {}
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
        } catch (e) { /* malformed */ }
      }
      const footers = [...document.querySelectorAll('footer, [class*="footer" i], [id*="footer" i]')]
        .map((f) => (f.innerText || '').trim()).filter(Boolean).join(' ');
      const bodyText = (document.body.innerText || '');

      return {
        url: location.href, title: document.title || '', meta, jsGlobals, networkUrls, cookies,
        orgAddress: org.filter(Boolean).slice(0, 4).join(' | '),
        footerText: (footers || bodyText.slice(-5000)).replace(/\s+/g, ' ').slice(0, 6000),
        html: document.documentElement.outerHTML.replace(/<script(?![^>]*\bsrc\b)[^>]*>[\s\S]*?<\/script>/gi, '').slice(0, 600000),
        scriptSrcs: [...document.querySelectorAll('script[src]')].map((s) => s.src).slice(0, 200),
      };
    },
  });
  return hit && hit.result;
}

// ── rendering a page ──────────────────────────────────────────────────────

function detailCards(c, geo, firmo, q) {
  const cards = [
    // The verdict on this client's market comes first: it is the thing being decided.
    ...(q ? [['ICP status', `${q.status}${q.priority && q.priority !== '—' ? ` · ${q.priority}` : ''}`]] : []),
    ['Head office', geo.headquarters || (geo.requested ? 'Not established' : '')],
    ['Total funding', firmo.funding || ''],
    ['Revenue', firmo.revenue || ''],
    ['Category', c.category], ['Sub-Category', c.subCategory || (c.category ? 'General' : '')],
    ['Business Model', c.businessModel], ['App Presence', c.appPresence],
    ['Offline Stores', c.offlineStores], ['Region', c.region],
    ['Est. Traffic', c.monthlyVisits ? `${c.monthlyVisits} visits/mo` : ''],
    ['Known from', c.source],
  ].filter(([, v]) => v);

  if (!cards.length) return '<div class="details-grid"><div class="detail-card full"><div class="detail-label">Company</div><div class="detail-value small">Nothing known about this one yet</div></div></div>';
  return `<div class="details-grid">${cards
    .map(([label, value]) => `<div class="detail-card"><div class="detail-label">${esc(label)}</div><div class="detail-value">${esc(value)}</div></div>`)
    .join('')}</div>`;
}

/** Grouped by the category the scanner assigns, two balanced columns, as Harvin does. */
function renderTech(tech) {
  const list = (tech.technologies || []).filter((t) => t && t.name);
  $('tech-summary').innerHTML = list.length
    ? `<span class="count">${list.length}</span> technologies detected across <span class="count">${new Set(list.map((t) => t.category || 'Other')).size}</span> categories`
    : `<span class="count">0</span> technologies detected${tech.error || tech.message ? ` — ${esc(tech.error || tech.message)}` : ''}`;

  const grouped = {};
  for (const t of list) (grouped[t.category || 'Other'] ||= []).push(t);

  const blocks = Object.keys(grouped)
    .sort((a, b) => grouped[b].length - grouped[a].length || a.localeCompare(b))
    .map((cat) => {
      const techs = grouped[cat];
      const rows = techs.map((t) => {
        const letter = (t.name.charAt(0) || '?').toUpperCase();
        const icon = getIconUrl(t.name);
        const version = t.version ? `<span class="tech-version">${esc(t.version)}</span>` : '';
        // The real mark where there is one. The error fallback is attached in JS rather
        // than as an inline onerror, which MV3's default CSP blocks outright.
        const mark = icon
          ? `<span class="tech-icon"><img class="tech-fav" src="${esc(icon)}" alt="" loading="lazy" data-color="${esc(t.color || '#6b7280')}" data-letter="${esc(letter)}" /></span>`
          : `<span class="tech-icon-letter" style="background:${esc(t.color || '#6b7280')}">${esc(letter)}</span>`;
        return `<div class="tech-row">${mark}<span class="tech-info"><span class="tech-name">${esc(t.name)}</span>${version}</span></div>`;
      }).join('');
      return { html: `<div class="category"><div class="category-header"><span class="category-name">${esc(cat)}</span></div><div class="category-techs">${rows}</div></div>`, weight: 1 + techs.length };
    });

  // Two columns, balanced by weight rather than count, so one long category does not leave
  // the other column empty.
  const cols = [[], []];
  const w = [0, 0];
  for (const b of blocks) {
    const i = w[0] <= w[1] ? 0 : 1;
    cols[i].push(b.html);
    w[i] += b.weight;
  }
  $('categories').innerHTML = cols.map((c) => `<div class="categories-col">${c.join('')}</div>`).join('');
  attachIconFallbacks($('categories'));
}

/**
 * A logo that fails to load becomes a coloured initial rather than a broken image.
 *
 * Listened for rather than declared inline: MV3's default policy blocks an onerror
 * attribute, so a page written that way shows the broken-image glyph and nothing else.
 */
function attachIconFallbacks(root) {
  root.querySelectorAll('img.tech-fav').forEach((img) => {
    img.addEventListener('error', () => {
      const span = document.createElement('span');
      span.className = 'tech-icon-letter';
      span.style.background = img.dataset.color || '#6b7280';
      span.textContent = img.dataset.letter || '?';
      (img.closest('.tech-icon') || img).replaceWith(span);
    }, { once: true });
  });
}

async function inspectPage() {
  show('loading-state');
  try {
    const evidence = await readCurrentTab();
    $('site-url').textContent = (() => { try { return new URL(evidence.url).hostname.replace(/^www\./, ''); } catch { return evidence.url; } })();

    const res = await api('/api/accounts-finder/inspect', {
      actor: settings.actor, projectId: settings.projectId, evidence, geo: $('geoPage').value || '',
    });
    const v = res.verdict || {};
    pageVerdict = v;

    $('pVerdict').className = `verdict ${v.recommend || ''}`;
    $('pVerdictLine').textContent = res.qualification
      ? res.qualification.status
      : v.recommend === 'add' ? 'Worth adding' : v.recommend ? 'Skip this one' : 'Pick a client to get a verdict';
    $('pVerdict').className = `verdict ${res.qualification ? (res.qualification.status === 'Qualified' ? 'add' : res.qualification.status === 'Disqualified' ? 'skip' : '') : (v.recommend || '')}`;
    const q = res.qualification;
    $('pReasons').innerHTML = [
      ...(q ? [`<li><b>${esc(q.recommendation)}</b> — ${esc(q.rationale)}</li>`] : []),
      ...(v.reasons || []).map((r) => `<li>${esc(r)}</li>`),
    ].join('');

    $('pD2C').textContent = v.d2c ? v.d2c.score : '—';
    $('pD2CBand').textContent = v.d2c ? v.d2c.band : 'D2C';
    $('pRel').textContent = v.relevance ? v.relevance.score : '—';
    $('pRelBand').textContent = v.relevance ? v.relevance.band : 'Relevance';
    $('pFit').textContent = v.fit ? `${v.fit.score}%` : '—';

    $('details-content').innerHTML = detailCards(res.category || {}, res.geo || {}, res.firmographics || {}, res.qualification || null);
    renderTech(res.tech || {});

    const add = $('pAdd');
    add.disabled = v.standing !== 'new';
    add.textContent = v.standing === 'new' ? 'Add to Data Building' : v.standing ? 'Already known' : 'Pick a client first';
    $('pAddNote').textContent = v.standing === 'new' ? '' : (v.standingDetail || '');
    show('page');
  } catch (e) {
    const [message, hint] = String(e.message || e).split('|');
    fail(message, hint);
  }
}

// ── the run console ───────────────────────────────────────────────────────

function hits(into, rows, found) {
  // Qualified is the filter that matters; "worth adding" is kept for rows recorded before
  // qualification existed.
  const keep = (rows || []).filter((r) => (r['ICP status'] || '') === 'Qualified' || (!r['ICP status'] && r.recommend === 'add'));
  if (keep.length) {
    $(into).innerHTML = keep.slice().reverse().map((r) => `<div class="hit" title="${esc(r.Domain || r.domain)} — ${esc(r['Fit rationale'] || r.reasons || '')}">
        <b>${esc(r.Company || r.company)}</b>${r.engagement ? `<em>${esc(r.engagement.split(';')[0].trim())}</em>` : ''}
        <span>${esc(r.Priority || `${r.fit_score}%`)}</span></div>`).join('');
    return;
  }
  // A counter that says two and a list that says none is a run whose worker restarted and
  // lost what it had not written down. Saying so beats implying it found nothing.
  $(into).innerHTML = found
    ? `<p class="empty">${found} found — the earliest are on disk and will be in the CSV.</p>`
    : '<p class="empty">Nothing worth adding yet.</p>';
}

/**
 * The pages a run could not read.
 *
 * Recorded all along and never shown, which is the worst of both: a run that quietly fails
 * on every page looks the same as one that found nothing. Folded away by default, because
 * a handful of dead sites in a long run is normal and not worth alarming anybody about.
 */
function problems(panel, countEl, listEl, errors) {
  const errs = errors || [];
  $(panel).classList.toggle('hidden', errs.length === 0);
  if (!errs.length) return;
  $(countEl).textContent = `${errs.length} page${errs.length === 1 ? '' : 's'}`;
  $(listEl).innerHTML = errs.slice(-25).reverse().map((e) => `<li>${esc(e)}</li>`).join('');
}

function render(st) {
  if (!st) return;
  if (st.status === 'running' || st.status === 'paused') {
    $('sSearched').textContent = st.searched || 0;
    $('sChecked').textContent = st.evaluated || 0;
    $('sFound').textContent = st.found || 0;
    $('sQueued').textContent = st.queued || 0;
    // The header carried "Loading…" for the whole of a run because only the page view ever
    // set it.
    $('site-url').textContent = st.status === 'paused'
      ? 'Paused — needs you'
      : `Finding accounts${st.clientName ? ` · ${st.clientName}` : ''}`;
    $('sFound').title = st.target ? `target ${st.target}` : 'no target — runs until the search is exhausted';
    const note = $('note');
    note.textContent = st.note || '';
    note.classList.toggle('warn', st.status === 'paused');
    $('resume').classList.toggle('hidden', st.status !== 'paused');
    // A check waiting on a person is not the same as a pause, and the button should not
    // pretend otherwise — it is asking them to go and do something first.
    $('resume').textContent = st.needsHuman ? 'I have cleared it — resume' : 'Resume';
    $('stop').textContent = st.status === 'paused' ? 'Give up' : 'Stop';
    // Results live in storage blocks rather than the hot state, so the popup asks for the
    // recent ones instead of being handed twenty thousand rows on every tick.
    problems('runProblems', 'runProblemCount', 'runProblemList', st.errors);
    send({ type: 'recent' }).then((r) => hits('found', r && r.results, st.found || 0)).catch(() => {});
    return show('run');
  }
  if (st.status === 'done') {
    const found = st.found || 0;
    const checked = st.evaluated || 0;
    // Zero checked is not "nothing found" — it means the run never got as far as judging
    // anything, and saying otherwise sends somebody looking for better keywords when the
    // problem is that no page could be opened.
    $('doneLine').textContent = checked === 0
      ? `No pages could be checked${(st.errors || []).length ? ' — see the problems below.' : '. Nothing came back from the searches.'}`
      : found
        ? `${found.toLocaleString()} account${found === 1 ? '' : 's'} worth adding, out of ${checked.toLocaleString()} checked.`
        : `Nothing worth adding, out of ${checked.toLocaleString()} checked.`;
    // The path only exists when the portal is running from a working tree it can write to.
    // Everywhere else the CSV is here, ready to save, and saying so beats reporting a
    // failure for something that did not fail.
    $('csvLine').textContent = st.csvPath
      ? `Also saved to ${st.csvPath}`
      : (st.csvRows ? `${(st.csvRows || 0).toLocaleString()} rows ready to download` : (st.note || ''));
    problems('doneProblems', 'doneProblemCount', 'doneProblemList', st.errors);
    send({ type: 'recent' }).then((r) => hits('doneFound', r && r.results, st.found || 0)).catch(() => {});
    $('saveCsv').classList.toggle('hidden', found === 0);
    $('saveCsv').disabled = false;
    $('saveCsv').textContent = `Download CSV (${found.toLocaleString()})`;
    $('addAll').classList.toggle('hidden', found === 0);
    $('addAll').disabled = false;
    $('addAll').textContent = `Add ${found.toLocaleString()} to Data Building`;
    return show('done');
  }
  return show('idle');
}

// ── clients and keywords ──────────────────────────────────────────────────

async function loadClients() {
  const { projects } = await api(`/api/accounts-finder/evaluate?actor=${encodeURIComponent(settings.actor)}`);
  if (!projects || !projects.length) throw new Error(`no clients are visible to ${settings.actor}`);
  // Both views pick a client and they must never disagree about which one.
  for (const id of ['client', 'client2']) {
    const sel = $(id);
    sel.innerHTML = projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    if (settings.projectId && projects.some((p) => p.id === settings.projectId)) sel.value = settings.projectId;
  }
  settings.projectId = $('client').value;
}

async function loadQueries() {
  $('queries').value = '';
  $('queriesFrom').textContent = 'Working out what this client sells…';
  try {
    const res = await api(`/api/accounts-finder/keywords?actor=${encodeURIComponent(settings.actor)}&projectId=${encodeURIComponent(settings.projectId)}`);
    window.__country = res.country || '';
    $('queries').value = (res.queries || []).join('\n');
    $('queriesFrom').textContent = `Suggested from ${res.from} — edit these, one search per line.`;
  } catch (e) {
    $('queriesFrom').textContent = `Type your own searches, one per line. (${e.message})`;
  }
}

/** One geography, chosen once — both views are answers that depend on it. */
async function setGeo(value) {
  $('geo').value = value;
  $('geoPage').value = value;
  await chrome.storage.local.set({ geo: value });
}

function setMode(next) {
  mode = next;
  for (const b of document.querySelectorAll('.mode')) b.classList.toggle('on', b.dataset.mode === next);
  void chrome.storage.local.set({ mode: next });
}

async function boot() {
  show('loading-state', { title: 'Getting ready…', sub: 'Checking your portal and clients' });
  try {
    const got = await chrome.storage.local.get(['actor', 'api', 'projectId', 'mode', 'geo']);
    settings = { actor: got.actor || '', api: got.api || DEFAULT_API, projectId: got.projectId || '' };
    if (got.mode === 'run' || got.mode === 'page') setMode(got.mode);
    $('geo').value = got.geo || '';
    $('geoPage').value = got.geo || '';

    if (!settings.actor) {
      $('api').value = settings.api;
      $('site-url').textContent = 'Sign in';
      return show('setup');
    }

    // Asked before anything else: a dead worker is the one failure that used to present as
    // an empty client list rather than as itself.
    await send({ type: 'ping' });
    const st = await send({ type: 'state' });
    await loadClients();

    // A run in progress outranks the remembered mode — it is the thing actually happening,
    // and hiding it behind a tab is how somebody starts a second one.
    if (st && (st.status === 'running' || st.status === 'paused')) { setMode('run'); return render(st); }
    if (mode === 'run') {
      $('site-url').textContent = 'Find accounts';
      if (st && st.status === 'done') return render(st);
      await loadQueries();
      return show('idle');
    }
    await inspectPage();
  } catch (e) {
    const [message, hint] = String(e.message || e).split('|');
    fail(message, hint);
  }
}

// ── events ────────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  // Only while the run view is showing: a live run must not redraw over the page you are
  // reading in the other tab.
  if (msg && msg.type === 'state' && mode === 'run') render(msg.state);
});

$('modes').addEventListener('click', (e) => {
  const btn = e.target.closest('.mode');
  if (!btn || btn.dataset.mode === mode) return;
  setMode(btn.dataset.mode);
  boot();
});

$('save').addEventListener('click', async () => {
  const actor = $('actor').value.trim();
  if (!actor) return;
  await chrome.storage.local.set({ actor, api: ($('api').value.trim() || DEFAULT_API).replace(/\/+$/, '') });
  boot();
});

$('retry').addEventListener('click', boot);
$('reset').addEventListener('click', async () => {
  await chrome.storage.local.remove(['actor', 'api', 'projectId']);
  boot();
});

for (const id of ['geo', 'geoPage']) {
  $(id).addEventListener('change', async () => {
    await setGeo($(id).value);
    if (mode === 'page') inspectPage();
  });
}

for (const id of ['client', 'client2']) {
  $(id).addEventListener('change', async () => {
    settings.projectId = $(id).value;
    $('client').value = settings.projectId;
    $('client2').value = settings.projectId;
    await chrome.storage.local.set({ projectId: settings.projectId });
    // Both views are answers about a client, so both are wrong the moment it changes.
    if (mode === 'page') inspectPage(); else loadQueries();
  });
}

$('pAdd').addEventListener('click', async () => {
  if (!pageVerdict || pageVerdict.standing !== 'new') return;
  const btn = $('pAdd');
  btn.disabled = true;
  btn.textContent = 'Adding…';
  try {
    await api('/api/accounts-finder/add', {
      actor: settings.actor, projectId: settings.projectId,
      domain: pageVerdict.domain, company: pageVerdict.company,
      industry: pageVerdict.industry, country: pageVerdict.country,
    });
    btn.textContent = 'Added';
    $('pAddNote').textContent = "Filed into this client's Data Building.";
  } catch (e) {
    btn.disabled = false;
    btn.textContent = 'Add to Data Building';
    $('pAddNote').textContent = String(e.message || e).split('|')[0];
  }
});

$('start').addEventListener('click', async () => {
  const queries = $('queries').value.split('\n').map((q) => q.trim()).filter(Boolean);
  if (!queries.length) return;
  $('start').disabled = true;
  try {
    const st = await send({
      type: 'start', actor: settings.actor, api: settings.api,
      projectId: settings.projectId,
      clientName: ($('client2').selectedOptions[0] || {}).textContent || '',
      country: window.__country || '', queries, geo: $('geo').value || '',
      strictKeywords: $('strict').checked,
      // Blank means no target: run until the search runs dry. It is what the researcher
      // asked for, not a ceiling the extension imposes.
      target: Number($('target').value) || 0,
    });
    if (st && st.error) { $('queriesFrom').textContent = st.error; return; }
    render(st);
  } catch (e) {
    const [message, hint] = String(e.message || e).split('|');
    fail(message, hint);
  } finally {
    $('start').disabled = false;
  }
});

$('stop').addEventListener('click', async () => render(await send({ type: 'stop' })));
$('resume').addEventListener('click', async () => render(await send({ type: 'resume' })));
$('again').addEventListener('click', async () => { await loadQueries(); show('idle'); });

$('saveCsv').addEventListener('click', async () => {
  const btn = $('saveCsv');
  btn.disabled = true;
  try {
    const { run_csv: csv } = await chrome.storage.local.get('run_csv');
    if (!csv) { $('addNote').textContent = 'Nothing to download.'; btn.disabled = false; return; }
    const client = ($('client2').selectedOptions[0] || {}).textContent || 'accounts';
    // A BOM, or Excel opens a UTF-8 CSV as mojibake — company names are exactly where
    // that shows.
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${client.replace(/[^a-zA-Z0-9]+/g, '_')}_accounts_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    $('addNote').textContent = 'Saved to your downloads.';
  } catch (e) {
    $('addNote').textContent = String(e.message || e);
  } finally {
    btn.disabled = false;
  }
});

$('addAll').addEventListener('click', async () => {
  const btn = $('addAll');
  btn.disabled = true;
  btn.textContent = 'Adding…';
  try {
    const res = await send({ type: 'addAll' });
    btn.textContent = `Added ${res.added}`;
    $('addNote').textContent = res.failed && res.failed.length
      ? `${res.failed.length} could not be added: ${res.failed[0]}`
      : "Filed into this client's Data Building.";
  } catch (e) {
    btn.disabled = false;
    btn.textContent = 'Add them to Data Building';
    $('addNote').textContent = String(e.message || e).split('|')[0];
  }
});

boot();
