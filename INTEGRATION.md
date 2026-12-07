# Autopilot — ربط قناة يوتيوب + ٢-٣ فيديو يوميًا كل ٨ ساعات

عقد التكامل لميزة الأوتوبايلوت على `quranreels.chatora.us.ci` (Cloudflare Worker + KV + D1).
الاختبارات: `node --test tests/*.test.mjs` → **73/73 ناجحة**.

الكود: `src/autopilot/routes.mjs` (الراوتات)، `store.mjs` (الحالة والإشعارات)، `schedule.mjs` (السلوتات)، `quota.mjs` (عدّاد الحصة)، `blobstore.mjs` (تخزين الفيديو)، `tokens.mjs` (تشفير التصريح)، `youtube.mjs` (الرفع)، `firebase-auth.mjs` (المستخدم).

## ١) الـbindings

```jsonc
"kv_namespaces": [{ "binding": "KV", "id": "dd82da751dee4191a82383f1574d472d" }],
"d1_databases": [{ "binding": "DB", "database_name": "quranreels-autopilot",
                   "database_id": "7fe7b342-a240-44cf-9a8c-afb98ad535a6" }],
"triggers": { "crons": ["*/15 * * * *"] }
```

| binding | الاستخدام |
|---|---|
| `KV` | كل حالة الأوتوبايلوت: التصريح المشفّر، الإعدادات، مكتبة الفيديو (بادئة `vid:`)، العدّادات، الإشعارات |
| `DB` (D1) | قفل السلوتات — جدول `slot_claims`، عشان سلوت واحد ما يتنفذش مرتين لو الكرون اشتغل متزامن |
| `ASSETS` | ملفات `public/` |
| `UPLOAD_PROJECT_ID` | معرّف مشروع الرفع على جوجل (binding عادي، **مش سر**). لو مش متظبط بيبقى `"unset"` وكل الحسابات تتقاسم عدّاد واحد — الاحتياط الآمن |

الأسرار (`wrangler secret put`): مفتاح تشفير التصريح، عميل OAuth (client id/secret)، ومفتاح Firebase للتحقق من المستخدم. مفيش أي قيمة سرية في الريبو ولا في أي ملف على القرص.

## ٢) مفاتيح KV

| المفتاح | المحتوى |
|---|---|
| `yt:conn:<uid>` | القناة + refresh token **مشفّر** (AES-GCM، `tokens.mjs`) + حالة الاتصال + `connected_at` |
| `ap:set:<uid>` | `{enabled, per_day, start_hour, tz, revision}` |
| `ap:lib:<uid>` | حتى ٦٠ فيديو: `{id, key, title, caption, hashtags, bytes, used_at}` |
| `ap:notif:<uid>` | آخر ٢٠ إشعار (آخر 20 بس هي اللي بتظهر في اللوحة) |
| `ap:quota:<project>:<YYYY-MM-DD>` | عدّاد الرفع لليوم بتوقيت المحيط الهادي، **لكل مشروع رفع** (سقف ١٠٠ ناقص هامش ٥ = ٩٥) |
| `ap:qmin:<project>:<YYYY-MM-DDTHH:MM>` | عدّاد الدقيقة (UTC، سقف ١٠٠/دقيقة لكل مشروع)، عمره ١٢٠ ثانية |
| `ap:health:quota:<project>:<day>:<day\|minute>` | علامة «بلّغنا مرة واحدة» لتحذير توقف العدّاد |

## ٣) الـAPI

| المسار | الطريقة | الرد |
|---|---|---|
| `/api/autopilot` | GET | `{settings, connection, library, next_slot, quota, health, missed, notifications}` — `quota: {used, minute_used, cap, minute_cap, project}` — `health: {ok, storage, lock}` بيقول إذا كان التخزين وقفل السلوتات مربوطين؛ لو `ok:false` اللوحة بتعرض تحذير أحمر للمستخدم |
| `/api/autopilot` | POST | `set_enabled` · `save` · `delete_all` (لازم `confirm:"DELETE"`) · `disconnect` |
| `/api/publish` | POST | رفع فيديو من المكتبة على قناته |
| `/api/oauth/start` · `/api/oauth/callback` | GET | موافقة جوجل على قناته بس |

كل المسارات دي محتاجة جلسة مستخدم. من غير جلسة: **401** `{"error":"سجل الدخول أولًا"}`.

## ٤) مصفوفة الأخطاء

| الحالة | النتيجة |
|---|---|
| التخزين أو قفل السلوتات مش مربوط | `health.ok:false` + باند أحمر في اللوحة + إشعار `config_error` **مرة واحدة في اليوم** |
| حصة المشروع خلصت (٩٥ مستخدمة) | السلوت `deferred` (القفل بيتحرّر فمش بيتحرق) + إشعار `quota`، والفيديوهات تتنشر بكرة + `config_error` مرة واحدة في اليوم |
| عدّاد الدقيقة وقف (١٠٠/دقيقة) | `deferred` + إشعار، وبيكمل بعد دقيقة + `config_error` مرة واحدة في اليوم |
| مشروع الرفع وصل ٣٣ حساب | `set_enabled` بيرفض بـ **409** `{code:"project_cap"}`؛ الحسابات المفعّلة تكمل عادي |
| الصفحة قديمة | **409** `{code:"revision_required"}` |
| فشل الرفع على يوتيوب | السلوت `failed` مع `error` و`attempts`، والمستخدم بياخد إشعار |
| طلب غير صالح | **400** · طريقة غلط: **405** |

## ٥.٣) عدّاد الحصة (إلزامي — مفيش رفعة بتعدّي من غيره)

المصدر: https://developers.google.com/youtube/v3/docs/videos/insert — «dedicated Video Uploads quota bucket (1 unit per call, with default limits of **100 uploads per day and 100 per minute per project**)».

- **العدّاد للمشروع، مش للقناة.** المفتاح فيه معرّف مشروع الرفع من `UPLOAD_PROJECT_ID` (binding، مش سر). لو الـbinding مش متظبط، المعرّف بيبقى `"unset"` وكل الحسابات بتتقاسم عدّاد واحد — ده الاحتياط الآمن (تأجيل زيادة، مش تجاوز للحد). قناتين على نفس المشروع بيتقاسموا نفس الـ١٠٠.
- **إعادة التعيين منتصف ليل المحيط الهادي** (`America/Los_Angeles`)، والهامش **٥** بيوقف العدّاد عند **٩٥** قبل الحد الصلب.
  - السبب في رقم ٩٥ (مش ١٠٠): احتياطي مقصود ٥ رفعات (SAFETY_MARGIN) — لو جوجل عدّ رفعة إحنا مش حاسبينها، أو رفعة اتحرّرت متأخر، العدّاد ما يعديش الحد الصلب. **٩٥ رقم مقصود، مش غلطة.**
- **الحجز قبل بداية الرفع والتحرير لو ما وصلش ليوتيوب** (`reserveUpload` / `releaseUpload`): أسوأ حالة إن العدّاد يزوّد فيأجّل، مش إنه يرفع أكتر من الحد.
- **عدّاد الدقيقة** مفتاح منفصل بعمر ١٢٠ ثانية. ملاحظة صريحة: بالسقف الحالي (٩٥/يوم) عدّاد الدقيقة **مايقدرش يشتغل** لأن اليوم أقصر من الدقيقة؛ موجود كحارس لو الحصة اليومية اتزادت بعد تدقيق جوجل، ومختبَر لوحده (سقف اليوم مرفوع في الاختبار).
- **لما العدّاد يوقف الرفع:** السلوت يترجّل (`deferred`، والقفل بيتحرّر فمش بيتحرق)، المستخدم بياخد إشعار `quota`، والسيرفر بيسجّل `config_error` **مرة واحدة في اليوم لكل مشروع** لكل سبب (`ap:health:quota:<project>:<day>:<reason>`) — مش مع كل سلوت ولا مع كل محاولة. تحذير الدقيقة بيقول إن الأتمتة هتكمل بعد دقيقة، وتحذير اليوم بيقول هتكمل بكرة.
- **سقف التصميم ٣٣ حساب لكل مشروع** = ١٠٠ ÷ ٣ فيديوهات. الرقم ده **حاكم في الكود**: `MAX_ACCOUNTS_PER_PROJECT` و`set_enabled` بيرفض الحساب الـ٣٤ بـ`409 {code:"project_cap"}`. حساب مفعّل أصلاً مايتقفلش بالغلط لما يعيد التفعيل.

الاختبارات: `tests/quota.test.mjs` (اليوم بتوقيت PT، الهامش، سقف الدقيقة، الفصل بين المشاريع، التحرير، سقف ٣٣) و`tests/quota-routes.test.mjs` (إشعار `quota` + `config_error` مرة واحدة/يوم، ورفض الحساب الـ٣٤ بـ409).

++ b/INTEGRATION.md
## ٥.٤) بوابات النشر الخمسة (قبل أي رفع تلقائي)

المصدر في الكود: `src/autopilot/consent.mjs`، والبوابة الوحيدة اللي الكرون بيسألها هي `autoUploadGate`.

| القاعدة | المفتاح/الدالة | السلوك |
|---|---|---|
| ١) مقفول افتراضيًا | `ap:autopilot:<uid>` + `setAutopilotSwitch` | الحساب ما بيرفعش غير بمفتاح تشغيل صريح، والمفتاح ما بيتفتحش من غير موافقة نشر (`consent_required`) |
| ٢) موافقة نشر منفصلة | `ap:pubconsent:<uid>` + `setPublishConsent` | اسم القناة + عدد الفيديوهات/يوم (١–٣) + الظهور (private/unlisted/public) + تاريخها ونصها |
| ٣) مفتاح إيقاف واحد | `ap:killswitch` + `setKillSwitch` | بيتفحص **قبل** حجز السلوت: مفيش حجز ولا رفع ولا نداء ليوتيوب |
| ٤) أول ٣ رفعات unlisted | `visibilityFor` | حتى لو الموافقة public؛ والـ`publishAt` بيتشال لأن يوتيوب بيرفض الجدولة على غير private |
| ٥) سجل الرفع | `ap:uploadlog:<uid>` + `logUpload` | معرّف الفيديو + الوقت + الظهور + السلوت + **`consent_id`** (hash قصير من نص الموافقة)، وصفوف تخطي فيها `skipped:true` و`reason` |

`reason` في صفوف التخطي: `kill_switch` / `autopilot_off` / `consent_required`. لما السبب `consent_required` بيطلع إشعار `action_required` (مش `failed`) فيه اسم القناة و`needs: "publish_consent"`.

مسارات الـAPI: `POST /api/autopilot` بيقبل `set_publish_consent` و`set_autopilot` و`set_kill_switch`، و`GET /api/autopilot` بيرجّع `consent` و`autopilot_switch` و`kill_switch` و`uploads` مع باقي الحالة.

الاختبارات: `tests/consent.test.mjs` — كل قاعدة ليها اختبار بيسقط لو القاعدة اتشالت (٨ تحويرات متحققة).

## ٦) المواعيد

`schedule.mjs`: `per_day` ∈ {2,3}، `start_hour` (0-23)، `tz` بتوقيت المستخدم (افتراضي `Africa/Cairo`)، والفرق بين السلوتات `SLOT_GAP_HOURS = 8`. مثال للافتراضي (٣ فيديوهات، بداية ٨): 08:00 و16:00 و00:00 بتوقيت المستخدم. الكرون بيدور كل ١٥ دقيقة، والسلوت اللي عدّى نافذة السماح بيتخطّى بدل ما يتنشر متأخر.

## ٧) الخصوصية والاحتفاظ

- التصريح مشفّر (AES-GCM) و**مش بيتعرض** في الواجهة ولا في أي رد من السيرفر (`connection` بيرجّع `status` و`channel_id` و`channel_title` و`connected_at` بس).
- «فصل القناة» بيمسح التصريح ويقفل الأتمتة فورًا.
- «حذف بياناتي» (`delete_all` بتأكيد `DELETE`) بيمسح المكتبة وسجل النشر والإعدادات والاتصال.
- النصوص المعروضة للمستخدم في `/privacy/`: الفيديوهات تتمسح من التخزين تلقائيًا بعد رفعها على يوتيوب، وفي أقصى الأحوال بعد ٣٠ يومًا من إضافتها؛ سجل النشر يتحذف بعد ١٢ شهرًا؛ آخر ٢٠ إشعار في لوحة الحساب؛ بريد الدعم support@chatora.us.ci؛ القانون الحاكم مصر.

## ٨) إثبات محلي لمسار OAuth

`tests/oauth_harness/` — harness محلي مش بيتشحن (الـ`main` المنشور هو `src/worker.js`)، بيحقن uid ثابت بدل التحقق من Firebase عبر `__setUserVerifierForTests` (خطاف مبيندهوش أي كود إنتاجي).

```bash
npx wrangler dev --local --config tests/oauth_harness/wrangler.jsonc --port 8801 --persist-to /tmp/oauth-harness-state &
node tests/oauth_harness/prove.mjs
```

بيثبت ٤ حاجات: (أ) `/api/oauth/start` → 302 لـ`accounts.google.com` مع `state` موقّع، (ب) `state` متلاعب فيه → 400، (ج) `state` منتهي → 400، (د) `state` صحيح → بيتجاوز فحص الحالة ويحاول تبادل التوكن.
