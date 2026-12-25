import { api, db } from 'sdk';
import { goldenGiftStatus } from 'lib/golden-gifts';
import { normalizePublishError, isDefinitePublishRejection } from 'lib/publish-errors';
import { and, asc, desc, eq, gt, lt, lte, sql } from 'sdk/db';
import { goldenCampaigns, goldenBroadcasts, goldenAnnouncements, legacyStates, usageUsers } from 'schema';
import { logError } from 'lib/error-log';
import { isDeveloper } from 'lib/developer-access';
import { resolveLanguage } from 'lib/i18n';

const now = () => Math.floor(Date.now()/1000);
const BATCH_SIZE = 20;
// Only enumerated failure categories are retained; never raw Telegram errors.
export function giftDeliveryReason(error) {
  const f=normalizePublishError(error);
  const d=String(error?.description||error?.response?.description||error?.message||'').toLowerCase();
  if(f.code==='PUBLISH_BOT_BLOCKED')return 'BOT_BLOCKED';
  if(/user is deactivated|user deactivated/.test(d))return 'USER_DEACTIVATED';
  if(/user not found/.test(d))return 'USER_NOT_FOUND';
  if(f.code==='PUBLISH_PRIVATE_UNAVAILABLE')return 'PRIVATE_UNAVAILABLE';
  if(f.code==='PUBLISH_RATE_LIMITED')return 'RATE_LIMITED';
  if(f.code==='PUBLISH_BUTTON_INVALID')return 'BUTTON_INVALID';
  if(f.code==='PUBLISH_CONTENT_INVALID')return 'CONTENT_INVALID';
  if(f.code==='PUBLISH_CONTENT_TOO_LARGE')return 'CONTENT_TOO_LARGE';
  if(f.code==='PUBLISH_FAILED')return 'UNCONFIRMED_OTHER';
  return String(f.code||'UNKNOWN').slice(0,50);
}
async function recordDeliveryReason(key,code,status) {
  const namespace='golden_delivery:'+key,payload={code,status};
  try {
    await db.insert(legacyStates).values({namespace,payload,updatedAt:now()})
      .onConflictDoUpdate({target:legacyStates.namespace,set:{payload,updatedAt:now()}}).run();
  }catch(error){console.warn('Could not store delivery reason',key,error);}
}
export async function birthdayFailureBreakdown() {
  const current=await birthdayCampaignStatus();
  if(!current)return {current:null,rows:[]};
  const rows=await db.all(sql`SELECT a.status AS status,
    COALESCE(json_extract(l.payload,'$.code'),'NOT_RECORDED') AS reason,
    COUNT(*) AS total
    FROM golden_announcements a LEFT JOIN legacy_states l
      ON l.namespace=('golden_delivery:' || a.key)
    WHERE a.month=${current.month} AND a.round=${current.round}
      AND a.status IN ('failed','unavailable','uncertain','sending')
    GROUP BY a.status,reason ORDER BY total DESC LIMIT 30`);
  const samples=await db.all(sql`SELECT a.user_id AS user_id,a.status AS status,
    COALESCE(json_extract(l.payload,'$.code'),'NOT_RECORDED') AS reason
    FROM golden_announcements a LEFT JOIN legacy_states l
      ON l.namespace=('golden_delivery:' || a.key)
    WHERE a.month=${current.month} AND a.round=${current.round}
      AND a.status IN ('failed','unavailable','uncertain','sending')
    ORDER BY a.updated_at DESC, a.user_id DESC LIMIT 12`);
  return {current,rows,samples};
}
export function birthdayFailureText(data) {
  if(!data?.current)return 'ماكو حملة إهداء مسجلة.';
  const labels={BOT_BLOCKED:'حظر البوت',USER_DEACTIVATED:'حساب معطّل',
    USER_NOT_FOUND:'مستخدم غير موجود',PRIVATE_UNAVAILABLE:'محادثة خاصة غير متاحة',
    RATE_LIMITED:'تقييد إرسال',BUTTON_INVALID:'زر مرفوض',
    CONTENT_INVALID:'تنسيق مرفوض',CONTENT_TOO_LARGE:'محتوى طويل',
    UNCONFIRMED_OTHER:'نتيجة غير مؤكدة',NOT_RECORDED:'السبب لم يُسجّل سابقاً',
    INTERRUPTED:'انقطاع أثناء الإرسال',ENTITLEMENT_LOOKUP:'خطأ فحص الاستحقاق'};
  return '📋 أسباب تعذر الإهداء — '+data.current.month+' / الجولة '+data.current.round+'\n'
    +(data.rows.length?data.rows.map(r=>'• '+(labels[r.reason]||r.reason)+' ('+r.status+'): '+r.total).join('\n'):'لا توجد إخفاقات بهذه الجولة.')
    +(data.samples?.length?'\n\nآخر 12 حالة (معرّف / نتيجة / سبب):\n'+
      data.samples.map(r=>r.user_id+' / '+r.status+' / '+(labels[r.reason]||r.reason)).join('\n'):'')
    +'\nالأسباب التاريخية غير المسجلة لا يمكن استنتاجها من حالة الإرسال.';
}

const CAKE = {type:'custom_emoji',custom_emoji_id:'5427201480740321598',alternative_text:'🎂'};
export function birthdayAnnouncement(languageCode, { preview=false, campaign=null }={}) {
  const arabic=/^ar(?:[-_]|$)/i.test(String(languageCode||''));
  // The test looks identical, but its button can never activate a real coupon.
  const activate={type:'button',button:{text:arabic?'فعلها':'Active',
    callback_data:preview?'dev:golden:preview:activate':campaign?'gift:activate:'+campaign:'gift:activate'}};
  return arabic ? {is_rtl:true,blocks:[
    {type:'heading',size:1,text:['عيد ميلادي اليوم ',CAKE,'!']},
    {type:'footer',text:['وصلت الك باقة golden ticket ',activate,'.']},
  ]} : {blocks:[
    {type:'heading',size:1,text:["It's my BIRTHDAY ",CAKE,',']},
    {type:'footer',text:["Here's a gold ticket as a gift from me. ",activate,' it and wish me a happy new year.']},
  ]};
}

const CHRISTMAS_COPY = {
  ar:['هدية رأس السنة ❄️🥳','تفعيل الهدية','٣ أشهر من اشتراك التذكرة الذهبية بشكل مجاني','ستحصل على ..','حتى 32٬768 حرفاً للرسالة الواحدة\nحتى 500 بلوكاً و16 مستوى تداخل\nحتى 50 مرفقاً و20 عموداً في الجدول\n150 صفحة محفوظة و50 حزمة إيموجي\nإزالة العلامة التجارية وأهلية الوصول المبكر لـGolden'],
  en:['Christmas gift ❄️🥳','Activate gift','3 months of Golden Ticket subscription free','You will get...','Up to 32,768 characters per message\nUp to 500 blocks and 16 nesting levels\nUp to 50 media attachments and 20 table columns\n150 saved pages and 50 emoji packs\nBranding removal and Golden early-access eligibility'],
  es:['Regalo de Navidad ❄️🥳','Activar regalo','3 meses de suscripción Golden Ticket gratis','Obtendrás...','Hasta 32 768 caracteres por mensaje\nHasta 500 bloques y 16 niveles de anidación\nHasta 50 archivos multimedia y 20 columnas de tabla\n150 páginas guardadas y 50 paquetes de emojis\nSin marca y acceso anticipado de Golden'],
  de:['Weihnachtsgeschenk ❄️🥳','Geschenk aktivieren','3 Monate Golden-Ticket-Abonnement kostenlos','Du erhältst...','Bis zu 32.768 Zeichen pro Nachricht\nBis zu 500 Blöcke und 16 Verschachtelungsebenen\nBis zu 50 Medien und 20 Tabellenspalten\n150 gespeicherte Seiten und 50 Emoji-Pakete\nKeine Markenkennzeichnung und Golden-Frühzugang'],
  it:['Regalo di Natale ❄️🥳','Attiva regalo','3 mesi di abbonamento Golden Ticket gratis','Riceverai...','Fino a 32.768 caratteri per messaggio\nFino a 500 blocchi e 16 livelli di annidamento\nFino a 50 allegati multimediali e 20 colonne\n150 pagine salvate e 50 pacchetti emoji\nRimozione marchio e accesso anticipato Golden'],
  pt:['Presente de Natal ❄️🥳','Ativar presente','3 meses de assinatura Golden Ticket grátis','Você receberá...','Até 32.768 caracteres por mensagem\nAté 500 blocos e 16 níveis de aninhamento\nAté 50 anexos de mídia e 20 colunas\n150 páginas salvas e 50 pacotes de emojis\nRemoção da marca e acesso antecipado Golden'],
  nl:['Kerstcadeau ❄️🥳','Cadeau activeren','3 maanden Golden Ticket gratis','Je krijgt...','Tot 32.768 tekens per bericht\nTot 500 blokken en 16 nestingniveaus\nTot 50 media en 20 tabelkolommen\n150 opgeslagen pagina’s en 50 emoticonpakketten\nGeen branding en vroege toegang voor Golden'],
  pl:['Prezent świąteczny ❄️🥳','Aktywuj prezent','3 miesiące subskrypcji Golden Ticket za darmo','Otrzymasz...','Do 32 768 znaków na wiadomość\nDo 500 bloków i 16 poziomów zagnieżdżenia\nDo 50 multimedia i 20 kolumn tabeli\n150 zapisanych stron i 50 pakietów emoji\nUsunięcie znakowania i wcześniejszy dostęp Golden'],
  uk:['Різдвяний подарунок ❄️🥳','Активувати подарунок','3 місяці підписки Golden Ticket безкоштовно','Ви отримаєте...','До 32 768 символів на повідомлення\nДо 500 блоків і 16 рівнів вкладеності\nДо 50 медіавкладень і 20 колонок таблиці\n150 збережених сторінок і 50 наборів emoji\nПриховане брендування та ранній доступ Golden'],
  ru:['Рождественский подарок ❄️🥳','Активировать подарок','3 месяца подписки Golden Ticket бесплатно','Вы получите...','До 32 768 символов на сообщение\nДо 500 блоков и 16 уровней вложенности\nДо 50 медиа и 20 колонок таблицы\n150 сохранённых страниц и 50 наборов emoji\nСкрытие брендинга и ранний доступ Golden'],
  tr:['Noel hediyesi ❄️🥳','Hediye etkinleştir','3 ay Golden Ticket aboneliği ücretsiz','Şunları elde edeceksiniz...','Mesaj başına 32.768 karaktere kadar\n500 blok ve 16 iç içe düzeye kadar\n50 medya eki ve 20 tablo sütununa kadar\n150 kayıtlı sayfa ve 50 emoji paketi\nMarkalaşma kaldırma ve Golden erken erişim'],
  ur:['کرسمس کا تحفہ ❄️🥳','تحفہ فعال کریں','3 ماہ Golden Ticket سبسکرپشن مفت','آپ کو ملے گا...','ہر پیغام میں 32٬768 حروف تک\n500 بلاکس اور 16 nesting levels تک\n50 میڈیا اور 20 جدول کالم تک\n150 محفوظ صفحات اور 50 emoji پیک\nبرانڈنگ ہٹانا اور Golden ابتدائی رسائی'],
  hi:['क्रिसमस का तोहफा ❄️🥳','तोहफा सक्रिय करें','3 महीने Golden Ticket सब्सक्रिप्शन मुफ़्त','आपको मिलेगा...','हर संदेश में 32,768 अक्षरों तक\n500 ब्लॉक और 16 नेस्टिंग स्तर तक\n50 मीडिया और 20 टेबल कॉलम तक\n150 सहेजे पृष्ठ और 50 emoji पैक\nब्रांडिंग हटाना और Golden प्रारंभिक पहुंच'],
  id:['Hadiah Natal ❄️🥳','Aktifkan hadiah','3 bulan langganan Golden Ticket gratis','Anda akan mendapatkan...','Hingga 32.768 karakter per pesan\nHingga 500 blok dan 16 tingkat bersarang\nHingga 50 media dan 20 kolom tabel\n150 halaman tersimpan dan 50 paket emoji\nPenghapusan merek dan akses awal Golden'],
  ja:['クリスマスプレゼント ❄️🥳','プレゼントを有効化','Golden Ticket 3か月分無料','受けられる特典...','メッセージあたり最大32,768文字\n最大500ブロック、ネスト16階層\nメディア50件、表20列まで\n保存ページ150件と絵文字パック50件\nブランド表示の削除とGolden先行アクセス'],
  ko:['크리스마스 선물 ❄️🥳','선물 활성화','Golden Ticket 3개월 무료','받게 되는 혜택...','메시지당 최대 32,768자\n최대 500개 블록 및 16단계 중첩\n미디어 50개 및 표 20열까지\n저장 페이지 150개와 이모지 팩 50개\n브랜딩 제거 및 Golden 얼리 액세스'],
  vi:['Quà Giáng sinh ❄️🥳','Kích hoạt quà','3 tháng đăng ký Golden Ticket miễn phí','Bạn sẽ nhận được...','Tối đa 32.768 ký tự mỗi tin nhắn\nTối đa 500 khối và 16 cấp lồng nhau\nTối đa 50 tệp đa phương tiện và 20 cột bảng\n150 trang đã lưu và 50 gói emoji\nXóa thương hiệu và quyền truy cập sớm Golden'],
  th:['ของขวัญคริสต์มาส ❄️🥳','เปิดใช้งานของขวัญ','ฟรี 3 เดือนสำหรับสมาชิก Golden Ticket','คุณจะได้รับ...','สูงสุด 32,768 ตัวอักษรต่อข้อความ\nสูงสุด 500 บล็อกและ 16 ระดับซ้อน\nสูงสุด 50 ไฟล์สื่อและ 20 คอลัมน์ตาราง\nหน้าเก็บไว้ 150 หน้าและชุดอีโมจิ 50 ชุด\nซ่อนแบรนด์และสิทธิ์เข้าถึง Golden ก่อนใคร'],
  'zh-hans':['圣诞礼物 ❄️🥳','激活礼物','免费获得 3 个月 Golden Ticket','您将获得...','每条消息最多 32,768 个字符\n最多 500 个块和 16 层嵌套\n最多 50 个媒体附件和 20 列表格\n150 个保存页面和 50 个表情包\n移除品牌标识和 Golden 早期访问资格'],
  'zh-hant':['聖誕禮物 ❄️🥳','啟用禮物','免費獲得 3 個月 Golden Ticket','您將獲得...','每則訊息最多 32,768 個字元\n最多 500 個區塊和 16 層巢狀\n最多 50 個媒體附件和 20 列表格\n150 個儲存頁面和 50 個表情包\n移除品牌標識與 Golden 搶先體驗資格'],
};
export function christmasAnnouncement(languageCode, { preview=false, campaign=null, privateLink=false }={}) {
  const code=resolveLanguage(languageCode);
  const copy=CHRISTMAS_COPY[code]||CHRISTMAS_COPY.en;
  const activateButton=(callbackText, previewCallback) => privateLink && campaign
    ? {text:callbackText,url:'https://t.me/RichCustomizebot?start=cgift_'+campaign,style:'primary'}
    : {text:callbackText,callback_data:preview?previewCallback:campaign?'gift:activate:'+campaign:'gift:activate',style:'primary'};
  if (code==='ar') {
    return {is_rtl:true,blocks:[
      {type:'heading',size:1,text:'هدية رأس السنة ❄️🥳'},
      {type:'divider'},
      {type:'paragraph',text:'٣ أشهر من اشتراك التذكرة الذهبية بشكل مجاني'},
      {type:'details',summary:'ستحصل على ..',blocks:[
        {type:'paragraph',text:'حتى 32٬768 حرفاً للرسالة الواحدة'},
        {type:'paragraph',text:'حتى 500 بلوكاً و16 مستوى تداخل'},
        {type:'paragraph',text:'حتى 50 مرفقاً و20 عموداً في الجدول'},
        {type:'paragraph',text:'150 صفحة محفوظة و50 حزمة إيموجي'},
        {type:'paragraph',text:'إزالة الحقوق والوصول المبكر للميزات قبل الجميع '},
      ]},
      {type:'buttons',buttons:[activateButton('تفعيل الهدية','christmas:preview')],align:'center'},
    ]};
  }
  const blocks=[
    {type:'heading',size:1,text:copy[0]},
    {type:'divider'},
    {type:'paragraph',text:copy[2]},
    {type:'details',summary:copy[3],blocks:copy[4].split('\n').map(text=>({type:'paragraph',text}))},
    {type:'buttons',buttons:[activateButton(copy[1],'christmas:preview')],align:'center'},
  ];
  if (code==='en') {
    blocks.push({
      type:'paragraph',
      text:{type:'button',button:{
        text:'translate A文',
        url:'https://t.me/RichCustomizebot?start='+ (campaign?'cgift_'+campaign:'tool'),
      }},
    });
  }
  return {blocks};
}
// Developer-only, single-recipient preview. Never creates a campaign, claim,
// broadcast, scheduler job or recipient list; callback is deliberately inert.
export async function sendBirthdayAnnouncementTest(userId, languageCode) {
  const recipient=Number(userId);
  if (!isDeveloper(recipient)) throw new Error('Developer access required');
  return api.sendRichMessage({
    chat_id:recipient,
    rich_message:birthdayAnnouncement(languageCode,{preview:true}),
  });
}

// Only a definite formatting rejection permits a fallback; timeouts may have
// already delivered the rich message and must never cause a duplicate send.
async function deliverAnnouncement(user, campaign) {
  try {
    const richMessage=String(campaign||'').startsWith('christmas-')
      ? christmasAnnouncement(user.languageCode,{campaign})
      : birthdayAnnouncement(user.languageCode,{campaign});
    return await api.sendRichMessage({chat_id:user.userId,rich_message:richMessage});
  } catch(error) {
    const failure=normalizePublishError(error);
    if(!['PUBLISH_CONTENT_INVALID','PUBLISH_BUTTON_INVALID','PUBLISH_CONTENT_TOO_LARGE'].includes(failure.code)
      || !isDefinitePublishRejection(error))throw error;
    const ar=/^ar(?:[-_]|$)/i.test(String(user.languageCode||''));
    const christmas=String(campaign||'').startsWith('christmas-');
    return api.sendMessage({chat_id:user.userId,
      text:christmas?(ar?'هدية رأس السنة ❄️🥳\nاضغط لتفعيل هديتك.':'Christmas gift ❄️🥳\nActivate your gift below.')
        :(ar?'عيد ميلادي اليوم 🎂!\nوصلت الك باقة Golden Ticket هدية، اضغط لتفعيلها.':"It's my BIRTHDAY 🎂!\nHere's a Golden Ticket as a gift. Activate it below."),
      reply_markup:{inline_keyboard:[[{text:ar?(christmas?'تفعيل الهدية':'فعلها'):'Activate',callback_data:'gift:activate:'+campaign}]]},
    });
  }
}

async function register(row) {
  await api.sendMessage({chat_id:-1003993506865,disable_notification:true,
    text:'/rcb_schedule_register@Richminiappsbot\n'+JSON.stringify({protocol:'RCB1',
      tag:'#جدولة',request_id:'birthday_'+row.jobId+'_'+row.revision,
      job_id:row.jobId,revision:row.revision,run_at:row.runAt})});
}
async function complete(row) {
  await api.sendMessage({chat_id:-1003993506865,disable_notification:true,
    text:'/rcb_schedule_result@Richminiappsbot\n'+JSON.stringify({protocol:'RCB1',
      tag:'#جدولة',request_id:'birthday_done_'+row.jobId+'_'+row.revision,
      job_id:row.jobId,revision:row.revision,status:'sent'})});
}
export async function ensureBirthdayBroadcast(campaign, actorId) {
  await db.insert(goldenBroadcasts).values({month:campaign.month,
    jobId:campaign.jobId.replace('gft_','gfb_'),actorId:Number(actorId),revision:1,cursor:0,round:1,
    runAt:now(),leaseUntil:0,status:'pending'})
    .onConflictDoNothing({target:goldenBroadcasts.month}).run();
  let row=await db.select().from(goldenBroadcasts).where(eq(goldenBroadcasts.month,campaign.month)).get();
  if(row.status==='done') {
    const restarted=await db.update(goldenBroadcasts).set({round:(Number(row.round)||1)+1,
      revision:row.revision+1,cursor:0,leaseUntil:0,status:'pending',runAt:now()})
      .where(and(eq(goldenBroadcasts.month,row.month),eq(goldenBroadcasts.revision,row.revision),eq(goldenBroadcasts.status,'done')))
      .returning().run();
    row=restarted?.[0]||await db.select().from(goldenBroadcasts).where(eq(goldenBroadcasts.month,campaign.month)).get();
  }
  if(row.status==='pending') {
    // Replays repair an uncertain registration without issuing another gift.
    const refreshed={...row,runAt:Math.max(now(),row.runAt)};
    await db.update(goldenBroadcasts).set({runAt:refreshed.runAt}).where(and(
      eq(goldenBroadcasts.month,row.month),eq(goldenBroadcasts.revision,row.revision))).run();
    await register(refreshed);
  }
}
const DELIVERY_STATES=['sent','failed','unavailable','uncertain','retry','sending','skipped'];
async function deliveryCounts(month,round=1) {
  const counts={sent:0,failed:0,unavailable:0,uncertain:0,retry:0,sending:0,skipped:0};
  for(const status of DELIVERY_STATES) {
    counts[status]=await db.$count(goldenAnnouncements,and(
      eq(goldenAnnouncements.month,month),eq(goldenAnnouncements.round,round),eq(goldenAnnouncements.status,status)));
  }
  return counts;
}
async function campaignSnapshot(row) {
  if(!row)return null;
  const campaign=await db.select().from(goldenCampaigns).where(eq(goldenCampaigns.month,row.month)).get();
  const eligible=campaign?await db.$count(usageUsers,lte(usageUsers.firstSeen,campaign.issuedAt)):0;
  return {month:row.month,round:Number(row.round)||1,status:row.status,revision:row.revision,
    nextRunAt:row.runAt,claimUntil:0,
    eligible,counts:await deliveryCounts(row.month,Number(row.round)||1)};
}
export async function birthdayCampaignStatus() {
  const rows=await db.select().from(goldenBroadcasts).orderBy(desc(goldenBroadcasts.month)).limit(1).all();
  return campaignSnapshot(rows[0]||null);
}
export function birthdayReportText(snapshot, {error=false}={}) {
  if(!snapshot)return '🎁 ماكو حملة إهداء مسجلة بعد.';
  const c=snapshot.counts;
  const handled=c.sent+c.failed+c.unavailable+c.uncertain+c.sending+(c.skipped||0);
  const pending=Math.max(0,snapshot.eligible-handled);
  const phase=snapshot.status==='done'
    ? 'انتهى المرور على المستلمين'
    : (snapshot.status==='pending'?'قيد الانتظار / الإرسال':'حالة '+snapshot.status);
  return (error?'⚠️ تنبيه تعثر الإهداء':'🎁 تقرير إهداء القسيمة')+'\n'
    +'الحملة: '+snapshot.month+' · جولة التذكير: '+(snapshot.round||1)+'\n'
    +'الحالة: '+phase+'\n'
    +'المؤهلون: '+snapshot.eligible+'\n'
    +'قبله تليكرام: '+c.sent+'\n'
    +'تعذر إيصالها: '+(c.failed+c.unavailable)+'\n'
    +'غير مؤكد: '+(c.uncertain+c.sending)+'\n'
    +'لا توجد هدية معلقة / مفعلة سابقاً: '+(c.skipped||0)+'\n'
    +(snapshot.status==='done'?'لم تُرسل بهذه الجولة: ':'بانتظار الإرسال أو إعادة المحاولة: ')+pending+'\n'
    +'منها بانتظار رفع تقييد تليكرام: '+c.retry+'\n'
    +(snapshot.status==='pending' && pending>0
      ? 'الحد الأدنى التقريبي للمتبقي: '+Math.ceil(pending/BATCH_SIZE)+' دقيقة عند تشغيل العامل كل دقيقة.\n'
      : '')
    +(snapshot.status==='pending' && Number(snapshot.nextRunAt)<now()-180
      ? '⚠️ الدفعة متأخرة أكثر من 3 دقائق: افحص Cloudflare Worker والجسر.\n'
      : '')
    +'القبول من تليكرام مو دليل قراءة الرسالة.';
}
async function notifyOnce(row,type,body) {
  const namespace='golden_notice:'+row.month+':'+((Number(row.round)||1)>1?'round'+row.round+':':'')+type;
  const claimed=await db.insert(legacyStates).values({
    namespace,payload:{actor_id:row.actorId,status:'sending'},updatedAt:now(),
  }).onConflictDoNothing({target:legacyStates.namespace}).returning().run();
  if(!claimed?.length) {
    const existing=await db.select().from(legacyStates).where(eq(legacyStates.namespace,namespace)).get();
    // Legacy records and ambiguous outcomes are not blindly resent.
    if(existing?.payload?.status==='sending') {
      if(Number(existing.updatedAt)>now()-120)return false;
      await db.update(legacyStates).set({payload:{actor_id:row.actorId,status:'uncertain'},updatedAt:now()})
        .where(and(eq(legacyStates.namespace,namespace),eq(legacyStates.updatedAt,existing.updatedAt))).run();
      return true;
    }
    if(existing?.payload?.status!=='retry') return true;
    if(Number(existing.payload.retryAt)>now()) return false;
    const locked=await db.update(legacyStates).set({payload:{actor_id:row.actorId,status:'sending'},updatedAt:Math.max(now(),Number(existing.updatedAt)+1)})
      .where(and(eq(legacyStates.namespace,namespace),eq(legacyStates.updatedAt,existing.updatedAt)))
      .returning().run();
    if(!locked?.length)return false;
  }
  let status='sent',retryAt=0;
  try {
    // Prefer the donation bot for operator notices. The editor remains a
    // temporary fallback until private Bot-to-Bot messaging is deployed.
    const noticeKey=[row.month,row.round||1,type].join(':');
    const noticeId='rdn_'+Array.from(noticeKey).map(char => char.charCodeAt(0))
      .map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,32).padEnd(32,'0');
    try {
      await api.sendMessage({chat_id:'@richDonateBot',disable_notification:true,
        text:'/rdm_notice_v1 '+JSON.stringify({notice_id:noticeId,user_id:row.actorId,text:body})});
    }catch(bridgeError) {
      console.warn('Donation console notice unavailable; using editor fallback',bridgeError);
      await api.sendMessage({chat_id:row.actorId,text:body});
    }
  }
  catch(error){
    const failure=normalizePublishError(error);
    const permanent=['PUBLISH_BOT_BLOCKED','PUBLISH_PRIVATE_UNAVAILABLE'].includes(failure.code);
    status=!permanent && isDefinitePublishRejection(error)?'retry':'uncertain';
    retryAt=now()+Math.max(60,Number(failure.retry_after)||60);
    console.warn('Golden campaign notice not delivered',type,row.month,status);
  }
  await db.update(legacyStates).set({payload:{actor_id:row.actorId,status,retryAt},updatedAt:now()})
    .where(eq(legacyStates.namespace,namespace)).run();
  return status!=='retry';
}
async function notifyCompleted(row) {
  try{
    const snapshot=await campaignSnapshot(row);
    return await notifyOnce(row,'complete','✅ انتهت عملية الإرسال.\n'+birthdayReportText({...snapshot,status:'done'}));
  }catch(error){console.warn('Could not send golden campaign summary',row.month);await logError('golden.broadcast.report',error,{userId:row.actorId});return false;}
}
async function notifyCriticalFailure(row,error) {
  try {
    await notifyOnce(row,'failure',
      '⚠️ تعثر إرسال حملة الإهداء '+row.month+' بسبب مشكلة تشغيلية.\n'
      +'افتح /dev ← حالة الإهداء للتحقق.\n'
      +'ماكو إعادة إرسال جماعية تلقائية من هذا التنبيه.');
  }catch(noticeError){console.warn('Could not notify developer about broadcast issue',row.month);}
  await logError('golden.broadcast.batch',error,{userId:row.actorId});
}

export async function runBirthdayBatch(jobId, revision) {
  const row=await db.select().from(goldenBroadcasts).where(eq(goldenBroadcasts.jobId,jobId)).get();
  if(!row) return;
  if(row.status==='done') { if(revision<=row.revision && await notifyCompleted(row)) await complete(row); return; }
  if(revision!==row.revision) { if(revision<row.revision) await register({...row,runAt:Math.max(now(),row.runAt)}); return; }
  if(row.runAt>now()) return;
  const campaign=await db.select().from(goldenCampaigns).where(eq(goldenCampaigns.month,row.month)).get();
  if(!campaign) return;
  const lease=now()+120;
  const locked=await db.update(goldenBroadcasts).set({leaseUntil:lease}).where(and(
    eq(goldenBroadcasts.month,row.month),eq(goldenBroadcasts.revision,revision),
    eq(goldenBroadcasts.status,'pending'),lt(goldenBroadcasts.leaseUntil,now())))
    .returning().run();
  if(!locked?.length) return;
  let cursor=row.cursor,delay=1,finished=false;
  const round=Number(row.round)||1;
  try {
    const users=await db.select().from(usageUsers).where(and(
      gt(usageUsers.userId,cursor),lte(usageUsers.firstSeen,campaign.issuedAt)))
      .orderBy(asc(usageUsers.userId)).limit(BATCH_SIZE).all();
    const started=Date.now();
    for(const user of users) {
      if(Date.now()-started>8000) break;
      const key=row.month+':'+(round>1?'round'+round+':':'')+user.userId;
      const inserted=await db.insert(goldenAnnouncements).values({key,month:row.month,
        userId:user.userId,round,status:'sending',updatedAt:now()})
        .onConflictDoNothing({target:goldenAnnouncements.key}).returning().run();
      const existing=inserted?.length?null:await db.select().from(goldenAnnouncements).where(eq(goldenAnnouncements.key,key)).get();
      if(existing && existing.status!=='retry') {
        // A process may die after Telegram accepted a send. Never blindly resend
        // an ambiguous result: retain an explicit uncertain record for review.
        if(existing.status==='sending') { await db.update(goldenAnnouncements).set({status:'uncertain',updatedAt:now()}).where(eq(goldenAnnouncements.key,key)).run(); await recordDeliveryReason(key,'INTERRUPTED','uncertain'); }
        cursor=user.userId;continue;
      }
      if(existing) await db.update(goldenAnnouncements).set({status:'sending',updatedAt:now()}).where(eq(goldenAnnouncements.key,key)).run();
      let gift;
      try {gift=await goldenGiftStatus(user.userId,now(),campaign.month);}
      catch(error) {
        // No Telegram send has happened: keep this recipient retryable.
        await db.update(goldenAnnouncements).set({status:'retry',updatedAt:now()}).where(eq(goldenAnnouncements.key,key)).run();
        await recordDeliveryReason(key,'ENTITLEMENT_LOOKUP','retry');
        throw error;
      }
      let status='sent', failureReason=null;
      try {
        if(!gift.available)status='skipped';
        else await deliverAnnouncement(user,gift.campaign);
      }
      catch(error) {
        const failure=normalizePublishError(error);
        if(failure.code==='PUBLISH_RATE_LIMITED') { status='retry';delay=Math.max(5,Number(failure.retry_after)||60); }
        else if(['PUBLISH_BOT_BLOCKED','PUBLISH_PRIVATE_UNAVAILABLE'].includes(failure.code)) status='unavailable';
        else status=isDefinitePublishRejection(error)?'failed':'uncertain';
        failureReason=giftDeliveryReason(error);
      }
      await db.update(goldenAnnouncements).set({status,updatedAt:now()}).where(eq(goldenAnnouncements.key,key)).run();
      if(failureReason) await recordDeliveryReason(key,failureReason,status);
      if(status==='retry') {
        await notifyOnce(row,'rate_limit',
          '⚠️ تليكرام قيّد إرسال حملة القسيمة '+row.month+'.\n'
          +'الإرسال راح ينتظر إعادة المحاولة بعد '+delay+' ثانية على الأقل.\n'
          +'افتح /dev ← حالة الإهداء للتفاصيل.');
        break;
      }
      cursor=user.userId;
    }
    finished=finished || (users.length<BATCH_SIZE && (users.length===0 || cursor===users.at(-1).userId));
    const next={...row,cursor,revision:finished?revision:revision+1,runAt:now()+delay,leaseUntil:0,status:finished?'done':'pending'};
    const saved=await db.update(goldenBroadcasts).set({cursor:next.cursor,revision:next.revision,runAt:next.runAt,leaseUntil:0,status:next.status})
      .where(and(eq(goldenBroadcasts.month,row.month),eq(goldenBroadcasts.revision,revision),eq(goldenBroadcasts.leaseUntil,lease))).returning().run();
    if(!saved?.length)return;
    if(finished) {
      if(await notifyCompleted(next)) await complete(next);
    } else await register(next);
  } catch (error) {
    await notifyCriticalFailure(row,error);
    throw error;
  } finally {
    await db.update(goldenBroadcasts).set({leaseUntil:0}).where(and(
      eq(goldenBroadcasts.month,row.month),eq(goldenBroadcasts.revision,revision),eq(goldenBroadcasts.leaseUntil,lease))).run();
  }
}
export async function receiveBirthdayReminder(source) {
  const match=String(source).match(/^\/rcb_schedule_(ack|due)@richcustomizebot\s+([\s\S]+)$/i);
  if(!match) return false;
  let data;try{data=JSON.parse(match[2]);}catch{return false;}
  if(!/^gfb_[a-f0-9]{32}$/.test(data?.job_id||'')) return false;
  if(data.protocol!=='RCB1'||!Number.isSafeInteger(data.revision)||data.revision<1)return true;
  if(match[1].toLowerCase()==='due') await runBirthdayBatch(data.job_id,data.revision);
  return true;
}
