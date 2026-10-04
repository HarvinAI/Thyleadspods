const { detect } = require('./detect');
const { fetchWithBrowser, fetchWithAxios, extractScriptSrcs, extractMetaMap, normalizeUrl } = require('./fetch');
const { getDb } = require('./db');
const { extractCompanyMeta, CLASSIFIER_VERSION } = require('./companyMeta');

function extractHead(fullHtml) {
  if (!fullHtml || typeof fullHtml !== 'string') return '';
  const m = fullHtml.match(/<head[\s>][\s\S]*?<\/head>/i);
  if (m) return m[0];
  const bodyIdx = fullHtml.search(/<body[\s>]/i);
  if (bodyIdx > 0) return fullHtml.slice(0, bodyIdx);
  return fullHtml;
}

async function scanSingleUrl(rawUrl, { forceRefresh = false, pageData = null, metaOnly = false } = {}) {
  let url = rawUrl.trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;

  const normalizedDomain = url.replace(/^https?:\/\//i, '')
    .replace(/^www\d*\./i, '')
    .replace(/^(?:en|ar|fr|de|es|it|pt|ja|ko|zh|ru|hi|th|vi|m|mobile|shop|store|app)[-_.]/i, '')
    .replace(/\/.*$/, '').toLowerCase();

  const { lookupKnownBrand } = require('./companyMeta');
  const knownBrand = lookupKnownBrand(normalizedDomain);

  let cachedMeta = null;
  if (!forceRefresh) {
    try {
      const db = await getDb();
      const cached = await db.collection('company_meta').findOne({ normalizedDomain });
      const cacheFresh = cached && (knownBrand || cached.classifierVersion === CLASSIFIER_VERSION);
      if (cacheFresh && cached.category && cached.category !== 'Unknown' && cached.region) {
        cachedMeta = {
          category: knownBrand?.category || cached.overrides?.category || cached.category,
          subCategory: knownBrand?.subCategory || cached.overrides?.subCategory || cached.subCategory,
          region: knownBrand?.region || cached.overrides?.region || cached.region,
          offlineStores: knownBrand?.stores || cached.overrides?.offlineStores || cached.offlineStores,
          storeRawCount: cached.storeRawCount || 0,
          storeConfidence: cached.storeConfidence || null,
          businessModel: cached.businessModel || null,
          appPresence: cached.appPresence || null,
          categoryConfidence: knownBrand ? 'high' : (cached.categoryConfidence || null),
        };
      }
    } catch {}

    if (!cachedMeta && knownBrand) {
      cachedMeta = {
        category: knownBrand.category,
        subCategory: knownBrand.subCategory || 'General',
        region: knownBrand.region || 'Global',
        offlineStores: knownBrand.onlineOnly ? 'Online' : (knownBrand.stores || 'Unknown'),
        storeRawCount: 0,
        storeConfidence: { score: 90, tier: 'high', source: 'known_brand', flags: [] },
        businessModel: null,
        appPresence: null,
      };
    }
  }

  let cookies = '', jsGlobals = {}, networkUrls = [];
  const hasExtensionData = !!pageData;
  if (pageData) {
    cookies     = pageData.cookies || '';
    jsGlobals   = pageData.jsGlobals || {};
    networkUrls = pageData.networkUrls || [];
  }

  let html = '', headers = {}, scriptSrcs = [];
  let axiosError = null;
  let axiosHtml = '';

  if (pageData?.html && pageData.html.length > 500) {
    html       = pageData.html;
    scriptSrcs = pageData.scriptSrcs || extractScriptSrcs(html);
  } else {
    try {
      const resp = await fetchWithAxios(url);
      axiosHtml  = typeof resp.data === 'string' ? resp.data : '';
      html       = axiosHtml;
      headers    = resp.headers || {};
      scriptSrcs = extractScriptSrcs(html);
    } catch (err) {
      axiosError = err;
    }
  }

  const isBlocked = !html || html.length < 1000 ||
    /vercel security checkpoint|cloudflare|just a moment|checking your browser|captcha|akam|_abck/i.test((html || '').slice(0, 5000));

  if (!axiosHtml && !hasExtensionData && axiosError) {
    const code = axiosError.code;
    if (code === 'ENOTFOUND') throw new Error('Domain not found — check the URL and try again');
    if (code === 'ECONNREFUSED') throw new Error('Connection refused — the site may be down');
  }

  if (isBlocked && !hasExtensionData) {
    try {
      const result = await Promise.race([
        fetchWithBrowser(url),
        // DELIBERATE DEVIATION from the upstream copy: 12s was too tight for heavy
        // bot-protected sites — the browser fetch of nykaa.com succeeds in ~15s, so the
        // race cancelled a working fetch and the scan reported 0 technologies. This runs
        // in a route with a 120s budget, so give it room (override with TECHSCAN_BROWSER_TIMEOUT_MS).
        new Promise((_, reject) => setTimeout(() => reject(new Error('browser_timeout')), Number(process.env.TECHSCAN_BROWSER_TIMEOUT_MS) || 35000)),
      ]);
      html       = result.html || html;
      headers    = result.headers || headers;
      scriptSrcs = result.scriptSrcs || extractScriptSrcs(html);
      cookies    = result.cookies || cookies;
      jsGlobals  = result.jsGlobals || jsGlobals;
      networkUrls = result.networkUrls || networkUrls;
    } catch {
      scriptSrcs = scriptSrcs.length ? scriptSrcs : extractScriptSrcs(html || '');
    }
  }

  if (pageData?.scriptSrcs?.length) {
    const existing = new Set(scriptSrcs);
    for (const src of pageData.scriptSrcs) {
      if (!existing.has(src)) scriptSrcs.push(src);
    }
  }

  const BLOCKED_PAGE_RE = /just a moment|checking your browser|cloudflare.*challenge|you have been blocked|unable to access|cf-error-details|sorry.*blocked/i;
  const stillBlocked = !html || html.length < 2000 ||
    BLOCKED_PAGE_RE.test((html || '').slice(0, 5000));

  let analysisHtml = html;
  if (stillBlocked) {
    try {
      const baseUrl = url.replace(/\/$/, '');
      const sitemapResp = await Promise.race([
        fetchWithAxios(baseUrl + '/sitemap.xml').catch(() => null),
        new Promise(resolve => setTimeout(() => resolve(null), 3000)),
      ]);
      const sitemapData = typeof sitemapResp?.data === 'string' ? sitemapResp.data : '';
      if (sitemapData.length > 50) {
        const sitemapUrls = (sitemapData.match(/<loc>([^<]+)<\/loc>/gi) || [])
          .map(m => m.replace(/<\/?loc>/gi, '')).join(' ');
        analysisHtml = `<title>${html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''}</title><body>${sitemapUrls} ${sitemapData.slice(0, 5000)}</body>`;
      }
    } catch {}
  }

  const metaMap = pageData?.metaMap || extractMetaMap(html);

  const hasUsableContent = (html && html.length > 2000 && !stillBlocked)
    || scriptSrcs.length > 0
    || (cookies && cookies.length > 10)
    || Object.keys(jsGlobals).length > 0
    || networkUrls.length > 0;

  const techsPromise = (async () => {
    const headHtml = extractHead(html);
    const headScriptSrcs = extractScriptSrcs(headHtml);
    const headMetaMap = extractMetaMap(headHtml);
    let techs = detect({
      html: headHtml,
      headers: {},
      scriptSrcs: headScriptSrcs,
      metaMap: headMetaMap,
      cookies,
      jsGlobals,
      networkUrls,
    });
    try {
      const db = await getDb();
      const normalized = normalizeUrl(url);
      const corrections = await db.collection('corrections').find({ normalizedUrl: normalized }).toArray();
      const falsePositives = new Set(
        corrections.filter(c => c.type === 'false_positive').map(c => c.techName)
      );
      if (falsePositives.size > 0) {
        techs = techs.filter(t => !falsePositives.has(t.name));
      }
      const existingNames = new Set(techs.map(t => t.name));
      const missing = corrections.filter(c => c.type === 'missing' && !existingNames.has(c.techName));
      for (const m of missing) {
        techs.push({ name: m.techName, category: m.category || 'Other', color: m.color || '#6B7280' });
      }

      if (techs.length < 5) {
        const cached = await db.collection('tech_cache').findOne({ domain: normalizedDomain });
        if (cached && cached.count > techs.length) {
          techs = cached.technologies;
        }
      }
    } catch {}
    return techs;
  })();

  if (cachedMeta && (!cachedMeta.appPresence || cachedMeta.appPresence === 'No App') && html) {
    try {
      const { detectAppPresenceFromHTML } = require('./appPresence');
      const freshApp = detectAppPresenceFromHTML(html);
      if (freshApp.appPresence && freshApp.appPresence !== 'No App') {
        cachedMeta.appPresence = freshApp.appPresence;
      }
    } catch {}
  }

  const metaPromise = cachedMeta
    ? Promise.resolve(cachedMeta)
    : extractCompanyMeta({
        url, html: analysisHtml, headers, metaMap,
        technologies: [],
        fetchPage: fetchWithAxios,
        browserFetch: fetchWithBrowser,
        forceRefresh, metaOnly,
      }).catch(err => {
        console.warn(`[companyMeta] extraction failed: ${err.message}`);
        return { category: 'Unknown', subCategory: 'General', region: 'Global', offlineStores: 'Unknown' };
      });

  const [techs, companyMeta] = await Promise.all([techsPromise, metaPromise]);

  const { storeConfidence, ...publicMeta } = companyMeta;
  const result = { url, technologies: techs, count: techs.length, companyMeta: publicMeta };

  if (!hasUsableContent && techs.length === 0) {
    result.blocked = true;
    result.message = 'This site has strong bot protection. For full results, use the HarvinAI Chrome extension which scans from your real browser.';
  }

  if (techs.length > 0) {
    const domain = url.replace(/^https?:\/\//i, '').replace(/^www\d*\./i, '').replace(/\/.*$/, '').toLowerCase();
    const techNames = techs.map(t => t.name || t);
    const now = new Date();
    try {
      const db = await getDb();

      const prevCache = await db.collection('tech_cache').findOne(
        { domain },
        { projection: { technologies: 1, updatedAt: 1 } },
      );
      const prevNames = new Set((prevCache?.technologies || []).map(t => t.name || t));
      const currNames = new Set(techNames);
      const addedTechs = techNames.filter(n => !prevNames.has(n));
      const removedTechs = [...prevNames].filter(n => !currNames.has(n));
      const hasChanges = prevCache && (addedTechs.length > 0 || removedTechs.length > 0);

      if (hasChanges) {
        result.techChanges = { added: addedTechs, removed: removedTechs, previousScanAt: prevCache.updatedAt };
      }

      const catMap = {};
      for (const t of techs) { catMap[t.name || t] = t.category || 'Other'; }
      if (prevCache?.technologies) {
        for (const t of prevCache.technologies) { if (!catMap[t.name]) catMap[t.name] = t.category || 'Other'; }
      }

      const writes = [
        db.collection('tech_cache').updateOne(
          { domain },
          { $set: {
            domain, technologies: techs, count: techs.length, updatedAt: now,
            ...(hasChanges ? { techChanges: { added: addedTechs, removed: removedTechs, previousScanAt: prevCache.updatedAt } } : {}),
          } },
          { upsert: true },
        ),
        db.collection('company_meta').updateOne(
          { normalizedDomain: domain },
          {
            $set: { techStack: techNames.slice(0, 20), techCount: techs.length, lastTechScan: now },
            $setOnInsert: { normalizedDomain: domain, createdAt: now },
          },
          { upsert: true },
        ),
      ];

      if (hasChanges) {
        const changeDocs = [];
        for (const name of addedTechs) {
          changeDocs.push({
            domain, techName: name, changeType: 'installed',
            category: catMap[name] || 'Other', color: '#10b981',
            detectedAt: now,
          });
        }
        for (const name of removedTechs) {
          changeDocs.push({
            domain, techName: name, changeType: 'uninstalled',
            category: catMap[name] || 'Other', color: '#ef4444',
            detectedAt: now,
          });
        }
        if (changeDocs.length > 0) {
          writes.push(db.collection('tech_changes').insertMany(changeDocs));
        }
      }

      await Promise.all(writes);
    } catch {}
  }

  return result;
}

module.exports = { scanSingleUrl };
