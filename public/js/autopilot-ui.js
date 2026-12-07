/*
 * لوحة الأوتوبايلوت — قرآن ريلز
 * ---------------------------------------------------------------------------
 * عنصر واحد يتركّب في أي صفحة: <div data-autopilot></div>
 * وبعدها:  <script type="module" src="/js/autopilot-ui.js"></script>
 *
 * التوكن: الدالة لازم ترجّع Firebase ID token. المصدر بالترتيب:
 *   1) window.QRAutopilotToken  (دالة الصفحة تعرّفها)
 *   2) firebase.auth().currentUser.getIdToken()  (لو Firebase compat محمّل)
 *
 * كل الطلبات بتروح بـAuthorization: Bearer، والـuid بيتحدد من التوكن على السيرفر.
 * الحالة: مختبَر بالمحاكاة على مستوى الـAPI؛ الواجهة نفسها ما اترندرش في متصفح
 * حقيقي لأن صفحة الحساب مش موجودة في فرع main.
 */

const API = "/api";
/** نفس حد السيرفر (24 MiB) — السيرفر هو اللي بيرفض فعلًا، ده تحذير مبكر. */
const MAX_VIDEO_BYTES = 24 * 1024 * 1024;

const T = {
  title: "النشر التلقائي على يوتيوب",
  subtitle: "اربط قناتك، والنظام ينشر ٢-٣ فيديوهات يوميًا بفاصل ٨ ساعات من مكتبتك.",
  connect: "اربط قناة يوتيوب",
  connected: "القناة مرتبطة",
  notConnected: "مفيش قناة مرتبطة",
  enable: "تشغيل الأتمتة",
  disable: "إيقاف الأتمتة",
  perDay: "فيديوهات في اليوم",
  startHour: "أول موعد في اليوم",
  save: "حفظ الإعدادات",
  nextSlot: "الرفع القادم",
  none: "لا يوجد",
  quota: "حصة الرفع اليوم",
  library: "المكتبة",
  unused: "جاهز للنشر",
  notifications: "آخر النتائج",
  upload: "أضف فيديو للمكتبة",
  uploadHint: "اختر ملف MP4/WebM جاهز من جهازك — أقصى حجم ٢٤ ميجا (يكفي ريلز لحد ~٣ دقايق).",
  tooBig: "الملف أكبر من الحد",
  titleField: "العنوان",
  captionField: "الوصف",
  tagsField: "وسوم (#quran #shorts)",
  send: "أضف للمكتبة",
  disconnect: "فصل القناة",
  purge: "حذف بياناتي",
  loginFirst: "سجّل الدخول الأول عشان تستخدم الأتمتة.",
  healthBroken: "الأتمتة متوقفة حاليًا: إعداد على السيرفر ناقص، ومفيش أي فيديو هيتنشر لحد ما يتصلّح. كلّمنا على support@chatora.us.ci",
  ok: "تم",
  chooseFile: "اختار ملف",
  changeFile: "تغيير الملف",
  noFile: "مفيش ملف مختار",
  missedTitle: "سلوتات عدّت من غير نشر",
  missedWhy: {
    no_attempt: "مفيش محاولة اتسجلت",
    abandoned_claim: "محاولة اتقطعت قبل ما تبدأ",
    failed: "الرفع فشل",
    unknown: "الرفع اتقطع بعد ما بدأ — راجع يوتيوب",
  },
  missedWhyOther: "من غير نشر",
};

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function tokenProvider() {
  if (typeof window.QRAutopilotToken === "function") return window.QRAutopilotToken;
  const fb = window.firebase;
  if (fb && typeof fb.auth === "function") {
    return async () => {
      const user = fb.auth().currentUser;
      if (!user) throw new Error(T.loginFirst);
      return user.getIdToken();
    };
  }
  return async () => { throw new Error(T.loginFirst); };
}

async function call(path, { method = "GET", body, form, token } = {}) {
  const headers = { authorization: `Bearer ${token}` };
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers["content-type"] = "application/json"; payload = JSON.stringify(body); }
  const r = await fetch(`${API}${path}`, { method, headers, body: payload, credentials: "same-origin" });
  const text = await r.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* غير JSON */ }
  if (!r.ok) throw new Error(json.error || `فشل الطلب (${r.status})`);
  return json;
}

/**
 * وقت محلي مقروء. الساعة بتتحاط بعوازل BiDi (U+2066…U+2069) لأن "٠٤:٠٠" جوّا نص
 * عربي بيتقلب بصريًا لـ"٠٠:٤٠" — الرقم يبقى صح في البيانات وغلط على الشاشة.
 */
function whenLocal(iso, tz) {
  if (!iso) return T.none;
  try {
    const d = new Date(iso);
    const date = new Intl.DateTimeFormat("ar-EG", {
      timeZone: tz || undefined, weekday: "short", day: "2-digit", month: "short",
    }).format(d);
    const time = new Intl.DateTimeFormat("ar-EG", {
      timeZone: tz || undefined, hour: "2-digit", minute: "2-digit", hour12: true,
    }).format(d);
    return `${date}، \u2066${time}\u2069`;
  } catch { return iso; }
}

/** حجم الملف بالعربي، مش "2.4 MB". */
function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  const ar = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 });
  if (n >= 1024 * 1024) return `${ar.format(n / (1024 * 1024))} ميجا`;
  if (n >= 1024) return `${ar.format(n / 1024)} كيلو`;
  return `${ar.format(n)} بايت`;
}

/** ستايل صغير خاص بالمكوّن، عشان الحقل المخفي واللينك مايعتمدوش على ستايل الصفحة. */
function ensureStyles() {
  if (typeof document === "undefined" || document.getElementById("qr-autopilot-styles")) return;
  const st = document.createElement("style");
  st.id = "qr-autopilot-styles";
  st.textContent = [
    ".qr-file{display:flex;align-items:center;gap:10px;flex-wrap:wrap}",
    ".qr-file-input{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}",
    ".qr-file-input:focus+.qr-file-btn,.qr-file-input:focus-visible+.qr-file-btn{outline:3px solid #1f5130;outline-offset:2px}",
    ".qr-file-btn{cursor:pointer;display:inline-block}",
    ".qr-file-meta{font-size:14px;opacity:.75}",
    ".qr-link{color:inherit;text-decoration:none;border-bottom:1px solid rgba(31,81,48,.35)}",
    ".qr-link:hover,.qr-link:focus-visible{border-bottom-color:currentColor}",
    ".qr-alert{display:block;background:#fdecec;border:1px solid #e0b0b0;color:#8a1c1c;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:14px;font-weight:600;line-height:1.6}",
  ].join("");
  document.head.appendChild(st);
}

/** نفس الحماية للأرقام اللي جنب بعضها: "١ / ١٠٠" كان بيظهر "١٠٠ / ١". */
function ltr(value) {
  return `\u2066${value}\u2069`;
}

function statusBanner(mount) {
  const q = new URLSearchParams(location.search).get("youtube");
  if (!q) return "";
  const msg = {
    connected: "تم ربط القناة ✓",
    denied: "رفضت الوصول من جوجل — الأتمتة محتاجة إذن الرفع.",
    failed: "فشل الربط — جرّب تاني.",
    no_refresh_token: "جوجل مرجّعش تصريح تجديد — افصل الربط من حساب جوجل وجرّب تاني.",
    missing_code: "رد جوجل ناقص — جرّب تاني.",
  }[q] || "";
  const url = new URL(location.href);
  url.searchParams.delete("youtube");
  history.replaceState(null, "", url.toString());
  return msg ? `<p class="count-badge" style="margin-bottom:12px">${esc(msg)}</p>` : "";
}

export async function initAutopilot(mount, { getToken = tokenProvider() } = {}) {
  if (!mount) return;
  ensureStyles();

  const shell = (inner) => {
    mount.innerHTML = `
      <section class="lp-sec" data-autopilot-panel>
        <h2>${esc(T.title)}</h2>
        <p>${esc(T.subtitle)}</p>
        ${statusBanner(mount)}
        <div data-body>${inner}</div>
      </section>`;
  };

  const render = async () => {
    shell(`<p>…</p>`);
    let state;
    try {
      state = await call("/autopilot", { token: await getToken() });
    } catch (e) {
      mount.querySelector("[data-body]").innerHTML =
        `<p class="count-badge">${esc(e.message)}</p>
         <button class="btn btn-em" data-act="connect">${esc(T.connect)}</button>`;
      wire(mount);
      return;
    }
    const { settings, connection, library, next_slot, quota, notifications, missed, health } = state;
    const connected = connection && connection.status === "connected";
    const body = mount.querySelector("[data-body]");

    body.innerHTML = `
      ${health && health.ok === false ? `<p class="qr-alert" role="alert" data-health-alert>${esc(T.healthBroken)}</p>` : ""}
      <p class="count-badge">${connected ? esc(T.connected) + " · " + esc(connection.channel_title || connection.channel_id) : esc(T.notConnected)}</p>
      ${connected ? `
        <div class="lp-cta" style="margin:12px 0">
          <button class="btn btn-em" data-act="toggle">${esc(settings.enabled ? T.disable : T.enable)}</button>
          <button class="btn btn-em" data-act="disconnect">${esc(T.disconnect)}</button>
          <button class="btn btn-em" data-act="purge">${esc(T.purge)}</button>
        </div>
        <label>${esc(T.perDay)}
          <select data-field="per_day">
            <option value="2" ${settings.per_day === 2 ? "selected" : ""}>2</option>
            <option value="3" ${settings.per_day === 3 ? "selected" : ""}>3</option>
          </select>
        </label>
        <label>${esc(T.startHour)}
          <select data-field="start_hour">
            ${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${settings.start_hour === h ? "selected" : ""}>${String(h).padStart(2, "0")}:00</option>`).join("")}
          </select>
        </label>
        <button class="btn btn-em" data-act="save">${esc(T.save)}</button>
        <ul>
          <li>${esc(T.nextSlot)}: <b>${esc(whenLocal(next_slot && next_slot.at, settings.tz))}</b></li>
          <li>${esc(T.quota)}: <b>${esc(ltr(`${quota.used} / ${quota.cap}`))}</b></li>
          <li>${esc(T.library)}: <b>${esc(library.unused)} ${esc(T.unused)}</b> (${esc(library.total)})</li>
        </ul>
        ${(missed || []).length ? `<div class="count-badge" data-missed>
          <b>${esc(T.missedTitle)}</b>
          <ul>${missed.map(m => `<li>${esc(m.at ? whenLocal(m.at, settings.tz) : String(m.slot || "").replace("T", " "))} — ${esc(T.missedWhy[m.reason] || T.missedWhy[m.state] || T.missedWhyOther)}</li>`).join("")}</ul>
        </div>` : ""}
      ` : `<div class="lp-cta" style="margin:12px 0">
             <button class="btn btn-em" data-act="connect">${esc(T.connect)}</button>
           </div>`}
      <h3>${esc(T.upload)}</h3>
      <p>${esc(T.uploadHint)}</p>
      <form data-upload>
        <div class="qr-file">
          <input id="qr-video-file" class="qr-file-input" type="file" name="video" accept="video/mp4,video/webm">
          <label class="btn btn-em qr-file-btn" for="qr-video-file">${esc(T.chooseFile)}</label>
          <span class="qr-file-meta" data-file-meta aria-live="polite">${esc(T.noFile)}</span>
        </div>
        <input name="title" placeholder="${esc(T.titleField)}" maxlength="100" required>
        <input name="caption" placeholder="${esc(T.captionField)}" maxlength="4000">
        <input name="hashtags" placeholder="${esc(T.tagsField)}" maxlength="500" value="#quran #shorts">
        <button class="btn btn-em" type="submit">${esc(T.send)}</button>
      </form>
      <h3>${esc(T.notifications)}</h3>
      <ul>${(notifications || []).map(n => `<li>${esc(n.text)}${n.url ? ` · <a class="qr-link" href="${esc(n.url)}" target="_blank" rel="noopener">YouTube ↗</a>` : ""}</li>`).join("") || `<li>${esc(T.none)}</li>`}</ul>
    `;
    wire(mount, { state });
  };

  const wire = (root, ctx = {}) => {
    const body = root.querySelector("[data-body]");
    body.querySelector('[data-act="connect"]')?.addEventListener("click", async () => {
      try {
        const { url } = await call("/oauth/start?json=1", { method: "POST", token: await getToken() });
        location.href = url;
      } catch (e) { alert(e.message); }
    });
    body.querySelector('[data-act="toggle"]')?.addEventListener("click", async () => {
      const next = !ctx.state.settings.enabled;
      try {
        await call("/autopilot", {
          method: "POST", token: await getToken(),
          body: { action: "set_enabled", enabled: next, expected_revision: ctx.state.settings.revision },
        });
        await render();
      } catch (e) { alert(e.message); await render(); }
    });
    body.querySelector('[data-act="save"]')?.addEventListener("click", async () => {
      const perDay = Number(body.querySelector('[data-field="per_day"]').value);
      const startHour = Number(body.querySelector('[data-field="start_hour"]').value);
      try {
        await call("/autopilot", {
          method: "POST", token: await getToken(),
          body: { action: "save", per_day: perDay, start_hour: startHour, tz: ctx.state.settings.tz, expected_revision: ctx.state.settings.revision },
        });
        await render();
      } catch (e) { alert(e.message); await render(); }
    });
    body.querySelector('[data-act="disconnect"]')?.addEventListener("click", async () => {
      if (!confirm("فصل القناة هيوقف النشر التلقائي فورًا. نكمل؟")) return;
      try {
        await call("/autopilot", { method: "POST", token: await getToken(), body: { action: "disconnect" } });
        await render();
      } catch (e) { alert(e.message); }
    });
    body.querySelector('[data-act="purge"]')?.addEventListener("click", async () => {
      if (!confirm("ده هيمسح فيديوهاتك من التخزين وسجل النشر والإعدادات وربط القناة نهائيًا. نكمل؟")) return;
      try {
        await call("/autopilot", { method: "POST", token: await getToken(), body: { action: "delete_all", confirm: "DELETE" } });
        await render();
      } catch (e) { alert(e.message); }
    });
    const fileInput = body.querySelector('input[name="video"]');
    fileInput?.addEventListener("change", () => {
      const f = fileInput.files && fileInput.files[0];
      const meta = body.querySelector("[data-file-meta]");
      const label = body.querySelector(".qr-file-btn");
      if (!f) {
        if (meta) meta.textContent = T.noFile;
        if (label) label.textContent = T.chooseFile;
        return;
      }
      if (f.size > MAX_VIDEO_BYTES) {
        if (meta) meta.textContent = `${T.tooBig}: ${formatBytes(f.size)} — ${formatBytes(MAX_VIDEO_BYTES)}`;
        if (label) label.textContent = T.changeFile;
        return;
      }
      if (meta) meta.textContent = `${f.name} — ${formatBytes(f.size)}`;
      if (label) label.textContent = T.changeFile;
    });

    body.querySelector("[data-upload]")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const form = new FormData(ev.target);
      const file = form.get("video");
      if (!file || !file.size) return alert("اختر ملف الفيديو");
      if (file.size > MAX_VIDEO_BYTES) return alert(`${T.tooBig}: ${formatBytes(file.size)} — ${formatBytes(MAX_VIDEO_BYTES)}`);
      const fd = new FormData();
      fd.append("video", file);
      fd.append("title", form.get("title") || "ريلز قرآن");
      fd.append("caption", form.get("caption") || "");
      fd.append("hashtags", form.get("hashtags") || "");
      const btn = ev.target.querySelector("button");
      btn.disabled = true; btn.textContent = "جارٍ الرفع…";
      try {
        await call("/publish", { method: "POST", form: fd, token: await getToken() });
        await render();
      } catch (e) {
        alert(e.message);
        btn.disabled = false; btn.textContent = T.send;
      }
    });
  };

  await render();
}

/* تركيب تلقائي لو الصفحة فيها <div data-autopilot> */
if (typeof document !== "undefined") {
  const boot = () => {
    const mount = document.querySelector("[data-autopilot]");
    if (mount) initAutopilot(mount).catch((e) => console.error(e));
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
