import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';
import { parseScheduleBridgeEvent, handleScheduleBridgeEvent, scheduleDueCommand } from '../../functions/_lib/scheduling-reminders.js';
import { goldenGiftAccess } from '../../functions/_lib/golden-gift-access.js';
const developer=8997225441;
async function fixture(){
  const h=await harness({extraModules:{gifts:'lib/golden-gifts',subscriptions:'lib/editor-subscriptions'}});
  const now=Math.floor(Date.now()/1000);
  h.records.usageUsers.push({userId:101,firstSeen:now-500},{userId:102,firstSeen:now-500});
  return {...h,now};
}
test('developer-only issue is one atomic campaign per Baghdad calendar month',async()=>{
  const h=await fixture();
  await assert.rejects(h.gifts.issueGoldenGift(101,h.now),/Developer/);
  const results=await Promise.all([h.gifts.issueGoldenGift(developer,h.now),h.gifts.issueGoldenGift(developer,h.now)]);
  assert.equal(results.filter(r=>r.created).length,1);
  assert.equal(h.records.goldenCampaigns.length,1);
  assert.equal(h.records.goldenClaims.length,0,'issue must not activate users');
  assert.equal((await h.gifts.goldenGiftStatus(101,h.now)).available,true);
  assert.equal((await h.gifts.goldenGiftStatus(999,h.now)).available,false);
  h.records.usageUsers.push({userId:999,firstSeen:h.now+1});
  assert.equal((await h.gifts.goldenGiftStatus(999,h.now+1)).available,false);
});
test('Christmas campaign is developer-only and grants exactly 90 days from activation',async()=>{
  const h=await fixture();
  await assert.rejects(h.gifts.issueChristmasGift(101,h.now),/Developer/);
  const issued=await h.gifts.issueChristmasGift(developer,h.now);
  assert.equal(issued.created,true);
  assert.equal(issued.campaign.duration,90*86400);
  await h.gifts.activateGoldenGift(101,h.now,'christmas-'+issued.campaign.month.slice('christmas-'.length));
  const claim=h.records.goldenClaims[0];
  assert.equal(claim.expiresAt-claim.activatedAt,90*86400);
});
test('channel and private Christmas callbacks share one campaign claim',async()=>{
  const h=await fixture();
  const issued=await h.gifts.issueChristmasGift(developer,h.now);
  const campaign=issued.campaign.month;
  await h.gifts.handleGoldenGiftCallback({
    id:'channel-query',data:'gift:activate:'+campaign,
    from:{id:101,language_code:'ar'},
    message:{chat:{id:-1001234567890,type:'channel'},message_id:77},
  });
  await h.gifts.handleGoldenGiftCallback({
    id:'private-query',data:'gift:activate:'+campaign,
    from:{id:101,language_code:'ar'},
    message:{chat:{id:101,type:'private'},message_id:78},
  });
  assert.equal(h.records.goldenClaims.length,1);
  assert.equal(h.records.goldenClaims[0].key,campaign+':101');
  assert.equal(h.records.goldenClaims[0].expiresAt-h.records.goldenClaims[0].activatedAt,90*86400);
});
test('Christmas private start link activates a new user and remains one claim per campaign',async()=>{
  const h=await fixture();
  const issued=await h.gifts.issueChristmasGift(developer,h.now);
  const source='cgift_'+issued.campaign.month;
  await h.gifts.handleChristmasGiftStart({
    chat:{id:555,type:'private'},from:{id:555,language_code:'en'},
  },source);
  await h.gifts.handleChristmasGiftStart({
    chat:{id:555,type:'private'},from:{id:555,language_code:'en'},
  },source);
  assert.equal(h.records.goldenClaims.length,1);
  assert.equal(h.records.goldenClaims[0].key,issued.campaign.month+':555');
});
test('Christmas public preview sends Ephemeral rich content without activation',async()=>{
  const h=await fixture();
  await h.gifts.handleGoldenGiftCallback({
    id:'preview-query',
    data:'christmas:preview',
    from:{id:101,language_code:'ar'},
    message:{chat:{id:-1001234567890,type:'channel'},message_id:77},
  });
  const sent=h.calls.find(call=>call.method==='sendRichMessage');
  assert.ok(sent);
  assert.deepEqual(sent.args.ephemeral_message_parameters,{
    callback_query_id:'preview-query',
    replace_callback_query_message:true,
  });
  assert.equal(h.records.goldenClaims.length,0);
});
test('Christmas channel activation uses private fallback when Ephemeral is not allowed',async()=>{
  const h=await fixture();
  h.apiState.richSendError='EPHEMERAL_QUERY_NOT_ALLOWED';
  await h.gifts.handleGoldenGiftCallback({
    id:'channel-gift-query',
    data:'gift:activate:christmas-2026-12',
    from:{id:101,language_code:'en'},
    message:{chat:{id:-1004339567896,type:'channel'},message_id:79},
  });
  assert.ok(h.calls.some(call=>call.method==='sendMessage'
    &&call.args.chat_id===101
    &&call.args.reply_markup?.inline_keyboard?.[0]?.[0]?.url
      ==='https://t.me/RichCustomizebot?start=cgift_christmas-2026-12'));
  assert.ok(h.calls.some(call=>call.method==='answerCallbackQuery'
    &&call.args.callback_query_id==='channel-gift-query'
    &&call.args.show_alert===true));
});
test('Christmas translate callback sends a localized Ephemeral campaign',async()=>{
  const h=await fixture();
  await h.gifts.handleGoldenGiftCallback({
    id:'translate-query',
    data:'christmas:translate:christmas-2026-12',
    from:{id:101,language_code:'zh-CN'},
    message:{chat:{id:-1001234567890,type:'channel'},message_id:78},
  });
  const sent=h.calls.find(call=>call.method==='sendRichMessage');
  assert.ok(sent);
  assert.equal(sent.args.rich_message.blocks[0].text,'圣诞礼物 ❄️🥳');
  assert.deepEqual(sent.args.ephemeral_message_parameters,{
    callback_query_id:'translate-query',
    replace_callback_query_message:true,
  });
});
test('Christmas translate callback degrades safely when bot is not a channel participant',async()=>{
  const h=await fixture();
  h.apiState.richSendError='BOT_NOT_PARTICIPANT';
  await h.gifts.handleGoldenGiftCallback({
    id:'translate-participant-query',
    data:'christmas:translate:christmas-2026-12',
    from:{id:101,language_code:'en'},
    message:{chat:{id:-1004359602104,type:'channel'},message_id:78},
  });
  assert.ok(h.calls.some(call=>call.method==='sendMessage'&&call.args.chat_id===101));
  assert.ok(h.calls.some(call=>call.method==='answerCallbackQuery'
    &&call.args.callback_query_id==='translate-participant-query'
    &&call.args.show_alert===true));
});
test('manual claims are idempotent, expire individually, and do not overwrite paid subscriptions',async()=>{
  const h=await fixture(); await h.gifts.issueGoldenGift(developer,h.now);
  h.records.editorSubscriptions.push({userId:101,plan:'plus',status:'active',source:'richdonate:verified',expiresAt:h.now+40*86400});
  await Promise.all([h.gifts.activateGoldenGift(101,h.now),h.gifts.activateGoldenGift(101,h.now)]);
  await h.gifts.activateGoldenGift(102,h.now+60);
  assert.equal(h.records.goldenClaims.length,2);
  assert.equal(h.records.goldenClaims[1].expiresAt-h.records.goldenClaims[0].expiresAt,60);
  assert.equal((await h.subscriptions.getEditorEntitlement(101,{now:h.now})).plan,'golden');
  assert.equal((await h.subscriptions.getEditorEntitlement(101,{now:h.now+30*86400})).plan,'free');
  assert.equal((await h.subscriptions.getEditorEntitlement(102,{now:h.now+30*86400+60})).plan,'free');
  assert.equal(h.records.editorSubscriptions[0].plan,'plus');
  await h.gifts.goldenGiftStatus(101,h.now);
  const reminder=h.calls.find(call=>call.method==='sendMessage'
    &&call.args.chat_id===-1003993506865
    &&call.args.text?.startsWith('/rcb_schedule_register'));
  assert.ok(reminder);
  assert.equal(JSON.parse(reminder.args.text.split('\n')[1]).tag,'#جدولة');
});
test('unclaimed coupon never expires and survives month rollover',async()=>{
  const h=await fixture();
  await h.gifts.issueGoldenGift(developer,h.now);
  assert.equal((await h.gifts.goldenGiftStatus(101,h.now+43200-1)).available,true);
  assert.equal((await h.gifts.goldenGiftStatus(101,h.now+43200)).available,true);
  const boundary=Date.parse('2026-11-01T00:00:00+03:00')/1000;
  h.records.goldenCampaigns.length=0;
  h.records.usageUsers[0].firstSeen=boundary-10000;
  await h.gifts.issueGoldenGift(developer,boundary-3600);
  assert.equal((await h.gifts.goldenGiftStatus(101,boundary+1)).available,true);
});
test('gift reminder ACK is persisted, early reminders do not expire access, repeated due is safe',async()=>{
  const h=await fixture(); await h.gifts.issueGoldenGift(developer,h.now);
  await h.gifts.activateGoldenGift(101,h.now);
  const row=h.records.goldenClaims[0];
  const command=(kind,extra={})=>'/rcb_schedule_'+kind+'@RichCustomizebot\n'+JSON.stringify({protocol:'RCB1',job_id:row.jobId,revision:1,...extra});
  await h.gifts.receiveGiftReminder(command('ack',{status:'SCHEDULE_REGISTERED'}));
  assert.equal(row.reminderReady,1);
  h.calls.length=0;
  await h.gifts.receiveGiftReminder(command('due'));
  assert.equal(h.calls.length,0);
  row.expiresAt=h.now-1;
  await h.gifts.receiveGiftReminder(command('due'));
  await h.gifts.receiveGiftReminder(command('due'));
  assert.equal(h.calls.length,2);
  assert.equal(await h.gifts.activeGoldenGift(101,h.now),false);
});
test('Cloudflare gift reminder accepts thirty days while post reminders stay capped at four',async()=>{
  const now=1800000000,jobId='gft_'+'a'.repeat(32);
  const event=parseScheduleBridgeEvent('/rcb_schedule_register@Richminiappsbot\n'+JSON.stringify({protocol:'RCB1',job_id:jobId,revision:1,run_at:now+30*86400}));
  const db={prepare(){return {bind(){return this;},async run(){return {};}};}};
  assert.equal((await handleScheduleBridgeEvent(db,event,now)).ok,true);
  assert.equal((await handleScheduleBridgeEvent(db,{...event,jobId:'sch_'+'a'.repeat(32)},now)).ok,false);
  assert.match(scheduleDueCommand(jobId,1,1),/gft_/);
});
test('Cloudflare access is server-owned, expires without a reminder and fails closed',async()=>{
  const env={DB:{prepare(){return {bind(){return this;},async first(){return {expires_at:100};}};}}};
  assert.equal((await goldenGiftAccess(env,101,99)).Golden_ticket,true);
  assert.equal((await goldenGiftAccess(env,101,100)).Golden_ticket,false);
  assert.equal((await goldenGiftAccess({},101,99)).Golden_ticket,false);
});

test('old and new campaigns while unclaimed provide one month only, including after expiry',async()=>{
 const h=await fixture();
 const issued=await h.gifts.issueGoldenGift(developer,h.now);
 const later=h.now+40*86400;
 const second=await h.gifts.issueGoldenGift(developer,later);
 assert.notEqual(issued.campaign.month,second.campaign.month);
 const activation=later+200*86400;
 await Promise.all([
  h.gifts.activateGoldenGift(101,activation,issued.campaign.month),
  h.gifts.activateGoldenGift(101,activation,second.campaign.month),
 ]);
 assert.equal(h.records.goldenClaims.length,1);
 assert.equal(h.records.goldenClaims[0].expiresAt,activation+30*86400);
 await h.gifts.activateGoldenGift(101,activation+31*86400,second.campaign.month);
 await h.gifts.activateGoldenGift(101,activation+31*86400,'legacy');
 assert.equal(h.records.goldenClaims.length,1,'old reminders cannot grant another month after expiry');
});
test('campaign-bound callbacks cannot claim a later independent gift using an old message',async()=>{
 const h=await fixture();const first=await h.gifts.issueGoldenGift(developer,h.now);
 await h.gifts.activateGoldenGift(101,h.now+1,first.campaign.month);
 const second=await h.gifts.issueGoldenGift(developer,h.now+40*86400);
 const at=h.now+41*86400;
 assert.equal((await h.gifts.goldenGiftStatus(101,at,first.campaign.month)).available,false);
 assert.equal((await h.gifts.goldenGiftStatus(101,at,'legacy')).available,false);
 assert.equal((await h.gifts.goldenGiftStatus(101,at,second.campaign.month)).available,true);
 assert.equal((await h.gifts.goldenGiftStatus(101,at,'2099-01')).available,false);
});
