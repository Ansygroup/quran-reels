/* ============================================================
   قرآن ريلز — تشغيل التطبيق والتنقل
   ============================================================ */

/* ---------- أدوات الصفحة الرئيسية ---------- */
function toolCardHTML(t) {
  return `<a class="tool-card" href="#/tool/${t.id}">
    <span class="t-ic">${t.ic}</span>
    <h3>${esc(t.n)}</h3>
    <p>${esc(t.d)}</p>
  </a>`;
}

function renderHomeTools() {
  const wrap = $("#homeTools");
  if (!wrap) return;
  // نعرض اختيارات شائعة فقط هنا، وكل الأدوات تظل في صفحة الأدوات.
  const featured = ["prayer", "qibla", "adhkar", "zakat", "asma", "hadith"];
  wrap.innerHTML = featured.map(id => TOOLS.find(t => t.id === id)).filter(Boolean).map(toolCardHTML).join("");
}

function renderAllTools(filter = "") {
  const wrap = $("#toolsGridAll");
  if (!wrap) return;
  const q = normAr(filter);
  // نطبّع المعرّف أيضًا حتى تعمل أسماء مثل baby-names بعد إزالة علامات الترقيم.
  const list = TOOLS.filter(t => !q || normAr(t.n).includes(q) || normAr(t.d).includes(q) || normAr(t.id).includes(q));
  wrap.innerHTML = list.map(toolCardHTML).join("");
  $("#toolsEmpty").hidden = list.length > 0;
  const results = $("#toolsResults");
  if (results) results.textContent = q ? `${toAr(list.length)} من ${toAr(TOOLS.length)} أداة` : `كل الأدوات · ${toAr(TOOLS.length)} أداة`;
  const clear = $("#toolsClear");
  if (clear) clear.hidden = !filter;
}

/* ---------- الأسئلة الشائعة ---------- */
function renderFaq() {
  const wrap = $("#faqList");
  if (!wrap) return;
  wrap.innerHTML = FAQ.map(([q, a], i) => `
    <div class="faq-item">
      <button type="button" class="faq-q" aria-expanded="false" aria-controls="faq-answer-${i}">${esc(q)} <span class="caret" aria-hidden="true">▼</span></button>
      <div class="faq-a" id="faq-answer-${i}" hidden><div>${esc(a)}</div></div>
    </div>`).join("");
  accordionify(wrap);
}

/* ---------- آية اليوم ---------- */
function renderVerseOfDay() {
  const v = dailyAyah(0);
  $("#vodAyah").textContent = "﴿ " + v.text + " ﴾";
  $("#vodSrc").textContent = `سورة ${v.surah} — آية ${toAr(v.a)}`;
  $("#vodBtn").onclick = () => {
    if (!Quran.data) { toast("جارٍ تحميل المصحف…"); return; }
    Creator.setSelection(v.s, v.a, v.a, true);
    $("#create").scrollIntoView({ behavior: "smooth" });
    toast("تم اختيار آية اليوم — عدّلها كما تشاء ✓");
  };
  $("#vodCopy").onclick = async () => {
    try { await navigator.clipboard.writeText(`﴿${v.text}﴾\nسورة ${v.surah} — آية ${v.a}`); toast("تم نسخ الآية ✓"); }
    catch { toast("تعذّر النسخ", "err"); }
  };
}

/* ---------- روابط داخلية تمرّر للقسم ---------- */
function wireAnchor(id, targetId) {
  const b = document.getElementById(id);
  if (!b) return;
  b.addEventListener("click", e => {
    e.preventDefault();
    const scroll = () => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!$("#view-home").hidden) scroll();
    else {
      location.hash = "#/";
      setTimeout(scroll, 120);
    }
  });
}

/* ---------- صفحة الأداة ---------- */
/* تنفيذات الأدوات (a/b/c) تُجلب عند أول فتح أداة — تسريع الإقلاع، ومقتناة مسبقًا في SHELL للأوفلاين */
let _toolImplsP = null;
function ensureToolImpls() {
  if (!_toolImplsP) {
    _toolImplsP = Promise.all(
      ["js/tools-a.js", "js/tools-b.js", "js/tools-c.js"].map(name => (self.QR_VERSIONS && self.QR_VERSIONS[name]) ? `${name}?v=${self.QR_VERSIONS[name]}` : name).map(src =>
        new Promise((res, rej) => {
          const sc = document.createElement("script");
          sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error(src));
          document.head.appendChild(sc);
        })
      )
    ).catch(e => { console.error("tool impls", e); });
  }
  return _toolImplsP;
}

async function mountTool(id) {
  await ensureToolImpls();
  const def = ToolRegistry[id];
  const mount = $("#toolMount");
  mount.innerHTML = "";
  if (!def) {
    mount.innerHTML = `<div class="loading-line">الأداة غير موجودة — <a class="gold" href="#/tools">عودة للأدوات</a></div>`;
    return;
  }
  document.title = `${def.name} — قرآن ريلز`;
  const holder = el("div");
  mount.appendChild(holder);
  try {
    await def.render(holder);
    wireCommon(holder);
  } catch (e) {
    console.error("tool error", id, e);
    holder.innerHTML = `<div class="loading-line">حدث خطأ أثناء فتح الأداة — حاول مجددًا</div>`;
  }
}

/* ---------- الإقلاع ---------- */
document.addEventListener("DOMContentLoaded", async () => {
  // السنة — عناصر اختيارية: غيابها كان يوقف بقية الإقلاع (الراوتر + الصانع)
  const yearEl = $("#year"); if (yearEl) yearEl.textContent = new Date().getFullYear();
  const statReciters = $("#statReciters"); if (statReciters) statReciters.textContent = toAr(RECITERS.length);

  // القائمة الجوّالة
  $("#burger")?.addEventListener("click", () => $("#mainNav")?.classList.toggle("open"));
  $("#mainNav")?.addEventListener("click", e => { if (e.target.closest("a")) $("#mainNav").classList.remove("open"); });
  document.addEventListener("click", e => {
    if (!e.target.closest("#mainNav") && !e.target.closest("#burger")) $("#mainNav")?.classList.remove("open");
  });

  // الكوكيز
  const cookieBar = $("#cookieBar"), cookieOk = $("#cookieOk");
  if (cookieBar && cookieOk && !store.get("cookieOk")) {
    cookieBar.hidden = false;
    cookieOk.addEventListener("click", () => { store.set("cookieOk", 1); cookieBar.hidden = true; syncDock(); });
  }
  /* مساحة آمنة: الشرائط الثابتة تحت الشاشة (باند الكوكيز + كارت الإشعارات) */
  syncDock();
  addEventListener("resize", syncDock);
  const mountEl = $("#toolMount");
  if (mountEl) new MutationObserver(syncDock).observe(mountEl, { childList: true, subtree: true });

  // روابط التمرير
  wireAnchor("navCreate", "create");
  wireAnchor("navCta", "create");
  wireAnchor("heroCreate", "create");
  wireAnchor("navSteps", "steps");
  wireAnchor("navFaq", "faq");
  wireAnchor("footCreate", "create");

  // شبكات الأدوات
  renderHomeTools();
  renderAllTools();
  renderFaq();
  attachSearch($("#toolsSearch"), v => v, renderAllTools);
  // نرسل input عند المسح لإلغاء البحث المؤجل أيضًا وعدم ظهور نتائج قديمة.
  $("#toolsClear")?.addEventListener("click", () => {
    const input = $("#toolsSearch");
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });

  // المسارات
  Router.on("tools", () => {
    document.title = "الأدوات الإسلامية — قرآن ريلز";
    renderAllTools($("#toolsSearch").value);
  });
  Router.on("tool", id => mountTool(id.split("?")[0]));
  Router.on("home", () => {
    document.title = "قرآن ريلز — صانع فيديو قرآن مجاني فوري | بدون انتظار وبدون حدود";
    handlePending();
  });
  Router.on("account", () => {
    document.title = "حسابي والنشر التلقائي — قرآن ريلز";
    if (typeof QRPublish !== "undefined") QRPublish.refreshAccount();
  });
  Router.start();

  // المصادقة + واجهة الحساب
  if (typeof QRAuth !== "undefined") {
    let accountIdentity;
    QRAuth.on(u => {
      const b = $("#authBtn");
      if (b) b.textContent = u ? "🟢 حسابي" : "🔑 دخول";
      const uid = typeof u?.id === "string" && u.id ? u.id : null;
      if (accountIdentity === uid) return; // token refresh for the same user
      accountIdentity = uid;
      if (typeof QRPublish !== "undefined") {
        // Clear the previous account synchronously, even before a new load
        // completes and even if this was a cross-tab logout.
        if (typeof QRPublish.authIdentityChanged === "function") QRPublish.authIdentityChanged(uid);
        if (uid) QRPublish.afterLogin();
      }
    });
    QRAuth.boot();
    window._authBooted = true;
    if (typeof QRPublish !== "undefined") QRPublish.wireGlobals();
  }

  // تهيئة الصانع
  try {
    await Creator.init();
    renderVerseOfDay();
    applyDeepLink();
    handlePending();
  } catch (e) {
    console.error("creator init", e);
    toast("تعذّر تحميل النص القرآني — حدّث الصفحة", "err");
  }
});

/* ---------- طلبات قادمة من الأدوات ---------- */
/* روابط مسبقة التعبئة (MCP/عميق): /?s=18&from=1&to=5 — تفتح الصانع على النطاق */
function applyDeepLink() {
  try {
    const q = new URLSearchParams(location.search);
    const hasS = q.has("s") || q.has("surah");
    const r = (q.get("r") || "").trim();
    if (!hasS && !r) return;
    const pend = {};
    if (hasS) {
      const s = parseInt(q.get("s") || q.get("surah"), 10);
      if (s >= 1 && s <= 114) {
        const from = parseInt(q.get("from") || q.get("a"), 10) || 1;
        const to = parseInt(q.get("to"), 10) || from;
        pend.s = s; pend.a = from; pend.from = from; pend.to = to;
      }
    }
    if (r && r.length <= 90) pend.r = r;
    if (pend.s === undefined && !pend.r) return;
    sessionStorage.setItem("qr_pending_reel", JSON.stringify(pend));
  } catch {}
}

function handlePending() {
  const ready = typeof Creator !== "undefined" && Creator.ready && typeof Quran !== "undefined" && !!Quran.data;
  const onHome = () => !$("#view-home").hidden;
  const reel = sessionStorage.getItem("qr_pending_reel");
  if (reel) {
    if (!ready) return; // يُستهلك بعد اكتمال تهيئة الصانع
    sessionStorage.removeItem("qr_pending_reel");
    try {
      const { s, a, from, to, r } = JSON.parse(reel);
      if (r && typeof RECITERS !== "undefined" && RECITERS.some(x => x.folder === r)) {
        try {
          Selection.reciter = r;
          const sr = $("#selReciter");
          if (sr) sr.value = r;
        } catch {}
      }
      if (s) Creator.setSelection(s, from || a, to || a, true);
      if (onHome()) setTimeout(() => {
        document.getElementById("create")?.scrollIntoView({ behavior: "smooth" });
        toast(s ? "تم تجهيز الآية في الصانع 🎬" : "تم اختيار القارئ في الصانع 🎙️");
      }, 250);
    } catch {}
  }
  const q = sessionStorage.getItem("qr_pending_search");
  if (q && onHome()) {
    sessionStorage.removeItem("qr_pending_search");
    sessionStorage.setItem("qr_topics_q", q);
    setTimeout(() => Router.go("#/tool/topics"), 250);
  }
}

/* ---------- زر تثبيت التطبيق (PWA) ---------- */
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  const b = document.getElementById("installBtn");
  if (b) b.classList.remove("hidden");
});
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  const b = document.getElementById("installBtn");
  if (b) b.classList.add("hidden");
});
const _ibtn = document.getElementById("installBtn");
if (_ibtn) _ibtn.addEventListener("click", async () => {
  const ev = deferredInstall;
  if (!ev || typeof ev.prompt !== "function") return;
  deferredInstall = null;
  try { await ev.prompt(); } catch {}
});

/* ---------- PWA: تسجيل عامل الخدمة للعمل دون إنترنت ---------- */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
