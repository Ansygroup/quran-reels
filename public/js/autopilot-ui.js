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
  uploadHint: "اختر ملف MP4/WebM جاهز من جهازك.",
  titleField: "العنوان",
  captionField: "الوصف",
  tagsField: "وسوم (#quran #shorts)",
  send: "أضف للمكتبة",
  disconnect: "فصل القناة",
  purge: "حذف بياناتي",
  loginFirst: "سجّل الدخول الأول عشان تستخدم الأتمتة.",
  ok: "تم",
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

function whenLocal(iso, tz) {
  if (!iso) return T.none;
  try {
    return new Intl.DateTimeFormat("ar-EG", {
      timeZone: tz || undefined, weekday: "short", day: "2-digit", month: "short",
      hour: "2-digit", minute: "2-digit", hour12: true,
    }).format(new Date(iso));
  } catch { return iso; }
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
    const { settings, connection, library, next_slot, quota, notifications } = state;
    const connected = connection && connection.status === "connected";
    const body = mount.querySelector("[data-body]");

    body.innerHTML = `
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
          <li>${esc(T.quota)}: <b>${esc(quota.used)} / ${esc(quota.cap)}</b></li>
          <li>${esc(T.library)}: <b>${esc(library.unused)} ${esc(T.unused)}</b> (${esc(library.total)})</li>
        </ul>
      ` : `<div class="lp-cta" style="margin:12px 0">
             <button class="btn btn-em" data-act="connect">${esc(T.connect)}</button>
           </div>`}
      <h3>${esc(T.upload)}</h3>
      <p>${esc(T.uploadHint)}</p>
      <form data-upload>
        <input type="file" name="video" accept="video/mp4,video/webm" required>
        <input name="title" placeholder="${esc(T.titleField)}" maxlength="100" required>
        <input name="caption" placeholder="${esc(T.captionField)}" maxlength="4000">
        <input name="hashtags" placeholder="${esc(T.tagsField)}" maxlength="500" value="#quran #shorts">
        <button class="btn btn-em" type="submit">${esc(T.send)}</button>
      </form>
      <h3>${esc(T.notifications)}</h3>
      <ul>${(notifications || []).map(n => `<li>${esc(n.text)}${n.url ? ` · <a href="${esc(n.url)}" target="_blank" rel="noopener">YouTube</a>` : ""}</li>`).join("") || `<li>${esc(T.none)}</li>`}</ul>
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
    body.querySelector("[data-upload]")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const form = new FormData(ev.target);
      const file = form.get("video");
      if (!file || !file.size) return alert("اختر ملف الفيديو");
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
