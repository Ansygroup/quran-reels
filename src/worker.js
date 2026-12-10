import KEEP_ARTICLES_JSON from "../public/keep-articles.json";
import { handleAutopilot, runAutopilot } from "./autopilot/routes.mjs";
import { handleCronApi } from "./cron_api.mjs";
import { pvPost, pvStats, injectBeacon } from "./pv.mjs";

// Quran Reels on Cloudflare Workers: static site (assets) + the small public API that ran on Vercel.
// Ported: /proxy (allow-listed CORS proxy with Range support), /api/ip, /api/app-config.
// Autopilot (/api/autopilot, /api/oauth/*, /api/publish) is ported in src/autopilot/routes.mjs.
// Not ported (need secrets, headless Chrome or cron): /api/gw, /api/social, /api/contact, /api/mcp.
// They answer 503 so the site degrades cleanly.
/* /proxy بقى مسموح بمسارات محددة بس — السياسة في src/proxy_policy.mjs: كتالوجنا
   بالاسم (public/proxy-items.json)، overpass لبحث المساجد، وكتاب حديث واحد على
   jsdelivr. مفيش wildcard على أرشيف الإنترنت ومفيش نطاق عام: البروكسي ده اتقفل بعد
   ما جوجل حطّت "Harmful downloads" و"Uncommon downloads" على الدومين (٧ ديسمبر ٢٠٢٦). */
import { okTarget, typeAllowed, maxBytesFor, dispositionFor, PROXY_PER_MIN } from "./proxy_policy.mjs";
import PROXY_ITEMS_JSON from "../public/proxy-items.json";
const PROXY_ITEMS = new Set(PROXY_ITEMS_JSON);
const proxyHits = new Map();
function proxyLimited(ip) {
  const now = Date.now();
  const e = proxyHits.get(ip);
  if (!e || now - e.t > 60000) { proxyHits.set(ip, { t: now, n: 1 }); if (proxyHits.size > 5000) proxyHits.clear(); return false; }
  e.n++;
  return e.n > PROXY_PER_MIN;
}
const MAX_BYTES = 25 * 1024 * 1024;
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const e = hits.get(ip);
  if (!e || now - e.t > 60000) { hits.set(ip, { t: now, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  e.n++;
  return e.n > 240;
}
const text = (status, body, extra) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "no-store", ...(extra || {}) } });
const json = (status, obj, cache) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": cache || "no-store" } });

/* آيات آية-بآية من مضيفي Quran Foundation. القائمة عايشة هنا في الوركر بس:
   شروط الرخصة بتمنع نشر مسارات الصوت في ملف بيانات عام أو ريبو. */
const AYAH_RECITERS = {
  "qf-1": { qf: 1, ar: "عبد الباسط عبد الصمد", en: "AbdulBaset AbdulSamad", host: "verses.quran.com", path: "AbdulBaset/Mujawwad/mp3" },
  "qf-2": { qf: 2, ar: "عبد الباسط عبد الصمد", en: "AbdulBaset AbdulSamad", host: "verses.quran.com", path: "AbdulBaset/Murattal/mp3" },
  "qf-3": { qf: 3, ar: "عبدالرحمن السديس", en: "Abdur-Rahman as-Sudais", host: "verses.quran.com", path: "Sudais/mp3" },
  "qf-4": { qf: 4, ar: "أبو بكر الشاطرى", en: "Abu Bakr al-Shatri", host: "verses.quran.com", path: "Shatri/mp3" },
  "qf-5": { qf: 5, ar: "هاني الرفاعي", en: "Hani ar-Rifai", host: "verses.quran.com", path: "Rifai/mp3" },
  "qf-12": { qf: 12, ar: "محمود خليل الحصري", en: "Mahmoud Khalil Al-Husary", host: "mirrors.quranicaudio.com", path: "everyayah/Husary_Muallim_128kbps" },
  "qf-6": { qf: 6, ar: "محمود خليل الحصري", en: "Mahmoud Khalil Al-Husary", host: "mirrors.quranicaudio.com", path: "everyayah/Husary_64kbps" },
  "qf-7": { qf: 7, ar: "مشاري راشد العفاسي", en: "Mishari Rashid al-`Afasy", host: "verses.quran.com", path: "Alafasy/mp3" },
  "qf-8": { qf: 8, ar: "محمد صديق المنشاوي", en: "Mohamed Siddiq al-Minshawi", host: "verses.quran.com", path: "Minshawi/Mujawwad/mp3" },
  "qf-9": { qf: 9, ar: "محمد صديق المنشاوي", en: "Mohamed Siddiq al-Minshawi", host: "verses.quran.com", path: "Minshawi/Murattal/mp3" },
  "qf-11": { qf: 11, ar: "محمد الطبلاوي", en: "Mohamed al-Tablawi", host: "mirrors.quranicaudio.com", path: "everyayah/Mohammad_al_Tablaway_128kbps" },
  "qf-10": { qf: 10, ar: "سعود الشريم", en: "Sa`ud ash-Shuraym", host: "verses.quran.com", path: "Shuraym/mp3" },
};

const QF_TOKEN_URL = "https://oauth2.quran.foundation/oauth2/token";
const QF_API = "https://apis.quran.foundation";
let qfTok = { v: "", exp: 0 };
let qfOk = { exp: 0 };

async function qfToken(env, force) {
  if (!force && qfTok.v && Date.now() < qfTok.exp) return qfTok.v;
  const id = env.QF_CLIENT_ID || "", sec = env.QF_CLIENT_SECRET || "";
  if (!id || !sec) return "";
  /* نطلب أوسع مجموعة صلاحيات يقبلها التطبيق: القراءة + الـsync. */
  const scopes = ["content.quran.read content.sync.read", "content", "content.quran.read"];
  for (const scope of scopes) {
    let r;
    try {
      r = await fetch(QF_TOKEN_URL, { method: "POST",
        headers: { authorization: "Basic " + btoa(id + ":" + sec), "content-type": "application/x-www-form-urlencoded" },
        body: "grant_type=client_credentials&scope=" + encodeURIComponent(scope) });
    } catch { return ""; }
    if (!r.ok) continue;
    let j; try { j = await r.json(); } catch { continue; }
    if (!j.access_token) continue;
    qfTok = { v: j.access_token, exp: Date.now() + Math.max(60, (j.expires_in || 3600) - 60) * 1000 };
    return qfTok.v;
  }
  return "";
}

/* طلب واحد على الـContent API عشان التوكن يتحقق فعلاً؛ 401 بيجدّد مرة واحدة بس. */
async function qfCall(env, path) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tok = await qfToken(env, attempt === 1);
    if (!tok) return null;
    let r;
    try {
      r = await fetch(QF_API + path, { headers: { "x-auth-token": tok, "x-client-id": env.QF_CLIENT_ID || "" } });
    } catch { return null; }
    if (r.status === 401) continue;
    return r;
  }
  return null;
}

async function ayahAudio(request, url, env) {
  if (url.searchParams.get("probe") === "1") {
    const id = env.QF_CLIENT_ID || "", sec = env.QF_CLIENT_SECRET || "";
    if (!id || !sec) return json(503, { ok: false, why: "no_credentials" });
    let tr, tb = "";
    try {
      tr = await fetch(QF_TOKEN_URL, { method: "POST",
        headers: { authorization: "Basic " + btoa(id + ":" + sec), "content-type": "application/x-www-form-urlencoded" },
        body: "grant_type=client_credentials&scope=content.quran.read" });
      tb = (await tr.text()).slice(0, 200);
    } catch (e) { return json(502, { ok: false, why: "token_fetch_failed", detail: String(e && e.message || e).slice(0, 120) }); }
    let chapters = 0, chStatus = 0;
    if (tr.ok) {
      let j = {}; try { j = JSON.parse(tb.length >= 200 ? "{}" : tb); } catch {}
      const tok = j.access_token || "";
      if (tok) {
        const cr = await fetch(QF_API + "/content/api/v4/chapters", { headers: { "x-auth-token": tok, "x-client-id": id } });
        chStatus = cr.status;
        try { const cj = await cr.json(); chapters = (cj.chapters || []).length; } catch {}
      }
    }
    return json(200, { ok: !!(tr && tr.ok), token_status: tr ? tr.status : 0, token_error: tr && !tr.ok ? tb : "", chapters_status: chStatus, chapters, reciters: Object.keys(AYAH_RECITERS).length });
  }
  const key = (url.searchParams.get("r") || "").trim();
  const rec = AYAH_RECITERS[key];
  if (!rec) return json(404, { error: "reciter_not_found" });
  const s = parseInt(url.searchParams.get("s") || "", 10), a = parseInt(url.searchParams.get("a") || "", 10);
  if (!(s >= 1 && s <= 114) || !(a >= 1 && a <= 286)) return json(400, { error: "invalid_ayah" });
  /* التحقق من التوكن مرة كل 6 ساعات، مش مع كل آية: حدود المعدل عندهم مش لعبة. */
  if (!(qfOk.exp > Date.now())) {
    const gate = await qfCall(env, "/content/api/v4/chapters");
    if (!gate || !gate.ok) return json(503, { error: "auth_unavailable" });
    qfOk.exp = Date.now() + 6 * 3600 * 1000;
  }
  const file = "https://" + rec.host + "/" + rec.path + "/" +
    String(s).padStart(3, "0") + String(a).padStart(3, "0") + ".mp3";
  const range = request.headers.get("range");
  const up = await fetch(file, { headers: range ? { range } : {}, cf: { cacheEverything: true, cacheTtl: 3600 } });
  if (up.status === 404) return json(404, { error: "ayah_not_found" });
  if (up.status !== 200 && up.status !== 206) return text(502, "upstream " + up.status);
  const h = new Headers({ "content-type": up.headers.get("content-type") || "audio/mpeg",
    "access-control-allow-origin": "*", "accept-ranges": "bytes",
    "cache-control": "public, max-age=3600" });
  for (const k of ["content-range", "content-length", "etag", "last-modified"]) {
    const v = up.headers.get(k); if (v) h.set(k, v);
  }
  return new Response(request.method === "HEAD" ? null : up.body, { status: up.status, headers: h });
}

const SYNC_KEY = "qfsync:state";

/* Content Sync: المسار الوحيد المسموح لبناء/تحديث أي نسخة محلية (شروط الرخصة).
   إحنا مش بنحتفظ بالصوت ولا بالنص — بنحتفظ بسجل: التوكن وعدد التغييرات. */
async function qfSync(env) {
  const ids = [...new Set(Object.values(AYAH_RECITERS).map((r) => r.qf))];
  /* الـAPI بيسمح بمجموعة واحدة لكل مجموعة موارد، فالأرقام بتتكتب مفصولة بفاصلة:
     recitations:1,2,3 — مش recitations:1;recitations:2 (دي بترجع 422). */
  const resources = "recitations:" + ids.join(",");
  const prev = await env.KV.get(SYNC_KEY, "json");
  let path = "/content/api/v4/resources/sync?resources=" + encodeURIComponent(resources) + "&per_page=100";
  path += prev && prev.token ? "&sync_token=" + encodeURIComponent(prev.token) : "&bootstrap=true";
  let pages = 0, mutations = 0, token = "", snapshots = 0, status = 0;
  while (path && pages < 25) {
    const r = await qfCall(env, path);
    if (!r) return { ok: false, error: "auth_unavailable" };
    status = r.status;
    if (!r.ok) {
      let d = "";
      try {
        const t = await r.text();
        try { const jj = JSON.parse(t); d = JSON.stringify(jj.errors || jj.error || jj.message || jj).slice(0, 400); }
        catch { d = String(t).slice(0, 300); }
      } catch {}
      return { ok: false, error: "sync_failed", status, detail: d, path };
    }
    let j = {};
    try { j = await r.json(); } catch { return { ok: false, error: "bad_json", status }; }
    const sy = j.sync || {};
    const muts = sy.mutations || [];
    mutations += muts.length;
    snapshots += muts.filter((m) => m && m.snapshot_url).length;
    if (sy.next_sync_token) token = sy.next_sync_token;
    pages++;
    const next = sy.next_page_url || "";
    path = next ? next.replace(/^\/api\/v4/, "/content/api/v4") : "";
  }
  const state = { at: new Date().toISOString(), token, resources: ids, pages, mutations, snapshots,
                  prev_at: prev ? prev.at : null, prev_mutations: prev ? prev.mutations : null };
  await env.KV.put(SYNC_KEY, JSON.stringify(state));
  return { ok: true, before: prev || null, after: state };
}

async function contentSyncRoute(request, url, env) {
  const key = request.headers.get("x-cron-secret") || url.searchParams.get("key") || "";
  if (!env.CRON_SECRET || key !== env.CRON_SECRET) return json(401, { error: "unauthorized" });
  const out = await qfSync(env);
  return json(out.ok ? 200 : 503, out);
}

/* كل رفض في /proxy بيتسجل: لو العلم رجع تاني نعرف مين بيحاول بإيه. */
function logProxyReject(reason, target, request) {
  try {
    console.log(JSON.stringify({
      event: "proxy_reject", reason,
      host: target && target.hostname ? String(target.hostname).slice(0, 120) : "",
      path: target && target.pathname ? String(target.pathname).slice(0, 200) : "",
      ip: (request && request.headers.get("cf-connecting-ip")) || "",
    }));
  } catch { /* اللوج مايكسرش الطلب */ }
}

async function proxy(request, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return text(405, "method not allowed", { allow: "GET, HEAD" });
  const target = url.searchParams.get("u") || url.searchParams.get("url") || "";
  if (!target) { logProxyReject("missing_url", null, request); return text(400, "missing url"); }
  let tp;
  try { tp = new URL(target); } catch { logProxyReject("bad_url", null, request); return text(400, "bad url"); }
  if (!okTarget(tp, PROXY_ITEMS)) { logProxyReject("target", tp, request); return text(403, "target not allowed"); }
  const range = request.headers.get("range");
  let cur = tp.toString(), r = null;
  for (let hop = 0; hop < 4; hop++) {
    let u;
    try { u = new URL(cur); } catch { return text(502, "upstream error: bad redirect"); }
    if (!okTarget(u, PROXY_ITEMS)) { logProxyReject("redirect", u, request); return text(502, "upstream error: redirect not allowed"); }
    const h = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) QuranReels/1.0", Accept: "*/*" };
    /* Range must survive every redirect hop: archive.org/download answers 302 to a
       node host, and dropping Range there turns a 1 KB probe into the whole file. */
    if (range) h.Range = range;
    try {
      r = await fetch(cur, { method: "GET", headers: h, redirect: "manual", cf: { cacheEverything: true, cacheTtl: 21600 } });
    } catch (e) { return text(502, "upstream error: " + (e && e.message ? e.message : "fetch failed")); }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { cur = new URL(r.headers.get("location"), cur).toString(); continue; }
    break;
  }
  if (!r || (!r.ok && r.status !== 206)) return text(502, "upstream error: status " + (r ? r.status : "none"));
  let type = r.headers.get("content-type") || "application/octet-stream";
  /* نوع مش مسموح = ملف تنزيل (zip/exe/torrent…) → 415 قبل أي بايت */
  if (!typeAllowed(type, tp.pathname)) { logProxyReject("type:" + String(type).slice(0, 60), tp, request); return text(415, "content type not allowed"); }
  if (type.startsWith("text/html") && !type.includes("charset")) type += "; charset=utf-8";
  const len = parseInt(r.headers.get("content-length") || "0", 10);
  if (len > maxBytesFor(type)) return text(413, "response too large");
  const h = new Headers({ "content-type": type, "access-control-allow-origin": "*", "accept-ranges": "bytes", "x-robots-tag": "noindex, nofollow" });
  const disp = dispositionFor(type, tp.pathname);
  if (disp) h.set("content-disposition", disp);
  h.set("cache-control", r.status === 206 ? "public, max-age=600" : "public, max-age=3600, s-maxage=21600");
  const cr = r.headers.get("content-range"); if (cr) h.set("content-range", cr);
  if (r.headers.get("content-length")) h.set("content-length", r.headers.get("content-length"));
  return new Response(request.method === "HEAD" ? null : r.body, { status: r.status, headers: h });
}

function ip(request) {
  const cf = request.cf || {};
  const lat = parseFloat(cf.latitude), lon = parseFloat(cf.longitude);
  if (isFinite(lat) && isFinite(lon)) {
    let country = cf.country || "";
    try { country = new Intl.DisplayNames(["en"], { type: "region" }).of(String(cf.country).toUpperCase()) || country; } catch {}
    return json(200, { country_name: country, city: String(cf.city || "").slice(0, 80), latitude: lat, longitude: lon, source: "cloudflare-geo" }, "public, max-age=3600");
  }
  return json(200, { country_name: "Egypt", city: "", latitude: 30.0444, longitude: 31.2357 }, "public, max-age=3600");
}

const OLD_HOST = "quran-reels-tau.vercel.app";
const NEW_HOST = "quranreels.chatora.us.ci";
/* قائمة المقالات المفهرسة: مصدر واحد في public/keep-articles.json (يقراه الوركر
   والسكربتات مع بعض). مفيش قائمة هارد-كود هنا ولا في أي مكان تاني. */
const KEEP_ARTICLES = new Set(KEEP_ARTICLES_JSON);
const REWRITE_TYPES = /^(text\/html|application\/xml|text\/xml|text\/plain|application\/json|application\/manifest\+json|application\/ld\+json)/i;

async function serveAsset(request, env, p) {
  const res = await env.ASSETS.fetch(request);
  const ct = res.headers.get("content-type") || "";
  const headers = new Headers(res.headers);
  const am = /^\/articles\/([^/]+)(?:\/|$)/.exec(p);
  if (am && !KEEP_ARTICLES.has(am[1]) && /text\/html/i.test(ct)) headers.set("X-Robots-Tag", "noindex, follow");
  if (!REWRITE_TYPES.test(ct) || res.status !== 200 || request.method === "HEAD") return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  let body = (await res.text()).split(OLD_HOST).join(NEW_HOST);
  /* وسم عدّاد الزوار في كل صفحة HTML: البوتات مش بتنفّذه، فالمعدود بشر. */
  if (/text\/html/i.test(ct)) body = injectBeacon(body);
  headers.delete("content-length"); headers.delete("etag");
  return new Response(body, { status: res.status, statusText: res.statusText, headers });
}



/* مسار مقال مش موجود: ندور على نفس الـslug في المسار التاني (عربي ⇄ إنجليزي)
 * أو على صفحة أداة على /ar/<slug>/. مرشّح واحد بس ⇒ 301. صفر أو أكتر من واحد ⇒ 404 (مفيش تخمين). */
async function movedArticleTarget(p, request, env) {
  const ar = /^\/articles\/([a-z0-9-]+)$/.exec(p);
  const en = /^\/en\/articles\/([a-z0-9-]+)$/.exec(p);
  const slug = ar ? ar[1] : en ? en[1] : null;
  if (!slug) return null;
  const candidates = ar
    ? ["/en/articles/" + slug + "/", "/ar/" + slug + "/"]
    : ["/articles/" + slug + "/", "/ar/" + slug + "/"];
  const found = [];
  for (const c of candidates) {
    try {
      const r = await env.ASSETS.fetch(new Request(new URL(c, request.url), { method: "GET" }));
      if (r.ok) found.push(c);
    } catch {}
  }
  if (found.length !== 1) return null;
  return new Response(null, { status: 301, headers: { location: found[0], "cache-control": "public, max-age=86400" } });
}

export default {
  /* كرون أسبوعي: Content Sync على الأقل كل 7 أيام كما تشترط الرخصة. */
  async scheduled(event, env, ctx) {
    /* كرون واحد كل 15 دقيقة: يوم الاثنين 03:00 UTC = Content Sync الأسبوعي كما تشترط الرخصة،
       وأي وقت تاني = الأوتوبايلوت (رفع السلوتات المستحقة). */
    const at = new Date(event.scheduledTime || Date.now());
    if (at.getUTCDay() === 1 && at.getUTCHours() === 3) {
      ctx.waitUntil(qfSync(env));
      return;
    }
    ctx.waitUntil(runAutopilot(env));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, "") || "/";
    if (p === "/api/ayah-audio") return ayahAudio(request, url, env);
    if (p === "/api/content-sync") return contentSyncRoute(request, url, env);
    if (p === "/proxy" || p === "/api/proxy") {
      if (proxyLimited(request.headers.get("cf-connecting-ip") || "x")) return text(429, "rate limit", { "retry-after": "60" });
      return proxy(request, url);
    }
    if (p === "/api/ip") return ip(request);
    /* عدّاد الزوار من الطرف الأول: POST من المتصفح، GET للإجماليات. */
    if (p === "/api/pv") return request.method === "POST" ? pvPost(request, env) : pvStats(request, env);
    if (p === "/api/app-config") return json(200, { firebase: { apiKey: "AIzaSyBBnc-2ZHZZVny_AS83LRON5070AllrM38", projectId: "booming-banner-477420-h3", googleClientId: "174209487989-e09fq602et8pvn9ooaj0pqpj6t4ubd04.apps.googleusercontent.com" } }, "public, max-age=3600, s-maxage=3600");
    /* توافق رجعي: /api/cron/* بتاع سكربت GitHub Actions (تفاصيل القيد في src/cron_api.mjs). */
    const cronApi = await handleCronApi(request, env, p);
    if (cronApi) return cronApi;
    const auto = await handleAutopilot(request, env, url);
    if (auto) return auto;
    if (p.startsWith("/api/")) return json(503, { error: "This feature is temporarily unavailable.", code: "unavailable" });
    const res = await serveAsset(request, env, p);
    /* مسار قديم الناس بتدوّر عليه: /articles/<tool>/ مكانه /ar/<tool>/. تحويل دايم (301) مش 404. */
    if (res.status === 404) {
      const moved = await movedArticleTarget(p, request, env);
      if (moved) return moved;
    }
    return res;
  },
};
