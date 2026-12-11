/* عدّاد من الطرف الأول: صفحات (page views) وجلسات (sessions).
   الوسم بيتنفّذ في المتصفح، فالبوتات اللي بتقرا HTML بس مش بتنفّذه، فالمعدود بشر.

   الخصوصية: مفيش كوكيز، مفيش أي تخزين على جهاز الزائر (لا localStorage ولا sessionStorage)،
   ومفيش IP ولا User-Agent بيتكتبوا في قاعدة البيانات.
   اللي بيتسجل في D1: وقت الزيارة (من السيرفر)، مسار الصفحة، نوع المصدر (search/direct/social/referral/internal)،
   اسم محرك البحث لو كانت من بحث، وعلامة (s=1) لو الزيارة دي بدأت جلسة جديدة.

   الجلسة: بتتحسب في ذاكرة السيرفر من بصمة مؤقتة (IP + User-Agent + ملح عشوائي لكل نسخة من الوركر + اليوم)
   مشفّرة بـSHA-256، والبصمة نفسها مش بتتخزن ولا بتخرج من الوركر. الجلسة بتنتهي بعد 30 دقيقة سكون.
   لأن الذاكرة مش مشتركة بين كل النسخ، وبتتصفّر مع إعادة التشغيل، فعدد الجلسات **تقديري** وبيتحسب للاتجاه مش للدقة:
   شخصين على نفس الواي فاي ونفس المتصفح ممكن يطلعوا جلسة واحدة.

   القراءة: GET /api/pv?days=7 — أرقام مجمّعة بس، مفيش بيانات شخصية. */

const REFS = new Set(["search", "direct", "social", "referral", "internal"]);
const DDL = "CREATE TABLE IF NOT EXISTS pv (ts TEXT NOT NULL, path TEXT NOT NULL, ref TEXT NOT NULL, eng TEXT NOT NULL DEFAULT '', s INTEGER NOT NULL DEFAULT 0)";
const MIGRATE = "ALTER TABLE pv ADD COLUMN s INTEGER NOT NULL DEFAULT 0";
const SESSION_IDLE_MS = 30 * 60 * 1000;

/* الوسم: صغير، بلا أي اعتماد خارجي، وبيخرج بلا ما يعطّل تحميل الصفحة. */
const BEACON = '<script>(function(){try{' +
  'var r=document.referrer||"",cls="direct",eng="";' +
  'if(r){try{var h=new URL(r).hostname.toLowerCase().replace(/^www\\./,"");' +
  'if(h===location.hostname){cls="internal";}' +
  'else if(/(^|\\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia|brave|startpage|qwant|naver|seznam)\\./.test(h)){cls="search";eng=h.split(".")[0];}' +
  'else if(/(facebook|instagram|twitter|x\\.com|t\\.co|linkedin|telegram|t\\.me|tiktok|whatsapp|youtube|reddit|pinterest|threads|snapchat)/.test(h)){cls="social";eng=h.split(".")[0];}' +
  'else{cls="referral";}}catch(e){}}' +
  'var b=JSON.stringify({p:location.pathname.slice(0,120),r:cls,e:eng.slice(0,20)});' +
  'if(navigator.sendBeacon){navigator.sendBeacon("/api/pv",new Blob([b],{type:"application/json"}));}' +
  'else{fetch("/api/pv",{method:"POST",body:b,headers:{"content-type":"application/json"},keepalive:true}).catch(function(){});}' +
  '}catch(e){}})();</script>';

/* الحقن في مكان واحد: serveAsset بيمر عليه كل HTML بيخرج من الوركر. */
export function injectBeacon(html) {
  if (!html || html.indexOf("/api/pv") !== -1) return html;
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i === -1 ? html + BEACON : html.slice(0, i) + BEACON + html.slice(i);
}

const pvHits = new Map();
function pvLimited(ip) {
  const now = Date.now();
  const e = pvHits.get(ip);
  if (!e || now - e.t > 60000) { pvHits.set(ip, { t: now, n: 1 }); if (pvHits.size > 20000) pvHits.clear(); return false; }
  e.n++;
  return e.n > 120;
}

/* ذاكرة الجلسات: بصمة → آخر ظهور. بتنضّف كل ما تكبر، ومبتخرجش من الوركر. */
const sessions = new Map();
const SALT = (() => {
  const a = new Uint8Array(16);
  try { crypto.getRandomValues(a); } catch { for (let i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256); }
  return [...a].map(b => b.toString(16).padStart(2, "0")).join("");
})();

async function sessionKey(request) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  const ua = request.headers.get("user-agent") || "";
  const day = new Date().toISOString().slice(0, 10);
  const raw = SALT + "|" + day + "|" + ip + "|" + ua;
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    return [...new Uint8Array(buf)].slice(0, 12).map(b => b.toString(16).padStart(2, "0")).join("");
  } catch {
    /* بلا crypto (نادر): بصمة أضعف، وبرضه مؤقتة وفي الذاكرة بس */
    let h = 0;
    for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) | 0;
    return "f" + (h >>> 0).toString(16);
  }
}

function isNewSession(key) {
  const now = Date.now();
  if (sessions.size > 50000) {
    for (const [k, t] of sessions) if (now - t > SESSION_IDLE_MS) sessions.delete(k);
    if (sessions.size > 50000) sessions.clear();
  }
  const last = sessions.get(key) || 0;
  sessions.set(key, now);
  return now - last > SESSION_IDLE_MS;
}

const out = (status, obj) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" },
});

async function ensureTable(env) {
  try { await env.DB.prepare(DDL).run(); } catch (e) { /* موجودة بالفعل أو D1 مش متاح */ }
  try { await env.DB.prepare(MIGRATE).run(); } catch (e) { /* العمود موجود بالفعل */ }
}

export async function pvPost(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "x";
  if (pvLimited(ip)) return out(429, { ok: false, error: "rate_limited" });
  if (!env.DB) return out(503, { ok: false, error: "no_db" });

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 512) return out(413, { ok: false, error: "too_large" });
    body = JSON.parse(raw);
  } catch { return out(400, { ok: false, error: "bad_json" }); }
  if (!body || typeof body !== "object") return out(400, { ok: false, error: "bad_body" });

  const path = typeof body.p === "string" ? body.p.slice(0, 120) : "/";
  if (path.charAt(0) !== "/") return out(400, { ok: false, error: "bad_path" });
  const ref = REFS.has(body.r) ? body.r : "direct";
  const eng = typeof body.e === "string" ? body.e.replace(/[^a-z0-9.-]/gi, "").slice(0, 20) : "";
  const ts = new Date().toISOString();
  const fresh = isNewSession(await sessionKey(request)) ? 1 : 0;

  const ins = () => env.DB.prepare("INSERT INTO pv (ts, path, ref, eng, s) VALUES (?, ?, ?, ?, ?)").bind(ts, path, ref, eng, fresh).run();
  try {
    await ins();
  } catch {
    await ensureTable(env);
    try { await ins(); } catch { return out(503, { ok: false, error: "write_failed" }); }
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

export async function pvStats(request, env) {
  if (!env.DB) return out(503, { ok: false, error: "no_db" });
  const u = new URL(request.url);
  const days = Math.min(30, Math.max(1, parseInt(u.searchParams.get("days") || "7", 10) || 7));
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const note = "pageviews = pages opened by a real browser (bots do not run the beacon). sessions = estimate from an in-memory fingerprint that expires after 30 idle minutes; two people on the same wifi and browser can count as one. No cookies, no client storage, no IP or user-agent stored. by_path = the same rows split by page path, so test rows and scanner-like paths can be subtracted by hand.";
  try {
    const tot = await env.DB.prepare("SELECT COUNT(*) AS pv, COALESCE(SUM(s),0) AS sess FROM pv WHERE substr(ts,1,10) >= ?").bind(since).all();
    const byDay = await env.DB.prepare(
      "SELECT substr(ts,1,10) AS day, COUNT(*) AS pv, COALESCE(SUM(s),0) AS sess FROM pv WHERE substr(ts,1,10) >= ? GROUP BY day ORDER BY day DESC"
    ).bind(since).all();
    const byRef = await env.DB.prepare(
      "SELECT ref, COUNT(*) AS pv, COALESCE(SUM(s),0) AS sess FROM pv WHERE substr(ts,1,10) >= ? GROUP BY ref ORDER BY pv DESC"
    ).bind(since).all();
    /* تفصيل بالمسار: بيفرّق الزيارة الحقيقية من فحص آلي بيلف على مسارات غريبة، ومن صفوف اختبارنا نفسها. */
    const byPath = await env.DB.prepare(
      "SELECT path, COUNT(*) AS pv, COALESCE(SUM(s),0) AS sess, MIN(ts) AS first_ts, MAX(ts) AS last_ts FROM pv WHERE substr(ts,1,10) >= ? GROUP BY path ORDER BY pv DESC LIMIT 20"
    ).bind(since).all();
    const t = (tot.results && tot.results[0]) || {};
    return out(200, {
      ok: true,
      since,
      days,
      pageviews: t.pv || 0,
      sessions: t.sess || 0,
      by_day: byDay.results || [],
      by_source: byRef.results || [],
      by_path: byPath.results || [],
      note,
    });
  } catch (e) {
    return out(200, { ok: true, since, days, pageviews: 0, sessions: 0, by_day: [], by_source: [], by_path: [], note, error: String((e && e.message) || e).slice(0, 120) });
  }
}
