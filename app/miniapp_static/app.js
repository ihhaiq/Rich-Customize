const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();
let editorContentDirection = document.documentElement.dir === "rtl" ? "rtl" : "ltr";

const $ = (id) => document.getElementById(id);
const blocksEl = $("blocks");
const starter = $("starter");
const slashInput = $("slashInput");
const slashMenu = $("slashMenu");
const slashItems = $("slashItems");
const slashQuery = $("slashQuery");
const blockSearch = $("blockSearch");
const blockCategoryFilters = $("blockCategoryFilters");
const blockMenu = $("blockMenu");
const blockActions = $("blockActions");
const blockMenuTitle = $("blockMenuTitle");
const pageTitle = $("pageTitle");
const saveState = $("saveState");
const savePageBtn = $("savePageBtn");
const undoBtn = $("undoBtn");
const redoBtn = $("redoBtn");
const pagesPanel = $("pagesPanel");
const sendPanel = $("sendPanel");
const toolsPanel = $("toolsPanel");
const backdrop = $("backdrop");
const pagesEl = $("pages");
const pagesSearch = $("pagesSearch");
const destinationsEl = $("destinations");

let current = null;
let selectedBlockId = null;
let insertIndex = null;
let dirty = false;
let redesignEnabled = false;
let saveChain = Promise.resolve();
let history = [];
let future = [];
let historyTimer = null;
let pageOpenRunning = false;
let lastPageOpenAt = 0;
const PAGE_OPEN_COOLDOWN_MS = 700;
const TABLE_MAX_ROWS = 26;
const TABLE_MAX_COLUMNS = 20;
let activeTableColumnLimit = 8; // UI precheck; Serverless verifies the real entitlement.
let selectedTableCell = null;
let activeTablePanId = null;
// Page chrome stays anchored to the screen. Only the table's columns
// scroll horizontally. Clear stale pan styling from earlier WebView sessions.
function syncTableHeaderPan(){
  const header=document.querySelector(".editor-head");
  if(!header)return;
  header.style.removeProperty("--table-pan-x");
  header.classList.remove("table-pan-active");
}
const pageCache = new Map();
let currentUserId=0;
let mutationVersion=0;
let offlineDraftTimer=null;
let offlineDraftDiscarded=false;
let publishRunning=false;
const OFFLINE_DRAFT_TTL_MS=7*24*60*60*1000;
const PERF_QUEUE_KEY="rich_customize_perf_queue_v1";
const APP_BOOT_STARTED=performance.now();

function copySessionValue(value){
  if(value==null)return value;
  try{return typeof structuredClone==="function"?structuredClone(value):JSON.parse(JSON.stringify(value))}
  catch(_){return JSON.parse(JSON.stringify(value))}
}
function pagesSnapshot(){
  return Array.isArray(window.RichMiniAppPagesSnapshot)?window.RichMiniAppPagesSnapshot:null;
}
function setPagesSnapshot(pages){
  const normalized=(Array.isArray(pages)?pages:[]).map(page=>({...page,page_id:String(page?.page_id||"")})).filter(page=>page.page_id);
  for(const summary of normalized){
    const id=String(summary.page_id||"");
    const cached=pageCache.get(id);
    if(cached&&Number(summary.revision||1)!==Number(cached.revision||1))pageCache.delete(id);
  }
  const incomingIds=new Set(normalized.map(page=>String(page.page_id)));
  for(const id of pageCache.keys()){
    if(!incomingIds.has(String(id)))pageCache.delete(String(id));
  }
  window.RichMiniAppPagesSnapshot=normalized;
  return normalized;
}
function cacheSavedPage(page){
  const id=String(page?.page_id||"");
  if(!id)return;
  pageCache.set(id,copySessionValue(page));
  const list=pagesSnapshot()||[];
  const existing=list.find(item=>String(item?.page_id||"")===id)||{};
  const summary={
    ...existing,
    page_id:id,
    title:String(page?.title||existing.title||id),
    block_count:Array.isArray(page?.blocks)?page.blocks.length:Number(existing.block_count||0),
    created_at:Number(page?.created_at||existing.created_at||0),
    updated_at:Number(page?.updated_at||existing.updated_at||0),
    revision:Number(page?.revision||existing.revision||1),
    sync_seq:Number(page?.sync_seq||existing.sync_seq||0),
  };
  const next=list.filter(item=>String(item?.page_id||"")!==id);
  next.push(summary);
  next.sort((a,b)=>Number(b.updated_at||0)-Number(a.updated_at||0)||String(a.page_id).localeCompare(String(b.page_id)));
  setPagesSnapshot(next);
}
function cachedPage(pageId){
  const value=pageCache.get(String(pageId||""));
  return value?copySessionValue(value):null;
}

const BLOCKS = [
  {type:"paragraph",icon:"paragraph",label:mt("block.paragraph"),desc:mt("block.text_desc"),keys:"paragraph text فقرة نص"},
  {type:"heading",icon:"heading",label:mt("block.heading"),desc:mt("block.heading_desc"),keys:"heading h1 h2 h3 title عنوان"},
  {type:"footer",icon:"footer",label:mt("block.footer"),desc:mt("block.footer_desc"),keys:"footer تذييل"},
  {type:"preformatted",icon:"code",label:mt("block.preformatted"),desc:mt("block.code_desc"),keys:"code preformatted كود"},
  {type:"blockquote",icon:"quote",label:mt("block.blockquote"),desc:mt("block.quote_desc"),keys:"quote blockquote اقتباس"},
  {type:"expandable_blockquote",icon:"quote",label:mt("block.expandable_blockquote"),desc:mt("block.expandable_blockquote_desc"),keys:"expandable blockquote expandable quote اقتباس قابل للطي"},
  {type:"pullquote",icon:"pullquote",label:mt("block.pullquote"),desc:mt("block.pullquote_desc"),keys:"pullquote quote اقتباس بارز"},
  {type:"divider",icon:"divider",label:mt("block.divider"),desc:mt("block.divider_desc"),keys:"divider line فاصل"},
  {type:"anchor",icon:"anchor",label:mt("block.anchor"),desc:mt("block.anchor_desc"),keys:"anchor مرساة"},
  {type:"list",icon:"list",label:mt("block.list"),desc:mt("block.list_desc"),keys:"list bullets numbered checklist قائمة"},
  {type:"buttons",icon:"button",label:mt("button.large"),desc:mt("button.large_desc"),keys:"button large_button زر كبير"},
  {type:"details",icon:"details",label:mt("block.details"),desc:mt("block.details_desc"),keys:"details summary accordion تفاصيل"},
  {type:"table",icon:"table",label:mt("block.table"),desc:mt("block.table_desc"),keys:"table grid جدول"},
  {type:"mathematical_expression",icon:"math",label:mt("block.math"),desc:mt("block.math_desc"),keys:"math equation formula معادلة"},
  {type:"photo",icon:"photo",label:mt("block.photo"),desc:mt("block.photo_desc"),keys:"photo image صورة"},
  {type:"video",icon:"video",label:mt("block.video"),desc:mt("block.video_desc"),keys:"video فيديو"},
  {type:"animation",icon:"animation",label:mt("block.animation"),desc:mt("block.animation_desc"),keys:"animation gif"},
  {type:"audio",icon:"audio",label:mt("block.audio"),desc:mt("block.audio_desc"),keys:"audio music صوت"},
  {type:"voice",icon:"voice",label:mt("block.voice"),desc:mt("block.voice_desc"),keys:"voice note صوتية"},
  {type:"document",icon:"document",label:mt("block.document"),desc:mt("block.document_desc"),keys:"document file ملف"},
  {type:"collage",icon:"collage",label:mt("block.collage"),desc:mt("block.collage_desc"),keys:"collage gallery مجموعة"},
  {type:"slideshow",icon:"slideshow",label:mt("block.slideshow"),desc:mt("block.slideshow_desc"),keys:"slideshow slides شرائح"},
  {type:"map",icon:"map",label:mt("block.map"),desc:mt("block.map_desc"),keys:"map location خريطة موقع"}
];

const CATEGORIES = {
  text:["paragraph","heading","footer","preformatted","blockquote","expandable_blockquote","pullquote","divider","anchor","buttons"],
  list:["list","details"],
  table:["table"],
  math:["mathematical_expression"],
  media:["photo","video","animation","audio","voice","document","collage","slideshow","map"]
};

function toast(text,duration=1900,forceSupport=false){const el=$("toast");const message=window.MiniAppI18n?.withSupportContact?.(text,forceSupport)??text;el.textContent=message;el.classList.add("show");clearTimeout(el._timer);const minimum=String(message).includes("@Rlchsupportbot")?4500:1200;const ms=Math.max(minimum,Number(duration)||1900);el._timer=setTimeout(()=>el.classList.remove("show"),ms)}
function headers(){return {"X-Telegram-Init-Data":tg?.initData||"","Content-Type":"application/json"}}
function apiError(data,fallback){const duplicate=data?.error?.code==="PAGE_NAME_EXISTS";const nameMessage=String(document.documentElement.lang||"ar").startsWith("ar")?"عندك صفحة ثانية بنفس الاسم. اختار اسم مختلف.":"You already have another page with this name. Choose a different name.";const error=new Error(duplicate?nameMessage:(data?.error?.message||fallback||"Request failed"));error.message=window.MiniAppI18n?.withSupportContact?.(error.message,true)||error.message;if(data?.error?.code)error.code=data.error.code;return error}
function shouldReportApiError(error){
  const status=Number(error?.status||0);
  if(status>=400&&status<500)return false;
  if(status===503&&/B2B bridge is busy/i.test(String(error?.message||"")))return false;
  const code=String(error?.code||"").toUpperCase();
  if(/^HTTP_4\d\d$/.test(code))return false;
  if(/^(INVALID_|EMPTY_)/.test(code))return false;
  if(/^PAGE_(NOT_FOUND|CONFLICT|LIMIT|BUSY|NAME_EXISTS)$/.test(code))return false;
  if(/^PUBLISH_(CHAT_UNAVAILABLE|CHAT_MIGRATED|PRIVATE_UNAVAILABLE|BOT_BLOCKED|RIGHTS_MISSING|RATE_LIMITED|CONTENT_TOO_LARGE|MEDIA_INVALID|BUTTON_INVALID|CONTENT_INVALID|FORBIDDEN)$/.test(code))return false;
  if(/^(BASE_REVISION_REQUIRED|DOCUMENT_REQUIRED|DOCUMENT_TOO_LARGE|USER_MISMATCH|PAGE_MISMATCH)$/.test(code))return false;
  return true;
}
async function parseApiResponse(res){
  const type=String(res.headers.get("content-type")||"");
  const data=type.includes("application/json")?await res.json().catch(()=>null):null;
  if(!res.ok){
    const error=new Error(data?.error?.message||(data?JSON.stringify(data):await res.text())||`HTTP ${res.status}`);
    error.status=Number(res.status||0);
    error.code=data?.error?.code||`HTTP_${res.status}`;
    throw error;
  }
  return data;
}
async function apiFetch(path,options={}){
  const method=String(options?.method||"GET").toUpperCase();
  const retryable=method==="GET"||method==="HEAD";
  const attempts=retryable?3:1;
  let lastError=null;

  for(let attempt=0;attempt<attempts;attempt+=1){
    try{
      const res=await fetch(path,{...options,headers:{...headers(),...(options.headers||{})},cache:"no-store"});
      if(retryable&&[502,503,504].includes(Number(res.status||0))&&attempt<attempts-1){
        await new Promise(resolve=>setTimeout(resolve,350*(2**attempt)));
        continue;
      }
      return res;
    }catch(error){
      lastError=error;
      const message=String(error?.message||"");
      const transient=error?.name==="TypeError"
        || error?.name==="AbortError"
        || /failed to fetch|network(?:error| request failed)|load failed/i.test(message);
      if(!retryable||!transient||attempt>=attempts-1)break;
      await new Promise(resolve=>setTimeout(resolve,350*(2**attempt)));
    }
  }

  if(lastError&&typeof lastError==="object"){
    try{
      if(!lastError.code)lastError.code="NETWORK_FETCH_FAILED";
      lastError.api_attempts=attempts;
    }catch(_){}
    throw lastError;
  }
  const error=new Error("Network request failed");
  error.code="NETWORK_FETCH_FAILED";
  error.api_attempts=attempts;
  throw error;
}
async function pollBridge(requestId){
  const started=Date.now();
  const deadline=started+65000;
  let attempt=0;

  while(Date.now()<deadline){
    const delay=Math.min(350+(attempt*180),1600);
    await new Promise(resolve=>setTimeout(resolve,delay));
    attempt+=1;

    if(Date.now()-started>8000){
      waitOverlay?.setMessage(mt("common.verifying"),"بعدنا نجهز البيانات");
    }

    let res;
    try{
      res=await fetch(
        `/miniapp/api/bridge/${encodeURIComponent(requestId)}`,
        {headers:headers(),cache:"no-store"},
      );
    }catch(error){
      if(Date.now()<deadline)continue;
      throw error;
    }

    let data;
    try{
      data=await parseApiResponse(res);
    }catch(error){
      if([502,503,504].includes(res.status)&&Date.now()<deadline)continue;
      throw error;
    }

    if(res.status===202||data?.pending)continue;
    if(data?.ok===false){
      const error=apiError(data,"Bridge request failed");
      if(error.code==="BRIDGE_EXPIRED"){
        error.message="انتهت صلاحية الطلب، حاول مرة ثانية.";
      }
      throw error;
    }
    return data;
  }

  const error=new Error("انتهت مهلة تجهيز البيانات، حاول مرة ثانية.");
  error.code="BRIDGE_TIMEOUT";
  throw error;
}
async function api(path,options={}){
  try{
    const res=await apiFetch(path,options);
    const data=await parseApiResponse(res);
    if(res.status===202&&data?.request_id){
      const autoLock=Boolean(waitOverlay&&!waitOverlay.isActive());
      if(autoLock)waitOverlay.show(mt("common.verifying"),"جاري تجهيز البيانات");
      try{return await pollBridge(data.request_id)}
      finally{if(autoLock)waitOverlay.hide()}
    }
    if(data?.ok===false)throw apiError(data,"Request failed");
    return data;
  }catch(error){
    // Quota errors are expected product limits, not server incidents.
    const offered=Boolean(window.RichSubscriptionOffers?.showForError?.(error));
    if(!offered && shouldReportApiError(error)){
      try{
        window.RichMiniAppErrors?.report?.(error,{
          source:"api",
          endpoint:String(path||"").split("?")[0],
          method:String(options?.method||"GET").toUpperCase(),
          attempts:Number(error?.api_attempts||1),
        });
      }catch(_){}
    }
    throw error;
  }
}
const waitOverlay=window.MiniAppWait;
async function withWait(task,detail=""){if(!waitOverlay)return task();return waitOverlay.run(task,{message:mt("common.verifying"),detail})}
window.withMiniAppWait=withWait;
function escapeHtml(s){return String(s??"").replace(/[&<>\"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]))}
function stripHtml(s){return String(s??"").replace(/<[^>]*>/g,"").trim()}
function uid(){return (crypto?.randomUUID?.()||`${Date.now()}${Math.random()}`).replaceAll("-","").slice(0,12)}
function info(type){const kind=type==="text"?"paragraph":type;return BLOCKS.find(x=>x.type===kind)||{type:kind,icon:"generic",label:kind,desc:"Block"}}
function normalizePositions(){current?.blocks?.forEach((b,i)=>b.position=i)}
function autoGrow(el){el.style.height="auto";el.style.height=`${Math.max(38,el.scrollHeight)}px`}

function offlineDraftKey(){
  return currentUserId>0?`rich_customize_offline_draft_v1:${currentUserId}`:null
}
function clearOfflineDraft(){
  const key=offlineDraftKey();if(!key)return;
  clearTimeout(offlineDraftTimer);offlineDraftTimer=null;
  try{localStorage.removeItem(key)}catch(_){}
}
function discardOfflineDraftForSession(){
  offlineDraftDiscarded=true;
  clearTimeout(offlineDraftTimer);offlineDraftTimer=null;
  const key=offlineDraftKey();if(!key)return true;
  try{
    localStorage.removeItem(key);
    return localStorage.getItem(key)===null;
  }catch(error){
    offlineDraftDiscarded=false;
    window.RichMiniAppErrors?.report?.(error,{source:"offline_draft.discard"});
    return false;
  }
}
function offlineDraftPayload(){
  if(!current)return null;
  normalizePositions();
  return {
    version:1,
    user_id:currentUserId,
    updated_at:Date.now(),
    page_id:current.page_id||null,
    base_revision:Number(current.revision||0),
    base_updated_at:Number(current.updated_at||0),
    create_request_id:String(current.create_request_id||""),
    title:pageTitle.value||current.title||mt("editor.untitled"),
    blocks:copySessionValue(current.blocks||[]),
    buttons:copySessionValue(current.buttons||[]),
    buttons_per_row:Number(current.buttons_per_row||1),
    buttons_align:String(current.buttons_align||"center"),
    composer_text:String(slashInput?.value||""),
  }
}
function persistOfflineDraftNow(){
  if(offlineDraftDiscarded){clearOfflineDraft();return}
  const key=offlineDraftKey();if(!key||!current)return;
  const payload=offlineDraftPayload();
  const meaningful=Boolean(hasSavablePageContent()||payload?.composer_text?.trim()||dirty);
  if(!meaningful){clearOfflineDraft();return}
  try{localStorage.setItem(key,JSON.stringify(payload))}catch(_){}
}
function scheduleOfflineDraft(){
  clearTimeout(offlineDraftTimer);
  offlineDraftTimer=setTimeout(persistOfflineDraftNow,180)
}
function readOfflineDraft(){
  const key=offlineDraftKey();if(!key)return null;
  try{
    const value=JSON.parse(localStorage.getItem(key)||"null");
    if(!value||value.version!==1||Number(value.user_id)!==Number(currentUserId))return null;
    if(Date.now()-Number(value.updated_at||0)>OFFLINE_DRAFT_TTL_MS){clearOfflineDraft();return null}
    if(!Array.isArray(value.blocks))return null;
    return value
  }catch(_){return null}
}
function confirmOfflineConflict(){
  const message=mt("save.offline_conflict_confirm");
  return new Promise(resolve=>{
    if(tg?.showConfirm){
      try{tg.showConfirm(message,value=>resolve(Boolean(value)));return}catch(_){}
    }
    resolve(window.confirm(message))
  })
}
function applyOfflineDraft(draft){
  current={
    page_id:draft.page_id||null,
    title:String(draft.title||mt("editor.untitled")),
    blocks:copySessionValue(draft.blocks||[]),
    buttons:copySessionValue(draft.buttons||[]),
    buttons_per_row:Number(draft.buttons_per_row||1),
    buttons_align:String(draft.buttons_align||"center"),
    revision:Number(draft.base_revision||0),
    updated_at:Number(draft.base_updated_at||0),
    create_request_id:String(draft.create_request_id||""),
  };
  normalizePositions();
  pageTitle.value=current.title;
  slashInput.value=String(draft.composer_text||"");
  autoGrow(slashInput);
  selectedBlockId=null;insertIndex=null;dirty=true;history=[];future=[];
  mutationVersion+=1;
  renderBlocks();pushHistory();syncHistory();
  updateSaveState(mt("save.offline_restored"));
}
function confirmMissingPageRecovery(){
  const ar=String(document.documentElement.lang||"ar").startsWith("ar");
  const message=ar
    ?"الصفحة الأصلية لهذه المسودة ما عادت موجودة بحسابك. تريد تستعيد محتواها كصفحة جديدة؟ لن نحذف المسودة المحلية إذا ألغيت."
    :"The original page for this offline draft is no longer available. Restore its contents as a new page? Canceling keeps your offline copy.";
  return new Promise(resolve=>{
    if(tg?.showConfirm){
      try{tg.showConfirm(message,value=>resolve(Boolean(value)));return}catch(_){}
    }
    resolve(window.confirm(message));
  });
}
async function restoreOfflineDraft(pages){
  let draft=readOfflineDraft();if(!draft)return false;
  if(draft.page_id){
    let summary=(Array.isArray(pages)?pages:[]).find(page=>String(page?.page_id||"")===String(draft.page_id));
    if(!summary){
      // The list can be stale, filtered or incomplete. Verify server ownership
      // before ever suggesting a new page to avoid creating duplicates.
      try{
        const response=await api(`/miniapp/api/pages/${encodeURIComponent(draft.page_id)}`);
        summary=response?.page||null;
      }catch(error){
        if(Number(error?.status)!==404&&String(error?.code||"")!=="PAGE_NOT_FOUND"){
          // A temporary bridge outage must never be interpreted as deletion.
          applyOfflineDraft(draft);
          toast(mt("save.offline_restored"),2800);
          return true;
        }
        const approved=await confirmMissingPageRecovery();
        if(!approved){
          toast(String(document.documentElement.lang||"ar").startsWith("ar")
            ?"بقيت المسودة محفوظة على جهازك. أعد فتح المحرر لاستعادتها."
            :"Your offline draft was kept on this device. Reopen the editor to recover it.",4300);
          return false;
        }
        // Explicit consent only: keep all content, but discard the missing
        // server page ID and revision so the next save performs CREATE.
        draft={...draft,page_id:null,base_revision:0,base_updated_at:0};
      }
    }
    if(draft.page_id&&summary){
      const serverRevision=Number(summary?.revision||0);
      const serverUpdatedAt=Number(summary?.updated_at||0);
      const conflict=(serverRevision>Number(draft.base_revision||0))
        ||(serverUpdatedAt>Number(draft.base_updated_at||0));
      if(conflict){
        const approved=await confirmOfflineConflict();
        if(!approved){
          // Never discard the local copy because the user declines an overwrite.
          toast(String(document.documentElement.lang||"ar").startsWith("ar")
            ?"احتفظنا بالمسودة المحلية بدون تعديل. أعد فتح المحرر لاستعادتها."
            :"The local draft remains unchanged. Reopen the editor to recover it.",4300);
          return false;
        }
      }
    }
  }
  applyOfflineDraft(draft);
  if(!draft.page_id)persistOfflineDraftNow();
  toast(mt("save.offline_restored"),2800);
  return true;
}

function loadPerfQueue(){
  try{const value=JSON.parse(localStorage.getItem(PERF_QUEUE_KEY)||"[]");return Array.isArray(value)?value.slice(-120):[]}catch(_){return[]}
}
function savePerfQueue(queue){
  try{localStorage.setItem(PERF_QUEUE_KEY,JSON.stringify((queue||[]).slice(-120)))}catch(_){}
}
let perfQueue=loadPerfQueue();
let perfFlushTimer=null;
let perfFlushPromise=null;
function recordPerf(metric,durationMs=0){
  const name=String(metric||"").replace(/[^a-z0-9_.-]/gi,"").slice(0,48);
  if(!name)return;
  perfQueue.push({metric:name,duration_ms:Math.max(0,Math.min(120000,Math.round(Number(durationMs)||0)))});
  if(perfQueue.length>120)perfQueue=perfQueue.slice(-120);
  savePerfQueue(perfQueue);
  clearTimeout(perfFlushTimer);
  perfFlushTimer=setTimeout(()=>flushPerf(),5000)
}
async function flushPerf({keepalive=false}={}){
  if(perfFlushPromise)return perfFlushPromise;
  if(!perfQueue.length||!tg?.initData||navigator.onLine===false)return;
  const batch=perfQueue.slice(0,30);
  const request=(async()=>{
    try{
      const response=await fetch("/miniapp/api/performance",{
        method:"POST",
        headers:{"X-Telegram-Init-Data":tg.initData,"Content-Type":"application/json"},
        body:JSON.stringify({samples:batch}),
        cache:"no-store",
        credentials:"same-origin",
        keepalive:Boolean(keepalive),
      });
      if(!response.ok)return;
      perfQueue.splice(0,batch.length);savePerfQueue(perfQueue);
      if(perfQueue.length&&!keepalive)setTimeout(()=>flushPerf(),1200)
    }catch(_){}
  })();
  perfFlushPromise=request;
  try{await request}
  finally{if(perfFlushPromise===request)perfFlushPromise=null}
}
window.RichMiniAppPerf=Object.freeze({
  start:()=>performance.now(),
  record:(name,startedOrDuration)=>{
    const value=Number(startedOrDuration||0);
    const duration=value>0&&value<=performance.now()?performance.now()-value:value;
    recordPerf(name,duration)
  },
  flush:()=>flushPerf(),
});

function legacyPageNotice(){
  return String(document.documentElement.lang||"ar").startsWith("ar")
    ?"هذه الصفحة تتجاوز حدود باقتك الحالية. تگدر تنشرها كما هي؛ للتعديل تحتاج باقة أعلى."
    :"This saved page exceeds your current plan. You can republish it unchanged; upgrade to edit.";
}
function canEditCurrent(){
  if(current?.legacy_read_only){toast(legacyPageNotice(),3500);return false}
  return true;
}
function newDraft({preserveOffline=false}={}){
  if(!preserveOffline)clearOfflineDraft();
  selectedTableCell=null;activeTablePanId=null;syncTableHeaderPan();
  current={page_id:null,title:mt("editor.untitled"),blocks:[defaultBlock("paragraph")],buttons:[],buttons_per_row:1,buttons_align:"center"};
  pageTitle.disabled=false;slashInput.disabled=false;
  pageTitle.value=current.title;selectedBlockId=null;insertIndex=null;dirty=false;history=[];future=[];
  mutationVersion+=1;
  renderBlocks();updateSaveState(mt("editor.unsaved"));pushHistory();hideMenus();closeSheets();
}
function miniAppDraftToken(){
  try{
    const params=new URLSearchParams(location.search);
    const start=String(tg?.initDataUnsafe?.start_param||params.get("tgWebAppStartParam")||"");
    const match=start.match(/^draft_([a-f0-9]{32})$/);
    return match?.[1]||"";
  }catch(_){return ""}
}
function openImportedMiniAppDraft(draft){
  try{
    if(!Array.isArray(draft?.blocks)||!draft.blocks.length)throw new Error("Imported draft is empty");
    current={
      page_id:null,
      title:mt("editor.untitled"),
      blocks:copySessionValue(draft.blocks),
      buttons:copySessionValue(draft.buttons||[]),
      buttons_per_row:Number(draft.buttons_per_row||1),
      buttons_align:String(draft.buttons_align||"center"),
    };
    normalizePositions();
    pageTitle.disabled=false;slashInput.disabled=false;
    pageTitle.value=current.title;slashInput.value="";
    selectedBlockId=null;insertIndex=null;dirty=false;history=[];future=[];
    mutationVersion+=1;
    renderBlocks();updateSaveState(mt("save.new_draft"));pushHistory();hideMenus();closeSheets();
  }catch(error){
    try{
      window.RichMiniAppErrors?.report?.(error,{
        source:"miniapp.imported_draft.render",
        block_count:Array.isArray(draft?.blocks)?draft.blocks.length:0,
      });
    }catch(_){}
    throw error;
  }
}

function captureBlockLayout(){
  const positions=new Map(Array.from(blocksEl.querySelectorAll(".block[data-id]"),block=>[
    String(block.dataset.id),
    block.getBoundingClientRect().top,
  ]));
  positions.scrollTop=editorScrollTop();
  return positions;
}
function editorScrollTop(){
  const main=document.querySelector("#editorView .editor-main");
  return Math.max(0,Number(document.scrollingElement?.scrollTop||window.scrollY||0))
    +Math.max(0,Number(main?.scrollTop||0));
}
function editorMotionAllowed(){
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}
function animateBlockLayout(previous,excludedId=null,durationOverride=180){
  if(!(previous instanceof Map)||!editorMotionAllowed())return;
  const scrollDelta=editorScrollTop()-Number(previous.scrollTop||0);
  let animated=0;
  for(const block of blocksEl.querySelectorAll(".block[data-id]")){
    if(animated>=50)break;
    if(String(block.dataset.id)===String(excludedId))continue;
    const oldTop=previous.get(String(block.dataset.id));
    if(!Number.isFinite(oldTop))continue;
    const delta=oldTop-block.getBoundingClientRect().top+scrollDelta;
    if(Math.abs(delta)<1)continue;
    if(typeof block.animate==="function"){
      block.animate(
        [{transform:`translateY(${delta}px)`},{transform:"translateY(0)"}],
        {duration:durationOverride,easing:"cubic-bezier(.2,.8,.2,1)"},
      );
    }
    animated+=1;
  }
}
function animateBlockEntry(id){
  if(!editorMotionAllowed())return;
  const block=Array.from(blocksEl.querySelectorAll(".block[data-id]"))
    .find(item=>String(item.dataset.id)===String(id));
  if(!block)return;
  block.classList.remove("motion-enter");
  void block.offsetWidth;
  block.classList.add("motion-enter");
  block.addEventListener("animationend",()=>block.classList.remove("motion-enter"),{once:true});
}
function animateBlockMorph(id,source,previous){
  const block=Array.from(blocksEl.querySelectorAll(".block[data-id]"))
    .find(item=>String(item.dataset.id)===String(id));
  if(!block||!source?.getBoundingClientRect)return;

  animateBlockLayout(previous,id,320);
  const sourceRect=source.getBoundingClientRect();
  const targetRect=block.getBoundingClientRect();
  if(!sourceRect.width||!sourceRect.height||!targetRect.width||!targetRect.height){
    animateBlockEntry(id);
    return;
  }
  if(typeof block.animate!=="function"){
    animateBlockEntry(id);
    return;
  }
  if(!editorMotionAllowed()){
    if(typeof block.animate==="function"){
      block.animate([{opacity:0},{opacity:1}],{duration:150,easing:"ease-out"});
    }
    return;
  }

  const requestedScale=Number(document.documentElement.dataset.motionSlow||1);
  const scale=Number.isFinite(requestedScale)?Math.max(1,Math.min(3,requestedScale)):1;
  const duration=740*scale;
  const direction=block.dir||document.documentElement.dir||"ltr";
  const landingX=direction==="rtl"
    ?targetRect.width-40
    :40;
  const landingY=Math.max(24,Math.min(32,targetRect.height/2));
  const insetTop=Math.max(0,landingY-24);
  const insetRight=Math.max(0,targetRect.width-landingX-24);
  const insetBottom=Math.max(0,targetRect.height-landingY-24);
  const insetLeft=Math.max(0,landingX-24);
  const initialClip=`inset(${insetTop}px ${insetRight}px ${insetBottom}px ${insetLeft}px round 24px)`;
  const content=block.querySelector(".block-main");
  const tools=block.querySelector(".block-tools");

  const bubble=source.cloneNode(true);
  if(typeof bubble.animate!=="function"){
    animateBlockEntry(id);
    return;
  }
  bubble.removeAttribute("id");
  bubble.className="block-morph-ghost";
  bubble.setAttribute("aria-hidden","true");
  bubble.tabIndex=-1;
  Object.assign(bubble.style,{
    insetInlineStart:"auto",
    left:`${sourceRect.left}px`,
    top:`${sourceRect.top}px`,
    width:`${sourceRect.width}px`,
    height:`${sourceRect.height}px`,
  });
  document.body.appendChild(bubble);

  const dx=targetRect.left+landingX-24-sourceRect.left;
  const dy=targetRect.top+landingY-24-sourceRect.top;
  const ghostAnimation=bubble.animate([
    {transform:"translate3d(0,0,0) scale(1)",opacity:1,offset:0},
    {transform:`translate3d(${dx*.45}px,${dy*.45-64}px,0) scale(1.2)`,opacity:1,offset:.25},
    {transform:`translate3d(${dx}px,${dy}px,0) scale(1)`,opacity:1,offset:.5},
    {transform:`translate3d(${dx}px,${dy}px,0) scale(1)`,opacity:1,offset:.6},
    {transform:`translate3d(${dx}px,${dy}px,0) scale(.92)`,opacity:0,offset:1},
  ],{duration,easing:"linear",fill:"both"});
  ghostAnimation.onfinish=()=>bubble.remove();

  const cardAnimation=block.animate([
    {clipPath:initialClip,opacity:0,offset:0},
    {clipPath:initialClip,opacity:0,offset:.42},
    {clipPath:"inset(0 round 16px)",opacity:1,offset:1},
  ],{duration,easing:"cubic-bezier(.2,.8,.2,1)",fill:"both"});
  cardAnimation.onfinish=()=>{
    cardAnimation.cancel();
    block.style.removeProperty("clip-path");
    block.style.removeProperty("opacity");
  };

  const animateIn=(element,delay)=>{
    if(!element||typeof element.animate!=="function")return;
    const animation=element.animate([
      {opacity:0,transform:"translateY(6px)"},
      {opacity:1,transform:"translateY(0)"},
    ],{duration:260*scale,delay:delay*scale,easing:"cubic-bezier(.2,.8,.2,1)",fill:"both"});
    animation.onfinish=()=>animation.cancel();
  };
  animateIn(content,520);
  animateIn(tools,600);
}
function animateBlockExit(id){
  if(!editorMotionAllowed())return;
  const block=Array.from(blocksEl.querySelectorAll(".block[data-id]"))
    .find(item=>String(item.dataset.id)===String(id));
  if(!block)return;
  const rect=block.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  const ghost=block.cloneNode(true);
  const sourceControls=block.querySelectorAll("input,textarea,select");
  ghost.querySelectorAll("input,textarea,select").forEach((control,index)=>{
    const source=sourceControls[index];
    if(source&&"value" in control)control.value=source.value;
    if(source&&"checked" in control)control.checked=source.checked;
  });
  ghost.classList.remove("selected","multi-selected","press-surface","is-pressed");
  ghost.classList.add("block-motion-ghost");
  Object.assign(ghost.style,{
    top:`${rect.top}px`,
    left:`${rect.left}px`,
    width:`${rect.width}px`,
    height:`${rect.height}px`,
  });
  document.body.appendChild(ghost);
  const remove=()=>ghost.remove();
  ghost.addEventListener("animationend",remove,{once:true});
  setTimeout(remove,240);
}
window.RichBlockMotion={
  capture:captureBlockLayout,
  reorder:animateBlockLayout,
  enter:animateBlockEntry,
  morph:animateBlockMorph,
  exit:animateBlockExit,
};

function updateSaveState(text,{saving=false,saved=false}={}){
  saveState.textContent=text;
  saveState.classList.toggle("is-saving",Boolean(saving));
  saveState.classList.remove("is-saved");
  savePageBtn.classList.toggle("hidden",!dirty);
  $("editorView")?.classList.toggle("has-unsaved-changes",dirty);
  savePageBtn.disabled=Boolean(saving||!dirty);
  savePageBtn.setAttribute("aria-label",saving?mt("save.saving"):mt("common.save"));
  if(saved&&editorMotionAllowed()){
    void saveState.offsetWidth;
    saveState.classList.add("is-saved");
    saveState.addEventListener("animationend",()=>saveState.classList.remove("is-saved"),{once:true});
    setTimeout(()=>saveState.classList.remove("is-saved"),500);
  }
}
function hasSavablePageContent(){
  const blocks=current?.blocks;
  if(!Array.isArray(blocks)||!blocks.length)return false;
  if(current.page_id||blocks.length>1)return true;
  return blocks[0].type!=="paragraph"||Boolean(blockText(blocks[0]).trim());
}
function emptyPageSaveError(){
  const error=new Error(mt("send.add_content"));
  error.code="EMPTY_PAGE";
  return error;
}
function markDirty(){updatePublishValidity();dirty=true;mutationVersion+=1;updateSaveState(current?.page_id?mt("editor.unsaved"):mt("save.new_draft"));scheduleHistory();scheduleOfflineDraft()}
function snapshot(){return current?JSON.stringify({title:pageTitle.value,blocks:current.blocks}):null}
function pushHistory(){if(!current)return;const raw=snapshot();if(history[history.length-1]===raw)return;history.push(raw);if(history.length>60)history.shift();future=[];syncHistory()}
function scheduleHistory(){clearTimeout(historyTimer);historyTimer=setTimeout(pushHistory,260)}
function syncHistory(){undoBtn.disabled=history.length<2;redoBtn.disabled=!future.length}
function restoreSnapshot(raw){if(!raw||!current)return;const data=JSON.parse(raw);pageTitle.value=data.title||mt("editor.untitled");current.title=pageTitle.value;current.blocks=data.blocks||[];normalizePositions();selectedBlockId=null;renderBlocks();dirty=true;mutationVersion+=1;updateSaveState(mt("editor.unsaved"));syncHistory();scheduleOfflineDraft()}
function undo(){if(history.length<2)return;const now=history.pop();future.push(now);restoreSnapshot(history[history.length-1])}
function redo(){if(!future.length)return;const next=future.pop();history.push(next);restoreSnapshot(next)}

async function saveNow(){
  if(!current||!dirty)return current;
  if(!canEditCurrent()){const error=new Error(legacyPageNotice());error.code="LEGACY_PAGE_READ_ONLY";throw error}
  if(!hasSavablePageContent()){
    persistOfflineDraftNow();
    updateSaveState(current?.page_id?mt("editor.unsaved"):mt("save.new_draft"));
    throw emptyPageSaveError();
  }
  if(navigator.onLine===false){
    persistOfflineDraftNow();
    updateSaveState(mt("save.offline_local"));
    const error=new Error(mt("save.offline_local"));
    error.code="OFFLINE_LOCAL_SAVED";
    throw error;
  }
  normalizePositions();
  const doc=current;
  const saveVersion=mutationVersion;
  const perfStarted=performance.now();
  updateSaveState(mt("save.saving"),{saving:true});
  const body={title:pageTitle.value||mt("editor.untitled"),blocks:doc.blocks,buttons:doc.buttons||[],buttons_per_row:doc.buttons_per_row||1,buttons_align:doc.buttons_align||"center",...(doc.page_id?{base_revision:Number(doc.revision||1),base_updated_at:Number(doc.updated_at||0)}:{})};
  try{
    let data;
    if(doc.page_id){
      data=await api(`/miniapp/api/pages/${encodeURIComponent(doc.page_id)}`,{method:"PUT",body:JSON.stringify(body)});
    }else{
      doc.create_request_id=doc.create_request_id||uid();
      body.request_id=doc.create_request_id;
      persistOfflineDraftNow();
      data=await api("/miniapp/api/pages",{method:"POST",body:JSON.stringify(body)});
      doc.page_id=data.page_id;
      doc.updated_at=Number(data.updated_at||0);
      doc.revision=Number(data.revision||1);
      doc.sync_seq=Number(data.sync_seq||0);
      delete doc.create_request_id;
    }
    if(doc.page_id&&data?.updated_at)doc.updated_at=Number(data.updated_at);
    if(doc.page_id&&data?.revision)doc.revision=Number(data.revision);
    if(doc.page_id&&data?.sync_seq!=null)doc.sync_seq=Number(data.sync_seq||0);
    doc.title=pageTitle.value||mt("editor.untitled");
    cacheSavedPage(doc);
    recordPerf("page_save",performance.now()-perfStarted);
    if(current===doc&&mutationVersion===saveVersion){
      dirty=false;current.title=doc.title;clearOfflineDraft();
      updateSaveState(mt("save.saved_at",{time:new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}),{saved:true})
    }else if(current===doc){
      dirty=true;scheduleOfflineDraft();updateSaveState(mt("editor.unsaved"))
    }
    return doc;
  }catch(error){
    recordPerf("page_save_failed",performance.now()-perfStarted);
    if(current===doc){
      dirty=true;persistOfflineDraftNow();
      updateSaveState(error?.code==="PAGE_NAME_EXISTS"?error.message:(Number(error?.status)===409?mt("save.offline_conflict"):mt("save.failed")))
    }
    throw error
  }
}
function queueSave(){
  
  const run=saveChain.then(()=>saveNow());
  saveChain=run.catch(()=>{});
  return run;
}
async function flushSave(){if(dirty)await queueSave();return current}

function defaultBlock(type){
  const block={id:uid(),type,position:0,data:{}};const d=block.data;
  if(type==="paragraph")Object.assign(d,{text:"",html:"<p></p>"});
  else if(type==="heading")Object.assign(d,{text:"",html:"<h2></h2>",size:2});
  else if(type==="footer")Object.assign(d,{text:"",html:"<footer></footer>"});
  else if(type==="preformatted")Object.assign(d,{text:"",html:"<pre></pre>"});
  else if(type==="blockquote"||type==="pullquote")Object.assign(d,{quote_text:"",quote_html:""});
  else if(type==="expandable_blockquote")Object.assign(d,{children:[defaultBlock("paragraph")],credit_text:"",credit_html:null});
  else if(type==="divider")Object.assign(d,{html:"<hr>"});
  else if(type==="anchor")Object.assign(d,{text:"anchor",html:'<a name="anchor"></a>'});
  else if(type==="list"){const item=mt("list.item");Object.assign(d,{kind:"bullet",items:[{text:item}],text:item,html:`<ul><li>${escapeHtml(item)}</li></ul>`})}
  else if(type==="details"){const title=mt("details.title");Object.assign(d,{summary_html:escapeHtml(title),summary_text:title,children:[]})}
  else if(type==="buttons")Object.assign(d,{buttons:[],align:"center"});
  else if(type==="table")Object.assign(d,{rows:[["",""] ,["",""]],is_bordered:true,is_striped:null,is_compact:null,native:false});
  else if(type==="mathematical_expression")Object.assign(d,{text:"",html:"<tg-math-block></tg-math-block>"});
  else if(["photo","video","animation","audio","voice","document"].includes(type))Object.assign(d,{file:{file_id:""},_draft:true});
  else if(type==="collage"||type==="slideshow")Object.assign(d,{children:[],_draft:true});
  else if(type==="map")Object.assign(d,{latitude:0,longitude:0,zoom:15,width:600,height:400,_draft:true});
  return block;
}

function applyText(block,value){
  const d=block.data||(block.data={});const e=escapeHtml(value);
  if(block.type==="blockquote"||block.type==="pullquote"){d.quote_text=value;d.quote_html=e;return}
  d.text=value;d.rich_text=null;
  if(block.type==="heading"){const n=Math.max(1,Math.min(6,Number(d.size||2)));d.html=`<h${n}>${e}</h${n}>`}
  else if(block.type==="footer")d.html=`<footer>${e}</footer>`;
  else if(block.type==="preformatted")d.html=`<pre>${e}</pre>`;
  else if(block.type==="mathematical_expression")d.html=`<tg-math-block>${e}</tg-math-block>`;
  else if(block.type==="anchor")d.html=`<a name="${e}"></a>`;
  else d.html=`<p>${e}</p>`;
}
function blockText(block){const d=block.data||{};return d.text??d.quote_text??""}

function uniqueMiniAppAnchorName(blocks,excludeId=null){
  const used=new Set((Array.isArray(blocks)?blocks:[])
    .filter(block=>block?.type==="anchor"&&String(block.id)!==String(excludeId))
    .map(block=>String(block.data?.text||block.data?.name||"").trim())
    .filter(Boolean));
  let name="";
  for(let attempt=0;attempt<20&&(!name||used.has(name));attempt++)name="anchor_"+uid();
  if(!name||used.has(name)){
    const base=`anchor_${Date.now().toString(36)}`;
    name=base;
    for(let suffix=1;used.has(name);suffix++)name=`${base}_${suffix}`;
  }
  return name;
}
function miniAppAnchorData(displayName,targetBlockId,blocks=[],excludeId=null){
  const label=String(displayName||"").split(/\s+/).filter(Boolean).join(" ").trim().slice(0,64);
  const target=String(targetBlockId||"").trim();
  if(!label||!target)return null;
  const existing=Array.isArray(blocks)?blocks.find(block=>String(block?.id)===String(excludeId)&&block?.type==="anchor"):null;
  let name=String(existing?.data?.text||existing?.data?.name||"").trim();
  const duplicate=Boolean(name&&Array.isArray(blocks)&&blocks.some(block=>
    block?.type==="anchor"&&String(block.id)!==String(excludeId)
    &&String(block.data?.text||block.data?.name||"").trim()===name));
  if(!name||duplicate)name=uniqueMiniAppAnchorName(blocks,excludeId);
  return {
    text:name,
    display_name:label,
    target_block_id:target,
    html:`<a name="${escapeHtml(name)}"></a>`,
  };
}
function alignMiniAppAnchorTargets(blocks){
  if(!Array.isArray(blocks))return [];
  const targetIds=new Set(blocks.filter(block=>block?.type!=="anchor").map(block=>String(block?.id)));
  const grouped=new Map();
  const linkedIds=new Set();
  for(const block of blocks){
    const targetId=String(block?.data?.target_block_id||"");
    if(block?.type!=="anchor"||!targetId||!targetIds.has(targetId))continue;
    if(!grouped.has(targetId))grouped.set(targetId,[]);
    grouped.get(targetId).push(block);
    linkedIds.add(String(block.id));
  }
  const ordered=[];
  for(const block of blocks){
    if(linkedIds.has(String(block?.id)))continue;
    const id=String(block?.id);
    if(grouped.has(id))ordered.push(...grouped.get(id));
    ordered.push(block);
  }
  blocks.splice(0,blocks.length,...ordered);
  blocks.forEach((block,index)=>{block.position=index});
  return blocks;
}
function hasMiniAppAnchorDeleteConflict(blockIds,blocks){
  const deleting=new Set((Array.isArray(blockIds)?blockIds:[]).map(String));
  return (Array.isArray(blocks)?blocks:[]).some(block=>
    block?.type==="anchor"
    &&deleting.has(String(block.data?.target_block_id||""))
    &&!deleting.has(String(block.id)));
}
function blockAnchorTargetDeletion(blockIds){
  if(!redesignEnabled||!hasMiniAppAnchorDeleteConflict(blockIds,current?.blocks))return false;
  toast(mt("anchor.target_in_use"),4300,true);
  return true;
}
window.RichMiniAppAnchorDeleteBlocked=blockAnchorTargetDeletion;
function renderAnchorSettingsBlock(block){
  const card=document.createElement("section");
  card.className="anchor-settings-card";
  const copy=document.createElement("div");
  copy.className="anchor-settings-copy";
  const title=document.createElement("strong");
  title.textContent=String(block.data?.display_name||block.data?.text||mt("anchor.untitled"));
  const targetId=String(block.data?.target_block_id||"");
  const target=current?.blocks?.find(item=>item?.type!=="anchor"&&String(item?.id)===targetId);
  const description=document.createElement("small");
  if(target){
    const index=current.blocks.indexOf(target);
    const text=stripHtml(blockText(target)||target.data?.summary_text||"").replace(/\s+/g," ").slice(0,32);
    description.textContent=`${mt("anchor.target_label")}: ${index+1}. ${info(target.type).label}${text?` · ${text}`:""}`;
  }else{
    description.textContent=mt("anchor.target_missing");
    card.classList.add("is-unlinked");
  }
  copy.append(title,description);
  const button=document.createElement("button");
  button.type="button";
  button.className="anchor-settings-button";
  button.textContent=mt("anchor.settings");
  button.disabled=Boolean(current?.legacy_read_only);
  button.addEventListener("click",event=>{
    event.stopPropagation();
    openAnchorSettings(block);
  });
  card.append(copy,button);
  return card;
}
function openAnchorSettings(anchor=null){
  if(!redesignEnabled||!current||!canEditCurrent())return;
  const page=current;
  const targets=page.blocks.filter(block=>block?.type!=="anchor");
  if(!targets.length){toast(mt("anchor.no_targets"),3500,true);return}
  const existing=anchor?page.blocks.find(block=>block?.type==="anchor"&&String(block.id)===String(anchor.id)):null;
  if(anchor&&!existing){toast(mt("anchor.target_missing"),3500,true);return}

  const backdrop=document.createElement("div");
  backdrop.className="inline-link-dialog-backdrop anchor-settings-backdrop";
  const form=document.createElement("form");
  form.className="inline-link-dialog anchor-settings-dialog";
  form.dir=document.documentElement.dir||"auto";
  form.setAttribute("role","dialog");
  form.setAttribute("aria-modal","true");
  const fieldId=`anchorSettings_${uid()}`;
  form.setAttribute("aria-labelledby",`${fieldId}_title`);
  const title=document.createElement("strong");
  title.className="inline-link-dialog-title";
  title.id=`${fieldId}_title`;
  title.textContent=mt("anchor.settings");

  const labelField=document.createElement("div");
  labelField.className="inline-link-dialog-field";
  const label=document.createElement("label");
  label.htmlFor=`${fieldId}_display`;
  label.textContent=mt("anchor.display_name");
  const nameInput=document.createElement("input");
  nameInput.id=`${fieldId}_display`;
  nameInput.className="inline-link-dialog-input";
  nameInput.type="text";
  nameInput.maxLength=64;
  nameInput.required=true;
  nameInput.autocomplete="off";
  nameInput.value=String(existing?.data?.display_name||"");
  labelField.append(label,nameInput);

  const targetField=document.createElement("div");
  targetField.className="inline-link-dialog-field";
  const targetLabel=document.createElement("label");
  targetLabel.htmlFor=`${fieldId}_target`;
  targetLabel.textContent=mt("anchor.target_label");
  const targetSelect=document.createElement("select");
  targetSelect.id=`${fieldId}_target`;
  targetSelect.className="inline-link-dialog-input";
  targetSelect.required=true;
  const targetPlaceholder=document.createElement("option");
  targetPlaceholder.value="";
  targetPlaceholder.disabled=true;
  targetPlaceholder.textContent=mt("anchor.choose_target");
  targetSelect.appendChild(targetPlaceholder);
  targets.forEach((target,index)=>{
    const option=document.createElement("option");
    option.value=String(target.id);
    const text=stripHtml(blockText(target)||target.data?.summary_text||"").replace(/\s+/g," ").slice(0,32);
    option.textContent=`${index+1}. ${info(target.type).label}${text?` · ${text}`:""}`;
    targetSelect.appendChild(option);
  });
  if(existing?.data?.target_block_id)targetSelect.value=String(existing.data.target_block_id);
  targetField.append(targetLabel,targetSelect);

  const actions=document.createElement("div");
  actions.className="inline-link-dialog-actions";
  const cancel=document.createElement("button");
  cancel.type="button";
  cancel.textContent=mt("common.cancel");
  const save=document.createElement("button");
  save.type="submit";
  save.className="inline-link-dialog-save";
  save.textContent=mt("common.save");
  actions.append(cancel,save);
  form.append(title,labelField,targetField,actions);
  backdrop.appendChild(form);
  document.body.appendChild(backdrop);
  const onEscape=event=>{if(event.key==="Escape")close()};
  const close=()=>{backdrop.remove();document.removeEventListener("keydown",onEscape)};
  document.addEventListener("keydown",onEscape);
  cancel.addEventListener("click",close);
  backdrop.addEventListener("click",event=>{if(event.target===backdrop)close()});
  form.addEventListener("submit",event=>{
    event.preventDefault();
    if(current!==page){close();toast(mt("pages.open_too_fast"),3500,true);return}
    const targetId=String(targetSelect.value||"");
    const target=page.blocks.find(block=>block?.type!=="anchor"&&String(block.id)===targetId);
    const liveAnchor=existing&&page.blocks.find(block=>block?.type==="anchor"&&String(block.id)===String(existing.id));
    if(!target||(existing&&!liveAnchor)){close();toast(mt("anchor.target_missing"),3500,true);return}
    const data=miniAppAnchorData(nameInput.value,target.id,page.blocks,liveAnchor?.id||null);
    if(!data){toast(mt("anchor.display_name"),3500,true);nameInput.focus();return}
    const savedAnchor=liveAnchor||{id:uid(),type:"anchor",position:page.blocks.length,data:{}};
    savedAnchor.data={...(savedAnchor.data&&typeof savedAnchor.data==="object"?savedAnchor.data:{}),...data};
    if(!liveAnchor)page.blocks.push(savedAnchor);
    alignMiniAppAnchorTargets(page.blocks);
    renderBlocks();
    markDirty();
    pushHistory();
    selectBlock(savedAnchor.id);
    hideMenus();
    close();
  });
  nameInput.focus();
}

function addBlock(type,at=insertIndex,initialText="",options={}){
  if(!current||!canEditCurrent())return;
  if(type==="anchor"&&redesignEnabled){openAnchorSettings();return}
  const orbitSource=options?.orbitSource||null;
  const previousLayout=orbitSource?captureBlockLayout():null;
  const block=defaultBlock(type);
  if(type==="heading"&&Number.isInteger(options.headingLevel))block.data.size=Math.max(1,Math.min(6,options.headingLevel));
  if(initialText&&["paragraph","heading","footer","preformatted","blockquote","pullquote","mathematical_expression"].includes(type))applyText(block,initialText);
  const index=Number.isInteger(at)?Math.max(0,Math.min(at,current.blocks.length)):current.blocks.length;
  window.RichEditorPolish?.haptic?.("impactOccurred","light");
  current.blocks.splice(index,0,block);normalizePositions();selectedBlockId=block.id;insertIndex=index+1;slashInput.value="";autoGrow(slashInput);hideMenus();renderBlocks();
  const addedBlock=blocksEl.querySelector(`[data-id="${block.id}"]`);
  const target=addedBlock?.querySelector("textarea,input,[contenteditable='true']");
  markDirty();pushHistory();
  if(orbitSource)addedBlock?.scrollIntoView({block:"center",behavior:"auto"});
  if(orbitSource)window.RichBlockMotion?.morph?.(block.id,orbitSource,previousLayout);
  else animateBlockEntry(block.id);
  if(["paragraph","text","heading","footer","preformatted","blockquote","pullquote","mathematical_expression"].includes(type))target?.focus({preventScroll:true});
  if(!orbitSource)requestAnimationFrame(()=>target?.scrollIntoView({block:"center",behavior:"smooth"}));
  return block;
}
function deleteBlock(id){if(!canEditCurrent()||blockAnchorTargetDeletion([id]))return;const i=current.blocks.findIndex(b=>b.id===id);if(i<0)return;window.RichEditorPolish?.haptic?.("impactOccurred","light");const previous=captureBlockLayout();animateBlockExit(id);current.blocks.splice(i,1);normalizePositions();selectedBlockId=null;renderBlocks();animateBlockLayout(previous);hideMenus();markDirty();pushHistory()}
function moveBlock(id,delta){if(!canEditCurrent())return;const i=current.blocks.findIndex(b=>b.id===id),j=i+delta;if(i<0||j<0||j>=current.blocks.length)return;window.RichEditorPolish?.haptic?.("impactOccurred","light");const previous=captureBlockLayout();[current.blocks[i],current.blocks[j]]=[current.blocks[j],current.blocks[i]];normalizePositions();renderBlocks();animateBlockLayout(previous);markDirty();pushHistory()}
function selectBlock(id){selectedBlockId=id;const i=current.blocks.findIndex(b=>b.id===id);insertIndex=i<0?null:i+1;blocksEl.querySelectorAll(".block").forEach(el=>el.classList.toggle("selected",el.dataset.id===id))}

function textEditor(block){
  const ta=document.createElement("textarea");ta.className="block-editor";const n=Math.max(1,Math.min(6,Number(block.data?.size||2)));
  if(block.type==="heading")ta.classList.add(`heading-${n}`);if(block.type==="footer")ta.classList.add("footer-editor");if(block.type==="preformatted")ta.classList.add("pre-editor");if(block.type==="blockquote"||block.type==="pullquote")ta.classList.add("quote-editor");
  ta.value=blockText(block);ta.placeholder=info(block.type).label;ta.addEventListener("focus",()=>selectBlock(block.id));ta.addEventListener("input",()=>{applyText(block,ta.value);autoGrow(ta);markDirty()});requestAnimationFrame(()=>autoGrow(ta));return ta
}

function detailsEditor(block){
  const box=document.createElement("div");box.className="details-box";const input=document.createElement("input");input.className="inline-input details-summary";input.value=stripHtml(block.data?.summary_html)||mt("details.title");input.placeholder=mt("details.title_placeholder");
  input.addEventListener("focus",()=>selectBlock(block.id));input.addEventListener("input",()=>{const value=input.value;block.data.summary_text=value;block.data.summary_html=escapeHtml(value||mt("details.title"));markDirty()});
  const meta=document.createElement("div");meta.className="details-meta";meta.textContent=mt("details.inside_count",{count:(block.data?.children||[]).length});box.append(input,meta);return box
}

function expandableBlockquoteEditor(block){
  const box=document.createElement("div");box.className="details-box";const input=document.createElement("input");input.className="inline-input";input.value=block.data?.credit_text||"";input.placeholder=mt("editor.add_author");
  input.addEventListener("focus",()=>selectBlock(block.id));input.addEventListener("input",()=>{block.data.credit_text=input.value;block.data.credit_html=escapeHtml(input.value)||null;block.data.credit_rich_text=null;markDirty()});
  const meta=document.createElement("div");meta.className="details-meta";meta.textContent=mt("details.inside_count",{count:(block.data?.children||[]).length});box.append(input,meta);return box
}

function listEditor(block){
  const ta=document.createElement("textarea");ta.className="block-editor";const d=block.data||(block.data={});  ta.value=(d.items||[]).map(item=>typeof item==="object"?(item.text||""):String(item)).join("\n");ta.placeholder=mt("list.item_placeholder");ta.addEventListener("focus",()=>selectBlock(block.id));ta.addEventListener("input",()=>{const lines=ta.value.split("\n").filter(x=>x.length);const previous=Array.isArray(d.items)?d.items:[];d.items=lines.map((text,i)=>d.kind==="checklist"?{text,has_checkbox:true,is_checked:Boolean(previous[i]?.is_checked)}:d.kind==="numbered"?{text,value:i+1,type:"1"}:{text});d.text=ta.value;const tag=d.kind==="numbered"?"ol":"ul";d.html=`<${tag}>${lines.map(x=>`<li>${escapeHtml(x)}</li>`).join("")}</${tag}>`;autoGrow(ta);markDirty()});requestAnimationFrame(()=>autoGrow(ta));return ta
}

function nativeTableCellForMiniApp(raw){
  const cell=raw&&typeof raw==="object"&&!Array.isArray(raw)?copySessionValue(raw):{text:String(raw??"")};
  if(cell.rich_text!==null&&cell.rich_text!==undefined&&cell.rich_text!=="")cell.text=copySessionValue(cell.rich_text);
  delete cell.rich_text;delete cell.html;delete cell._previous_align;
  return cell
}
function miniAppTableRows(block){
  const data=block?.data;
  if(!data||typeof data!=="object"||Array.isArray(data))return [];
  const native=data.native_data;
  const nativeRows=Array.isArray(native?.cells)?native.cells:[];
  if(Array.isArray(data.rows)&&(data.rows.length||!nativeRows.length))return data.rows;
  data.rows=nativeRows.map(row=>Array.isArray(row)?row.map(raw=>{
    const cell=raw&&typeof raw==="object"&&!Array.isArray(raw)?copySessionValue(raw):{text:String(raw??"")};
    const richText=cell.rich_text??(cell.text&&typeof cell.text==="object"?cell.text:null);
    if(richText!==null&&richText!==undefined&&!cell.html){
      cell.html=window.RichInlineTextTools?.richTextToHtml?.(richText)||"";
    }
    return cell
  }):[]);
  if(data.is_bordered==null&&native?.is_bordered!=null)data.is_bordered=Boolean(native.is_bordered);
  if(data.is_striped==null&&native?.is_striped!=null)data.is_striped=Boolean(native.is_striped);
  if(data.is_compact==null&&native?.is_compact!=null)data.is_compact=Boolean(native.is_compact);
  return data.rows
}
window.RichMiniAppTableRows=miniAppTableRows;
function miniAppQuoteMedia(block){
  const data=block?.data;
  if(!data||typeof data!=="object"||Array.isArray(data))return [];
  const mediaTypes={photo:"photo",video:"video",animation:"animation",audio:"audio",voice:"voice",voice_note:"voice",document:"document"};
  const media=[];
  const append=(raw,path)=>{
    if(!raw||typeof raw!=="object"||Array.isArray(raw))return;
    const rawType=String(raw.type||"");
    const type=mediaTypes[rawType]||"";
    if(!type)return;
    const field=rawType==="voice"?"voice_note":rawType;
    let file=raw.data?.file||raw.file||raw[field]||raw[type];
    if(Array.isArray(file))file=file.at(-1);
    if(!file||typeof file!=="object"||Array.isArray(file)||!file.file_id)return;
    media.push({
      id:`${String(block.id||"quote")}:media:${path}`,
      type,
      data:{file:copySessionValue(file),has_spoiler:Boolean(raw.has_spoiler||raw.data?.has_spoiler)},
    });
  };
  if(Array.isArray(data.media_children)){
    data.media_children.forEach((child,index)=>append(child,index));
    return media;
  }
  const visit=(children,prefix="")=>{
    if(!Array.isArray(children))return;
    children.forEach((child,index)=>{
      const path=prefix?`${prefix}.${index}`:String(index);
      append(child,path);
      if(["collage","slideshow","details"].includes(String(child?.type||""))){
        visit(child.blocks,path);
      }
    });
  };
  visit(data.native_data?.blocks);
  return media;
}
window.RichMiniAppQuoteMedia=miniAppQuoteMedia;
function syncNativeTableData(block){
  if(block?.type!=="table")return;
  const d=block.data;
  if(!d||typeof d!=="object"||Array.isArray(d)||!d.native)return;
  const native=d.native_data;
  if(!native||typeof native!=="object"||Array.isArray(native))return;
  if(Array.isArray(d.rows))native.cells=d.rows.map(row=>Array.isArray(row)?row.map(nativeTableCellForMiniApp):[]);
  if(Object.prototype.hasOwnProperty.call(d,"is_bordered"))native.is_bordered=d.is_bordered!==false;
  if(Object.prototype.hasOwnProperty.call(d,"is_striped"))native.is_striped=Boolean(d.is_striped);
  if(Object.prototype.hasOwnProperty.call(d,"is_compact"))native.is_compact=Boolean(d.is_compact);
}
function rebuildTableHtml(block){
  const rows=block.data?.rows||[];
  const trs=rows.map(row=>`<tr>${row.map(raw=>{const c=typeof raw==="object"?raw:{text:String(raw??"")};const span=c.colspan?` colspan="${Number(c.colspan)}"`:"";return `<td${span}>${escapeHtml(c.text||"")}</td>`}).join("")}</tr>`).join("");
  block.data.html=`<table${block.data?.is_bordered!==false?" bordered":""}>${trs}</table>`;
  syncNativeTableData(block)
}
// Native panning belongs to the table viewport. A cell activates editing on
// a deliberate tap/keyboard action; swiping across a cell must never focus its
// text input or trigger Android text-selection handles.
function tableEditor(block){
  // One public rendering route. The Rich renderer registers a table handler;
  // this built-in implementation remains only as a safe bootstrap fallback.
  const richTable=window.RichLiveRenderer?.table;
  if(typeof richTable==="function")return richTable(block);
  const surface=document.createElement("div");
  surface.className="table-editor-surface";
  const viewport=document.createElement("div");
  viewport.className="table-preview";
  viewport.dataset.blockId=block.id;
  viewport.tabIndex=0;
  viewport.setAttribute("role","region");
  const lang=String(document.documentElement.lang||"ar").toLowerCase();
  const ar=lang.startsWith("ar");
  viewport.setAttribute("aria-label",ar?"جدول قابل للتمرير أفقياً وعمودياً":"Scrollable editable table");
  const table=document.createElement("table");
  table.className="table-edit-grid";
  const rows=miniAppTableRows(block);
  const head=document.createElement("thead");
  const body=document.createElement("tbody");
  rows.forEach((row,ri)=>{
    const tr=document.createElement("tr");
    (Array.isArray(row)?row:[]).forEach((raw,ci)=>{
      const cell=document.createElement(ri===0?"th":"td");
      if(ri===0)cell.scope="col";
      if(raw&&typeof raw==="object"){
        if(Number(raw.colspan)>1)cell.colSpan=Number(raw.colspan);
        if(Number(raw.rowspan)>1)cell.rowSpan=Number(raw.rowspan);
      }
      cell.tabIndex=0;
      cell.className="table-edit-cell";
      if(selectedTableCell?.blockId===block.id
        &&selectedTableCell.row===ri&&selectedTableCell.col===ci){
        cell.classList.add("is-selected");
      }
      cell.setAttribute("aria-label",ar?`صف ${ri+1}، عمود ${ci+1}`:`Row ${ri+1}, column ${ci+1}`);
      const input=document.createElement("input");
      input.className="table-cell-input";
      input.tabIndex=-1;
      input.value=raw&&typeof raw==="object"?(typeof raw.text==="string"?raw.text:""):String(raw??"");
      input.placeholder=`${ri+1}:${ci+1}`;
      input.addEventListener("focus",()=>{
        cell.classList.add("is-editing");
        input.tabIndex=0;
        selectBlock(block.id);
      });
      input.addEventListener("blur",()=>{
        cell.classList.remove("is-editing");
        input.tabIndex=-1;
      });
      input.addEventListener("input",()=>{
        const previous=rows[ri][ci];
        rows[ri][ci]=previous&&typeof previous==="object"
          ?{...previous,text:input.value}:input.value;
        rebuildTableHtml(block);
        markDirty();
      });
      // First tap selects the cell, second tap edits it. Swipes must
      // always stay owned by the native two-axis scroll viewport.
      // A CSS overlay intercepts gestures outside edit mode.
      let start=null,dragged=false;
      cell.addEventListener("pointerdown",event=>{
        if(event.target===input)return;
        start={x:event.clientX,y:event.clientY};
        dragged=false;
      });
      cell.addEventListener("pointermove",event=>{
        if(start&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>8)dragged=true;
      });
      cell.addEventListener("pointercancel",()=>{dragged=true;start=null});
      function selectCell(){
        const other=viewport.querySelector(".table-edit-cell.is-selected");
        if(other&&other!==cell)other.classList.remove("is-selected");
        selectedTableCell={blockId:block.id,row:ri,col:ci};
        cell.classList.add("is-selected");
        selectBlock(block.id);
      }
      cell.addEventListener("click",event=>{
        if(event.target!==cell||dragged)return;
        const selected=cell.classList.contains("is-selected");
        if(!selected)selectCell();
        else if(!input.disabled)input.focus({preventScroll:true});
      });
      cell.addEventListener("keydown",event=>{
        if(event.target!==cell)return;
        if(event.key==="Enter"||event.key===" "){
          event.preventDefault();
          if(!cell.classList.contains("is-selected"))selectCell();
          else if(!input.disabled)input.focus({preventScroll:true});
        }
      });
      cell.appendChild(input);
      tr.appendChild(cell);
    });
    (ri===0?head:body).appendChild(tr);
  });
  table.append(head,body);
  viewport.appendChild(table);
  viewport.addEventListener("pointerdown",()=>{
    activeTablePanId=block.id;
  },{passive:true});
  viewport.addEventListener("scroll",()=>{
    activeTablePanId=block.id;
    syncTableHeaderPan(viewport);
    const focused=document.activeElement;
    if(focused?.classList?.contains("table-cell-input")&&viewport.contains(focused))focused.blur();
  },{passive:true});
  const hint=document.createElement("div");
  hint.className="table-scroll-hint";
  hint.textContent=ar
    ?"اسحب للتمرير، انقر لتحديد الخلية، وانقر مرة ثانية للتحرير"
    :"Swipe to scroll, tap to select a cell, and tap again to edit";
  surface.append(viewport,hint);
  return surface;
}

function mediaEditor(block){
  const box=document.createElement("div");box.className="media-placeholder";const d=block.data||(block.data={});const label=document.createElement("strong");label.textContent=info(block.type).label;
  if(["photo","video","animation","audio","voice","document"].includes(block.type)){
    const hint=document.createElement("label");hint.textContent="Telegram file_id";const input=document.createElement("input");input.value=d.file?.file_id||"";input.placeholder=mt("media.paste_file_id");input.addEventListener("focus",()=>selectBlock(block.id));input.addEventListener("input",()=>{d.file=d.file||{};d.file.file_id=input.value.trim();d._draft=!d.file.file_id;box.classList.toggle("invalid",d._draft);markDirty()});box.classList.toggle("invalid",!d.file?.file_id);box.append(label,hint,input);
  }else if(block.type==="map"){
    const lat=document.createElement("input"),lon=document.createElement("input");lat.type=lon.type="number";lat.step=lon.step="any";lat.placeholder="Latitude";lon.placeholder="Longitude";lat.value=d.latitude||"";lon.value=d.longitude||"";const update=()=>{d.latitude=Number(lat.value||0);d.longitude=Number(lon.value||0);d._draft=!(lat.value&&lon.value);markDirty()};lat.oninput=lon.oninput=update;lat.onfocus=lon.onfocus=()=>selectBlock(block.id);box.append(label,lat,lon);
  }else{const meta=document.createElement("div");meta.className="details-meta";meta.textContent=mt("media.items_count",{count:(d.children||[]).length});box.append(label,meta)}return box
}

function renderBlocks(){
  if(redesignEnabled&&Array.isArray(current?.blocks))alignMiniAppAnchorTargets(current.blocks);
  // Never let late-loaded modules overwrite the global render function.
  // They register a renderer instead, keeping all call sites deterministic.
  const richRenderer=window.RichLiveRenderer?.render;
  if(typeof richRenderer==="function")return richRenderer();
  // Rebuilding a table after adding a row/column must not jump the viewport
  // back to the first column or the first row.
  const oldScroll=new Map();
  blocksEl.querySelectorAll(".table-preview[data-block-id]").forEach(viewport=>{
    oldScroll.set(viewport.dataset.blockId,{left:viewport.scrollLeft,top:viewport.scrollTop});
  });
  blocksEl.innerHTML="";starter.classList.toggle("hidden",!!current?.blocks?.length);
  (current?.blocks||[]).forEach((block,index)=>{
    const article=document.createElement("article");article.className=`block${selectedBlockId===block.id?" selected":""}`;article.dataset.id=block.id;
    const row=document.createElement("div");row.className="block-row";const main=document.createElement("div");main.className="block-main";let editor;
    if(block.type==="anchor"&&redesignEnabled)editor=renderAnchorSettingsBlock(block);
    else if(["paragraph","text","heading","footer","preformatted","blockquote","pullquote","anchor","mathematical_expression"].includes(block.type))editor=textEditor(block);
    else if(block.type==="details")editor=detailsEditor(block);
    else if(block.type==="expandable_blockquote")editor=expandableBlockquoteEditor(block);
    else if(block.type==="list")editor=listEditor(block);
    else if(block.type==="table")editor=tableEditor(block);
    else if(block.type==="divider"){editor=document.createElement("div");editor.className="divider-line"}
    else editor=mediaEditor(block);
    main.appendChild(editor);
    if(current?.legacy_read_only){
      main.querySelectorAll("input,textarea,select,button").forEach(control=>{control.disabled=true});
      main.querySelectorAll("[contenteditable]").forEach(control=>{control.contentEditable="false"});
    }
    const tools=document.createElement("div");tools.className="block-tools";
    const controls=[
      {icon:"more",label:mt("block.settings",{name:info(block.type).label}),action:anchor=>openBlockMenu(block,anchor)},
      {icon:"up",label:mt("action.move_up"),action:()=>moveBlock(block.id,-1),disabled:index===0},
      {icon:"down",label:mt("action.move_down"),action:()=>moveBlock(block.id,1),disabled:index===current.blocks.length-1},
      {icon:"delete",label:mt("action.delete_block"),action:()=>deleteBlock(block.id),danger:true},
    ];
    controls.forEach(control=>{
      const button=document.createElement("button");button.type="button";button.className=`mini-btn${control.danger?" danger":""}`;button.disabled=Boolean(control.disabled);MiniAppIcons.mount(button,control.icon);button.setAttribute("aria-label",control.label);button.title=control.label;button.addEventListener("click",event=>{event.stopPropagation();selectBlock(block.id);control.action(event.currentTarget)});tools.appendChild(button);
    });
    row.append(main,tools);article.appendChild(row);article.addEventListener("click",()=>selectBlock(block.id));blocksEl.appendChild(article);
  });
  blocksEl.querySelectorAll(".table-preview[data-block-id]").forEach(viewport=>{
    const previous=oldScroll.get(viewport.dataset.blockId);
    if(previous){viewport.scrollLeft=previous.left;viewport.scrollTop=previous.top}
    if(viewport.dataset.blockId===activeTablePanId)syncTableHeaderPan(viewport);
  });
  if(activeTablePanId&&!blocksEl.querySelector(`.table-preview[data-block-id="${activeTablePanId}"]`)){
    activeTablePanId=null;syncTableHeaderPan();
  }
  updatePublishValidity();
}

function menuButton(icon,label,desc,handler,extra=""){
  const btn=document.createElement("button");btn.type="button";btn.className=`menu-item ${extra}`;const iconEl=document.createElement("span");iconEl.className="menu-icon";MiniAppIcons.mount(iconEl,icon);const copy=document.createElement("span");copy.className="menu-copy";const strong=document.createElement("strong");strong.textContent=label;copy.appendChild(strong);if(desc){const small=document.createElement("small");small.textContent=desc;copy.appendChild(small)}btn.append(iconEl,copy);btn.addEventListener("click",handler);return btn
}
function separator(){const el=document.createElement("div");el.className="menu-sep";return el}
function hideMenus(){slashMenu.classList.add("hidden");blockMenu.classList.add("hidden")}

function openBlockMenu(block){
  if(!canEditCurrent())return;
  blockMenu.classList.remove("header-actions-menu");
  slashMenu.classList.add("hidden");blockActions.innerHTML="";blockMenuTitle.textContent=info(block.type).label;
  if(block.type==="heading"){
    for(let level=1;level<=6;level++)blockActions.appendChild(menuButton("heading",mt("heading.level",{level}),"",()=>{block.data.size=level;applyText(block,blockText(block));renderBlocks();markDirty();hideMenus()}));blockActions.appendChild(separator());
  }
  if(block.type==="list"){
    [["list",mt("list.bulleted"),"bullet"],["numbered",mt("list.numbered"),"numbered"],["checklist",mt("list.tasks"),"checklist"]].forEach(([icon,label,kind])=>blockActions.appendChild(menuButton(icon,label,"",()=>{block.data.kind=kind;renderBlocks();markDirty();hideMenus()})));blockActions.appendChild(separator());
  }
  if(block.type==="table"){
    const rows=block.data.rows||(block.data.rows=[]);
    const width=Math.max(0,...rows.map(row=>row.reduce((sum,raw)=>sum+Math.max(1,Number(raw?.colspan)||1),0)));
    const rowAction=menuButton("add",mt("table.add_row"),`${rows.length}/${TABLE_MAX_ROWS}`,()=>{
      if(rows.length>=TABLE_MAX_ROWS){toast("وصلت للحد الأقصى: 26 صفاً لكل جدول.");return}
      if(width>activeTableColumnLimit){
        window.RichSubscriptionOffers?.show?.("tableColumns",{actual:width,limit:activeTableColumnLimit});
        return;
      }
      const cols=Math.max(1,...rows.map(r=>r.length));rows.push(Array(cols).fill(""));
      rebuildTableHtml(block);renderBlocks();markDirty();hideMenus()
    });
    // Keep the action tappable so hitting the cap explains why it cannot add.
    blockActions.appendChild(rowAction);
    const columnAction=menuButton("add",mt("table.add_column"),`${width}/${activeTableColumnLimit}`,()=>{
      if(width>=activeTableColumnLimit){
        if(activeTableColumnLimit<TABLE_MAX_COLUMNS){
          window.RichSubscriptionOffers?.show?.("tableColumns",{actual:width+1,limit:activeTableColumnLimit});
        }else toast("وصلت للحد الأقصى: 20 عموداً لكل جدول.");
        return;
      }
      if(rows.length>TABLE_MAX_ROWS)return;
      if(!rows.length)rows.push([]);
      rows.forEach(r=>r.push(""));
      rebuildTableHtml(block);renderBlocks();markDirty();hideMenus()
    });
    columnAction.disabled=rows.length>TABLE_MAX_ROWS;
    blockActions.appendChild(columnAction);
    blockActions.appendChild(menuButton("border",block.data.is_bordered===false?mt("table.show_borders"):mt("table.hide_borders"),"",()=>{block.data.is_bordered=block.data.is_bordered===false;rebuildTableHtml(block);renderBlocks();markDirty();hideMenus()}));
    blockActions.appendChild(menuButton("stripe",block.data.is_striped?mt("table.unstriped"):mt("table.striped"),"",()=>{block.data.is_striped=block.data.is_striped?null:true;rebuildTableHtml(block);renderBlocks();markDirty();hideMenus()}));
    blockActions.appendChild(menuButton("compact",block.data.is_compact?mt("table.uncompact"):mt("table.compact"),"",()=>{block.data.is_compact=block.data.is_compact?null:true;rebuildTableHtml(block);renderBlocks();markDirty();hideMenus()}));blockActions.appendChild(separator());
  }
  if(block.type==="anchor"&&redesignEnabled){
    const target=current.blocks.find(item=>item?.type!=="anchor"&&String(item.id)===String(block.data?.target_block_id||""));
    blockActions.appendChild(menuButton("link",mt("anchor.settings"),target?`${mt("anchor.target_label")}: ${info(target.type).label}`:mt("anchor.target_missing"),()=>{hideMenus();openAnchorSettings(block)}));
    blockActions.appendChild(separator());
  }
  const index=current.blocks.findIndex(x=>x.id===block.id);blockActions.appendChild(menuButton("up",mt("action.move_up"),"",()=>{moveBlock(block.id,-1);hideMenus()}));blockActions.lastChild.disabled=index===0;
  blockActions.appendChild(menuButton("down",mt("action.move_down"),"",()=>{moveBlock(block.id,1);hideMenus()}));blockActions.lastChild.disabled=index===current.blocks.length-1;
  blockActions.appendChild(separator());blockActions.appendChild(menuButton("delete",mt("action.delete_block"),"",()=>deleteBlock(block.id),"danger"));
  blockMenu.classList.remove("hidden");
}

function filteredBlocks(query="",types=null){const q=query.trim().toLocaleLowerCase();return BLOCKS.filter(item=>(!types||types.includes(item.type))&&(!q||`${item.type} ${item.label} ${item.desc} ${item.keys}`.toLocaleLowerCase().includes(q)))}
let activeBlockCategory="";
function renderBlockFilters(){
  const categories=[
    ["",mt("common.all")],
    ["text",mt("top.text")],
    ["list",mt("top.list")],
    ["table",mt("top.table")],
    ["media",mt("top.media")],
    ["math",mt("top.math")],
  ];
  blockCategoryFilters.innerHTML="";
  categories.forEach(([key,label])=>{
    const button=document.createElement("button");
    button.type="button";
    button.className="block-category-filter";
    button.textContent=label;
    button.setAttribute("aria-pressed",String(activeBlockCategory===key));
    button.addEventListener("click",()=>{
      activeBlockCategory=key;
      renderBlockFilters();
      renderSlashItems(blockSearch.value);
    });
    blockCategoryFilters.appendChild(button);
  });
}
function renderSlashItems(query="",types=null){
  slashItems.innerHTML="";
  const categoryTypes=activeBlockCategory?CATEGORIES[activeBlockCategory]:null;
  const items=filteredBlocks(query,types||categoryTypes);
  if(!items.length){const empty=document.createElement("div");empty.className="empty";empty.textContent=mt("editor.no_block_match");slashItems.appendChild(empty)}
  items.forEach((item,index)=>slashItems.appendChild(menuButton(item.icon,item.label,item.desc,()=>addBlock(item.type),index===0?"active":"")));slashMenu.classList.remove("hidden");
}
function openBlockCatalog(query="",types=null){
  blockMenu.classList.add("hidden");
  slashMenu.classList.remove("list-tool-menu");
  slashMenu.classList.remove("command-menu");
  slashQuery.textContent=query?`/${query}`:"/";
  activeBlockCategory=types?Object.entries(CATEGORIES).find(([,values])=>values===types)?.[0]||"": "";
  blockSearch.value=query;
  renderBlockFilters();
  renderSlashItems(query,types);
}
function openSlashMenu(query="",types=null){
  openBlockCatalog(query,types);
}

function closeSheets(){pagesPanel.classList.add("hidden");sendPanel.classList.add("hidden");sendIssuesPanel.classList.add("hidden");toolsPanel.classList.add("hidden");backdrop.classList.add("hidden")}
function showSheet(panel){closeSheets();backdrop.classList.remove("hidden");panel.classList.remove("hidden")}

function filterSavedPages(pages,query=""){
  const normalized=String(query||"").trim().toLocaleLowerCase();
  return (Array.isArray(pages)?pages:[]).filter(page=>
    !normalized||String(page?.title||"").toLocaleLowerCase().includes(normalized),
  );
}
function renderPagesList(pages){
  const list=Array.isArray(pages)?pages:[];
  const query=String(pagesSearch?.value||"").trim();
  const visible=filterSavedPages(list,query);
  pagesEl.innerHTML="";
  const emptyPages=$("emptyPages");
  emptyPages.textContent=list.length&&query?mt("pages.search_empty"):mt("pages.empty");
  emptyPages.classList.toggle("hidden",visible.length>0);
  pagesSearch?.classList.toggle("hidden",list.length===0);
  visible.forEach(page=>{
    const btn=document.createElement("button");
    btn.type="button";
    btn.className="sheet-item";
    btn.innerHTML=`<span class="sheet-item-main"><strong>${escapeHtml(page.title)}</strong><small>${escapeHtml(mt("pages.block_count",{count:Number(page.block_count||0)}))}</small></span><span class="sheet-next"></span>`;
    MiniAppIcons.mount(btn.querySelector(".sheet-next"),"next");
    btn.onclick=()=>openPage(page.page_id);
    pagesEl.appendChild(btn);
  });
}
async function loadPages(){
  showSheet(pagesPanel);
  const cachedList=pagesSnapshot();
  if(cachedList)renderPagesList(cachedList);
  else pagesEl.innerHTML=`<div class="empty">${escapeHtml(mt("common.loading"))}</div>`;
  try{
    const refresh=async()=>{
      const data=await api("/miniapp/api/pages");
      renderPagesList(setPagesSnapshot(data.pages));
    };
    if(cachedList)await refresh();
    else await withWait(refresh,"جاري تجهيز صفحاتك");
  }catch(error){
    if(!cachedList)pagesEl.innerHTML=`<div class="empty">${escapeHtml(window.MiniAppI18n?.withSupportContact?.(error.message,true)||error.message)}</div>`;
    else toast(error.message,1900,true);
  }
}
function applyOpenedPage(page,pageId){
  clearOfflineDraft();
  selectedTableCell=null;activeTablePanId=null;syncTableHeaderPan();
  current=copySessionValue(page);
  current.blocks=(current.blocks||[]).sort((a,b)=>(a.position||0)-(b.position||0));
  pageTitle.value=current.title||pageId;
  pageTitle.disabled=Boolean(current.legacy_read_only);
  slashInput.disabled=Boolean(current.legacy_read_only);
  selectedBlockId=null;insertIndex=null;dirty=false;history=[];future=[];
  mutationVersion+=1;
  slashInput.value="";autoGrow(slashInput);
  renderBlocks();updateSaveState(current.legacy_read_only?legacyPageNotice():mt("save.saved"));pushHistory();closeSheets();
}
function hasUnsavedEditorWork(){
  return Boolean(
    dirty
    ||String(slashInput?.value||"").trim()
    ||(current&&!current.page_id&&hasSavablePageContent()),
  );
}
function confirmUnsavedNavigation(){
  const dialog=$("unsavedChangesDialog");
  if(typeof dialog?.showModal!=="function"){
    if(typeof tg?.showPopup==="function"){
      return new Promise(resolve=>tg.showPopup({
        message:mt("pages.unsaved_changes_message"),
        buttons:[
          {id:"save",type:"default",text:mt("common.save")},
          {id:"discard",type:"destructive",text:mt("pages.discard_changes")},
          {type:"cancel"},
        ],
      },id=>resolve(id==="save"||id==="discard"?id:"cancel")));
    }
    return Promise.resolve(window.confirm(mt("pages.discard_unsaved_confirm"))?"discard":"cancel");
  }
  dialog.returnValue="";
  return new Promise(resolve=>{
    dialog.addEventListener("close",()=>resolve(
      ["save","discard"].includes(dialog.returnValue)?dialog.returnValue:"cancel",
    ),{once:true});
    dialog.showModal();
  });
}
async function resolveUnsavedNavigationChoice(){
  if(!hasUnsavedEditorWork())return "continue";
  const choice=await confirmUnsavedNavigation();
  if(choice!=="save")return choice;
  commitPendingComposerText();
  if(current&&!current.page_id&&!dirty&&hasSavablePageContent())markDirty();
  await flushSave();
  return "save";
}
function discardCurrentSessionForPageOpen(){
  clearOfflineDraft();
  selectedTableCell=null;activeTablePanId=null;syncTableHeaderPan();
  clearTimeout(historyTimer);
  historyTimer=null;
  dirty=false;
  history=[];
  future=[];
  selectedBlockId=null;
  insertIndex=null;
  slashInput.value="";
  autoGrow(slashInput);
  try{window.RichMiniAppResume?.clear?.()}catch(_){}
  current=null;
  pageTitle.value=mt("editor.untitled");
  pageTitle.disabled=false;slashInput.disabled=false;
  renderBlocks();
  syncHistory();
  updateSaveState(mt("editor.unsaved"));
  closeSheets();
}
async function openPage(pageId){
  const id=String(pageId||"").trim();
  if(!id)return false;
  if(pageOpenRunning)return false;
  const stamp=Date.now();
  if(stamp-lastPageOpenAt<PAGE_OPEN_COOLDOWN_MS){
    toast(mt("pages.open_too_fast"));
    return false;
  }

  pageOpenRunning=true;
  const perfStarted=performance.now();
  try{
    const navigationChoice=await resolveUnsavedNavigationChoice();
    if(navigationChoice==="cancel")return false;

    lastPageOpenAt=Date.now();
    const local=cachedPage(id);
    if(local){
      if(navigationChoice==="discard")discardCurrentSessionForPageOpen();
      applyOpenedPage(local,id);
      recordPerf("page_open_cache",performance.now()-perfStarted);
      return true;
    }
    await withWait(async()=>{
      const data=await api(`/miniapp/api/pages/${encodeURIComponent(id)}`);
      cacheSavedPage(data.page);
      if(navigationChoice==="discard")discardCurrentSessionForPageOpen();
      applyOpenedPage(data.page,id);
    },"جاري تحميل الصفحة");
    recordPerf("page_open_network",performance.now()-perfStarted);
    return true;
  }catch(error){
    recordPerf("page_open_failed",performance.now()-perfStarted);
    toast(error.status===429?mt("pages.open_too_fast"):error.message,1900,true);
    return false;
  }finally{
    pageOpenRunning=false;
  }
}
async function startNewPage(){
  if(pageOpenRunning)return false;
  pageOpenRunning=true;
  try{
    const navigationChoice=await resolveUnsavedNavigationChoice();
    if(navigationChoice==="cancel")return false;
    if(navigationChoice==="discard")discardCurrentSessionForPageOpen();
    newDraft();
    return true;
  }catch(error){
    toast(error.message,1900,true);
    return false;
  }finally{
    pageOpenRunning=false;
  }
}

function commitPendingComposerText(){
  if(!current||!slashInput)return false;
  const raw=String(slashInput.value||"");
  if(!raw.trim()||raw.trimStart().startsWith("/"))return false;
  const block=defaultBlock("paragraph");
  applyText(block,raw);
  const index=Number.isInteger(insertIndex)?Math.max(0,Math.min(insertIndex,current.blocks.length)):current.blocks.length;
  current.blocks.splice(index,0,block);
  normalizePositions();
  selectedBlockId=block.id;
  insertIndex=index+1;
  slashInput.value="";
  autoGrow(slashInput);
  renderBlocks();
  markDirty();
  pushHistory();
  return true;
}

function publishErrorMessage(error){
  const code=String(error?.code||"").toUpperCase();
  const detail=String(error?.message||"");
  const retryMatch=detail.match(/retry after\s+(\d+)/i);
  const seconds=retryMatch?Math.max(1,Number(retryMatch[1])||1):null;

  if(code==="EMPTY_PAGE")return mt("send.add_content");
  if(code==="PAGE_NOT_FOUND")return mt("send.error_page_not_found");
  if(code==="PUBLISH_TOPIC_NOT_SET")return "هذه المجموعة مفعّل بيها المواضيع، لكن ماكو موضوع محدد للنشر. خلي أحد المسؤولين يرسل /default داخل الموضوع المطلوب.";
  if(code==="PUBLISH_TOPIC_CLOSED")return "تعذر النشر: الموضوع الافتراضي مغلق. افتحه أو عيّن موضوع ثاني باستخدام /default.";
  if(code==="PUBLISH_TOPIC_DELETED"||code==="PUBLISH_THREAD_INVALID")return "تعذر النشر: الموضوع الافتراضي محذوف أو غير متاح. عيّن موضوعاً جديداً باستخدام /default.";
  if(code==="PUBLISH_CHAT_UNAVAILABLE")return mt("send.error_chat_unavailable");
  if(code==="PUBLISH_CHAT_MIGRATED")return mt("send.error_chat_migrated");
  if(code==="PUBLISH_RIGHTS_MISSING"||code==="PUBLISH_FORBIDDEN")return mt("send.error_rights_missing");
  if(code==="PUBLISH_PRIVATE_UNAVAILABLE")return mt("send.error_private_unavailable");
  if(code==="PUBLISH_BOT_BLOCKED")return mt("send.error_bot_blocked");
  if(code==="PUBLISH_RATE_LIMITED")return mt("send.error_rate_limited",{seconds:seconds||mt("common.shortly")});
  if(code==="PUBLISH_CONTENT_TOO_LARGE")return mt("send.error_content_too_large");
  if(code==="PUBLISH_MEDIA_INVALID")return mt("send.error_media_invalid");
  if(code==="PUBLISH_BUTTON_INVALID")return mt("send.error_button_invalid");
  if(code==="PUBLISH_CONTENT_INVALID")return mt("send.error_content_invalid");
  if(code==="BRIDGE_TIMEOUT"||code==="BRIDGE_EXPIRED")return mt("send.error_bridge_retry");
  if(code==="RATE_LIMITED")return mt("send.error_bridge_busy");
  if(code==="PUBLISH_CONTENT_INVALID"&&publishIssues.length)return mt("send.issues_hint");
  return mt("send.error_generic");
}

function destinationShouldDisappear(error){
  const code=String(error?.code||"").toUpperCase();
  return /^(PUBLISH_CHAT_UNAVAILABLE|PUBLISH_CHAT_MIGRATED|PUBLISH_RIGHTS_MISSING|PUBLISH_FORBIDDEN)$/.test(code);
}

const sendIssuesBtn=$("sendIssuesBtn");
const sendIssuesPanel=$("sendIssuesPanel");
let publishIssues=[];
function issueLabel(issue){
  const top=current?.blocks?.[issue.index];
  const kind=top?.type||issue.kind||"block";
  const label=BLOCKS.find(item=>item.type===kind)?.label||kind;
  return mt("send.issues_block",{index:issue.index+1,name:label})
    +(issue.path.length>1?mt("send.issues_nested",{path:issue.path.slice(1).join(" › ")}):"");
}
function updatePublishValidity(){
  publishIssues=window.RichPublishValidation?.checkPage
    ?window.RichPublishValidation.checkPage({blocks:current?.blocks||[]})
    :[{code:"validation_unavailable",kind:"page",index:-1,path:[]}];
  const blocked=publishIssues.length>0;
  const send=$("sendBtn");
  // Keep the primary action visible but disabled until the inline issue summary
  // is clear; openSendPanel() still rechecks before requesting destinations.
  send.disabled=blocked;
  send.classList.toggle("has-publish-issues",blocked);
  send.setAttribute("aria-disabled",String(blocked));
  send.setAttribute("aria-label",blocked
    ?mt("send.issues_button",{count:publishIssues.length})
    :mt("editor.send"));
  sendIssuesBtn.classList.toggle("hidden",!blocked);
  $("sendIssuesCount").textContent=blocked?mt("send.issues_button",{count:publishIssues.length}):"";
  sendIssuesBtn.setAttribute?.("aria-label",blocked
    ?mt("send.issues_button",{count:publishIssues.length})
    :"");
  sendIssuesBtn.title=blocked
    ?publishIssues.map(issue=>issueLabel(issue)+": "+mt("send.problem."+issue.code)).join("\n")
    :"";
  send.title=blocked?publishIssues.map(issue=>issueLabel(issue)+": "+mt("send.problem."+issue.code)).join("\n"):mt("editor.send");
  const grouped=new Map();
  publishIssues.forEach(issue=>{
    if(issue.index<0)return;
    const previous=grouped.get(issue.index)||[];
    previous.push(issue);
    grouped.set(issue.index,previous);
  });
  blocksEl.querySelectorAll(":scope > .block").forEach((el,i)=>{
    const issues=grouped.get(i)||[];
    el.classList.toggle("has-publish-error",issues.length>0);
    el.querySelectorAll(".block-publish-error").forEach(child=>child.remove());
    if(issues.length){
      const hint=document.createElement("div");
      hint.className="block-publish-error";
      hint.textContent=issues.map(issue=>mt("send.problem."+issue.code)).join(" · ");
      el.appendChild(hint);
    }
  });
}
function openPublishIssues(){
  updatePublishValidity();
  if(!publishIssues.length)return;
  $("sendIssuesTitle").textContent=mt("send.issues_title");
  $("sendIssuesHint").textContent=mt("send.issues_hint");
  const list=$("sendIssuesList");
  list.innerHTML="";
  for(const issue of publishIssues){
    const btn=document.createElement("button");
    btn.type="button";
    btn.className="send-issue";
    const title=document.createElement("strong");
    title.textContent=issue.index<0?mt("send.issues_title"):issueLabel(issue);
    const description=document.createElement("small");
    description.textContent=mt("send.problem."+issue.code);
    btn.append(title,description);
    btn.addEventListener("click",()=>{
      closeSheets();
      if(issue.topId)selectBlock(issue.topId);
      const target=blocksEl.querySelectorAll(":scope > .block")[issue.index];
      target?.scrollIntoView({block:"center",behavior:"smooth"});
    });
    list.appendChild(btn);
  }
  showSheet(sendIssuesPanel);
}

async function openSendPanel(){
  commitPendingComposerText();
  updatePublishValidity();
  if(publishIssues.length){openPublishIssues();return}
  try{showSheet(sendPanel);destinationsEl.innerHTML=`<div class="empty">${escapeHtml(mt("send.loading_destinations"))}</div>`;const data=await api("/miniapp/api/destinations");destinationsEl.innerHTML="";data.destinations.forEach(dest=>{const btn=document.createElement("button");btn.type="button";btn.className="sheet-item";const icon=dest.kind==="private"?"user":dest.type==="channel"?"channel":"group";btn.innerHTML=`<span class="destination-icon"></span><span class="sheet-item-main"><strong>${escapeHtml(dest.title)}</strong><small>${dest.kind==="private"?escapeHtml(mt("send.private")):escapeHtml(dest.type)}</small></span><span>${escapeHtml(mt("send.action"))}</span>`;MiniAppIcons.mount(btn.querySelector(".destination-icon"),icon);btn.onclick=()=>sendTo(dest,btn);destinationsEl.appendChild(btn)})}catch(error){toast(mt("send.preparing_failed",{error:error.message}),1900,true)}
}
async function sendTo(dest,button){
  if(current?.legacy_read_only&&dirty){toast(legacyPageNotice(),3500);return}
  if(publishRunning){toast(mt("send.already_sending"));return}
  publishRunning=true;
  const perfStarted=performance.now();
  const old=button.innerHTML;
  document.querySelectorAll("#destinations .sheet-item").forEach(item=>{item.disabled=true});
  button.textContent=mt("send.sending");
  try{
    updatePublishValidity();
    if(publishIssues.length){const error=new Error(mt("send.issues_title"));error.code="PUBLISH_CONTENT_INVALID";openPublishIssues();throw error}
    const body={kind:dest.kind};
    if(dest.kind==="chat")body.chat_id=dest.chat_id;
    if(dirty||!current.page_id){
      normalizePositions();
      Object.assign(body,{
        title:pageTitle.value||mt("editor.untitled"),
        blocks:current.blocks,
        buttons:current.buttons||[],
        buttons_per_row:current.buttons_per_row||1,
        buttons_align:current.buttons_align||"center",
      });
    }else{
      body.page_id=current.page_id;
    }
    await withWait(
      ()=>api("/miniapp/api/send",{method:"POST",body:JSON.stringify(body)}),
      "جاري نشر الصفحة",
    );
    window.RichEditorPolish?.haptic?.("notificationOccurred","success");
    recordPerf("publish",performance.now()-perfStarted);
    closeSheets();
    toast(mt("send.sent_to",{title:dest.title}));
  }catch(error){
    recordPerf("publish_failed",performance.now()-perfStarted);
    const message=publishErrorMessage(error);
    if(dest.kind==="chat"&&destinationShouldDisappear(error)){
      button.remove();
      if(!destinationsEl.querySelector(".sheet-item"))closeSheets();
    }else{
      button.innerHTML=old;
    }
    toast(message,4300);
  }finally{
    publishRunning=false;
    document.querySelectorAll("#destinations .sheet-item").forEach(item=>{item.disabled=false});
  }
}

pageTitle.addEventListener("input",()=>{if(!current)return;current.title=pageTitle.value;markDirty()});
undoBtn.onclick=undo;redoBtn.onclick=redo;
$("pagesBtn").onclick=()=>{hideMenus();loadPages()};
$("newPageBtn").onclick=startNewPage;
savePageBtn.onclick=async()=>{
  if(!dirty)return;
  if(!hasSavablePageContent()){toast(mt("send.add_content"));return}
  try{await flushSave()}catch(error){toast(error.message,1900,true)}
};
$("sendBtn").onclick=openSendPanel;
sendIssuesBtn.onclick=openPublishIssues;
function openBlockCatalogFromPlus(){
  closeSheets();
  hideMenus();
  openBlockCatalog("");
  slashMenu.classList.remove("hidden");
  window.RichEditorPolish?.haptic?.("impactOccurred","light");
}
$("addToolsBtn").onclick=openBlockCatalogFromPlus;
window.addEventListener("rich-editor-open-tools",()=>showSheet(toolsPanel));
backdrop.onclick=closeSheets;
$("startWritingBtn").onclick=()=>addBlock("paragraph");
$("startPhotoBtn").onclick=()=>addBlock("photo");
$("allBlocksBtn").onclick=()=>openBlockCatalog("");
$("boldToolBtn").onclick=()=>window.RichInlineTextTools?.applyFormat?.("bold");
function linkChoiceMenuPosition(anchor,bounds,width,height,margin=8,gap=6){
  const maxWidth=Math.max(0,bounds.right-bounds.left-margin*2);
  const menuWidth=Math.min(width,maxWidth);
  const maxHeight=Math.max(0,bounds.bottom-bounds.top-margin*2);
  const menuHeight=Math.min(height,maxHeight);
  const left=Math.max(bounds.left+margin,Math.min(anchor.right-menuWidth,bounds.right-menuWidth-margin));
  const below=anchor.bottom+gap;
  const above=anchor.top-menuHeight-gap;
  const top=below+menuHeight<=bounds.bottom-margin
    ?below
    :Math.max(bounds.top+margin,Math.min(above,bounds.bottom-menuHeight-margin));
  return {left,top,width:menuWidth,maxHeight};
}
$("linkToolBtn").onclick=()=>{
  const existing=document.getElementById("linkChoiceMenu");
  if(existing){existing.remove();return}
  const anchor=$("linkToolBtn");
  const menu=document.createElement("aside");
  menu.id="linkChoiceMenu";
  menu.className="popup-menu link-choice-menu";
  const textRow=document.createElement("button");
  textRow.type="button";
  textRow.className="link-choice-row";
  const textIcon=document.createElement("span");
  textIcon.className="link-choice-icon";
  MiniAppIcons.mount(textIcon,"link");
  const textLabel=document.createElement("strong");
  textLabel.textContent=mt("inline.add_link");
  textRow.append(textIcon,textLabel);
  textRow.onclick=()=>{
    menu.remove();
    window.RichInlineTextTools?.openLinkEditor?.();
  };
  const buttonRow=document.createElement("button");
  buttonRow.type="button";
  buttonRow.className="link-choice-row";
  const buttonIcon=document.createElement("span");
  buttonIcon.className="link-choice-icon";
  MiniAppIcons.mount(buttonIcon,"button");
  const buttonLabel=document.createElement("strong");
  buttonLabel.textContent=mt("button.rich");
  buttonRow.append(buttonIcon,buttonLabel);
  buttonRow.onclick=()=>{
    menu.remove();
    if(window.RichButtonEditor?.create)window.RichButtonEditor.create("url");
  };
  menu.append(textRow,buttonRow);
  document.body.appendChild(menu);
  const viewport=window.visualViewport;
  const bounds={
    left:viewport?.offsetLeft||0,
    top:viewport?.offsetTop||0,
    right:(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth),
    bottom:(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight),
  };
  menu.style.visibility="hidden";
  menu.style.left=(bounds.left+8)+"px";
  menu.style.top=(bounds.top+8)+"px";
  menu.style.setProperty("width",Math.max(0,Math.min(168,bounds.right-bounds.left-16))+"px","important");
  menu.style.maxHeight=Math.max(0,bounds.bottom-bounds.top-16)+"px";
  const position=linkChoiceMenuPosition(anchor.getBoundingClientRect(),bounds,menu.offsetWidth,menu.offsetHeight);
  menu.style.setProperty("width",position.width+"px","important");
  menu.style.maxHeight=position.maxHeight+"px";
  menu.style.left=position.left+"px";
  menu.style.top=position.top+"px";
  menu.style.bottom="auto";
  menu.style.visibility="visible";
  setTimeout(()=>{
    const close=event=>{if(!menu.contains(event.target)&&event.target!==anchor)menu.remove()};
    document.addEventListener("pointerdown",close,{once:true});
  },0);
};
$("alignmentToolBtn").onclick=()=>{
  editorContentDirection=editorContentDirection==="ltr"?"rtl":"ltr";
  document.querySelectorAll(".canvas,.block,.slash-wrap").forEach(el=>{el.dir=editorContentDirection});
  markDirty();
};
$("moreBtn").onclick=()=>{
  blockActions.innerHTML="";
  blockMenu.classList.add("header-actions-menu");
  blockMenuTitle.textContent=mt("top.more");
  const multiSelect=menuButton("multi",mt("multi.select_blocks"),"",()=>{
    hideMenus();
    window.RichEditorFeatures?.multiSelect?.();
  });
  multiSelect.classList.toggle("active",Boolean(window.RichEditorFeatures?.isMultiSelect?.()));
  blockActions.appendChild(multiSelect);
  blockActions.appendChild(menuButton("collage",mt("editor.text_tools"),"",()=>{
    hideMenus();
    window.dispatchEvent(new CustomEvent("rich-editor-open-tools"));
  }));
  blockActions.appendChild(menuButton("add",mt("page.new"),"",()=>{hideMenus();if(dirty){toast(mt("editor.unsaved"));return}newDraft()}));
  [ $("pagesBtn"), $("deleteSelectedBtn"), $("alignmentToolBtn") ].forEach(button=>{
    button.classList.add("header-menu-action");
    blockActions.appendChild(button);
  });
  blockMenu.classList.remove("hidden");
};

blockSearch.addEventListener("input",()=>renderSlashItems(blockSearch.value));
pagesSearch.addEventListener("input",()=>renderPagesList(pagesSnapshot()||[]));

slashInput.addEventListener("focus",()=>{insertIndex=Number.isInteger(insertIndex)?insertIndex:current.blocks.length});
slashInput.addEventListener("input",()=>{autoGrow(slashInput);scheduleOfflineDraft();const value=slashInput.value;if(value.startsWith("/")){openSlashMenu(value.slice(1))}else slashMenu.classList.add("hidden")});
slashInput.addEventListener("keydown",event=>{
  if(event.key==="Escape"){hideMenus();return}
  if(event.key==="Enter"&&!event.shiftKey){
    const value=slashInput.value.trim();if(!value)return;
    event.preventDefault();
    if(value.startsWith("/")){const first=filteredBlocks(value.slice(1))[0];if(first)addBlock(first.type);return}
    addBlock("paragraph",insertIndex,value);
  }
});

document.addEventListener("click",event=>{if(!slashMenu.contains(event.target)&&event.target!==slashInput&&!event.target.closest(".composer-toolbar"))slashMenu.classList.add("hidden");if(!blockMenu.contains(event.target)&&!event.target.closest(".mini-btn")&&event.target!==$("moreBtn"))blockMenu.classList.add("hidden")});

function syncEditorFocusState(){
  const active=document.activeElement;
  const editing=Boolean(active?.closest?.("#editorView")&&active.matches?.("input,textarea,select,[contenteditable='true']"));
  document.documentElement.classList.toggle("editor-input-focused",editing);
}
document.addEventListener("focusin",syncEditorFocusState,true);
document.addEventListener("focusout",()=>requestAnimationFrame(syncEditorFocusState),true);

async function boot(){
  waitOverlay?.setMessage(mt("common.verifying"),"جاري تجهيز المحرر");
  if(!tg?.initData){
    updateSaveState(mt("save.open_in_telegram"));
    slashInput.disabled=true;
    waitOverlay?.setMessage("افتح التطبيق من تليكرام","هذا المحرر يعمل فقط من داخل تليكرام.");
    return;
  }

  try{
    const meData=await api("/miniapp/api/me");
    currentUserId=Number(meData?.user?.id||0);
    const trustedDeveloper=meData?.is_developer===true;
    redesignEnabled=true;
    document.documentElement.classList.toggle("miniapp-redesign",redesignEnabled);
    activeTableColumnLimit=Math.min(TABLE_MAX_COLUMNS,Math.max(1,Number(meData?.limits?.table_columns)||8));
    window.RichMiniAppAccess={
      userId:currentUserId,
      isDeveloper:trustedDeveloper,
      redesignEnabled,
      plan:typeof meData?.plan==="string"?meData.plan:null,
      limits:meData?.limits&&typeof meData.limits==="object"?{
        text:meData.limits.text??null,
        emojiPacks:meData.limits.emoji_packs??null,
        savedPages:meData.limits.saved_pages??null,
        blocks:meData.limits.blocks??null,
        nestingDepth:meData.limits.nesting_depth??null,
        mediaAttachments:meData.limits.media_attachments??null,
        tableColumns:meData.limits.table_columns??null,
        tableRows:meData.limits.table_rows??null,
      }:null,
      customEmojiPackLimit:meData?.limits?.custom_emoji_packs==null?null:Math.max(0,Number(meData.limits.custom_emoji_packs)||0),
      customEmojiPacks:Array.isArray(meData?.custom_emoji_packs)?meData.custom_emoji_packs.map(name=>String(name||"")).filter(Boolean):[],
      customEmojiPackCount:Math.max(0,Number(meData?.custom_emoji_pack_count||0)),
    };
    updateSaveState(saveState.textContent);
    window.dispatchEvent(new CustomEvent("rich-miniapp-access",{detail:window.RichMiniAppAccess}));
  }catch(error){
    updateSaveState(mt("save.unauthorized"));
    slashInput.disabled=true;
    waitOverlay?.setMessage("تعذر التحقق من الجلسة","أعد فتح التطبيق من تليكرام.");
    toast(error.message,1900,true);
    return;
  }

  try{
    waitOverlay?.setMessage(mt("common.verifying"),mt("pages.title"));
    const pageData=await api("/miniapp/api/pages");
    window.RichMiniAppAccess.Golden_ticket=pageData?.Golden_ticket===true;
    window.RichMiniAppAccess.goldenGift=pageData?.golden_gift||null;
    if(pageData?.Golden_ticket===true) {
      window.RichMiniAppAccess.customEmojiPackLimit=50;
      activeTableColumnLimit=20;
      toast("🎟 القسيمة الذهبية مفعّلة حتى "+new Date(Number(pageData.golden_gift.expires_at)*1000).toLocaleString());
      const giftExpires=Number(pageData.golden_gift.expires_at)*1000;
      const expireGift=()=>{
        if(Date.now()<giftExpires) return setTimeout(expireGift,Math.min(2147483647,giftExpires-Date.now()));
        window.RichMiniAppAccess.Golden_ticket=false;
        if(!window.RichMiniAppAccess.isDeveloper) window.RichMiniAppAccess.customEmojiPackLimit=2;
        if(!window.RichMiniAppAccess.isDeveloper) activeTableColumnLimit=8;
        window.dispatchEvent(new CustomEvent("rich-miniapp-access",{detail:window.RichMiniAppAccess}));
      };
      expireGift();
    }
    window.dispatchEvent(new CustomEvent("rich-miniapp-access",{detail:window.RichMiniAppAccess}));
    if(pageData?.golden_gift?.available) toast("🎁 عندك قسيمة ذهبية! افتح إشعار الهدية في البوت لتفعيلها بأي وقت؛ مدتها ٣٠ يوماً من أول تفعيل.");
    const pages=Array.isArray(pageData?.pages)?pageData.pages:[];
    setPagesSnapshot(pages);

    const resumeTarget=String(window.RichMiniAppResume?.initialPage||"");
    const draftToken=miniAppDraftToken();
    if(draftToken){
      const imported=await api(`/miniapp/api/drafts/${encodeURIComponent(draftToken)}`);
      openImportedMiniAppDraft(imported?.draft);
      try{history.replaceState(null,"",location.pathname)}catch(_){}
    }else{
      const restored=await restoreOfflineDraft(pages);
      if(!restored&&!resumeTarget&&!current)newDraft({preserveOffline:true});
    }
    recordPerf("boot",performance.now()-APP_BOOT_STARTED);
    flushPerf();
    waitOverlay?.hide();
  }catch(error){
    updateSaveState(mt("save.failed"));
    slashInput.disabled=true;
    waitOverlay?.setError?.("صار حادث","حاول فدشوية");
    toast(error.message,1900,true);
  }
}
window.addEventListener("pagehide",()=>{persistOfflineDraftNow();flushPerf({keepalive:true})});
window.addEventListener("beforeunload",persistOfflineDraftNow);
window.addEventListener("online",()=>{
  flushPerf();
  if(dirty)updateSaveState(current?.page_id?mt("editor.unsaved"):mt("save.new_draft"));
});
boot();
