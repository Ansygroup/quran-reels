/* عدّاد زوار من الطرف الأول (first-party page-view counter).
   الفكرة: الوسم بيتنفّذ في المتصفح، فالبوتات اللي بتقرا HTML بس مش بتنفّذه،
   فالرقم اللي بيتسجل هو صفحات اتفتحت من متصفح حقيقي.

   الخصوصية: مفيش كوكيز، مفيش أي تخزين على جهاز الزائر (لا localStorage ولا sessionStorage)،
   ومفيش IP ولا User-Agent بيتكتبوا في قاعدة البيانات. اللي بيتسجل تلات حاجات فقط:
   وقت الزيارة (السيرفر هو اللي بيحطه)، مسار الصفحة، ونوع مصدر الزيارة (بحث/مباشر/سوشيال/إحالة).
   نوع المصدر بيتحدد من document.referrer في المتصفح، ومش بيتخزن الـreferrer نفسه.

   القراءة: GET /api/pv?days=7 بيرجّع إجماليات يوم بيوم ومقسّمة على نوع المصدر.
   مفيش بيانات شخصية في الرد، فالقراءة مفتوحة. */

const REFS = new Set(["search", "direct", "social", "referral", "internal"]);
const DDL = "CREATE TABLE IF NOT EXISTS pv (ts TEXT NOT NULL, path TEXT NOT NULL, ref TEXT NOT NULL, eng TEXT NOT NULL DEFAULT '')";

/* الوسم: صغير، مفيش أي اعتماد خارجي، وبيخرج بلا ما يعطّل تحميل الصفحة. */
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
  return e.n > 120; /* 120 زيارة في الدقيقة من نفس الـIP كافية جدًا لزائر حقيقي */
}

const out = (status, obj) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" },
});

async function ensureTable(env) {
  try { await env.DB.prepare(DDL).run(); } catch (e) { /* موجودة بالفعل أو D1 مش متاح */ }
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

  const ins = () => env.DB.prepare("INSERT INTO pv (ts, path, ref, eng) VALUES (?, ?, ?, ?)").bind(ts, path, ref, eng).run();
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
  try {
    const byDay = await env.DB.prepare(
      "SELECT substr(ts,1,10) AS day, ref, COUNT(*) AS n FROM pv WHERE substr(ts,1,10) >= ? GROUP BY day, ref ORDER BY day DESC"
    ).bind(since).all();
    const tot = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM pv WHERE substr(ts,1,10) >= ?"
    ).bind(since).all();
    return out(200, {
      ok: true,
      since,
      days,
      total_pageviews: (tot.results && tot.results[0] && tot.results[0].total) || 0,
      rows: (byDay.results || []),
      note: "page views from real browsers (the beacon runs only in a browser). No cookies, no client storage, no IP or user-agent stored.",
    });
  } catch (e) {
    return out(200, { ok: true, since, days, total_pageviews: 0, rows: [], note: "no rows yet", error: String(e && e.message || e).slice(0, 120) });
  }
}
