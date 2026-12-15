import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientAddress, json } from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
const analyticsPath = path.join(dataDir, 'analytics.json');

let cache = null;
let writeTimer = null;

function emptySiteStore() {
  return {
    totalViews: 0,
    daily: {},
    pages: {},
    products: {},
    referrers: {},
    devices: { mobile: 0, desktop: 0 }
  };
}

function normalizeSiteStore(raw) {
  return {
    totalViews: Number(raw?.totalViews) || 0,
    daily: raw?.daily && typeof raw.daily === 'object' ? raw.daily : {},
    pages: raw?.pages && typeof raw.pages === 'object' ? raw.pages : {},
    products: raw?.products && typeof raw.products === 'object' ? raw.products : {},
    referrers: raw?.referrers && typeof raw.referrers === 'object' ? raw.referrers : {},
    devices: {
      mobile: Number(raw?.devices?.mobile) || 0,
      desktop: Number(raw?.devices?.desktop) || 0
    }
  };
}

async function loadStore() {
  if (cache) return cache;
  try {
    const raw = await fs.readFile(analyticsPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.sites && typeof parsed.sites === 'object') {
      cache = {
        sites: {
          mockup3d: normalizeSiteStore(parsed.sites.mockup3d),
          g2p: normalizeSiteStore(parsed.sites.g2p)
        }
      };
    } else {
      cache = {
        sites: {
          mockup3d: normalizeSiteStore(parsed),
          g2p: emptySiteStore()
        }
      };
    }
  } catch {
    cache = { sites: { mockup3d: emptySiteStore(), g2p: emptySiteStore() } };
  }
  return cache;
}

function scheduleSave() {
  if (writeTimer) return;
  writeTimer = setTimeout(async () => {
    writeTimer = null;
    if (!cache) return;
    try {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(analyticsPath, JSON.stringify(cache), 'utf8');
    } catch (err) {
      console.error('analytics save error:', err?.message || err);
    }
  }, 1500);
  writeTimer.unref?.();
}

function pruneOldDays(daily) {
  const cutoff = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
  for (const day of Object.keys(daily)) {
    if (day < cutoff) delete daily[day];
  }
}

function setCors(req, res) {
  const origin = String(req.headers.origin || '');
  if (origin === 'https://graph2print.com' || origin === 'https://www.graph2print.com' || origin === 'https://mockup3d.gposarl.com') {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin');
  }
}

export async function recordAnalyticsHit(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  try {
    let raw = '';
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) break;
      raw += chunk.toString('utf8');
    }
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}

    const ua = String(req.headers['user-agent'] || '');
    if (/bot|crawler|spider|headless|curl|wget|python-requests/i.test(ua)) {
      res.writeHead(204);
      return res.end();
    }

    const rootStore = await loadStore();
    const siteKey = body.site === 'g2p' ? 'g2p' : 'mockup3d';
    const store = rootStore.sites[siteKey] || (rootStore.sites[siteKey] = emptySiteStore());
    const day = new Date().toISOString().slice(0, 10);
    const ip = clientAddress(req) || '';
    const visitorHash = crypto.createHash('sha256').update(`${day}|${ip}|${ua}`).digest('hex').slice(0, 16);

    store.totalViews += 1;
    if (!store.daily[day]) store.daily[day] = { views: 0, visitors: [] };
    store.daily[day].views += 1;
    if (!store.daily[day].visitors.includes(visitorHash) && store.daily[day].visitors.length < 20000) {
      store.daily[day].visitors.push(visitorHash);
    }
    pruneOldDays(store.daily);

    const reqPath = String(body.path || '/').slice(0, 160);
    store.pages[reqPath] = (store.pages[reqPath] || 0) + 1;

    const prod = String(body.product || '').trim().slice(0, 60);
    if (prod) store.products[prod] = (store.products[prod] || 0) + 1;

    const isMob = body.mobile === true || /Mobi|Android|iPhone|iPad/i.test(ua);
    store.devices[isMob ? 'mobile' : 'desktop'] += 1;

    if (body.referrer) {
      try {
        const host = new URL(String(body.referrer)).hostname.replace(/^www\./, '').slice(0, 80);
        if (host && host !== 'mockup3d.gposarl.com' && host !== 'graph2print.com') {
          store.referrers[host] = (store.referrers[host] || 0) + 1;
        }
      } catch {}
    }

    scheduleSave();
    res.writeHead(204);
    return res.end();
  } catch {
    res.writeHead(204);
    return res.end();
  }
}

function summarizeSite(store) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const d7Str = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  const d30Str = new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);

  let views7 = 0, views30 = 0;
  const uniq7 = new Set(), uniq30 = new Set();
  for (const [day, entry] of Object.entries(store.daily)) {
    const v = Number(entry?.views) || 0;
    const vis = Array.isArray(entry?.visitors) ? entry.visitors : [];
    if (day >= d7Str) {
      views7 += v;
      vis.forEach(x => uniq7.add(x));
    }
    if (day >= d30Str) {
      views30 += v;
      vis.forEach(x => uniq30.add(x));
    }
  }

  const todayEntry = store.daily[todayStr] || { views: 0, visitors: [] };
  const dailySeries = Object.entries(store.daily)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([day, entry]) => ({
      day,
      views: Number(entry.views) || 0,
      uniques: Array.isArray(entry.visitors) ? entry.visitors.length : 0
    }));

  const topN = (obj, limit = 8) =>
    Object.entries(obj || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([name, count]) => ({ name, count }));

  return {
    totalViews: store.totalViews,
    today: { views: Number(todayEntry.views) || 0, uniques: Array.isArray(todayEntry.visitors) ? todayEntry.visitors.length : 0 },
    last7d: { views: views7, uniques: uniq7.size },
    last30d: { views: views30, uniques: uniq30.size },
    devices: store.devices,
    daily: dailySeries,
    topProducts: topN(store.products, 8),
    topPages: topN(store.pages, 8),
    topReferrers: topN(store.referrers, 6)
  };
}

export async function getAnalyticsStats(req, res) {
  const rootStore = await loadStore();
  const m = summarizeSite(rootStore.sites.mockup3d || emptySiteStore());
  const g = summarizeSite(rootStore.sites.g2p || emptySiteStore());
  return json(res, 200, {
    ok: true,
    ...m,
    g2p: g
  });
}
