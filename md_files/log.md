## 2027-01-01 — إظهار خيارات المنشور المحوّل داخل محرر التفاصيل

- **التغيير:** عند تحويل منشور قناة غني أثناء انتظار محتوى بلوكة التفاصيل، تظهر أزرار إضافته إلى محتوى التفاصيل، أو فتح مسار المحرر المعتاد، أو إلغاء الإضافة. إضافة المنشور تحفظه كبلوكات متداخلة.
- **السبب:** منع تحويل المنشور مباشرة إلى محرر يستبدل مسودة التفاصيل دون سؤال المستخدم.
- **الملفات:** `tgcloud/lib/editor-core.js`, `tgcloud/lib/editor-block-flow.js`, `tests/serverless/editor-details-forward.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات المحرر والتحويل ذات الصلة (74/74)، ونجح `git diff --check`.
- **GitHub/النشر:** دُفع commit `e31f6ec1` إلى GitHub branch `serverless-cleanup` ونُشر إلى Telegram Serverless app `app8416656269` revision 355. لم يُنفّذ migration.

## 2027-01-01 — قبول التفاصيل المتداخلة في محتوى بلوكة التفاصيل

- **التغيير:** قبول بلوكات Details المستوردة من رسالة غنية كمحتوى متداخل لبلوك التفاصيل في محرر الإكمال التلقائي.
- **السبب:** كان المحرر يرفض رسالة غنية تحتوي Details ويعيد طلب المحتوى، رغم دعم بلوكات التفاصيل المتداخلة.
- **الملفات:** `tgcloud/lib/auto-complete.js`, `tests/serverless/auto-complete.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test tests/serverless/auto-complete.test.mjs` (26/26)، و`git diff --check`.
- **GitHub/النشر:** دُفع commit `46c2bcd7` إلى GitHub branch `serverless-cleanup`؛ Telegram Serverless app `app8416656269` revision 354. لم يُنفّذ migration.

## 2026-12-29 — إضافة روابط سياقية لأخطاء منشورات القنوات

- **التغيير:** تمرير معرّف المنشور وهوية المرسل البشرية إلى سجل أخطاء القناة؛ يحاول
  السجل تحديد مالك القناة، ويعرض أزرار فتح المالك والمستخدم المتأثر ورابط المنشور
  الدقيق. في fallback النصي تبقى هذه المعلومات أزراراً ولا تظهر معرّفاتها كنص خام.
- **السبب:** تسهيل تشخيص `MESSAGE_ID_INVALID` والوصول إلى القناة والأشخاص المعنيين
  من إشعار واحد دون الاعتماد على Chat ID وحده.
- **الملفات:** `tgcloud/handlers/channel_post.js`,
  `tgcloud/handlers/edited_channel_post.js`, `tgcloud/lib/error-log.js`,
  `tests/serverless/error-log.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات `error-log`, `developer-panel` و`operational-errors`
  (56/56)، بما فيها المسار الكامل وروابط القناة الخاصة وfallback. لم يُجر اختبار حي لحالة الخطأ.
- **GitHub/النشر:** دفع إلى GitHub على `serverless-cleanup`؛ Telegram Serverless revision 353؛ لا ترحيل مخطط.

## 2026-12-22 - إصلاح أزرار RichText داخل التذييل الحواري

## 2026-12-25 — ضبط تذكير ميزات جسر Cloudflare

- **التغيير:** أضيفت في مصدر لوحة المطور مسار هدية الكريسماس بمعاينة أعلى 5 لغات،
  تأكيد إلغاء قبل الإنشاء والإرسال، ومعاينة القناة @richtests ونشرها إلى هذه القناة
  مع متابعة خاصة مؤهلة لاستحقاق
  Golden Ticket لمدة 90 يوماً تبدأ عند التفعيل.
- **السبب:** تنفيذ طلب حملة هدية بمراجعة ومعاينة وتفعيل محدد المدة دون ربط
  منفذ الدفع بـ richDonate.
- **الملفات:** `tgcloud/lib/developer.js`,
  `tgcloud/lib/golden-gifts.js`, `tgcloud/lib/golden-announcements.js`,
  `tests/serverless/golden-gifts.test.mjs`,
  `tests/serverless/developer-panel.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح
  `node --experimental-vm-modules --test tests/serverless/golden-announcements.test.mjs tests/serverless/golden-gifts.test.mjs tests/serverless/developer-panel.test.mjs`
  (61/61). نجح فحص imports منفصل، ويبلغ تعداد وحدات tgcloud 100 بالتحقق الحالي،
  أي حد منصة 100 غير متجاوز. يلزم تحقق Telegram Ephemeral حي وdeployment منفصل.
- **تحديث Ephemeral للمعاينة:** فصلت معاينة القناة العامة عن callback لوحة المطور:
  تستخدم معاينة زراً عاماً `christmas:preview` ويرسل رد rich مؤقتاً من خلال
  `ephemeral_message_parameters` دون تفعيل اشتراك. فحصت محلياً الإرسال المؤقت
  وعدم إنشاء claim؛ يلزم اختبار Telegram حي في @richtests.
- **تحديث Chinese:** أُضيف تطبيع رموز المناطق الصينية عبر محلل اللغات الحالي،
  حتى تُطابق `zh-CN` الصينية المبسطة و`zh-TW/zh-HK/zh-MO` التقليدية بدل الرجوع
  إلى الإنجليزية.
- **تحديث بنية هدية الكريسماس:** أُضيفت تحت الفاصل فقرة مدة الاشتراك، ثم
  بلوكة Details بعنوان «ستحصل على ..» ومميزات Golden، متبوعة بزر التفعيل.
  أُضيفت النسخة الإنجليزية والاحتياطية للغات الأخرى.
- **تحديث قناة هدية الكريسماس والترجمة:** نُشر منشور القناة بالإنجليزية، ويأتي
  تحت زر التفعيل الغني زر Rich Text نصي «translate A文». عند الضغط يرسل البوت
  نسخة Ephemeral مترجمة حسب لغة حساب Telegram مع زر تفعيل الحملة نفسها.
- **معالجة BOT_NOT_PARTICIPANT لترجمة Christmas:** عند فشل Ephemeral بسبب أن البوت
  ليس مشاركاً في المحادثة، يسجل callback خطأ scoped بدلاً من UNCLASSIFIED_ERROR،
  يحاول إرسال تنبيه خاص للمستخدم، ويعرض تنبيهاً مخصصاً بالدعم مع تكرار آمن
  دون اعتباره نجاح Ephemeral.
- **تصنيف BOT_NOT_PARTICIPANT التشغيلي:** أُضيفت معالجة صريحة في
  `operational-errors.js` وعنوان سجل في `error-log.js`؛ الاختبارات تثبت أن Telegram
  rejection هذا لا يظهر كـUNCLASSIFIED_ERROR.
- **معالجة EPHEMERAL_QUERY_NOT_ALLOWED في قناة الهدية:** أُضيف تصنيف تشغيلي،
  وfallback خاص للمستخدم برابط `/start=cgift_<campaign>` عند رفض Telegram
  Ephemeral لهذا callback، بدل رسالة «حاول مجدداً». اختبارات golden-gifts
  وoperational-errors تغطي الردين.
- **زر رابط الهدية بدلاً من callback Ephemeral:** زر Rich Text «translate A文»
  صار رابطاً خاصاً إلى `RichCustomizebot?start=cgift_<campaign>` حتى يكتمل
  تفعيل الاشتراك في الخاص ولا يعتمد على callback Ephemeral للترجمة.
- **زر تفعيل داخل Ephemeral:** رسائل الترجمة تمرر خيار privateLink، فتستخدم
  زر التفعيل رابطاً إلى الخاص بدل callback داخل Ephemeral؛ منشور القناة يبقى
  callback مع fallback الخاص عند رفض Telegram للرد المؤقت.
- **تحسين fallback ترجمة Christmas:** عند رفض Ephemeral بسبب عدم المشاركة،
  تغيّر النص ليشرح أن النسخة المؤقتة لا تُعرض في هذه المحادثة ويوجه المستخدم
  إلى الخاص للوصول للترجمة، بدل وصف المشكلة بأنها خطأ قابل للإصلاح بإعادة الضغط.
- **توحيد معاينة القناة:** تعديل معاينة أعلى 5 لغات لإرسال منشور English واحد
  مطابق للهيكل النهائي إلى @richtests، مع إبقاء ملخص اللغات والإحصاءات في
  المحادثة الخاصة للمطور بدلاً من إرسال خمس رسائل منفصلة للقناة.
- **فصل قناة المعاينة والإنتاج:** المعاينة ترسل إلى @richtests، بينما التأكيد النهائي
  ينشر إلى قناة التحديثات @RichCustomize.
- **منع تكرار هدية القناة والخاص:** فحص التفعيل موجوداً قبل الكتابة، ومفتاح
  الادعاء يبقى campaign:user، لذلك callback القناة ثم الخاص لن ينشئ صفين ولا
  يعيد تهيئة مدة 90 يوماً. أضيف اختبار قناة ثم خاص لنفس الحملة.
- **تفعيل Christmas عبر رابط خاص أحادي الاستخدام للمستخدم:** زر القناة يعرض
  رسالة تفعيل البوت ورابط خاماً مرتبطاً بالحملة؛ `/start cgift_<campaign>`
  ينشئ claim للمستخدم الجديد ويمنع تكرار المدة لنفس المستخدم والحملة.
- **فصل/ترجمة Christmas:** مدة الهدايا العادية بقيت منفصلة عن 90 يوماً لـChristmas،
  وأضيفت نصوص القناة والملخص والمميزات باللغات المدعومة، مع أخطاء خاصة موصلة
  لقناة الأخطاء ورسالة المستخدم و@Rlchsupportbot.
- **GitHub/النشر:** تغيير محلي؛ لم يتم commit أو GitHub push أو نشر Telegram.

- **التغيير:** أضيفت حالة D1 وتحكم RCB1 لجدولة تذكير الميزات: إجراء فحص أولي
  واحد، إيقاف الجدولة إذا لا توجد ميزة متاحة للجميع، وتشغيل الـtick كل 19 دقيقة
  فقط عندما تكون ميزة متاحة.
- **السبب:** كان جسر Cloudflare يرسل tick الميزات كل دقيقة حتى عند عدم وجود
  ميزات، والبوت لم يكن يرسل حالة تنسيق الجدولة إلى الجسر.
- **الملفات:** `functions/_lib/feature-control.js`,
  `functions/miniapp/api/bridge/webhook.js`, `functions/_lib/b2b-bridge.js`,
  `cloudflare/d1/schema.sql`, `cloudflare/d1/migrations/0004-feature-tick-control.sql`,
  `workers/schedule-reminders/worker.js`, `tgcloud/lib/feature-access.js`,
  `tgcloud/lib/miniapp-bridge.js`,
  `tests/serverless/feature-control.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح
  `node --experimental-vm-modules --test tests/serverless/feature-control.test.mjs tests/serverless/feature-access.test.mjs tests/serverless/subscription-schedule.test.mjs`
  (14/14). يلزم التحقق من migrations والـCron والـwebhook في بيئة النشر.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram
  Serverless/Cloudflare ما لم يأذن المالك ويسند النشر والمراجعة المطلوبة.

- **التغيير:** يمنع كيان URL جزئيًا من تقسيم علامة الزر المضمن قبل تحويل
  نص التذييل إلى RichText؛ تبقى كيانات التنسيق المحيطة محفوظة. أضيف اختبار
  لمسار إدخال التذييل عبر المحرر حتى حمولة المعاينة.
- **السبب:** Telegram قد يرفق كيان URL تلقائيًا بالرابط داخل `{...}`؛ كان
  ذلك يقسم العلامة إلى أجزاء، فتظهر خامًا بدل زر RichText قابل للضغط.
- **الملفات:** `tgcloud/lib/rich-text.js`,
  `tgcloud/lib/editor-block-flow.js`,
  `tests/serverless/editor-inline-button-flow.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح
  `node --experimental-vm-modules --test tests/serverless/editor-inline-button-flow.test.mjs tests/serverless/large-button-block.test.mjs`
  (23/23)، ونجح `git diff --check`.
- **GitHub/النشر:** أذن المالك بالنشر إلى `@RichCustomizebot`. فشلت محاولتا
  `npm.cmd run deploy` قبل الرفع بسبب تعذر الوصول إلى
  `https://cloud.telegram.org`. أكد `tgcloud status` بقاء التطبيق
  `app8416656269` على revision 323 وبقاء الملفين ضمن الفرق المعلّق. لا commit
  أو GitHub push أو نشر Telegram Serverless. يلزم إذن جديد قبل أي محاولة نشر
  أخرى.

## 2026-12-23 — تجاهل استدعاء الصفحات غير المطابق في وضع الضيف

- **التغيير:** أصبح `logError` يحترم تصنيف `silent`. إذا لم يطابق نص Guest اسم صفحة يملكها المرسل أو كوداً مرئياً، يتوقف المعالج بلا `answerGuestQuery` أو رسالة للمستخدم. بقاء الصفحة المطابقة وعرضها، وأخطاء العرض الفعلية، لم يتغيرا.
- **السبب:** كانت المطابقة المفقودة تُعرض كخطأ للمستخدم وتُرسل لقناة الأخطاء رغم أنها حالة متوقعة.
- **الملفات:** `tgcloud/handlers/guest_message.js`, `tgcloud/lib/error-log.js`, `tests/serverless/user-info.test.mjs`, `md_files/docs/serverless.md`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test tests/serverless/user-info.test.mjs tests/serverless/page-name-delivery.test.mjs tests/serverless/operational-errors.test.mjs tests/serverless/developer-panel.test.mjs` (82/82)، ونجح `git diff --check`.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram Serverless.

## 2026-12-22 - إبراز أسماء الأدوات وحقوق النشر

- **التغيير:** أضيفت علامة © إلى أزرار الحقوق وإلى اسم الزر في الشرح.
  أصبحت أسماء الأزرار في لوحة الأدوات واسم الميزة وعنوان قسم القنوات عريضة
  عبر تنسيق HTML الممرر لتليكرام.
- **السبب:** تمييز أسماء الخيارات والميزات في رسائل الشرح وإظهار علامة الحقوق
  على زرها.
- **الملفات:** `tgcloud/lib/editor-block-ui.js`,
  `tgcloud/lib/editor-block-flow.js`, `tgcloud/lib/editor-premium-emoji.js`,
  `tgcloud/lib/auto-complete.js`,
  `tests/serverless/editor-main-keyboard.test.mjs`,
  `tests/serverless/auto-complete.test.mjs`,
  `tests/serverless/premium-emoji.test.mjs`,
  `tests/serverless/welcome-tools.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح
  `node --experimental-vm-modules --test tests/serverless/editor-main-keyboard.test.mjs tests/serverless/auto-complete.test.mjs tests/serverless/premium-emoji.test.mjs tests/serverless/welcome-tools.test.mjs`
  (64/64)، ونجح `git diff --check`.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram.

## 2026-12-22 - تنسيق عنوان أدوات القنوات

- **التغيير:** أصبح عنوان شاشة «للقنوات» «أدوات غنية للقنوات»، وتحته سطر
  فارغ، ثم اسم الإكمال التلقائي ووصفه، مع سطر فارغ بعده. عُرّب العنوان في
  جميع اللغات العشرين؛ لم تتغير الأزرار أو callbacks.
- **السبب:** ترتيب الرسالة وإبراز اسم القسم قبل شرح الميزة كما طلب المالك.
- **الملفات:** `tgcloud/lib/feature-access.js`,
  `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح
  `node --experimental-vm-modules --test tests/serverless/auto-complete.test.mjs`
  (25/25)، ونجح `git diff --check`.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram.

## 2026-12-22 - تعريب شرح الأدوات وميزة الإكمال التلقائي

- **التغيير:** أضيف شرح القنوات والحقوق وصفحاتي إلى لوحة الأدوات الإضافية
  بجميع اللغات العشرين المدعومة. تعرض شاشة «للقنوات» اسم ميزة الإكمال
  التلقائي ووصفها المترجم، مع الإبقاء على الأزرار ومساراتها.
- **السبب:** توضيح وظيفة الأقسام والميزة للمستخدم بلغته قبل فتحها.
- **الملفات:** `tgcloud/lib/lang/*.js`, `tgcloud/lib/auto-complete.js`,
  `tests/serverless/editor-main-keyboard.test.mjs`,
  `tests/serverless/auto-complete.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح
  `node --experimental-vm-modules --test tests/serverless/editor-main-keyboard.test.mjs tests/serverless/auto-complete.test.mjs`
  (27/27)، ونجح `git diff --check`.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram.

## 2026-12-22 - توضيح رسالة الأدوات الإضافية

- **التغيير:** بقي عنوان «🛠 أدوات إضافية» كما هو، واستُبدل التوجيه المختصر
  بشرح موجز للقنوات والنشر بتنسيقات غنية، وخيار إظهار الحقوق، وقسم «صفحاتي»،
  مع سطر فارغ بين كل فقرة.
- **السبب:** تعريف المستخدم بوظيفة كل زر/قسم قبل اختياره.
- **الملفات:** `tgcloud/lib/lang/ar.js`,
  `tests/serverless/editor-main-keyboard.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح
  `node --experimental-vm-modules --test tests/serverless/editor-main-keyboard.test.mjs tests/serverless/welcome-tools.test.mjs`
  (12/12)، ونجح `git diff --check`.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram.

## 2026-12-22 - إصلاح استدعاء الصفحات في وضع الضيف والمحاصة الخاصة

- **التغيير:** صححت المعالجات حتى يستجيب `answerGuestQuery` أيضًا عند عدم
  العثور على صفحة بالاسم أو عند فشل عرض الصفحة، بدل ترك Guest Query بلا رد.
  أضيفت معالجة نص المنشن و`/page <name>` في المحادثة الخاصة، مع بقاء الكود
  العام للكود الخاص/العام منفصلًا عن اسم الصفحة، ودعم الاسم فقط للصفحات التي
  يملكها المستخدم.
- **السبب:** كان وضع الضيف يترك بعض أسماء الصفحات المفقودة بلا استجابة، وكان
  نص المنشن مع اسم صفحة في الخاص يعالج كمدخل محرر بدل البحث عن الصفحة.
- **الملفات:** `tgcloud/handlers/guest_message.js`,
  `tgcloud/handlers/message.js`,
  `tgcloud/lib/operational-errors.js`,
  `tests/serverless/user-info.test.mjs`,
  `tests/serverless/operational-errors.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة لـGuest Page وPage Name:
  `node --experimental-vm-modules --test --test-name-pattern="guest page mentions|exact multiword" tests/serverless/user-info.test.mjs tests/serverless/page-name-delivery.test.mjs`
  ونجح `npm.cmd test` كاملًا (622/622)، ونجح `git diff --check`.
  أُضيف تحقق تركيبي للصفحات العامة: اسمها يفتح للمالك في mention والخاص،
  والكود يفتح للضيف؛ نجح الاختبار المركّز بعد إضافته.
  أزيلت المطابقة الفاشلة كخطأ مُسجل؛ لأن الاسم/الكود غير الموجودين حالات
  متوقعة من مدخلات المستخدم وليستا خللاً تقنيًا أو مدخلاً لقناة الأخطاء.
  نجح تصنيف `PAGE_LOOKUP_MISSING` واختبارات مطابقة الاسم والكود (48/48).
- أُصلح الفرق بين الاسم والكود للأسماء التي تشبه الكود: يصنف المنشن الآن
  اسم صفحة المالك أولاً، ويستعمل الكود كبديل. يعمل المنشن و`/page` والكود،
  وتُمنع مطابقة اسم صفحة غير مملوك للمرسل. نجح الاختبار المركّز 31/31.
  أُضيفت تنبيهات صفحة أكثر لقناة الأخطاء: استدعاء اسم/كود غير متاح في الضيف
  والخاص والInline، وفشل عرض صفحة تم العثور عليها. التنبيهات الحقيقية توافي
  السياق دون الاسم أو محتوى الصفحة؛ المطابقات المفقودة تصنف `benign` وليست
  خللاً تقنيًا. نجحت الاختبارات المركزة 50/50.
  نُشرت هذه التنبيهات على Telegram Serverless revision 316 في 2026-12-22،
  و`tgcloud diff` عاد بلا تغييرات و`tgcloud status` أكد webhook متزامناً.
- **GitHub/النشر:** نُشرت على Telegram Serverless app8416656269 revision 314
  عبر `npm.cmd run deploy` في 2026-12-22؛ رفع المعالجين وتصنيف الأخطاء،
  و`tgcloud diff` عاد بلا تغييرات و`tgcloud status` أكد webhook متزامناً.
  لم يُنفذ commit أو GitHub push ولا migration ولا نشر Cloudflare.

## 2026-12-20 — ظهور الصفحات وتتبع مصادر الحملات

- **التغيير:** أضيف اختيار «خاصة/للجميع» في شاشة صفحة المالك؛ القيمة
  الافتراضية خاصة للصفحات الجديدة والقديمة، ولا تتيح العامة إلا الاستدعاء
  بالكود. فُرض فحص الملكية/الظهور عند الحلّ والعرض والتنقل، ورد محايد للكود
  الخاص أو غير الموجود، وحد بحث 15 لكل مستخدم و120 إجمالاً لكل 10 ثوانٍ.
  أكواد الصفحات بقيت 8 خانات hex وأصبح مسار fallback عشوائياً آمناً.
  سُجل أول مصدر `/start` لمستخدم جديد في `start_attributions`، وأضيف
  `/stats` خاص بالمطورين مع اليوم بتوقيت بغداد وآخر 7×24 ساعة. أضيفت خطة
  الحملة بنصوصها كما وردت وروابط Rich News وRich community التي زود بها
  المالك لاحقاً؛ يبقى فحصها قبل النشر متبقياً.
- **السبب:** دعم استدعاء قوالب عامة بكودها فقط وقياس أي قناة ترويج تجلب
  بدايات مستخدمين جدد، من دون إتاحة الصفحة الخاصة أو استبدال attribution
  لاحقاً.
- أضيفت صفحة المطور الافتراضية العامة «رسالة Rich التجريبية» بالكود المحمي
  `AAAaj`; تُنشأ عند فتح «صفحاتي» للمطور. الكود والاسم محميان من الاعتماد
  على أي حساب آخر في مسارات الحفظ والمزامنة والاستيراد والاختيار العام.
  الاستدعاء العام بالكود يبقى متاحاً للجميع، والتعديل والحذف وإعادة التسمية
  والظهور محصوران بالمالك المطور؛ النقل والترحيل يحميان هوية هذه الصفحة.
- أضيف قبول الكود العام مباشرة في المحادثة الخاصة وبصيغة `/page <code>`،
  مع استعادة صفحة عامة بالكود فقط واستمرار الكود الخاص وكود غير الموجود
  دون كشف الوجود. الاختبار الحي في محادثة الضيف أثبت أن `AAAaj` يعرض
  الرسالة وأن اسمها لا يعمل للضيف. النشر الحي أثبت أن إرسال `AAAaj`
  و`/page AAAaj` في الخاص يعيدان الصفحة، وأن «صفحاتي» تعرض
  «رسالة Rich التجريبية» والظهور `everyone — accessible by code only`.
  الـcommit دُفع إلى GitHub والمراجعة المحلية 311 متزامنة بلا diff.
- **الملفات:** `tgcloud/schema.js`, `tgcloud/lib/editor-pages.js`,
  `tgcloud/lib/editor-block-ui.js`, `tgcloud/lib/page-delivery.js`,
  `tgcloud/lib/page-navigation.js`, `tgcloud/lib/usage-stats.js`,
  `tgcloud/lib/request-guard.js`, `tgcloud/lib/backup-import.js`,
  `tgcloud/lib/miniapp-bridge.js`, `tgcloud/handlers/message.js`,
  `tgcloud/handlers/inline_query.js`, `tgcloud/handlers/guest_message.js`,
  `tests/serverless/page-visibility.test.mjs`,
  `tests/serverless/page-name-delivery.test.mjs`,
  `tests/serverless/page-navigation-ephemeral.test.mjs`,
  `tests/serverless/promotion-attribution.test.mjs`,
  `tests/serverless/request-guard.test.mjs`,
  `tests/serverless/harness.mjs`,
  `tests/serverless/a1-integration.test.mjs`,
  `tests/serverless/developer-limits.test.mjs`,
  `docs/README.md`, `md_files/PROJECT-MAP.md`,
  `md_files/docs/serverless.md`, `md_files/docs/promotion-plan.md`,
  `md_files/log.md`.
- **التحقق:** نجح `npm.cmd run test:ci` (621/621؛ كتالوج الخطط وفحص
  64 أصلاً ثابتاً نجحا)، ونجحت الاختبارات المركزة للظهور والتتبع والحراسة
  (21/21)، و`git diff --check`. الاختبارات محلية ولا تثبت migration أو
  قبول Telegram الحي.
- **GitHub/النشر:** تأكد أن Telegram Serverless مربوط بـapp8416656269،
  والمراجعة المحلية 310، والـwebhook متزامن، وأن 72 أصلاً ثابتاً محدثة.
  تحقق الفحص المحلي أن `tgcloud diff` بلا تغييرات وأن migration بقياس
  الـschema المحلي بلا schema changes. لا توجد هنا أداة تحقق لشاشة Telegram
  الحية أو النسخة الفعلية للبيانات؛ يلزم الاختبار اليدوي والمراقبة.
  Git المحلي يطابق origin/serverless-cleanup عند commit 76cb6658 لكن توجد
  تعديلات صفحة الحماية الأخيرة في worktree ولم تُثبت بعد؛ لا ادعاء بأن
  commitها أو pushها إلى GitHub تم قبل تأكيد commit حالي جديد. لا نشر
  Cloudflare ولا محتوى حملة حقيقي ضمن هذه المهمة.

## 2026-12-18 — استبدال منشورات الوسائط برسالة غنية

- **التغيير:** تُرسل منشورات الوسائط المنفردة المدعومة كـRich Message جديدة
  تشمل الوسائط والكابشن والإضافات والأزرار، ثم يُحذف الأصل بعد نجاح الإرسال
  وحفظ سجل المعرّف الجديد. رُبط سجل التفاعلات بمعرّف الرسالة الجديدة؛ ألبومات
  الوسائط تُترك كما هي.
- **السبب:** تعديل الكابشن لا يحقق طلب تحويل الفيديو إلى Rich Message.
  استبدال المنشور هو المسار المتاح مع الحفاظ على التسلسل المطلوب: الإرسال
  أولاً ثم الحذف. فشل الإرسال يحافظ على الأصل، وفشل الحذف يترك النسختين مع
  حالة غير مؤكدة بدلاً من إعادة الإرسال تلقائياً.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tgcloud/lib/operational-errors.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `tests/serverless/operational-errors.test.mjs`,
  `tests/serverless/harness.mjs`, `md_files/docs/auto-completion.md`,
  `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة
  `node --experimental-vm-modules --test tests/serverless/auto-complete.test.mjs tests/serverless/operational-errors.test.mjs`
  (42/42)، ونجح `npm.cmd run test:ci` (609/609؛ فحوص الخطة و64 أصلاً
  ثابتاً نجحت). نجح `node --check` للمعالج والمكتبة و`git diff --check`.
  يتطلب الاستبدال صلاحية نشر منشورات القناة وحذف الرسائل. لم يتم نشر
  التغيير؛ ولا يثبت الاختبار المحلي قبول Telegram الحي.
- **GitHub/النشر:** تغيير محلي فقط؛ لا commit أو GitHub push ولا نشر Telegram
  Serverless أو Cloudflare. يتطلب النشر موافقة منفصلة.

## 2026-12-15 — دعم فلاتر الإكمال التلقائي لمنشورات الوسائط

- **التغيير:** أزيل التجاوز الذي كان يتخطى منشورات الصور والفيديو وغيرها،
  وأصبح معالج الإكمال التلقائي يصنف نوع الوسائط ويطابقه مع فلتر المجموعة،
  ويستخدم `editMessageCaption` للصور والفيديو والوسائط ذات التعليق بدلاً من
  محاولة `editMessageText`.
- **السبب:** كان مستخدم يختار فلتر فيديو مثلاً، لكن الكود يتوقف قبل قراءة
  الفلاتر ويعتبر منشور الفيديو غير مؤهل حتى إذا تطابقت الكلمات.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test
  tests/serverless/auto-complete.test.mjs` (20/20)، ونجح
  `npm.cmd run test:ci` (602/602)، ونجح فحص syntax و`git diff --check`.
  لم تُختبر رسالة قناة حية أو قبول Telegram Serverless فعلياً، ولا migration
  أو نشر.
- **إصلاح حد الكابشن:** إذا تجاوز النص المدمج 1024 حرفاً، يتخطى المعالج
  المنشور ولا يسجل حدثاً ولا يرمي `CHANNEL_CAPTION_LIMIT`. أضيف اختبار
  انحدار طويل للكابشن، ويُعاد التحقق بعد تعديل المصدر.
- **GitHub/النشر:** نُشر الإصلاح السابق إلى Telegram Serverless على
  `app8416656269` revision 302، وأكد `tgcloud status` أن الـ webhook
  متزامن وأن الواجهة المخدومة HTTP 200. نُشر إصلاح وسائل الصورة والفيديو
  اللاحق إلى revision 303، وأكد `tgcloud diff` عدم وجود اختلافات runtime،
  وأصبح الـ webhook متزامناً والواجهة HTTP 200. لم يُنشأ commit أو GitHub
  push، ولم يُنفذ نشر إلى Cloudflare. لم يُختبر منشور قناة حياً بعد revision
  303.
- نُشر إصلاح حد الكابشن إلى `app8416656269` revision 304؛ أكد
  `tgcloud status` أن الـ webhook متزامن وأن الواجهة HTTP 200، وأكد
  `tgcloud diff` عدم وجود اختلافات runtime. لا live channel test أو migration
  أو GitHub/Cloudflare publish في هذه الدفعة.

## 2026-12-14 — نشر إصلاحات المحرر والتفاعلات

- **التغيير:** جُمعت إصلاحات تفاعلات المنشورات بعد حذف مجموعة الإعدادات،
  ومعادلة البلوك الفارغة، وحماية التغييرات غير المحفوظة عند التنقل، وترتيب
  شريط المحرر وقائمة البلوك، واختيار البلوكات وحركة Orbit.
- **السبب:** إتاحة الإصلاحات المطلوبة للمالك كي يختبرها على المشروع الحي،
  وتثبيت نتائج النشر بدلاً من الخلط بين نجاح الاختبارات والتنفيذ الفعلي.
- **التحقق:** نجح `npm.cmd run test:ci` (600/600) وفحص الأصول (64)، وعدد
  وحدات Telegram Serverless هو 100/100. نُشر `npm.cmd run deploy` إلى
  المشروع `app8416656269`، وأكد `tgcloud status` revision 301 وتزامن
  72 أصلاً. أعادت `/editor` و`/app.js` و`/math_live_preview.js` وملفات
  CSS والترجمة HTTP 200، وتأكد وجود إصلاحي الحوار وإغلاق المعادلة في
  الملفات المخدومة. نجح `npm.cmd run test:ci` محلياً؛ فشل GitHub Actions
  run 250 بعد ثوانٍ قليلة، وتعذر جلب سجله (HTTP 404)، لذلك لا يتوفر دليل
  على خطوة الفشل. لم تُختبر Telegram WebView أو Cloudflare Pages. لا تغييرات
  schema أو migrations.
- **GitHub/النشر:** نُشر Telegram Serverless revision 301، ودُفع commit
  `712c1ebc` إلى `origin/serverless-cleanup`. لم أتحقق من نشر Cloudflare
  Pages الناتج عن تكامل Git.

## 2026-12-14 — إصلاح بقاء محرر المعادلة الفارغ مفتوحاً

- **التغيير:** أصبح زر «تم» يغلق محرر المعادلة حتى إذا بقي التعبير فارغاً؛
  ولا يعاد فتحه إلا عندما يضغط المستخدم صراحةً على معاينة المعادلة. حُدّث
  رقم cache لملف المحرر وأُضيف اختبار للحالة.
- **السبب:** كان العرض يعيد فتح أي محرر معادلة فارغ تلقائياً بعد كل إعادة
  رسم، فيبدو أن البلوك ينغلق ثم ينفتح مباشرةً عند إغلاقه.
- **الملفات:** `app/miniapp_static/math_live_preview.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-math-editor.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة 39/39، و`npm.cmd run check:miniapp`
  (64 أصلاً)، و`node --check app/miniapp_static/math_live_preview.js`،
  و`git diff --check`. في معاينة متصفح محلية أُغلق محرر معادلة فارغ بزر
  «تم» ثم أُعيد فتحه بنقرة صريحة على معاينته. لم تُختبر Telegram WebView.
- **GitHub/النشر:** لا commit أو push، ولا نشر إلى Telegram Serverless أو
  Cloudflare؛ لم يُطلب النشر.

## 2026-12-14 — تحسين شريط المحرر والتنقل وقائمة البلوك

- **التغيير:** خُفّض بروز الشريط العلوي وأدوات التنسيق، وأُضيف حوار حفظ/
  تجاهل/إلغاء عند بدء صفحة جديدة أو فتح صفحة مع تغييرات غير محفوظة. لا
  تُمسح المسودة عند إلغاء القرار أو فشل تحميل الصفحة. صارت قائمة إجراءات
  البلوك بطاقة عائمة بظل وسطح مختلف قليلاً عن سطح البلوكات، مع ترجمات
  للحوارات. لم تتغير `tokens.css`.
- **السبب:** تسهيل الوصول إلى التحرير دون أن يهيمن الشريط، ومنع ضياع
  التغييرات دون قصد، وتحسين تمييز قائمة الإجراءات عن محتوى الصفحة.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`,
  `app/miniapp_static/editor_polish.css`,
  `app/miniapp_static/miniapp_i18n.js`,
  `app/miniapp_static/miniapp_i18n_locales.js`,
  `tests/serverless/miniapp-editor-library.test.mjs`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة 54/54، و`npm.cmd run check:miniapp`
  (64 أصلاً)، وفحوص `node --check` و`git diff --check`. في معاينة متصفح
  محلية وهمية بعرض 390×844 ظهرت القائمة والحوار بالعربية RTL، وعُرض المحرر
  بالإنجليزية LTR دون تجاوز أفقي؛ اختُبر الإلغاء والتجاهل. لم يُثبت مسار
  حفظ التغييرات ثم فتح صفحة مختلفة لأن بيانات API الوهمية لم تطابق الصفحة
  المطلوبة. لم تُختبر Telegram WebView.
- **GitHub/النشر:** لا commit أو push، ولا نشر إلى Telegram Serverless أو
  Cloudflare؛ لم يُطلب النشر.

## 2026-12-14 — إبقاء تفاعلات المنشورات بعد حذف مجموعة الإعدادات

- **التغيير:** أصبح معالج التفاعل يستخرج رمز التفاعل من زر المنشور نفسه،
  ويتحقق من وجود سجل منشور مطبّق قبل التصويت وتحديث العدادات. لم يعد يحتاج
  إلى مجموعة إعدادات فعالة؛ تظل الأزرار المنشورة تعمل بعد حذف المجموعة أو
  تعطيلها. لم يتغير المخطط أو زمن الاحتفاظ: سجل المنشور 7 أيام والتصويت
  90 يوماً.
- **السبب:** كان حذف مجموعة الإكمال التلقائي يجعل المعالج يرفض أزراراً موجودة
  بالفعل في منشورات القناة، لأن تعريف الرموز كان يُقرأ من الإعدادات المحذوفة.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test
  tests/serverless/auto-complete.test.mjs` (17/17)، و`node --check
  tgcloud/lib/auto-complete.js`، و`git diff --check`. التشغيل دون
  `--experimental-vm-modules` لا يعمل مع harness الحالي لأن
  `vm.SourceTextModule` غير مفعّل افتراضياً.
- **GitHub/النشر:** لم يُنشأ commit أو push. لم يُنشر إلى Telegram
  Serverless أو Cloudflare؛ يلزم تفويض صريح منفصل لنشر هذا الإصلاح.

## 2026-12-14 — إصلاح اختيار البلوكات وحركة Orbit

- **التغيير:** أصبح اختيار عنصر Orbit يعتمد على موضع `pointerup` مع معالجة
  اهتزاز اللمس القصير، وبقي حدث `click` مخصصاً للتفعيل بلوحة المفاتيح.
  تُغلق العجلة قبل الإضافة، وتُسجل الإضافة والحالة غير المحفوظة قبل التمرير
  أو الحركة؛ واستخدام Web Animations أصبح اختيارياً مع مسار دخول بديل.
  أُعيدت ألوان المسرح والبطاقات والسطوح الهادئة الفاتحة إلى قيمها السابقة
  (`#E7F5FF` و`#F8FAFD` و`#EFF4F8`)، مع بقاء لون الصفحة واللهجة والثيم الداكن
  دون تغيير. أُعيد انتقال أيقونة `+` وحركة انتقال الزر ذهاباً وعودةً، وحُدّثت روابط
  cache للأصول.
- **السبب:** كان مسار اللمس معتمداً على `click` بعد سحب Orbit، ما قد يمنع
  الاختيار عند انحراف المؤشر أو اللمس؛ كما كان يمكن لاستدعاء التمرير أو
  الحركة قبل تسجيل التغيير أن يقطع بقية خطوات الإضافة.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/tokens.css`, `DESIGN.md`,
  `md_files/docs/SKILL.md`, `tests/serverless/miniapp-redesign.test.mjs`,
  `tests/serverless/miniapp-slash-block-selection.test.mjs`,
  `md_files/log.md`.
- **التحقق:** نجحت اختبارات المحرر المحددة 26/26، بما فيها اختبار اختيار
  Orbit باللمس، واختبار إضافة أمر `/` بعد تحديث DOM mock. نجح
  `npm.cmd run check:miniapp` (64 أصلاً)، و`node --check` لملفي JavaScript،
  و`git diff --check`. لم تُجرَ معاينة مرئية بمتصفح أو تجربة داخل Telegram
  WebView؛ لذلك لا أدّعي تحقق الحركة على جهاز فعلي.
- **GitHub/النشر:** نُشرت الأصول الثابتة إلى Telegram Serverless revision
  300؛ تحقق `/editor` وملفات `app.js` وOrbit وtokens عبر HTTP 200 ومحتواها
  المحدّث. دُفع commit `05892126` إلى `origin/serverless-cleanup`.
  لم يُتحقق من Cloudflare Pages؛ لم أجد workflow نشر Pages في المستودع.

## 2026-12-14 — توضيح تنفيذ الطلبات والتفويض للنشر

- **التغيير:** وُثّق أن الطلبات الصريحة تُنفذ مباشرةً متى أمكن؛ النشر
  الإنتاجي يتطلب تفويضاً صريحاً وتأكيد الهدف والنطاق، ثم تنفيذاً وتحققاً
  فعلياً. فُصل التفويض عن أي ترحيل أو تغيير إنتاجي إضافي.
- **السبب:** تجنب الاكتفاء بإرشادات أو ادعاء النشر دون تحقق، وتوضيح نطاق
  الموافقة المطلوبة للأفعال الخارجية.
- **الملفات:** `AGENTS.md`, `md_files/log.md`.
- **التحقق:** توثيق فقط؛ راجعت اتساق قاعدة التنفيذ والنشر. لا اختبارات
  برمجية مطلوبة لهذا التغيير.
- **GitHub/النشر:** ضُمّنت القاعدة في commit `05892126` على
  `origin/serverless-cleanup`؛ لا تتطلب الوثيقة وحدها نشراً إلى Telegram.

## 2026-12-14 — نشر واجهة المحرر وإعداد خطة Beta

- **التغيير:** بناء ونشر سبعة أصول Mini App ثابتة للمحرر والـOrbit والثيمين
  على Telegram Serverless استجابةً لطلب المالك كي يختبرها. أُضيفت خطة
  منفصلة لمحرر تجريبي يستفيد من قائمة مختبري Beta الحالية التي يديرها
  `/dev`؛ الخطة لا تضيف مستخدمين ولا تنفذ بوابة أو تغيير قاعدة بيانات.
- **السبب:** إتاحة الواجهة الحالية للاختبار الحي، ووضع مسار قابل للرجوع
  لتجربة نسخة محرر محصورة بمختبري Beta في مرحلة لاحقة.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`, `app/miniapp_static/editor_polish.css`,
  `app/miniapp_static/editor_polish.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/tokens.css`, `docs/README.md`,
  `md_files/docs/experimental-editor-beta-plan.md`, `md_files/log.md`.
- **التحقق:** نجح `npm.cmd run deploy`؛ أكد `npm.cmd run status` revision
  299 وتزامن 72 ملفاً؛ أعاد `/editor` و`radial_block_menu.js` الأصول
  بإصداراتها وقيم Orbit الجديدة. نجح `check:plans` و`check:miniapp`،
  والاختبار المركز السابق 17/17. المجموعة الكاملة `npm.cmd run test:ci`
  لم تنجح: 584/594، مع 10 إخفاقات في اختبارات Mini App، بينها توقعات
  قديمة وMocks لا تطابق DOM الحالي؛ لم يُعتبر ذلك تحققاً كاملاً. لا migration
  أو تغيير schema، ولم تُختبر الواجهة فعلياً داخل Telegram WebView.
- **GitHub/النشر:** Telegram Serverless static فقط، revision 299؛ لا commit
  أو GitHub push أو Cloudflare deployment أو webhook change.

## 2026-12-14 — إعادة تصميم محرر Mini App وفق البرومت

- **التغيير:** طُبّقت لوحة الألوان الفاتحة والداكنة من `DESIGN.md` و`tokens.css`
  مع اختيار الثيم من `Telegram.WebApp.colorScheme` وتحديثه عند `themeChanged`.
  أُعيد ترتيب رأس المحرر وشريط التنسيق والبلوك المحدد وشريط الإرسال، وخُفّضت
  طبقات الزجاج مع إبقاء التأثير في الشريط العائم واللوحات وعند تمرير الرأس.
  أُضيف Orbit دائري لا نهائي بـ16 نوعاً فعلياً؛ الأنواع الـ23 باقية في كتالوج
  البلوكات وأوامر `/`. أُبقيت حركة Morph وإعادة ترتيب البطاقات مع دعم تقليل
  الحركة، وحدّثت اختبارات الألوان والثيمين والكتالوج.
- **السبب:** تنفيذ إعادة التصميم المرئية التي طلبها المالك مع الحفاظ على
  سلوك التحرير والحفظ والإرسال وأنواع البلوكات، بالاعتماد على الوصف النصي
  لأن مرجع `rich-editor.html` غير موجود في المشروع.
- **الملفات:** `DESIGN.md`, `app/miniapp_static/tokens.css`,
  `app/miniapp_static/editor.html`, `app/miniapp_static/editor_polish.css`,
  `app/miniapp_static/editor_polish.js`, `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/radial_block_menu.js`, `app/miniapp_static/app.js`,
  `md_files/docs/SKILL.md`, `md_files/docs/design-polish-checklist.md`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح اختبار إعادة التصميم (17/17)، و
  `npm.cmd run check:miniapp` (64 أصلاً)، وفحوص `node --check` لملفات
  JavaScript المتغيرة، و`git diff --check`. اختبارات التباين تحققت من نص
  اللهجة والنص الثانوي على السطوح في الثيمين. لم تُجرَ معاينة متصفح: حزمة
  Playwright غير مثبتة وملفا `shot.mjs` و`scenarios.mjs` غير موجودين في
  المستودع. لم يُختبر Telegram WebView أو لوحة المفاتيح على جهاز.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو GitHub push أو Telegram
  Cloud deploy أو Cloudflare deploy.

## 2026-12-13 — إصلاح رأس المحرر للخط الكبير والشاشات الضيقة

- **التغيير:** عولج تداخل عناصر الرأس الناتج عن بقاء `grid-area` من تخطيط
  أقدم، وأصبح الصف يسمح بالالتفاف بدل ضغط العنوان والأزرار. حالة الحفظ
  تلتف وتعرض نصها بدلاً من قصّه؛ حقول الكتابة تستخدم حجماً نسبياً لا يقل
  عن 16px لمنع تكبير التركيز التلقائي على iPhone، ويتكيف ارتفاع العنوان
  مع الخط الأكبر.
- **السبب:** تخطيط الهاتف كان يجمع قواعد شبكة قديمة مع صف عمودي من تخطيط
  الهاتف السابق؛ فظهر العنوان والحفظ بترتيب/مساحة غير صحيحة. كما أن خط
  إدخال العنوان كان 15px، وهو أقل من عتبة تكبير التركيز المعتادة في iOS.
- **الملفات:** `app/miniapp_static/editor.html`,
  `app/miniapp_static/editor_polish.css`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح اختبار إعادة التصميم (15/15)، واختبار رأس الهاتف المحدد
  (1/1)، و`npm.cmd run check:miniapp` (64 أصلاً)، و`git diff --check`.
  أُجري فحص متصفح على بطاقة CSS ممثلة عند عروض 320 و375 و240px ومع أحجام
  جذر 16–36px؛ لم يحدث تجاوز أفقي للصفحة أو تداخل بين حالة الحفظ وزرها.
  تمرير شريط التنسيق أفقيًا مقصود. هذه معاينة CSS وليست اختبار iPhone
  فعليًا أو Telegram WebView.
- **ملاحظة الاختبارات:** التشغيل الأوسع لـ`miniapp-editor-library.test.mjs`
  أظهر اختبارين قديمين غير متعلقين بهذا التغيير، يتوقعان توقيع `addBlock`
  وربط `pagesBtn.onclick` السابق؛ اجتاز اختبار الرأس المحدد.
- **GitHub/النشر:** تغييرات محلية فقط، لم تُدفع إلى GitHub أو Telegram
  Cloud، ولم تُنفذ migrations أو تغييرات webhook.

## 2026-12-13 — تصغير رأس محرر Mini App ونشره

- **التغيير:** اختُصر رأس المحرر على الشاشات الضيقة إلى منطقة اسم/حالة
  الحفظ وأزرار المعاينة و`⋯` بجانبها. نُقل التحديد المتعدد وفتح أدوات
  التحرير إلى قائمة `⋯` مع الحفاظ على واجهات التشغيل الحالية، وأهداف لمس
  الأزرار الأساسية بقيت 44px.
- **السبب:** تقليل ارتفاع البطاقة العلوية وإبراز مساحة البلوكات دون حذف
  وظائف المحرر أو تغيير سلوك الحفظ والإرسال.
- **الملفات:** `app/miniapp_static/editor.html`,
  `app/miniapp_static/app.js`, `app/miniapp_static/editor_features.js`,
  `app/miniapp_static/editor_polish.css`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات المحرر المركزة (23/23) باستخدام
  `node --experimental-vm-modules --test`، و`npm.cmd run check:miniapp`
  (64 أصلاً)، وفحص JavaScript و`git diff --check`. أعادت أصول `/editor`
  و`app.js` و`editor_features.js` و`editor_polish.css` المنشورة HTTP 200،
  واحتوى HTML وCSS المنشوران على النسخة الجديدة. أكد `npm.cmd run status`
  Telegram Cloud revision 297 وتزامن 72 ملفاً. لم تُجرَ معاينة بصرية في
  متصفح أو Telegram WebView.
- **GitHub/النشر:** نُشرت الأصول إلى Telegram Cloud بطلب المالك. لا commit
  أو GitHub push أو Cloudflare deployment أو migrations أو تغيير webhook.

## 2026-12-13 — دمج قائمة البلوكات الدائرية ونشرها

- **التغيير:** رُبط `radial_block_menu.css` و`radial_block_menu.js` بصفحة
  المحرر، مع تحميل JavaScript بعد `app.js`. أثناء فتح القائمة ينتقل زر `+`
  مؤقتاً من شريط الإجراءات إلى جذر المحرر كي لا يبقى محصوراً تحت طبقة
  التعتيم بسبب سياق التكديس؛ ويعود إلى موضعه الأصلي عند الإغلاق. أُضيف حارس
  يمنع إضافة بلوكات ثانية أثناء إغلاق اختيار سابق.
- **السبب:** كان المكون موجوداً لكنه غير محمّل، وربط `app.js` يستمر بتشغيل
  الكتالوج القديم. كما أن قيمة `z-index` العالية على الزر وحده لا تتجاوز
  سياق التكديس لشريط الإجراءات.
- **الملفات:** `app/miniapp_static/editor.html`,
  `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check app/miniapp_static/radial_block_menu.js`،
  والاختبار المركّز (15/15)، و`npm.cmd run check:miniapp` (64 أصلاً)،
  و`git diff --check`. نجح `npm.cmd run deploy`؛ أكد `npm.cmd run status`
  revision 296، وتزامن الويبهوك و72 ملفاً ثابتاً. أعاد رابط التطبيق وملفا
  القائمة المنشوران HTTP 200. تعذرت المعاينة المحلية؛ لم يُختبر التمرير
  والقصور الذاتي وإضافة البلوك في تفاعل متصفح ناجح، ولا Telegram WebView أو
  حركة `prefers-reduced-motion` فعلياً.
- **GitHub/النشر:** نُشرت الأصول إلى Telegram Cloud revision 296 بناءً على
  طلب المالك. لا commit أو GitHub push أو migrations أو تغيير webhook.

## 2026-12-13 — إصلاح تفاعل البلوكات وقائمة النقاط الثلاث

- **التغيير:** استُثني الضغط على حقول تحرير البلوك من مؤقت الضغط المطوّل حتى
  لا يفقد النص تركيزه ولا تظهر قائمة الإجراءات أثناء الكتابة. قائمة أدوات
  البلوك تتبع زر النقاط الثلاث نفسه، تفتح حوله من جهة مناسبة لمساحة الشاشة،
  وتُغلق عند الضغط على الزر نفسه مرة ثانية؛ كما لا يمنع إلغاء نقرة الإصدار
  بعد الضغط المطوّل نقرة زر الأدوات. أزيل تلوين خلفية/حدّ البلوك المحدد،
  وخُفّضت حركة الضغط إلى أثر صغير وهادئ مع تعطيل تحريك سطح البلوك.
- **السبب:** الفيديو أظهر أن محاولة وضع مؤشر الكتابة كانت تُعامل كضغط مطوّل،
  فتُفتح القائمة من أسفل المحرر وتقطع التحرير؛ كما أن تمييز البلوك وحركة
  الارتداد كانا مشتتين.
- **الملفات:** `app/miniapp_static/interactions.js`,
  `app/miniapp_static/block_quick_menu.js`,
  `app/miniapp_static/popup_performance.js`,
  `app/miniapp_static/live_preview.js`, `app/miniapp_static/app.js`,
  `app/miniapp_static/editor_polish.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-block-interactions.test.mjs`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة (21/21) باستخدام
  `node --experimental-vm-modules --test`، وفحص
  `npm.cmd run check:miniapp` (62 أصلاً ثابتاً)، و`node --check` لملفات
  JavaScript المتغيرة، و`git diff --check`. لم يُشغّل المتصفح أو Telegram
  WebView؛ لذلك لا أدّعي تحققاً بصرياً تفاعلياً أو تحققاً على جهاز.
- **GitHub/النشر:** لا commit أو GitHub push أو نشر جديد بعد؛ يلزم طلب/تفويض
  منفصل لنشر هذه التعديلات إلى Telegram Cloud.

## 2026-12-13 — جعل اختيار اقتراح `/` ينشئ البلوك مباشرة

- **التغيير:** اختيار اقتراح بلوك مثل H3 صار ينفّذ الأمر وينشئ البلوك فوراً
  بدلاً من نسخ تلميح `/h3 text` إلى حقل المؤلف وانتظار Enter. بقي تنفيذ
  الأمر المكتوب يدوياً متاحاً، مع حفظ مستوى العنوان المحدد. عند الإنشاء
  يُمسح حقل المؤلف وتُعاد أبعاده قبل تركيز محرر البلوك الجديد.
- **السبب:** جعل اختيار النوع من القائمة يحقق توقع المستخدم: إنشاء بطاقة
  البلوك داخل المحرر ثم الكتابة فيها مباشرة.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor_features.js`,
  `tests/serverless/miniapp-slash-block-selection.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة (8/8)، و
  `npm.cmd run check:miniapp` (62 أصلاً ثابتاً)، و`git diff --check`.
  صفحة المعاينة المحلية كانت غير متاحة، ولم يُختبر التفاعل في Telegram
  WebView.
- **GitHub/النشر:** بعد طلب المالك في 2026-12-13، نُشرت الأصول إلى Telegram
  Cloud بالإصدار 280. أكد `npm.cmd run status` تزامن 70 ملفاً وwebhook
  متزامناً؛ أعادت `/app.js` و`/editor_features.js` وملفات CSS و`/editor`
  HTTP 200، وتأكد وجود إصلاح اختيار الاقتراح في الملف المنشور. لا commit أو
  GitHub push أو migrations أو تغييرات بيانات.

## 2026-12-12 — إصلاح تحرير البلوك وتخطيط رأس المحرر

- **التغيير:** حُوّل حجز مساحة مقبض السحب إلى خاصية منطقية حتى يبتعد النص
  عنه في RTL وLTR. أُخرجت أدوات البلوك من التموضع المطلق المتراكب إلى صف
  منفصل عند تحديد البلوك، مع محاذاتها إلى الطرف المقابل للمقبض. أصبح إدراج
  بلوك نصي يركّز محرره فوراً. وعلى الشاشات الضيقة، صار العنوان والحفظ والحالة
  وأدوات الرأس في صفوف واضحة، مع تمرير أفقي عند الحاجة.
- **السبب:** منع تراكب المقبض وأزرار البلوك مع بداية النص، تسهيل بدء الكتابة
  مباشرة بعد إضافة بلوك، ومعالجة تزاحم عناصر الرأس في لقطة الهاتف.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor_features.css`,
  `app/miniapp_static/editor_polish.css`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح اختبار Mini App المركّز (13/13)، و
  `npm.cmd run check:miniapp` (62 أصلاً ثابتاً)، و`git diff --check`.
  لم تتوفر المعاينة المحلية على المنفذ 4174، ولم يُختبر التفاعل داخل
  Telegram WebView.
- **GitHub/النشر:** لا commit أو push أو نشر جديد؛ تعليمات هذه المهمة تمنع
  `tgcloud push` رغم موافقة المالك على النشر. لم تُنفذ أي تغييرات backend
  أو migrations.

## 2026-12-12 — إنشاء سير عمل خبير تصميم الواجهات

- **التغيير:** أضيف Agent وSkill محليان في VS Code، ونظام تصميم
  `DESIGN.md` وقائمة فحص من 17 بنداً ودليل بحث/تعلم عملي. جُمعت إرشادات
  ستة مصادر عامة بعد مراجعة ملفاتها المناسبة وتراخيصها؛ لم تُنسخ ملفاتها
  ولم تثبّت أدوات أو حزم خارجية. أكدت التعليمات أن اتجاه Mini App يتبع
  المستخدم واللغة ولا يُفرض RTL/LTR، وأن قواعد Open Graph لا تنطبق على
  المسارات الخاصة `noindex`.
- **تحسينات واجهة مرتبطة:** أعيد التكبير باللمس/المتصفح بعد إزالة قيود
  viewport، وأعيد مؤشر تركيز لوحة المفاتيح لحقول المحرر، وأضيف `noindex`
  لصفحة إدارة البوتات. عُدلت ألوان النص الخافت والنص فوق accent وحجم caption
  token لتجاوز نسب التباين النصي المستهدفة؛ بقيت خطوط الحدود الخافتة مخصصة
  للفصل لا لمؤشر التركيز أو الحالة الوحيد.
- **السبب:** جعل قواعد التصميم قابلة للاستدعاء مستقبلاً، ومعالجة عيوب
  وصول مثبتة أثناء فحص الواجهة الحقيقية دون تغيير وظائفها أو اتجاه المستخدم.
- **الملفات:** `AGENTS.md`, `.github/agents/frontend-design.agent.md`,
  `.github/skills/frontend-design/SKILL.md`, `DESIGN.md`,
  `docs/README.md`, `app/miniapp_static/editor.html`,
  `app/miniapp_static/index.html`, `app/miniapp_static/open-in-telegram.html`,
  `app/miniapp_static/managed-bots.html`,
  `app/miniapp_static/editor_polish.css`, `app/miniapp_static/tokens.css`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/docs/SKILL.md`,
  `md_files/docs/design-polish-checklist.md`,
  `md_files/docs/frontend-design-agent.md`, `md_files/log.md`.
- **التحقق:** نجح اختبار Mini App المركّز (11/11)، واختبار اتجاه اللغة
  المختار (1/1؛ الروسية LTR والعربية RTL)، و`npm.cmd run check:miniapp`
  (62 ملفاً)، و`git diff --check`. اجتازت ثلاثة أزواج نص/خلفية قيم
  4.5:1 في اختبار محسوب؛ هذا ليس تدقيق WCAG شاملاً. لم تُلتقط صور أو تُفحص
  واجهة متصفح/Telegram فعلياً؛ لا يوجد preview server محلي جاهز، وتشغيل
  المحرر يعتمد على Telegram `initData`. تبقى مراجعة خطوط الحدود والخطوط
  القديمة الصغيرة، بقية اللغات، والتفاعل المرئي مطلوبة.
- **GitHub/النشر:** نُشرت الأصول الثابتة الستة المتغيرة إلى Telegram Cloud
  عبر `npm.cmd run deploy`؛ الإصدار 279 متزامن و`npm.cmd run status` أكد
  70 ملفاً متزامناً. تحقق HTTP 200 من `/tokens.css` و
  `/editor_polish.css` ومساري `/editor` و`/managed-bots`، وتأكدت قيمة
  token ووسم noindex المنشوران. لا commit أو GitHub push أو نشر Cloudflare
  Pages أو migrations. لم يتغير السلوك المالي ولا حاجة لتعديل Rich Donate.
  عند اختبار مجموعة 22 اختباراً، نجح 21 وأخفق اختبار قديم واحد في
  `miniapp-editor-library.test.mjs` لأنه يتوقع تعيين `pagesBtn.onclick`;
  الفشل معروف وغير متعلق بتغييرات الوصول/التصميم المنشورة.

## 2026-12-12 — تحسين فصل سطح المحرر وإزالة حدود التركيز الداكنة

- **التغيير:** أضيف token سماوي معتمد لخلفية مساحة المحرر فقط. أصبحت منطقة
  الاسم والحالة وشريط التنسيق سطحاً عائماً واحداً، وبطاقة البلوكات سطحاً
  أبيض منفصلاً فوق الخلفية السماوية. صار زر الحفظ بيضوياً وبجوار حالة الحفظ،
  وخُففت حدود البلوك المركّز وأزراره وأزيل الإطار الداكن عن حقول النص.
- **السبب:** معالجة ملاحظات المالك على الإطارات السوداء، وطلب البطاقة
  العائمة والخلفية السماوية، وربط شريط التنسيق باسم الصفحة وحالة الحفظ.
- **تثبيت الوضعين:** صدرت طلبية لاحقة بتثبيت نفس العرض الفاتح في الوضعين
  الفاتح والداكن. عُطّل اختيار Telegram للون الداكن؛ أصبح HTML يثبت
  `data-theme="light"` والتوكنات الداكنة القديمة تطابق التوكنات الفاتحة
  المعتمدة. أُضيفت صفحة عمل محلية داخل المتصفح لتعديل CSS مباشرة ومعاينة
  شاشات متعددة دون مصادقة أو API، مع بقاء هذه الصفحة خارج نطاق النشر.
- **الملفات:** `app/miniapp_static/tokens.css`,
  `app/miniapp_static/editor_polish.css`, `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`,
  `md_files/docs/SKILL.md`, `md_files/docs/cloudflare-pages-miniapp.md`,
  `md_files/log.md`.
- **التحقق:** نجحت اختبارات المحرر المعاد تصميمه والحركة (13/13)، وفحوص
  `git diff --check`. عُرضت معاينة محلية عند 390px فاتحاً و320px داكناً؛
  تحققت هوامش البطاقة، وأهداف أدوات 44px، وعدم التداخل في محاكاة حيز لوحة
  مفاتيح 280px. هذا ليس اختباراً بلوحة Telegram الفعلية. تشغيل ملف
  `miniapp-editor-library.test.mjs` ضمن المجموعة الأوسع كشف اختباراً منفصلاً
  غير ناجح يتوقع `pagesBtn.onclick=loadPages`؛ لم يتغير منطق ذلك الزر في هذه
  المهمة.
- **GitHub/النشر:** نُشرت ملفات Mini App إلى Telegram Cloud عبر
  `npm.cmd run deploy` في 2026-12-12؛ عكس `tgcloud status` أن 70 ملفاً في
  المخرجات متزامنة وأن webhook في sync. رابط النشر
  `https://app8416656269.tgcloud.ai/` والتحقق المباشر أظهر HTTP 200 لملفات
  `tokens.css` و`editor_polish.css` و`editor_polish.js`، وأن HTML المنشور
  يربط إصدارَي 0.2.0. لم يُنشأ commit أو GitHub push ولم تُنفذ migrations.
  لا تغيير في Rich Donate أو السلوك المالي. لم يتاح لي فحصها فعليًا داخل
  Telegram WebView بعد النشر.

- **تثبيت الوضع الثابت والنشر اللاحق:** ثُبت `data-theme="light"` و
  `colorScheme="light"`؛ وتطابق توكنات وضع `dark` نفس قيم الضوء حتى لا
  يتغير المظهر إذا أبلغ Telegram بقيمة داكنة. نُشرت النسخة اللاحقة revision
  275 عبر `npm.cmd run deploy`، وأشارت الفحوص إلى HTTP 200 لملفات المحرر
  والتوكنات والإبداع المرئي، مع روابط cache 0.2.1. لا تمثل هذه الفحوص
  اختبـارًا فعليًا في Telegram WebView. أُتيح محرر معاينة محلي:
  `http://127.0.0.1:4174/editor-preview.html` مع CSS حي واختيارات عرض،
  وهو خارج الواجهة المنشورة ولا يستخدم المصادقة أو API أو بيانات المستخدم.

## 2026-12-12 — استكمال إعادة تصميم واجهة المحرر والتحقق منها

- **التغيير:** استُكملت طبقة التصميم ذات التوكنات، تخطيط المحرر، شريط الأدوات،
  لوحة الأدوات، نمطا الألوان والحركة الهادئة. أزيل تأثير الزجاج من شريط
  الإرسال واستُبدل بخلفية ثابتة، وضُبط عرض زر الإرسال عند أصغر عرض بعد كشف حد
  أقصى موروث كان يمنعه من ملء المساحة.
- **السبب:** تهدئة الخلفية والأسطح، إبقاء أسماء الأدوات الكاملة في اللوحة،
  منع تداخل أخطاء الإرسال مع الإجراء الأساسي، وتحسين اتساق العرض على الشاشات
  الضيقة مع الحفاظ على وظائف المحرر.
- **الملفات:** `app/miniapp_static/editor.html`,
  `app/miniapp_static/tokens.css`,
  `app/miniapp_static/editor_polish.css`,
  `app/miniapp_static/editor_polish.js`,
  `app/miniapp_static/app.js`,
  `app/miniapp_static/text_toolbar_menu.js`,
  `app/miniapp_static/toolbar_sections.js`,
  `tests/serverless/miniapp-redesign.test.mjs`,
  `md_files/log.md`.
- **التحقق:** نجحت اختبارات المحرر والحركة (12/12)، و`node --check` و
  `git diff --check`. عُرضت معاينة محلية عند 320 و390 و1024 و1440px؛ وفي
  محاكاة حيز لوحة مفاتيح 280px بقي زر الإرسال بعرض 209px ولم يتداخل مع تنبيه
  الأخطاء. اجتازت عناصر اللمس المقاسة حد 44px. لا تمثل المحاكاة اختباراً
  بلوحة مفاتيح Telegram فعلية. لم تجتز لوحة الألوان معيار التباين حرفياً:
  نص الأبيض على زر accent الفاتح 2.95:1، والنص muted على panel2 هو 4.22:1،
  وحدود line على الأسطح 1.25:1 فاتحاً و1.31:1 داكناً؛ القيم المحددة في
  `SKILL.md` لا تحقق عتباته المذكورة، ولم تُغيّر الألوان خلافاً للمرجع.
  فحص RTL/LTR والحركة والزجاج محلي جزئي، ولم تُفحص كل اللوحات والخدمات الحية.
- **GitHub/النشر:** `HEAD` و`origin/serverless-cleanup` كانا عند
  `4e6eaa9` قبل هذه الإضافة المحلية؛ لم يُنشأ commit جديد. لم يُتحقق من نشر
  Cloudflare Pages، ولم يُنفذ نشر Telegram أو migration. معاينة المتصفح محلية
  فقط وبجلسة/بيانات API اصطناعية.

## 2026-12-11 — إنهاء جلسة البلوك وحذف الإضافة من المعاينة

- **التغيير:** يحفظ بلوك المحرر المستقل فور اكتمال محتواه، ويمسح حالة الإدخال
  ويغلق الجلسة؛ فتح محرر آخر يستبدل المسودة القديمة غير المكتملة، وتُرفض
  أزرار/رسائل المحرر القديم. أضيف زر حذف إلى معاينة كل نوع إضافة، ويمسح النوع
  المحدد فقط من المجموعة.
- **السبب:** منع بقاء إعداد معلّق بعد إكمال البلوك أو منع فتح التوقيع بسبب محرر
  الرأس، وتمكين حذف الإضافة المعاينة مباشرة.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `auto-complete.test.mjs` و`operational-errors.test.mjs`
  (32/32)، وفحوص `node --check` و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا نشر أو migration أو commit/GitHub push.

## 2026-12-11 — إرسال مطالبة المحرر المستقل إلى الخاص

- **التغيير:** أصبحت مطالبة إدخال بلوكات المحرر المستقل تُرسل إلى محادثة
  المستخدم الخاصة، مع بقاء معرّف قناة الإعداد مستخدماً لحفظ حالة المسودة.
- **السبب:** كان `sendParallelPrompt` يمرر معرّف قناة النشر إلى `sendMessage`،
  لذلك ظهرت مطالبة النص داخل القناة بدلاً من الخاص مع مالك الإعداد.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `auto-complete.test.mjs` و`operational-errors.test.mjs`
  (30/30)، وفحوص `node --check` و`git diff --check`.
- **النشر:** تغيير محلي فقط؛ لم أنفذ `tgcloud push` أو migration أو commit/GitHub push.

## 2026-12-11 — استعادة جلسة بلوك عالقة

- **التغيير:** إذا وصلت ضغطة اختيار جديدة وجلسة المحرر في مرحلة إدخال نص بلا
  معرّف مطالبة، تُستعاد شاشة الاختيار مع حفظ بلوكات المسودة السابقة؛ أما إذا
  كانت هناك مطالبة صالحة فيظهر تنبيه يطلب إكمالها أو إلغاءها بدلاً من
  «اختيار غير صالح».
- **السبب:** فشل إرسال المطالبة السابق ترك `pending_input` في مرحلة البلوك
  المحدد من دون `promptMessageId`، فرفضت الجلسة محاولة الاختيار التالية.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `auto-complete.test.mjs` و`operational-errors.test.mjs`
  (30/30)، وفحصا `node --check` و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا نشر أو migration أو commit/GitHub push.

## 2026-12-11 — إصلاح مطالبة الإدخال في الإكمال التلقائي

- **التغيير:** أزيل `ForceReply` من مطالبة بلوكات الرأس/التوقيع ومطالبة تنسيق
  أزرار المجموعة؛ تطلب الرسالة الآن الرد يدوياً ويظل توجيه الإدخال مرتبطاً
  بمعرّف المطالبة. أضيف تصنيف يشرح رفض Telegram لصيغة `reply_markup` ويحدد
  الإجراء التصحيحي بدلاً من `UNCLASSIFIED_ERROR`.
- **السبب:** واجهة Telegram Serverless `sendMessage` أرجعت
  `inline keyboard expected` عند إرسال مطالبة `ForceReply` أثناء إضافة بلوك
  إلى رأس الإكمال التلقائي.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tgcloud/lib/operational-errors.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `tests/serverless/operational-errors.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `auto-complete.test.mjs` و`operational-errors.test.mjs`
  (29/29)، وفحوص `node --check` و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لم يُنفذ `tgcloud push` أو migration أو
  commit/GitHub push أو نشر Cloudflare.

## 2026-12-11 — التحكم بإطلاق الميزات من لوحة المطور

- **التغيير:** أضيف في `/dev` ← **مختبرو Beta** عرض حالة الميزات وعدد
  المسجلين، وإتاحة الميزة للجميع بعد التأكيد، وصفحات تعرض معرفات المسجلين
  وحالة إشعار كل منهم. حالة الإطلاق تحفظ لكل ميزة في `legacy_states`؛
  التأكيد يفتح الوصول العام ويشغّل أول دفعة إشعارات مباشرة، وتكمل دفعات
  لاحقة عبر نبضات RCB1 الدورية. الإشعارات التي انتهت مهلة lease دون نتيجة
  تنتقل إلى «غير مؤكدة» ولا يعاد إرسالها عميانياً. عُدّل حساب المسجلين إلى
  شرط `sdk/db` المدعوم بدلاً من دالة JavaScript غير صالحة لـ`db.$count`؛
  ويكشف الاختبار الآن هذا الاستخدام الخاطئ.
- **السبب:** تمكين إدارة الإطلاق التجريبي والمسجلين من لوحة المطور بدلاً من
  تعديل الحالة في المصدر، وإصلاح فشل استعلام العد عند فتح اللوحة.
- **الملفات:** `tgcloud/lib/feature-access.js`,
  `tgcloud/lib/developer.js`, `tests/serverless/feature-access.test.mjs`,
  `tests/serverless/developer-panel.test.mjs`,
  `tests/serverless/harness.mjs`, `md_files/docs/developer-panel.md`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات `feature-access.test.mjs` و
  `developer-panel.test.mjs` (40/40)، وفحوص الصياغة و`git diff --check`.
  فشل `npm.cmd test` في 3 اختبارات Mini App تتوقع إصدار cache
  `app.js?v=0.3.118`؛ لا تتعلق بتغيير Beta. حالات الإرسال غير المؤكدة أو
  الفاشلة تظل ظاهرة ولا تعاد عميانياً.
- **المخطط والنشر:** لا جدول أو migration جديد؛ الحالة تستخدم `legacy_states`.
  التغييرات محلية فقط؛ لم يُنفذ نشر Telegram Serverless أو Cloudflare أو
  GitHub push.

## 2026-12-11 — إدخال أزرار مجموعات الإكمال التلقائي بالتنسيق

- **التغيير:** عند اختيار الأزرار، يطلب البوت تنسيق الزر مع دليل الأزرار
  ويربط معالجة الرد بالمطالبة. يعاد طلب الصيغة عند الخطأ، ويمكن إرسال `-`
  لمسح أزرار المجموعة. أزيل مسار اختيار أزرار الصفحات المحفوظة دون حذف
  بيانات الأزرار القديمة. يستثني الدليل زر `USER` الذي يتطلب منتقي حسابات
  غير متاح في هذا التدفق، ويوجه إلى رابط عام بدلاً منه. صار خيار «بلوك من
  المحرر» للرأس والتوقيع يفتح المحرر المستقل، وأزيل زر «محرر مستقل» المنفصل.
- **السبب:** السماح بإنشاء الأزرار بالتنسيق مباشرة وتوجيه الرأس والتوقيع
  إلى محرر المسودة المستقل من خيار البلوك نفسه.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/editor-guide.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test
  tests/serverless/auto-complete.test.mjs` (13/13) واختبار
  `large-button-block.test.mjs` (21/21)، وفحوص `node --check` و
  `git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا migration أو `tgcloud push` أو
  commit/GitHub push.

## 2026-12-11 — استبدال «مرشحات» بـ«فلاتر»

- **التغيير:** توحيد تسمية الفلاتر في واجهة الإكمال التلقائي ووثيقتها.
- **السبب:** اعتماد المصطلح الذي طلبه المالك.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `auto-complete.test.mjs` (12/12)، وفحصا `node --check` و
  `git diff --check`؛ لم تبقَ أي مطابقة لـ«مرشحات» في ملف الواجهة أو وثيقتها.
- **GitHub/النشر:** تغيير محلي فقط؛ لا نشر أو commit/GitHub push.

## 2026-12-11 — تفعيل مجموعة إضافات واحدة لكل قناة

- **التغيير:** تبدأ المجموعات الجديدة معطلة. عند تفعيل مجموعة، تُعطّل بقية
  مجموعات القناة؛ إيقاف المجموعة النشطة يعطّل الإضافات كلها. كما تُطبّع
  قراءة الإعدادات القديمة ذات المجموعات المتعددة النشطة إلى مجموعة واحدة
  لتجنب تطبيق أكثر من مجموعة.
- **السبب:** جعل التفعيل اختياراً صريحاً ومنع تداخل مجموعات الإضافات على
  المنشور نفسه.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `auto-complete.test.mjs` (12/12) وفحصا `node --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا migration أو `tgcloud push` أو
  commit/GitHub push.

## 2026-12-11 — محرر مستقل لإضافات الإكمال التلقائي

- **التغيير:** أضيف محرر مسودات مستقل لرأس الصفحة والتوقيع والوسائط في
  الإكمال التلقائي. يعرض أنواع Rich Message المناسبة، ويحفظ المسودة مؤقتاً في
  `auto_completion_configs.pending_input`، ثم يضيفها عند الحفظ. توجيه الإدخال
  يعتمد على الرد على مطالبة المحرر، فلا يستبدل جلسة المحرر الأساسية ولا
  يلتقط رسائلها العادية. الأزرار بقيت بتدفقها المنفصل.
- **السبب:** كان الاختيار يعتمد على بلوكات موجودة في جلسة المحرر الأساسية
  ولا يتيح إنشاء بلوك جديد أثناء الحفاظ على الجلسة الأساسية.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/auto-complete.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.
- **التحقق:** نجح `auto-complete.test.mjs` (12/12)، وفحوص `node --check` و
  `git diff --check` بعد تحديث التوثيق.
- **المخطط والنشر:** لا جدول أو وحدة runtime جديدة ولا migration. التغيير
  محلي فقط؛ لم يُنفذ `tgcloud push` أو GitHub commit/push أو نشر Cloudflare.

## 2026-12-11 — فتح لوحة الأدوات برسالة مستقلة

- **التغيير:** يرسل `/tool` وزر الترحيب لوحة أدوات جديدة عند وجود جلسة محرر
  قائمة، ويحدّث معرّف رسالة إدارة الجلسة إليها. يحذف زر الترحيب رسالته بعد
  نجاح فتح اللوحة فقط؛ وتبقى إذا كانت الجلسة مفتوحة في محادثة أخرى.
- **السبب:** كانت الجلسة قد تشير إلى رسالة الترحيب نفسها؛ كان الزر يعدّلها إلى
  الأدوات ثم يحذفها، كما أن `/tool` قد يعدّل رسالة قديمة أو محذوفة.
- **الملفات:** `tgcloud/lib/editor-block-flow.js`,
  `tgcloud/lib/welcome.js`, `tgcloud/handlers/message.js`,
  `tests/serverless/welcome-tools.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة (22/22)، وفحوص `node --check` و
  `git diff --check`.
- **النشر:** نُشرت الوحدات الثلاث إلى Telegram Serverless؛ أكد `tgcloud status`
  المراجعة 264 ومجلد النشر النظيف. لا migration؛ لم يتغير نشر Mini App.
- **GitHub:** لا commit أو push.

## 2026-12-08 — روابط مباشرة للأدوات والقنوات ونبذة البوت

- **التغيير:** أضيف دعم روابط Telegram `?start=tool`, `?start=channels`,
  و`?start=about` لفتح الأقسام مباشرة في المحادثة الخاصة. رابط «حول البوت»
  يرسل النبذة مع زر الرجوع، مع بديل نصي عند تعذر الرسالة الغنية.
- **السبب:** طلب روابط مباشرة تفتح الأدوات الإضافية وأدوات القنوات وحول البوت.
- **الملفات:** `tgcloud/handlers/message.js`,
  `tests/serverless/welcome-tools.test.mjs`,
  `md_files/docs/developer-panel.md`, `md_files/log.md`.
- **التحقق:** نجح اختبار `welcome-tools.test.mjs` (7/7)، وفحص
  `node --check` و`git diff --check`.
- **النشر:** نُشر `tgcloud/handlers/message.js` بنجاح إلى Telegram Serverless؛
  أظهر `tgcloud status` المراجعة 262 واللقطة نظيفة. لا migration مطلوب؛ لا
  commit أو GitHub push أو نشر Cloudflare.

## 2026-12-08 — نشر تعديلات الترحيب والأدوات إلى Telegram Serverless

- **النشر:** توقفت المحاولة الأولى بأمان بسبب تقدم الخادم إلى المراجعة 260؛
  جُلبت اللقطة الأحدث ورُوجع الفرق، ثم نجح `tgcloud push` للوحدات الأربع:
  `editor-block-flow.js`, `editor-block-ui.js`, `editor-premium-emoji.js`,
  `welcome.js`. أظهر `tgcloud status` بعد النشر المراجعة 261، وتزامن webhook
  وملفات Mini App الثابتة (67 ملفاً). ظلت تعديلات Git المحلية غير ملتزمة.
- **المخطط:** أكد `tgcloud migrate --dry-run` قبل تحديث اللقطة وبعده أن قاعدة
  البيانات متزامنة ولا توجد تغييرات مخطط؛ لذلك لم يُنفذ migration.
- **التحقق:** نجحت الاختبارات المرتبطة (83/83)، وفحوص `check:plans` و
  `check:miniapp` و`node --check` و`git diff --check`. نجح 557 من 560 في
  `npm test`؛ الإخفاقات الثلاثة في `channel-post-edit-import.test.mjs`
  بسبب توقع نسخة قديمة من `app.js` (`0.3.118`) لا تطابق الأصل الحالي.
- **GitHub/الخدمات الأخرى:** نُشر Telegram Serverless فقط؛ لا commit أو GitHub
  push أو نشر Cloudflare.

## 2026-12-08 — أيقونة المعلومات وإظهار إدارة الأزرار حسب السياق

- **التغيير:** استُبدل نص زر «حول البوت» في لوحة الترحيب بـ«ℹ️». صار زر
  «إدارة الأزرار» يظهر فقط عند فتح الأدوات من لوحة محرر تحتوي بلوكاً واحداً
  على الأقل؛ لا يظهر من رسالة الترحيب أو `/tool` حتى لو كانت هناك بلوكات.
  حُفظ سياق المحرر عند الرجوع من تدفق إيموجي بريميوم.
- **التحقق:** نجحت الاختبارات المركزة (40/40)، وفحوص `node --check` و
  `git diff --check`.
- **الملفات:** `tgcloud/lib/welcome.js`, `tgcloud/lib/editor-block-ui.js`,
  `tgcloud/lib/editor-block-flow.js`, `tgcloud/lib/editor-premium-emoji.js`,
  اختبارات الأدوات/الترحيب/إيموجي بريميوم، `md_files/docs/developer-panel.md`,
  `md_files/log.md`.
- **GitHub/النشر:** تغييرات محلية فقط؛ بلا commit أو push أو نشر.

## 2026-12-08 — ترتيب زر الأدوات في رسالة الترحيب

- **التغيير:** أزيل زر «الميزات» من لوحة الترحيب (ويبقى الوصول لقائمة الميزات
  عبر `/features`)؛ أصبح زر «أدوات إضافية» الأحمر قبل بلوك الفاصل، مع إبقاء
  إشعار الموافقة بعد الفاصل.
- **التحقق:** نجح اختبار `welcome-tools.test.mjs` وفحوص الصياغة و
  `git diff --check`.
- **الملفات:** `tgcloud/lib/welcome.js`,
  `tests/serverless/welcome-tools.test.mjs`, `md_files/log.md`.
- **GitHub/النشر:** تغيير محلي فقط؛ لا commit أو push أو نشر.

## 2026-12-08 — أوامر الأدوات وإخفاء إيموجي بريميوم

- **التغيير:** أضيف `/tool` لفتح أدوات المحرر و`/channels` لفتح قائمة أدوات
  القنوات، مع أوصاف مترجمة في قائمة Telegram. زر الترحيب «🛠 أدوات إضافية»
  صار بلوك أزرار Rich أحمر فوق إشعار الموافقة، وله زر inline احتياطي عند فشل
  Rich Message. فتح الأدوات يعيد استخدام جلسة المحرر الخاصة فقط، ولا يستبدل
  جلسة نشطة في محادثة أخرى.
- أصبح مدخل إيموجي بريميوم مخفياً ومعطلاً افتراضياً؛ callbacks والإدخال
  المتبقي من شاشة قديمة يُرفضان، وتعود الجلسة إلى أدوات المحرر. أضيف مفتاح
  تفعيل/تعطيل دائم في `/dev` ← **الأدوات** باستخدام `legacyStates` الموجود،
  من دون حذف محتوى أو بيانات سابقة.
- **التحقق:** نجحت الاختبارات المركزة (81/81)، وفحوص `node --check` للملفات
  المعدلة و`git diff --check`. نجح 554 من 557 في `npm test`؛ الاختبارات
  الثلاثة الباقية في `channel-post-edit-import.test.mjs` تتوقع
  `app.js?v=0.3.118` ولا تطابق أصل Mini App الحالي؛ لا تخص هذه التغييرات.
  عدد وحدات Telegram Serverless بقي 100/100. لا تثبت الاختبارات مزامنة قائمة
  الأوامر الحية أو قبول Telegram لزر Rich في الإنتاج.
- **الملفات:** `tgcloud/handlers/message.js`, `tgcloud/lib/auto-complete.js`,
  `tgcloud/lib/bot-profile.js`, `tgcloud/lib/developer.js`,
  `tgcloud/lib/editor-block-flow.js`, `tgcloud/lib/editor-block-ui.js`,
  `tgcloud/lib/editor-premium-emoji.js`, `tgcloud/lib/welcome.js`,
  اختبارات الأدوات/الملف الشخصي/لوحة المطور/الإيموجي،
  `md_files/docs/developer-panel.md`, `md_files/log.md`.
- **GitHub/النشر/الترحيل:** تغييرات محلية فقط، بلا commit أو push أو نشر.
  تخزين مفتاح الإيموجي يستخدم جدول `legacyStates` الموجود ولا يحتاج migration؛
  تغييرات مخطط مجموعات الإكمال التلقائي السابقة ما زالت تتطلب migration قبل
  استخدامها حياً. لا تغيير اشتراك أو دفع.

## 2026-12-08 — مجموعات الإكمال التلقائي واختيار بلوك واحد

- **التغيير:** زر «الإكمال التلقائي» في «الأدوات الإضافية ← للقنوات» أصبح
  بلا إيموجي أو لاحقة «التوقيع»، ويفتح اختيار القناة مباشرة للمختبر. أزيل
  مفتاح الحالة من قائمة القناة؛ تفعيل المجموعة/إيقافها (🔌 مع ✅/❌) موجود
  في شاشة المجموعة فقط، وإنشاء المجموعة يفتح شاشة إعدادها مباشرة.
- لم يعد الإعداد ينسخ صفحة كاملة: يختار المستخدم صفحة محفوظة كمصدر ثم بلوكاً
  واحداً للرأس أو التوقيع أو الوسائط. أضيف تخصيص النص العادي وبلوكات جلسة
  المحرر الحالية مع إبقاء محتواها دون تغيير؛ هذا لا ينشئ جلسة محرر ثانية.
  تعرض قائمة الإضافات ملخصاً للحالة والمحتوى، وأزرار معاينة بجانب أزرار
  التخصيص، وتعرض الصفحات المحفوظة بصفوف ثنائية مرتبة. رُبط إدخال أسماء
  المجموعات والملصقات والإيموجي والكلمات/الأمر بمعالج الرسائل الخاصة.
- رُبط تطبيق المجموعات بالنشر النصي: المرشحات، ترتيب الرأس/التوقيع، الأزرار،
  وسائط rich-message داخل المنشور نفسه، الملصق الفاصل مع حالة تمنع إعادة
  الإرسال العمياء، وأزرار التفاعل ذات العدّاد/الإلغاء الذري. المنشورات التي
  تحتوي أصلاً على وسائط تُتخطى؛ لا يوجد تحقق حي من تعديل منشور وسائط.
- **التحقق:** نجحت اختبارات `auto-complete` و`feature-access` (16/16)، وفحوص
  `node --check` للملفات المعدلة و`git diff --check`. الاختبارات محاكاة محلية،
  لا تثبت قبول Telegram الحي لبلوكات الوسائط أو نتائج التزامن/السعة.
- **غير مكتمل حسب توضيح المالك:** خيار «بلوك من المحرر» يقرأ جلسة المحرر
  الحالية فقط. لا توجد جلسة مستقلة ثانية؛ يلزم دعم جلسات متعددة وتوجيه
  callbacks ومدخلات الرسائل لكل جلسة مع الحفاظ على الجلسة العادية.
- **الملفات:** `tgcloud/lib/auto-complete.js`, `tgcloud/handlers/message.js`,
  `tgcloud/schema.js`, `tests/serverless/auto-complete.test.mjs`,
  `tests/serverless/feature-access.test.mjs`, `tests/serverless/harness.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/docs/serverless.md`,
  `docs/README.md`, `md_files/log.md`.
- **GitHub/النشر/الترحيل:** تغييرات محلية فقط؛ لا commit أو push. لم يُنفذ
  migration أو `tgcloud push` أو نشر Cloudflare. تغييرات المخطط تتطلب مراجعة
  migration قبل النشر. لا تغيير اشتراك/دفع، ولا يلزم تعديل Rich Donate.

## 2026-12-07 — تنسيق عنوان شاشة الإكمال التلقائي

- **التغيير:** أصبح عنوان شاشة التفاصيل يبدأ بإيموجي ✨، يليه اسم القسم،
  ثم الشرح والحالة، ثم أزرار التسجيل/التخصيص والرجوع.
- **التحقق:** نجحت اختبارات الوصول المبكر والإكمال التلقائي (9/9)، وفحوص
  الصياغة و`git diff --check`.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tests/serverless/feature-access.test.mjs`, `md_files/log.md`.
- **النشر:** محلي فقط.

## 2026-12-07 — إبقاء إعداد الإكمال التلقائي في المحادثة الخاصة

- **الخلل:** شاشة إعداد القناة استخدمت `chat_id` الخاص بالقناة لإرسال/تعديل
  رسالة الإعداد، فأمكن أن تظهر في القناة بدلاً من المحادثة الخاصة.
- **الإصلاح:** فصلت وجهة عرض القائمة (رسالة Callback الخاصة) عن معرّف القناة
  المستهدف للإعداد. تدفق «الأدوات الإضافية ← للقنوات» الآن يعدّل الرسالة ليعرض
  زر «الإكمال التلقائي» والرجوع، ثم يعدّل الرسالة نفسها لعرض الشرح والتسجيل أو
  التخصيص. رُفضت callbacks الإعداد خارج المحادثة الخاصة.
- **التحقق:** نجحت الاختبارات المركزة (10/10) وفحوص الصياغة و`git diff --check`.
- **الملفات:** `tgcloud/lib/auto-complete.js`,
  `tgcloud/lib/feature-access.js`, `tgcloud/handlers/callback_query.js`,
  اختبارات الإكمال التلقائي/الوصول، و`md_files/docs/auto-completion.md`.
- **النشر:** تغييرات محلية فقط؛ لم يُنفذ نشر أو migration.

## 2026-12-07 — ربط زر «للقنوات» بمسار Beta والوصول المبكر

- **التغيير:** لم أضف زراً مكرراً في «الأدوات الإضافية». زر **للقنوات**
  الموجود هناك يفتح الآن تفاصيل الإكمال التلقائي للمستخدم العادي، مع «قريباً»
  والتسجيل للوصول المبكر؛ ويفتح إعداد الميزة للمختبر. أصلحت أيضاً نص الحالة
  الذي كان يعرض Beta على أنه متاح للجميع.
- **التحقق:** نجحت الاختبارات المركزة (43/43) بما فيها مسارا المستخدم العادي
  ومختبر Beta. لم يُنفذ نشر.
- **الملفات:** `tgcloud/lib/feature-access.js`,
  `tgcloud/handlers/callback_query.js`,
  `tests/serverless/feature-access.test.mjs`,
  `md_files/docs/auto-completion.md`, `md_files/log.md`.

## 2026-12-07 — وضع Beta وقائمة الميزات وتوقيع القناة (المرحلة الأولى)

- **التغيير:** أضيفت قائمة ميزات للمستخدمين، تسجيل وصول مبكر وإشعار عند الإطلاق،
  وإدارة عضوية مختبري Beta من `/dev` دون منح لوحة المطور لأعضاء Beta. أضيف
  توقيع واحد لكل قناة من بلوكات صفحة محفوظة، مع تطبيقه على منشورات القناة
  النصية/الغنية ومسار النشر من المحرر. الميزة `beta` حالياً في سجل الكود.
- **النطاق المؤجل:** لا توجد بعد مجموعات توقيع متعددة أو فلاتر الكلمات/الأمر/
  الوسائط، ولا إضافات الوسائط والتفاعلات أو استبدال الكلمات. وثّق النطاق
  والقيود في `md_files/docs/auto-completion.md` ودليل اللوحة.
- **التحقق:** نجحت الاختبارات المركزة (41/41) وفحوص `node --check` للملفات
  التشغيلية. نجح 537 من 540 اختباراً في `npm.cmd test`؛ الثلاثة المتبقية في
  `channel-post-edit-import.test.mjs` تتوقع `app.js?v=0.3.118` بينما HTML
  الحالي لا يطابق هذا الإصدار. نجح `git diff --check`.
- **الملفات:** `tgcloud/schema.js`, وحدات ومعالجات الميزات والنشر والقناة،
  `workers/schedule-reminders/worker.js`, اختبارات Beta والتوقيع واللوحة،
  `docs/README.md`, `md_files/docs/serverless.md`,
  `md_files/docs/developer-panel.md`, `md_files/docs/auto-completion.md`.
- **النشر/الترحيل/GitHub:** لم يُنفذ `tgcloud migrate` أو `tgcloud push` أو نشر
  Cloudflare أو GitHub push. يلزم migration للجداول الجديدة قبل استخدام
  التغييرات الحية. العدد الحالي لوحدات Telegram Serverless هو 100/100؛ لا
  تضف وحدة تشغيلية أخرى قبل الدمج أو خفض العدد. لا تغيير مطلوب في
  Rich Donate/Billing لهذه المرحلة.

## 2026-12-05 — إضافة الصفحات وترتيب قائمة أوامر Telegram

- **التغيير:** رتبت قائمة الأوامر المنسدلة لتصبح `/start` ثم `/pages` ثم
  `/editor` ثم `/sup`. أضيف وصف محلي للأمرين الجديدين في اللغات المدعومة،
  وأزيل `/draft` من القائمة فقط؛ يبقى مساره موجوداً للاستخدام المباشر.
- ضُمّ الأمر النهائي بعد الترتيب والأوصاف إلى بصمة مزامنة البروفايلات، كي
  تعيد المزامنة تطبيق القائمة عند تغير تعريفها بدلاً من تجاهل التغيير.
- **التحقق:** نجح `bot-profile.test.mjs` (1/1) بفحص الترتيب والأوصاف العربية
  والإنجليزية وسلوك تخطي المزامنة عند عدم وجود تغييرات.
- **الملفات:** `tgcloud/lib/bot-profile.js`,
  `tests/serverless/bot-profile.test.mjs`, `md_files/log.md`.
- **النشر/تحديث Telegram:** نُشرت `tgcloud/lib/bot-profile.js` بنجاح عبر
  `npm.cmd run deploy`. تحديث القائمة الحية يتطلب تشغيل «مزامنة اللغات» من
  `/dev` ← الأدوات. لم يُنفذ migration أو GitHub push أو تغيير Rich Donate/Billing.

## 2026-12-05 — منع إجابة Callback وهمي عند إضافة مساهم

- **الخلل:** بعد حفظ مساهم من رسالة المطور، كانت `showContributorPanel` تُستدعى
  بكائن Callback اصطناعي يحمل `id`، فاستدعت `answerCallbackQuery` بمعرّف غير
  صالح؛ هذا أنتج خطأ `CALLBACK_EXPIRED`.
- **الإصلاح:** استدعاء عرض لوحة المساهمين بعد الإدخال أصبح يمرر بيانات الرسالة
  فقط من دون معرّف Callback، وأصبح رقم الرسالة اختيارياً في العرض.
- **الاختبارات:** أضيف اختبار سلوكي يحفظ مساهمًا ثم يتحقق من تحديث اللوحة وعدم
  استدعاء `answerCallbackQuery` مجدداً. نجحت اختبارات `developer-panel.test.mjs`
  كاملة (28/28).
- **الملفات:** `tgcloud/lib/developer.js`،
  `tests/serverless/developer-panel.test.mjs`، `md_files/log.md`.
- **GitHub/النشر:** نُشرت `tgcloud/lib/developer.js` بنجاح عبر
  `npm.cmd run deploy` في 2026-12-05. لا commit أو GitHub push؛ لا migration
  ولا تغيير Rich Donate/Billing.

## 2026-12-03 — إعادة تنسيق المحرر وإصلاح شريط الإرسال

- **التغيير:** أزيلت الطبقات الزائدة المتراكمة في شريط الأدوات والحاوية السفلية،
  صغّرت أدوات المحرر إلى بطاقات 44px، وحددت المسافات والحواف والظلال، وألغيت
  ظلال حقل المرساة والبلوكات الزائدة. ثُبّت زر الإرسال داخل حوض الإجراءات
  كزر مركزي عريض بدل تثبيته مطلقًا فوق الحوض، ويبقى تنبيه مشاكل النشر فوق الحوض
  من دون التداخل معه.
- أضيفت طبقة قابلية قراءة متقدمة للأجهزة والشاشات المختلفة: خطوط أدوات قابلة
  للتدرج، تباين أعلى للنصوص والحقول، منع القص المفاجئ بالكلمات الطويلة،
  واختصارات عرض مخصصة للشاشات حتى 360px و320px.
- أصلح حصر النص في الحوض السفلي: زاد نص تنبيه مشاكل النشر إلى سطر كامل واضح،
  وأصبحت الأزرار الجانبية أيقونات فقط حتى لا تتنافس مساحتها مع النص.
- عكس القرار السابق الخاطئ بإخفاء نص الأزرار الجانبية: أعيدت تسمية الإلغاء
  واتجاه النص أسفل الأيقونات في شبكة ثابتة، وأظهر زر الإرسال بعرض مرن ونص واضح.
- أضيفت قاعدة أخيرة وحيدة للحوض السفلي في الإصدار 0.3.46: زر الإلغاء والحث
  واتجاه النص يبقون مرئيين كعناصر flex عادية، وزر الإرسال لم يعد position:absolute،
  ولا يعتمد على شبكات أو حركات سابقة مخفية.
- أصلح زر أخطاء النشر في الإصدار 0.3.47: جعله شريط حالة منفصلًا بعرض مناسب،
  نصًا ظاهرًا قابلاً للتفافه، وتطبيق aria-label/title وربط النقر بقائمة الأخطاء.
  أضيفت حماية JS للبيئات ذات DOM الجزئي ونُفذت اختبارات حالة النشر.
- **السبب:** معالجة الفوضى والتباعد غير المتناسق والألوان السيئة والحجم الكبير،
  وإصلاح زر الإرسال المكسور الذي كان يخرج بصريًا عن شريط الإجراءات في الهاتف.
- **الملفات:** `app/miniapp_static/telegram_compact_layout.css`،
  `app/miniapp_static/editor.html`، اختبارات
  `tests/serverless/miniapp-editor-library.test.mjs` و
  `tests/serverless/miniapp-redesign.test.mjs`، و`md_files/log.md`.
- **التحقق الفعلي:** نجح `npm.cmd run check:miniapp`، نجحت اختبارات
  `miniapp-redesign.test.mjs` و`miniapp-editor-library.test.mjs` (16/16)،
  ونجح `git diff --check`.
- **GitHub/النشر:** نُفذ نشر Telegram Serverless باذن المالك عبر
  `npm.cmd run deploy`؛ رُفع الإصدار `0.3.47` للـCSS و`app.js` الإصدار
  `0.3.119` بحجم إجمالي 169.8 KB. تحقق HTTPS من وجود شريط أخطاء النشر،
  وpointer-events والنقر والمنطق ARIA في النسخة المنشورة، ومن روابط
  الإصدارين في HTML. لم يُنفذ commit أو GitHub push.
  لم يُنفذ commit أو GitHub push.
  لا Rich Donate/Billing change ولا migration أو schema change.

## 2026-12-02 — صف واحد للأدوات وشريط إجراءات زجاجي

- **التغيير:** حُوّل شريط الأدوات إلى صف واحد وأزيلت منه أدوات إنشاء الصفحة
  والقائمة والجدول والصورة؛ بقيت هذه الوظائف ضمن قائمة البلوكات المصنفة
  (قائمة/جدول/مرفقات). ضُبط زر «بلوكات أخرى» ليفتح الفهرس المصنف ويعرض اسمه
  كاملاً. أصبح الشريط السفلي كبسولة شبه شفافة بضبابية خفيفة وحواف مستديرة،
  مع إرسال بارز في الوسط وتنبيه تحقق منفصل فوقه لتجنب التداخل.
- **السبب:** استجابة لملاحظات المالك على تزاحم صفّي الأدوات وقص النص، ومرجع
  بصري لشريط سفلي بزجاج سائل هادئ.
- **الملفات:** `app/miniapp_static/telegram_compact_layout.css`,
  `app/miniapp_static/editor.html`, `app/miniapp_static/app.js`,
  `app/miniapp_static/toolbar_sections.js`, اختبارات Mini App، وهذه الوثيقة.
- **التحقق الفعلي:** نجح `npm.cmd run test:ci` (528/528)، وفحص 60 أصل Mini
  App، و`git diff --check`. عُرضت معاينة محلية مع mock لمصادقة Telegram على
  عرضي 360 و400px؛ صف واحد، بلا تمرير أفقي، وضبابية `blur(16px)`، والنص
  الكامل لزر الفهرس ظاهر. المعاينة ليست اختبار Telegram WebView.
- **GitHub/النشر:** لم يُنشأ commit أو push. بُنيت أصول Mini App، لكن
  `npm.cmd run deploy` لم يصل إلى `https://cloud.telegram.org`؛ لذلك لم يكتمل
  النشر في المحاولتين ولم أتحقق من نسخة حية؛ أكد فحص الاتصال انتهاء مهلة
  HTTPS. لم تتغير schema ولم تُنفذ migration.

## 2026-12-02 — إظهار زر الحفظ في واجهة التصميم الجديدة

- **التغيير:** أُبقيت ترويسة المحرر ظاهرة عند تفعيل التصميم الجديد حتى يظهر
  زر الحفظ وهو معطّل عندما لا توجد تعديلات، ويُفعّل بعد التعديل. أضيف اختبار
  يمنع إخفاء الترويسة مجدداً.
- **السبب:** نمط الواجهة المدمجة كان يخفي الترويسة افتراضياً ويعيدها فقط عند
  وجود تغييرات غير محفوظة؛ تنسيق زر الحفظ وحده لم يكن كافياً لإظهاره قبلها.
- **الملفات:** `app/miniapp_static/telegram_compact_layout.css`،
  `tests/serverless/miniapp-redesign.test.mjs`، `md_files/log.md`.
- **الاختبارات الفعلية:** نجحت اختبارات Mini App المركزة (15/15)،
  `npm.cmd run check:miniapp` (60 أصلاً) و`git diff --check`.
- **GitHub/النشر:** إصلاح محلي في worktree؛ لم أعمل commit أو push أو
  `tgcloud push`. التعديلات السابقة التي يُراد ظهورها في البوت غير منشورة:
  واجهة Mini App تُنشر إلى Telegram Cloud بشكل منفصل، ونشر Cloudflare لا
  يحدّث واجهة التطبيق. لم أغيّر بيانات أو مخطط الإنتاج.

## 2026-12-02 — تعميم تصميم Mini App وإعداد المراسي في المصدر

- **التغيير:** أزيل شرط المطوّر ومعامل `startapp` من تفعيل التصميم؛ يصبح
  محرر التصميم الجديد هو الافتراضي لكل مستخدم بعد نجاح مصادقة Serverless
  `/me`. زر الحفظ ظاهر دائمًا ومعطّل عند عدم وجود تغييرات. يمكن لجميع
  المستخدمين إضافة/تعديل اسم المرساة وهدفها، وتوليد اسم داخلي فريد، وترتيبها
  قبل الهدف، وتجديد الاسم الداخلي إذا كان مكرراً، وربط النص بها من أداة الرابط.
  يمنع حذف هدف ما دامت مرساة مرتبطة به. رابط التطبيق العادي قابل للمشاركة؛
  `/app` يبقى اختصار المطوّر لإرساله، وليس رابط معاينة.
- **السبب:** اعتماد التصميم للمستخدمين بدل حصره في معاينة المطوّر، مع إبقاء
  صلاحيات الملكية والحفظ والإرسال والتحقق من revision خاضعة للخادم.
- **الملفات:** `tgcloud/lib/miniapp.js`، أصول Mini App في
  `app/miniapp_static/`، اختبارات Mini App،
  `md_files/docs/cloudflare-pages-miniapp.md`، و`md_files/log.md`.
- **الاختبارات الفعلية:** نجحت `npm.cmd run test:ci` (527/527)، بما فيها
  `check:miniapp` (60 أصلاً) وفحوص الخطط والصياغة. نجحت الاختبارات المركزة
  للتصميم والمراسي (4/4) و`git diff --check`. صححت توقعات إصدارات الأصول في
  اختبارات الاستيراد، وأضفت حالة الاسم الداخلي المكرر ثم نجحت المجموعة كاملة.
  عدد وحدات Serverless الحالي 98/100.
- **GitHub/النشر/الترحيل:** لم أنفذ `tgcloud push` أو migration. آخر
  `HEAD`/`origin/serverless-cleanup` هو `3cfe150` ويضم تنفيذ المعاينة السابق؛
  تغييرات التعميم الحالية في worktree ولم تُنشر. رابط `t.me` العام أعاد HTTP
  200 لكنه صفحة Telegram وليس إثباتاً لنسخة الأصول المنشورة؛ أداة `tgcloud`
  غير متاحة في بيئة العمل، لذلك لم أتحقق من النشر الحي. لا تغيير أو حاجة
  لتعديل `ihhaiq/richDonate`.

## 2026-12-02 — إتاحة نافذة أطول لقياسات Mini App

- **التغيير:** أتاح GET المطور لقياسات الأداء تحديد `window_minutes` بين
  دقيقة واحدة و14 يوماً، مع بقاء 60 دقيقة افتراضياً ورفض القيم غير الصحيحة
  قبل استعلام D1. أضيفت اختبارات للمصادقة وحدود النافذة وفترة الاستعلام.
- **السبب:** تسهيل قراءة خط أساس تاريخي من القياسات الموجودة دون إضافة جدول
  أو كتابة لكل طلب إلى قاعدة Telegram Serverless.
- **الملفات:** `functions/miniapp/api/performance.js`,
  `tests/serverless/miniapp-performance-api.test.mjs`,
  `md_files/docs/cloudflare-pages-miniapp.md`,
  `md_files/docs/miniapp-serverless-cloudflare-dependencies.md`,
  `md_files/log.md`.
- **الاختبارات الفعلية:** نجحت الاختبارات المركزة (4/4)، ثم
  `npm.cmd run test:ci` (523/523)، مع فحص كتالوج الخطط وفحص Mini App
  (60 أصلاً). نجحت فحوص الصياغة و`git diff --check`.
- **حدود القياس:** المقاييس هي مدد يرسلها العميل لعمليات الواجهة المسجلة،
  وليست قياساً للتزامن أو لكل طلب Serverless أو ضماناً لسعة الإنتاج. لا
  استعلام مباشر لبيانات الإنتاج في هذه الخطوة.
- **النشر/الترحيل:** محلي فقط؛ لا commit أو push أو نشر Telegram/Cloudflare
  ولا ترحيل مخطط. لا حاجة إلى تغيير `ihhaiq/richDonate`.
- **النشر/الترحيل:** تغيير محلي؛ لا migration أو commit أو push أو نشر.

## 2026-12-02 — حجز سعة للكتابات في حماية Mini App

- **التغيير:** أبقيت السقف العام لطلبات Mini App عند 120 لكل 10 ثوانٍ،
  وحددت سقف الطلبات غير ذات الأولوية بـ100 في النافذة نفسها، ما يترك حتى
  20 موضعًا ضمن السقف الكلي لإنشاء الصفحات وحفظها وحذفها ونشرها. بقيت
  حدود كل action للمستخدم كما هي. تستمر الحماية بالرفض الواضح عند الامتلاء؛ لم يُنفذ طابور
  عمليات دائم.
- **السبب:** منع كثرة طلبات القراءة من استهلاك كامل الميزانية العامة قبل
  عمليات الكتابة والنشر، دون رفع الحد الكلي أو تجاوز حدود المنصة التي زود
  بها المالك.
- **الملفات:** `tgcloud/lib/request-guard.js`،
  `tests/serverless/request-guard.test.mjs`،
  `md_files/docs/serverless.md`، `md_files/log.md`.
- **الاختبارات الفعلية:** نجحت الاختبارات المركزة الجديدة (6/6)، ثم
  `npm.cmd run test:ci` (520/520)، مع فحص كتالوج الخطط وفحص Mini App (60
  أصلاً). نجحت فحوص الصياغة و`git diff --check`. بقي عدد وحدات Telegram
  Serverless عند 98/100.
- **حدود التحقق:** اختبارات الحدود تثبت سلوك نافذة الكود والتنافس داخل
  المحاكاة، ولا تثبت معدل خدمة حياً أو ضمان وصول كل الكتابات. حدود Serverless
  SQL التي قدمها المالك وثّقت منفصلة عن حدود RPS؛ لا توجد بعد قياسات ذروة أو
  اختبارات ضغط/soak أو SLA.
- **النشر/الترحيل:** تغيير محلي فقط؛ لا commit أو push أو نشر Telegram/
  Cloudflare ولا ترحيل مخطط. يظل الجسر RCB1 على حدوده السابقة.

## 2026-12-02 — تقوية إسناد الحملات وتخفيف تقريرها

- **التغيير:** وحّدت مصادر الحملات وتسمياتها وأزرارها في إعداد واحد، وقيّدت
  معرّف المستخدم والتحقق من المصدر. أصبح تسجيل أول دخول وأول نشر شرطياً
  وذرّياً عند التزامن، مع إبقاء رسالة الحملة متاحة إذا تعطل تسجيل الإسناد.
  يجمع تقرير المطور الأعداد داخل SQL بدلاً من تحميل كل سجلات الإسناد إلى
  JavaScript، ولا يعرض التقرير إلا للمطور الموثوق.
- **السبب:** منع استبدال إسناد المستخدم أو احتساب أول نشر أكثر من مرة بسبب
  طلبات متزامنة، وتقليل الصفوف المنقولة والذاكرة المستهلكة في التقرير.
- **الملفات:** `tgcloud/lib/marketing-campaign.js`،
  `tests/serverless/marketing-campaign.test.mjs`،
  `tests/serverless/harness.mjs`، `md_files/log.md`.
- **الاختبارات الفعلية:** نجحت الاختبارات المركزة الجديدة (4/4)، ثم
  `npm.cmd run test:ci` (514/514)، بما فيه فحص كتالوج الخطط وفحص أصول Mini App
  (60 أصلاً). نجحت فحوص الصياغة و`git diff --check`. راجعت وثائق SDK المحلية
  وتأكدت من توفر `isNull` ضمن `sdk/db`. عدد وحدات Telegram Serverless هو 98/100.
- **حدود التحقق:** لم تُجرَ اختبارات حمل/ضغط أو soak؛ تجميع SQL يقلل الصفوف
  المنقولة لكنه لا يثبت زمن مسح الجدول أو سعة الإنتاج. جدول الإسناد يحتفظ
  بمعرّف المستخدم ومصدره وتوقيته ولا يعرّف انتهاءً تلقائياً؛ لم أضف حذفاً
  أو تقليصاً للسجل بلا سياسة احتفاظ وموافقة منفصلة.
- **Rich Donate/GitHub/النشر:** لا تغيير دفع أو عقد تكامل، ولا حاجة إلى تعديل
  `ihhaiq/richDonate`. التغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/
  Cloudflare ولا ترحيل مخطط.

## 2026-12-02 — إصلاح إخفاقات CI الستة وإضافة اختبارات منع التكرار

- **التغيير:** اكتمل عرض اسم الخطة `Golden Ticket` في إحصائيات المطور من دون
  تغيير للاستحقاقات أو الفوترة. صار معالج الرسائل يوجه صيغة رابط النقل
  المولّدة `/tp<code>`، مع دعم الصيغ ذات المسافة و`/takepages` واسم البوت؛
  ويستخدم التحليل نفسه قبل معاينة النقل. أضيف صنف CSS المفقود لزر كتالوج
  البلوكات، وصُححت توقعات Mini App التي أصبحت قديمة بعد إضافة الاقتباس القابل
  للطي وتوسعة API وأرقام الأصول.
- **الاختبارات الجديدة/المحدّثة:** أضيفت تغطية منفصلة لتسمية Golden Ticket،
  وتوجيه صيغ أمر النقل الأربع والتحقق من حالة التأكيد، وربط صنف الزر بنمطه،
  وتمرير سياق Details عند اختيار تنسيق متداخل، وثبات API الأساسي مع الإضافات،
  وترتيب تحميل أداة النص قبل مستهلكها. عُدّل اختبار الكتالوج ليشمل الأنواع
  الثلاثة والعشرين، واختبار إصدار أصل النص إلى الإصدار الحالي.
- **التحقق الفعلي:** نجحت الاختبارات المركزة الستة (42/42)، ثم نجح
  `npm.cmd run test:ci` بالكامل (510/510)، بما فيه فحص كتالوج الخطط وفحص
  أصول Mini App (60 أصلاً). نجحت فحوص `node --check` و`git diff --check`.
  بقي عدد وحدات Telegram Serverless عند 98/100.
- **Rich Donate/GitHub/النشر:** تغيير Golden Ticket هنا تسمية داخلية فقط؛ لا
  تغيير مالي أو عقد تكامل، ولا حاجة إلى تعديل `ihhaiq/richDonate`. التغييرات
  محلية؛ لا commit أو push أو نشر Telegram/Cloudflare ولا ترحيل مخطط.

## 2026-12-02 — إصلاح ألبوم الشرائح وحذف دليل الترحيب

- **التغيير:** أزيل انتظار `setTimeout` غير المتاح في Telegram Serverless V8
  من تجميع ألبوم الشرائح. إذا لم يهدأ وصول الألبوم بعد، لا يُحفظ جزء منه؛
  تبقى الحالة كما هي ويُطلب من المستخدم إعادة المحاولة. أزيل دليل الترحيب
  التفاعلي وما يخصه من استقبال الرسائل والحالة والعرض والاستيراد والترجمات
  وقياس الحملات والأصول والاختبارات والوثائق النشطة. بقيت أدوات تنسيق
  الأزرار المستقلة وسجل الإنجازات التاريخي دون تغيير.
- **السبب:** منع `ReferenceError: setTimeout is not defined` وتجنب دمج ألبوم
  غير مكتمل، وإزالة الدليل الحالي تمهيداً لإعادة بنائه لاحقاً.
- **الملفات:** معالج الرسائل والاستدعاءات، وحدات المحرر والاستيراد والتصيير
  والجلسات والنشر والصفحات والتسويق والترجمة، ملفات اللغات، اختبارات
  `editor-block-actions`، أصول الدليل واختباراته ووثيقته، وفهارس الوثائق
  و`AGENTS.md`.
- **الاختبارات الفعلية:** نجح اختبار الشرائح المركّز (18/18)، وفحص Mini App
  الثابت (60 أصلاً)، وفحص كتالوج الخطط، و`node --check` لملفات JavaScript
  الأساسية المعدّلة،
  و`git diff --check`. نجح اختبار توجيه المنتدى (1/1). فشل الاختبار الكامل
  `npm.cmd run test:ci` في 6 من 504 اختبارات: `admin-stats`، اختبار أمر
  `/tp` في `group-editor-access`، واختبارات Mini App في `miniapp-caret-handle`,
  `miniapp-composite-blocks`, `miniapp-custom-emoji-code`, و
  `miniapp-inline-button-selection`. لا تتعلق هذه الإخفاقات بإصلاح الألبوم
  أو إزالة الدليل؛ لم تُعدّل ضمن ذلك التعديل. أظهر اختبار `/tp` لاحقاً أن
  المعالج لم يكن يوجه الصيغة المولدة `/tp<code>`؛ عولج السبب في المدخل
  التالي لهذا التاريخ.
- **GitHub/النشر/الترحيل:** تغييرات محلية فقط؛ لم يُنشأ commit أو push،
  ولم يُنشر Telegram Serverless أو Mini App أو Cloudflare، ولم يُنفذ ترحيل
  أو تنظيف بيانات. بقي عدد وحدات Telegram Serverless عند 98/100.

## 2026-11-29 — أمر الصفحات وزر النسخ الاحتياطي لنقل الصفحات

- **التغيير:** أضيفت مداخل مباشرة `/pages` و`/start pages` لفتح قائمة الصفحات المحفوظة، وأضيف زر غني كبير باسم `نسخ احتياطي` إلى شاشة الصفحات بجانب زر معلومات نصي صغير. عند الضغط ينشأ الرمز بصيغة `/tp<prefix>_<6 random hex chars>` حيث `prefix` أول 1–4 أرقام من معرّف المصدر، ويكون زر النسخ الغني نسخةً للعنوان الكامل. تقبل الاستلام الصيغة `/tp<code>` أو `/takepages <code>` أو الرابط المباشر.
- **النقل والاستعادة:** يلزم المستلم تأكيداً صريحاً قبل استبدال صفحاته. عند التأكيد تنتقل صفحات الحساب الأصلي إلى الحساب المستلم، وتُحفظ صورتا الحسابين مؤقتاً لمدة خمس ساعات لزر/أمر استعادة يعيد الصفحات للطرفين ويُلغى السجل نهائياً بعد نافذة الاستعادة. الكود يتطلب حساباً مستلماً مختلفاً ويقف على حد صفحات المستلم الموثوق.
- **الملفات:** `tgcloud/handlers/message.js`, `tgcloud/lib/editor-pages.js`, `tgcloud/lib/pages.js`, `tgcloud/schema.js`, `tests/serverless/group-editor-access.test.mjs`, `tests/serverless/harness.mjs`, `md_files/log.md`.
- **الاختبارات الفعلية:** نجح اختبار الصفحات/المجموعات `12/12`، وشمل `/pages` و`/start pages`، الزر الغني و`معلومات` وصيغة `/tp...`، واستبدال الصفحات ثم الاستعادة بين حسابين؛ نجح `node --check` لملفات المعالج والوحدة وفحص `git diff --check` المحلي.
- **GitHub/النشر/الترحيل:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare. يلزم ترحيل جدول `page_backup_transfers` إلى قاعدة Telegram Serverless بعد مراجعة clone وموافقة منفصلة؛ لم يُنفذ migrate. لا يثبت الاختبار السلوك الحي أو التزامن production.

## 2026-11-27 — إعدادات Bot API والاقتباس القابل للطي واستعادة جمهور الإذاعة

- **التغيير:** أُضيفت إعدادات Telegram إلى أدوات المطور باستخدام `setMySettings`
  مع تحديث الحقل المختار فقط، والتحقق من نص placeholder وإعادة الافتراضي عند
  مسحه. أُضيف `expandable_blockquote` إلى محرر البوت وMini App: الإنشاء،
  التعديل، المحتوى المتداخل، اسم الكاتب، الاستيراد والتصيير؛ ويُحوّل الاسم
  الوارد `expandable_block_quotation` إلى النوع القياسي. أُصلحت أيضاً حالة
  اقتباس مستورد فارغ حتى لا يفشل تصييره.
- **الإذاعة:** يُعاد إدراج مستخدم استُبعد بسبب رفض نهائي فقط إذا سُجل تفاعله
  الخاص بعد الرفض وقبل بدء حملة جديدة؛ ويُعاد إدراج محادثة بعد تحديث إداري
  جديد، مع ثبات جمهور الحملة بعد بدئها. تظل حسابات البوت مستثناة. لا يتطلب
  ذلك تغيير مخططاً جديداً؛ يعتمد على الطوابع الزمنية المسجلة.
- **السبب:** دعم إعدادات Bot API الحديثة وكتل الاقتباس الجديدة، ومنع استبعاد
  المستخدمين/المحادثات إلى الأبد بعد زوال سبب الرفض.
- **الملفات:** `tgcloud/lib/developer.js`, `tgcloud/lib/publish.js`,
  وحدات محرر Rich Message، أصول Mini App ونسخها المؤقتة، اختبارات
  `developer-panel`, `channel-post-edit-import`, `editor-block-actions`،
  `harness.mjs`, `md_files/docs/serverless.md`,
  `md_files/docs/scheduling.md`, `md_files/log.md`.
- **الاختبارات الفعلية:** نجحت الاختبارات المركزة الخمسة (82/82)، بما فيها
  تنفيذ استعلام استعادة جمهور المستخدم فعلياً على SQLite؛ ونجح
  `npm.cmd run check:miniapp` (60 أصلاً)، وفحص `node --check` لكل JavaScript
  متغير و`git diff --check`.
- **GitHub/النشر/الترحيل:** تغييرات محلية فقط؛ لا commit أو push أو نشر
  Telegram Serverless أو Mini App أو Worker، ولا ترحيل مخطط. لا يثبت الاختبار
  قبول Telegram الحي لإعدادات البوت أو سلوك النشر الفعلي.

## 2026-11-27 — إصلاح تخطي مستلمي الإذاعة عند غياب سجل عضويتهم

- **السبب:** كان خطأ Telegram `PARTICIPANT_ID_INVALID` أثناء فحص عضوية كل
  مستخدم يُعامل كتعذر تحقق، فيتخطى البوت الرسالة الخاصة. ظهر ذلك في 185 حالة
  من التقرير المرفق؛ أما حالتا Bot-to-Bot وسبع حالات الحظر فرفض إرسال مستقلة.
- **التغيير:** صار `PARTICIPANT_ID_INVALID` في استعلام المستخدم يُعامل كغياب
  سجل مشاركة بالقناة، فتُجرّب الرسالة الخاصة. تبقى العضوية المؤكدة مستثناة،
  وتظل أخطاء التحقق الأخرى التي تمنع ضمان الاستثناء توقف الحملة. وُثّق السلوك
  واختُبر مع مستخدمين بلا سجل مشاركة وعضو مؤكد.
- **الملفات:** `tgcloud/lib/developer.js`,
  `tests/serverless/developer-panel.test.mjs`,
  `md_files/docs/scheduling.md`, `md_files/log.md`.
- **الاختبارات الفعلية:** `node --experimental-vm-modules --test
  tests/serverless/developer-panel.test.mjs` نجح (25/25)، ونجح
  `node --check tgcloud/lib/developer.js` و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless. لا يلزم ترحيل مخطط؛ يلزم نشر كود Serverless قبل تأثير الإصلاح
  على الإذاعات القادمة. لم يُنفذ نشر.

## 2026-11-27 — فصل اتجاه واجهة Mini App عن اتجاه محتوى المحرر

- **السبب:** فحص النسخة الحية ومعاينة محلية بروسية اللغة أثبتا أن زر اتجاه
  الصفحة كان يقلب `dir` للمستند كله، وأن قائمة الرابط تفرض RTL حتى مع لغة
  روسية LTR. كما أن إعادة التصميم أخفت رأس المحرر الذي يحتوي زر الحفظ الصريح.
- **التغيير:** صار زر الاتجاه يبدل اتجاه مساحة المحتوى فقط، وبقي اتجاه الواجهة
  تابعاً للغة. أصبحت محاذاة القوائم منطقية حسب الاتجاه، ويظهر رأس مختصر مع زر
  الحفظ فقط عند وجود تغييرات غير محفوظة. رُتبت أدوات الشريط في صفين على
  الهواتف حتى لا تُقص الأزرار أو تختفي خلف تمرير أفقي مخفي. زيد إصدار CSS
  لكسر الذاكرة المؤقتة.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/telegram_compact_layout.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-editor-library.test.mjs`, `md_files/log.md`.
- **التحقق:** جرى فحص نسخة Telegram Cloud الحية: `editor.html` يطلب CSS
  بالإصدار `0.3.28`، وCSS الحي يفرض RTL على قائمة الرابط ويخفي رأس المحرر،
  و`app.js?v=0.3.111` يقلب اتجاه المستند كله. نجح اختبار Mini App المركّز
  (11/11)، و`node --check app/miniapp_static/app.js`، وفحص 60 أصلاً ثابتاً،
  و`git diff --check`. في معاينة Chromium محلية مع Telegram/API وهميين،
  بقيت واجهة ru على LTR وar على RTL بعد تبديل اتجاه المحتوى؛ لم تُسجل
  تداخلات أزرار أو تجاوز أفقي عند 320/340/375/390/430/480/481px، وظهر زر
  الحفظ عند وجود تغييرات. أظهر تخطيط الشريط 11/11 زرّاً بلا تداخل داخل
  الحدود عند 320–480px بصفين، وبقي في صف واحد عند 481px. ظل الشريط LTR
  وعرض الأزرار كاملاً عند محاكاة مستند RTL على 320/375/480px. لم تتداخل
  أزرار شريط الإجراءات السفلي عند 320/375/430/480/481px. هذه محاكاة Chromium
  وليست قبولاً على iPhone/WebView فعلي.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless. يلزم نشر أصول Mini App قبل إعادة اختبار المستخدم.

## 2026-11-27 — إضافة حساب الدعم إلى أخطاء المستخدم

- **التغيير:** أُضيف `@Rlchsupportbot` إلى رسائل الأخطاء الموجهة للمستخدم عبر
  الترجمة المركزية وأخطاء التشغيل، وأُكملت المسارات المباشرة في المحرر
  والصفحات والأزرار والجدولة والمواضيع وMini App، بما فيها واجهة إدارة
  البوتات. أخطاء Mini App الخام تعرض اسم الدعم مدة أطول، وتُحافظ تنبيهات
  Telegram القصيرة على اسم الحساب ضمن حد 200 حرف. أُبقيت رسائل النجاح كما هي.
- **النطاق المستثنى:** لم تتغير رسائل الأخطاء التقنية الداخلية أو ردود عقد
  Rich Donate بين البوتين؛ لا تُعرض تلك الردود للمستخدم مباشرة عبر هذا المسار.
- **السبب:** تمكين المستخدم من التواصل مع حساب الدعم من رسالة الخطأ نفسها.
- **الملفات:** `tgcloud/lib/i18n.js`, `tgcloud/lib/operational-errors.js`,
  معالجات ورسائل أخطاء Serverless وواجهة Mini App، واختبارات الدعم المحلية،
  و`md_files/log.md`.
- **الاختبارات الفعلية:** الاختبارات المركزة نجحت (54/54، 42/42، و6/6).
  مجموعة المشروع الكاملة نجحت في 513/520؛ بقيت 7 إخفاقات قائمة في
  `admin-stats.test.mjs` واختبارات فحص إصدارات/عناصر Mini App غير المرتبطة
  برسائل الدعم. `node scripts/check-miniapp-static.mjs` وفحوص `node --check`
  و`git diff --check` نجحت. أمر `npm test` تعذر بسبب سياسة PowerShell لمنع
  تشغيل `npm.ps1`؛ شُغّل نفس Node test runner مباشرة.
- **GitHub/النشر/الترحيل:** تغييرات محلية فقط؛ لا commit أو push أو نشر
  Telegram Serverless أو Cloudflare، ولا يلزم ترحيل قاعدة بيانات. لم يُنفذ نشر.

## 2026-11-27 — قبول مبلغ شراء الاشتراك الفعلي من Rich Donate

- **السبب:** مستقبل أحداث Rich Donate كان يرفض أي مبلغ لا يطابق سعر الخطة
  الثابت قبل الخصم، لذلك كانت أحداث الشراء المخفضة الموثوقة تُرفض قبل تسجيلها
  أو إرسال ACK.
- **التغيير:** أزيلت مقارنة المبلغ بأسعار ثابتة. بقي اشتراط مبلغ Stars موجب
  وصحيح وآمن عددياً، مع منع حدث Free بلا إزالة حقوق. بقيت مصادقة بوت Rich
  Donate المثبّت والمجموعة والأمر، والتحقق من الخطة والهوية والعملة والحقول،
  وسجل idempotency وتفعيل الاستحقاق من حدث الشراء المؤكد فقط. لا تُستقبل أو
  تُخزن رموز القسائم أو نسب الخصم في Rich Customize؛ يحتفظ الحدث بالمبلغ
  الفعلي ويظل `plan` هو أساس الاستحقاق. أُضيفت اختبارات لمثالي 129 و274 نجمة
  ولرفض المبالغ غير الصحيحة.
- **الملفات:** `tgcloud/lib/editor-subscriptions.js`,
  `tests/serverless/rich-donate-b2b.test.mjs`,
  `md_files/docs/subscription-rollout.md`, `md_files/log.md`.
- **الاختبارات الفعلية:** `node --experimental-vm-modules --test
  tests/serverless/rich-donate-b2b.test.mjs` نجح (12/12)، وفحوص
  `node --check` للمصدر والاختبار و`git diff --check` نجحت.
- **Rich Donate:** لا تغيير إضافي مطلوب في عقد حدث RDB ضمن هذا الإصلاح؛
  يفترض المستقبل أن `amount` هو مبلغ Stars المدفوع فعلياً وأن `plan` هو
  الخطة المختارة. كود Rich Donate غير مفحوص هنا؛ نتيجة 91/91 ونشره/ترحيله
  منقولة عن المالك وليست تحققاً مستقلاً مني.
- **GitHub/النشر/الترحيل:** تغييرات محلية فقط؛ لا commit أو push أو نشر
  Telegram Serverless. لا يلزم ترحيل قاعدة بيانات لهذا التغيير البرمجي؛
  يلزم نشر كود Serverless قبل أن يقبل الإنتاج المبالغ المخفضة، ولم يُنفذ.

## 2026-11-27 — توضيح حالات وإعادة محاولة الإذاعة

- **التغيير:** صار تقرير الإذاعة يضيف لكل نتيجة نوع الوجهة وسبب الحالة
  وإجراء إعادة المحاولة. أخطاء `400/403` النهائية تُعرض كمستبعدة من الحملات
  القادمة، و`PARTICIPANT_ID_INVALID` يُتجاوز في الحملة الحالية مع إعادة فحصه
  لاحقاً، والنتيجة الملتبسة لا تعاد في الحملة نفسها وقد تتكرر بحملة جديدة.
  أُضيف تصنيف `USER_BOT_TO_BOT_DISABLED` كبوت غير قابل للمراسلة، كما يعرض
  الملخص تأجيلات `429` التي يعاد التعامل معها تلقائياً.
- **السبب:** نتائج الحملة السابقة لم تبيّن بوضوح الحالات التي يمكن إعادة
  فحصها أو التي يجب تجاهلها، كما ظهر رفض Bot-to-Bot كسبب عام.
- **الملفات:** `tgcloud/lib/developer.js`,
  `tests/serverless/developer-panel.test.mjs`,
  `md_files/docs/scheduling.md`, `md_files/log.md`.
- **الاختبارات الفعلية:** `node --experimental-vm-modules --test
  tests/serverless/developer-panel.test.mjs` نجح (25/25)، ونجح `node --check
  tgcloud/lib/developer.js` و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless. يتطلب تفعيل التقرير الجديد نشر كود Serverless، ولم يُنفذ.

## 2026-11-27 — إعادة تصميم بصري للمحرر الهاتفي

- **تعديل بعد ملاحظة المستخدم:** زر المهملات كان يغلق التطبيق ويزيل تذكّر
  الصفحة فقط، بينما `pagehide` و`beforeunload` يعيدان كتابة المسودة المحلية
  إلى `localStorage`. صار الزر يمسح مسودة المستخدم ويتحقق من إزالتها، ويمنع
  معالجات الإغلاق من إعادتها. عند فشل الحذف يظهر خطأ ولا يُغلق المحرر؛
  الحفظ المحلي الطبيعي يبقى فعالاً خارج مسار الحذف. الصفحات المحفوظة في
  Telegram Serverless لا تُحذف بهذا الزر.
- **الاختبارات الفعلية:** نجحت اختبارات الحذف والاستعادة والحفظ المحلي
  `miniapp-discard.test.mjs` و`offline-draft-recovery.test.mjs` و
  `miniapp-default-paragraph.test.mjs` (12/12)، و`npm.cmd run check:miniapp`،
  و`git diff --check`.
- **النشر:** رُفعت `app.js` و`editor.html` و`session_guard.js` (98.2 KB)
  إلى Telegram Cloud بنجاح عبر `npm.cmd run deploy`:
  `https://app8416656269.tgcloud.ai/`.

- **متابعة بطلب المستخدم:** اختيار رابط داخل النص يفتح الآن نافذة مثل
  الصورة بحقلين «النص» و«الرابط»؛ يمكن كتابة نص جديد عند المؤشر أو تحويل
  نص محدد، وتبقى روابط العناوين الداخلية وتعديل الرابط المحدد مدعومة.
  النافذة سطح داكن معتم بلا blur أو تدرج زجاجي. أضيفت ترجمات ar/en/ru.
- **الاختبارات الفعلية:** نجح `npm.cmd run check:miniapp` واختبار
  `miniapp-editor-library.test.mjs` (10/10) و`node --check` و
  `git diff --check`.
- **النشر:** رُفعت خمسة ملفات ثابتة (222.4 KB) إلى Telegram Cloud بنجاح عبر
  `npm.cmd run deploy`: `https://app8416656269.tgcloud.ai/`.

- **تعديل بعد ملاحظة المستخدم:** لقطة الشاشة أظهرت أن القاعدة العامة
  `.popup-menu` تفرض `width:258px!important` وتتجاوز قياس القائمة، كما أن
  توزيع الشبكة ووسم Ctrl+K يباعدان محتوى الخيارين. ثُبّت العرض على 168px
  حتى مع قواعد `!important`، وأزيل الاختصار، وصار ترتيب الأيقونة والنص RTL.
  أزيل التدرج والـblur واللمعات؛ السطح الآن بلون اللوحة وحدّ وظل هادئ.
- **التحقق الفعلي:** نجح `npm.cmd run check:miniapp` واختبار
  `miniapp-editor-library.test.mjs` (9/9) و`git diff --check`.
- **النشر:** رُفعت ملفات `app.js` و`editor.html` و
  `telegram_compact_layout.css` (118.4 KB) إلى Telegram Cloud بنجاح عبر
  `npm.cmd run deploy`: `https://app8416656269.tgcloud.ai/`.

- **متابعة:** صُغّرت قائمة الرابط إلى صفين قصيرين بعرض متكيف مع
  `visualViewport`، وتُفتح فوق/تحت الأيقونة بحسب المساحة لتبقى داخل حدود
  Telegram Mini App. استُبدل blur 14px بحواف ولمعات متدرجة وانكسار بصري
  خفيف مستوحى من Liquid Glass JS؛ لم تُحمّل مكتبة WebGL/html2canvas لأن
  متطلباتها أثقل من قائمة صغيرة وتزيد كلفة المحرر.
- **الاختبارات الفعلية:** نجح `npm.cmd run check:miniapp` واختبار
  `miniapp-editor-library.test.mjs` بتسعة اختبارات؛ اختبار التموضع تحقق من
  الحدين العلوي والسفلي للـviewport.
- **GitHub/النشر:** لا commit أو push إلى GitHub. نُشرت الأصول الثابتة إلى
  Telegram Cloud عبر `npm.cmd run deploy` بنجاح؛ تم رفع ملفين بحجم 105.3 KB
  إلى `https://app8416656269.tgcloud.ai/`.

- **التغيير:** حسنت واجهة المحرر من شاشة أدوات بدائية إلى طبقات بصرية
  متوازنة: عتبة عنوان أعلى بصرياً، شريط أدوات موحّد بخلفية زجاجية خفيفة،
  مساحة كتابة محددة عندما تكون نشطة، وشريط سفلي موحّد يضم الحذف والمشكلات
  والإرسال. خفّفت الوهج والحدود الزجاجية وبقيت القراءة والمحتوى حادين.
  أُضيف زر الصفحات المحفوظة إلى صف الأدوات لأن الهيدر القديم أصبح مخفياً.
  أُعيدت أيقونة الرابط لتعرض قائمتين: رابط نصي يتطلب تحديد النص أولاً،
  وزر غني يفتح محرر الزر URL الموجود مسبقاً.
- **السبب:** بعد توحيد تخطيط العرض، طلب المالك تحسيناً بصرياً واضحاً لا مجرد
  إصلاح تداخل؛ لقطة الجهاز أظهرت واجهة رمادية متقطعة أكثر من نظام تحكم
  بديهي، مع كثرة الأسطح المنفصلة وقلة التسلسل البصري.
- **الملفات:** `app/miniapp_static/telegram_compact_layout.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-editor-library.test.mjs`, `md_files/log.md`.
- **الاختبارات الفعلية:** نجح `npm.cmd run check:miniapp` واختبار
  `miniapp-editor-library.test.mjs` بثمانية اختبارات، متضمناً صف الأدوات
  الأفقي المطابق للصورة ومكونات المحاذاة والحذف والإرسال، الوصول إلى
  الصفحات المحفوظة، واختيار الرابط النصي أو الزر الغني من أيقونة الرابط.
- **GitHub/النشر:** نفذ نشر الأصول الثابتة إلى Telegram Cloud ورفع CLI
  أربعة ملفات لقائمة الرابط والنصوص والتخطيط (214.1 KB) إلى
  `https://app8416656269.tgcloud.ai/`. لا يشمل النشر migration أو webhook
  أو GitHub push أو commit؛ القبول البصري الحي يحتاج فتح النسخة على الهاتف.

## 2026-11-27 — تصحيح تخطيط محرر الهاتف بعد مراجعة المقارنة

- **التغيير:** عُلّق تخمين تركيز البلوك لأنه لم يثبت من التسجيل كسبب للفوضى.
  أُصلح تخطيط الهاتف بمنع تمدد الهيدر والشريط السفلي خارج عرض الشاشة،
  وتقييد زر مشاكل الإرسال بعرض احتياطي، وحجز مساحة أسفل المحرر أمام زري
  الحذف والإرسال. أُضيف breakpoint إضافي لشاشات العرض 340px وأقل.
- **السبب:** أثبتت مقارنتا الصورتين تداخل أزرار وشريط سفلي على واجهة مستخدم
  مقيدة بعرض جهاز أصغر، بينما لا يكفي تشخيص المشكلة على أساس المؤشر.
- **الملفات:** `app/miniapp_static/telegram_compact_layout.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-editor-library.test.mjs`, `md_files/log.md`.
- **الاختبارات الفعلية:** نجح `npm.cmd run check:miniapp` واختبار
  `miniapp-editor-library.test.mjs` بستة اختبارات، منها اختبار تقييد شريط
  الهاتف السفلي عند العرض 430px وأقل وعند 340px وأقل.
- **GitHub/النشر:** نفذ نشر الأصول الثابتة إلى Telegram Cloud ورفع CLI ملفين
  فقط (21.2 KB) إلى `https://app8416656269.tgcloud.ai/`. لم ينفذ migration
  أو webhook أو GitHub push أو commit؛ ومع ذلك لا تثبت لقطة جهاز المستخدم
  القبول الحي حتى تُختبر داخل التطبيق.

## 2026-11-27 — تصحيح توثيق استضافة Mini App

- **التغيير:** توحيد التوثيق على أن واجهة Mini App النشطة مستضافة عبر
  Telegram Cloud؛ Cloudflare مسؤول عن واجهات API والجسر والخدمات المساندة
  فقط. تصحيح تعليمات النشر ومخططات تدفق التشغيل دون إزالة وظائف Cloudflare.
- **السبب:** ظهرت إشارات متناقضة تزعم أن Cloudflare Pages يستضيف الواجهة
  أو يقدّم ملفاتها الثابتة.
- **الملفات:** `README.md`, `AGENTS.md`, `docs/README.md`,
  `md_files/PROJECT-MAP.md`, `md_files/ARCHITECTURE.md`,
  `md_files/docs/cloudflare-pages-miniapp.md`,
  `md_files/docs/miniapp-serverless-migration.md`,
  `md_files/docs/miniapp-serverless-cloudflare-dependencies.md`,
  `md_files/log.md`.
- **الاختبارات:** مراجعة نصية فقط؛ لم تُشغّل اختبارات لأن التغيير توثيقي.
- **GitHub/النشر:** تغييرات توثيق محلية فقط؛ لا نشر أو commit أو push.

## 2026-11-27 — إصلاح تداخل عناصر محرر الهاتف

- **التغيير:** في الشاشات الضيقة صار وصف حالة الحفظ سطراً مقتضباً وزر الحفظ
  بسطر مستقل غير قابل للانكماش. قائمة الأوامر تحسب المساحة المتاحة فوق/تحت
  حقل الإدخال وتحجز مساحة أزرار الإرسال السفلية قبل تحديد موضعها وارتفاعها.
- **السبب:** أظهر iPhone تداخل زر الحفظ مع أزرار الصفحة، وامتداد قائمة
  البلوكات إلى منطقة أزرار الإرسال.
- **الملفات:** `app/miniapp_static/telegram_compact_layout.css`,
  `app/miniapp_static/popup_performance.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-editor-library.test.mjs`, `md_files/log.md`.
- **الاختبارات:** لم يتوفر مشغّل VS Code للاختبارات؛ محاولة `node --test
  tests/serverless/miniapp-editor-library.test.mjs` توقفت قبل التنفيذ لأن
  بيئة PowerShell لا تدعم sandbox المتاح على Windows.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Cloudflare.

## 2026-11-25 — نشر أصول Mini App والتحقق من نسخة Telegram Serverless

- **التغيير:** نُفّذ `npm.cmd run deploy`؛ رُفعت 8 ملفات ثابتة إلى
  `https://app8416656269.tgcloud.ai/` (256.5 KB)، وأصبحت النسخة 213.
  بعد `tgcloud fetch` طابقت وحدات `tgcloud/lib/publish.js` و
  `tgcloud/lib/main-ar-source.js` النسخة الحية؛ لم يُظهر CLI تغييرات runtime
  إضافية لرفعها، لذلك لا أدّعي أن هذا الأمر نشر هذين الملفين في هذه الدفعة.
  لم يُنفذ schema migration أو تعديل بيانات.
- **التحقق:** حالة Telegram Serverless تشير إلى revision 213 وWebhook in
  sync، و98 وحدة في النسخة المسترجعة. اختبارات النشر والمحرر والمسودة نجحت
  (15/15)، وفحص 60 أصلاً ثابتاً نجح. `npm test` نجح في 506/507؛ الفشل الوحيد
  اختبار `admin-stats` الذي يتوقع نص `Golden Ticket` ولا يتعلق بهذا التغيير.
- **GitHub/النشر:** لا commit أو push إلى GitHub، لذلك لم يُشغّل نشر
  Cloudflare Pages عبر Git. لم يُجرَ تحقق بصري حي داخل Telegram.

## 2026-11-25 — تحسين أدوات المحرر والصفحات المحفوظة والحفظ الصريح

- **السبب:** أدوات إضافة البلوكات كانت أيقونات متجاورة بلا أسماء، وقائمة
  الصفحات تعرض معرّفاً تقنياً ولا توفر بحثاً. كما كان زر الحفظ داخل قائمة
  المزيد، وكان استرجاع الاتصال يرفع المسودة المحلية للسيرفر دون ضغط الحفظ.
- **التغيير:** استبدال اختصارات الفئات بزر «إضافة بلوك» واضح، مع قائمة
  مصنفة قابلة للبحث؛ أُبقيت أداة النص/الزر الغني، والإيموجي، والتراجع
  والإعادة. أضيف البحث بالاسم للصفحات، وأزيل المعرّف التقني من وصفها.
  صار زر الحفظ ظاهراً عند وجود تغييرات فقط ونُقل خارج قائمة المزيد. بقي
  الاسترجاع التلقائي للمسودة محلياً في WebView، لكن حفظ الصفحة على
  Serverless يتطلب ضغط الزر؛ عودة الاتصال لم تعد تحفظها من تلقاء نفسها.
- **الملفات:** `app/miniapp_static/editor.html`,
  `app/miniapp_static/app.js`, `app/miniapp_static/page_menu.js`,
  `app/miniapp_static/telegram_compact_layout.css`,
  `app/miniapp_static/miniapp_i18n.js`,
  `app/miniapp_static/miniapp_i18n_locales.js`,
  `app/miniapp_static/miniapp_i18n_coverage.js`,
  `tests/serverless/miniapp-editor-library.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات Mini App والتوطين والمسودات نجحت (66/66)
  باستخدام `node --experimental-vm-modules --test ...`؛
  `npm.cmd run check:miniapp` نجح (60 ملفاً ثابتاً)، و`node --check`
  للسكربتات المعدلة و`git diff --check` نجحا.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Cloudflare.

## 2026-11-25 — فصل قائمة أوامر `/` عن بحث البلوكات

- **السبب:** المحرر يعيد استخدام قائمة البلوكات لعرض أوامر `/`؛ ظهور فلاتر
  التصنيفات والبحث هناك كان يخلط بين تدفق الأوامر وكتالوج إضافة البلوكات.
- **التغيير:** إخفاء بحث وفلاتر البلوكات أثناء عرض أوامر `/`، وإزالة هذا
  الوضع عند فتح كتالوج البلوكات عبر مسار مستقل للزر؛ زيدت إصدارات الأصول
  لتحديث ذاكرة المتصفح.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`,
  `app/miniapp_static/editor_features.js`,
  `app/miniapp_static/telegram_compact_layout.css`,
  `tests/serverless/miniapp-editor-library.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات المحرر والمسودة والتوطين نجحت (12/12)؛
  `npm.cmd run check:miniapp` تحقق من 60 أصلاً؛ فحوص JavaScript و
  `git diff --check` نجحت.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Cloudflare.

## 2026-11-25 — تقليل ألوان أزرار النشر

- **السبب:** تكرار الأزرق في صف الإضافة والفلاتر زاد ازدحام لوحة النشر.
- **التغيير:** حذف لون أزرار إضافة البوت، وإبقاء زر «الكل» أخضر دائماً
  وجعل زري القنوات والمجموعات بلا لون، حسب اختيار المالك. عند اختيار
  القنوات أو المجموعات لن يعبّر اللون عن الفلتر النشط؛ وضوحه يبقى من محتوى
  القائمة.
- **الملفات:** `tgcloud/lib/publish.js`,
  `tests/serverless/publish-flow.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات تدفق النشر نجحت (5/5)، و`node --check` و
  `git diff --check` نجحا.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless.

## 2026-11-25 — توحيد نصوص إضافة البوت وجدول الوجهات

- **السبب:** كان لكل من القناة والمجموعة نص إضافة منفصل، كما أن اختيار
  المحادثات تحوّل إلى أزرار RichBlockButtons رغم أن المطلوب RichTextButton
  داخل جدول ذي حدود وصفوف مخططة.
- **التغيير:** استخدام قالب ترجمة مشترك «أضف البوت إلى {target}» مع تمرير
  اسم القناة أو المجموعة، مع إبقاء زري الإضافة متجاورين. أُعيدت أزرار
  الوجهات إلى RichTextButton داخل خلية واحدة، وأضيف `is_striped` مع الحدود؛
  يستمر زر الوجهة المحددة بعرض «تم التحديد» واللون الأخضر.
- **الملفات:** `tgcloud/lib/publish.js`,
  `tests/serverless/publish-flow.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات النشر والتحقق والصلاحيات والعلامة التجارية وكتل
  الأزرار الغنية نجحت (54/54)، و`node --check` و`git diff --check` نجحا.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless. يلزم التحقق من مظهر الجدول في Telegram بعد النشر.

## 2026-11-25 — تحسين تحديد وجهات النشر

- **السبب:** كان زر الوجهة عنصراً نصياً غنياً صغيراً لا `RichBlockButtons`؛
  كما لم يوضح حالة التحديد بالنص، ولم توجد طريقة لتحديد نتائج الفلتر كاملة.
- **التغيير:** استخدام بلوكات `buttons` المدعومة لصفوف الوجهات وأزرار
  الإضافة و«التالي» والتأكيد. يتغير زر الوجهة إلى «تم التحديد» مع اللون
  الأخضر. زر تحديد الكل يطبق الفلتر الحالي عبر كل الصفحات، ولا يضيف إلا
  الوجهات التي اجتازت فحص صلاحيات البوت والمستخدم، ويعرض نتيجة الضغط.
  أضيف توضيح صغير في التذييل، وجُمع زرا إضافة البوت في صف واحد، وأُخفي
  مؤشر الصفحة عند وجود صفحة واحدة فقط.
- **الملفات:** `tgcloud/lib/publish.js`,
  `tests/serverless/publish-flow.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات النشر والصلاحيات والتحقق والعلامة التجارية
  و`RichBlockButtons` نجحت (54/54)، و`node --check` و`git diff --check`
  نجحا. لم تُشغّل المجموعة الكاملة في هذا التغيير.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless. يلزم نشرها والتحقق من عرض RichBlockButtons على Telegram الحي.

## 2026-11-25 — إصلاح كتل أزرار النشر

- **السبب:** أُرسلت أزرار «التالي» والإضافة والتأكيد كبلوكات Rich Message
  مستقلة من النوع `button`، بينما يقبل هذا الموضع نوع `paragraph` ونحوه؛
  الزر مدعوم كعنصر RichText داخل البلوك فقط. رفض Telegram الرسالة قبل عرضها.
- **التغيير:** تغليف كل زر مستقل داخل فقرة Rich Message صالحة، مع إبقاء كل
  زر في سطر منفصل. أضيفت تأكيدات انحدار تمنع `button` كنوع بلوك علوي في
  منتقي الوجهات وصفحة الإعدادات.
- **الملفات:** `tgcloud/lib/publish.js`,
  `tests/serverless/publish-flow.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات النشر والصلاحيات والتحقق والعلامة التجارية نجحت
  (31/31)، و`node --check` و`git diff --check` نجحا. آخر تشغيل كامل قبل هذا
  الإصلاح كان 500/501؛ الإخفاق المعروف في
  `tests/serverless/admin-stats.test.mjs:28` بسبب توقع `Golden Ticket` في
  `developer.js`. لم يُعد تشغيل المجموعة كاملة بعد هذا الإصلاح.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless. يلزم نشرها ثم التحقق من عرض Telegram الحي.

## 2026-11-25 — تبسيط اختيار وجهة النشر

- **السبب:** القائمة الطويلة كانت تتطلب تمريراً كثيراً، ولم تكن تفصل
  القنوات عن المجموعات. كانت أزرار الإضافة داخل الجدول وخطوة التأكيد منفصلة.
- **التغيير:** إضافة تصفية للقنوات والمجموعات، وعرض كل وجهة في صف بخلية
  واحدة فيها الاسم ثم `|` وزر التحديد، مع إزالة علامة الصح من اسم الوجهة.
  أزرار إضافة البوت صارت كتل أزرار مستقلة أسفل التذييل والجدول، وزر «التالي»
  كتلة زر كبيرة تفتح إعدادات المنشور مباشرة. أضيف زر التأكيد ككتلة كبيرة في صفحة الإعدادات،
  مع إبقاء الصامت والحماية والحقوق والجدولة فيها. فقدان الصلاحيات يعرض
  السبب ويحفظ الوجهة. أزرار الرجوع تبقى أزرار Telegram العادية.
- **الملفات:** `tgcloud/lib/publish.js`,
  `tgcloud/lib/main-ar-source.js`,
  `tests/serverless/publish-flow.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات النشر والواجهة والصلاحيات والتحقق والعلامة التجارية
  نجحت (31/31). شغّل `npm.cmd test`: نجح 500/501؛ بقي الإخفاق المعروف في
  `tests/serverless/admin-stats.test.mjs` بسبب توقع `Golden Ticket` في
  `developer.js`. نجحت فحوص الصياغة و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless.

## 2026-11-25 — تصنيف أخطاء إذاعة المطور

- **السبب:** بقيت أخطاء داخلية معروفة وأخطاء Telegram الجديدة ضمن مسارات
  الإذاعة تصل إلى المصنف العام `UNCLASSIFIED_ERROR`؛ كما لم يكن المصنف
  يستفيد من مصدر الخطأ لتحديد أن الفشل وقع أثناء الإذاعة.
- **التغيير:** إضافة أسباب وإجراءات منفصلة لعلامات أخطاء الإذاعة المعروفة
  (العضوية، صلاحية المشرف، رسالة المصدر، والتحقق من سجل النتائج)، وتمرير
  المصدر إلى المصنف وإظهار عنوان عربي لكل مرحلة. أي خطأ غير معروف في مصدر
  `developer.broadcast.*` يصنف كخطأ Telegram أو خطأ داخلي خاص بالإذاعة،
  مع إبقاء التفاصيل التقنية للمراجعة؛ لم يعد يتحول إلى التصنيف العام
  «غير مصنف». كذلك تُوسم أخطاء أزرار الإذاعة وCron bridge بمصدرها حتى عند
  وصولها إلى معالج الرسائل العام. لا يمكن استباق أخطاء خارجية مستقبلية،
  لكنها ستظهر كحالة غير متوقعة محددة المصدر لا كنجاح أو تجاهل صامت.
- **الملفات:** `tgcloud/lib/operational-errors.js`,
  `tgcloud/lib/error-log.js`, `tgcloud/handlers/callback_query.js`,
  `tgcloud/handlers/message.js`,
  `tests/serverless/operational-errors.test.mjs`,
  `tests/serverless/developer-panel.test.mjs`, `md_files/log.md`.
- **الاختبارات:** الاختبارات المركزة للبث والجسر وتصنيف/عرض الأخطاء نجحت
  (50/50)، وفحوص `node --check` و`git diff --check` نجحت. شغّل
  `npm.cmd test`: نجح 497/498؛ الفشل الوحيد هو اختبار
  `tests/serverless/admin-stats.test.mjs:28` الذي يتوقع `Golden Ticket`
  في `developer.js`، وهو الإخفاق السابق الموثق بتاريخ 2026-11-21.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless.

## 2026-11-25 — متابعة الإذاعة عند تعذر فحص عضو واحد

- **السبب:** كان خطأ Telegram `400 PARTICIPANT_ID_INVALID` من
  `getChatMember` يُعامل كفشل نهائي لفحص القناة، فتتوقف الإذاعة عند أول
  مستخدم متأثر ويبدأ التقرير قبل بقية الجمهور.
- **التغيير:** تصنيف الخطأ كتعذر تحقق متوقع؛ لا تُرسل الرسالة لذلك المستخدم
  احتياطاً، وتتابع الإذاعة بقية المستخدمين. يُسجل الخطأ مرة واحدة لكل حملة،
  ويُجمع عدد الحالات ومعرّفاتها في تقرير النتائج الذي يُرسل بعد إنهاء الجمهور.
  معاينة عدد الجمهور قبل التأكيد باقية، ولا تتضمن قائمة المستخدمين.
- **الملفات:** `tgcloud/lib/developer.js`,
  `tgcloud/lib/operational-errors.js`,
  `tests/serverless/developer-panel.test.mjs`,
  `tests/serverless/operational-errors.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبارات لوحة المطور وتصنيف الأخطاء نجحت (36/36)، و
  `git diff --check` نجح.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless. يتطلب إتاحة الإصلاح نشر كود Serverless؛ لم يُنفذ نشر.

## 2026-11-24 — حذف تذكير مزامنة Rich Donate الدوري

- **السبب:** طلب المالك إيقاف رسالة التذكير الدورية بين Rich Customize وRich
  Donate بالكامل.
- **التغيير:** حذف Cron كل 10 دقائق ومسار RCB1 الذي كان يحرّك إرسال HELLO/SYNC،
  وإزالة إرسال `/rdb_sync_v1`. أبقينا استقبال HELLO ACK وإقرار أحداث الدفع
  بعد حفظها، مع وسم التوافق في إقرار الأحداث. لا يوجد معالج مستقل لـ
  `/rdb_sync_ack_v1`؛ أضيف اختبار يثبت تجاهله دون رد.
- **الملفات:** `workers/schedule-reminders/wrangler.toml`,
  `workers/schedule-reminders/worker.js`, `tgcloud/lib/miniapp-bridge.js`,
  `tgcloud/lib/editor-subscriptions.js`,
  `tests/serverless/subscription-schedule.test.mjs`,
  `tests/serverless/rich-donate-b2b.test.mjs`,
  `md_files/docs/subscription-rollout.md`, `md_files/docs/scheduling.md`,
  `md_files/docs/cloudflare-worker-from-browser.md`, `md_files/PROJECT-MAP.md`,
  `md_files/log.md`.
- **الاختبارات:** اختبارات RDB والجدولة المركزة نجحت (15/15)، وفحوص الصياغة
  و`git diff --check` نجحت.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Cloudflare
  أو Telegram Serverless. يلزم نشر Worker حتى ينعكس حذف Cron فعلياً.
  تغييرات Rich Donate المذكورة من المالك لم تُراجع أو تُنشر من هذا المستودع.

## 2026-11-21 — تقييد محرر المجموعات وإخفاء أكواد الصفحات

- **السبب:** السماح للمشرفين فقط باستخدام المحرر وصفحاتهم في المجموعة،
  مع منع كشف أكواد الصفحات أو نسخها لأعضاء المجموعة.
- **التغيير:** التحقق من صفة المشرف قبل فتح المحرر أو التعامل مع callbacks
  ورسائل الإدخال؛ مطابقة هوية المشرف المجهول بعنوان إداري فريد، مع إرشاده
  لفتح الخاص أو ضبط لقب مخصص وإعادة `/start`. تعرض قائمة الصفحات أسماءها
  وتفتح الصفحة للتحرير، ويُعطّل زر نسخ الكود. يظل رد `/start` الأول في موضوع
  المنتدى الأصلي.
- **الملفات:** `tgcloud/lib/editor-home.js`, `tgcloud/handlers/message.js`,
  `tgcloud/handlers/callback_query.js`, `tgcloud/lib/pages.js`,
  `tgcloud/lib/editor-pages.js`, `tgcloud/lib/editor-block-ui.js`,
  `tgcloud/lib/editor-buttons.js`, `tgcloud/lib/i18n-source.js`,
  `tests/serverless/harness.mjs`,
  `tests/serverless/group-editor-access.test.mjs`,
  `tests/serverless/message-topic-reply.test.mjs`, `md_files/log.md`.
- **الاختبارات:** الاختبارات المركزة نجحت (68/68)، و`git diff --check` نجح.
  `npm.cmd test` شغّل 494 اختباراً: نجح 493 وفشل اختبار سابق غير متعلق
  بالتغيير (`admin-stats.test.mjs` يتوقع `Golden Ticket` في
  `developer.js` المحلية). عدد وحدات Serverless بقي 98.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless.

## 2026-11-21 — إبقاء رد الترحيب داخل موضوع المنتدى

- **السبب:** كان `/start` يرسل رسالة الترحيب والاحتياط النصي دون
  `message_thread_id`؛ لذلك قد يحاول Telegram الإرسال إلى General المغلق بدل
  الموضوع الذي أرسل فيه المستخدم الأمر، وينتهي المسار الاحتياطي بـ`TOPIC_CLOSED`.
- **التغيير:** تمرير معرّف الموضوع الأصلي إلى Rich Message والنص الاحتياطي.
  عند رفض Telegram الإرسال بسبب موضوع مغلق، يسجل المسار الخطأ المحدد ولا يعيد
  محاولة الإرسال أو يوجّه الرسالة إلى موضوع آخر.
- **الملفات:** `tgcloud/handlers/message.js`,
  `tests/serverless/message-topic-reply.test.mjs`, `md_files/log.md`.
- **الاختبارات:** اختبار المسار الجديد واختبارات `forum-default.test.mjs`
  نجحت (8/8)، و`git diff --check` نجح.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless.

## 2026-11-21 — تقييد أزرار تسجيل الدخول للمطور

- **السبب:** أزرار `login_url` لا تعمل إلا بنطاق مربوط بالبوت، لذلك لا ينبغي
  أن يضيفها المستخدم العادي أو يستوردها أو يحفظها في صفحة.
- **التغيير:** إخفاء خيار النوع للمستخدم العادي ورفض محاولات الإضافة/تغيير
  النوع والكتابة في بلوك الأزرار واستيراد الرسائل وحفظ صفحات Mini App؛ يسمح
  بها فقط `isDeveloper` على هوية Telegram الموثوقة. رسالة المنع العربية:
  «زر تسجيل الدخول غير متاح, لانك لست مخول لاستعماله».
- **الملفات:** `tgcloud/lib/editor-buttons.js`,
  `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/editor-core.js`,
  `tgcloud/lib/button-validation.js`, `tgcloud/lib/miniapp-bridge.js`,
  `tgcloud/lib/i18n.js`,
  `tests/serverless/large-button-block.test.mjs`,
  `tests/serverless/channel-post-edit-import.test.mjs`,
  `tests/serverless/miniapp-serverless-endpoint.test.mjs`, `md_files/log.md`.
- **الاختبارات:** الاختبارات المركزة نجحت (59/59)، و`git diff --check` نجح.
  `npm.cmd test` شغّل 485 اختباراً: نجح 484 وفشل اختبار سابق غير متعلق
  بالتغيير (`admin-stats.test.mjs` يتوقع عبارة `Golden Ticket` غير الموجودة
  في `developer.js` المحلية، كما هو موثق في سجل 2026-11-19).
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless.

## 2026-11-21 — استعادة معاينة النتيجة عند رفض نطاق Login URL

- **السبب:** رفض Telegram معاينة النتيجة كاملةً بـ`BOT_DOMAIN_INVALID` عند
  وجود زر `login_url` من نطاق غير مربوط مع البوت.
- **التغيير:** تعيد المعاينة المحاولة مرة واحدة بعد استبعاد أزرار تسجيل الدخول
  من حمولة المعاينة فقط، وتعرض إرشاد `/setdomain`؛ تبقى المسودة والأزرار
  المحفوظة دون تعديل. حُذف مثال `login_url` من دليل الأزرار، مع بقاء دعم
  نوع الزر نفسه للمحتوى الذي يدخله المستخدم.
- **الملفات:** `tgcloud/lib/editor-block-flow.js`,
  `tgcloud/lib/editor-guide.js`,
  `tests/serverless/editor-block-flow-recovery.test.mjs`,
  `tests/serverless/large-button-block.test.mjs`, `md_files/log.md`.
- **الاختبارات:** الاختبارات المركزة نجحت (28/28)، و`git diff --check` نجح.
  `npm.cmd test` شغّل 480 اختباراً: نجح 479 وفشل اختبار سابق غير متعلق
  بالتغيير (`admin-stats.test.mjs` يتوقع عبارة `Golden Ticket` غير الموجودة
  في `developer.js` المحلية، كما هو موثق في سجل 2026-11-19).
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless.

## 2026-11-19 — استعادة لوحة بلوك المحرر عند رفض نطاق تسجيل الدخول

- **السبب:** رفض Telegram تعديل لوحة إدارة البلوك بـ`BOT_DOMAIN_INVALID`
  عندما احتوت معاينة بلوك الأزرار رابط Login URL من نطاق غير مربوط عبر
  BotFather؛ كما كانت معاينة النتيجة تعرض خطأً عاماً عند غياب `file_id`
  لوسيط محفوظ.
- **التغيير:** عند رفض نطاق تسجيل الدخول تُعرض لوحة نصية قابلة للتحرير مع
  نفس أزرار الإدارة وإرشاد `/setdomain`، دون إعادة إرسال الرابط المرفوض.
  وعند غياب معرّف الملف تعرض المعاينة إرشاداً بإعادة رفع الوسيط أو حذفه،
  مع إبقاء المسودة كما هي ودون إرسال بلوك غير صالح.
- **الملفات:** `tgcloud/lib/editor-block-flow.js`,
  `tests/serverless/editor-block-flow-recovery.test.mjs`,
  `tests/serverless/large-button-block.test.mjs`,
  `tests/serverless/harness.mjs`, `md_files/log.md`.
- **الاختبارات:** الاختبارات المركزة نجحت (27/27). `npm.cmd test` شغّل
  479 اختباراً: نجح 478 وفشل اختبار واحد غير متعلق بالتغيير
  (`admin-stats.test.mjs` يتوقع عبارة `Golden Ticket` غير الموجودة في
  نسخة `developer.js` المحلية المعدلة مسبقاً). `git diff --check` نجح؛
  عدد وحدات Serverless بقي 98.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless أو تعديل بيانات إنتاج.

## 2026-11-19 — إعداد مسودة إلقاء إعلاني للبوت

- **السبب:** طلب نص عراقي تشجيعي يشرح ميزات البوت من المحرر العادي إلى
  التطبيق المصغّر، والحفظ كصفحة تفاعلية والنشر.
- **التغيير:** إنشاء `md_files/ad.md` مع شرح `/editor`، اختيار البلوكات،
  ربط الصفحات بزر CBD، متطلبات النشر، والحدود التقنية مع تنبيه بعدم تسويق
  حدود الباقات كأنها مطبقة بالكامل.
- **الملفات:** `md_files/ad.md`, `md_files/log.md`.
- **التحقق:** تمت مطابقة خطوات المحرر والحفظ والزر والنشر مع الشيفرة؛
  لا اختبارات runtime (تغيير توثيقي).
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر.

## 2026-11-19 — مزامنة خطط ووثائق المستودع مع المصدر

- **السبب:** إزالة البنود المنفذة من قوائم المستقبل، وتصحيح معلومات قديمة
  أو غير قابلة للتحقق من ملفات Markdown النشطة.
- **التغيير:** فصل تنفيذ المصدر عن النشر والقبول الحي؛ تصحيح حالة صلاحية
  الصفحات القديمة، أحداث RDB، واجهة Mini App، الجدولة، أوامر المواضيع
  والقياس؛ تحديث الخطط غير المنفذة للبحث والإحالة؛ إعادة إنشاء `soon.md`
  ببنود مفتوحة فقط؛ إصلاح رابط فهرس مكسور، واسم Worker وCron ومخططات D1.
  أُبقي الأرشيف وسجل الوقائع القديمة دون إعادة كتابة.
- **الملفات:** `docs/README.md`; `md_files/ARCHITECTURE.md`,
  `md_files/PROJECT-MAP.md`, `md_files/Referral.md`,
  `md_files/ROADMAP.md`, `md_files/search-engine.md`,
  `md_files/soon.md`, `md_files/sups.md`, `md_files/tutorial.md`,
  `md_files/docs/channel-post-edit-import-plan.md`,
  `md_files/docs/cloudflare-pages-miniapp.md`,
  `md_files/docs/cloudflare-worker-from-browser.md`,
  `md_files/docs/error-handling-audit.md`,
  `md_files/docs/forum-default.md`,
  `md_files/docs/miniapp-serverless-cloudflare-dependencies.md`,
  `md_files/docs/miniapp-serverless-migration.md`,
  `md_files/docs/premium-emoji.md`, `md_files/docs/scheduling.md`,
  `md_files/docs/serverless-0.2-phase-a.md`,
  `md_files/docs/serverless.md`,
  `md_files/docs/subscription-rollout.md`, `md_files/log.md`.
- **التحقق:** `git diff --check` وفحص الروابط المحلية في 31 ملف Markdown
  نشطاً (باستثناء الأرشيف) نجحا. لم تُشغّل اختبارات runtime لأن التغييرات
  توثيقية فقط.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو ترحيل أو
  `tgcloud push` أو تحقق نشر حي.

## 2026-11-19 — تدقيق خريطة المشروع وملفات التعريف

- **السبب:** مطابقة وصف بنية المستودع ووضع الاشتراكات مع المسارات والاختبارات
  والكود الحالي، وتسهيل الوصول إلى دليل المشروع.
- **التغيير:** تحديث `PROJECT-MAP.md` لإظهار عدد وحدات Serverless الحالي
  (98) والتنبيه إلى قربه من الحد، وتقليل قوائم الوحدات التفصيلية سريعة
  التقادم. تحديث `README.md` لتوضيح مسار Mini App المباشر إلى Serverless
  وروابط البدء والاختبارات، وتصحيح `AGENTS.md` بشأن استقبال أحداث الدفع
  ووجود سجل الاستحقاقات مع إبقاء حالة التحقق الحي غير مؤكدة.
- **الملفات:** `md_files/PROJECT-MAP.md`, `README.md`, `AGENTS.md`,
  `md_files/log.md`.
- **التحقق:** تمت مطابقة عدد الوحدات (88 ملفاً متداخلاً في `lib/`، و8
  معالجات، وendpoint واحد، و`schema.js` = 98)، وعدد الاختبارات النشطة
  (66 ملف اختبار) والأرشيف (58 ملف Python نصي) مع الملفات الموجودة.
  تغييرات توثيق فقط؛ لا اختبارات تشغيلية.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر أو ترحيل.

## 2026-11-18 — اختبار توافق وسم مزامنة RDB

- **السبب:** تأكيد قبول HELLO ACK القديم بلا الوسم الاختياري، إلى جانب ACK
  الموسوم الذي يرسله Rich Donate.
- **التغيير:** إضافة اختبار يثبت أن ACK غير الموسوم يثبت `from.id` نفسه؛
  توضيح أن الوسم بيانات نقل اختيارية ولا يغيّر حدث `rich-donate/1`.
- **الملفات:** `tests/serverless/rich-donate-b2b.test.mjs`,
  `md_files/docs/subscription-rollout.md`, `md_files/log.md`.
- **الاختبارات:** `node --experimental-vm-modules --test
  tests/serverless/rich-donate-b2b.test.mjs` نجح (12/12).
- **GitHub/النشر:** تغييرات اختبار وتوثيق محلية فقط؛ لا commit أو push أو
  نشر. المصافحة الحية ما زالت غير مثبتة.

## 2026-11-18 — إضافة خريطة مبسطة لبنية المشروع

- **السبب:** تسهيل فهم المجلدات ومسارات البيانات والنشر لمن يبدأ من الصفر.
- **التغيير:** إضافة رسم تدفق وشجرة ملفات وشرح عربي مبسط يفرّق بين
  Telegram Serverless وMini App وCloudflare وD1 وWorker والاختبارات
  والأرشيف؛ ربط الخريطة بفهرس الوثائق، مع توضيح المجلدات المحلية والقديمة
  التي لا تمثل مصدر التشغيل الحالي.
- **الملفات:** `md_files/PROJECT-MAP.md`, `docs/README.md`, `md_files/log.md`.
- **التحقق:** توثيق فقط؛ لا حاجة لاختبارات تشغيلية. فُحصت بنية المجلدات
  والوثائق المشار إليها، ثم `git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر أو ترحيل.

## 2026-11-18 — وسم إشارات الجسر والتذكيرات

- **السبب:** كانت رسائل التحكم والتذكير في مجموعة الجسر متشابهة ويصعب تمييز
  وظيفتها من الأمر وحده.
- **التغيير:** إضافة وسوم عربية لإشارات الجدولة والبث والاشتراكات ومزامنة
  Rich Donate وصفحات Mini App وربط الجسر، دون تغيير حقول RCB1 التشغيلية أو
  محتوى المنشورات. أضيفت اختبارات للتحقق من الوسوم وقبولها عبر parsers.
- **التوافق الخارجي:** أوامر `/rdb_hello_v1` و`/rdb_sync_v1` و`/rdb_ack_v1`
  ترسل الآن اللاحقة `#مزامنة_ريتش_دونيت`. يلزم تحديث Rich Donate لقبولها
  وإرجاع HELLO ACK موسوم؛ عقد الدفع وحدث الشراء لم يتغيرا. لا تنشر هذه
  الأوامر قبل تحقق التوافق من الطرف الآخر.
- **الملفات:** `workers/schedule-reminders/worker.js`,
  `functions/_lib/b2b-bridge.js`, `functions/_lib/scheduling-reminders.js`,
  `tgcloud/lib/developer.js`, `tgcloud/lib/editor-subscriptions.js`,
  `tgcloud/lib/golden-announcements.js`, `tgcloud/lib/golden-gifts.js`,
  `tgcloud/lib/scheduled-publish.js`, `tgcloud/lib/subscription-reminders.js`,
  `tests/serverless/broadcast-control.test.mjs`,
  `tests/serverless/developer-panel.test.mjs`,
  `tests/serverless/golden-announcements.test.mjs`,
  `tests/serverless/golden-gifts.test.mjs`,
  `tests/serverless/rich-donate-b2b.test.mjs`,
  `tests/serverless/scheduling-reminders.test.mjs`,
  `tests/serverless/subscription-reminders.test.mjs`,
  `tests/serverless/subscription-schedule.test.mjs`,
  `md_files/docs/scheduling.md`, `md_files/docs/subscription-rollout.md`.
- **التحقق:** نجحت الاختبارات المركزة ذات الصلة (82/82). لم يُنفذ اختبار
  حي للجسر أو توافق Rich Donate بعد.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram
  Serverless أو Cloudflare. لا Migration أو تعديل بيانات إنتاج. عدد وحدات
  Serverless لم يتغير، ولم يضف العمل وحدة runtime جديدة.

## 2026-11-18 — إيقاف إشارات البث بعد اكتمال الحملة

- **السبب:** كان Worker يرسل `/rcb_broadcast_tick` كل دقيقة دون قراءة حالة
  الإذاعة؛ حذف الرسالة بعد وصولها أخفى التراكم لكنه لم يوقف مصدر الإرسال.
- **التغيير:** عند بدء الإذاعة/إنهائها يرسل Serverless انتقال الحالة عبر
  مجموعة RCB1. يقبله Cloudflare فقط بعد تحقق Webhook Telegram والمجموعة
  الدقيقة وهوية بوت المحرر المثبتة، ثم يحفظ في D1 بتاً للحالة ورقم ترتيب فقط؛
  لا يُحفظ محتوى الرسالة أو الجمهور أو معرّف الحملة. Worker لا يرسل ticks
  عند غياب الحالة أو كونها متوقفة. فشل التفعيل يمنع بدء الإرسال، وتُعاد
  محاولة إشارة الإيقاف إذا وصل tick متبقٍ بعد الإنهاء.
- **الملفات:** `tgcloud/lib/developer.js`,
  `workers/schedule-reminders/worker.js`,
  `functions/_lib/broadcast-control.js`, `functions/_lib/b2b-bridge.js`,
  `functions/miniapp/api/bridge/webhook.js`, `cloudflare/d1/schema.sql`,
  `cloudflare/d1/migrations/0003-broadcast-tick-control.sql`,
  `tests/serverless/broadcast-control.test.mjs`,
  `tests/serverless/developer-panel.test.mjs`,
  `md_files/docs/scheduling.md`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة للبث والتحكم والجسر (38/38)، وفحوص
  `node --check` للملفات المعدلة و`git diff --check`. عدد وحدات Telegram
  Serverless بقي 98؛ لا وحدة runtime جديدة.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو Migration أو نشر.
  يتطلب الإتاحة تطبيق Migration `0003` ثم نشر Pages/Worker وServerless،
  وتفعيل Bot-to-Bot Mode مع صلاحية حذف رسائل التحكم لبوت الريلاي. لم يُضف
  سر مشترك؛ يعتمد المسار على تحقق Webhook وهوية RCB1 المثبتة.

## 2026-11-18 — استكمال إذاعة المطور وتنظيف رسائل الجسر

- **السبب:** كانت إشارة البث الدورية تبقى في مجموعة الجسر، والإذاعة لم تشمل
  القنوات والمجموعات المكتشفة مستقبلاً، كما احتاجت نتائجها إلى توضيح رفض
  Telegram واستثناء الوجهات التي لن تنجح محاولتها مجدداً.
- **التغيير:** حذف إشارات RCB1 بعد معالجتها، وتنظيف طلب Rich Donate السابق
  عند تكراره/تأكيد الهوية. تضمين قنوات ومجموعات البوت المشرف عليها التي
  اكتُشفت بعد تفعيل الميزة؛ تخطي مشتركي `@RichCustomize` في الرسائل الخاصة،
  واستثناء حسابات البوتات والوجهات ذات رفض Telegram النهائي من الإذاعات
  المستقبلية. تقارير الإذاعة تعرض أسباب الإخفاق والمعرّفات، ولا ترسل إشعار
  الإكمال إلا بعد إنهاء صفحات التقرير؛ توضح صراحةً إن كان البث أُلغي أو توقف.
  حد الإرسال 20 وجهة/دقيقة، ولا تُعاد النتائج الملتبسة عميانياً.
- **الخصوصية والقيود:** التسجيل للمجموعات/القنوات يبدأ بعد نشر التغيير، ولا
  يجري استيراد الوجهات القديمة. يتطلب تخطي المشتركين أن يكون البوت مشرفاً في
  `@RichCustomize`. حذف رسائل الإشارات وطلبات Rich Donate يتطلب صلاحية
  `can_delete_messages` في مجموعة الجسر؛ عند غيابها تسجل أخطاء التنظيف وقد
  تبقى الرسائل. الجداول `developer_broadcast_chats` و
  `developer_broadcast_exclusions` تتطلب Migration Serverless قبل النشر.
- **الملفات:** `tgcloud/lib/developer.js`, `tgcloud/lib/miniapp-bridge.js`,
  `tgcloud/lib/editor-subscriptions.js`, `tgcloud/lib/publish.js`,
  `tgcloud/schema.js`, `tgcloud/handlers/message.js`,
  `tests/serverless/developer-panel.test.mjs`,
  `tests/serverless/rich-donate-b2b.test.mjs`,
  `tests/serverless/harness.mjs`, `tgcloud/lib/privacy.js`,
  `md_files/docs/scheduling.md`, `md_files/log.md`.
- **التحقق:** نجح الاختبار المركز `node --experimental-vm-modules --test
  tests/serverless/developer-panel.test.mjs
  tests/serverless/rich-donate-b2b.test.mjs` (32/32)، و`git diff --check`.
  فحوص الخطة وأصول Mini App في `npm.cmd run test:ci` نجحت، لكن فشل اختبار
  غير متعلق بالبث في
  `tests/serverless/admin-stats.test.mjs`: يتوقع نص `Golden Ticket` غير
  الموجود في لوحة المطور الحالية؛ وتؤكد نسخة `HEAD` السابقة أن النص غير
  موجود أساساً. لم يتغير الاختبار أو هذا النص ضمن العمل.
  عدد وحدات النشر 98، دون إضافة وحدة runtime.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push. لم تُطبّق Migration
  أو يُنشر Telegram Serverless أو Worker، ولم تُنفذ عمليات إنتاج. لا يتطلب
  Worker تغييراً لهذه المعالجة. يلزم من المالك ترحيل المخطط ثم نشر Serverless
  والتحقق الحي من صلاحيات حذف الرسائل وعضوية القناة الرسمية.

## 2026-11-18 — تبسيط لوحة المطور ونقل الأزرار إلى لوحة Inline

- **السبب:** كانت إجراءات المطور مزدحمة داخل جسم الرسالة الغنية، بينما لوحة Inline لا تعرض إلا أزراراً عامة؛ تكررت الأزرار وكبر حجم الواجهة.
- **التغيير:** تقسيم القائمة إلى أربعة أقسام رئيسية (صفّان) للإحصائيات والإذاعة والنسخ والأدوات، وإضافة قوائم فرعية مختصرة. نقل إجراءات الشاشة إلى لوحة Telegram Inline فقط، وتوحيد الألوان حسب الإجراء: أساسي للتنقل، أخضر للتنفيذ، وأحمر للإلغاء/التعطيل. إبقاء التأكيد والإلغاء منفصلين في خطوات الاستيراد والإذاعة، وإزالة الأزرار المكررة من الرسالة الغنية.
- **الملفات:** `tgcloud/lib/developer.js`, `tests/serverless/developer-panel.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check` للملفين المعدلين، والاختبار المركز `tests/serverless/developer-panel.test.mjs` (16/16)، و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram Serverless/Cloudflare، ولا Migration أو تعديل بيانات إنتاج.

## 2026-11-18 — تبسيط لوحة المطور ونقل الأزرار إلى لوحة Inline

- **السبب:** كانت إجراءات المطور مزدحمة داخل جسم الرسالة الغنية، بينما لوحة Inline لا تعرض إلا أزراراً عامة؛ تكررت الأزرار وكبر حجم الواجهة.
- **التغيير:** تقسيم القائمة إلى أربعة أقسام رئيسية (صفّان) للإحصائيات والإذاعة والنسخ والأدوات، وإضافة قوائم فرعية مختصرة. نقل إجراءات الشاشة إلى لوحة Telegram Inline فقط، وتوحيد الألوان حسب الإجراء: أساسي للتنقل، أخضر للتنفيذ، وأحمر للإلغاء/التعطيل. إبقاء التأكيد والإلغاء منفصلين في خطوات الاستيراد والإذاعة، وإزالة الأزرار المكررة من الرسالة الغنية.
- **الملفات:** `tgcloud/lib/developer.js`, `tests/serverless/developer-panel.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check` للملفين المعدلين، والاختبار المركز `tests/serverless/developer-panel.test.mjs` (16/16)، و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram Serverless/Cloudflare، ولا Migration أو تعديل بيانات إنتاج.

## 2026-11-18 — إضافة فحص تقدم إذاعة المطور

- **السبب:** لوحة المطور تعرض أعداد الإذاعة دون نسبة تقدم أو إجراء مباشر لفحص حالة الإذاعة الحالية.
- **التغيير:** إضافة زر خاص يفحص أحدث حالة للإذاعة ويرسل للمطور تقريراً خاصاً بعدد المستهدفين، ونسبة ومعيار التقدم، والمقبول والفاشل وغير المؤكد والمتبقي، مع إمكانية تحديث التقرير. لا يتغير سلوك الإرسال أو إعادة المحاولة.
- **الملفات:** `tgcloud/lib/developer.js`, `tests/serverless/developer-panel.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check` للملفين المعدلين، والاختبار المركز `tests/serverless/developer-panel.test.mjs` (15/15)، و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram Serverless/Cloudflare، ولا Migration أو تعديل بيانات إنتاج.

## 2026-11-18 — نشر إصلاح إضافة الإيموجي إلى Telegram Cloud

- **التغيير:** نُشر تحديث Mini App الذي يتحقق من قائمة الحزم المحفوظة قبل الإضافة مجدداً بعد تعذر النقل. اقتصر الرفع على ملف المحوّل وملف HTML الذي يحدّث رقم النسخة؛ لم تُرفع وحدات Telegram Serverless.
- **الملفات المرفوعة:** `app/miniapp_static/apple_emoji_picker.js`, `app/miniapp_static/editor.html`.
- **التحقق:** رفع Telegram Cloud ملفين (89.4 KB). أظهر `tgcloud status` المراجعة 189 و70 ملفاً ثابتاً «Up to date». جُلبت النسخة الحية من `apple_emoji_picker.js` و`editor.html` وتأكد وجود تعديل الاستعادة ورقم النسخة `0.3.87`.
- **GitHub/النشر:** نُشر Mini App إلى Telegram Cloud فقط؛ لا commit أو push إلى GitHub، ولا نشر Cloudflare أو تغيير في وحدات Serverless.

## 2026-11-17 — استعادة إضافة حزمة الإيموجي بعد فشل النقل

- **السبب:** قد ينقطع رد إضافة حزمة الإيموجي بعد أن يسجلها Serverless؛ إعادة المحاولة مباشرة لا تتحقق من الحالة المحفوظة أولاً.
- **التغيير:** قبل الإضافة، يحدّث Mini App قائمة الحزم الموثوقة؛ إذا كانت الحزمة المطلوبة مسجلة بالفعل، يستعيد بياناتها ويعرضها بدلاً من إرسال إضافة مكررة. بقي حد Free للمرفقات 10 كما هو؛ محاولة 11 مرفقاً تتجاوز الحد ولا تمثل عطلاً.
- **الملفات:** `app/miniapp_static/apple_emoji_picker.js`, `app/miniapp_static/editor.html`, `tests/serverless/miniapp-custom-emoji-code.test.mjs`, `tests/serverless/miniapp-custom-emoji.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت `npm.cmd run test:ci` (461/461 اختباراً، فحص الخطة، و60 أصل Mini App) و`git diff --check`. محاكاة محلية فقط.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push. لم يُنشر Mini App على Cloudflare أو Telegram Serverless.

## 2026-11-17 — منع اضطراب الكتابة أثناء تحرير النص في Mini App

- **السبب:** كان محوّل الإيموجي يعيد ضبط تحديد النص حتى عندما لم يكن كتالوج الإيموجي جاهزاً ولم يتغير محتوى المحرر. إعادة التحديد بعد كل إدخال تقطع تركيب لوحة المفاتيح على الهاتف وقد تكرر الحروف أو تفسد الكتابة والحذف.
- **التغيير:** إلغاء أي استعادة لموضع المؤشر قبل تحميل الكتالوج، وتعطيل تحويل النص أثناء تركيب IME وإعادة جدولته بعد انتهائه. حُدّث رقم نسخة ملف المحوّل لتفادي cache قديم.
- **الملفات:** `app/miniapp_static/apple_inline_emoji.js`, `app/miniapp_static/editor.html`, `tests/serverless/miniapp-custom-emoji-code.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت `npm.cmd run test:ci` (فحوص الخطة و60 أصل Mini App و460/460 اختباراً)، والاختبارات المركزة (10/10)، و`node --check` و`git diff --check`. لا يغني الاختبار المحلي عن تجربة الكتابة والحذف على Android Telegram WebView.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push. لم يُنشر Mini App على Cloudflare؛ يلزم النشر وقبول الكتابة والحذف على Android Telegram WebView.

## 2026-11-17 — استكمال تقرير نتائج إذاعة المطور

- **السبب:** كان البث يعرض أعداداً إجمالية فقط ولا يحتفظ بمعرّف كل مستلم تعذر الوصول إليه أو نتيجة إرساله الملتبسة؛ كما لم يكن تقرير الإنهاء مضموناً عند تعذر إرسال إشعار المطور.
- **التغيير:** توحيد جمهور العدّ والإرسال ليشمل معرّفات الاستخدام والاشتراكات والهدايا ومالكي الصفحات وجلسات المحرر. حفظ نتائج الفشل/الالتباس على دفعات قابلة للاستعادة، ثم إرسال ملخص خاص وقائمة TXT بمعرّف كل مستخدم وسبب التعذر. يعاد إرسال التقرير بعد أخطاء Telegram مع تسجيلها في قناة الأخطاء، وتنتج الإذاعة الملغاة أو المتوقفة بسبب رسالة المصدر تقريراً نهائياً أيضاً. لا يُحفظ محتوى الرسالة داخل التقرير. بقي حد الإرسال 20 مستلماً في الدقيقة؛ مليون مستلم يعني نظرياً نحو 34.7 يوماً متواصلة قبل احتساب إعادة المحاولة، وليس ذلك ادعاءً عن سعة الإنتاج.
- **الملفات:** `tgcloud/lib/developer.js`, `tests/serverless/developer-panel.test.mjs`, `tests/serverless/harness.mjs`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المركزة للبث والتقرير والإلغاء (7/7)، و`npm.cmd test` (459/459)، وفحوص `node --check` للملفات المعدلة و`git diff --check`. الاختبارات محاكاة محلية؛ لا تثبت قبول Telegram الفعلي أو أداء قاعدة الإنتاج.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push. لم يُنشر Telegram Serverless أو Worker، ولم تُنفذ Migration أو عمليات إنتاج. المالك سيتولى النشر والتحقق الحي.

## 2026-11-17 — قبول الرسائل المحوّلة وإصلاح عرض اقتباسات Mini App

- **السبب:** مسار بث المطور لا يعتبر `rich_message` وحده محتوى قابلاً للنسخ، فتُرفض بعض الرسائل المنسقة المحوّلة من مستخدم أو بوت أو قناة. كما أن تنظيف HTML في Mini App كان يحذف فواصل فقرات الاقتباس، وفشل فتح المسودة كان يُلتقط دون إرساله إلى قناة الأخطاء.
- **التغيير:** قبول الرسائل الغنية المحوّلة مع نسخها من محادثة المطور الخاصة للحفاظ على تنسيق Telegram أياً كان مصدر التحويل. ربط رفض/تعذر نسخ المصدر وأخطاء تسليم البث غير المتوقعة بسجل الأخطاء مع معرفات وسياق محدودين دون محتوى الرسالة. يحافظ تنظيف HTML على فواصل الكتل كأسطر مع بقاء تنظيف الوسوم والروابط، وتُرسل أخطاء فتح/عرض المسودة إلى مرحّل أخطاء Mini App. تحديث cache-busting للملفات الثابتة.
- **الملفات:** `tgcloud/lib/developer.js`, `app/miniapp_static/app.js`, `app/miniapp_static/inline_text_tools.js`, `app/miniapp_static/editor.html`, `tests/serverless/developer-panel.test.mjs`, `tests/serverless/channel-post-edit-import.test.mjs`, `tests/serverless/miniapp-inline-button-selection.test.mjs`, `md_files/docs/channel-post-edit-import-plan.md`, `md_files/log.md`.
- **التحقق:** نجح `npm.cmd run test:ci` (فحوص الخطة و60 أصل Mini App، و456/456 اختباراً)، والاختبارات المركزة للبث واستيراد Mini App (32/32)، و`node --check` و`git diff --check`. لم تُضف وحدة runtime جديدة.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push. لم يُنشر Telegram Serverless أو Mini App، ولا يثبت الاختبار المحلي سلوك Bot API أو العرض داخل Telegram فعلياً.

## 2026-11-17 — تحسين إحصاءات المستخدمين وإضافة إذاعة المطور

- **السبب:** عرض أعداد المستخدمين بتمييز أوضح، وإتاحة إرسال إعلان منسق إلى الحسابات التي يعرفها البوت دون نقل محتوى الرسالة أو جمهورها إلى Cloudflare.
- **التغيير:** إضافة تفاصيل «بدأوا الخاص» مقابل السجلات القديمة غير المؤكدة، وعدّ صفحات المستخدمين في استعلام مجمّع. لوحة المطور تقبل رسالة نصية منسقة أو وسيطاً قابلاً للنسخ وتطلب تأكيد العدد قبل الإرسال؛ تحفظ Serverless المحتوى والمؤشر والجمهور، ويعالج Worker دفعة من 20 حساباً في الدقيقة بإشارة RCB1 تحمل رقم الدقيقة فقط. أضيفت حالات إيقاف/تقرير، وتأجيل 429، وإظهار الإرسال الملتبس كغير مؤكد بدلاً من إعادة المحاولة العمياء.
- **حدود معروفة:** الجمهور اتحاد معرّفات الاستخدام والاشتراكات والهدايا وقت التأكيد، ويشمل سجلات قديمة قد تكون تفاعلت في مجموعة فقط. `private_seen_at` لا يصنف التاريخ بأثر رجعي. قبول Telegram لا يثبت التسليم أو القراءة؛ لا توجد اختبارات حمل/تحمل أو تحقق إنتاجي.
- **الملفات:** `tgcloud/lib/developer.js`, `tgcloud/lib/miniapp-bridge.js`, `tgcloud/lib/usage-stats.js`, `tgcloud/lib/admin-stats.js`, `tgcloud/schema.js`, `tgcloud/handlers/message.js`, `tgcloud/handlers/callback_query.js`, `workers/schedule-reminders/worker.js`, `tests/serverless/developer-panel.test.mjs`, `tests/serverless/user-stats.test.mjs`, `tests/serverless/rich-donate-b2b.test.mjs`, `tests/serverless/subscription-schedule.test.mjs`, `tests/serverless/harness.mjs`, `md_files/docs/scheduling.md`, `md_files/log.md`.
- **التحقق:** نجح `npm.cmd run test:ci` (452/452؛ فحوص الخطط و60 أصل Mini App)، واختبارات البث والجسر المستهدفة (20/20)، وفحوص `node --check` للملفات runtime المعدلة و`git diff --check`. عدد وحدات Serverless لم يزد؛ لم تُضف وحدة جديدة.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push. لم تُطبّق Migration حقل `private_seen_at` والفهرس، ولم يُنشر Serverless أو Worker؛ لا يمكن استخدام الميزة قبل الترحيل والنشر والتحقق الحي. لا تغيير مطلوب في عقد أو مستودع `ihhaiq/richDonate`.

## 2026-11-17 — الحفاظ على أزرار callback عند تعديل منشور قناة

- **السبب:** عند تحويل منشور قناة، قد لا يتضمن التحديث المُحوّل لوحة الأزرار الأصلية. كان مسار تعديل المنشور يرسل لوحة فارغة فيحذف أزرار `CBD` و`callback_data` الأصلية.
- **التغيير:** حفظ لقطة داخلية لأزرار المنشور المستوردة، وعدم إرسال `reply_markup` ما دامت الأزرار لم تتغير؛ Telegram يبقي اللوحة الحالية عند تعديل النص دون تمريرها. إذا عدّل المستخدم الأزرار، تُرسل اللوحة الجديدة بقيم callback كما أدخلها. لا تُعاد بيانات الأزرار الأصلية في طلب تعديل النص ما دامت دون تغيير، ولا تُضاف إلى رسائل أو سجلات.
- **الملفات:** `tgcloud/lib/editor-core.js`, `tests/serverless/channel-post-edit-import.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات مسار منشورات القنوات المستهدفة (19/19)؛ يشمل ذلك عدم حذف لوحة غير موجودة في النسخة المحوّلة، عدم إعادة إرسال callbacks دون تعديل، وتطبيق callback المعدّل كما هو. لم يُنشر التغيير.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram Serverless أو migration.

## 2026-11-17 — فتح المنشور المحوّل في التطبيق المصغر كمسودة

- **السبب:** كان تحويل منشور القناة يتيح فتحه في محرر البوت أو استيراده، دون خيار استخدام واجهة Mini App.
- **التغيير:** إضافة زر «فتح في التطبيق المصغر» إلى خيارات منشور القناة. يمرر الرابط رمزاً عشوائياً قصير الصلاحية فقط؛ يتحقق Serverless من هوية Telegram والمالك والرمز قبل إعادة محتوى المسودة، ثم يفتح Mini App المحتوى بعنوان «بدون عنوان» ومن دون `page_id` أو حفظ تلقائي. يستمر التطبيق في تحميل الصفحات المحفوظة عند بدء التشغيل، وتبقى صلاحية الرمز ١٥ دقيقة. أضيفت ترجمات الزر للغات المدعومة دون تعديل مخطط البيانات أو إنشاء وحدة runtime جديدة.
- **الملفات:** `tgcloud/lib/editor-core.js`, `tgcloud/lib/miniapp-bridge.js`, `tgcloud/lib/i18n.js`, `app/miniapp_static/app.js`, `app/miniapp_static/miniapp_serverless_api.js`, `app/miniapp_static/editor.html`, `tests/serverless/channel-post-edit-import.test.mjs`, `md_files/docs/channel-post-edit-import-plan.md`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المستهدفة (22/22) ومجموعة Serverless الكاملة `npm.cmd test` (444/444)، و`npm.cmd run check:miniapp` (60 asset)، وفحوص `node --check` و`git diff --check`. عدد وحدات Telegram Serverless هو 98 من 100.
- **GitHub/النشر:** لا commit أو push لـGitHub. حاولنا `tgcloud push` للملفات الثلاثة المعدلة ونسخة Mini App المبنية؛ رفض CLI تمرير ملفات static منفردة، ثم انتهت مهلة الاتصال بـ`https://cloud.telegram.org` قبل إتمام الرفع. أكد `tgcloud status` بقاء Local revision 183 وثلاثة ملفات Serverless وثلاثة أصول Mini App كتغييرات معلقة. لا migration أو نشر Cloudflare؛ يلزم إعادة المحاولة عند عودة اتصال Telegram Cloud.

## 2026-11-16 — تفكيك معالج إجراءات منشور القناة

- **السبب:** كان `handleEditorChannelPostCallback` يجمع التحقق من الرسالة والصلاحيات ومسارات الاختيار والإغلاق والتأكيد وتعديل المنشور في دالة طويلة متشعبة؛ يصعّب ذلك مراجعة كل انتقال وحماية ترتيب التحقق.
- **التغيير:** فصل توجيه الأزرار والتحقق من معرّف الرسالة ومسارات الإغلاق/الاستيراد/التأكيد/التطبيق إلى دوال صغيرة، مع إبقاء ترتيب التحقق من الصلاحيات وتحديثات الجلسة وطلبات Telegram كما كان. صار المعالج الرئيسي ٤١ سطراً، وأطول مسار مساعد ٥٤ سطراً. لم تُضف وحدة أو تتغير واجهات التخزين/API.
- **الملفات:** `tgcloud/lib/editor-core.js`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات مسار منشورات القنوات (15/15)، ومجموعة Serverless الكاملة `npm.cmd test` (442/442)، و`node --check tgcloud/lib/editor-core.js` و`git diff --check`. عدد وحدات Telegram Serverless بقي 98 من 100.
- **GitHub/النشر:** تغيير محلي فقط؛ لا commit أو push أو نشر Telegram Serverless.

## 2026-11-16 — توضيح إدخال وتبديل حالات قائمة المهام

- **السبب:** لم يكن واضحاً للمستخدم كيف يضيف مهمة منجزة، كما لم تبيّن أزرار إعدادات البلوك حالة كل مهمة بوضوح.
- **التغيير:** توضيح أن كل مهمة تُكتب في سطر، وأن المهمة المنجزة تبدأ بـ`[x]` أو `✅` أو `☑️`، عند إنشاء القائمة أو تعديلها. إضافة تلميح إعدادات يشرح الضغط على زر المهمة للتبديل؛ الأزرار تعرض «منجزة/غير منجزة» في النص، وتظهر المنجزة باللون الأخضر مع بقاء الرسالة قائمة مهام أصلية.
- **الملفات:** `tgcloud/lib/i18n.js`, `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/editor-block-ui.js`, `tests/serverless/checklist.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات قائمة المهام (3/3)، ومجموعة Serverless الكاملة `npm.cmd test` (442/442)، وفحصا `npm.cmd run check:plans` و`npm.cmd run check:miniapp` (60 asset)، وفحوص `node --check` و`git diff --check`. عدد وحدات Telegram Serverless هو 98 من 100.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram Serverless. يلزم نشر كود Serverless لرؤية الإرشادات والأزرار المعدلة في البوت.

## 2026-11-16 — تصحيح عرض قائمة المهام وإزالة زر الحالة غير الصالح

- **السبب:** أُضيف زر غني داخل RichText لعنصر القائمة، وهو ليس طريقة صالحة لتغيير حالة checklist في Rich Message؛ كما أُزيلت حقول `has_checkbox` و`is_checked` من الحمولة. أدى الضغط على الزر إلى تمرير بنية Rich Message غير صالحة ورفضها Telegram (`Can't find field "type"`)، وتحولت القائمة إلى نص وأزرار خلاف المطلوب.
- **التغيير:** إبقاء القائمة كنوع `list` أصلي وتمرير `has_checkbox` و`is_checked` دون تعديل، وإزالة callbacks التي تعدّل الرسالة المنشورة. تبديل الحالة يظل من إعدادات البلوك (`r:ct`)، وتظهر النتيجة في معاينة Rich Message. الزر القديم `r:task` يعرض تنبيهاً واضحاً بدلاً من محاولة تعديل رسالة. أضيفت اختبارات تثبت نوع القائمة وحالة checkbox والنص وعدم وجود callback button في الحمولة.
- **الملفات:** `tgcloud/lib/editor-renderer.js`, `tgcloud/lib/page-navigation.js`, `tests/serverless/checklist.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح اختبار قائمة المهام (2/2)، ومجموعة Serverless الكاملة `npm.cmd test` (441/441)، وفحوص `node --check` و`git diff --check`. لم يثبت بعد Bot API الحي أن نسخة النشر المصححة تعمل.
- **GitHub/النشر:** التصحيح محلي فقط؛ لم ننفذ commit أو push أو نشر Telegram Serverless. يتطلب استبدال النسخة المنشورة بملفات Telegram Serverless المصححة.

## 2026-11-16 — منع تكرار مطالبة ألبوم عرض الشرائح

- **السبب:** يرسل Telegram كل صورة في الألبوم كتحديث مستقل. تكرار المطالبات عولج بتحديث مطالبة واحدة، لكن زر الإنهاء كان يرفض الطلب إذا ضغطه المستخدم خلال ثانية من آخر صورة؛ ظهرت للمستخدم العربي رسالة «إعدادات · album» بسبب مسار الترجمة الاحتياطي.
- **التغيير:** عند وصول صورة ضمن ألبوم، يحذف البوت رسالة الصورة ويحدّث مطالبة واحدة بالعدد وأزرار الإنهاء. عند الضغط على الإنهاء ينتظر اكتمال تجميع الألبوم حتى 2.5 ثانية، ثم يحفظ الصور بالترتيب. أضيف تعريب واضح لحالة التأخر واختبار انحدار يضغط الإنهاء دون فرض انتظار مسبق.
- **الملفات:** `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/main-ar-source.js`, `tests/serverless/editor-block-actions.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح اختبارا عرض الشرائح المستهدفان (2/2)، ومجموعة Serverless الكاملة `npm.cmd test` (440/440)، وفحوص `node --check` و`git diff --check`. عُرّف مصدر التنبيه من مسار رد الزر والترجمة الاحتياطية، ثم أضيف انتظار واختبار للإنهاء الفوري بعد وصول الصور.
- **GitHub/النشر:** تغييرات محلية فقط؛ لم ننفذ commit أو push أو نشر Telegram Serverless. يتطلب ظهور الإصلاح نشر `tgcloud/lib/editor-extra-blocks.js` من جهة المالك.

## 2026-11-16 — إصلاح معاينة وسائط الاقتباس

- **السبب:** كان Mini App يعرض نص الاقتباس واسم المؤلف فقط، ولا يقرأ الوسائط المتداخلة المخزنة في `native_data.blocks` أو `media_children`. كما كان تعديل نص اقتباس Native يعيد بناء محتواه دون الحفاظ على بلوكاته غير النصية.
- **التغيير:** استخراج وسائط الاقتباس الأصلية ووسائط الاقتباس المحررة وعرض معايناتها داخل الاقتباس. الحفاظ على البلوكات المتداخلة غير النصية عند تعديل الاقتباس المستورد.
- **الملفات:** `app/miniapp_static/app.js`, `app/miniapp_static/live_preview.js`, `app/miniapp_static/media_upload.js`, `app/miniapp_static/editor.html`, `tgcloud/lib/editor-renderer.js`, `tests/serverless/channel-post-edit-import.test.mjs`, `tests/serverless/premium-emoji.test.mjs`, `md_files/docs/channel-post-edit-import-plan.md`, `md_files/log.md`.
- **التحقق:** نجحت مجموعة Serverless الكاملة `npm.cmd test` (439/439)، و`npm.cmd run check:miniapp` (60 asset)، وفحوص `node --check` و`git diff --check`. بُنيت أصول Telegram Serverless محلياً؛ لا يثبت البناء وحده نشرها.
- **GitHub/النشر:** تغييرات محلية فقط؛ لم ننفذ `tgcloud push` أو migration. يلزم بناء الأصول الثابتة ثم نشر الملفات المعدلة عبر Telegram Serverless قبل ظهور الإصلاح للمستخدمين.

## 2026-11-15 — التحقق من نشر إصلاح عرض منشور القناة في Mini App

- **السبب:** يخزن الاستيراد نص المنشور ككتل `text` وخلايا الجدول الأصلي في `native_data.cells`، بينما كان العرض يتوقع فقرات `paragraph` وصفوف `rows`.
- **التغيير:** إضافة تهيئة صفوف الجداول المستوردة للعرض العلوي والمتداخل، وتحديث cache-busting لملفات `app.js` و`live_preview.js` و`details_nested_editor.js`. يحافظ المسار على الخلايا/التنسيقات الأصلية حتى يبدأ المستخدم بالتعديل.
- **الملفات:** `app/miniapp_static/app.js`, `app/miniapp_static/live_preview.js`, `app/miniapp_static/details_nested_editor.js`, `app/miniapp_static/editor.html`, `tests/serverless/channel-post-edit-import.test.mjs`, `md_files/docs/channel-post-edit-import-plan.md`, `md_files/log.md`.
- **التحقق:** نجحت الاختبارات المستهدفة (27/27)، ومجموعة Serverless الكاملة `npm.cmd test` (438/438)، و`npm.cmd run check:miniapp` (60 asset)، وفحوص `node --check` و`git diff --check`. عند التحقق الحي، أعادت صفحة `/editor` وملفات JS الثلاثة بإصدارات cache-busting المطلوبة HTTP 200، واحتوت على معالجة `text` ومساعد صفوف الجدول. أظهر `npx.cmd tgcloud status` المراجعة 174، وWebhook متزامناً، و70 ملفاً ثابتاً دون تغييرات معلقة.
- **GitHub/النشر:** الإصلاح موجود بالفعل على Telegram Serverless عند المراجعة 174؛ لم ننفذ `push` إضافياً في هذه الجلسة لأن النسخة الحية كانت مطابقة. لم يُجر اختبار قبول داخل تطبيق Telegram باستخدام الصفحة المحفوظة نفسها.

## 2026-11-15 — إصلاح عرض نص منشور القناة ومعالجة رفض فحص العضوية

- **السبب:** كان مستورد الرسائل الغنية ينتج كتلة `text` الداخلية، لكن Mini App لم يعرضها كنص، فظهرت كعنصر وسائط بعنوان `text` وعدّاد صفر. كذلك كان رفض Telegram المتوقع `member list is inaccessible` أثناء فحص صلاحية القناة يُسجّل كخطأ تقني غير مصنف.
- **التغيير:** دعم عرض `text` كمحرر فقرة في مساري Mini App مع اسم محلي للفقرة؛ فحص صلاحية البوت قبل استعلام المستخدم؛ عند تعذر قراءة قائمة أعضاء القناة يفشل خيار تعديل المنشور مغلقاً مع إبقاء الاستيراد، دون تسجيل إنذار تقني غير متوقع. أضيفت اختبارات انحدار للمسارين.
- **الملفات:** `tgcloud/lib/editor-core.js`, `app/miniapp_static/app.js`, `app/miniapp_static/live_preview.js`, `tests/serverless/harness.mjs`, `tests/serverless/channel-post-edit-import.test.mjs`, `md_files/docs/channel-post-edit-import-plan.md`, `md_files/log.md`.
- **التحقق:** نجح اختبار المسار وMini App المستهدف (16/16)، ومجموعة Serverless الكاملة `npm.cmd test` (437/437)، و`npm.cmd run check:miniapp` (60 asset)، و`node --check` للملفات المعدلة و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لم يُنفذ commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — فتح صفحات الضيف برسائل مؤقتة

- **السبب:** أضاف Bot API إرسال ردود مؤقتة مرتبطة باستعلامات الأزرار دون توجيهها إلى الخاص، ما يسمح بفتح صفحات Guest مباشرة في المحادثة الأصلية.
- **التغيير:** استبدال إرسال صفحات CBD إلى الخاص أو إلى المحادثة العادية برد `sendRichMessage` مؤقت يستعمل `callback_query_id` دون `chat_id` أو `receiver_user_id`. بقي تعديل الرسالة المؤقتة الحالية عند التنقل داخل الصفحة، وبقي التحقق من عضوية الأزرار المقيدة معتمداً على سياق دردشة الضيف المسجل. لا يشمل دعم Telegram غرف الرسائل المباشرة للقنوات.
- **الملفات:** `tgcloud/lib/page-navigation.js`, `tests/serverless/page-navigation-ephemeral.test.mjs`, `md_files/docs/serverless.md`, `md_files/log.md`.
- **التحقق:** تغطي الاختبارات فتح الصفحة من Guest inline، وضغط مالك الصفحة وعضو آخر من المجموعة على الرسالة نفسها؛ نجح `node --experimental-vm-modules --test tests/serverless/page-navigation-ephemeral.test.mjs tests/serverless/tutorial-i18n.test.mjs` (4/4).
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — قبول اسم الصفحة في أزرار CBD

- **السبب:** كان إدخال CBD يتطلب كود الصفحة فقط، رغم أن المستخدم قد يتوقع أن الاسم المحفوظ صالح أيضاً؛ ورسالة الخطأ كانت طويلة وغير مهيكلة.
- **التغيير:** يقبل CBD كود الصفحة أو اسم صفحة المالك المطابق بعد تطبيع المسافات وUnicode NFC، مع إبقاء فحص الملكية واستخدام الكود عند تكرار الاسم. أصبحت الإشارة إلى خطأ التنسيق قصيرة، والتوضيح يظهر داخل اقتباس Rich Message.
- **الملفات:** `tgcloud/lib/rich-text.js`, `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/i18n-source.js`, `tests/serverless/large-button-block.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test tests/serverless/large-button-block.test.mjs tests/serverless/workflow-copy.test.mjs tests/serverless/page-name-delivery.test.mjs` (22/22)، وفحوص `node --check` للملفات المعدلة و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — توضيح خطأ كود CBD في الزر الكبير

- **السبب:** عند إدخال اسم صفحة أو نص CBD لا يصلح ككود، كان المحلل يعيد دليل الصيغة دون بيان سبب الرفض؛ النص العربي لم يوضح أن CBD يحتاج كود الصفحة.
- **التغيير:** إظهار رسالة صريحة بأن زر CBD يتطلب كود صفحة محفوظة لا اسمها، مع التحقق من ملكية الصفحة. يشمل ذلك صيغ CBD التي لا يستطيع محلل الأزرار تفسيرها بسبب المسافات أو الأحرف غير الصالحة. أضيف اختبار يثبت ظهور الرسالة ثم نجاح إعادة المحاولة بكود الصفحة.
- **الملفات:** `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/i18n-source.js`, `tests/serverless/large-button-block.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test tests/serverless/large-button-block.test.mjs tests/serverless/workflow-copy.test.mjs` (18/18)، وفحوص `node --check` للملفات المعدلة و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — ترتيب رسالة إضافة الزر الكبير

- **السبب:** طلب المالك أن تتكون الرسالة من العنوان، وتذييل يطلب إرسال تنسيق الزر مع الإحالة إلى الدليل، وفاصل، ثم بلوكة التفاصيل فقط.
- **التغيير:** ترتيب Rich Message إلى `heading` ثم `paragraph` للتذييل ثم `divider` ثم `details`. أزيل المثال والتعليمات الإضافية من خارج التفاصيل؛ بقي دليل الصيغ داخلها. حُدّث fallback النصي بما يتوافق مع الترتيب.
- **الملفات:** `tgcloud/lib/editor-guide.js`, `tests/serverless/large-button-block.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test tests/serverless/large-button-block.test.mjs` (16/16)، و`node --check` للملفين المعدلين و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — استعادة الدليل القابل للفتح للزر الكبير

- **السبب:** طلب المالك إعادة بلوكة التفاصيل القابلة للفتح التي أزيلت من رسالة إضافة الزر الكبير.
- **التغيير:** استعادة دليل الصيغ الكامل داخل بلوكة Details مطوية، مع إبقاء العنوان والتعليمات والمثال المختصر ظاهرة قبلها؛ وتحديث المثال ليسمي صف الأزرار المتعددة بوضوح. أصبح fallback النصي يتضمن الدليل الكامل أيضاً.
- **الملفات:** `tgcloud/lib/editor-guide.js`, `tests/serverless/large-button-block.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test tests/serverless/large-button-block.test.mjs` (16/16)، و`node --check` للملفين المعدلين و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — تبسيط دليل الزر الكبير ودعم عدة أزرار

- **السبب:** طلب المالك أن تقتصر رسالة «إضافة زر كبير» على عنوان ودليل نظيف، وأن يسمح البلوك بإرسال عدة أزرار معاً لعرضها جنباً إلى جنب.
- **التغيير:** اختصار الرسالة إلى عنوان وتعليمات ومثال متجاور لثلاثة أنواع أزرار وملاحظة USER الضرورية. أصبح الإدخال يقبل حتى 100 زر في البلوك الواحد، وتسمح به معاينة Rich Message والتحقق في Mini App، مع رفض التجاوز؛ أزيل مسار المطالبة القديم المتكرر.
- **الملفات:** `tgcloud/lib/editor-guide.js`, `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/editor-renderer.js`, `tgcloud/lib/editor-block-flow.js`, `app/miniapp_static/publish_validation.js`, `app/miniapp_static/miniapp_i18n.js`, `tests/serverless/large-button-block.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات الزر الكبير واستعادة المحرر والأخطاء التشغيلية (36/36)، وفحوص `node --check` للملفات المعدلة و`git diff --check`.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — دعم التنسيقات الغنية في بلوك الزر الكبير

- **السبب:** طلب المالك استعمال صيغ الأزرار الغنية الموجودة مسبقاً عند إضافة بلوك زر كبير، وتوضيح الأنواع المدعومة في رسالة الإدخال.
- **التغيير:** توصيل إدخال الزر الكبير بمحلّل `rich-text` الحالي بدلاً من إعادة كتابة صيغ الأزرار؛ دعم USER عبر منتقي تليكرام القائم، مع إبقاء تحقق ملكية صفحات CBD. أصبحت مطالبة الإدخال رسالة Rich Message وبداخلها تفاصيل قابلة للفتح تعرض أمثلة USER والتنبيه وcallback والنسخ وWeb App وLogin URL والبحث والألوان. أضيف رجوع نصي إذا تعذر إرسال الرسالة الغنية.
- **الملفات:** `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/editor-block-flow.js`, `tgcloud/lib/editor-guide.js`, `tests/serverless/large-button-block.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --experimental-vm-modules --test tests/serverless/large-button-block.test.mjs` (13/13)، وفحوص تشخيص الملفات و`git diff --check`. جُرّبت `npm.cmd run test:ci` لكن الطرفية لم تُظهر حالة الإنهاء أو ملخص الاختبارات؛ لذلك لا أعدّه تحققاً ناجحاً.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-11-09 — ترتيب شرح الزر الكبير وإصلاح روابط الحساب

- **السبب:** رابط `tg://user?id=...` المولّد من اختيار USER قد يرفضه Telegram كـ `BUTTON_USER_INVALID`، وكان رفض معاينة البلوك يعطّل فتح لوحة تحريره. كما أن رسالة الإدخال كانت تخلط الصيغ وتعرض مثال زرين رغم أن هذا البلوك يقبل زراً واحداً.
- **التغيير:** تتحول اختيارات المستخدم والقناة ذات الاسم العام إلى `https://t.me/<username>`؛ اختيار المستخدم بلا اسم عام يطلب اختيار حساب آخر، وإدخال رابط user-ID المباشر مرفوض في الزر الكبير. معاينة البلوكات القديمة ذات رابط user-ID تعرض تنبيهاً نصياً بدلاً من إعادة إرسال الزر المرفوض، مع بقاء أدوات التحرير متاحة. أخطاء `BUTTON_USER_INVALID` أثناء تعديل المحرر تصنف كأخطاء معاينة/تحرير لا كفشل نشر. رُتبت رسالة الإدخال: صيغة الرابط والصفحة المحفوظة ظاهرة مباشرة، والدليل المصنف يعرض مثالاً واحداً لكل زر مع تنبيه USER والألوان؛ أزيل مثال الأزرار المتعددة. فشل إعادة مطالبة الإدخال يستخدم مسار إرسال الرسالة الغنية الصحيح.
- **الملفات:** `tgcloud/lib/editor-block-flow.js`, `tgcloud/lib/editor-extra-blocks.js`, `tgcloud/lib/editor-block-ui.js`, `tgcloud/lib/operational-errors.js`, `tgcloud/lib/rich-text.js`, `tgcloud/lib/editor-guide.js`, `tests/serverless/large-button-block.test.mjs`, `tests/serverless/operational-errors.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات الزر الكبير واستعادة/إجراءات المحرر وتصنيف الأخطاء بعد ترتيب الرسالة (52/52)، وفحوص `node --check` للملفات المعدلة و`git diff --check`. لم يُختبر الإرسال إلى Telegram فعلياً.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا commit أو push أو نشر Telegram/Cloudflare.

## 2026-12-05 — زر حول البوت وإدارة المساهمين

- **التغيير:** أضيفت تحت زر المحرر وإضافة البوتات زر إنلاين جديد «حول البوت» يبدل
  نص رسالة الترحيب إلى نبذة البوت ويعرض زر «رجوع» للعودة إلى الرسالة الأولى.
  تضمنت صفحة حول البوت تاريخ البداية 19 أغسطس 2026، وهدف البوت، ولغة البرمجة
  JavaScript، وقسم المساهمين مع ترتيب عرض الأسماء المسجلة.
- أضيفت إلى لوحة المطور قسم «المساهمون» لإضافة مساهم بـTelegram ID واسم اختياري،
  والحذف عبر زر مستقل. تُحفظ السجلات في مساحة `legacyStates` الموجودة من دون
  جدول قاعدة بيانات أو migration جديد.
- **السبب:** إظهار نبذة واضحة للمستخدمين وإدارة شكر المساهمين من لوحة المطور.
- **الملفات:** `tgcloud/lib/welcome.js`، `tgcloud/handlers/callback_query.js`,
  `tgcloud/lib/developer.js`، `tests/serverless/golden-announcements.test.mjs`
  و`md_files/log.md`.
- **التحقق الفعلي:** نجح اختبار `golden-announcements.test.mjs` المركّز
  19/19، بما فيه اختبار زر حول البوت ومسارات callback وإدارة المساهمين.
- **إصلاح فوري:** ظهر ReferenceError لتشغيل callback `r:about` بسبب غياب
  استيراد `api` في `tgcloud/lib/welcome.js`. أُضيف الاستيراد وأُضيف فحصه إلى
  الاختبار المحلي؛ نجح الاختبار 19/19 قبل إعادة النشر.
- **توسعة النبذة:** أُضيفت إلى النبذة لغة الكود JavaScript، وتأكيد تغيير لغة
  البوت بنسبة 100% من بايثون إلى JavaScript، وتشغيله على Telegram Serverless،
  مع بيان استقلال المطور وأن نسبة معينة من الأكواد تُكتب بمساعدة Agent وتُراجع
  وتُختبر قبل كل إطلاق ونشر.
- **التحقق الموسع:** نجح `golden-announcements.test.mjs` 19/19 بعد دمج النصوص
  الجديدة في النسخة الغنية والنسخة النصية الاحتياطية.
- **النشر:** نُشرت نسخة النبذة المحدثة في `tgcloud/lib/welcome.js` عبر
  `npm.cmd run deploy` في 2026-12-05. لم يُنفذ migration أو GitHub push
  ولم توجد تغييرات Rich Donate/Billing.
- **GitHub/النشر:** نُشر `tgcloud/lib/developer.js` و
  `tgcloud/lib/welcome.js` و`tgcloud/handlers/callback_query.js` بنجاح عبر
  `npm.cmd run deploy` في 2026-12-05؛ لم يُنفذ migration، ولم يُنفذ commit
  أو GitHub push، ولا توجد تغييرات Rich Donate/Billing في هذا العمل.
  أُعيد نشر `tgcloud/lib/welcome.js` في الإصلاح نفسه بعد استيراد `api`.

---

### طريقة توثيق التعديلات القادمة
لكل مهمة منتهية، أضف إدخالاً جديداً **في الأعلى** يتضمن: **التاريخ، شنو تغيّر، السبب، الملفات المتأثرة، الاختبارات (نجحت/لم تُشغّل)، وحالة النشر**. لا توثق نجاح اختبار أو نشر لم يحدث، ولا تدرج أسراراً أو بيانات مستخدمين أو توكنات. تحديث هذا الملف نفسه لا يحتاج إدخالاً متكرراً مستقلاً.
## 2026-12-12 — توثيق اتجاه ألوان Mini App

- **التغيير:** أضيفت وثيقة تصميم عربية تحدد توزيع ألوان Mini App بنسبة
  60٪ أساسي و30٪ ثانوي و10٪ بارز، مع خريطة تطبيق لمكونات المحرر وحالات
  الضوء والظلام والاشتراكات وLiquid Glass ومعايير القبول البصري.
- **السبب:** تحويل الاتجاه البصري للفيديو إلى قواعد قابلة للتطبيق داخل نظام
  الألوان والمتغيرات الحالي، من دون افتراضات شراء أو تغيير اشتراك.
- **الملفات:** `md_files/docs/miniapp-color-direction.md`,
  `docs/README.md`, `md_files/log.md`.
- **التحقق:** تغيير توثيقي فقط؛ راجعت مسارات CSS الأساسية والمتغيرات المستخدمة،
  ولم ينفذ أي تغيير كود أو اختبار UI أو نشر أو migration.
- **GitHub/النشر:** تغييرات محلية فقط؛ لا تغيير في Rich Donate، ولا commit أو
  GitHub push أو نشر Telegram/Cloudflare.
## 2026-12-12 — نشر تنقيح بصري 0.2.2 للمحرر

- **التغيير:** نُقلت تنقيحات الحزمة من الإيجنت الثاني إلى CSS/Tokens وHTML.
  الهيدر الآن عنوان وحفظ ومزيد بسطر واحد، وحالة الحفظ تحت العنوان؛ شريط
  الأدوات متساوي المسافات؛ البلوك والتفاصيل تُظهر حالات محددة بشكل أهدأ؛
  خانة الكتابة بلا مقبض resize؛ شريط الإرسال عائم؛ الورقة السفلية مصممة
  لتبقى ضمن الشاشة على المكتب؛ الحركات transform/opacity فقط.
- **السبب:** معالجة الملاحظات البصرية الواردة في حزمة
  `rich-customize-editor-redesign.zip` وتحديث cache-busting إلى 0.2.2.
- **الملفات:** `app/miniapp_static/editor_polish.css`,
  `app/miniapp_static/tokens.css`, `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** ثلاث لقطات بصريًا بصيغة معزولة كانت في الحزمة. الاختبارات
  الكاملة تشغّل حاليا من المشروع بعد إضافة ملفات app/harness المتوفرة،
  لا باستخدام النسخة المحذوفة مؤقتاً.
- **GitHub/النشر:** لم يُنشأ commit أو GitHub push. النشر إلى Telegram
  Cloud سيبقى منفصلاً بانتظار نجاح الاختبارات وفحص المتصفح. لم تُنفذ
  migrations، ولم يتغير auth/save/publish/subscription/data.

- **نشر التنقيح 0.2.2:** نُشرت الحزمة المقبولة إلى Telegram Cloud عبر
  `npm.cmd run deploy` في 2026-12-12؛ عكس `tgcloud status` revision 276،
  و70 ملفاً في static up to date، وwebhook in sync. HTML المنشور يربط
  `tokens.css?v=0.2.2` و`editor_polish.css?v=0.2.2` ويثبت
  `data-theme="light"`؛ وأعادت الأصول CSS/JS HTTP 200. لم يُنشأ GitHub push،
  ولم تُنفذ migration. لم يُتحقق فحصًا مرئيًا فعليًا داخل Telegram WebView
  بعد النشر؛ المستخدم سيجربه مباشرة.
## 2026-12-12 — تصحيح أزرار بلوكات المحرر والأسطح العائمة

- **التغيير:** ربط زر + بقائمة البلوكات مباشرة؛ أضيف زر أدوات إضافية تحت
  زر المعاينة؛ ثبّت إشعار الاسترجاع داخل أعلى الشاشة؛ هدئت الأسطح البيضاء
  إلى `#F8FAFD` وأضيفت ظلال خفيفة للهيدر والبطاقة وشريط الإرسال.
- **السبب:** معالجة طلب المالك بأن + لا يفتح أدوات، وأن الأدوات الإضافية توجد
  تحت المعاينة، وأن إشعار الاسترجاع لا يخرج خارج الشاشة.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor_features.js`,
  `app/miniapp_static/editor_polish.css`,
  `app/miniapp_static/tokens.css`, `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** سيُنفذ الاختبار الكامل قبل النشر.
- **GitHub/النشر:** نُشرت النسخة 0.2.3 إلى Telegram Cloud revision 277 عبر
  `npm.cmd run deploy` في 2026-12-12؛ 70 ملفاً متزامنة وHTTP 200 لملفات
  السلوك والتنسيق المنشورة. لم يُنشأ GitHub push ولم تُنفذ migrations.
## 2026-12-12 — إصلاح زر البلوكات وترتيب الأدوات الإضافية

- **التغيير:** ربط زر + بقائمة البلوكات مباشرة وبإغلاق أي ورقة أدوات مفتوحة.
  أُزيل التجميع العمودي لإزرار المعاينة والأدوات الإضافية؛ صارتا صفًا واحدًا،
  وأصبح زر الأدوات الإضافية يحمل أيقونة وأسم "أدوات إضافية" في سطر واحد.
- **السبب:** الزائد كان يفتح حالة بلا نتيجة، وأزرار الهيدر كانت تتبدد على
  سطرين. الملاحظة تطلبت تثبيت ترتيب ثابت وعودة نشاط زر البلوكات.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor_features.js`,
  `app/miniapp_static/editor_polish.css`, `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** سيُنفذ الاختبار المحدد قبل النشر.
- **GitHub/النشر:** نُشرت النسخة 0.2.4 إلى Telegram Cloud revision 278 عبر
  `npm.cmd run deploy` في 2026-12-12؛ 70 ملفاً متزامنة وHTTP 200 لأصول
  app/editor_features/tokens/polish. لم يُنشأ GitHub push ولم تُنفذ migrations.
## 2026-12-13 — استبدال المؤشر الدائري بسكيليتون صغير

- **التغيير:** استبدلت شاشة التحقق الحالية بمخطط سكيليتون هادئ في شاشة
  الدخول وداخل غطاء المحرر، وأضيفت فقّاعة صغيرة تقول
  «يتم التحقق من بعض الأشياء». السكليتون يحافظ على اتجاه RTL/LTR، وتعمل
  حركة الشيمر فقط عند السماح بالحركة وتُعطل مع reduced-motion.
- **السبب:** استبدال تحميل المؤشر الدائري بحالة تحميل أقرب لتخطيط المحرر،
  مع إبقاء حالة التحقق واضحة دون عنصر دوار كبير.
- **الملفات:** `app/miniapp_static/index.html`,
  `app/miniapp_static/editor.html`,
  `app/miniapp_static/loading_overlay.css`,
  `app/miniapp_static/loading_overlay.js`,
  `app/miniapp_static/miniapp_i18n.js`,
  `app/miniapp_static/app.js`,
  `tests/serverless/miniapp-redesign.test.mjs`,
  `md_files/log.md`.
- **التحقق:** نجح `npm.cmd run check:miniapp` ونجحت 14/14
  اختبارات redesign المركزة، ونجح `git diff --check`. لم يُشغّل المتصفح
  أو Telegram WebView؛ لذلك لا يُدّعى تحقق بصري أو تفاعلي في الواجهة
  الحية.
- **GitHub/النشر:** رُفع إلى GitHub على فرع `serverless-cleanup`
  بالـcommit `da5e079`. لا يوجد نشر Telegram/Cloudflare مفعّل بهذا التغيير،
  ولن يُنفّذ نشر `tgcloud push` ضمن هذا الطلب.
## 2026-12-13 — نشر سكيليتون التحقق إلى Telegram Cloud وCloudflare

- **التغيير:** نُشر تحديث شاشة التحقق والسكيليتون إلى Telegram Serverless،
  وتحقق النشر من أصل `https://app8416656269.tgcloud.ai/` ومن أصول
  السكيليتون المحملة بعد النسخ.
- **السبب:** نفّذ المالك طلب النشر إلى المنصتين بعد نشر GitHub السابق.
- **الملفات:** نفس ملفات التغيير المسجلة في commit `da5e079`.
- **التحقق:** نجح `npm run check:miniapp` واختبار redesign المركّز 14/14،
  نجح `tgcloud push` وحلّت مراجعة الحالة Local revision 281 مع 70 ملفاً،
  وظهر السكيليتون والفقّاعة في أصل Telegram المباشر. استجاب
  `https://rich-customize.pages.dev/` بـHTTP 200؛ Cloudflare Pages هو دعم
  API هنا والواجهة الفعلية تُقدَّم من Telegram Cloud، فلا يُدّعى نشر
  واجهة مستقلة على Cloudflare.
- **GitHub/النشر:** رُفع GitHub commits `da5e079` و`98f1350` مسبقاً إلى
  `serverless-cleanup`؛ Telegram Cloud نُشر حالياً، ولم يُنفّذ migration
  أو تغيير webhook أو schema أو `tgcloud migrate`.
## 2026-12-13 — جعل سكيليتون التحقق مطابقاً للمحرر الفعلي

- **التغيير:** أزيلت سكتل العناصر العشوائي من غطاء التحميل واستُبدل بهيكل
  مطابق للمحرر: شريط عنوان الصفحة والحفظ، شريط الأدوات، بطاقة تحرير البلوك،
  وزر الإضافة وزر الإرسال السفلي. بُنيت شاشة الدخول على التخطيط نفسه، مع
  فقّاعة «يتم التحقق من بعض الأشياء» أسفل الهيكل.
- **السبب:** طلب المالك استبدال أول سكيليتون عام بهيكل يعكس واجهة المحرر الفعلية
  بدلاً من بطاقة معاينة مستقلة.
- **الملفات:** `app/miniapp_static/editor.html`,
  `app/miniapp_static/loading_overlay.css`,
  `app/miniapp_static/index.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `npm run check:miniapp` واختبار redesign المركّز 14/14،
  ونجح `git diff --check`. نُشر إلى Telegram Cloud Revision 282، وتأكدت الصفحة
  المباشرة من ظهور عناصر العنوان وشريط الأدوات ومنطقة البلوك ودك الإرسال.
  لم تُنفّذ معاينة Telegram WebView مرئية.
- **GitHub/النشر:** رُفع commit `e8f36bb` إلى `serverless-cleanup`، ونُشر
  Telegram Cloud بنجاح. لا نشر واجهة مستقل إلى Cloudflare؛ Cloudflare يبقى
  لخدمات API/الجسر الداعمة.
## 2026-12-13 — إضافة قائمة بلوكات دوارة حول زر الإضافة

- **التغيير:** أضيف مكوّن مستقل `RadialBlockMenu` يستورد أنواع البلوكات
  والأسماء والأيقونات من قائمة `BLOCKS` الحالية ويستدعي `addBlock(type)` عند
  الاختيار. ضغط زر `+` يفتح دوّامة دوائر حول الزر، مع السحب والعتلّة وعجلة
  الماوس والتثبيت وأحكام RTL/LTR والاهتزاز والإتاحة وتقليل الحركة.
- **السبب:** تنفيذ طلب واجهة قائمة البلوكات الدائرية من البرومت المرفق دون
  نسخ دالة الإضافة أو منطق الحفظ والإرسال والاشتراكات.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check` لملف المكوّن وملف المحرر،
  نجحت 15/15 اختبارات redesign،
  نجح `npm run check:miniapp` و`git diff --check`.
  لم يُجرَ فحص بصري داخل Telegram WebView ولم يُنفّذ نشر Telegram/Cloudflare
  لهذه الميزة الجديدة بعد.
- **GitHub/النشر:** تغييرات محلية حتى الدفع والنشر المطلوبين منفرداً.
## 2026-12-13 — ربط أخطاء التطبيق المصغر بقناة التنبيهات

- **التغيير:** فعّلت إشعارات Telegram الفعلية من قناة سجل الأخطاء عبر
  `disable_notification: false` على القوالب الغنية والرجوع النصي، وأضفت تقريراً
  صريحاً لأخطاء اختيار البلوك في المكوّن الدائري عبر `RichMiniAppErrors`.
  الراصد العام يرسل أخطاء `window.error` و`unhandledrejection` عبر
  `/miniapp/api/client-error` إلى جسر RCB1 ثم إلى قناة الأخطاء المربوطة.
- **السبب:** كان الراصد موجوداً وقناة الأخطاء مفعّلة، لكن رسائل التنبيه كانت
  صامتة وأخطاء المكوّن المعلومة لم تُرسل صراحة إلى الراصد.
- **الملفات:** `tgcloud/lib/error-log.js`,
  `app/miniapp_static/radial_block_menu.js`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** يتطلب تشغيل اختبارات Mini App وstatic-error-guards وnode --check،
  ولا تثبت قناة Telegram الحية أو ظهور الإشعار حتى يتم الفحص الاختباري والاختبار
  المباشر للقناة.
- **GitHub/النشر:** تغييرات محلية حتى اكتمال الاختبارات والدفع والنشر.
## 2026-12-13 — إصلاح عدم عمل زر إضافة البلوكات

- **التغيير:** أصلحت تموضع طبقة الدائرة داخل `#editorView`، ورفعت دك
  أزرار الإضافة فوق scrim حتى يبقى زر `+` قابلاً للضغط لإعادة الإغلاق،
  وأعدت حساب هندسة القوس عند تغيير حجم النافذة أو visualViewport.
- **السبب:** كان المكوّن الدائري موجوداً، لكن طبقة العرض وموضعها في سياق
  تموضع غير صحيح يمكن أن تمنع التفاعل أو تجعل القوس ينطلق بنقاط غير محسوبة.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check`، نجحت 19/19 اختباراً مركزياً، نجح
  `npm run check:miniapp`، ونُشر إلى Telegram Cloud Revision 283. تأكدت
  الصفحة المباشرة من تحميل CSS وJS والإصدارين `0.1.2` و`0.3.124`.
- **GitHub/النشر:** رُفع commit إصلاح الواجهة `2018a0d` إلى
  `serverless-cleanup` ونُشر Telegram Cloud. لا يُدّعى فحص تفاعلي داخل
  Telegram WebView بعد.
## 2026-12-13 — تصحيح تموضع الدوائر فوق زر الإرسال

- **التغيير:** غيّرت طبقة قائمة البلوكات الدائرية إلى تموضع fixed على كامل
  viewport وحسّبت موقع الدوائر والفهرس المحدد نسبةً لمركز زر الإضافة الحقيقي،
  وصححت حساب زاوية السحب وألغيت backdrop-filter خلف الدوائر.
- **السبب:** الصورة أظهرت القوس يتموضع حول سياق المحرر بدل مركز الزر نفسه،
  مع ظهور بلور خلف الدائرة وفصل بصري عن التوزيع المطلوب.
- **الملفات:** `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check` واختبارات redesign/guards 19/19،
  ونجح فحص الأصول. نُشر Telegram Cloud Revision 284؛ تأكدت الملفات المباشرة
  من الإصدارين `0.1.3` و`0.3.125` ومن `position:fixed` و`backdrop-filter:none`.
  لم تُجرَ معاينة تفاعلية مرئية داخل Telegram WebView بعد.
- **GitHub/النشر:** رُفع commit `03042ff1` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — تسريع قائمة البلوكات الدائرية وتحسين التمرير

- **التغيير:** خُفّضت مدة دوّامة الظهور من 560ms إلى 340ms والإغلاق من
  392ms إلى 220ms، وخُفّضت تأخيرات الدوائر، وسُرّع التثبيت بـفصل استقرار
  أكثر سلاسة، وحُسّن الاحتفاظ بالسرعة عند fling وخفضت تذبذب زاوية التمرير.
  القوس بقي مثبتاً بأعلى زر الإضافة، فوق شريط الإرسال.
- **السبب:** كانت الحركة والتمرير بطيئين مقارنة بالمتوقع، والصورة السابقة
  أظهرت عائداً بصرياً غير مباشر بين زر الإضافة وسطح الإرسال.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check` واختبارات redesign/guards 19/19،
  ونُشر Telegram Cloud Revision 285. ظهرت قيم الظهور والإغلاق الأسرع
  والتثبيت السلس في الأصل المباشر، ولم تُجرَ معاينة WebView تفاعلية بعد.
- **GitHub/النشر:** رُفع commit `91a84532` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — رفع الدوائر فعلياً فوق صف الإرسال

- **التغيير:** رفعت مركز القوس عمودياً بمقدار 64px فوق مركز زر `+`
  وصنعت حداً أدنى للارتفاع لمنع صعود الدوائر خارج الشاشة الصغيرة.
  الدوائر الآن تُبنى فوق صف الإرسال ودون التقاء بصري بزر الإرسال الكبير.
- **السبب:** الصورة الحية أظهرت القوس قرب صف الإرسال بدون مسافة عمودية
  واضحة؛ الربط السابق كان مركز القوس على زر `+` مباشرة.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/guards 19/19،
  ونُشر Telegram Cloud Revision 286؛ تأكد الأصل المباشر من الإصدارين
  `0.1.5` و`0.3.127` ومن رفع مركز القوس بمقدار 64px.
- **GitHub/النشر:** رُفع commit `2a2502a5` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — إصلاح اختفاء حركة القائمة الدائرية

- **التغيير:** أُضيفت طبقة القائمة إلى `document.body` بدل المحرر، وأصبحت
  الهندسة تُحسب بعد إظهار الطبقة وقبل تشغيل حلقة `requestAnimationFrame`,
  ما يمنع حساب عرض احتواء صفر عند إخفاء الطبقة ويجعل الظهور والدوامة تعمل
  بثبات حول مركز الزر الفعلي.
- **السبب:** الحركة ظلت ظاهرة ساكنة بسبب خلل ترتيب الهندسة والإخفاء،
  إضافة إلى دعم إعداد «تقليل الحركة» الذي يزيل الحركة عمداً. السلوك النهائي
  يحافظ على تقليل الحركة ويتيح الدوامة في الوضع الطبيعي.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/guards 19/19،
  ونُشر Telegram Cloud Revision 287؛ تأكد الأصل المباشر من الإصدارين
  `0.1.6` و`0.3.128` ومن وجود طبقة body وحلقة الافتتاح.
- **GitHub/النشر:** رُفع commit `a7e0b08d` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — تحويل قائمة البلوكات إلى شريط أفقي فوق زر الإرسال

- **التغيير:** استبدلت دوامة القوس بشريط بلوكات أفقي ضيق فوق صف الإرسال،
  وربطت ظهور الشريط واختفاؤه بحركة تلاشي سريعة إلى الأعلى. بقي اسم البلوك
  فوق زر ×، واحتُصر السحب والتمرير داخل `radial-block-track` فقط. زر × بقي
  فوق الطبقة وقابلاً للنقر أثناء الفتح والإغلاق.
- **السبب:** صورة المالك أظهرت قوساً ملوناً متشتتاً فوق زري الإرسال والإضافة،
  بينما الطلب هو شريط قابل للتمرير يُمسك بالأيقونة ويظهر اسمه فوق زر الإغلاق.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/guards 19/19،
  ونُشر Telegram Cloud Revision 288؛ تأكد الأصل المباشر من الإصدارين
  `0.1.7` و`0.3.129` ومن وجود نقاط السحب في الشريط.
- **GitHub/النشر:** رُفع commit `ecfce333` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — تصحيح نهائي لقائمة البلوكات حول X فوق الإرسال

- **التغيير:** أزيل نموذج الشريط الأفقي وأُعيدت القائمة إلى قوس دوائر حول زر X.
  زر الإضافة يبقى بجانب الإرسال قبل الفتح؛ عند الفتح ينتقل زر الإضافة نفسه
  إلى المنتصف فوق زر الإرسال ويصير X، ويظهر اسم البلوك المحدد فوقه.
  التمرير والسحب تقتصران على منطقة القوس الدائرية المحددة، ولا تُلتقط الشاشة كاملة.
- **السبب:** رفض المالك عدة نتائج سابقة كانت شريطاً أفقيًا أو قوساً غير مرتبط بموضع
  الإرسال؛ النسخة الجديدة تربط المركز بحساب `sendBtn.getBoundingClientRect()`.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `node --check` واختبارات redesign/static-guards 19/19،
  ونُفّذ `npm run check:miniapp` بنجاح؛ نُشر Telegram Cloud Revision 289،
  وتأكد أصل `radial_block_menu.js` من وجود منطقة القوس ومركز الإرسال،
  ولا يحتوي الأصل المباشر على فئة الشريط الأفقي القديم.
- **GitHub/النشر:** رُفع commit `8f9f1115` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — تصحيح انتقال الزائد والدائرة فوق زر الإرسال

- **التغيير:** أصلح انتقال زر الإضافة من مكانه بجانب زر الإرسال إلى X فوق
  منتصفه عند الفتح، وأُصلحت إحداثيات دوائر القوس لتكون محلية لمنطقة القوس
  ولا تنساب خارجها. عُلّق اسم البلوك فوق X واستُدعي اهتزاز التحديد عند تغيير
  البلوك فقط لا في كل إطار.
- **السبب:** لقطة WebView السابقة أظهرت X عند الموضع العام والقوس مشوهاً،
  بسبب حساب دوائر بمواضع الصفحة داخل حاوية ذات offset مختلف.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/static-guards 19/19،
  ونجح `npm run check:miniapp`؛ نُشر Telegram Cloud Revision 290،
  وأصل HTML المباشر يحمل الإصدارات `0.1.9` و`0.3.131`.
- **GitHub/النشر:** رُفع commit `ceeb6917` ونُشر Telegram Cloud بنجاح.

## 2026-12-13 — جعل زر الإضافة يظهر كـX واضح فوق الإرسال

- **التغيير:** أُضيفت علامتا X مستقلة عبر CSS فوق أيقونة الإضافة عند فتح
  القوس، ونُقل اسم البلوك إلى موقع أعلى X مباشرة. بُقيت الدوائر في موقعها
  المحلي حول مركز زر الإرسال، وأُلغي دوران الزائد كسلاح وحيد للشكل.
- **السبب:** لقطة المستخدم أظهرت أن الزائد المنتقل يبدو كحرف I أو T بسبب
  تدوير الأيقونة فقط؛ المطلوب X بصري واضح فوق المنتصف للإرسال.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/static-guards 19/19،
  ونجح `npm run check:miniapp`. نُشر Telegram Cloud Revision 291،
  وتأكد الأصل المباشر من CSS وJS والإصدارات `0.1.10` و`0.3.132`.
- **GitHub/النشر:** رُفع commit `134ef1d3` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — مطابقة لوحة البلوكات للقوس المرجعي مع اسم فوق X

- **التغيير:** رفعت مركز القوس إلى 96px فوق أعلى زر الإرسال ووضعت الاسم
  أعلى زر X مباشرة، مع دائرة تحديد رئيسية وأفق محدود للدوائر حولها. بقيت
  الدوائر داخل منطقة القوس والسحب لا يلتقط الشاشة كاملة.
- **السبب:** الصورة المرجعية طلبت موضعاً محدداً مع اسم البلوك «عنوان»
  فوق زر الإغلاق X، بينما نسخة السابقة كانت تضع الاسم على ارتفاع غير مضبوط
  وتحافظ على مسافة أقل من المطلوبة.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/static-guards 19/19،
  ونجح `npm run check:miniapp`. نُشر Telegram Cloud Revision 292،
  وتأكد الأصل المباشر من الإصدارين `0.1.11` و`0.3.133` ومن الهندسة
  المرجعية بـ96px فوق زر الإرسال واسم فوق X.
- **GitHub/النشر:** رُفع commit `3a6f5147` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — إصلاح حجم زر الإرسال وبقاء زر الإغلاق مستقلًا

- **التغيير:** أُوقف نقل زر الإضافة الأصل من grid وحُجب بصرياً فقط عند فتح
  القائمة. أُضيف زر إغلاق X منفصل فوق منتصف زر الإرسال، مع اسم البلوك فوقه،
  وبقيت الدوائر حول القوس المنطقي داخل منطقة مخصصة للسحب.
- **السبب:** نقل زر الإضافة نفسه عبر `position:fixed` سحب عنصره من grid وأدّى
  إلى تغير عرض زر الإرسال واختفاء حالة الإغلاق عند بعض مواضع العرض.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/static-guards 19/19،
  ونجح `npm run check:miniapp`. نُشر Telegram Cloud Revision 293،
  وتأكد الأصل المباشر من X المستقل والإصدارات `0.1.12` و`0.3.134`.
- **GitHub/النشر:** رُفع commit `feb955e4` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — تصحيح العرض المعطل لقوس البلوكات

- **التغيير:** عُدل مركز القوس ليكون فوق زر الإرسال من دون تغيير موقع زر الإرسال،
  وأضيف زر إغلاق X مستقل ب52px فوق مركز الإرسال، وأصبحت ثلاثة بلوقات مرئية
  على القوس فقط. لا ينتقل الزائد ولا يتغير layout دك الإرسال عند الفتح.
- **السبب:** لقطة المستخدم أظهرت أن زر الإرسال امتد وعرضه اتغير وأن X اختفي
  بسبب تموضع الزائد نفسه كزر الإغلاق ونقل CSS للعناصر خارج grid.
- **الملفات:** `app/miniapp_static/radial_block_menu.js`,
  `app/miniapp_static/radial_block_menu.css`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح node --check واختبارات redesign/static-guards 19/19،
  ونجح `npm run check:miniapp`. نُشر Telegram Cloud Revision 294،
  وتأكد الأصل المباشر من الإصدارات `0.1.13` و`0.3.135`.
- **GitHub/النشر:** رُفع commit `868be4e7` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — إزالة المعاينات الدائرية غير المعتمدة

- **التغيير:** أُزيلت معاينات الشريط والقوس المؤقتة من جلسة المتصفح، وحُذفت
  ملفات `radial_block_menu.js` و`radial_block_menu.css` وارتباطهما من المحرر،
  وأُعيد زر `+` إلى قائمة أنواع البلوكات الأصلية.
- **السبب:** المالك طلب تنظيف التجارب المتراكمة وعدم نشر واجهة غير مؤكدة،
  وتحديد الشكل نهائياً عبر مستند Word مرئي وموافقة مرجعية قبل إعادة التنفيذ.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`,
  حذف `app/miniapp_static/radial_block_menu.js` و
  `app/miniapp_static/radial_block_menu.css`, `md_files/log.md`.
- **التحقق:** نجح `npm run check:miniapp` (62 أصلاً ثابتاً)، ونجحت
  اختبارات `miniapp-redesign.test.mjs` 14/14، ونظف diff من أخطاء whitespace
  الخاصة بالتنفيذ.
- **GitHub/النشر:** لم يُنفذ commit/push أو نشر Telegram/Cloudflare بعد.
## 2026-12-13 — إضافة محرر مواضع مرئي للبلوكات الدائرية

- **التغيير:** أُضيف وضع معاينة مرئي يتم تفعيله فقط بالعنوان
  `?layout_editor=1`، ويحوّل الضغط على زر `+` إلى طبقة قابلة للسحب تحتوي
  زر الإغلاق واسم البلوك وجميع البلوكات الـ16. المواضع تُحفظ في localStorage
  ولا تؤثر في منطق الإضافة أو الحفظ أو الإرسال خارج وضع المعاينة.
- **السبب:** بدلاً من مستند Word أو معاينات منفصلة، يحتاج المالك إلى عناصر
  حية قابلة لتحريك الموضع والمقاس مباشرة داخل واجهة المحرر.
- **الملفات:** `app/miniapp_static/radial_layout_editor.js`,
  `app/miniapp_static/radial_layout_editor.css`,
  `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`,
  `tests/serverless/miniapp-redesign.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت اختبارات 18/18 و`npm run check:miniapp`.
  نُشر Telegram Cloud Revision 295؛ تأكدت الصفحة والأصول المباشرة من
  التحميل ووجود محرر السحب بصيغة opt-in.
- **GitHub/النشر:** رُفع commit `cbac18fb` ونُشر Telegram Cloud بنجاح.
## 2026-12-13 — تنظيف وتجهيز حزمة Frontend للمُسْتَخْدَم الخارجي

- **التغيير:** أُزيلت جميع ملفات/اختبارات محرر القائمة الدائرية والتخطيط
  التجريبي من الواجهة النشطة، وأُعيد زر `+` إلى قائمة أنواع البلوكات الأصلية.
  أُعدت حزمة مضغوطة للواجهة مع وثائق المعمارية والتسليم دون نشر أو commit.
- **السبب:** طلب المالك التفافاسته النتيجة السلبية المتراكمة وضرورة تسليم
  الواجهة النقية إلى مهندس فرونت اند آخر مع توثيق البنية المنطقية.
- **الملفات:** `app/miniapp_static/app.js`,
  `app/miniapp_static/editor.html`,
  حذف `radial_block_menu.*` و`radial_layout_editor.*`,
  حذف اختبارات radial من `miniapp-redesign.test.mjs`,
  `md_files/log.md`.
- **التحقق:** نجح `node --check app/miniapp_static/app.js`،
  ونجح `npm run check:miniapp` (62 أصلاً ثابتاً)، ولا توجد مراجع
  للملفات التجريبية في الواجهة أو الاختبارات.
- **GitHub/النشر:** لم يُنفذ commit/push أو نشر Telegram/Cloudflare.
## 2026-12-22 - توحيد صيغة الأزرار الغنية في التذييل

- **التغيير:** أصلح محلل الأزرار المضمنة في محرر Mini App ليقبل صيغة الشرطة
  `{اسم الزر - الرابط}` وصيغة النقطتين `{اسم الزر:url:الرابط}`، ويحوّل زر
  التذييل إلى نواة زر مرئية بدل إظهار العلامات كنص خام. رُفع رقم نسخة
  `inline_text_tools.js` إلى `0.3.78` لمنع WebView من الاستمرار بعرض الأصل المخزّن.
- **السبب:** كان محلل الواجهة يتعرف فقط على صيغة النقطتين، رغم أن الدليل
  وخادم Telegram يدعمان صيغة الشرطة أيضًا، ما تسبب في تفاوت ظهور زر التذييل.
- **الملفات:** `app/miniapp_static/inline_text_tools.js`,
  `tests/serverless/miniapp-editor-library.test.mjs`,
  `tests/serverless/large-button-block.test.mjs`,
  `tests/serverless/miniapp-inline-button-selection.test.mjs`,
  `tests/serverless/channel-post-edit-import.test.mjs`, `md_files/log.md`.
- **التحقق:** نجح `npm run test:ci` الكامل، نجحت اختبارات المحلل والأزرار
  واستيراد القناة (53/53 في الفحص المركّز)، ونجح `git diff --check`.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram.
## 2026-12-23 - تداخل التفاصيل وأزرار قابلة لإعادة تخصيصها

- **التغيير:** وسّعت البلوكات الداخلية المدعومة داخل `Details` لتشمل بلوك
  تفاصيل متداخل وبلوك أزرار، وأصبح عرض التفاصيل المتداخلة في Mini App متكررًا
  بدلاً من التوقف عند عمقين، مع استمرار زر تعديل الزر لتغيير النص واللون والرابط
  دون إعادة إنشاء المحتوى. أصلحت إدارة Telegram الداخلية لتحديد التفاصيل
  المتداخلة بالبحث المتكرر داخل شجرة الأبناء، وليس بالبحث في البلوكات العلوية فقط.
  أصلحت تكرار الإنهاء أيضًا: الإنهاء يدمج التفاصيل الداخلية كطفل واحد في
  payload الأب، ويعيد الواجهة إلى شاشة بناء التفاصيل الأصلية بدل إبقائها في
  وضع التفاصيل الداخلية مرارًا. أضيف زر «إضافة بلوك أخ»؛ يحفظ التفاصيل
  الداخلية ويعرض مباشرةً قائمة أنواع الأخوة، فتُضاف وسائط أو بلوكات أخرى
  من دون إنهاء التفاصيل الداخلية ثم فتح الإضافة مرة أخرى.
- **السبب:** إضافة بلوك تفاصيل داخل بلوك تفاصيل وإدارة الأزرار داخل المحتوى
  الداخلي دون فقدان التنسيق أو إدخال النص من جديد.
- **الملفات:** `tgcloud/lib/editor-blocks.js`,
  `tgcloud/lib/editor-block-ui.js`,
  `tgcloud/lib/editor-extra-blocks.js`,
  `app/miniapp_static/details_nested_editor.js`,
  `tests/serverless/miniapp-composite-blocks.test.mjs`,
  `tests/serverless/editor-unified-limits.test.mjs`,
  `tests/serverless/editor-block-actions.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت 62/62 اختبارًا مركزة عبر
  `node --experimental-vm-modules --test tests/serverless/editor-block-actions.test.mjs tests/serverless/miniapp-composite-blocks.test.mjs tests/serverless/editor-unified-limits.test.mjs tests/serverless/large-button-block.test.mjs`
  ونجح `git diff --check`. لم تُجرَ التجربة الإنتاجية لاختصار إضافة
  البلوك الأخوي حتى اكتمال نشر Telegram Serverless المصرح به.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو نشر Telegram
  Serverless أو Cloudflare.
## 2026-12-23 - جعل مميزات Plus مجانية وإلغاء باقة Plus

- **التغيير:** حوّلت حدود Plus إلى المميزات الدائمة للحساب المجاني:
  25,000 حرف، 200 بلوك، عمق تداخل 8، 25 وسائط، 12 عمود جدول،
  50 صفحة و8 حزم إيموجي. أزيلت باقة Plus من سياسة الأسعار وكتالوج Mini App،
  وأصبحت إزالة الحقوق قابلة للإدارة لكل الحسابات مع بقاء الإخفاء الافتراضي.
- **الإشعار والسياسة:** أضيف تنبيه ترحيبي يوضح أن مميزات Plus مجانية للجميع،
  وأن Plus اختفت وأن Golden Ticket هو الاشتراك المدفوع الوحيد المتبقي.
  أُضيفت في `/privacy` عبارة أن الوعد الدائم قد يتغير مستقبلاً وفق سياسات
  تليكرام أو قيود المنصة أو قرارات تشغيل البوت.
- **الملفات:** `tgcloud/lib/subscription-policy.js`,
  `app/miniapp_static/subscription_offers.js`,
  `app/miniapp_static/plan_catalog.generated.js`,
  `tgcloud/lib/welcome.js`, `tgcloud/lib/privacy.js`,
  `tgcloud/lib/branding.js`, `tgcloud/lib/schedule-policy.js`,
  `md_files/sups.md`, `md_files/docs/subscription-rollout.md`,
  واختبارات اشتراكات/حصص/ترويسات مرتبطة، `md_files/log.md`.
- **Rich Donate:** يلزم تغيير مستقل في مستودع `ihhaiq/richDonate` لإزالة بيع
  أو سلة Plus وإيقاف قبول الفواتير أو منح Plus كاشتراك قابل للشراء؛ لا يمس
  سجلات الهدايا أو Golden. المالك أجاز هذا النطاق، لكن المستودع غير متاح
  حاليًا لمصادقة Git المحلية واستجابة GitHub أعادت 404 للحساب المتاح؛ لم يُنفذ
  أي تغيير أو commit أو push أو نشر في ذلك المستودع.
- **التحقق:** نجحت مواءمة كتالوج الخطط وMini App، ونجحت مجموعة CI كاملة:
  634/634 اختبارًا، ونجح فحص `check:plans` و`check:miniapp`.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو migration أو نشر
  Telegram Serverless أو Cloudflare.

## 2026-12-23 - لوحة نتائج النشر بروابط المحادثات

- **التغيير:** استبدلت شاشة نتيجة النشر بالقائمة المختصرة فقط:
  نجح، فشل، بوت الدعم عند وجود فشل، وأزرار Rich بزر رابط المنشور.
  منشور ناجح واحد يظهر بزر «المنشور»، بينما النجاح في محادثات متعددة يظهر
  زرًا غنيًا باسم كل محادثة مع رابط رسالتها المنشورة. أزيلت إعدادات النشر
  وتأكيد الإرسال من شاشة النتيجة النهائية.
- **الملفات:** `tgcloud/lib/publish.js`,
  `tests/serverless/publish-flow.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت 30/30 فحوصًا مركزة لتدفق النشر والأخطاء والحدود.
- **GitHub/النشر:** تغيير محلي؛ لا commit أو GitHub push أو migration أو نشر
  Telegram Serverless أو Cloudflare.

## 2026-12-23 - إزالة رابط تجديد Plus المتقاعد

- **التغيير:** أزلت رابط `buyPlus` من إشعارات انتهاء الاشتراك؛ تبقى رسالة Plus
  القديمة بلا زر تجديد، وتظل روابط Golden كما هي.
- **السبب:** أفاد المالك بأن Rich Donate أوقف بيع Plus، فلا ينبغي توجيه
  أصحاب السجلات القديمة إلى عرض متقاعد.
- **الملفات:** `tgcloud/lib/subscription-reminders.js`,
  `tests/serverless/subscription-reminders.test.mjs`,
  `md_files/docs/subscription-rollout.md`, `md_files/log.md`.
- **التحقق:** نجحت 19/19 اختبارات مركزة لتدفق النشر وإشعارات الاشتراك،
  ونجح `git diff --check`. يتضمن اختبار النشر مسار ضغط `r:post` عبر معالج
  callback الفعلي إلى قائمة الوجهات.
- **Rich Donate:** أفاد المالك أن وكيل Rich Donate أزال Plus من البيع والهدايا
  الجديدة وأبقى السجلات القديمة؛ أُعلن عن نجاح 101/101 اختبارًا. لم يُفحص
  المستودع الآخر هنا، ولم يُنشر التغيير أو يُتحقق حيًا من العقد.
- **GitHub/النشر:** تعديل محلي فقط؛ لا commit أو GitHub push أو migration أو
  نشر Telegram Serverless أو Cloudflare.

## 2026-12-23 - تحسين نتيجة النشر والعودة للمحرر

- **التغيير:** أضفت علامتي ✅ و❌ قبل عددي النجاح والفشل، وأظهرت دائمًا سطر
  «الدعم : @Rlchsupportbot»، وأضفت زر «رجوع للمحرر» يعيد عرض
  المحرر بعد ظهور نتيجة النشر مع إبقاء روابط المنشورات.
- **السبب:** تسهيل قراءة نتيجة الإرسال والعودة لمتابعة التحرير دون بدء جلسة جديدة.
- **الملفات:** `tgcloud/lib/publish.js`,
  `tests/serverless/publish-flow.test.mjs`, `md_files/log.md`.
- **التحقق:** نجحت 30/30 اختبارات مركزة للنشر والأخطاء وإشعارات الاشتراك،
  ثم نجحت 10/10 اختبارات تدفق النشر بعد جعل سطر الدعم دائمًا؛ ونجح
  `git diff --check`. اختُبر رجوع الزر فعليًا عبر معالج callback في
  الاختبار، وليس على Telegram حي.
- **GitHub/النشر:** تعديل محلي؛ لا commit أو GitHub push أو نشر Telegram
  Serverless أو Cloudflare.
