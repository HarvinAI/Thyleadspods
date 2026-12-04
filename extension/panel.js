const DEFAULT_API = 'https://portal-thyleads.com';

function portalUrl(raw) {
  let v = String(raw || '').trim().replace(/\/+$/, '');
  if (!v) return DEFAULT_API;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  if (/^https?:\/\/(www\.)?harvin\.ai$/i.test(v)) return 'https://harvin.ai/dashboard';
  return v;
}

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VIEWS = ['loading', 'error', 'setup', 'result'];
function show(id) {
  for (const v of VIEWS) $(v).classList.toggle('hidden', v !== id);
}

let settings = { actor: '', api: DEFAULT_API };

(async () => {
  const { theme } = await chrome.storage.local.get('theme');
  const dark = theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.body.classList.toggle('dark', dark);
})();

$('theme-btn').addEventListener('click', () => {
  const dark = document.body.classList.toggle('dark');
  void chrome.storage.local.set({ theme: dark ? 'dark' : 'light' });
});

function fail(message, hint) {
  $('error-text').textContent = message;
  $('error-hint').textContent = hint || '';
  show('error');
}

async function post(path, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch(settings.api + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    const json = await res.json().catch(() => ({}));
    if (res.status === 404 && !json.error) throw new Error(`${settings.api} isn't a Harvin portal.|Press Change account and check the portal address (default ${DEFAULT_API}).`);
    if (!res.ok) throw new Error(json.error || `The portal answered ${res.status}.`);
    return json;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The scan took too long.|Try again in a moment.');
    if (e instanceof TypeError) throw new Error(`Couldn't reach ${settings.api}.|Check your connection, then try again.`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function readTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:/.test(tab.url || '')) throw new Error('Open a website to scan it.|Harvin reads http and https pages.');
  const [hit] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const meta = {};
      document.querySelectorAll('meta[content]').forEach((m) => {
        const k = (m.getAttribute('name') || m.getAttribute('property') || '').toLowerCase();
        if (k) meta[k] = m.getAttribute('content');
      });
      const checks = [
        ['shopify', () => window.Shopify], ['stripe', () => window.Stripe], ['razorpay', () => window.Razorpay],
        ['payu', () => window.bolt || window.PayU], ['cashfree', () => window.Cashfree], ['clevertap', () => window.clevertap],
        ['moengage', () => window.moe || window.Moengage], ['webengage', () => window.webengage],
        ['klaviyo', () => window.klpiframe || document.querySelector('[class*=klaviyo]')], ['intercom', () => window.Intercom],
        ['hubspot', () => window.HubSpotConversations || window._hsq], ['gtm', () => window.gtag || window.google_tag_manager],
        ['dataLayer', () => window.dataLayer], ['facebookPixel', () => window.fbq], ['tiktokPixel', () => window.ttq],
        ['pinterest', () => window.pintrk], ['hotjar', () => window.hj || window._hjSettings], ['clarity', () => window.clarity],
        ['mixpanel', () => window.mixpanel], ['amplitude', () => window.amplitude], ['segment', () => window.analytics && window.analytics.identify],
      ];
      const jsGlobals = {};
      for (const [k, probe] of checks) { try { if (probe()) jsGlobals[k] = true; } catch (e) { jsGlobals[k] = false; } }
      let networkUrls = [];
      try { networkUrls = performance.getEntriesByType('resource').map((e) => e.name).slice(0, 400); } catch (e) { networkUrls = []; }
      let cookies = '';
      try { cookies = document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter(Boolean).map((n) => `${n}=`).join('; '); } catch (e) { cookies = ''; }
      return {
        url: location.href, title: document.title || '', meta, jsGlobals, networkUrls, cookies,
        html: document.documentElement.outerHTML.replace(/<script(?![^>]*\bsrc\b)[^>]*>[\s\S]*?<\/script>/gi, '').slice(0, 600000),
        scriptSrcs: [...document.querySelectorAll('script[src]')].map((s) => s.src).slice(0, 200),
      };
    },
  });
  return hit && hit.result;
}

const iconSources = (domain) => [
  { src: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`, ok: (w) => w > 16 },
  { src: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`, ok: (w) => w !== 48 },
];

function logoEl(domain, letter, color, cls) {
  const box = document.createElement('span');
  box.className = cls;
  const fallback = () => {
    box.replaceChildren();
    box.textContent = letter;
    if (color) box.style.background = color;
  };
  const sources = domain ? iconSources(domain) : [];
  const next = (i) => {
    if (i >= sources.length) return fallback();
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => (sources[i].ok(img.naturalWidth) ? box.replaceChildren(img) : next(i + 1)), { once: true });
    img.addEventListener('error', () => next(i + 1), { once: true });
    img.src = sources[i].src;
  };
  next(0);
  return box;
}

const FACTS = [
  ['category', 'Category'], ['subCategory', 'Sub-category'], ['businessModel', 'Business model'],
  ['appPresence', 'App presence'], ['offlineStores', 'Offline stores'], ['region', 'Region'],
];

function render(data) {
  const f = data.facts || {};
  const name = f.name || data.domain;

  const logo = $('c-logo');
  logo.replaceChildren(logoEl(data.domain, (name[0] || '?').toUpperCase(), '', 'company-logo-inner'));
  $('c-name').textContent = name;
  $('c-domain').textContent = data.domain;
  $('c-domain').href = `https://${data.domain}`;
  $('c-known').textContent = f.knownFor || '';

  $('facts').innerHTML = FACTS.map(([key, label]) => {
    const v = f[key] && f[key] !== 'Unknown' ? f[key] : '';
    return `<div class="fact"><div class="fact-label">${esc(label)}</div><div class="fact-value${v ? '' : ' unknown'}">${esc(v || 'Not known')}</div></div>`;
  }).join('');

  const tech = data.tech || { count: 0, groups: [] };
  $('t-count').textContent = tech.count ? `${tech.count} detected` : '';
  const body = $('t-body');
  body.replaceChildren();
  if (!tech.count) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = tech.blocked ? "The site blocked a full read, so no technologies could be detected." : 'No technologies detected on this page.';
    body.appendChild(p);
  }
  const cols = [document.createElement('div'), document.createElement('div')];
  const weight = [0, 0];
  for (const c of cols) c.className = 'stack-col';
  for (const g of tech.groups || []) {
    const group = document.createElement('section');
    group.className = 'group';
    group.innerHTML = `<h3 class="group-name">${esc(g.category)}</h3>`;
    const list = document.createElement('ul');
    list.className = 'techs';
    for (const t of g.items) {
      const row = document.createElement('li');
      row.className = 'tech';
      row.title = t.version ? `${t.name} ${t.version}` : t.name;
      row.appendChild(logoEl(t.logo, (t.name[0] || '?').toUpperCase(), t.color, 'tech-logo'));
      row.insertAdjacentHTML('beforeend', `<span class="tech-name">${esc(t.name)}</span>${t.version ? `<span class="tech-ver">${esc(t.version)}</span>` : ''}`);
      list.appendChild(row);
    }
    group.appendChild(list);
    const i = weight[0] <= weight[1] ? 0 : 1;
    cols[i].appendChild(group);
    weight[i] += 1.6 + g.items.length;
  }
  if (tech.count) body.append(...cols);
  show('result');
}

async function scan() {
  show('loading');
  try {
    const evidence = await readTab();
    const res = await post('/api/extension/scan', { actor: settings.actor, evidence });
    render(res);
  } catch (e) {
    const [message, hint] = String(e.message || e).split('|');
    fail(message, hint);
  }
}

async function boot() {
  const got = await chrome.storage.local.get(['actor', 'api']);
  settings = { actor: got.actor || '', api: portalUrl(got.api) };
  $('who').textContent = settings.actor;
  if (!settings.actor) {
    $('api').value = settings.api;
    return show('setup');
  }
  return scan();
}

$('refresh-btn').addEventListener('click', () => { if (settings.actor) scan(); });
$('retry').addEventListener('click', boot);
$('signout').addEventListener('click', async () => {
  await chrome.storage.local.remove(['actor', 'api']);
  boot();
});
$('save').addEventListener('click', async () => {
  const actor = $('actor').value.trim().toLowerCase();
  if (!actor) return $('actor').focus();
  await chrome.storage.local.set({ actor, api: portalUrl($('api').value) });
  boot();
});
$('actor').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('save').click(); });

boot();
