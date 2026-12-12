// Blog for the Payday Planner site: /blog, /blog/<slug>, /blog/has-posts and /sitemap.xml.
// Articles come from the HeyCatch API at request time (cached in memory for 2 minutes), and are never copied into this repo.
// Caddy serves everything else and proxies these paths here. The API key comes from the HEYCATCH_API_KEY variable on Railway.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import sanitizeHtml from 'sanitize-html';

const PORT = Number(process.env.BLOG_PORT || 3000);
const API = (process.env.HEYCATCH_API_BASE || 'https://api.heycatch.ai/v1').replace(/\/$/, '');
const KEY = process.env.HEYCATCH_API_KEY || '';
const SITE = (process.env.SITE_URL || 'https://payday-math-site-production.up.railway.app').replace(/\/$/, '');
const SRV = process.env.SRV_DIR || '/srv';
const TTL = 120_000;
const PER_PAGE = 24;
const TEMPLATE = readFileSync(new URL('./template.html', import.meta.url), 'utf8');
const RTL = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps']);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const isUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
const imageOf = (a) => (isUrl(a.featured_image) ? a.featured_image : isUrl(a.hero_image_url) ? a.hero_image_url : '');
const day = (iso) => {
  const d = new Date(String(iso || '').slice(0, 10) + 'T12:00:00Z');
  return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

async function api(path, retried = false) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${API}${path}${sep}key=${encodeURIComponent(KEY)}`, { signal: AbortSignal.timeout(8000) });
  if (res.status === 429 && !retried) {
    const wait = Math.min(Number(res.headers.get('retry-after')) || 1, 10);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return api(path, true);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HeyCatch API ${res.status}`);
  return res.json();
}

let list = { at: 0, items: [], ok: false };
async function allArticles() {
  if (Date.now() - list.at < TTL) return list;
  try {
    const items = [];
    for (let offset = 0; offset < 5000; offset += 50) {
      const page = await api(`/articles?limit=50&offset=${offset}`);
      const got = page?.articles ?? [];
      items.push(...got);
      if (!got.length || items.length >= (page.total ?? 0)) break;
    }
    items.sort((a, b) => String(b.published_at || b.published).localeCompare(String(a.published_at || a.published)));
    list = { at: Date.now(), items, ok: true };
  } catch (err) {
    console.error('[blog] list failed:', err.message);
    list = { ...list, at: Date.now() - TTL + 15_000 }; // keep the last good list, retry in 15s
  }
  return list;
}

const one = new Map();
async function article(slug) {
  const hit = one.get(slug);
  if (hit && Date.now() - hit.at < TTL) return hit;
  try {
    const data = await api(`/articles/${encodeURIComponent(slug)}`);
    const entry = { at: Date.now(), article: data?.article ?? null, ok: true };
    one.set(slug, entry);
    return entry;
  } catch (err) {
    console.error('[blog] article failed:', slug, err.message);
    return hit ? { ...hit } : { at: 0, article: null, ok: false };
  }
}

const clean = (html) => sanitizeHtml(html || '', {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'h1', 'h2', 'figure', 'figcaption', 'picture', 'source']),
  allowedAttributes: {
    a: ['href', 'name', 'title', 'rel'], img: ['src', 'srcset', 'alt', 'title', 'width', 'height', 'loading'],
    source: ['srcset', 'type', 'media'], th: ['colspan', 'rowspan', 'scope'], td: ['colspan', 'rowspan'], '*': ['id', 'lang', 'dir'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['https'] },
  transformTags: {
    a: (tag, attribs) => {
      const external = /^https?:\/\//i.test(attribs.href || '') && !(attribs.href || '').startsWith(SITE);
      return { tagName: 'a', attribs: external ? { ...attribs, rel: 'noopener', target: '_blank' } : attribs };
    },
    img: (tag, attribs) => ({ tagName: 'img', attribs: { ...attribs, loading: 'lazy' } }),
  },
  allowedAttributesByTag: {},
}).replace(/<table/g, '<div class="tablewrap"><table').replace(/<\/table>/g, '</table></div>');

function page({ title, desc, path, type = 'website', image = '', jsonLd = '', lang = 'en', main, hasPosts, robots = '' }) {
  const url = `${SITE}${path}`;
  const img = image || `${SITE}/app/img/icon.png`;
  const head = [
    `<title>${esc(title)}</title>`,
    desc ? `<meta name="description" content="${esc(desc)}">` : '',
    robots,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:title" content="${esc(title)}">`, desc ? `<meta property="og:description" content="${esc(desc)}">` : '',
    `<meta property="og:type" content="${type}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}">`,
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${esc(title)}">`,
    desc ? `<meta name="twitter:description" content="${esc(desc)}">` : '', `<meta name="twitter:image" content="${esc(img)}">`,
    jsonLd ? `<script type="application/ld+json">${jsonLd}</script>` : '',
  ].filter(Boolean).join('\n');
  const l = /^[a-z]{2,3}(-[A-Za-z0-9]+)?$/.test(lang || '') ? lang : 'en';
  const attrs = `lang="${l}"${RTL.has(l.slice(0, 2)) ? ' dir="rtl"' : ''}`;
  return TEMPLATE.replace('__HTMLATTRS__', attrs).replace('__HEAD__', () => head).replace('__MAIN__', () => main)
    .replace('__NAVHIDDEN__', hasPosts ? '' : ' hidden');
}

const meta = (a) => [day(a.published), a.read_time ? `${a.read_time} min read` : ''].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('<span>·</span>');

async function index(req, res, url) {
  const { items } = await allArticles();
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const n = Number(url.searchParams.get('page') || 1);
  if (!Number.isInteger(n) || n < 1 || n > pages) return notFound(res, items.length > 0);
  const shown = items.slice((n - 1) * PER_PAGE, n * PER_PAGE);
  const cards = shown.map((a) => {
    const img = imageOf(a);
    return `<a class="post-card" href="/blog/${encodeURIComponent(a.slug)}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}<div class="pc"><div class="eyebrow green">Article</div><h2>${esc(a.title)}</h2><div class="meta">${meta(a)}</div></div></a>`;
  }).join('');
  const pager = pages > 1 ? `<div class="pager">${n > 1 ? `<a href="/blog${n - 1 > 1 ? `?page=${n - 1}` : ''}">← Newer</a>` : ''}${n < pages ? `<a href="/blog?page=${n + 1}">Older →</a>` : ''}</div>` : '';
  const main = `<header class="blog-hero"><div class="wrap"><div class="eyebrow">Blog</div><h1>Money, one paycheck at a time.</h1><p class="lede">Plain guides to paychecks, budgeting, saving and investing, from the team behind Payday Planner.</p></div></header>
<div class="wrap">${items.length ? `<div class="posts">${cards}</div>${pager}` : '<p class="empty">No articles yet.</p>'}</div>`;
  send(res, 200, page({ title: n > 1 ? `Blog, page ${n} | Payday Planner` : 'Blog | Payday Planner', desc: 'Plain guides to paychecks, budgeting, saving and investing, from the team behind Payday Planner.', path: n > 1 ? `/blog?page=${n}` : '/blog', main, hasPosts: items.length > 0 }));
}

async function post(req, res, slug) {
  const [{ article: a, ok }, { items }] = await Promise.all([article(slug), allArticles()]);
  if (!a) return ok ? notFound(res, items.length > 0) : unavailable(res);
  const img = imageOf(a);
  const ld = a.jsonLd && (typeof a.jsonLd === 'string' ? a.jsonLd : JSON.stringify(a.jsonLd));
  const main = `<article class="post"><div class="wrap">
<div class="crumbs"><a href="/blog">Blog</a></div>
<h1>${esc(a.title)}</h1>
<div class="meta"><img src="/app/img/icon.png" alt=""><span>By Payday Planner</span>${meta(a) ? '<span>·</span>' + meta(a) : ''}</div>
${img ? `<img class="hero-img" src="${esc(img)}" alt="">` : ''}
<div class="body">${clean(a.content_html)}</div>
<a class="back" href="/blog">← All articles</a>
</div></article>`;
  send(res, 200, page({ title: `${a.title} | Payday Planner`, desc: a.meta_description, path: `/blog/${encodeURIComponent(a.slug || slug)}`, type: 'article', image: img, jsonLd: ld && ld.trim() && ld.trim() !== '{}' ? ld.replace(/</g, '\\u003c') : '', lang: a.language, main, hasPosts: true }));
}

async function sitemap(res) {
  let base = '';
  try { base = readFileSync(`${SRV}/sitemap.xml`, 'utf8'); } catch { base = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>'; }
  const { items } = await allArticles();
  const add = [`<url><loc>${SITE}/blog</loc></url>`].concat(items.map((a) => `<url><loc>${esc(`${SITE}/blog/${encodeURIComponent(a.slug)}`)}</loc>${a.updated ? `<lastmod>${esc(String(a.updated).slice(0, 10))}</lastmod>` : ''}</url>`)).join('');
  res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
  res.end(base.replace('</urlset>', add + '</urlset>'));
}

function notFound(res, hasPosts) {
  let html;
  try { html = readFileSync(`${SRV}/404.html`, 'utf8'); } catch { html = page({ title: 'Page not found | Payday Planner', path: '/blog', main: '<div class="wrap"><p class="empty">That page isn\'t here. <a href="/blog">See all articles</a></p></div>', hasPosts, robots: '<meta name="robots" content="noindex">' }); }
  send(res, 404, html);
}
function unavailable(res) {
  send(res, 503, page({ title: 'Blog | Payday Planner', path: '/blog', main: '<div class="wrap"><p class="empty">This article couldn\'t load right now. Please try again in a minute.</p></div>', hasPosts: true, robots: '<meta name="robots" content="noindex">' }), { 'Retry-After': '60' });
}
function send(res, status, html, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': status === 200 ? 'public, max-age=60' : 'no-store', ...extra });
  res.end(html);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.replace(/\/+$/, '') || '/';
    if (p === '/sitemap.xml') return await sitemap(res);
    if (p === '/blog/has-posts') {
      const { items } = await allArticles();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' });
      return res.end(JSON.stringify({ posts: items.length }));
    }
    if (p === '/blog') return await index(req, res, url);
    const m = p.match(/^\/blog\/([^/]+)$/);
    if (m) return await post(req, res, decodeURIComponent(m[1]));
    return notFound(res, false);
  } catch (err) {
    console.error('[blog] error:', err);
    if (!res.headersSent) unavailable(res); else res.end();
  }
}).listen(PORT, () => console.log(`[blog] listening on ${PORT}${KEY ? '' : ' (no HEYCATCH_API_KEY set: blog will be empty)'}`));
