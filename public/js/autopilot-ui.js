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
  armed: "الأتمتة شغالة — أول فيديو هيتنشر",
  emptyLib: "مكتبتك فاضية، وده عادي: المولّد بيعمل الفيديو بنفسه. لو رفعت فيديو جاهز، هينشر منه الأول قبل ما يولّد.",
  reciterLabel: "القارئ",
  reauth: "جوجل لغى تصريح القناة، والنشر واقف. اضغط «اربط قناة يوتيوب» من جديد عشان يرجع.",
  connectedOn: "القناة اتربطت والأتمتة اتفعّلت — أول فيديو هيتنشر",
  relinkedOn: "القناة اتربطت من جديد. الأتمتة زي ما هي — شغالة.",
  relinkedOff: "القناة اتربطت من جديد. الأتمتة لسه واقفة — شغّلها لما تكون جاهز.",
  termsTitle: "قبل ما تربط — الشروط",
  termsChannel: "القناة",
  termsChannelValue: "اللي هتختارها في الخطوة الجاية عند جوجل",
  termsSchedule: "النشر",
  termsPrivacy: "الخصوصية",
  termsFirst: "أول تشغيل",
  termsGo: "تمام، اربط القناة",
  termsCancel: "إلغاء",
  everyHours: "كل ٨ ساعات",
  connectedCap: "القناة اتربطت، بس مش قدرنا نفعّل الأتمتة: وصلنا سقف الحسابات على مشروع الرفع. كلّمنا على support@chatora.us.ci.",
  lastError: "آخر محاولة فشلت:",
  contentLabel: "نوع المحتوى",
  privacyLabel: "الخصوصية",
  disconnectHint: "«فصل القناة» بيوقف النشر فورًا وبيمسح تصريح يوتيوب. «حذف بياناتي» بيمسح الفيديوهات والسجل والإعدادات نهائيًا.",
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
    ".qr-hint{font-size:13px;opacity:.8;line-height:1.8;margin:6px 0 12px}",
    ".qr-note{display:block;background:rgba(230,196,106,.12);border:1px solid rgba(230,196,106,.45);color:inherit;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:15px;line-height:1.9}",
    ".qr-alert{display:block;background:#fdecec;border:1px solid #e0b0b0;color:#8a1c1c;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:14px;font-weight:600;line-height:1.6}",
  ].join("");
  document.head.appendChild(st);
}

/** نفس الحماية للأرقام اللي جنب بعضها: "١ / ١٠٠" كان بيظهر "١٠٠ / ١". */
function ltr(value) {
  return `\u2066${value}\u2069`;
}

/** أقرب سلوت جاي من إعدادات المستخدم، محسوب على توقيته هو مش على توقيت المتصفح. */
function nextSlotAt(settings) {
  const perDay = Number(settings.per_day) === 2 ? 2 : 3;
  const step = 24 / perDay;
  const start = Number(settings.start_hour) || 0;
  let h = 0, m = 0;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: settings.tz || undefined, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    const hm = parts.split(":");
    h = Number(hm[0]) || 0; m = Number(hm[1]) || 0;
  } catch { const d = new Date(); h = d.getHours(); m = d.getMinutes(); }
  const nowMin = h * 60 + m;
  let best = null;
  for (let d = 0; d < 3; d++) {
    for (let k = 0; k < perDay; k++) {
      const offset = d * 1440 + ((start + k * step) % 24) * 60 - nowMin;
      if (offset > 0 && (best === null || offset < best)) best = offset;
    }
  }
  return best === null ? null : new Date(Date.now() + best * 60000);
}

let justConnected = false;
let justRelinked = false;
function statusBanner(mount) {
  const q = new URLSearchParams(location.search).get("youtube");
  if (!q) return "";
  if (q === "connected") justConnected = true;
  if (q === "relinked") justRelinked = true;
  const msg = {
    connected: "تم ربط القناة والأتمتة اتفعّلت ✓",
    connected_cap: "القناة اتربطت، بس الأتمتة محتاجة مساحة على مشروع الرفع — كلّمنا على support@chatora.us.ci.",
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
    const gen = state.generator || {};
    const connected = connection && connection.status === "connected";
    const body = mount.querySelector("[data-body]");

    body.innerHTML = `
      ${health && health.ok === false ? `<p class="qr-alert" role="alert" data-health-alert>${esc(T.healthBroken)}</p>` : ""}
      ${gen.needs_reauth ? `<p class="qr-alert" role="alert" data-reauth>${esc(T.reauth)}</p>` : ""}
      ${justConnected ? `<p class="qr-note" data-just-connected>${esc(`${T.connectedOn}: ${whenLocal((next_slot && next_slot.at) || (nextSlotAt({ ...settings, ...gen }) ? nextSlotAt({ ...settings, ...gen }).toISOString() : ""), settings.tz)}`)}</p>` : ""}
      ${justRelinked ? `<p class="qr-note" data-relinked>${esc(settings.enabled ? T.relinkedOn : T.relinkedOff)}</p>` : ""}
      <p class="count-badge">${connected ? esc(T.connected) + " · " + esc(connection.channel_title || connection.channel_id) : esc(T.notConnected)}</p>
      ${connected ? `
        <div class="lp-cta" style="margin:12px 0">
          <button class="btn btn-em" data-act="toggle">${esc(settings.enabled ? T.disable : T.enable)}</button>
          <button class="btn btn-em" data-act="disconnect">${esc(T.disconnect)}</button>
          <button class="btn btn-em" data-act="purge">${esc(T.purge)}</button>
        </div>
        <p class="qr-hint" data-hint>${esc(T.disconnectHint)}</p>
        ${gen.last_status === "failed" && gen.last_error ? `<p class="qr-hint" data-last-error>${esc(T.lastError)} ${esc(String(gen.last_error).slice(0, 160))}</p>` : ""}
        ${settings.enabled && !gen.needs_reauth && !justConnected ? `<p class="qr-note" data-armed>${esc(`${T.armed}: ${whenLocal((next_slot && next_slot.at) || (nextSlotAt({ ...settings, ...gen }) ? nextSlotAt({ ...settings, ...gen }).toISOString() : ""), settings.tz)}`)}</p>` : ""}
        <label>${esc(T.perDay)}
          <select data-field="per_day">
            <option value="2" ${(gen.per_day ?? settings.per_day) === 2 ? "selected" : ""}>2</option>
            <option value="3" ${(gen.per_day ?? settings.per_day) === 3 ? "selected" : ""}>3</option>
          </select>
        </label>
        <label>${esc(T.startHour)}
          <select data-field="start_hour">
            ${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${(gen.start_hour ?? settings.start_hour) === h ? "selected" : ""}>${String(h).padStart(2, "0")}:00</option>`).join("")}
          </select>
        </label>
        <p class="qr-hint" data-reciter>${esc(T.reciterLabel)}: <b>${esc(gen.reciter_name || "عاقب عزيز")}</b> — القارئ الوحيد الموثّق حقوقه للنشر التلقائي.</p>
        <label>${esc(T.contentLabel)}
          <select data-field="content_mode">
            ${((gen.options && gen.options.content_modes) || [{ id: "mix", name: "منوّع" }]).map((m) => `<option value="${esc(m.id)}" ${(gen.content_mode || "mix") === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}
          </select>
        </label>
        <label>${esc(T.privacyLabel)}
          <select data-field="privacy">
            ${((gen.options && gen.options.privacy) || [{ id: "private", name: "خاص" }]).map((v) => `<option value="${esc(v.id)}" ${(gen.privacy || "private") === v.id ? "selected" : ""}>${esc(v.name)}</option>`).join("")}
          </select>
        </label>
        <button class="btn btn-em" data-act="save">${esc(T.save)}</button>
        <ul>
          <li>${esc(T.nextSlot)}: <b>${esc(whenLocal((next_slot && next_slot.at) || (settings.enabled && !gen.needs_reauth && nextSlotAt({ ...settings, ...gen }) ? nextSlotAt({ ...settings, ...gen }).toISOString() : ""), settings.tz))}</b></li>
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
      ${(library.unused || 0) === 0 ? `<p class="qr-note" data-empty-lib role="status">${esc(T.emptyLib)}</p>` : ""}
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
    justConnected = false;
    justRelinked = false;
    wire(mount, { state });
  };

  const wire = (root, ctx = {}) => {
    const body = root.querySelector("[data-body]");
    const goConnect = async () => {
      try {
        const { url } = await call("/oauth/start?json=1", { method: "POST", token: await getToken() });
        location.href = url;
      } catch (e) { alert(e.message); }
    };
    /* الشروط قبل ما جوجل تفتح: شاشة واحدة — القناة، الجدول، الخصوصية، أول تشغيل.
     * اسم القناة نفسه مش معروف غير بعد ما جوجل ترجّعه، فالسطر بيقولها صريح بدل
     * ما نخترع اسم. */
    body.querySelector('[data-act="connect"]')?.addEventListener("click", () => {
      if (body.querySelector("[data-connect-terms]")) return;
      const st = (ctx.state && ctx.state.settings) || {};
      const gen = (ctx.state && ctx.state.generator) || {};
      const s = { ...st, ...gen };
      const privOpts = (gen.options && gen.options.privacy) || [];
      const priv = privOpts.find((o) => o.id === (gen.privacy || "private"));
      const next = nextSlotAt(s);
      const card = document.createElement("div");
      card.className = "count-badge";
      card.setAttribute("data-connect-terms", "");
      card.innerHTML = `
        <b>${esc(T.termsTitle)}</b>
        <ul>
          <li>${esc(T.termsChannel)}: ${esc(T.termsChannelValue)}</li>
          <li>${esc(T.termsSchedule)}: ${esc(`${s.per_day || 3} ${T.perDay} · ${T.everyHours} · ${T.startHour} ${String(s.start_hour ?? 8).padStart(2, "0")}:00`)}</li>
          <li>${esc(T.termsPrivacy)}: ${esc((priv && priv.name) || "خاص")}</li>
          <li>${esc(T.termsFirst)}: <b>${esc(next ? whenLocal(next.toISOString(), s.tz) : "—")}</b></li>
        </ul>
        <button class="btn btn-em" data-act="connect-go">${esc(T.termsGo)}</button>
        <button class="btn btn-em" data-act="connect-cancel">${esc(T.termsCancel)}</button>`;
      card.querySelector('[data-act="connect-go"]').addEventListener("click", goConnect);
      card.querySelector('[data-act="connect-cancel"]').addEventListener("click", () => card.remove());
      const host = body.querySelector('[data-act="connect"]');
      host.parentNode.insertBefore(card, host.nextSibling);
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
          body: {
            action: "save", per_day: perDay, start_hour: startHour, tz: ctx.state.settings.tz,
            content_mode: (body.querySelector('[data-field="content_mode"]') || {}).value,
            privacy: (body.querySelector('[data-field="privacy"]') || {}).value,
            expected_revision: ctx.state.settings.revision,
          },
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
