/* ============================================================
   قرآن ريلز — محرّك الريلز: رسم + تلاوة + تسجيل
   ============================================================ */

/* ---------------- أصوات الآيات (everyayah عبر البروكسي) ---------------- */
const AyahPlayer = {
  ctx: null,
  dest: null,          // MediaStreamAudioDestination (للتسجيل)
  gain: null,
  cache: new Map(),    // key → AudioBuffer
  ayat: [],            // [{s,a}]
  reciter: null,
  index: 0,
  startedAt: 0,        // ctx.currentTime عند بدء الآية الحالية
  offset: 0,           // موضع التشغيل داخل الآية
  playing: false,
  paused: false,
  silent: false,       // وضع بدون صوت (تقدير المدد)
  estimates: [],       // مدد تقديرية بالثواني
  _src: null,
  _raf: 0,
  onTick: null,        // (elapsed, total, index, ayahElapsed)
  onAyah: null,        // (index)
  onEnd: null,
  onState: null,

  ensureCtx() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.gain = this.ctx.createGain();
      this.dest = this.ctx.createMediaStreamDestination();
      this.gain.connect(this.ctx.destination);
      this.gain.connect(this.dest);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  },

  /* مسار الآية الواحدة (للقُرّاء اللي عندهم توقيت آية-بآية): صوت Quran Foundation
     من مسارنا الوسيط، ومفيش أي مصدر تاني للتلاوات هنا. */
  url(reciter, s, a) {
    return `/api/ayah-audio?s=${s}&a=${a}&r=${encodeURIComponent(reciter)}`;
  },

  estimate(s, a) {
    const text = Quran.ayah(s, a) || "";
    const words = text.split(/\s+/).length;
    const len = text.length;
    return Math.min(28, Math.max(2.6, words * 0.75 + len * 0.028 + 1.1));
  },

  /** جلب بمهلة: بلا مهلة كان الطلب ينتظر وسيط /proxy حتى ٦٠ ثانية لكل آية،
   * فتبقى «جارٍ تحضير التلاوة…» بلا نهاية ولا يعرف أحد السبب. */
  async _fetchAudio(url, ms = 20000, signal) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), Math.max(1000, ms));
    try {
      if (signal?.aborted) throw new Error("aborted");
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.arrayBuffer();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  },

  // فك الترميز لا يدعم الإلغاء؛ نتوقف عن انتظار نتيجته ونمنع حفظها المتأخر.
  _awaitAudio(promise, signal) {
    if (!signal) return promise;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (failed, value) => {
        if (done) return;
        done = true;
        signal.removeEventListener("abort", onAbort);
        failed ? reject(value) : resolve(value);
      };
      const onAbort = () => finish(true, new Error("aborted"));
      signal.addEventListener("abort", onAbort, { once: true });
      Promise.resolve(promise).then(value => finish(false, value), error => finish(true, error));
      if (signal.aborted) onAbort();
    });
  },

  /** جلب وفك ترميز كل الآيات — يعيد {ok, total} */
  /** stream=true: البلاير العادي — عنصر audio على رابط الأرشيف المباشر،
   *  بيبث بالمدى ومش بينزّل الملف كله ولا بيحتاج CORS.
   *  stream=false: مسار الرندر — بنجيب البايتات بـfetch عبر /proxy ونفكّها. */
  async prepare(reciter, ayat, onProgress, signal, opts) {
    if (signal?.aborted) throw new Error("aborted");
    this.reciter = reciter; this.ayat = ayat;
    this.silent = false;
    this.lastPrepareError = "";
    this.estimates = ayat.map(v => this.estimate(v.s, v.a));
    this.ensureCtx();
    // وضع السورة الكاملة للقارئ المرخّص (عاقب عزيز): ملف واحد لكل سورة على تخزيننا.
    // لا تتوفر توقيتات موثوقة لكل آية لهذا التسجيل، لذا تُقسَّط المدد التقديرية
    // على المدة الحقيقية للملف، والواجهة تقيّد الاختيار بالسورة كاملة.
    this._chapter = (typeof CHAPTER_RECITERS !== "undefined" && CHAPTER_RECITERS[reciter] && ayat.length)
      ? { info: CHAPTER_RECITERS[reciter], surah: ayat[0].s } : null;
    if (this._chapter) {
      const ch = this._chapter;
      const key = reciter + "/ch" + ch.surah;
      const num = String(ch.surah).padStart(3, "0");
      const directUrl = ch.info.urlFor ? ch.info.urlFor(num) : ch.info.base + num + ".mp3";
      /* الرندر كمان بيبثّ بدل ما ينزّل الملف كله ويفكّه (البقرة ٨٠ ميجا بتفكّ
         لنصف جيجا وتوقّع التاب). الفرق إن رابط الرندر بيمر بـ/proxy عشان يبقى
         نفس الأصل، وساعتها MediaElementSource بيوصّل الصوت للمسجّل بدون CORS. */
      if (opts && opts.stream) {
        const src = opts.render && ch.info.proxyUrlFor ? ch.info.proxyUrlFor(num) : directUrl;
        return this._prepareChapterStream(src, ayat, onProgress, !!(opts && opts.render));
      }
      this._dropStream();
      if (!this.cache.has(key)) {
        try {
          const buf = await this._fetchAudio(ch.info.proxyUrlFor ? ch.info.proxyUrlFor(num) : directUrl, ch.info.timeout || 60000, signal);
          if (signal?.aborted) throw new Error("aborted");
          const audio = await this._awaitAudio(this.ctx.decodeAudioData(buf), signal);
          if (signal?.aborted) throw new Error("aborted");
          this.cache.set(key, audio);
        } catch (e) {
          if (signal?.aborted) throw new Error("aborted");
          this.lastPrepareError = "licensed-chapter: " + String((e && e.message) || e).slice(0, 120);
          return { ok: 0, total: ayat.length, failed: ayat.length };
        }
      }
      const audio = this.cache.get(key);
      this._setChapterSegment(audio.duration);
      onProgress && onProgress(ayat.length, ayat.length);
      return { ok: ayat.length, total: ayat.length, failed: 0 };
    }
    const deadline = Date.now() + 45000; // ميزانية إرشادية للوسيط، وليست سقفًا كليًا للمحاولات البديلة.
    let done = 0;
    const errs = [];
    for (const v of ayat) {
      if (signal?.aborted) throw new Error("aborted");
      const key = reciter + "/" + v.s + ":" + v.a;
      if (!this.cache.has(key)) {
        const left = deadline - Date.now();
        const budget = Math.min(20000, Math.max(3000, left));
        try {
          const buf = await this._fetchAudio(this.url(reciter, v.s, v.a), budget, signal);
          if (signal?.aborted) throw new Error("aborted");
          const audio = await this._awaitAudio(this.ctx.decodeAudioData(buf), signal);
          if (signal?.aborted) throw new Error("aborted");
          this.cache.set(key, audio);
        } catch (e) {
          if (signal?.aborted) throw new Error("aborted");
          errs.push(v);
          this.lastPrepareError = String((e && e.message) || e).slice(0, 120);

        }
      }
      if (signal?.aborted) throw new Error("aborted");
      done++;
      onProgress && onProgress(done, ayat.length);
    }
    if (signal?.aborted) throw new Error("aborted");
    // المدد الحقيقية
    this.estimates = ayat.map((v, i) => {
      const b = this.cache.get(reciter + "/" + v.s + ":" + v.a);
      return b ? b.duration : this.estimates[i];
    });
    const have = ayat.filter(v => this.cache.has(reciter + "/" + v.s + ":" + v.a)).length;
    return { ok: have, total: ayat.length, failed: ayat.length - have };
  },

  /** تشغيل السورة الكاملة بثًّا من مصدرها بدل تنزيل الملف كله وفكّه. */
  _prepareChapterStream(url, ayat, onProgress, viaGraph) {
    this._dropStream();
    const a = new Audio();
    a.preload = "metadata";
    a.src = url;
    if (viaGraph) {
      this.ensureCtx();
      try {
        this._mediaSrc = this.ctx.createMediaElementSource(a);
        this._mediaSrc.connect(this.gain);
      } catch { this._mediaSrc = null; }
    }
    this._stream = a;
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        const dur = isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
        if (dur) this._setChapterSegment(dur);
        onProgress && onProgress(ayat.length, ayat.length);
        resolve({ ok: dur ? ayat.length : 0, total: ayat.length, failed: dur ? 0 : ayat.length });
      };
      a.addEventListener("loadedmetadata", finish, { once: true });
      a.addEventListener("error", finish, { once: true });
      setTimeout(finish, 12000);
    });
  },
  /* حدود المقطع داخل ملف السورة الكامل: المدة الحقيقية للملف بتتوزّع على
     الآيات بأوزان أطوال نصّها (تقدير)، والقص عند حدود الآيات التقديرية.
     مفيش توقيت آية-بآية لهؤلاء القُرّاء، والواجهة بتقول للمستخدم إن المقطع
     مقصوص وإن التوقيت تقديري. */
  _setChapterSegment(duration) {
    const first = this.ayat[0], last = this.ayat[this.ayat.length - 1];
    const total = (typeof Quran !== "undefined" && Quran.ayahCount) ? Quran.ayahCount(first.s) : last.a;
    const full = [];
    for (let n = 1; n <= total; n++) full.push(this.estimate(first.s, n));
    const sum = full.reduce((x, y) => x + y, 0) || 1;
    const k = duration / sum;
    const scaled = full.map(e => e * k);
    const cum = i => scaled.slice(0, i).reduce((x, y) => x + y, 0);
    this._segStart = cum(first.a - 1);
    this._segEnd = cum(last.a);
    this.estimates = scaled.slice(first.a - 1, last.a);
  },
  _dropStream() {
    if (this._mediaSrc) { try { this._mediaSrc.disconnect(); } catch {} this._mediaSrc = null; }
    if (!this._stream) return;
    try { this._stream.pause(); } catch {}
    try { this._stream.removeAttribute("src"); this._stream.load(); } catch {}
    this._stream = null;
  },

  prepareSilent(ayat) {
    this.ayat = ayat; this.silent = true;
    this.estimates = ayat.map(v => this.estimate(v.s, v.a));
  },

  durationAt(i) { return this.estimates[i] || 3; },
  totalDuration() { return this.estimates.reduce((a, b) => a + b, 0); },

  /** مدة الآية i بالثواني: من الصوت المفكّك إن وُجد، وإلا من التقدير (كمل#14) */
  ayahDuration(i) {
    const v = (this.ayat || [])[i];
    if (!v) return 0;
    const buf = this.cache.get(this.reciter + "/" + v.s + ":" + v.a);
    if (buf && buf.duration) return buf.duration;
    return (this.estimates || [])[i] || this.estimate(v.s, v.a);
  },
  elapsedBefore(i) {
    let t = 0;
    for (let k = 0; k < i; k++) t += this.durationAt(k);
    return t;
  },

  _key(i) {
    const v = this.ayat[i];
    return this.reciter + "/" + v.s + ":" + v.a;
  },

  play(fromIndex = 0, fromOffset = 0) {
    this.ensureCtx();
    this.stopSource();
    this.index = Math.max(0, Math.min(fromIndex, this.ayat.length - 1));
    this.offset = fromOffset;
    this.playing = true; this.paused = false;
    this._chapterPausedAt = null;
    this._startCurrent();
    this._loop();
    this.onState && this.onState(true);
  },

  /** تشغيل ملف السورة الكامل من إزاحة داخله (وضع القارئ المرخّص) */
  _playChapter(chapterOffset) {
    if (this._stream) {
      const a = this._stream;
      const start = this._segStart || 0, end = this._segEnd || (a.duration || 0);
      const off = Math.min(Math.max(start + (chapterOffset || 0), 0), Math.max(0, end - 0.05));
      try { a.currentTime = off; } catch {}
      let i = 0;
      while (i < this.ayat.length - 1 && (off - start) >= this.elapsedBefore(i + 1)) i++;
      this.index = i;
      a.onended = () => {
        if (!this.playing || this.paused) return;
        this.playing = false;
        this.onEnd && this.onEnd();
        this.onState && this.onState(false);
      };
      const pr = a.play();
      if (pr && pr.catch) pr.catch(() => {});
      this.onAyah && this.onAyah(this.index);
      return;
    }
    const buf = this.cache.get(this.reciter + "/ch" + this._chapter.surah);
    if (!buf) { this.playing = false; this.onEnd && this.onEnd(); this.onState && this.onState(false); return; }
    this.stopSource();
    const start = this._segStart || 0, end = this._segEnd || buf.duration;
    const off = Math.min(Math.max(start + (chapterOffset || 0), 0), Math.max(0, end - 0.05));
    // حدّث الفهرس الحالي من الإزاحة
    let i = 0;
    while (i < this.ayat.length - 1 && (off - start) >= this.elapsedBefore(i + 1)) i++;
    this.index = i;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.gain);
    src.start(0, off);
    this._chapterStart = this.ctx.currentTime - off;
    this._src = src;
    this.onAyah && this.onAyah(this.index);
    src.onended = () => {
      if (this._src !== src || !this.playing || this.paused) return;
      this.playing = false; this._src = null;
      this.onEnd && this.onEnd();
      this.onState && this.onState(false);
    };
  },

  _startCurrent() {
    if (this._chapter && !this.silent) {
      const chOff = this._chapterPausedAt != null ? this._chapterPausedAt : this.elapsedBefore(this.index) + (this.offset || 0);
      this._chapterPausedAt = null;
      this._playChapter(chOff);
      return;
    }
    if (this.silent) {
      this._silentStart = performance.now() - this.offset * 1000;
      this.onAyah && this.onAyah(this.index);
      return;
    }
    const buf = this.cache.get(this._key(this.index));
    if (!buf) { this._advance(); return; }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.gain);
    const off = Math.min(this.offset, buf.duration - 0.05);
    src.start(0, Math.max(0, off));
    this.startedAt = this.ctx.currentTime - Math.max(0, off);
    this._src = src;
    this.onAyah && this.onAyah(this.index);
    src.onended = () => {
      if (this._src !== src || !this.playing || this.paused) return;
      this.offset = 0;
      this._advance();
    };
  },

  _advance() {
    if (this.index >= this.ayat.length - 1) {
      this.playing = false;
      this.stopSource();
      this.onEnd && this.onEnd();
      this.onState && this.onState(false);
      return;
    }
    this.index++;
    this.offset = 0;
    this._startCurrent();
  },

  _loop() {
    cancelAnimationFrame(this._raf);
    const step = () => {
      if (!this.playing || this.paused) return;
      let ayahElapsed;
      if (this._chapter && !this.silent) {
        const chAbs = this._stream ? this._stream.currentTime : this.ctx.currentTime - this._chapterStart;
        const chElapsed = chAbs - (this._segStart || 0);
        if (this._segEnd && chAbs >= this._segEnd) {
          this.playing = false;
          if (this._stream) { try { this._stream.pause(); } catch {} } else this.stopSource();
          this.onEnd && this.onEnd();
          this.onState && this.onState(false);
          return;
        }
        let i = this.index;
        while (i < this.ayat.length - 1 && chElapsed >= this.elapsedBefore(i + 1)) i++;
        if (i !== this.index) { this.index = i; this.onAyah && this.onAyah(i); }
        ayahElapsed = chElapsed - this.elapsedBefore(this.index);
        this.onTick && this.onTick(Math.min(Math.max(chElapsed, 0), this.totalDuration()), this.totalDuration(), this.index, ayahElapsed);
        if (this.playing) this._raf = requestAnimationFrame(step);
        return;
      }
      if (this.silent) {
        ayahElapsed = (performance.now() - this._silentStart) / 1000;
        /* في الوضع الصامت لا يوجد onended يُحرّك الآية التالية، فكان `return`
         * يقتل حلقة الرسم بعد الآية الأولى: التصدير يتجمّد عند نهاية أول آية
         * (٤١٪ من ١٧ ثانية في محاكاة 2026-11-12) ولا ينتهي أبدًا. الآن
         * نُعيد جدولة الحلقة ما دام التشغيل مستمرًا. */
        if (ayahElapsed >= this.durationAt(this.index)) {
          this._advance();
          if (this.playing) this._raf = requestAnimationFrame(step);
          return;
        }
      } else {
        ayahElapsed = this.ctx.currentTime - this.startedAt;
        const dur = this.durationAt(this.index);
        // حارس أمان لو تأخر onended؛ استمر في تحديث الآية الجديدة والتقدم.
        if (ayahElapsed > dur + 0.6 && this._src) {
          this._advance();
          if (this.playing && !this.paused) this._raf = requestAnimationFrame(step);
          return;
        }
      }
      const elapsed = this.elapsedBefore(this.index) + Math.min(ayahElapsed, this.durationAt(this.index));
      this.onTick && this.onTick(elapsed, this.totalDuration(), this.index, ayahElapsed);
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  },

  pause() {
    if (!this.playing || this.paused) return;
    this.paused = true;
    if (this._chapter && !this.silent) {
      if (this._stream) {
        this._chapterPausedAt = Math.max(0, this._stream.currentTime - (this._segStart || 0));
        try { this._stream.pause(); } catch {}
      } else {
        this._chapterPausedAt = Math.max(0, this.ctx.currentTime - this._chapterStart - (this._segStart || 0));
        this.stopSource();
      }
    } else if (!this.silent) {
      this.offset = Math.max(0, this.ctx.currentTime - this.startedAt);
      this.stopSource();
    } else {
      this.offset = (performance.now() - this._silentStart) / 1000;
    }
    this.onState && this.onState(false);
  },

  resume() {
    if (!this.playing) { this.play(0); return; }
    if (!this.paused) return;
    this.paused = false;
    this._startCurrent();
    this._loop();
    this.onState && this.onState(true);
  },

  seekAyah(i, offset = 0) {
    const wasPlaying = this.playing && !this.paused;
    this.stopSource();
    if (wasPlaying) this.play(i, offset);
    else {
      this.index = Math.max(0, Math.min(i, this.ayat.length - 1));
      this.offset = offset;
      this.playing = false; this.paused = false;
      this.onAyah && this.onAyah(this.index);
      this.onTick && this.onTick(this.elapsedBefore(this.index), this.totalDuration(), this.index, 0);
    }
  },

  stop() {
    this.playing = false; this.paused = false;
    if (this._stream) { try { this._stream.pause(); this._stream.currentTime = 0; } catch {} }
    this.stopSource();
    cancelAnimationFrame(this._raf);
    this.onState && this.onState(false);
  },

  stopSource() {
    if (this._src) {
      try { this._src.onended = null; this._src.stop(); } catch {}
      try { this._src.disconnect(); } catch {}
      this._src = null;
    }
  },

  elapsed() {
    if (this._chapter && !this.silent) {
      if (!this.playing) return this.elapsedBefore(this.index);
      const e = this.paused && this._chapterPausedAt != null ? this._chapterPausedAt
        : ((this._stream ? this._stream.currentTime : this.ctx.currentTime - this._chapterStart) - (this._segStart || 0));
      return Math.min(Math.max(e, 0), this.totalDuration());
    }
    if (this.silent || !this.playing) return this.elapsedBefore(this.index) + (this.paused ? this.offset : 0);
    const e = this.ctx.currentTime - this.startedAt;
    return this.elapsedBefore(this.index) + Math.min(Math.max(e, 0), this.durationAt(this.index));
  },
};

/* ---------------- محرّك الرسم ---------------- */
class ReelRenderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.bgImg = null;
    this.bgGrad = null;
    this.bgUrl = null;
    this.state = {
      verses: [], index: 0, ayahElapsed: 0, elapsed: 0, total: 1,
      playing: false, startedAt: 0, style: "card", showTrans: true,
      translationId: "none", accent: "gold", showWatermark: true, motion: true,
      fontSize: 100, reciterName: "", surahName: "", dedText: "", dedMode: "none",
      customTrans: "",
    };
    this._particles = null;
    this._lineCache = {};
  }

  setConfig(patch) { Object.assign(this.state, patch); }

  async setBackground(bg, customUrl = null) {
    if (customUrl) {
      this.bgImg = await this._load(customUrl);
      this.bgGrad = null;
      this.bgUrl = customUrl;
      return;
    }
    if (!bg) return;
    if (bg.grad) {
      this.bgImg = null;
      this.bgGrad = bg.grad;
      this.bgUrl = "grad:" + bg.id;
      return;
    }
    const url = bg.file || bg.url;
    if (this.bgUrl === url && this.bgImg) return;
    this.bgImg = await this._load(url);
    this.bgGrad = null;
    this.bgUrl = url;
  }

  _load(url) {
    return new Promise(res => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = url;
    });
  }

  /* ------ مساعدة: تغطية صورة ------ */
  _cover(img, W, H, scale = 1, drift = 0) {
    const ir = img.width / img.height, cr = W / H;
    let dw, dh;
    if (ir > cr) { dh = H * scale; dw = dh * ir; }
    else { dw = W * scale; dh = dw / ir; }
    const dx = (W - dw) / 2;
    const dy = (H - dh) / 2 + drift;
    this.ctx.drawImage(img, dx, dy, dw, dh);
  }

  /* ------ لف النص ------ */
  _wrap(text, font, maxW) {
    const c = this.ctx;
    const key = font + "|" + Math.round(maxW) + "|" + text;
    if (this._lineCache.key === key) return this._lineCache.val;
    c.font = font;
    const words = text.split(/\s+/);
    const lines = [];
    let line = "";
    for (const w of words) {
      const test = line ? line + " " + w : w;
      /* هامش أمان ٦٪: عرض التقدّم في الأميري بيقلّ عن عرض الحروف والحَرَكات
         المرسومة، فبلا الهامش كان السطر يلمس حافة الكارت. */
      if (c.measureText(test).width * 1.06 > maxW && line) { lines.push(line); line = w; }
      else line = test;
    }
    if (line) lines.push(line);
    const val = { lines, key };
    this._lineCache = { key, val };
    return val;
  }

  /* حجم خط واحد لكل آيات المقطع، محسوب على أطول آية فيه: كان الحجم واحد
     للكل فالنص الطويل كان بيخرج بره الكارت ويُقطع (شوف 2026-12-07). */
  _segmentFontSize(verses, maxW, maxH, basePx) {
    const key = "seg|" + Math.round(maxW) + "|" + Math.round(maxH) + "|" + Math.round(basePx) + "|" + verses.map(v => v.text).join("\u0001");
    if (this._segSizeCache && this._segSizeCache.key === key) return this._segSizeCache.size;
    let size = basePx;
    for (const v of verses) {
      const f = this._fitAyah(v.text, maxW, maxH, basePx);
      if (f.size < size) size = f.size;
    }
    this._segSizeCache = { key, size };
    return size;
  }
  _fitAyah(text, maxW, maxH, basePx) {
    let size = basePx;
    const min = basePx * 0.4;
    while (size > min) {
      const font = `${size}px Scheherazade, AmiriQuran, Amiri, serif`;
      const { lines } = this._wrap(text, font, maxW);
      const lh = size * 2.35;
      const widest = lines.reduce((m, ln) => Math.max(m, this.ctx.measureText(ln).width), 0);
      if (lines.length * lh <= maxH && widest * 1.06 <= maxW) return { lines, size, lh };
      size *= 0.92;
    }
    const font = `${min}px Scheherazade, AmiriQuran, Amiri, serif`;
    const { lines } = this._wrap(text, font, maxW);
    return { lines, size: min, lh: min * 2.3 };
  }

  /* ------ كلمة-بكلمة (كمل#14): تحديد مرئي للكلمة الجارية ------ */
  /** فهرس الكلمة عند كسر الزمن frac∈[0,1] — أوزان بالحروف لاقتراب التوازي */
  _wordIndex(words, frac) {
    if (!words.length) return -1;
    frac = Math.min(1, Math.max(0, frac));
    const w = words.map(x => x.length + 1.6);
    const tot = w.reduce((a, b) => a + b, 0);
    let t = frac * tot, acc = 0;
    for (let i = 0; i < w.length; i++) { acc += w[i]; if (t < acc) return i; }
    return words.length - 1;
  }

  /**
   * رسم الآية كلمة-بكلمة: نفس سطور `_fitAyah` (نفس الخوارزمية والانضمام) لكن
   * برسم كل كلمة على حدة: الحالية بإبراز ذهبي على قرص، الماضية بيضاء،
   * والمستقبلة باهتة. الإطار الساكن (ayahElapsed≥90) يعرض الآية كاملة بلا تحديد.
   */
  _drawWords(c, text, fit, maxW, W, startY, st, S, ACC) {
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return;
    // ربط كل كلمة بسطرها وفق تقسيم _wrap حرفيًا
    const lineOf = [];
    let g = 0;
    for (let li = 0; li < fit.lines.length && g < words.length; li++) {
      const n = fit.lines[li].split(" ").length;
      for (let k = 0; k < n && g < words.length; k++) lineOf[g++] = li;
    }
    // الكلمة الحالية من زمن الآية (بدون تحديد في الإطار الثابت)
    let cur = -1;
    if (st.ayahElapsed != null && st.ayahElapsed < 90) {
      const dur = (typeof AyahPlayer !== "undefined" && AyahPlayer.ayahDuration) ? AyahPlayer.ayahDuration(st.index) : 0;
      if (dur > 0) cur = this._wordIndex(words, st.ayahElapsed / dur);
    }
    c.font = `${fit.size}px Scheherazade, AmiriQuran, Amiri, serif`;
    const spaceW = c.measureText(" ").width;
    const byLine = fit.lines.map(() => []);
    words.forEach((w, i) => { const li = lineOf[i]; if (li != null) byLine[li].push(i); });
    byLine.forEach((idxs, li) => {
      if (!idxs.length) return;
      const y = startY + li * fit.lh;
      const widths = idxs.map(i => c.measureText(words[i]).width);
      const total = widths.reduce((a, b) => a + b, 0) + spaceW * (idxs.length - 1);
      let right = W / 2 + total / 2;   // الاتجاه من اليمين لليسار
      idxs.forEach((gi, k) => {
        const w = widths[k];
        const cx = right - w / 2;
        right -= w + (k < idxs.length - 1 ? spaceW : 0);
        if (gi === cur) {
          const padX = 16 * S, ph = fit.lh * 0.96;
          this._roundRect(c, cx - w / 2 - padX, y - ph / 2, w + padX * 2, ph, ph / 2);
          c.fillStyle = "rgba(247,230,176,0.15)"; c.fill();
          c.strokeStyle = ACC.a + "cc"; c.lineWidth = 2.2 * S; c.stroke();
          c.fillStyle = "#f7e6b0";
        } else {
          c.fillStyle = (cur === -1 || gi < cur) ? "#fdf8ec" : "rgba(253,248,236,0.42)";
        }
        c.fillText(words[gi], cx, y);
      });
    });
  }

  /* ------ الرسم الرئيسي ------ */
  draw(now = performance.now()) {
    const c = this.ctx, cv = this.cv;
    const W = cv.width, H = cv.height;
    const st = this.state;
    const S = W / 1080;              // معامل مقياس
    const vertical = H / W > 1.1;
    c.save();
    c.clearRect(0, 0, W, H);

    /* الخلفية */
    const prog = st.total ? Math.min(1, st.elapsed / st.total) : 0;
    if (st.motion) st.startedAt = st.startedAt || now;
    const t = (now - (st._t0 || (st._t0 = now))) / 1000;
    if (this.bgImg) {
      /* زووم بطيء واضح على طول الفيديو + انزياح رأسي خفيف: الحركة كانت شبه
         معدومة (٧٪) فالفيديو كان شكله صورة ثابتة. */
      const scale = st.motion ? 1.02 + 0.16 * prog : 1.05;
      const drift = st.motion ? Math.sin(prog * Math.PI) * H * 0.02 : 0;
      this._cover(this.bgImg, W, H, scale, drift);
    } else if (this.bgGrad) {
      const g = c.createLinearGradient(0, 0, W, H);
      const n = this.bgGrad.length;
      this.bgGrad.forEach((col, i) => g.addColorStop(i / (n - 1), col));
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      const rg = c.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H * 0.3, W * 0.8);
      rg.addColorStop(0, "rgba(230,196,106,0.10)");
      rg.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = rg; c.fillRect(0, 0, W, H);
    } else {
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#0b2a20"); g.addColorStop(1, "#04120d");
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }

    /* تعتيم علوي/سفلي */
    const ov = c.createLinearGradient(0, 0, 0, H);
    ov.addColorStop(0, "rgba(0,0,0,0.62)");
    ov.addColorStop(0.28, "rgba(0,0,0,0.18)");
    ov.addColorStop(0.62, "rgba(0,0,0,0.22)");
    ov.addColorStop(1, "rgba(0,0,0,0.78)");
    c.fillStyle = ov; c.fillRect(0, 0, W, H);

    /* جزيئات نورية */
    this._drawParticles(c, W, H, t);

    const ACC = ACCENT_THEMES.find(a => a.id === st.accent) || ACCENT_THEMES[0];
    const verse = st.verses[st.index];
    if (!verse) { this._drawEmpty(c, W, H, S); c.restore(); return; }

    /* ظهور تدريجي للآية */
    const sinceAyah = st.ayahElapsed ?? 0;
    const appear = Math.min(1, sinceAyah / 0.45);
    const ease = 1 - Math.pow(1 - appear, 3);
    const rise = (1 - ease) * 26 * S;

    c.globalAlpha = 1;

    /* شارة السورة أعلى */
    const pillH = 64 * S, pillY = H * 0.058 + rise * 0.4;
    const label = st.surahName ? st.surahName : "قرآن كريم";
    c.font = `700 ${34 * S}px Tajawal, sans-serif`;
    const pw = c.measureText(label).width + 130 * S;
    const px = (W - pw) / 2;
    c.globalAlpha = ease;
    this._roundRect(c, px, pillY, pw, pillH, pillH / 2);
    c.fillStyle = "rgba(4,14,10,0.72)"; c.fill();
    c.strokeStyle = ACC.a + "cc"; c.lineWidth = 2.4 * S; c.stroke();
    c.fillStyle = "#f7e6b0";
    c.textAlign = "center"; c.textBaseline = "middle";
    c.font = `700 ${34 * S}px Tajawal, sans-serif`;
    c.fillText(label, W / 2, pillY + pillH / 2 + 1 * S);

    /* النص + البطاقة */
    const text = verse.text;
    const cardX = W * 0.065, cardW = W * 0.87;
    const basePx = Math.min(W * 0.066, H * 0.042) * (st.fontSize / 100);
    const maxTextH = vertical ? H * 0.38 : H * 0.44;
    /* بادينج داخلي ثابت ٨٠px لكل جنب + مساحة ميدالية رقم الآية، فمفيش نص
       بيلمس حافة الكارت ولا يتقطع. */
    const numR = 26 * S;
    const maxTextW = cardW - 210 * S - (2 * numR + 20 * S);
    const segSize = this._segmentFontSize(st.verses, maxTextW, maxTextH, basePx);
    const fit = this._fitAyah(text, maxTextW, maxTextH, segSize);

    /* الترجمة */
    let transLines = [];
    const wantTrans = st.showTrans && st.translationId && st.translationId !== "none";
    const transText = wantTrans ? (st.customTrans || "") : "";
    if (wantTrans && transText) {
      const tf = `${Math.max(20 * S, fit.size * 0.42)}px Tajawal, sans-serif`;
      const tw = this._wrap(transText, tf, maxTextW);
      transLines = tw.lines.slice(0, 5);
    }

    const lineTotH = fit.lines.length * fit.lh;
    const transH = transLines.length ? transLines.length * (fit.size * 0.42 * 1.55) + 26 * S : 0;
    const contentH = lineTotH + transH;
    const cardH = contentH + 176 * S;
    const cardY = (vertical ? H * 0.44 : H * 0.42) - cardH / 2 + rise;

    if (st.style === "banner") {
      const bandY = cardY - 24 * S, bandH = cardH + 48 * S;
      const bg2 = c.createLinearGradient(0, bandY, 0, bandY + bandH);
      bg2.addColorStop(0, "rgba(2,10,7,0.0)");
      bg2.addColorStop(0.18, "rgba(2,10,7,0.72)");
      bg2.addColorStop(0.82, "rgba(2,10,7,0.72)");
      bg2.addColorStop(1, "rgba(2,10,7,0.0)");
      c.fillStyle = bg2;
      c.fillRect(0, bandY, W, bandH);
    }
    if (st.style === "card" || st.style === "word") {
      this._roundRect(c, cardX, cardY, cardW, cardH, 34 * S);
      const cg = c.createLinearGradient(0, cardY, 0, cardY + cardH);
      cg.addColorStop(0, "rgba(3,12,9,0.78)");
      cg.addColorStop(1, "rgba(3,12,9,0.62)");
      c.fillStyle = cg; c.fill();
      c.strokeStyle = ACC.a + "66"; c.lineWidth = 2.6 * S; c.stroke();
      // زخارف الزوايا
      c.fillStyle = ACC.a + "55";
      const orn = 12 * S;
      [[cardX + 22 * S, cardY + 22 * S], [cardX + cardW - 22 * S, cardY + 22 * S],
       [cardX + 22 * S, cardY + cardH - 22 * S], [cardX + cardW - 22 * S, cardY + cardH - 22 * S]].forEach(([ox, oy]) => {
        c.save(); c.translate(ox, oy);
        c.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const r = i % 2 === 0 ? orn : orn * 0.45;
          const x = Math.cos(ang) * r, y = Math.sin(ang) * r;
          i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
        }
        c.closePath(); c.fill(); c.restore();
      });
    }

    /* نص الآية */
    c.globalAlpha = ease;
    c.textAlign = "center"; c.textBaseline = "middle";
    if (st.style !== "card" && st.style !== "word") {
      c.shadowColor = "rgba(0,0,0,0.85)"; c.shadowBlur = 22 * S; c.shadowOffsetY = 3 * S;
    } else {
      c.shadowColor = "rgba(0,0,0,0.5)"; c.shadowBlur = 10 * S;
    }
    const startY = cardY + 75 * S + fit.lh / 2;
    c.font = `${fit.size}px Scheherazade, AmiriQuran, Amiri, serif`;
    if (st.style === "word") {
      // كلمة-بكلمة (كمل#14): إبراز الكلمة الحالية داخل الآية متزامنًا مع التلاوة
      this._drawWords(c, text, fit, maxTextW, W, startY, st, S, ACC);
    } else {
      fit.lines.forEach((ln, i) => {
        const y = startY + i * fit.lh;
        c.fillStyle = st.style === "glow" ? "#fffdf4" : "#fdf8ec";
        c.fillText(ln, W / 2, y);
      });
    }
    c.shadowColor = "transparent"; c.shadowBlur = 0; c.shadowOffsetY = 0;

    /* رقم الآية في ميدالية على آخر سطر، ملتصقة بآخر كلمة (العربية من اليمين
       لليسار فنهاية السطر على الشمال) — كانت بتطلع لوحدها تحت النص. */
    const lastY = startY + (fit.lines.length - 1) * fit.lh;
    const lastLine = fit.lines[fit.lines.length - 1] || "";
    c.font = `${fit.size}px Scheherazade, AmiriQuran, Amiri, serif`;
    const lw = c.measureText(lastLine).width;
    const mx = W / 2 - lw / 2 - numR - 12 * S;
    const numY = lastY;
    c.beginPath(); c.arc(mx, numY, numR, 0, Math.PI * 2);
    c.fillStyle = "rgba(4,14,10,0.85)"; c.fill();
    c.strokeStyle = ACC.a; c.lineWidth = 2.2 * S; c.stroke();
    c.fillStyle = ACC.a;
    c.font = `700 ${24 * S}px Tajawal, sans-serif`;
    c.fillText(toAr(verse.a), mx, numY + 1 * S);

    /* الترجمة */
    if (transLines.length) {
      c.fillStyle = "rgba(235,245,240,0.92)";
      const tf = Math.max(20 * S, fit.size * 0.42);
      c.font = `${tf}px Tajawal, sans-serif`;
      const tStart = lastY + fit.lh * 0.8;
      transLines.forEach((ln, i) => c.fillText(ln, W / 2, tStart + i * tf * 1.55));
    }
    c.globalAlpha = 1;

    /* نقاط تقدّم الآيات */
    const total = st.verses.length;
    if (total > 1) {
      const dotR = 7 * S, gap = 26 * S;
      const rowW = (total - 1) * gap;
      let dx = W / 2 - rowW / 2;
      const dy = (cardY + cardH) + 54 * S;
      for (let i = 0; i < total; i++) {
        c.beginPath(); c.arc(dx + i * gap, dy, i === st.index ? dotR * 1.35 : dotR, 0, Math.PI * 2);
        if (i <= st.index) { c.fillStyle = ACC.a; c.fill(); }
        else { c.fillStyle = "rgba(255,255,255,0.35)"; c.fill(); }
      }
    }

    /* الإهداء */
    if (st.dedMode !== "none" && st.dedText) {
      const dtxt = "🤲  " + st.dedText;
      c.font = `500 ${30 * S}px Tajawal, sans-serif`;
      const dw = Math.min(W * 0.86, c.measureText(dtxt).width + 70 * S);
      const dh = 66 * S, dyy = H * 0.845;
      this._roundRect(c, (W - dw) / 2, dyy, dw, dh, dh / 2);
      c.fillStyle = "rgba(4,14,10,0.78)"; c.fill();
      c.strokeStyle = ACC.a + "99"; c.lineWidth = 2 * S; c.stroke();
      c.fillStyle = "#f7e6b0";
      c.fillText(dtxt, W / 2, dyy + dh / 2 + 1 * S);
    }

    /* التذييل: اسم القارئ + العلامة المائية */
    c.textBaseline = "middle";
    c.font = `500 ${28 * S}px Tajawal, sans-serif`;
    c.fillStyle = "rgba(240,250,246,0.85)";
    c.textAlign = "right";
    c.fillText("🎙 " + (st.reciterName || ""), W - W * 0.07, H * 0.918);
    if (st.showWatermark) {
      c.textAlign = "left";
      c.fillStyle = "rgba(230,196,106,0.75)";
      c.font = `700 ${26 * S}px Tajawal, sans-serif`;
      c.fillText("قرآن ريلز", W * 0.07, H * 0.918);
    }

    /* شريط التقدم السفلي */
    const barH = Math.max(6, H * 0.005);
    c.fillStyle = "rgba(255,255,255,0.16)";
    c.fillRect(0, H - barH, W, barH);
    const bg = c.createLinearGradient(0, 0, W, 0);
    bg.addColorStop(0, ACC.b); bg.addColorStop(1, ACC.a);
    c.fillStyle = bg;
    c.fillRect(0, H - barH, W * prog, barH);

    c.restore();
  }

  _drawEmpty(c, W, H, S) {
    c.fillStyle = "rgba(255,255,255,0.75)";
    c.textAlign = "center"; c.textBaseline = "middle";
    c.font = `${40 * S}px Tajawal, sans-serif`;
    c.fillText("اختر السورة والآيات…", W / 2, H / 2);
  }

  _drawParticles(c, W, H, t) {
    if (!this._particles) {
      this._particles = Array.from({ length: 26 }, (_, i) => ({
        x: Math.random(), y: Math.random(), r: 1.5 + Math.random() * 3.5,
        sp: 0.008 + Math.random() * 0.02, ph: Math.random() * Math.PI * 2,
      }));
    }
    c.save();
    for (const p of this._particles) {
      const y = ((p.y - t * p.sp) % 1 + 1) % 1;
      const a = 0.10 + 0.14 * (0.5 + 0.5 * Math.sin(t * 1.6 + p.ph));
      c.beginPath();
      c.arc(p.x * W, y * H, p.r * (W / 1080) * 1.6, 0, Math.PI * 2);
      c.fillStyle = `rgba(247,230,176,${a.toFixed(3)})`;
      c.fill();
    }
    c.restore();
  }

  _roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
}

/* ---------------- تسجيل الفيديو ---------------- */
const ReelRecorder = {
  _rec: null, _chunks: [], _abort: false,

  pickMime() {
    /* MP4 بس لما AAC متاح فعلًا: MP4 بـOpus بيفتح على أندرويد وبيفشل على آيفون وواتساب،
       فبنفضّل WebM (VP9/Opus) بدل ما نسلّم ملف .mp4 مش متوافق. */
    const cands = [
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4;codecs=avc1.4D401E,mp4a.40.2",
      "video/mp4;codecs=avc1.640028,mp4a.40.2",
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    for (const m of cands) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
    }
    return "";
  },

  // قد يترك المتصفح resume معلّقًا حتى تفاعل المستخدم؛ لا نبدأ التسجيل قبل نجاحه.
  async waitForAudio(ctx, signal) {
    const error = () => new Error("تعذّر تشغيل محرّك الصوت — اضغط إنشاء مجددًا وتحقق من إعدادات المتصفح");
    if (signal?.aborted) throw new Error("aborted");
    if (!ctx || ctx.state === "closed") throw error();
    if (ctx.state === "running") return;
    await new Promise((resolve, reject) => {
      let settled = false, timer;
      const finish = err => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        err ? reject(err) : resolve();
      };
      const onAbort = () => finish(new Error("aborted"));
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) { onAbort(); return; }
      timer = setTimeout(() => finish(error()), 5000);
      try {
        Promise.resolve(ctx.resume()).then(() => finish(ctx.state === "running" ? null : error()), () => finish(error()));
      } catch { finish(error()); }
    });
  },

  /**
   * تسجيل لحظي: يشغّل التلاوة ويسجّل الكانفاس مع الصوت حتى النهاية.
   */
  async record({ canvas, renderer, player, onProgress, onStage, signal }) {
    this._abort = false;
    if (!window.MediaRecorder || !canvas || typeof canvas.captureStream !== "function") {
      throw new Error("متصفحك لا يدعم تسجيل الفيديو — جرّب Chrome أو Edge أو Safari حديثًا");
    }
    // لا تخلط غياب مسار التسجيل الصوتي بوضع المعاينة الصامتة المقصود.
    const audioRequired = !player.silent;
    const audioTracks = audioRequired ? player.dest?.stream?.getAudioTracks?.() || [] : [];
    const audioAvailable = () => !audioRequired || (audioTracks.length > 0 && audioTracks.every(t => t.readyState === "live" && t.enabled));
    const audioError = () => new Error("تعذّر تسجيل صوت التلاوة — أعد المحاولة");
    if (!audioAvailable()) throw audioError();
    const audioCtx = audioRequired ? player.ctx : null;
    if (audioRequired && audioCtx?.state !== "running") await this.waitForAudio(audioCtx, signal);
    if (!audioAvailable()) throw audioError();
    const mime = this.pickMime();
    let actualMime = mime || "video/webm";
    const total = player.totalDuration();
    const stream = canvas.captureStream(30);
    let rec;
    try {
      audioTracks.forEach(t => stream.addTrack(t));
      if (audioRequired && !audioTracks.every(t => stream.getAudioTracks().includes(t))) throw audioError();
      rec = new MediaRecorder(stream, {
        mimeType: mime || undefined,
        videoBitsPerSecond: canvas.height >= 1900 ? 9_000_000 : 5_000_000,
      });
      actualMime = rec.mimeType || mime || "video/webm";
      onStage && onStage("recording");
      renderer.state.elapsed = 0;
      renderer.state.total = total;
    } catch (error) {
      stream.getVideoTracks().forEach(t => t.stop());
      throw error;
    }
    const chunks = [];
    this._chunks = chunks;
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };

    let raf = 0;
    const drawLoop = () => {
      renderer.draw();
      raf = requestAnimationFrame(drawLoop);
    };

    return new Promise((resolve, reject) => {
      let settled = false, finishing = false, endTimer = 0, stopTimer = 0;
      const cleanup = () => {
        clearTimeout(endTimer); clearTimeout(stopTimer);
        cancelAnimationFrame(raf);
        signal && signal.removeEventListener("abort", onAbort);
        audioTracks.forEach(t => t.removeEventListener("ended", onAudioEnded));
        audioCtx?.removeEventListener("statechange", onAudioState);
        player.onEnd = null; player.onTick = null; player.onAyah = null;
        player.stop();
        try { rec.state !== "inactive" && rec.stop(); } catch {}
        stream.getVideoTracks().forEach(t => t.stop());
      };
      const fail = error => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const onAbort = () => { this._abort = true; fail(new Error("aborted")); };
      const onAudioEnded = () => fail(audioError());
      const contextError = () => new Error("توقّف محرّك الصوت أثناء التسجيل — أعد المحاولة");
      const onAudioState = () => { if (!endTimer && !finishing && audioCtx.state !== "running") fail(contextError()); };
      rec.onerror = e => fail(new Error("تعذّر تسجيل الفيديو: " + ((e.error && e.error.message) || "خطأ في التسجيل")));
      rec.onstop = () => {
        if (settled) return;
        if (!finishing) { fail(new Error("توقف تسجيل الفيديو قبل اكتماله")); return; }
        if (!audioAvailable()) { fail(audioError()); return; }
        const blob = new Blob(chunks, { type: actualMime });
        if (!blob.size) { fail(new Error("ملف الفيديو الناتج فارغ")); return; }
        settled = true;
        cleanup();
        onProgress && onProgress(1, total, total);
        resolve({ blob, mime: actualMime });
      };
      audioTracks.forEach(t => t.addEventListener("ended", onAudioEnded));
      audioCtx?.addEventListener("statechange", onAudioState);
      signal && signal.addEventListener("abort", onAbort, { once: true });
      if (signal && signal.aborted) { onAbort(); return; }
      if (!audioAvailable()) { fail(audioError()); return; }
      if (audioCtx && audioCtx.state !== "running") { fail(contextError()); return; }

      player.onTick = (elapsed, tot) => {
        if (!audioAvailable()) { fail(audioError()); return; }
        if (audioCtx && audioCtx.state !== "running") { fail(contextError()); return; }
        renderer.state.elapsed = elapsed;
        renderer.state.total = tot;
        renderer.state.ayahElapsed = elapsed - player.elapsedBefore(player.index);
        onProgress && onProgress(Math.min(0.999, elapsed / Math.max(tot, 0.1)), elapsed, tot);
      };
      player.onAyah = i => { renderer.state.index = i; };
      player.onEnd = () => {
        if (settled || finishing || endTimer) return;
        renderer.state.elapsed = total;
        endTimer = setTimeout(() => {
          endTimer = 0;
          if (settled) return;
          finishing = true;
          cancelAnimationFrame(raf);
          player.stop();
          // dataavailable الأخير يسبق stop؛ الانتظار الثابت قد يُرجع ملفًا ناقصًا.
          stopTimer = setTimeout(() => fail(new Error("تعذّر إنهاء تسجيل الفيديو")), 20000);
          try { rec.stop(); } catch (error) { fail(error); }
        }, 500);
      };

      try {
        drawLoop();
        rec.start(400);
        player.play(0, 0);
      } catch (error) { fail(error); }
    });
  },
};
