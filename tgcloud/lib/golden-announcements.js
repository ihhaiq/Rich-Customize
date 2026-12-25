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
  ar:['هدية رأس السنة ❄️🥳','تفعيل الهدية'],
  en:['Christmas gift ❄️🥳','Activate gift'],
  es:['Regalo de Navidad ❄️🥳','Activar regalo'],
  de:['Weihnachtsgeschenk ❄️🥳','Geschenk aktivieren'],
  it:['Regalo di Natale ❄️🥳','Attiva regalo'],
  pt:['Presente de Natal ❄️🥳','Ativar presente'],
  nl:['Kerstcadeau ❄️🥳','Cadeau activeren'],
  pl:['Prezent świąteczny ❄️🥳','Aktywuj prezent'],
  uk:['Різдвяний подарунок ❄️🥳','Активувати подарунок'],
  ru:['Рождественский подарок ❄️🥳','Активировать подарок'],
  tr:['Noel hediyesi ❄️🥳','Hediye etkinleştir'],
  ur:['کرسمس کا تحفہ ❄️🥳','تحفہ فعال کریں'],
  hi:['क्रिसमस का तोहफा ❄️🥳','तोहफा सक्रिय करें'],
  id:['Hadiah Natal ❄️🥳','Aktifkan hadiah'],
  ja:['クリスマスプレゼント ❄️🥳','プレゼントを有効化'],
  ko:['크리스마스 선물 ❄️🥳','선물 활성화'],
  vi:['Quà Giáng sinh ❄️🥳','Kích hoạt quà'],
  th:['ของขวัญคริสต์มาส ❄️🥳','เปิดใช้งานของขวัญ'],
  'zh-hans':['圣诞礼物 ❄️🥳','激活礼物'],
  'zh-hant':['聖誕禮物 ❄️🥳','啟用禮物'],
};
export function christmasAnnouncement(languageCode, { preview=false, campaign=null }={}) {
  const code=resolveLanguage(languageCode);
  const copy=CHRISTMAS_COPY[code]||CHRISTMAS_COPY.en;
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
        {type:'paragraph',text:'إزالة العلامة التجارية وأهلية الوصول المبكر لـGolden'},
      ]},
      {type:'buttons',buttons:[{text:'تفعيل الهدية',callback_data:preview?'christmas:preview':campaign?'gift:activate:'+campaign:'gift:activate',style:'primary'}],align:'center'},
    ]};
  }
  const blocks=[
    {type:'heading',size:1,text:copy[0]},
    {type:'divider'},
    {type:'paragraph',text:'3 months of Golden Ticket subscription free'},
    {type:'details',summary:'You will get...',blocks:[
      {type:'paragraph',text:'Up to 32,768 characters per message'},
      {type:'paragraph',text:'Up to 500 blocks and 16 nesting levels'},
      {type:'paragraph',text:'Up to 50 media attachments and 20 table columns'},
      {type:'paragraph',text:'150 saved pages and 50 emoji packs'},
      {type:'paragraph',text:'Branding removal and Golden early-access eligibility'},
    ]},
    {type:'buttons',buttons:[{text:copy[1],callback_data:preview?'christmas:preview':campaign?'gift:activate:'+campaign:'gift:activate',style:'primary'}],align:'center'},
  ];
  if (code==='en') {
    blocks.push({
      type:'paragraph',
      text:{type:'button',button:{
        text:'translate A文',
        callback_data:campaign?'christmas:translate:'+campaign:'christmas:translate',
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
