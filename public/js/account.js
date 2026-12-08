/* صفحة /account: تسجيل دخول جوجل (Google Identity Services) ثم Firebase عبر REST،
 * وبعدها تركيب لوحة الأوتوبايلوت (js/autopilot-ui.js). لا SDK: الـCSP يسمح بـ
 * accounts.google.com و identitytoolkit و securetoken بس.
 * الإعداد العام (apiKey / googleClientId) بييجي من /api/app-config. */
(function () {
  "use strict";
  var RT_KEY = "qr_acct_rt";
  var cfg = null, idToken = "", expiresAt = 0, email = "";
  var $ = function (id) { return document.getElementById(id); };

  function say(text, isErr) {
    var m = $("signin-msg");
    if (!m) return;
    m.textContent = text;
    m.className = "acct-msg" + (isErr ? " err" : "");
  }
  function show(signedIn) {
    $("signin").hidden = signedIn;
    $("user").hidden = !signedIn;
    $("panel").hidden = !signedIn;
    $("signin").setAttribute("data-state", signedIn ? "signed-in" : "signed-out");
    if (signedIn) $("who").textContent = email ? "مسجَّل الدخول: " + email : "مسجَّل الدخول";
  }
  function setSession(j) {
    idToken = j.idToken || j.id_token || "";
    var rt = j.refreshToken || j.refresh_token || "";
    var ttl = Number(j.expiresIn || j.expires_in || 3600);
    expiresAt = Date.now() + (ttl - 60) * 1000;
    if (j.email) email = j.email;
    if (rt) { try { localStorage.setItem(RT_KEY, rt); } catch (e) {} }
  }
  async function loadCfg() {
    if (cfg) return cfg;
    var r = await fetch("/api/app-config", { cache: "no-store" });
    var j = await r.json();
    if (!j || !j.firebase || !j.firebase.apiKey) throw new Error("config");
    cfg = j.firebase;
    return cfg;
  }
  async function refresh() {
    var rt = ""; try { rt = localStorage.getItem(RT_KEY) || ""; } catch (e) {}
    if (!rt) throw new Error("no-refresh");
    var c = await loadCfg();
    var r = await fetch("https://securetoken.googleapis.com/v1/token?key=" + encodeURIComponent(c.apiKey), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(rt),
    });
    var j = await r.json();
    if (!r.ok || !j.id_token) throw new Error("refresh-failed");
    setSession(j);
    return idToken;
  }
  /* الدالة اللي المكوّن بيقراها: لازم تتعرّف قبل تحميل autopilot-ui.js */
  window.QRAutopilotToken = async function () {
    if (idToken && Date.now() < expiresAt) return idToken;
    return refresh();
  };
  async function exchange(googleIdToken) {
    var c = await loadCfg();
    var r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=" + encodeURIComponent(c.apiKey), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        postBody: "id_token=" + encodeURIComponent(googleIdToken) + "&providerId=google.com",
        requestUri: location.origin,
        returnSecureToken: true,
        returnIdpCredential: true,
      }),
    });
    var j = await r.json();
    if (!r.ok || !j.idToken) throw new Error((j && j.error && j.error.message) || "exchange-failed");
    setSession(j);
  }
  var mounted = false;
  async function enter() {
    show(true);
    if (mounted) return;
    mounted = true;
    await import("/js/autopilot-ui.js");
  }
  async function onCredential(resp) {
    say("جارٍ تسجيل الدخول…");
    try {
      await exchange(resp.credential);
      await enter();
    } catch (e) {
      say("تعذّر تسجيل الدخول. جرّب تاني، ولو تكرر ابعت لنا من صفحة التواصل.", true);
      if (window.console) console.warn("sign-in failed:", e && e.message);
    }
  }
  function loadGsi() {
    return new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.id) return resolve();
      var s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client?hl=ar";
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("gsi-blocked")); };
      document.head.appendChild(s);
    });
  }
  async function boot() {
    $("signout").addEventListener("click", function () {
      try { localStorage.removeItem(RT_KEY); } catch (e) {}
      idToken = ""; expiresAt = 0; email = "";
      location.href = "/account/";
    });
    try {
      var c = await loadCfg();
      try { await refresh(); await enter(); return; } catch (e) { /* مش مسجّل: كمّل لزرار جوجل */ }
      await loadGsi();
      /* popup مش مضمون في متصفحات جوّا التطبيقات وفي بعض متصفحات الموبايل،
       * فبنجرّب redirect في الحالات دي وفي ?ux=redirect، وpopup في غير كده. */
      const ua = navigator.userAgent || "";
      const webview = /(FBAN|FBAV|Instagram|Line\/|WhatsApp|Twitter|Snapchat)/i.test(ua);
      const mobile = /(iPhone|iPad|iPod|Android)/i.test(ua);
      const forced = new URLSearchParams(location.search).get("ux") === "redirect";
      const fb = $("gsi-fallback");
      if (forced || webview || mobile) { if (fb) fb.hidden = true; }
      window.google.accounts.id.initialize({
        client_id: c.googleClientId,
        callback: onCredential,
        ux_mode: (forced || webview || mobile) ? "redirect" : "popup",
        locale: "ar",
        use_fedcm_for_prompt: true,
      });
      window.google.accounts.id.renderButton($("g-btn"), { theme: "filled_black", size: "large", text: "signin_with", shape: "pill", width: 280 });
    } catch (e) {
      say("تعذّر تحميل تسجيل الدخول بجوجل الآن. جرّب تاني بعد شوية.", true);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
