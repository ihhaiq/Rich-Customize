import { christmasAnnouncement, ensureBirthdayBroadcast } from 'lib/golden-announcements';
import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { goldenCampaigns, goldenClaims, usageUsers } from 'schema';
import { isDeveloper } from 'lib/developer-access';
import { resolveLanguage } from 'lib/i18n';
import { logError } from 'lib/error-log';
import { withSupportContact } from 'lib/i18n';

export const GIFT_DURATION = 30 * 86400;
// claimUntil=0 means no activation deadline; old deadlines are no longer enforced.
export const CLAIM_WINDOW = 0;
const stamp = () => Math.floor(Date.now()/1000);
export function giftMonth(now) { return new Date((now+10800)*1000).toISOString().slice(0,7); }
function newId() {
  const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
  return 'gft_' + Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
async function relay(action, row, runAt) {
  await api.sendMessage({chat_id:-1003993506865,disable_notification:true,
    text:'/rcb_schedule_'+action+'@Richminiappsbot\n'+JSON.stringify({
      protocol:'RCB1',tag:'#جدولة',request_id:'gift_'+action+'_'+row.jobId,
      job_id:row.jobId,revision:1,...(action==='register'?{run_at:runAt}:{status:'sent'}),
    })});
}
async function register(row, runAt) {
  if(row.reminderReady || runAt<=stamp()) return;
  // Registration is replayable until a verified ACK arrives. Failure never
  // extends the entitlement; absolute server timestamps always enforce expiry.
  try { await relay('register',row,runAt); }
  catch { console.warn('Golden gift reminder registration pending',row.jobId); }
}
export async function issueGoldenGift(actor, now=stamp()) {
  if(!isDeveloper(actor)) throw new Error('Developer access required');
  const month=giftMonth(now);
  const rows=await db.insert(goldenCampaigns).values({month,jobId:newId(),issuedAt:now,
    claimUntil:0,duration:GIFT_DURATION,reminderReady:0})
    .onConflictDoNothing({target:goldenCampaigns.month}).returning().run();
  const campaign=await db.select().from(goldenCampaigns).where(eq(goldenCampaigns.month,month)).get();

  let announcementQueued=true;
  try { await ensureBirthdayBroadcast(campaign,actor); }
  catch { announcementQueued=false; console.warn('Birthday announcement queue registration pending',campaign.month); }
  return {created:Boolean(rows?.length),campaign,announcementQueued};
}
export async function issueChristmasGift(actor, now=stamp()) {
  if(!isDeveloper(actor)) throw new Error('Developer access required');
  const month='christmas-'+giftMonth(now);
  const rows=await db.insert(goldenCampaigns).values({month,jobId:newId(),issuedAt:now,
    claimUntil:0,duration:90*86400,reminderReady:0})
    .onConflictDoNothing({target:goldenCampaigns.month}).returning().run();
  const campaign=await db.select().from(goldenCampaigns).where(eq(goldenCampaigns.month,month)).get();

  let announcementQueued=true;
  try { await ensureBirthdayBroadcast(campaign,actor); }
  catch { announcementQueued=false; console.warn('Christmas gift announcement queue registration pending',campaign.month); }
  return {created:Boolean(rows?.length),campaign,announcementQueued};
}
export async function activeGoldenGift(userId, now=stamp()) {
  const rows=await db.select().from(goldenClaims).where(eq(goldenClaims.userId,Number(userId))).all();
  return rows.some(row=>Number(row.expiresAt)>now);
}
export async function goldenGiftStatus(userId, now=stamp(), targetMonth=null) {
  const id=Number(userId);
  if(!Number.isSafeInteger(id)||id<=0) return {Golden_ticket:false,expires_at:0,available:false};
  const claims=await db.select().from(goldenClaims).where(eq(goldenClaims.userId,id)).all();
  const expiresAt=Math.max(0,...claims.map(r=>Number(r.expiresAt)));
  for(const row of claims) if(row.expiresAt>now) await register(row,row.expiresAt);
  const user=await db.select().from(usageUsers).where(eq(usageUsers.userId,id)).get();
  const allCampaigns=await db.select().from(goldenCampaigns).all();
  const campaigns=allCampaigns
    .filter(row=>String(row.month).startsWith('christmas-')
      ? (!targetMonth || targetMonth===row.month || targetMonth==='legacy')
      : user && user.firstSeen<=row.issuedAt)
    .sort((a,b)=>a.issuedAt-b.issuedAt||a.month.localeCompare(b.month));
  // Every campaign issued while a gift was still unclaimed represents a
  // reminder of that pending gift, not another stackable month. Activation
  // consumes all offers issued up to that instant without rewriting old claims.
  const lastActivation=Math.max(0,...claims.map(r=>Number(r.activatedAt)||0));
  const target=targetMonth==='legacy'?campaigns[0]:targetMonth?campaigns.find(r=>r.month===targetMonth):null;
  const allowed=!targetMonth||Boolean(target);
  const campaign=allowed && expiresAt<=now ? campaigns.find(row=>
    row.issuedAt>lastActivation && (!target||row.issuedAt<=target.issuedAt)
    && !claims.some(c=>c.key===row.month+':'+id)) : null;
  return {Golden_ticket:expiresAt>now,expires_at:expiresAt,remaining_seconds:Math.max(0,expiresAt-now),
    available:Boolean(campaign),claim_until:0,campaign:campaign?.month||null};
}
export async function activateGoldenGift(userId, now=stamp(), targetMonth=null) {
  const id=Number(userId);
  const state=await goldenGiftStatus(userId,now,targetMonth);
  if(!state.available) return state;
  const campaign=await db.select().from(goldenCampaigns).where(eq(goldenCampaigns.month,state.campaign)).get();
  const claimKey=campaign.month+':'+id;
  const existing=await db.select().from(goldenClaims).where(eq(goldenClaims.key,claimKey)).get();
  if(existing) return goldenGiftStatus(userId,now,targetMonth);
  // Concurrent clicks on old/new notifications resolve to the same earliest
  // outstanding campaign and share its primary key. Never update expiry.
  await db.insert(goldenClaims).values({key:claimKey,userId:id,
    jobId:newId(),activatedAt:now,expiresAt:now+campaign.duration,reminderReady:0})
    .onConflictDoNothing({target:goldenClaims.key}).run();
  return goldenGiftStatus(userId,now,targetMonth);
}
export async function receiveGiftReminder(source) {
  const match=String(source).match(/^\/rcb_schedule_(ack|due)@richcustomizebot\s+([\s\S]+)$/i);
  if(!match) return false;
  let data; try {data=JSON.parse(match[2]);} catch {return false;}
  if(!/^gft_[a-f0-9]{32}$/.test(data?.job_id||'')) return false;
  if(data.protocol!=='RCB1'||data.revision!==1) return true;
  for(const [table,endField] of [[goldenCampaigns,'claimUntil'],[goldenClaims,'expiresAt']]) {
    const row=await db.select().from(table).where(eq(table.jobId,data.job_id)).get();
    if(!row) continue;
    if(match[1].toLowerCase()==='ack' && data.status==='SCHEDULE_REGISTERED')
      await db.update(table).set({reminderReady:1}).where(eq(table.jobId,data.job_id)).run();
    if(match[1].toLowerCase()==='due' && (table===goldenCampaigns || stamp()>=row[endField])) await relay('result',row);
    return true;
  }
  return true;
}
export async function handleGoldenGiftCallback(query) {
  const translateMatch=String(query?.data||'').match(/^christmas:translate(?::([0-9A-Za-z_-]+))?$/);
  if (translateMatch) {
    await api.answerCallbackQuery({callback_query_id:query.id});
    const locale=resolveLanguage(query.from?.language_code);
    const campaign=translateMatch[1]||null;
    const richMessage={
      ...christmasAnnouncement(locale,{campaign,privateLink:Boolean(campaign)}),
      ...(locale==='ar'?{is_rtl:true}:{}),
    };
    try {
      await api.sendRichMessage({
        rich_message:richMessage,
        ephemeral_message_parameters:{callback_query_id:query.id,replace_callback_query_message:true},
      });
    } catch(error) {
      const description=String(error?.description||error?.message||error);
      if (!/BOT_NOT_PARTICIPANT|bot.*not.*participant/i.test(description)) throw error;
      await logError('christmas.gift.translate_participant',error,{
        userId:query?.from?.id,
        chatId:query?.message?.chat?.id,
        callbackData:query?.data,
      });
      const localized={
        ar:'تعذر عرض النسخة المؤقتة في هذه المحادثة. افتح البوت في الخاص للوصول إلى الترجمة.',
        en:'The temporary message could not be shown in this chat. Open the bot in private chat to access the translation.',
        es:'No se pudo mostrar el mensaje temporal en este chat. Abre el bot en privado para acceder a la traducción.',
        de:'Die temporäre Nachricht konnte in diesem Chat nicht angezeigt werden. Öffne den Bot im Privat-Chat für die Übersetzung.',
        'zh-hans':'无法在此聊天中显示临时消息。请在私聊中打开机器人查看翻译。',
        'zh-hant':'無法在此聊天中顯示暫時訊息。請在私人對話中開啟機器人查看翻譯。',
      }[locale]||'The temporary message could not be shown in this chat. Open the bot in private chat to access the translation.';
      try {
        await api.sendMessage({
          chat_id:query.from.id,
          text:withSupportContact(localized),
          reply_markup:{inline_keyboard:[[{text:'Open Rich Customize',url:'https://t.me/RichCustomizebot'}]]},
        });
      } catch(privateError) {
        await logError('christmas.gift.translate_private_fallback',privateError,{
          userId:query?.from?.id,
          chatId:query?.message?.chat?.id,
          callbackData:query?.data,
        });
      }
      await api.answerCallbackQuery({
        callback_query_id:query.id,
        text:localized,
        show_alert:true,
      });
    }
    return true;
  }
  if (String(query?.data||'')==='christmas:preview') {
    await api.answerCallbackQuery({callback_query_id:query.id});
    const locale=resolveLanguage(query.from?.language_code);
    const arabic=locale==='ar';
    await api.sendRichMessage({
      rich_message:{...(arabic?{is_rtl:true}:{}),blocks:[
        {type:'heading',size:1,text:arabic?'معاينة Ephemeral — هدية رأس السنة ❄️🥳'
          :(locale==='zh-hans'?'Ephemeral 预览 — 圣诞礼物 ❄️🥳'
          :(locale==='zh-hant'?'Ephemeral 預覽 — 聖誕禮物 ❄️🥳':'Ephemeral preview — Christmas gift ❄️🥳'))},
        {type:'paragraph',text:arabic?'هذه معاينة عامة ولا تُفعّل اشتراكاً.'
          :(locale==='zh-hans'?'这是公开预览，不会激活订阅。'
          :(locale==='zh-hant'?'這是公開預覽，不會啓用訂閱。':'This is a public preview and does not activate a subscription.'))},
      ]},
      ephemeral_message_parameters:{callback_query_id:query.id,replace_callback_query_message:true},
    });
    return true;
  }
  const match=String(query?.data||'').match(/^gift:(show|activate)(?::([0-9A-Za-z_-]+))?$/);
  if(!match)return false;
  const target=match[2]||'legacy';
  if (String(target).startsWith('christmas-') && String(query?.message?.chat?.type||'') !== 'private') {
    await api.answerCallbackQuery({callback_query_id:query.id});
    const locale=resolveLanguage(query.from?.language_code);
    const ar=locale==='ar';
    const copy={
      ar:['فعل البوت واحصل على هديتك الآن!','افتح البوت وتفعيل الهدية'],
      en:['Activate the bot and get your gift now!','Open bot and activate gift'],
      es:['Activa el bot y recibe tu regalo ahora','Abrir el bot y activar el regalo'],
      de:['Aktiviere den Bot und hole dir jetzt dein Geschenk','Bot öffnen und Geschenk aktivieren'],
      it:['Attiva il bot e ricevi subito il regalo','Apri il bot e attiva il regalo'],
      pt:['Ative o bot e receba seu presente agora','Abrir o bot e ativar o presente'],
      nl:['Activeer de bot en ontvang nu je cadeau','Bot openen en cadeau activeren'],
      pl:['Aktywuj bota i odbierz prezent teraz','Otwórz bota i aktywuj prezent'],
      uk:['Активуйте бота й отримайте подарунок зараз','Відкрити бота й активувати подарунок'],
      ru:['Активируйте бота и получите подарок сейчас','Открыть бота и активировать подарок'],
      tr:['Botu etkinleştir ve hediyeni şimdi al','Botu aç ve hediyeyi etkinleştir'],
      ur:['ابھی بوت فعال کریں اور اپنا تحفہ حاصل کریں','بوت کھولیں اور تحفہ فعال کریں'],
      hi:['बॉट सक्रिय करें और अपना तोहफा अभी पाएँ','बॉट खोलें और तोहफा सक्रिय करें'],
      id:['Aktifkan bot dan dapatkan hadiahmu sekarang','Buka bot dan aktifkan hadiah'],
      ja:['ボットを有効化して今すぐギフトを受け取る','ボットを開いてギフトを有効化'],
      ko:['봇을 활성화하고 지금 선물을 받으세요','봇을 열고 선물 활성화'],
      vi:['Kích hoạt bot và nhận quà ngay','Mở bot và kích hoạt quà'],
      th:['เปิดใช้งานบอตและรับของขวัญทันที','เปิดบอตและเปิดใช้งานของขวัญ'],
      'zh-hans':['现在激活机器人并领取礼物！','打开机器人并激活礼物'],
      'zh-hant':['現在啟用機器人並領取禮物！','開啟機器人並啟用禮物'],
    }[locale]||['Activate the bot and get your gift now!','Open bot and activate gift'];
    try {
      await api.sendRichMessage({
        rich_message:{...(ar?{is_rtl:true}:{}),blocks:[
          {type:'heading',size:1,text:copy[0]},
          {type:'paragraph',text:{
            type:'button',
            button:{text:copy[1],
              url:'https://t.me/RichCustomizebot?start=cgift_'+target,style:'primary'},
          }},
        ]},
        ephemeral_message_parameters:{callback_query_id:query.id,replace_callback_query_message:true},
      });
    } catch(error) {
      await logError('christmas.gift.channel',error,{userId:query?.from?.id,chatId:query?.message?.chat?.id,callbackData:query?.data});
      const description=String(error?.description||error?.message||error);
      const ephemeralUnavailable=/EPHEMERAL_QUERY_NOT_ALLOWED|BOT_NOT_PARTICIPANT|bot.*not.*participant/i.test(description);
      if (ephemeralUnavailable) {
        const fallback={
          ar:['افتح البوت في الخاص لإكمال هدية الكريسماس.','فتح البوت'],
          en:['Open the bot in private chat to continue the Christmas gift.','Open bot'],
          es:['Abre el bot en privado para continuar con el regalo.','Abrir bot'],
          de:['Öffne den Bot privat, um das Geschenk fortzusetzen.','Bot öffnen'],
          'zh-hans':['请在私聊中打开机器人以继续领取圣诞礼物。','打开机器人'],
          'zh-hant':['請在私人對話中開啟機器人以繼續領取聖誕禮物。','開啟機器人'],
        }[locale]||['Open the bot in private chat to continue the Christmas gift.','Open bot'];
        try {
          await api.sendMessage({
            chat_id:query.from.id,
            text:withSupportContact(fallback[0]),
            reply_markup:{inline_keyboard:[[{text:fallback[1],url:'https://t.me/RichCustomizebot?start=cgift_'+target}]]},
          });
        } catch(privateError) {
          await logError('christmas.gift.channel_private_fallback',privateError,{userId:query?.from?.id,chatId:query?.message?.chat?.id,callbackData:query?.data});
        }
        await api.answerCallbackQuery({
          callback_query_id:query.id,
          text:fallback[0],
          show_alert:true,
        });
        return true;
      }
      await api.answerCallbackQuery({callback_query_id:query.id,text:withSupportContact(ar
        ? 'تعذر عرض هدية الكريسماس. تواصل مع الدعم.'
        : 'Could not show the Christmas gift. Contact support.'),show_alert:true});
    }
    return true;
  }
  const state=match[1]==='activate'?await activateGoldenGift(query.from.id,stamp(),target):await goldenGiftStatus(query.from.id,stamp(),target);
  await api.answerCallbackQuery({callback_query_id:query.id});
  if (String(target).startsWith('christmas-') || String(state.campaign||target).startsWith('christmas-')) {
    const arabic=/^ar(?:[-_]|$)/i.test(String(query.from?.language_code||''));
    const title=arabic?'🎄 مبروك! تم تفعيل هدية رأس السنة':'🎄 Congratulations! Your Christmas gift is active';
    const period=arabic?'اشتراك Golden Ticket نشط لمدة 90 يوماً من التفعيل.':'Golden Ticket is active for 90 days from activation.';
    const open=arabic?'فتح محرر Rich Customize':'Open Rich Customize editor';
    const chatType=String(query?.message?.chat?.type||'');
    if (chatType && chatType !== 'private') {
      await api.sendRichMessage({
        rich_message:{...(arabic?{is_rtl:true}:{}),blocks:[
          {type:'heading',size:1,text:title},
          {type:'paragraph',text:period},
          {type:'buttons',buttons:[{text:open,url:'https://t.me/RichCustomizebot?start=tool',style:'primary'}],align:'center'},
        ]},
        ephemeral_message_parameters:{callback_query_id:query.id,replace_callback_query_message:true},
      });
      return true;
    }
    const message={chat_id:query?.message?.chat?.id||query.from.id,text:title+'\n'+period,
      reply_markup:{inline_keyboard:[[{text:open,url:'https://t.me/RichCustomizebot?start=tool'}]]}};
    if (query?.message?.chat?.id && query?.message?.message_id) {
      await api.editMessageText({...message,message_id:query.message.message_id});
    } else {
      await api.sendMessage(message);
    }
    return true;
  }
  const arabic=/^ar(?:[-_]|$)/i.test(String(query.from?.language_code||''));
  const date=value=>new Date(value*1000).toISOString().replace('T',' ')+' (UTC)';
  const text=state.Golden_ticket
    ? (arabic?'🎟 قسيمتك الذهبية مفعّلة حتى ':'🎟 Your Golden Ticket is active until ')+date(state.expires_at)
    : state.available
      ? (arabic?'🎁 هدية قسيمة ذهبية لمدة ٣٠ يوماً من أول تفعيل. تقدر تفعّلها بأي وقت؛ تكرار الإشعار لا يضيف مدة أخرى.':'🎁 A Golden Ticket for 30 days from first activation. Activate any time; repeated reminders do not add another month.')
      : (arabic?'لا توجد قسيمة متاحة للتفعيل حالياً.':'No gift is available to activate right now.');
  await api.sendMessage({chat_id:query.from.id,text,...(state.available?{reply_markup:{inline_keyboard:[[{text:arabic?'🎟 تفعيل القسيمة الذهبية':'🎟 Activate Golden Ticket',callback_data:'gift:activate:'+state.campaign}]]}}:{})});
  return true;
}

export async function handleChristmasGiftStart(message, source) {
  const match=String(source||'').match(/^cgift_(.+)$/);
  if(!match) return false;
  const campaign=match[1];
  if(!/^christmas-[0-9]{4}-[0-9]{2}$/.test(campaign)) {
    await api.sendMessage({chat_id:message.chat.id,text:withSupportContact('رابط الهدية غير صالح. حاول الرابط من القناة من جديد.')});
    return true;
  }
  try {
    await activateGoldenGift(message.from.id,stamp(),campaign);
    const locale=resolveLanguage(message.from?.language_code);
    const copy={
      ar:['🎄 مبروك! تم تفعيل هدية رأس السنة اشتراك Golden Ticket لمدة 90 يوماً.','فتح محرر Rich Customize'],
      en:['🎄 Congratulations! Your Christmas gift activated Golden Ticket for 90 days.','Open Rich Customize editor'],
      es:['🎄 ¡Enhorabuena! Tu regalo activó Golden Ticket por 90 días.','Abrir el editor Rich Customize'],
      de:['🎄 Glückwunsch! Dein Weihnachtsgeschenk hat Golden Ticket für 90 Tage aktiviert.','Rich Customize-Editor öffnen'],
      it:['🎄 Congratulazioni! Il tuo regalo ha attivato Golden Ticket per 90 giorni.','Apri Rich Customize'],
      pt:['🎄 Parabéns! Seu presente ativou Golden Ticket por 90 dias.','Abrir o editor Rich Customize'],
      nl:['🎄 Gefeliciteerd! Je cadeau heeft Golden Ticket voor 90 dagen geactiveerd.','Rich Customize-editor openen'],
      pl:['🎄 Gratulacje! Prezent aktywował Golden Ticket na 90 dni.','Otwórz edytor Rich Customize'],
      uk:['🎄 Вітаємо! Подарунок активував Golden Ticket на 90 днів.','Відкрити редактор Rich Customize'],
      ru:['🎄 Поздравляем! Подарок активировал Golden Ticket на 90 дней.','Открыть редактор Rich Customize'],
      tr:['🎄 Tebrikler! Hediyen 90 gün için Golden Ticket aboneliğini etkinleştirdi.','Rich Customize düzenleyicisini aç'],
      ur:['🎄 مبارک ہو! آپ کے تحفے نے 90 دن کیلئے Golden Ticket فعال کر دیا۔','Rich Customize ایڈیٹر کھولیں'],
      hi:['🎄 बधाई! आपके तोहफे ने 90 दिनों के लिए Golden Ticket सक्रिय किया।','Rich Customize संपादक खोलें'],
      id:['🎄 Selamat! Hadiah Anda mengaktifkan Golden Ticket selama 90 hari.','Buka editor Rich Customize'],
      ja:['🎄 おめでとうございます！クリスマスギフトでGolden Ticketが90日間有効になりました。','Rich Customizeエディターを開く'],
      ko:['🎄 축하합니다! 크리스마스 선물로 Golden Ticket 90일이 활성화되었습니다.','Rich Customize 편집기 열기'],
      vi:['🎄 Xin chúc mừng! Quà Giáng sinh đã kích hoạt Golden Ticket trong 90 ngày.','Mở trình chỉnh sửa Rich Customize'],
      th:['🎄 ยินดีด้วย! ของขวัญได้เปิดใช้งาน Golden Ticket 90 วัน','เปิดตัวแก้ไข Rich Customize'],
      'zh-hans':['🎄 恭喜！圣诞礼物已激活 90 天的 Golden Ticket。','打开 Rich Customize 编辑器'],
      'zh-hant':['🎄 恭喜！聖誕禮物已啟用 90 天的 Golden Ticket。','開啟 Rich Customize 編輯器'],
    }[locale]||['🎄 Congratulations! Your Christmas gift activated Golden Ticket for 90 days.','Open Rich Customize editor'];
    await api.sendMessage({
      chat_id:message.chat.id,
      text:copy[0],
      reply_markup:{inline_keyboard:[[{text:copy[1],
        url:'https://t.me/RichCustomizebot?start=tool'}]]},
    });
    return true;
  } catch(error) {
    await logError('christmas.gift.start',error,{userId:message?.from?.id,chatId:message?.chat?.id});
    const locale=resolveLanguage(message.from?.language_code);
    const text={
      ar:'تعذر تفعيل هدية الكريسماس حالياً. حاول مجدداً أو تواصل مع الدعم.',
      en:'Could not activate the Christmas gift. Try again or contact support.',
      es:'No se pudo activar el regalo. Inténtalo de nuevo o contacta con soporte.',
      de:'Das Geschenk konnte nicht aktiviert werden. Versuche es erneut oder kontaktiere den Support.',
      it:'Impossibile attivare il regalo. Riprova o contatta il supporto.',
      pt:'Não foi possível ativar o presente. Tente novamente ou contacte o suporte.',
      nl:'Het cadeau kon niet worden geactiveerd. Probeer opnieuw of neem contact op.',
      pl:'Nie udało się aktywować prezentu. Spróbuj ponownie lub skontaktuj się z pomocą.',
      uk:'Не вдалося активувати подарунок. Спробуйте ще раз або зверніться до підтримки.',
      ru:'Не удалось активировать подарок. Повторите попытку или обратитесь в поддержку.',
      tr:'Hediye etkinleştirilemedi. Tekrar deneyin veya destekle iletişime geçin.',
      ur:'تحفہ فعال نہیں ہو سکا۔ دوبارہ کوشش کریں یا سپورٹ سے رابطہ کریں۔',
      hi:'तोहफा सक्रिय नहीं हो सका। फिर कोशिश करें या सहायता से संपर्क करें।',
      id:'Hadiah tidak dapat diaktifkan. Coba lagi atau hubungi dukungan.',
      ja:'ギフトを有効化できませんでした。もう一度お試しいただくか、サポートにお問い合わせください。',
      ko:'선물을 활성화할 수 없습니다. 다시 시도하거나 지원팀에 문의하세요.',
      vi:'Không thể kích hoạt quà. Hãy thử lại hoặc liên hệ hỗ trợ.',
      th:'ไม่สามารถเปิดใช้งานของขวัญได้ กรุณาลองอีกครั้งหรือติดต่อฝ่ายสนับสนุน',
      'zh-hans':'无法激活圣诞礼物。请重试或联系支持。',
      'zh-hant':'無法啟用聖誕禮物。請重試或聯絡支援。',
    }[locale]||'Could not activate the Christmas gift. Try again or contact support.';
    await api.sendMessage({chat_id:message.chat.id,text:withSupportContact(text)});
    return true;
  }
}
