(() => {
  const scene = new URLSearchParams(location.search).get('scene') || 'contact';
  const dark = scene.endsWith('-dark');
  const people = scene.startsWith('contact') || scene === 'people-wl';
  const tabUrl = people ? 'https://www.linkedin.com/in/maya-chen-ops/' : 'https://www.northwindpayments.com/';
  const tab = { id: 7, url: tabUrl, index: 0 };
  const noop = () => undefined;
  const ev = { addListener: noop };

  const profile = {
    url: 'https://www.linkedin.com/in/maya-chen-ops/', name: 'Maya Chen', headline: 'VP Operations at Northwind Payments · Scaling finance ops for fast-growing teams',
    title: 'VP Operations', company: 'Northwind Payments', companyUrl: '', location: 'San Francisco Bay Area', photo: '', ready: true,
  };
  const details = {
    name: 'Maya Chen', location: 'San Francisco Bay Area', connections: 500,
    about: 'Operations leader who builds the systems behind fast-growing payments teams: billing, collections, vendor onboarding and the reporting that ties them together.',
    jobs: [
      { title: 'VP Operations', company: 'Northwind Payments', current: true, start: 'Mar 2022', months: 33, location: 'San Francisco, CA', arrangement: 'Hybrid', domain: '' },
      { title: 'Director, Finance Operations', company: 'Contoso Commerce', start: 'Jan 2018', end: 'Feb 2022', months: 50, domain: '' },
    ],
    education: [{ school: 'University of Michigan', degree: 'MBA, Operations', start: '2015', end: '2017' }],
    skills: ['Payments', 'Revenue operations', 'Vendor management', 'FP&A', 'Process design'],
    company: {
      name: 'Northwind Payments', domain: 'northwindpayments.com', industry: 'Financial Services', size: '201-500', hq: 'San Francisco, CA',
      founded: 2016, followers: 18400, specialties: ['B2B payments', 'Invoicing', 'Spend management'],
    },
  };
  const lists = {
    people: [
      { id: 'p1', name: 'Fintech CFOs', count: 24, has: false },
      { id: 'p2', name: 'Q1 event invites', count: 11, has: false },
      { id: 'p3', name: 'Ops leaders, US', count: 38, has: false },
    ],
    accounts: [
      { id: 'a1', name: 'SaaS targets', count: 142, has: false },
      { id: 'a2', name: 'Fintech, Series B+', count: 57, has: false },
      { id: 'a3', name: 'Competitor customers', count: 19, has: false },
    ],
  };
  const t = (name, logo, version) => ({ name, logo, version: version || '' });
  const scan = {
    domain: 'northwindpayments.com',
    facts: {
      name: 'Northwind Payments', knownFor: 'B2B payments platform that lets finance teams send invoices, collect payments and manage company spend in one place.',
      category: 'Fintech', subCategory: 'B2B payments', businessModel: 'B2B SaaS', appPresence: 'iOS and Android', offlineStores: 'None', region: 'North America',
    },
    tech: {
      count: 14,
      groups: [
        { category: 'Analytics', items: [t('Google Analytics', 'google.com'), t('Mixpanel', 'mixpanel.com'), t('Hotjar', 'hotjar.com')] },
        { category: 'Payments', items: [t('Stripe', 'stripe.com')] },
        { category: 'Marketing automation', items: [t('HubSpot', 'hubspot.com'), t('Segment', 'segment.com')] },
        { category: 'Live chat', items: [t('Intercom', 'intercom.com')] },
        { category: 'JavaScript frameworks', items: [t('React', 'react.dev', '18.3'), t('Next.js', 'nextjs.org', '14.2')] },
        { category: 'CDN', items: [t('Cloudflare', 'cloudflare.com')] },
        { category: 'Tag managers', items: [t('Google Tag Manager', 'tagmanager.google.com')] },
        { category: 'Security', items: [t('HSTS', ''), t('reCAPTCHA', 'google.com')] },
        { category: 'Hosting', items: [t('Vercel', 'vercel.com')] },
      ],
    },
  };

  const answer = (path, body) => {
    if (path.endsWith('/api/extension/auth')) return { ok: true, name: 'Alex Morgan', reveals: true };
    if (path.endsWith('/api/extension/contact')) {
      if (body.action === 'details') return { profile: details };
      return {
        revealed: { email: { status: 'revealed', value: 'maya.chen@northwindpayments.com' }, phone: scene === 'contact' ? undefined : { status: 'revealed', value: '+1 415 555 0142' } },
        costs: { email: 1, phone: 3 }, wallet: { balance: 4820 },
      };
    }
    if (path.endsWith('/api/extension/scan')) return scan;
    if (path.endsWith('/api/extension/watchlists')) {
      const kind = body.type === 'people' ? 'people' : 'accounts';
      if (body.action === 'list') return { ok: true, watchlists: lists[kind] };
      const w = lists[kind].find((x) => x.id === body.id) || { id: 'n', name: body.name, count: 0 };
      return { ok: true, id: w.id, name: w.name, count: w.count + 1 };
    }
    return {};
  };
  window.fetch = async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : {};
    await new Promise((r) => setTimeout(r, 30));
    return new Response(JSON.stringify(answer(String(url), body)), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const store = { session: { token: 'x'.repeat(32), email: 'alex@harvin.ai', name: 'Alex Morgan', reveals: true }, device: 'shot', theme: dark ? 'dark' : 'light' };
  const stub = {
    runtime: { id: 'shot', getManifest: () => ({ update_url: 'x' }), sendMessage: noop, onMessage: ev },
    storage: {
      local: {
        get: async (keys) => { if (typeof keys === 'string') keys = [keys]; return Object.fromEntries((keys || Object.keys(store)).filter((k) => k in store).map((k) => [k, store[k]])); },
        set: async () => undefined, remove: async () => undefined,
      },
      onChanged: ev,
    },
    windows: { getCurrent: async () => ({ id: 1 }), WINDOW_ID_CURRENT: -2 },
    tabs: { query: async () => [tab], get: async () => tab, create: async () => undefined, onActivated: ev, onUpdated: ev },
    scripting: { executeScript: async () => [{ result: people ? profile : { url: tabUrl, title: 'Northwind Payments', meta: {}, jsGlobals: {}, networkUrls: [], cookies: '', html: '<html></html>', scriptSrcs: [] } }] },
    permissions: { contains: async () => true, request: async () => true },
  };
  Object.defineProperty(window, 'chrome', { value: stub, configurable: true, writable: true });

  const click = (id, wait) => setTimeout(() => { const el = document.getElementById(id); if (el) el.click(); }, wait);
  window.addEventListener('load', () => {
    if (scene === 'people-wl') click('wl-person', 1200);
    if (scene === 'company-wl') {
      click('wl-company', 1200);
      setTimeout(() => { const row = document.querySelector('[data-wl="1"]'); if (row) row.click(); }, 1800);
    }
  });
})();
