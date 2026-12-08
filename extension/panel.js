const API = chrome.runtime.getManifest().update_url ? 'https://harvin.ai/dashboard' : 'http://localhost:3100/dashboard';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VIEWS = ['loading', 'error', 'signin', 'contact', 'idle', 'result'];
function show(id) {
  for (const v of VIEWS) $(v).classList.toggle('hidden', v !== id);
}
function loading(title, sub) {
  $('loading-title').textContent = title;
  $('loading-sub').textContent = sub || '';
  show('loading');
}
function fail(message, hint) {
  $('error-text').textContent = message;
  $('error-hint').textContent = hint || '';
  show('error');
}
function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 1600);
}

let session = { token: '', email: '', name: '', reveals: false };
let device = '';
let trial = null;
let windowId = null;
let myTabId = null;
let current = { kind: '', key: '', profile: null, state: null };
let pollTimer = null;
let seq = 0;

(async () => {
  const { theme } = await chrome.storage.local.get('theme');
  const dark = theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.body.classList.toggle('dark', dark);
})();

$('theme-btn').addEventListener('click', () => {
  const dark = document.body.classList.toggle('dark');
  void chrome.storage.local.set({ theme: dark ? 'dark' : 'light' });
});

class SignedOut extends Error {}
class NeedLogin extends Error {}

async function call(path, body, timeoutMs = 60000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (session.token) headers.Authorization = `Bearer ${session.token}`;
    else if (device) headers['X-Harvin-Device'] = device;
    const res = await fetch(API + path, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401 && session.token) throw new SignedOut(json.error || 'Signed out');
    if (json.trial) setTrial(json.trial);
    if (json.needLogin) throw new NeedLogin(json.error || 'Sign in to Harvin AI to keep going.');
    if (res.status === 404 && !json.error) throw new Error('Harvin AI is updating.|Try again in a minute.');
    if (!res.ok) throw new Error(json.error || `The portal answered ${res.status}.`);
    return json;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Harvin AI took too long to answer.|Try again in a moment.');
    if (e instanceof TypeError) throw new Error('Couldn\'t reach Harvin AI.|Check your connection, then try again.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function splitMsg(e) {
  const [message, hint] = String((e && e.message) || e).split('|');
  return { message, hint };
}

async function handle(e) {
  if (e instanceof SignedOut) return signOut(true);
  if (e instanceof NeedLogin) return askSignin(e.message);
  const { message, hint } = splitMsg(e);
  fail(message, hint);
}

async function activeTab() {
  if (myTabId != null) return chrome.tabs.get(myTabId).catch(() => null);
  const [tab] = await chrome.tabs.query({ active: true, windowId: windowId ?? chrome.windows.WINDOW_ID_CURRENT });
  return tab || null;
}

const SITES = ['https://*/*', 'http://*/*'];
const canReadSites = () => chrome.permissions.contains({ origins: SITES }).catch(() => false);
const isProfile = (url) => /^https:\/\/([a-z]+\.)?linkedin\.com\/in\/[^/?#]+/i.test(url || '');
const isLinkedIn = (url) => /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(url || '');
const slugOf = (url) => { const m = String(url || '').match(/linkedin\.com\/in\/([^/?#]+)/i); return m ? decodeURIComponent(m[1]).toLowerCase() : ''; };

function readProfile() {
  const txt = (el) => (el && el.textContent ? el.textContent : '').replace(/\s+/g, ' ').trim();
  const fromTitle = String(document.title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
  const main = document.querySelector('main') || document.body;
  const heads = [...main.querySelectorAll('h1, h2')];
  const head = heads.find((h) => fromTitle && txt(h) === fromTitle) || main.querySelector('h1');
  const name = txt(head) || fromTitle;
  const ci = main.querySelector('a[href*="/overlay/contact-info"]');
  let top = head;
  if (head && ci) { while (top && !top.contains(ci)) top = top.parentElement; }
  else if (head) { for (let i = 0; i < 4 && top.parentElement; i++) top = top.parentElement; }
  if (!top) top = main;
  const skip = (t) => !t || t === name || t === '·' || /^contact info$/i.test(t) || /^(he|she|they|ze|xe)\s*\/\s*\w+/i.test(t) || /\b(connections?|followers?)\b/i.test(t) || /^·?\s*\d(st|nd|rd|th)\+?$/i.test(t) || /^(message|connect|follow|following|pending|more|open to|add section|enhance profile|resources|view in sales navigator)$/i.test(t);
  const leaves = [...top.querySelectorAll('p, span, div, button, a')].filter((e) => !e.querySelector('p, span, div, button, a') && !e.closest('h1, h2'));
  const lines = [];
  for (const e of leaves) { const t = txt(e); if (!skip(t) && !lines.includes(t)) lines.push(t); }
  const headline = txt(top.querySelector('.text-body-medium')) || lines[0] || '';
  const btn = [...top.querySelectorAll('button')].map((b) => txt(b)).find((t) => t && !skip(t) && t !== headline && t.length < 80) || '';
  const place = txt(top.querySelector('span.text-body-small.inline.t-black--light.break-words')) || [...lines].reverse().find((t) => t !== headline && t !== btn && /,/.test(t) && t.length < 90) || '';
  let company = '';
  const cur = document.querySelector('button[aria-label^="Current company"], a[aria-label^="Current company"]');
  if (cur) company = String(cur.getAttribute('aria-label') || '').replace(/^Current company:\s*/i, '').replace(/\.\s*Click.*$/i, '').trim();
  if (!company) company = btn || lines.find((t) => t !== headline && t !== place && t.length < 80) || '';
  company = company.replace(/\s*\+\s*\d+\s+more$/i, '').trim();
  let title = '';
  if (/ at /i.test(headline)) {
    const [t, c] = headline.split(/ at /i);
    title = t.split('|')[0].trim();
    if (!company && c) company = c.split('|')[0].trim();
  }
  let photo = '';
  const pics = [...main.querySelectorAll('img')].filter((i) => /media\.licdn\.com\/.*profile-(display|framed)photo/.test(i.src || ''));
  pics.sort((a, b) => (b.naturalWidth || b.width) - (a.naturalWidth || a.width));
  if (pics[0] && (pics[0].naturalWidth || pics[0].width) >= 64) photo = pics[0].src;
  return { url: location.href.split('?')[0], name, headline, title, company, companyUrl: '', location: place, photo, ready: !!txt(head) };
}

async function scrapeProfile(tab) {
  const want = slugOf(tab.url);
  for (let i = 0; i < 8; i++) {
    const [hit] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readProfile });
    const p = hit && hit.result;
    if (p && p.ready && slugOf(p.url) === want) return p;
    await new Promise((r) => setTimeout(r, 600));
  }
  return { url: tab.url.split('?')[0], name: '', headline: '', title: '', company: '', companyUrl: '', location: '', photo: '' };
}

const ICONS = {
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
  briefcase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.1.7 3.5 2.7 3.5 5.7"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
};

function renderPerson(p) {
  const initials = (p.name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const av = $('p-avatar');
  av.replaceChildren();
  av.textContent = initials || '?';
  if (p.photo) {
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => av.replaceChildren(img), { once: true });
    img.src = p.photo;
  }
  $('p-name').textContent = p.name || 'LinkedIn member';
  $('p-headline').textContent = p.headline || '';
  const rows = [];
  if (p.title) rows.push(`<div class="meta-row">${ICONS.briefcase}<span>${esc(p.title)}</span></div>`);
  if (p.company) rows.push(`<div class="meta-row">${ICONS.building}${p.companyUrl ? `<a href="${esc(p.companyUrl)}" target="_blank" rel="noopener">${esc(p.company)}</a>` : `<span>${esc(p.company)}</span>`}</div>`);
  if (p.location) rows.push(`<div class="meta-row">${ICONS.pin}<span>${esc(p.location)}</span></div>`);
  $('p-meta').innerHTML = rows.join('');
}

function creditsText(n) {
  const v = Number(n) || 0;
  return `${v % 1 ? v.toFixed(1) : v.toLocaleString()} credit${v === 1 ? '' : 's'}`;
}

const left = (k) => (trial && trial[k] ? Math.max(0, trial[k].limit - trial[k].used) : 0);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function setTrial(t) {
  trial = t;
  if (session.token) return;
  const el = $('credits');
  el.textContent = `${left('searches')} free lookup${left('searches') === 1 ? '' : 's'} left`;
  el.title = `Free without signing in: ${plural(left('searches'), 'lookup', 'lookups')}, ${plural(left('emails'), 'email', 'emails')} and ${plural(left('phones'), 'phone number', 'phone numbers')} left`;
  el.classList.remove('hidden');
  $('who').textContent = `Free: ${plural(left('emails'), 'email', 'emails')} and ${plural(left('phones'), 'phone number', 'phone numbers')} left`;
}

function setCredits(wallet) {
  const el = $('credits');
  if (!session.token) return;
  if (!wallet) return el.classList.add('hidden');
  el.textContent = creditsText(Math.floor(Number(wallet.balance) || 0));
  el.title = wallet.freeReveals ? `${wallet.freeReveals} free reveal${wallet.freeReveals === 1 ? '' : 's'} left` : 'Credits left for your workspace';
  el.classList.remove('hidden');
}

function rowHtml(kind, st, cost, busy) {
  const label = kind === 'email' ? 'Email' : 'Phone';
  const icon = kind === 'email' ? ICONS.mail : ICONS.phone;
  const status = st ? st.status : '';
  if (status === 'revealed' && st.value) {
    const href = kind === 'email' ? `mailto:${st.value}` : `tel:${st.value.replace(/[^\d+]/g, '')}`;
    return `<div class="r-icon ok">${icon}</div><div class="r-body"><div class="r-label">${label}</div><a class="r-value" href="${esc(href)}" style="text-decoration:none">${esc(st.value)}</a></div>
      <div class="r-actions"><button class="icon-btn" data-copy="${esc(st.value)}" title="Copy" aria-label="Copy ${label.toLowerCase()}">${ICONS.copy}</button></div>`;
  }
  if (busy || status === 'pending') {
    return `<div class="r-icon">${icon}</div><div class="r-body"><div class="r-label">${label}</div><div class="r-value dim">${status === 'pending' ? 'Still searching. This can take a few minutes…' : 'Looking it up…'}</div></div>
      <div class="r-actions"><span class="mini-spin" style="color:var(--brand)"></span></div>`;
  }
  if (status === 'not_found') {
    return `<div class="r-icon">${icon}</div><div class="r-body"><div class="r-label">${label}</div><div class="r-value dim">No ${kind === 'email' ? 'email' : 'phone number'} found. You weren't charged.</div></div>
      <div class="r-actions"><button class="btn ghost sm" data-reveal="${kind}" data-retry="1">Try again</button></div>`;
  }
  const sample = kind === 'email' ? 'name@company.com' : '+1 555 010 0000';
  const blurred = `<div class="r-icon">${icon}</div><div class="r-body"><div class="r-label">${label}</div><div class="r-value blur">${sample}</div></div>`;
  if (!session.token) {
    const n = left(kind === 'email' ? 'emails' : 'phones');
    if (n <= 0) return `${blurred}<div class="r-actions"><button class="btn primary sm" data-signin="1">Sign in to reveal</button></div>`;
    return `${blurred}<div class="r-actions"><button class="btn primary sm" data-reveal="${kind}">Reveal · Free (${n} left)</button></div>`;
  }
  if (!session.reveals) {
    return `<div class="r-icon">${icon}</div><div class="r-body"><div class="r-label">${label}</div><div class="r-value dim">Needs a Harvin AI workspace account</div></div>`;
  }
  return `${blurred}<div class="r-actions"><button class="btn primary sm" data-reveal="${kind}">Reveal${cost ? ` · ${creditsText(cost)}` : ''}</button></div>`;
}

function renderReveals(busy = {}) {
  const s = current.state || { revealed: {}, costs: {} };
  const rev = s.revealed || {};
  $('row-email').innerHTML = rowHtml('email', rev.email, s.costs && s.costs.email, busy.email);
  $('row-phone').innerHTML = rowHtml('phone', rev.phone, s.costs && s.costs.phone, busy.phone);
  const open = (k) => !rev[k] || (rev[k].status !== 'revealed' && rev[k].status !== 'pending' && rev[k].status !== 'not_found');
  const canBoth = session.token ? session.reveals : left('emails') > 0 && left('phones') > 0;
  $('reveal-both').classList.toggle('hidden', !canBoth || busy.email || busy.phone || !(open('email') && open('phone')));
  const pending = rev.phone && rev.phone.status === 'pending' || rev.email && rev.email.status === 'pending';
  clearTimeout(pollTimer);
  if (pending) pollTimer = setTimeout(() => refreshState(current.key), 8000);
}

async function refreshState(key) {
  if (!current.profile || key !== current.key) return;
  try {
    const s = await call('/api/extension/contact', { action: 'lookup', profile: current.profile });
    if (key !== current.key) return;
    current.state = s;
    setCredits(s.wallet);
    renderReveals();
  } catch (e) {
    if (e instanceof SignedOut) return signOut(true);
  }
}

async function doReveal(kinds, retry) {
  const key = current.key;
  const busy = {};
  for (const k of kinds) busy[k] = true;
  renderReveals(busy);
  $('contact-note').textContent = '';
  for (const kind of kinds) {
    try {
      const r = await call('/api/extension/contact', { action: 'reveal', kind, retry: !!retry, profile: current.profile }, 90000);
      if (key !== current.key) return;
      current.state.revealed = current.state.revealed || {};
      current.state.revealed[kind] = { status: r.status, value: r.value || '', flag: '' };
      if (session.token && typeof r.balance === 'number') setCredits({ balance: r.balance, freeReveals: current.state.wallet && current.state.wallet.freeReveals });
      if (r.status === 'no_credits') $('contact-note').textContent = r.message || 'Your workspace is out of credits. Top up in Harvin AI to reveal more.';
    } catch (e) {
      if (e instanceof SignedOut) return signOut(true);
      if (e instanceof NeedLogin) { delete busy[kind]; renderReveals(busy); return askSignin(e.message); }
      if (key === current.key) $('contact-note').textContent = splitMsg(e).message;
    }
    delete busy[kind];
    if (key === current.key) renderReveals(busy);
  }
  if (key === current.key) void refreshState(key);
}

$('contact').addEventListener('click', (e) => {
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    void navigator.clipboard.writeText(copy.getAttribute('data-copy')).then(() => toast('Copied'));
    return;
  }
  if (e.target.closest('[data-signin]')) return askSignin('');
  const btn = e.target.closest('[data-reveal]');
  if (btn) void doReveal([btn.getAttribute('data-reveal')], btn.hasAttribute('data-retry'));
});
$('reveal-both').addEventListener('click', () => doReveal(['email', 'phone']));

const tenure = (m) => {
  if (!m) return '';
  const y = Math.floor(m / 12);
  const r = m % 12;
  return [y ? `${y} yr${y === 1 ? '' : 's'}` : '', r ? `${r} mo${r === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ');
};
const num = (n) => (Number(n) || 0).toLocaleString();
const link = (href, text) => (href ? `<a href="${esc(/^https?:/i.test(href) ? href : `https://${href}`)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));

function longText(text, cls = 'd-text') {
  if (!text) return '';
  const long = text.length > 280 || text.split('\n').length > 4;
  return `<div class="${cls}${long ? ' clamp' : ''}">${esc(text)}</div>${long ? '<button class="d-more" data-more="1">Show more</button>' : ''}`;
}

function card(title, count, inner) {
  return `<div class="card"><div class="card-head"><span class="card-title">${esc(title)}</span>${count ? `<span class="d-count">${esc(count)}</span>` : ''}</div>${inner}</div>`;
}

function renderDetails(d) {
  const box = $('p-details');
  if (!d) { box.innerHTML = ''; return; }
  const parts = [];
  if (d.about) parts.push(card('About', '', `<div class="d-body">${longText(d.about)}</div>`));
  if (d.jobs && d.jobs.length) {
    const rows = d.jobs.map((j, i) => {
      const dates = [j.start || '', j.current ? 'Present' : j.end || ''].filter(Boolean).join(' – ');
      const sub = [dates, tenure(j.months)].filter(Boolean).join(' · ');
      const where = [j.location, j.arrangement, j.contract].filter(Boolean).join(' · ');
      return `<div class="job"><span class="job-logo" data-logo="${i}"></span><div class="job-main">
        <div class="job-title">${esc(j.title || 'Role not listed')}${j.current ? '<span class="now">Current</span>' : ''}</div>
        <div class="job-co">${link(j.companyLinkedin, j.company || 'Company not listed')}</div>
        ${sub ? `<div class="job-sub">${esc(sub)}</div>` : ''}${where ? `<div class="job-sub">${esc(where)}</div>` : ''}
        ${longText(j.description)}</div></div>`;
    }).join('');
    parts.push(card('Experience', `${d.jobs.length} role${d.jobs.length === 1 ? '' : 's'}`, rows));
  }
  if (d.education && d.education.length) {
    const rows = d.education.map((e) => {
      const dates = [e.start, e.end].filter(Boolean).join(' – ');
      return `<div class="job"><span class="job-logo">${esc((e.school[0] || '?').toUpperCase())}</span><div class="job-main">
        <div class="job-title">${esc(e.school)}</div>${e.degree ? `<div class="job-co">${esc(e.degree)}</div>` : ''}${dates ? `<div class="job-sub">${esc(dates)}</div>` : ''}</div></div>`;
    }).join('');
    parts.push(card('Education', '', rows));
  }
  const chipList = (xs) => `<div class="chips">${xs.map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>`;
  const sk = [];
  if (d.skills && d.skills.length) sk.push(`<div class="d-label">Skills</div>${chipList(d.skills)}`);
  if (d.certifications && d.certifications.length) sk.push(`<div class="d-label">Certifications</div>${chipList(d.certifications)}`);
  if (sk.length) parts.push(card('Skills and certifications', '', `<div class="d-body">${sk.join('')}</div>`));
  const c = d.company;
  if (c && c.name) {
    const facts = [
      ['Industry', c.industry], ['Company type', c.type], ['Company size', c.size ? `${c.size} employees` : ''], ['Revenue', c.revenue],
      ['Founded', c.founded ? String(c.founded) : ''], ['Headquarters', c.hq], ['Region', c.region],
      ['On LinkedIn', c.employeesOnLinkedin ? `${num(c.employeesOnLinkedin)} employees` : ''], ['Followers', c.followers ? num(c.followers) : ''],
      ['Email provider', c.emailProvider],
    ].filter(([, v]) => v);
    const links = [c.website || c.domain ? link(c.website || c.domain, c.domain || c.website) : '', c.linkedin ? link(c.linkedin, 'LinkedIn') : ''].filter(Boolean).join('');
    const spec = c.specialties && c.specialties.length ? `<div class="d-label" style="margin-top:12px">Specialties</div>${chipList(c.specialties)}` : '';
    parts.push(card('Company', '', `<div class="co-head"><span class="job-logo" data-co="1"></span><div><div class="co-name">${esc(c.name)}</div><div class="co-links">${links}</div></div></div>
      ${c.about || spec ? `<div class="d-body">${longText(c.about)}${spec}</div>` : ''}
      ${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div class="fact"><div class="fact-label">${esc(k)}</div><div class="fact-value">${esc(v)}</div></div>`).join('')}</div>` : ''}`));
  }
  box.innerHTML = parts.join('');
  box.querySelectorAll('[data-logo]').forEach((el) => {
    const j = d.jobs[Number(el.getAttribute('data-logo'))];
    el.replaceWith(logoEl(j.domain || (j.current && c ? c.domain : ''), (j.company[0] || '?').toUpperCase(), '', 'job-logo'));
  });
  const co = box.querySelector('[data-co]');
  if (co) co.replaceWith(logoEl(c.domain, (c.name[0] || '?').toUpperCase(), '', 'job-logo'));
}

function mergePerson(p, d) {
  if (!d) return;
  const cur = (d.jobs || []).find((j) => j.current) || (d.jobs || [])[0];
  const next = {
    ...p,
    name: p.name || d.name,
    headline: p.headline || d.headline,
    title: p.title || (cur && cur.title) || '',
    company: p.company || (cur && cur.company) || '',
    companyUrl: (cur && cur.companyLinkedin) || p.companyUrl || '',
    location: p.location || d.location,
    photo: p.photo || d.photo,
    companyDomain: (cur && cur.domain) || '',
  };
  if (current.kind === 'contact') current.person = next;
  renderPerson(next);
  if (d.connections) $('p-meta').insertAdjacentHTML('beforeend', `<div class="meta-row">${ICONS.people}<span>${num(d.connections)} connections</span></div>`);
}

async function loadDetails(p, profile, my) {
  $('p-details').innerHTML = '<div class="d-loading"><span class="mini-spin"></span>Loading full profile…</div>';
  try {
    const r = await call('/api/extension/contact', { action: 'details', profile });
    if (my !== seq) return;
    if (!r.profile) { $('p-details').innerHTML = '<p class="note">Harvin AI has no more details on this person yet.</p>'; return; }
    mergePerson(p, r.profile);
    renderDetails(r.profile);
  } catch (e) {
    if (my !== seq) return;
    $('p-details').innerHTML = '';
    if (e instanceof SignedOut) signOut(true);
  }
}

$('p-details').addEventListener('click', (e) => {
  const more = e.target.closest('[data-more]');
  if (!more) return;
  const text = more.previousElementSibling;
  const open = text.classList.toggle('clamp');
  more.textContent = open ? 'Show more' : 'Show less';
});

async function showContact(tab) {
  const my = ++seq;
  const slug = slugOf(tab.url);
  if (current.kind === 'contact' && current.slug === slug && !$('contact').classList.contains('hidden')) return;
  loading('Reading this profile…', 'Checking what Harvin AI already has for this person');
  try {
    const p = await scrapeProfile(tab);
    if (my !== seq) return;
    const profile = { linkedin: p.url, name: p.name, title: p.title || p.headline, company: p.company, location: p.location };
    current = { kind: 'contact', slug, key: `${slug}`, profile, person: p, state: { revealed: {}, costs: {} } };
    $('wl-person-done').replaceChildren();
    wlSaved('people', false);
    renderPerson(p);
    $('p-details').innerHTML = '';
    $('contact-note').textContent = '';
    renderReveals();
    show('contact');
    if (session.token && !session.reveals) {
      $('contact-note').textContent = 'Email and phone reveals need a Harvin AI workspace account. Sign in with your workspace email to use them.';
      return loadDetails(p, profile, my);
    }
    const s = await call('/api/extension/contact', { action: 'lookup', profile });
    if (my !== seq) return;
    current.state = s;
    setCredits(s.wallet);
    renderReveals();
    void loadDetails(p, profile, my);
  } catch (e) {
    if (my === seq) handle(e);
  }
}

function showIdle(title, sub, scanButton) {
  seq++;
  current = { kind: 'idle' };
  clearTimeout(pollTimer);
  $('idle-title').textContent = title;
  $('idle-sub').textContent = sub;
  $('scan-site').classList.toggle('hidden', !scanButton);
  show('idle');
}

async function route(auto) {
  const tab = await activeTab();
  if (!tab) return showIdle('Open a LinkedIn profile', 'Go to anyone\'s profile on LinkedIn and Harvin AI shows their email and phone number here.', false);
  if (isProfile(tab.url)) return showContact(tab);
  if (isLinkedIn(tab.url)) return showIdle('Open a LinkedIn profile', 'Open someone\'s profile (linkedin.com/in/…) and Harvin AI shows their email and phone number here.', false);
  if (current.kind === 'result' && current.tabId === tab.id && current.url === tab.url) return;
  if (session.token && /^https?:/.test(tab.url || '') && (await canReadSites())) return scanSite();
  if (auto === 'first' && session.token) return scanSite(true);
  return showIdle('Open a LinkedIn profile', 'Go to anyone\'s profile on LinkedIn to find their email and phone number, or look up the company behind this website.', true);
}

async function readTab() {
  const tab = await activeTab();
  if (!tab) throw new Error('Open a website to look it up.');
  let hit;
  try {
    [hit] = await chrome.scripting.executeScript({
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
  } catch (e) {
    throw new Error('Harvin AI can\'t read this page.|Chrome pages, the Web Store and some protected sites can\'t be read. On a normal website, press Look up this website and choose Allow.');
  }
  if (!hit || !hit.result || !/^https?:/.test(hit.result.url || '')) throw new Error('Open a website to look it up.|Harvin AI reads http and https pages.');
  return { tab, evidence: hit.result };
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

function renderCompany(data) {
  const f = data.facts || {};
  const name = f.name || data.domain;
  $('c-logo').replaceChildren(logoEl(data.domain, (name[0] || '?').toUpperCase(), '', 'company-logo-inner'));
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
    p.textContent = tech.blocked ? 'The site blocked a full read, so no technologies could be detected.' : 'No technologies detected on this page.';
    body.appendChild(p);
    return;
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
      const label = t.logo ? `<a class="tech-name" href="https://${esc(t.logo)}" target="_blank" rel="noopener">${esc(t.name)}</a>` : `<span class="tech-name">${esc(t.name)}</span>`;
      row.insertAdjacentHTML('beforeend', `${label}${t.version ? `<span class="tech-ver">${esc(t.version)}</span>` : ''}`);
      list.appendChild(row);
    }
    group.appendChild(list);
    const i = weight[0] <= weight[1] ? 0 : 1;
    cols[i].appendChild(group);
    weight[i] += 1.6 + g.items.length;
  }
  body.append(...cols);
}

let lastScan = null;

async function findSimilar() {
  if (!lastScan?.domain) return;
  if (!session.token) return askSignin('Sign in to Harvin AI to find similar companies.');
  const btn = $('find-similar');
  btn.disabled = true;
  $('similar-note').textContent = 'Reading what this company sells…';
  try {
    await call('/api/extension/lookalike', { evidence: lastScan.evidence }, 60000);
    await openPortal(`/data-building?mode=generate&lookalike=${encodeURIComponent(lastScan.domain)}`);
    $('similar-note').textContent = 'Opened in Harvin AI. Review the matches there and start the list.';
  } catch (e) {
    if (e instanceof SignedOut) return handle(e);
    $('similar-note').textContent = String(e?.message || 'Couldn\'t open similar companies.').split('|')[0];
  } finally {
    btn.disabled = false;
  }
}
$('find-similar').addEventListener('click', findSimilar);

async function scanSite(auto) {
  if (!session.token) return askSignin('Sign in to Harvin AI to look up companies and their tech stack.');
  const my = ++seq;
  clearTimeout(pollTimer);
  loading('Looking up this website…', 'Reading the company and its tech stack');
  try {
    const { tab, evidence } = await readTab();
    const res = await call('/api/extension/scan', { evidence });
    if (my !== seq) return;
    lastScan = { domain: res.domain, evidence, res };
    current = { kind: 'result', tabId: tab.id, url: tab.url };
    $('wl-company-done').replaceChildren();
    wlSaved('accounts', false);
    renderCompany(res);
    show('result');
  } catch (e) {
    if (my === seq && auto && !(e instanceof SignedOut)) return showIdle('Look up this website', 'See the company behind this site and its tech stack. Harvin AI asks once for permission to read websites.', true);
    if (my === seq) handle(e);
  }
}
$('scan-site').addEventListener('click', async () => {
  if (!session.token) return askSignin('Sign in to Harvin AI to look up companies and their tech stack.');
  if (!(await canReadSites())) {
    const ok = await chrome.permissions.request({ origins: SITES }).catch(() => false);
    if (!ok) return fail('Harvin AI needs permission to read websites.', 'Press Look up this website again and choose Allow.');
  }
  scanSite();
});

let wl = null;

function wlItem(type) {
  if (type === 'accounts') {
    const r = lastScan && lastScan.res;
    if (!r) return null;
    const f = r.facts || {};
    const known = (v) => (v && v !== 'Unknown' ? v : '');
    const tech = [];
    for (const g of (r.tech && r.tech.groups) || []) for (const t of g.items || []) if (t.name) tech.push(t.name);
    return {
      label: f.name || r.domain,
      item: {
        domain: r.domain, name: f.name || '', knownFor: f.knownFor || '', category: known(f.category), subCategory: known(f.subCategory),
        businessModel: known(f.businessModel), appPresence: known(f.appPresence), offlineStores: known(f.offlineStores), region: known(f.region), tech,
      },
    };
  }
  const p = current.kind === 'contact' && current.person;
  if (!p) return null;
  const rev = (current.state && current.state.revealed) || {};
  const val = (k) => (rev[k] && rev[k].status === 'revealed' ? rev[k].value || '' : '');
  return {
    label: p.name || 'This person',
    item: {
      linkedin: p.url, name: p.name || '', headline: p.headline || '', title: p.title || '', company: p.company || '', companyDomain: p.companyDomain || '',
      companyLinkedin: p.companyUrl || '', location: p.location || '', photo: p.photo || '', email: val('email'), phone: val('phone'),
    },
  };
}

function wlMsg(text, bad, openId) {
  const el = $('wl-msg');
  el.classList.toggle('bad', !!bad);
  el.textContent = text || '';
  if (openId) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Open in Harvin AI';
    b.addEventListener('click', () => openWatchlist(openId, wl ? wl.type : 'accounts'));
    el.append(' ', b);
  }
}

function openWatchlist(id, type) {
  return openPortal(`/watchlists/${encodeURIComponent(id)}${type === 'people' ? '?type=people' : ''}`);
}

function renderWl() {
  const lists = wl.lists || [];
  const noun = wl.type === 'people' ? ['person', 'people'] : ['account', 'accounts'];
  $('wl-list').innerHTML = lists.length
    ? lists.map((w, i) => `<button type="button" class="wl-item" data-wl="${i}"${wl.busy ? ' disabled' : ''}><span class="wl-item-text"><span class="wl-item-name">${esc(w.name)}</span><span class="wl-item-count">${num(w.count)} ${w.count === 1 ? noun[0] : noun[1]}</span></span>${wl.busy === w.id ? '<span class="mini-spin" style="color:var(--brand)"></span>' : `<span class="wl-item-state${w.has ? ' on' : ''}">${w.has ? '✓ Added' : 'Add'}</span>`}</button>`).join('')
    : `<p class="sheet-empty">No ${wl.type === 'people' ? 'people' : 'account'} watchlists yet. Create one below.</p>`;
  $('wl-create').disabled = !!wl.busy;
}

function wlSaved(type, on) {
  const b = $(type === 'people' ? 'wl-person' : 'wl-company');
  b.classList.toggle('saved', on);
  b.lastChild.textContent = on ? 'Saved' : 'Add to watchlist';
}

function placeWl(type) {
  const r = $(type === 'people' ? 'wl-person' : 'wl-company').getBoundingClientRect();
  const box = document.querySelector('#wl-sheet .sheet');
  const top = Math.max(8, Math.round(r.bottom + 6));
  box.style.top = `${top}px`;
  box.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
  box.style.maxHeight = `${Math.max(220, window.innerHeight - top - 12)}px`;
}

function closeWl() {
  wl = null;
  $('wl-sheet').classList.add('hidden');
}

async function openWatchlists(type) {
  if (!session.token) return askSignin('Sign in to Harvin AI to save to watchlists.');
  const got = wlItem(type);
  if (!got) return;
  const my = { type, label: got.label, item: got.item, lists: null, busy: '' };
  wl = my;
  $('wl-title').textContent = type === 'people' ? 'Add person to a watchlist' : 'Add company to a watchlist';
  $('wl-sub').textContent = got.label;
  $('wl-label').textContent = type === 'people' ? 'Your people watchlists' : 'Your account watchlists';
  $('wl-name').value = '';
  $('wl-name').placeholder = type === 'people' ? 'New people watchlist name' : 'New account watchlist name';
  $('wl-create').disabled = false;
  wlMsg('');
  $('wl-list').innerHTML = '<p class="sheet-empty"><span class="mini-spin" style="display:inline-block;color:var(--brand)"></span></p>';
  $('wl-sheet').classList.remove('hidden');
  placeWl(type);
  try {
    const r = await call('/api/extension/watchlists', { action: 'list', type, item: got.item }, 20000);
    if (wl !== my) return;
    my.lists = r.watchlists || [];
    renderWl();
    if (!my.lists.length) $('wl-name').focus();
  } catch (e) {
    if (e instanceof SignedOut) { closeWl(); return signOut(true); }
    if (wl !== my) return;
    $('wl-list').innerHTML = '';
    wlMsg(splitMsg(e).message, true);
  }
}

async function wlAdd(target) {
  const my = wl;
  if (!my || my.busy) return;
  my.busy = target.id || 'new';
  wlMsg('');
  if (my.lists) renderWl();
  try {
    const r = await call('/api/extension/watchlists', { action: 'add', type: my.type, item: my.item, ...target }, 20000);
    if (wl !== my) return;
    my.lists = my.lists || [];
    let w = my.lists.find((x) => x.id === r.id);
    if (!w) { w = { id: r.id, name: r.name, count: r.count, has: true }; my.lists.unshift(w); }
    else { w.count = r.count; w.has = true; }
    if (r.created) $('wl-name').value = '';
    wlMsg(`${r.updated ? 'Updated in' : r.created ? 'Created' : 'Added to'} ${r.name}.`, false, r.id);
    const done = $(my.type === 'people' ? 'wl-person-done' : 'wl-company-done');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Open';
    b.addEventListener('click', () => openWatchlist(r.id, my.type));
    done.replaceChildren(`Saved to ${r.name} · `, b);
    wlSaved(my.type, true);
  } catch (e) {
    if (e instanceof SignedOut) { closeWl(); return signOut(true); }
    if (wl === my) wlMsg(splitMsg(e).message, true);
  } finally {
    my.busy = '';
    if (wl === my && my.lists) renderWl();
  }
}

$('wl-company').addEventListener('click', () => openWatchlists('accounts'));
$('wl-person').addEventListener('click', () => openWatchlists('people'));
$('wl-close').addEventListener('click', closeWl);
$('wl-sheet').addEventListener('click', (e) => {
  if (e.target === $('wl-sheet')) return closeWl();
  const row = e.target.closest('[data-wl]');
  if (!row || !wl || !wl.lists) return;
  const w = wl.lists[Number(row.getAttribute('data-wl'))];
  if (w) void wlAdd({ id: w.id });
});
$('wl-new').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('wl-name').value.trim();
  if (!name) { wlMsg('Enter a name for the new watchlist.', true); return $('wl-name').focus(); }
  void wlAdd({ name });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && wl) closeWl(); });
window.addEventListener('resize', () => { if (wl) placeWl(wl.type); });
document.querySelector('.main').addEventListener('scroll', () => { if (wl) closeWl(); }, { passive: true });

function signinError(text) {
  $('signin-error').textContent = text || '';
  $('signin-error').classList.toggle('hidden', !text);
}

function showSignin(step) {
  $('signin-start').classList.toggle('hidden', step !== 'start');
  $('signin-wait').classList.toggle('hidden', step !== 'wait');
  $('signout').classList.add('hidden');
  show('signin');
}

async function openPortal(path) {
  const tab = await activeTab();
  await chrome.tabs.create({ url: `${API}${path}`, ...(tab ? { openerTabId: tab.id, index: tab.index + 1 } : {}) });
}

function askSignin(reason) {
  seq++;
  clearTimeout(pollTimer);
  signinError('');
  $('signin-reason').textContent = reason || '';
  $('signin-reason').classList.toggle('hidden', !reason);
  $('signin-back').classList.remove('hidden');
  showSignin('start');
}

async function startSignin() {
  signinError('');
  await openPortal(`/extension/connect?ext=${chrome.runtime.id}`);
  showSignin('wait');
}

$('signin-btn').addEventListener('click', startSignin);
$('signin-again').addEventListener('click', startSignin);
$('signin-cancel').addEventListener('click', () => showSignin('start'));
$('signin-head').addEventListener('click', () => askSignin(''));
$('signin-back').addEventListener('click', () => { current = { kind: '' }; route(); });
$('signup-link').addEventListener('click', () => openPortal('/'));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.session) return;
  const next = changes.session.newValue;
  if (next && next.token && next.token !== session.token) void boot();
});

async function signOut(expired) {
  const was = session;
  seq++;
  clearTimeout(pollTimer);
  if (!expired && was.token) void call('/api/extension/auth', { action: 'signout' }).catch(() => undefined);
  session = { token: '', email: '', name: '', reveals: false };
  await chrome.storage.local.remove('session');
  guestMode();
  if (expired) askSignin('Your sign-in expired. Sign in again.');
}
$('signout').addEventListener('click', () => signOut(false));

function guestMode() {
  $('signout').classList.add('hidden');
  $('signin-head').classList.remove('hidden');
  $('credits').classList.add('hidden');
  $('who').textContent = 'Free without signing in';
  if (trial) setTrial(trial);
  current = { kind: '' };
  void route();
}

function signedIn() {
  $('signin-head').classList.add('hidden');
  $('who').textContent = session.name ? `${session.name} · ${session.email}` : session.email;
  $('signout').classList.remove('hidden');
  current = { kind: '' };
  void route('first');
}

let routeTimer = null;
function reroute() {
  closeWl();
  clearTimeout(routeTimer);
  routeTimer = setTimeout(() => route(), 350);
}

chrome.tabs.onActivated.addListener((info) => { if (info.tabId === myTabId) reroute(); });
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (tabId !== myTabId) return;
  if (info.url || info.status === 'complete') reroute();
});

$('refresh-btn').addEventListener('click', () => {
  if (current.kind === 'result') return scanSite();
  current = { kind: '' };
  route();
});
$('retry').addEventListener('click', () => { current = { kind: '' }; route(); });

async function boot() {
  const win = await chrome.windows.getCurrent();
  windowId = win.id;
  if (myTabId == null) {
    const [opened] = await chrome.tabs.query({ active: true, windowId });
    myTabId = opened ? opened.id : null;
  }
  const got = await chrome.storage.local.get(['session', 'device', 'actor', 'api']);
  if (got.actor || got.api) await chrome.storage.local.remove(['actor', 'api']);
  device = got.device || '';
  if (!device) {
    device = crypto.randomUUID();
    await chrome.storage.local.set({ device });
  }
  const saved = got.session || {};
  session = { token: saved.token || '', email: saved.email || '', name: saved.name || '', reveals: !!saved.reveals };
  if (!session.token) return guestMode();
  try {
    const me = await call('/api/extension/auth', { action: 'me' }, 15000);
    session.reveals = !!me.reveals;
    session.name = me.name || session.name;
    await chrome.storage.local.set({ session });
  } catch (e) {
    if (e instanceof SignedOut) return signOut(true);
  }
  signedIn();
}

boot();
