/**
 * YouTube upload surface for the autopilot.
 *
 * Only two scopes are requested: youtube.upload (the minimum needed to publish)
 * and youtube.readonly (to read back the channel name/id for the dashboard).
 * Both are sensitive scopes, so the Google Cloud project must pass OAuth
 * verification before any user outside the test list can connect.
 *
 * Scheduling uses status.publishAt on the same videos.insert call:
 * https://developers.google.com/youtube/data/reference/rest/v3/videos
 * "It can be set only if the video's privacy status is private and the video has
 * never been published. Scheduling a time in the past publishes the video immediately."
 */

export const UPLOAD_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
export const READ_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
export const SCOPES = `${UPLOAD_SCOPE} ${READ_SCOPE}`;

export const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const UPLOAD_ENDPOINT = "https://www.googleapis.com/upload/youtube/v3/videos";
const UPLOAD_HOST = "www.googleapis.com";
const UPLOAD_PATH = "/upload/youtube/v3/videos";

export function buildAuthUrl({ clientId, redirectUri, state, loginHint = "" }) {
  const u = new URL(AUTH_ENDPOINT);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", SCOPES);
  u.searchParams.set("access_type", "offline");   // refresh token, needed for cron
  u.searchParams.set("prompt", "consent");        // force a refresh token on re-connect
  u.searchParams.set("include_granted_scopes", "true");
  u.searchParams.set("state", state);
  if (loginHint) u.searchParams.set("login_hint", loginHint);
  return u.toString();
}

export class UploadError extends Error {
  constructor(kind, message, { phase = "init", status = 0, retryAfterMs = 0 } = {}) {
    super(message);
    this.name = "UploadError";
    this.kind = kind;           // auth | quota | retry | permanent | unknown
    this.phase = phase;         // init | put | meta
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Map a Google error response onto a retry decision. */
export function classifyFailure(status, bodyText = "") {
  const body = String(bodyText || "").slice(0, 4000);
  const lower = body.toLowerCase();
  if (status === 401 || lower.includes("invalid_grant") || lower.includes("invalid_token")) {
    return { kind: "auth", reason: "أعاد جوجل 401 — التوكن مرفوض" };
  }
  if (status === 403 && (lower.includes("quotaexceeded") || lower.includes("dailylimitexceeded") || lower.includes("uploadlimitexceeded"))) {
    return { kind: "quota", reason: "حصة الرفع اليومية خلصت" };
  }
  if (status === 403 && lower.includes("ratelimitexceeded")) {
    return { kind: "retry", reason: "حد المعدل — إعادة محاولة" };
  }
  if (status === 429) return { kind: "retry", reason: "429 من جوجل — إعادة محاولة" };
  if (status >= 500) return { kind: "retry", reason: `خطأ ${status} من جوجل — إعادة محاولة` };
  if (status >= 400) return { kind: "permanent", reason: `جوجل رفض الطلب (${status})` };
  return { kind: "retry", reason: `استجابة غير متوقعة (${status})` };
}

async function postForm(fetchImpl, url, params) {
  const r = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const text = await r.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* keep empty */ }
  return { ok: r.ok, status: r.status, json, text };
}

export async function exchangeCode({ code, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
  const out = await postForm(fetchImpl, TOKEN_ENDPOINT, {
    code, client_id: clientId, client_secret: clientSecret,
    redirect_uri: redirectUri, grant_type: "authorization_code",
  });
  if (!out.ok || !out.json.access_token) {
    throw new UploadError("auth", `تبادل الكود فشل: ${String(out.json.error || out.status).slice(0, 80)}`, { phase: "meta", status: out.status });
  }
  return out.json;
}

export async function refreshAccessToken({ refreshToken, clientId, clientSecret, fetchImpl = fetch }) {
  const out = await postForm(fetchImpl, TOKEN_ENDPOINT, {
    refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret,
    grant_type: "refresh_token",
  });
  if (!out.ok || !out.json.access_token) {
    const kind = out.status === 400 || out.status === 401 ? "auth" : "retry";
    throw new UploadError(kind, `تجديد التوكن فشل: ${String(out.json.error || out.status).slice(0, 80)}`, { phase: "meta", status: out.status });
  }
  return out.json;
}

export async function fetchChannel({ accessToken, fetchImpl = fetch }) {
  /* fields=items(id,snippet/title) so the request returns the channel id and title
   * and nothing else — the privacy page claims exactly that. */
  const u = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&fields=items(id,snippet/title)";
  const r = await fetchImpl(u, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!r.ok) throw new UploadError("auth", `قراءة القناة فشلت (${r.status})`, { phase: "meta", status: r.status });
  const j = await r.json();
  const item = (j.items || [])[0];
  if (!item) throw new UploadError("permanent", "الحساب ده مش مرتبط بأي قناة يوتيوب", { phase: "meta" });
  return { id: item.id, title: item.snippet?.title || "" };
}

function validUploadLocation(loc) {
  if (!loc) return false;
  try {
    const u = new URL(loc);
    return u.protocol === "https:" && u.host === UPLOAD_HOST && u.pathname === UPLOAD_PATH;
  } catch { return false; }
}

export function buildVideoBody({ title, description = "", tags = [], publishAt, visibility = "private", madeForKids = false }) {
  const cleanTags = (Array.isArray(tags) ? tags : String(tags || "").split(/[\s,]+/))
    .map(t => String(t).replace(/^#/, "").trim())
    .filter(Boolean)
    .slice(0, 25);
  const status = {
    privacyStatus: visibility,
    selfDeclaredMadeForKids: madeForKids,
  };
  // publishAt مسموح بس لما الفيديو private: يوتيوب بيرفض الجدولة على unlisted/public.
  if (publishAt && visibility === "private") status.publishAt = new Date(publishAt).toISOString();
  return {
    snippet: {
      title: String(title || "ريلز قرآن").slice(0, 100),
      description: String(description || "").slice(0, 4800),
      tags: cleanTags,
      defaultLanguage: "ar",
      defaultAudioLanguage: "ar",
    },
    status,
  };
}

/**
 * Resumable upload of one video.
 *
 * Phases matter: a failure during init means YouTube never received bytes and the
 * slot can be retried safely. A failure during put means bytes may have landed, so
 * the caller must mark the slot ambiguous instead of retrying blindly.
 */
export async function uploadVideo({ accessToken, bytes, mimeType = "video/mp4", meta, publishAt, visibility = "private", fetchImpl = fetch }) {
  const body = buildVideoBody({ ...meta, publishAt, visibility });
  let init;
  try {
    init = await fetchImpl(`${UPLOAD_ENDPOINT}?uploadType=resumable&part=snippet,status`, {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        "x-upload-content-length": String(bytes.byteLength),
        "x-upload-content-type": mimeType,
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new UploadError("retry", `تعذّر بدء الرفع: ${String(e && e.message || e).slice(0, 120)}`, { phase: "init" });
  }
  if (!init.ok) {
    const text = await init.text().catch(() => "");
    const c = classifyFailure(init.status, text);
    throw new UploadError(c.kind, c.reason, { phase: "init", status: init.status });
  }
  const location = init.headers.get("location");
  if (!validUploadLocation(location)) {
    throw new UploadError("permanent", "جوجل أعاد رابط رفع غير متوقع", { phase: "init", status: init.status });
  }
  let put;
  try {
    put = await fetchImpl(location, {
      method: "PUT",
      redirect: "error",
      headers: { "content-type": mimeType },
      body: bytes,
    });
  } catch (e) {
    throw new UploadError("unknown", `انقطع الرفع بعد بدايته: ${String(e && e.message || e).slice(0, 120)}`, { phase: "put" });
  }
  const text = await put.text().catch(() => "");
  let json = {};
  try { json = JSON.parse(text); } catch { /* keep empty */ }
  if (!put.ok) {
    const c = classifyFailure(put.status, text);
    throw new UploadError(c.kind, c.reason, { phase: "put", status: put.status });
  }
  if (!json.id || typeof json.id !== "string") {
    throw new UploadError("unknown", "رد الرفع ناقص — الفيديو قد يكون وصل", { phase: "put", status: put.status });
  }
  return {
    videoId: json.id,
    url: `https://www.youtube.com/shorts/${json.id}`,
    uploadStatus: json.status?.uploadStatus || "uploaded",
    privacyStatus: json.status?.privacyStatus || "private",
    publishAt: json.status?.publishAt || body.status.publishAt || null,
  };
}
