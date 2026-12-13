/* عدّاد من الطرف الأول: صفحات (page views) وجلسات (sessions)، وكل رقم مفصول بشر / بوت.
   الوسم بيتنفّذ في المتصفح، فالبوتات اللي بتقرا HTML بس مش بتنفّذه، فمش بتتعدّ أصلاً.

   الخصوصية: مفيش كوكيز، مفيش أي تخزين على جهاز الزائر (لا localStorage ولا sessionStorage)،
   ومفيش IP ولا User-Agent بيتكتبوا في قاعدة البيانات. الـUA بيتقرا في اللحظة عشان نطلع منه
   قرار واحد: بوت ولا لأ (0/1)، والقرار ده بس هو اللي بيتخزن.
   اللي بيتسجل في D1: وقت الزيارة (من السيرفر)، مسار الصفحة، نوع المصدر، اسم محرك البحث لو من بحث،
   علامة (s=1) لو الزيارة دي بدأت جلسة جديدة، وعلامة البوت (bot: 0 بشر، 1 بوت، -1 مش معروف).

   الجلسة: بتتحسب في ذاكرة السيرفر من بصمة مؤقتة (IP + User-Agent + ملح عشوائي لكل نسخة من الوركر + اليوم)
   مشفّرة بـSHA-256، والبصمة نفسها مش بتتخزن ولا بتخرج من الوركر. الجلسة بتنتهي بعد 30 دقيقة سكون.
   لأن الذاكرة مش مشتركة بين كل النسخ، وبتتصفّر مع إعادة التشغيل، فعدد الجلسات **تقديري** وبيتحسب للاتجاه مش للدقة:
   شخصين على نفس الواي فاي ونفس المتصفح ممكن يطلعوا جلسة واحدة.

   القراءة: GET /api/pv?days=7 — أرقام مجمّعة بس، مفيش بيانات شخصية، ومفيش رقم مدمج بشر+بوت. */

const REFS = new Set(["search", "direct", "social", "referral", "internal"]);
const DDL = "CREATE TABLE IF NOT EXISTS pv (ts TEXT NOT NULL, path TEXT NOT NULL, ref TEXT NOT NULL, eng TEXT NOT NULL DEFAULT '', s INTEGER NOT NULL DEFAULT 0, bot INTEGER NOT NULL DEFAULT -1)";
const MIGRATE_S = "ALTER TABLE pv ADD COLUMN s INTEGER NOT NULL DEFAULT 0";
const MIGRATE_BOT = "ALTER TABLE pv ADD COLUMN bot INTEGER NOT NULL DEFAULT -1";
const SESSION_IDLE_MS = 30 * 60 * 1000;
const MAX_ROWS = 50000;

/* علامات البوت في الـUA. قصدًا محافظة: متصفحات الناس العادية مش بتطابقها.
   "probe" جوه القائمة عشان صفوف اختبارنا إحنا تتحسب بوت مش بشر. */
const UA_BOT = /(bot\b|crawler|spider|slurp|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|pingdom|uptime|facebookexternalhit|embedly|curl\/|wget|python-requests|python-urllib|go-http-client|axios|okhttp|java\/|libwww|httpclient|scrapy|preview|probe)/i;

/* الوسم: صغير، بلا أي اعتماد خارجي، وبيخرج بلا ما يعطّل تحميل الصفحة. */
const BEACON = '<script>(function(){try{' +
  'var r=document.referrer||"",cls="direct",eng="";' +
  'if(r){try{var h=new URL(r).hostname.toLowerCase().replace(/^www\\./,"");' +
  'if(h===location.hostname){cls="internal";}' +
  'else if(/(^|\\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia|brave|startpage|qwant|naver|seznam)\\./.test(h)){cls="search";eng=h.split(".")[0];}' +
  'else if(/(facebook|instagram|twitter|x\\.com|t\\.co|linkedin|telegram|t\\.me|tiktok|whatsapp|youtube|reddit|pinterest|threads|snapchat)/.test(h)){cls="social";eng=h.split(".")[0];}' +
  'else{cls="referral";}}catch(e){}}' +
  'var b=JSON.stringify({p:location.pathname.slice(0,120),r:cls,e:eng.slice(0,20),w:(navigator.webdriver?1:0)});' +
  'if(navigator.sendBeacon){navigator.sendBeacon("/api/pv",new Blob([b],{type:"application/json"}));}' +
  'else{fetch("/api/pv",{method:"POST",body:b,headers:{"content-type":"application/json"},keepalive:true}).catch(function(){});}' +
  '}catch(e){}})();</script>';

/* الحقن في مكان واحد: serveAsset بيمر عليه كل HTML بيخرج من الوركر. */
export function injectBeacon(html) {
  if (!html || html.indexOf("/api/pv") !== -1) return html;
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i === -1 ? html + BEACON : html.slice(0, i) + BEACON + html.slice(i);
}

/* بوت ولا لأ: إشارة كلاود فلير الرسمية الأول، وبعدها الـUA، وبعدها إشارة المتصفح الآلي من الوسم.
   الـUA نفسه مش بيتخزن — القرار بس. */
export function isBot(request, clientFlag) {
  if (clientFlag === 1) return 1;
  try {
    const cf = (request && request.cf) || {};
    if (cf.verifiedBotCategory) return 1;
    if (cf.botManagement && cf.botManagement.verifiedBot) return 1;
  } catch (e) { /* cf مش موجود */ }
  let ua = "";
  try { ua = (request && request.headers && request.headers.get("user-agent")) || ""; } catch (e) { ua = ""; }
  if (!ua) return 1; /* من غير UA خالص: مش متصفح بيستخدمه حد */
  return UA_BOT.test(ua) ? 1 : 0;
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
  try { await env.DB.prepare(MIGRATE_S).run(); } catch (e) { /* العمود موجود بالفعل */ }
  try { await env.DB.prepare(MIGRATE_BOT).run(); } catch (e) { /* العمود موجود بالفعل */ }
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
  const bot = isBot(request, body.w === 1 ? 1 : 0);

  const ins = () => env.DB.prepare("INSERT INTO pv (ts, path, ref, eng, s, bot) VALUES (?, ?, ?, ?, ?, ?)").bind(ts, path, ref, eng, fresh, bot).run();
  try {
    await ins();
  } catch {
    await ensureTable(env);
    try { await ins(); } catch { return out(503, { ok: false, error: "write_failed" }); }
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

/* تجميع في JS على صفوف قليلة: أبسط وأسهل في الاختبار من CASE SUM في SQL. */
function bucket() { return { pageviews: 0, sessions: 0 }; }
function bump(b, r) { b.pageviews++; b.sessions += (r.s || 0); }
const dayOf = (ts) => String(ts || "").slice(0, 10);

export async function pvStats(request, env) {
  if (!env.DB) return out(503, { ok: false, error: "no_db" });
  const u = new URL(request.url);
  const days = Math.min(30, Math.max(1, parseInt(u.searchParams.get("days") || "7", 10) || 7));
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const note = "pageviews = pages opened by a browser that ran JavaScript. humans = bot 0, bots = bot 1 (Cloudflare verified-bot signal, user-agent, or navigator.webdriver). unknown = rows written before the bot column existed (-1); they are not counted as humans. sessions = estimate from an in-memory fingerprint that expires after 30 idle minutes; two people on the same wifi and browser can count as one. No cookies, no client storage, no IP or user-agent stored.";
  try {
    const read = () => env.DB.prepare("SELECT ts, path, ref, s, bot FROM pv WHERE substr(ts,1,10) >= ? ORDER BY ts DESC LIMIT " + MAX_ROWS).bind(since).all();
    let res;
    try {
      res = await read();
    } catch (e) {
      /* قاعدة قديمة بلا عمود bot: نترقّى مرة واحدة ونقرا تاني، بدل ما نرجّع أصفار كأنها الحقيقة. */
      if (!/no such column|no such table/i.test(String((e && e.message) || e))) throw e;
      await ensureTable(env);
      res = await read();
    }
    const rows = (res && res.results) || [];

    const humans = bucket(), bots = bucket(), unknown = bucket();
    const byDay = new Map(), bySource = new Map(), byPath = new Map();

    for (const r of rows) {
      const b = r.bot === 1 ? "bot" : r.bot === 0 ? "human" : "unknown";
      const side = b === "bot" ? bots : b === "human" ? humans : unknown;
      bump(side, r);

      const d = dayOf(r.ts);
      const day = byDay.get(d) || { day: d, human_pv: 0, human_sess: 0, bot_pv: 0, bot_sess: 0, unknown_pv: 0 };
      if (b === "human") { day.human_pv++; day.human_sess += (r.s || 0); }
      else if (b === "bot") { day.bot_pv++; day.bot_sess += (r.s || 0); }
      else day.unknown_pv++;
      byDay.set(d, day);

      const ref = r.ref || "direct";
      const src = bySource.get(ref) || { ref, human_pv: 0, human_sess: 0, bot_pv: 0, bot_sess: 0, unknown_pv: 0 };
      if (b === "human") { src.human_pv++; src.human_sess += (r.s || 0); }
      else if (b === "bot") { src.bot_pv++; src.bot_sess += (r.s || 0); }
      else src.unknown_pv++;
      bySource.set(ref, src);

      const p = r.path || "/";
      const row = byPath.get(p) || { path: p, human_pv: 0, human_sess: 0, bot_pv: 0, bot_sess: 0, unknown_pv: 0, first_ts: r.ts, last_ts: r.ts };
      if (b === "human") { row.human_pv++; row.human_sess += (r.s || 0); }
      else if (b === "bot") { row.bot_pv++; row.bot_sess += (r.s || 0); }
      else row.unknown_pv++;
      if (r.ts < row.first_ts) row.first_ts = r.ts;
      if (r.ts > row.last_ts) row.last_ts = r.ts;
      byPath.set(p, row);
    }

    const byPathOut = [...byPath.values()].sort((a, b) => (b.human_pv + b.bot_pv + b.unknown_pv) - (a.human_pv + a.bot_pv + a.unknown_pv)).slice(0, 20);

    return out(200, {
      ok: true,
      since,
      days,
      humans,
      bots,
      unknown,
      by_day: [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1)),
      by_source: [...bySource.values()].sort((a, b) => (b.human_pv + b.bot_pv + b.unknown_pv) - (a.human_pv + a.bot_pv + a.unknown_pv)),
      by_path: byPathOut,
      rows_read: rows.length,
      note,
    });
  } catch (e) {
    return out(200, { ok: true, since, days, humans: bucket(), bots: bucket(), unknown: bucket(), by_day: [], by_source: [], by_path: [], rows_read: 0, note, error: String((e && e.message) || e).slice(0, 120) });
  }
}
