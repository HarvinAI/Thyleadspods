const https = require('https');
const http = require('http');

function detectAppPresenceFromHTML(html) {
  if (!html) return { appPresence: 'No App', iosUrl: null, androidUrl: null };

  let iosUrl = null;
  let androidUrl = null;

  const iosPatterns = [
    /href=["'](https?:\/\/apps\.apple\.com\/[^"']+)["']/gi,
    /href=["'](https?:\/\/itunes\.apple\.com\/[^"']+)["']/gi,
    /href=["'](https?:\/\/apple\.co\/[^"']+)["']/gi,
  ];

  for (const rx of iosPatterns) {
    const match = rx.exec(html);
    if (match) {
      const url = match[1];
      if (!/\/(podcast|music|movie|book|album)\//i.test(url)) {
        iosUrl = url;
        break;
      }
    }
  }

  const androidPatterns = [
    /href=["'](https?:\/\/play\.google\.com\/store\/apps\/details[^"']+)["']/gi,
    /href=["'](https?:\/\/play\.google\.com\/store\/apps\/[^"']+)["']/gi,
  ];

  for (const rx of androidPatterns) {
    const match = rx.exec(html);
    if (match) {
      androidUrl = match[1];
      break;
    }
  }

  if (!iosUrl) {
    const metaIos = /content=["'](https?:\/\/apps\.apple\.com\/[^"']+)["']/i.exec(html);
    if (metaIos && !/\/(podcast|music|movie|book|album)\//i.test(metaIos[1])) {
      iosUrl = metaIos[1];
    }
  }
  if (!androidUrl) {
    const metaAndroid = /content=["'](https?:\/\/play\.google\.com\/store\/apps\/[^"']+)["']/i.exec(html);
    if (metaAndroid) {
      androidUrl = metaAndroid[1];
    }
  }

  if (!iosUrl) {
    const jsIos = /["'](https?:\/\/apps\.apple\.com\/[^"']+)["']/i.exec(html);
    if (jsIos && !/\/(podcast|music|movie|book|album)\//i.test(jsIos[1])) {
      iosUrl = jsIos[1];
    }
  }
  if (!androidUrl) {
    const jsAndroid = /["'](https?:\/\/play\.google\.com\/store\/apps\/details[^"']+)["']/i.exec(html);
    if (jsAndroid) {
      androidUrl = jsAndroid[1];
    }
  }

  if (!iosUrl) {
    const alIos = /property=["']al:ios:app_store_id["'][^>]*content=["']([^"']+)["']/i.exec(html)
      || /content=["']([^"']+)["'][^>]*property=["']al:ios:app_store_id["']/i.exec(html);
    if (alIos) {
      iosUrl = `https://apps.apple.com/app/id${alIos[1]}`;
    }
  }
  if (!androidUrl) {
    const alAndroid = /property=["']al:android:package["'][^>]*content=["']([^"']+)["']/i.exec(html)
      || /content=["']([^"']+)["'][^>]*property=["']al:android:package["']/i.exec(html);
    if (alAndroid) {
      androidUrl = `https://play.google.com/store/apps/details?id=${alAndroid[1]}`;
    }
  }

  if (!iosUrl) {
    const itunesMeta = /name=["']apple-itunes-app["'][^>]*content=["']([^"']+)["']/i.exec(html);
    if (itunesMeta) {
      const appIdMatch = /app-id=(\d+)/i.exec(itunesMeta[1]);
      if (appIdMatch) {
        iosUrl = `https://apps.apple.com/app/id${appIdMatch[1]}`;
      }
    }
  }

  if (!androidUrl) {
    const playMeta = /name=["']google-play-app["'][^>]*content=["']([^"']+)["']/i.exec(html);
    if (playMeta) {
      const pkgMatch = /app-id=([a-zA-Z0-9._]+)/i.exec(playMeta[1]);
      if (pkgMatch) {
        androidUrl = `https://play.google.com/store/apps/details?id=${pkgMatch[1]}`;
      }
    }
  }

  const deepLinkPatterns = [
    /href=["'](https?:\/\/[^"']*\.onelink\.me\/[^"']+)["']/i,
    /href=["'](https?:\/\/[^"']*\.app\.link\/[^"']+)["']/i,
    /href=["'](https?:\/\/[^"']*\.page\.link\/[^"']+)["']/i,
    /href=["'](https?:\/\/[^"']*\.adj\.st\/[^"']+)["']/i,
    /href=["'](https?:\/\/[^"']*\.sng\.link\/[^"']+)["']/i,
  ];
  const hasDeepLink = deepLinkPatterns.some(rx => rx.test(html));

  if (hasDeepLink) {
    if (androidUrl && !iosUrl) iosUrl = 'deep-link-detected';
    if (iosUrl && !androidUrl) androidUrl = 'deep-link-detected';
    if (!iosUrl && !androidUrl) {
      iosUrl = 'deep-link-detected';
      androidUrl = 'deep-link-detected';
    }
  }

  const visibleHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

  if (!iosUrl) {
    const iosBadge = /(?:download[-_]on[-_]the[-_]app[-_]store|ios[-_]badge|apple[-_]badge|badge[-_]app[-_]store)/i.test(visibleHtml)
      || /<img[^>]*alt=["'][^"']*(?:app\s*store|apple\s*app)[^"']*["'][^>]*>/i.test(visibleHtml)
      || /<img[^>]*src=["'][^"']*(?:app[-_]?store|apple[-_]?badge|ios[-_]?badge)[^"']*["'][^>]*>/i.test(visibleHtml)
      || /<a[^>]*href=["'][^"']*apps\.apple\.com[^"']*["'][^>]*>/i.test(visibleHtml)
      || /<a[^>]*href[^>]*>[\s\S]{0,200}app\s*store[\s\S]{0,200}<\/a>/i.test(visibleHtml);
    if (iosBadge) iosUrl = 'badge-detected';
  }
  if (!androidUrl) {
    const androidBadge = /(?:google[-_]?play[-_]?badge|get[-_]it[-_]on[-_]google[-_]play|play[-_]store[-_]badge|badge[-_]google[-_]play)/i.test(visibleHtml)
      || /<img[^>]*alt=["'][^"']*(?:google\s*play|play\s*store)[^"']*["'][^>]*>/i.test(visibleHtml)
      || /<img[^>]*src=["'][^"']*(?:play[-_]?store|google[-_]?play[-_]?badge)[^"']*["'][^>]*>/i.test(visibleHtml)
      || /<a[^>]*href=["'][^"']*play\.google\.com[^"']*["'][^>]*>/i.test(visibleHtml)
      || /<a[^>]*href[^>]*>[\s\S]{0,200}google\s*play[\s\S]{0,200}<\/a>/i.test(visibleHtml);
    if (androidBadge) androidUrl = 'badge-detected';
  }

  const bodyLower = visibleHtml.toLowerCase();
  if (!iosUrl) {
    const iosTextSignals = [
      'download on the app store', 'available on the app store', 'get it on app store',
      'download on app store', 'available on app store', 'iphone app', 'ipad app',
      'download for ios', 'get the ios app', 'our ios app',
    ];
    if (iosTextSignals.some(t => bodyLower.includes(t))) iosUrl = 'text-detected';
  }
  if (!androidUrl) {
    const androidTextSignals = [
      'get it on google play', 'available on google play', 'download on google play',
      'download for android', 'get the android app', 'our android app',
    ];
    if (androidTextSignals.some(t => bodyLower.includes(t))) androidUrl = 'text-detected';
  }

  if ((!iosUrl || !androidUrl)) {
    const downloadSection = /download\s+(?:the\s+)?(?:our\s+)?app|get\s+(?:the\s+)?app|available\s+on\s+both/i.test(bodyLower);
    const hasBothText = /app\s*store[\s\S]{0,200}google\s*play|google\s*play[\s\S]{0,200}app\s*store/i.test(visibleHtml);
    if (downloadSection && hasBothText) {
      if (!iosUrl) iosUrl = 'section-detected';
      if (!androidUrl) androidUrl = 'section-detected';
    }
  }

  let appPresence;
  if (iosUrl && androidUrl) {
    appPresence = 'Both iOS & Android';
  } else if (iosUrl) {
    appPresence = 'iOS Only';
  } else if (androidUrl) {
    appPresence = 'Android Only';
  } else {
    appPresence = 'No App';
  }

  return { appPresence, iosUrl, androidUrl };
}

function fetchHTML(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const req = mod.get(url, {
      timeout,
      rejectUnauthorized: false,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'identity',
        'Cache-Control': 'no-cache',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Upgrade-Insecure-Requests': '1',
      },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let redirectUrl = res.headers.location;
        if (redirectUrl.startsWith('/')) {
          const parsed = new URL(url);
          redirectUrl = `${parsed.protocol}//${parsed.host}${redirectUrl}`;
        }
        fetchHTML(redirectUrl, timeout).then(resolve).catch(reject);
        res.resume();
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      let data = '';
      res.on('data', chunk => {
        data += chunk;
        if (data.length > 3000000) {
          req.destroy();
          resolve(data);
        }
      });
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

async function detectAppPresence(domain) {
  const baseUrls = [
    `https://www.${domain}`,
    `https://${domain}`,
  ];

  let homepageResult = null;
  for (const url of baseUrls) {
    try {
      const html = await fetchHTML(url);
      homepageResult = detectAppPresenceFromHTML(html);
      break;
    } catch {
    }
  }

  if (homepageResult && homepageResult.appPresence !== 'No App') {
    return homepageResult;
  }

  const appPages = ['/pages/app', '/app', '/download', '/mobile', '/pages/mobile-app', '/pages/about', '/pages/about-us', '/pages/contact', '/about', '/contact'];
  for (const path of appPages) {
    for (const base of baseUrls) {
      try {
        const html = await fetchHTML(`${base}${path}`, 5000);
        const result = detectAppPresenceFromHTML(html);
        if (result.appPresence !== 'No App') return result;
      } catch {
      }
    }
  }

  const brandName = domain.replace(/\.(com|in|co|io|net|org|co\.\w+)$/i, '').replace(/^www\./, '');
  const spacedBrand = brandName.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-z])(for|and|the|of)([a-z])/gi, '$1 $2 $3');
  const storeResult = await checkAppStores(spacedBrand !== brandName ? spacedBrand : brandName, domain);
  if (storeResult.appPresence !== 'No App') return storeResult;

  return homepageResult || { appPresence: 'No App', iosUrl: null, androidUrl: null };
}

function isBrandMatch(candidate, brand) {
  if (!candidate || !brand || brand.length < 3) return false;
  if (candidate === brand) return true;
  if (candidate.startsWith(brand) || candidate.endsWith(brand)) return true;
  if (brand.startsWith(candidate) || brand.endsWith(candidate)) return true;
  if (candidate.includes(brand) && brand.length / candidate.length >= 0.6) return true;
  return false;
}

async function checkAppStores(brandName, domain) {
  let iosUrl = null;
  let androidUrl = null;

  const domainClean = domain.replace(/\./g, '').replace(/^www/, '').toLowerCase();
  const brandClean = brandName.toLowerCase().replace(/[^a-z0-9]/g, '');

  try {
    const playHtml = await fetchHTML(`https://play.google.com/store/search?q=${encodeURIComponent(brandName)}&c=apps`, 6000);
    const playLinks = playHtml.match(/\/store\/apps\/details\?id=([a-zA-Z0-9._]+)/g) || [];
    for (const link of playLinks) {
      const pkgId = link.replace('/store/apps/details?id=', '').toLowerCase();
      const pkgParts = pkgId.split('.');
      if (pkgParts.some(part => isBrandMatch(part, brandClean)) ||
          pkgParts.some(part => isBrandMatch(part, domainClean)) ||
          isBrandMatch(pkgId, brandClean)) {
        androidUrl = `https://play.google.com${link}`;
        break;
      }
    }
  } catch {
  }

  try {
    const itunesHtml = await fetchHTML(`https://itunes.apple.com/search?term=${encodeURIComponent(brandName)}&entity=software&limit=5`, 6000);
    try {
      const data = JSON.parse(itunesHtml);
      if (data.results && data.results.length > 0) {
        for (const app of data.results) {
          const appName = (app.trackName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const seller = (app.sellerName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const bundleId = (app.bundleId || '').toLowerCase();
          const bundleParts = bundleId.split('.');
          if (isBrandMatch(appName, brandClean) ||
              isBrandMatch(seller, brandClean) ||
              bundleParts.some(part => isBrandMatch(part, brandClean))) {
            iosUrl = app.trackViewUrl || null;
            break;
          }
        }
      }
    } catch {
    }
  } catch {
  }

  let appPresence;
  if (iosUrl && androidUrl) {
    appPresence = 'Both iOS & Android';
  } else if (iosUrl) {
    appPresence = 'iOS Only';
  } else if (androidUrl) {
    appPresence = 'Android Only';
  } else {
    appPresence = 'No App';
  }

  return { appPresence, iosUrl, androidUrl };
}

module.exports = { detectAppPresence, detectAppPresenceFromHTML };
