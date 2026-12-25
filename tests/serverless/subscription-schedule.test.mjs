import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Load the actual Cloudflare Worker with fake dependencies. No Telegram API,
// remote database, or production bot is touched by these tests.
const workerSource=readFileSync('workers/schedule-reminders/worker.js','utf8');
const schedulerSource=readFileSync('functions/_lib/scheduling-reminders.js','utf8');
const serverlessSource=readFileSync('tgcloud/lib/subscription-reminders.js','utf8');
const bridgeSource=readFileSync('tgcloud/lib/miniapp-bridge.js','utf8');
const wrangler=readFileSync('workers/schedule-reminders/wrangler.toml','utf8');

function fakeWorker(sent,stats) {
  const source=workerSource.replace(/^import\s+[^\n]+;?$/gm,'')
    .replace('export async function broadcastTickEnabled','async function broadcastTickEnabled')
    .replace('export async function featureTickState','async function featureTickState')
    .replace('export default {','return {');
  const build=new Function('dispatchDueReminders','reserveBridgeSlot','fetch',
    'console','Response',source);
  return build(
    async (_db,deliver)=>{
      stats.minute++;
      await deliver('/rcb_schedule_due@RichCustomizebot\n{"protocol":"RCB1","tag":"#جدولة"}');
      return {claimed:1,delivered:1};
    },
    async()=>{stats.reserved++;},
    async (_url,options)=>{
      sent.push(JSON.parse(options.body));
      return {ok:true,status:200,json:async()=>({ok:true})};
    },
    {log:()=>{}},
    Response,
  );
}

test('Cloudflare Cron: scheduled posts, feature release, broadcast and subscription scans use separate ticks',async()=>{
  const sent=[],stats={minute:0,reserved:0};
  const worker=fakeWorker(sent,stats);
  const realNow=Date.now;
  Date.now=()=>19*60*1000;
  const env={
    DB:{
      prepare(){return{async first(){return{active:1};}};},
    },
    B2B_BOT_TOKEN:'test-only-token',
  };
  await worker.scheduled({cron:'* * * * *'},env,{});
  assert.equal(stats.minute,1);
  assert.equal(sent.length,3);
  assert.match(sent[0].text,/^\/rcb_schedule_due@RichCustomizebot/);
  assert.equal(JSON.parse(sent[0].text.split('\n')[1]).tag,'#جدولة');
  assert.doesNotMatch(sent[0].text,/rcb_subscription_tick/);
  assert.match(sent[1].text,/^\/rcb_feature_tick@RichCustomizebot\n/);
  const feature=JSON.parse(sent[1].text.split('\n')[1]);
  assert.deepEqual(Object.keys(feature).sort(),['kind','minute','protocol','tag']);
  assert.equal(feature.kind,'feature_release');
  assert.equal(feature.tag,'#ميزات');
  assert.match(sent[2].text,/^\/rcb_broadcast_tick@RichCustomizebot\n/);
  const broadcast=JSON.parse(sent[2].text.split('\n')[1]);
  assert.deepEqual(Object.keys(broadcast).sort(),['kind','minute','protocol','tag']);
  assert.equal(broadcast.kind,'broadcast');
  assert.equal(broadcast.tag,'#بث');

  await assert.rejects(worker.scheduled({cron:'*/10 * * * *'},env,{}),/Unknown schedule trigger/);
  assert.equal(sent.length,3);

  await worker.scheduled({cron:'0 9 * * *'},env,{});
  assert.equal(stats.minute,1);
  assert.equal(stats.reserved,4);
  assert.equal(sent.length,4);
  assert.match(sent[3].text,/^\/rcb_subscription_tick@RichCustomizebot\n/);
  const body=JSON.parse(sent[3].text.split('\n')[1]);
  assert.equal(body.protocol,'RCB1');
  assert.equal(body.kind,'daily');
  assert.equal(body.tag,'#اشتراكات');
  assert.equal(typeof body.minute,'number');
  await assert.rejects(worker.scheduled({cron:'0 3 * * *'},env,{}),/Unknown schedule trigger/);
  Date.now=realNow;
});

test('Cloudflare Cron omits broadcast ticks unless D1 has an active campaign',async()=>{
  const sent=[],stats={minute:0,reserved:0};
  const worker=fakeWorker(sent,stats);
  let featureProbeActive=null;
  const env={
    DB:{
      prepare(query){
        if (/FROM feature_tick_control/.test(query)) {
          return {async first(){return featureProbeActive == null ? null : {active:featureProbeActive};}};
        }
        if (/INSERT INTO feature_tick_control/.test(query)) {
          return {bind(){return{async run(){featureProbeActive=2;}};}};
        }
        return {async first(){return null;}};
      },
    },
    B2B_BOT_TOKEN:'test-only-token',
  };

  await worker.scheduled({cron:'* * * * *'},env,{});

  assert.equal(stats.minute,1);
  assert.equal(sent.length,2);
  assert.match(sent[0].text,/^\/rcb_schedule_due@RichCustomizebot/);
  assert.match(sent[1].text,/^\/rcb_feature_tick@RichCustomizebot/);
});

test('minute and daily Cron expressions are deployed without an RDB reminder',()=>{
  assert.match(wrangler,/crons\s*=\s*\["\* \* \* \* \*",\s*"0 9 \* \* \*"\]/);
  assert.doesNotMatch(wrangler,/\*\/10/);
  assert.doesNotMatch(workerSource,/rcb_rdb_tick|richdonate_sync|RICH_DONATE_SYNC_CRON/);
  assert.doesNotMatch(bridgeSource,/rcb_rdb_tick|richdonate_sync|runRichDonateB2BTick/);
  assert.match(bridgeSource,/data\.kind!=='daily'/);
  assert.match(bridgeSource,/data\.kind!=='broadcast'/);
  assert.match(bridgeSource,/runDeveloperBroadcastTick\(data\.minute\)/);
  assert.match(bridgeSource,/runFeatureReleaseTick\(\)/);
  assert.match(bridgeSource,/receiveSubscriptionReminderSchedule\(scheduleSource\)/);
});

test('daily subscription batch has a single idempotent per-day cycle and bounded continuation',()=>{
  assert.match(serverlessSource,/CYCLE_ID='subscription_daily_cycle'/);
  assert.match(serverlessSource,/subscriptionCycleJobId=\(day\)/);
  assert.match(serverlessSource,/const NEXT_BATCH_DELAY=75/);
  assert.match(serverlessSource,/await cycleControl\('register',day,nextRevision/);
  assert.match(serverlessSource,/await cycleControl\('result',day,options\.revision/);
  assert.match(serverlessSource,/eq\(subscriptionReminderScans\.cursor,expected\)/);
  for(const source of ['paid','gift','manual_gift']){
    assert.ok(serverlessSource.includes(`await scan('${source}',now,'before')`));
    assert.ok(serverlessSource.includes(`await scan('${source}',now,'expired')`));
  }
  const source=schedulerSource.replace(/\bexport\s+/g,'');
  const parse=new Function(source+';return {parseScheduleBridgeEvent,scheduleDueCommand,JOB_ID_RE};')();
  const jobId='sub_'+(20800).toString(16).padStart(32,'0');
  assert.equal(parse.JOB_ID_RE.test(jobId),true);
  const cmd=parse.scheduleDueCommand(jobId,3,1);
  assert.ok(cmd.includes(jobId));
  const event=parse.parseScheduleBridgeEvent('/rcb_schedule_register@richminiappsbot\n'+
    JSON.stringify({protocol:'RCB1',job_id:jobId,revision:3,run_at:1800000000}));
  assert.equal(event.jobId,jobId);
});
