// Beta 0.2 live-preview layer: the rendered block is also the editor.
function liveEditable(block, className, placeholder, initialText = blockText(block)) {
  const el = document.createElement("div");
  el.className = `live-editor ${className}`;
  el.contentEditable = "true";
  el.spellcheck = true;
  el.dataset.placeholder = placeholder || info(block.type).label;
  el.textContent = initialText;
  el.addEventListener("focus", () => selectBlock(block.id));
  el.addEventListener("input", () => {
    applyText(block, el.innerText.replace(/\r/g, ""));
    markDirty();
  });
  return el;
}

function quoteWithCredit(block, className, quotePlaceholder) {
  const wrap = document.createElement("div");
  wrap.className = "live-quote-wrap";
  const media = window.RichMiniAppQuoteMedia?.(block) || [];
  if (media.length) {
    const mediaWrap = document.createElement("div");
    mediaWrap.className = "live-quote-media";
    media.forEach(child => {
      const preview = window.RichMiniAppStoredMediaPreview?.(child);
      if (preview) mediaWrap.appendChild(preview);
    });
    if (mediaWrap.childElementCount) wrap.appendChild(mediaWrap);
  }
  const data = block.data || {};
  const safeQuoteHtml = window.RichInlineTextTools?.sanitizeInlineHtml?.(data.quote_html || "");
  const quoteTemplate = document.createElement("template");
  quoteTemplate.innerHTML = safeQuoteHtml || "";
  const quoteText = blockText(block) || quoteTemplate.content.textContent || "";
  wrap.appendChild(liveEditable(block, className, quotePlaceholder, quoteText));

  const credit = document.createElement("div");
  credit.className = "live-editor live-credit";
  credit.contentEditable = "true";
  credit.spellcheck = true;
  credit.dataset.placeholder = mt("editor.add_author");
  credit.textContent = block.data?.credit_text || "";
  credit.addEventListener("focus", () => selectBlock(block.id));
  credit.addEventListener("input", () => {
    const d = block.data || (block.data = {});
    d.credit_text = credit.innerText.replace(/\r/g, "");
    d.credit_html = escapeHtml(d.credit_text);
    markDirty();
  });
  wrap.appendChild(credit);
  return wrap;
}

textEditor = function(block) {
  if (block.type === "heading") {
    const level = Math.max(1, Math.min(6, Number(block.data?.size || 2)));
    return liveEditable(block, `live-heading-${level}`, mt("heading.level",{level}));
  }
  if (block.type === "footer") return liveEditable(block, "live-footer", mt("block.footer"));
  if (block.type === "preformatted") return liveEditable(block, "live-pre", mt("editor.write_code"));
  if (block.type === "blockquote") return quoteWithCredit(block, "live-quote", mt("editor.write_quote"));
  if (block.type === "pullquote") return quoteWithCredit(block, "live-quote live-pullquote", mt("editor.write_pullquote"));
  return liveEditable(block, "live-paragraph", info(block.type).label);
};

detailsEditor = function(block) {
  const d = block.data || (block.data = {});
  const details = document.createElement("details");
  details.className = "telegram-details";
  details.open = true;

  const summary = document.createElement("summary");
  const input = document.createElement("input");
  input.className = "details-summary-live";
  input.value = stripHtml(d.summary_html) || d.summary_text || mt("details.title");
  input.placeholder = mt("details.title_placeholder");
  input.addEventListener("click", event => event.stopPropagation());
  input.addEventListener("focus", () => selectBlock(block.id));
  input.addEventListener("input", () => {
    const value = input.value || mt("details.title");
    d.summary_text = value;
    d.summary_html = escapeHtml(value);
    markDirty();
  });
  summary.appendChild(input);

  const body = document.createElement("div");
  body.className = "details-body";
  const count = (d.children || []).length;
  body.textContent = count ? mt("details.inside_count",{count}) : mt("details.empty");
  details.append(summary, body);
  return details;
};

listEditor = function(block) {
  const d = block.data || (block.data = {});
  const kind = d.kind || "bullet";
  const list = document.createElement(kind === "numbered" ? "ol" : "ul");
  list.className = `telegram-list${kind === "checklist" ? " telegram-checklist" : ""}`;
  const values = (Array.isArray(d.items) && d.items.length ? d.items : [{text:""}])
    .map(item => typeof item === "object" ? (item.text || "") : String(item));

  function sync() {
    const editors = Array.from(list.querySelectorAll("[contenteditable]"));
    const checkboxes = Array.from(list.querySelectorAll(".checklist-toggle"));
    editors.forEach(editor => window.RichCustomEmojiCode?.convertEditor?.(editor));
    const entries = editors.map(editor => {
      const clone = editor.cloneNode(true);
      return {
        text:String(clone.textContent || "").replace(/\r/g, ""),
        html:String(clone.innerHTML || ""),
      };
    });
    const lines = entries.map(entry => entry.text);
    d.items = entries.map(({text, html}, index) => kind === "checklist"
      ? {text, html, has_checkbox:true, is_checked:Boolean(checkboxes[index]?.checked)}
      : kind === "numbered"
        ? {text, html, value:index + 1, type:"1"}
        : {text, html});
    list.querySelectorAll("li").forEach((li, index) => {
      if (kind === "checklist") li.classList.toggle("is-checked", Boolean(checkboxes[index]?.checked));
    });
    d.text = lines.join("\n");
    const tag = kind === "numbered" ? "ol" : "ul";
    d.html = `<${tag}>${entries.map(entry => `<li>${sanitizeTableCellHtml(entry.html, entry.text)}</li>`).join("")}</${tag}>`;
    markDirty();
  }

  function makeListItem(value, item = {}) {
    const li = document.createElement("li");
    if (kind === "checklist") {
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "checklist-toggle";
      checkbox.checked = Boolean(item?.is_checked);
      checkbox.setAttribute("aria-label", String(value || mt("list.task")));
      checkbox.addEventListener("change", sync);
      li.classList.toggle("is-checked", checkbox.checked);
      li.appendChild(checkbox);
    }
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.className = "rich-inline-editor";
    editor.dataset.placeholder = mt("list.item");
    editor.innerHTML = sanitizeTableCellHtml(item?.html, value);
    editor.addEventListener("focus", () => selectBlock(block.id));
    editor.addEventListener("input", sync);
    editor.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        const next = makeListItem("", {is_checked:false});
        li.after(next);
        next.querySelector("[contenteditable]")?.focus();
        sync();
      }
    });
    li.appendChild(editor);
    requestAnimationFrame(() => {
      if (editor.isConnected) window.RichCustomEmojiCode?.convertEditor?.(editor);
    });
    return li;
  }

  values.forEach((value, index) => list.appendChild(makeListItem(value, d.items?.[index])));
  return list;
};

function sanitizeTableCellHtml(rawHtml, fallbackText = "") {
  const source = String(rawHtml || "");
  if (!source) return escapeHtml(String(fallbackText || ""));
  const template = document.createElement("template");
  template.innerHTML = source;
  const allowed = new Set(["B","STRONG","I","EM","U","INS","S","STRIKE","DEL","TG-SPOILER","CODE","MARK","SUB","SUP","A","TG-EMOJI"]);

  const cleanNode = node => {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue || "");
    if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
    if (node.tagName === "BR") return document.createTextNode(" ");
    if (!allowed.has(node.tagName)) {
      const fragment = document.createDocumentFragment();
      Array.from(node.childNodes).forEach(child => fragment.appendChild(cleanNode(child)));
      return fragment;
    }

    const clean = document.createElement(node.tagName.toLowerCase());
    if (node.tagName === "A") {
      const href = String(node.getAttribute("href") || "");
      if (/^(https?:|tg:|mailto:|tel:|#)/i.test(href)) clean.setAttribute("href", href);
    }
    if (node.tagName === "TG-EMOJI") {
      const emojiId = String(node.getAttribute("emoji-id") || "");
      if (/^[1-9][0-9]{0,19}$/.test(emojiId)) clean.setAttribute("emoji-id", emojiId);
    }
    Array.from(node.childNodes).forEach(child => clean.appendChild(cleanNode(child)));
    return clean;
  };

  const output = document.createElement("div");
  Array.from(template.content.childNodes).forEach(child => output.appendChild(cleanNode(child)));
  return output.innerHTML;
}

function insertPlainTextAtSelection(editor, text) {
  const selection = window.getSelection();
  let range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (!range || !editor.contains(range.commonAncestorContainer)) {
    range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
  }
  range.deleteContents();
  const node = document.createTextNode(String(text || ""));
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  try {
    editor.dispatchEvent(new InputEvent("input", {bubbles:true, inputType:"insertText", data:String(text || "")}));
  } catch (_) {
    editor.dispatchEvent(new Event("input", {bubbles:true}));
  }
}

function createRichTableCellEditor(cell, placeholder, {onFocus,onPointerDown,onInput} = {}) {
  const editor = document.createElement("div");
  editor.className = "rich-table-cell-editor rich-inline-editor";
  editor.contentEditable = "true";
  editor.spellcheck = true;
  editor.dataset.placeholder = String(placeholder || "");
  editor.setAttribute("role", "textbox");
  editor.setAttribute("aria-multiline", "false");
  editor.innerHTML = sanitizeTableCellHtml(cell?.html, cell?.text || "");
  requestAnimationFrame(() => {
    if (editor.isConnected) window.RichCustomEmojiCode?.convertEditor?.(editor);
  });

  const sync = () => {
    window.RichCustomEmojiCode?.convertEditor?.(editor);
    const clone = editor.cloneNode(true);
    const text = String(clone.textContent || "").replace(/[\r\n]+/g, " ");
    const html = String(clone.innerHTML || "").replace(/(?:<br\s*\/?>)+/gi, " ");
    onInput?.({text, html});
  };

  if (typeof onFocus === "function") editor.addEventListener("focus", onFocus);
  if (typeof onPointerDown === "function") editor.addEventListener("pointerdown", onPointerDown);
  editor.addEventListener("beforeinput", event => {
    if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak") event.preventDefault();
  });
  editor.addEventListener("keydown", event => {
    if (event.key === "Enter") event.preventDefault();
  });
  editor.addEventListener("paste", event => {
    const text = String(event.clipboardData?.getData("text/plain") || "").replace(/[\r\n]+/g, " ");
    if (!text) return;
    event.preventDefault();
    insertPlainTextAtSelection(editor, text);
  });
  editor.addEventListener("input", sync);
  return editor;
}

window.RichTableCellEditor = Object.freeze({create:createRichTableCellEditor});

// Rich tables are created by enhancedTableEditor below, the single live
// implementation of cell selection, formatting, and touch navigation.

// Render the message as one continuous Telegram-like document. Administrative
// controls appear only on the selected block.
function renderRichBlocks() {
  if (window.RichMiniAppAccess?.redesignEnabled === true && Array.isArray(current?.blocks)) {
    alignMiniAppAnchorTargets(current.blocks);
  }
  // The live renderer overrides app.js renderBlocks; keep per-table pan
  // positions here, otherwise a cell tool would jump to the first column.
  const scrollPositions=new Map();
  blocksEl.querySelectorAll(".telegram-table-contextual[data-block-id]").forEach(viewport=>{
    scrollPositions.set(viewport.dataset.blockId,viewport.scrollLeft);
  });
  blocksEl.innerHTML = "";
  starter.classList.toggle("hidden", !!current?.blocks?.length);
  (current?.blocks || []).forEach(block => {
    const article = document.createElement("article");
    article.className = `block${selectedBlockId === block.id ? " selected" : ""}`;
    article.dataset.id = block.id;
    const row = document.createElement("div");
    row.className = "block-row";
    const main = document.createElement("div");
    main.className = "block-main";

    let editor;
    if (block.type === "anchor" && window.RichMiniAppAccess?.redesignEnabled === true && typeof renderAnchorSettingsBlock === "function") editor = renderAnchorSettingsBlock(block);
    else if (["paragraph","text","heading","footer","preformatted","blockquote","pullquote","anchor","mathematical_expression"].includes(block.type)) editor = textEditor(block);
    else if (block.type === "details") editor = detailsEditor(block);
    else if (block.type === "expandable_blockquote") editor = expandableBlockquoteEditor(block);
    else if (block.type === "list") editor = listEditor(block);
    else if (block.type === "table") editor = tableEditor(block);
    else if (block.type === "divider") { editor = document.createElement("div"); editor.className = "divider-line"; }
    else editor = mediaEditor(block);

    main.appendChild(editor);
    if(current?.legacy_read_only){
      main.querySelectorAll("[contenteditable]").forEach(el=>el.contentEditable="false");
      main.querySelectorAll("input,textarea,select").forEach(el=>el.disabled=true);
    }
    const tools = document.createElement("div");
    tools.className = "block-tools";
    const more = document.createElement("button");
    more.type = "button";
    more.className = "mini-btn";
    MiniAppIcons.mount(more,"more");
    more.setAttribute("aria-label", mt("block.settings",{name:info(block.type).label}));
    more.addEventListener("click", event => {
      event.stopPropagation();
      selectBlock(block.id);
      openBlockMenu(block, more);
    });
    const blockIndex = current.blocks.indexOf(block);
    const mkTool = (icon, label, action, extra = "") => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `mini-btn${extra}`;
      MiniAppIcons.mount(btn, icon);
      btn.setAttribute("aria-label", label);
      btn.title = label;
      btn.addEventListener("click", event => {
        event.stopPropagation();
        selectBlock(block.id);
        action();
      });
      return btn;
    };
    const up = mkTool("up", mt("action.move_up"), () => moveBlock(block.id, -1));
    up.disabled = blockIndex <= 0;
    const down = mkTool("down", mt("action.move_down"), () => moveBlock(block.id, 1));
    down.disabled = blockIndex >= current.blocks.length - 1;
    const remove = mkTool("delete", mt("action.delete_block"), () => deleteBlock(block.id), " danger");
    tools.append(more, up, down, remove);
    row.append(main, tools);
    article.appendChild(row);
    article.addEventListener("click", () => selectBlock(block.id));
    blocksEl.appendChild(article);
  });
  blocksEl.querySelectorAll(".telegram-table-contextual[data-block-id]").forEach(viewport=>{
    const stored=scrollPositions.get(viewport.dataset.blockId);
    if(stored!==undefined){
      viewport.scrollLeft=stored;
    }else if(viewport.querySelector("table[dir='rtl']")){
      // Start on the first RTL column, without repositioning the page.
      viewport.scrollLeft=Math.max(0,viewport.scrollWidth-viewport.clientWidth);
    }
  });
  if(activeTablePanId&&!blocksEl.querySelector(`.telegram-table-contextual[data-block-id="${activeTablePanId}"]`)){
    activeTablePanId=null;
  }
  // Recheck validity after rebuilding the actual Rich editor.
  if(typeof updatePublishValidity==="function")updatePublishValidity();
}
// The core app.js renderer remains the only renderBlocks() entry point.
// Handler registration is explicit and independent of script ordering.
window.RichLiveRenderer=window.RichLiveRenderer||{};
window.RichLiveRenderer.render=renderRichBlocks;


// Contextual cell/row/column tools are kept with the live table editor.
// Beta 0.3.32 — consolidated Telegram-style table cell/row/column tools.
(() => {
  const state = {
    blockId:null,
    row:-1,
    col:-1,
    scope:"cell",
    anchor:null,
    anchorRect:null,
    menu:null,
  };

  function haptic(kind = "selection") {
    try {
      const feedback = window.Telegram?.WebApp?.HapticFeedback;
      if (kind === "medium") feedback?.impactOccurred?.("medium");
      else feedback?.selectionChanged?.();
    } catch (_) {}
  }

  function currentTableBlock() {
    if (!state.blockId || typeof current === "undefined") return null;
    return current?.blocks?.find?.(block => String(block.id) === String(state.blockId) && block.type === "table") || null;
  }

  function cellObject(raw) {
    return typeof raw === "object" && raw !== null ? {...raw} : {text:String(raw ?? "")};
  }

  function rowsFor(block) {
    if (!block) return [];
    return window.RichMiniAppTableRows?.(block) || [];
  }

  function ensureCell(block, ri, ci) {
    const rows = rowsFor(block);
    if (!rows[ri] || ci < 0 || ci >= rows[ri].length) return null;
    const cell = cellObject(rows[ri][ci]);
    if (!cell.valign) cell.valign = "middle";
    rows[ri][ci] = cell;
    return cell;
  }

  function targetCells(block) {
    const rows = rowsFor(block);
    if (!rows[state.row]) return [];
    if (state.scope === "row") {
      return rows[state.row].map((_, ci) => ({ri:state.row, ci, cell:ensureCell(block,state.row,ci)})).filter(item => item.cell);
    }
    if (state.scope === "column") {
      return rows.map((row, ri) => row?.[state.col] === undefined ? null : ({ri,ci:state.col,cell:ensureCell(block,ri,state.col)})).filter(Boolean);
    }
    const cell = ensureCell(block,state.row,state.col);
    return cell ? [{ri:state.row,ci:state.col,cell}] : [];
  }

  function logicalColumnCount(rows) {
    return Math.max(1,...rows.map(row => (row || []).reduce((sum,raw) => sum + Math.max(1,Number(cellObject(raw).colspan || 1)),0)));
  }

  function sync(block,{rerender=true}={}) {
    try { rebuildTableHtml?.(block); } catch (_) {}
    try { markDirty?.(); } catch (_) {}
    try { pushHistory?.(); } catch (_) {}
    if (rerender) {
      closeMenu();
      try { renderBlocks?.(); } catch (_) {}
    }
  }

  function setHorizontal(value) {
    const block=currentTableBlock(); if(!block)return;
    targetCells(block).forEach(({cell}) => {cell.align=value;});
    haptic(); sync(block);
  }
  function setVertical(value) {
    const block=currentTableBlock(); if(!block)return;
    targetCells(block).forEach(({cell}) => {cell.valign=value;});
    haptic(); sync(block);
  }
  function toggleShade() {
    const block=currentTableBlock(); if(!block)return;
    const targets=targetCells(block); const turnOn=targets.some(({cell})=>!cell.is_header);
    targets.forEach(({cell})=>{cell.is_header=turnOn;});
    haptic("medium"); sync(block);
  }

  function mergeRight() {
    const block=currentTableBlock(); if(!block)return;
    const row=rowsFor(block)[state.row];
    if(!row||state.col<0||state.col>=row.length-1){window.toast?.("ماكو خلية تالية حتى تندمج وياها");return;}
    const left=cellObject(row[state.col]); const right=cellObject(row[state.col+1]);
    left.colspan=Math.max(1,Number(left.colspan||1))+Math.max(1,Number(right.colspan||1));
    const a=String(left.text||"").trim(),b=String(right.text||"").trim();
    if(!a&&b)left.text=b; else if(a&&b)left.text=`${a} ${b}`;
    row[state.col]=left; row.splice(state.col+1,1); haptic("medium"); sync(block);
  }

  function unmerge() {
    const block=currentTableBlock(); if(!block)return;
    const row=rowsFor(block)[state.row]; if(!row?.[state.col])return;
    const cell=cellObject(row[state.col]); const span=Math.max(1,Number(cell.colspan||1));
    if(span<=1){window.toast?.("الخلية مو مدمجة");return;}
    cell.colspan=1; row[state.col]=cell;
    for(let i=1;i<span;i+=1)row.splice(state.col+i,0,{text:"",align:cell.align||"left",valign:cell.valign||"middle"});
    haptic("medium"); sync(block);
  }

  function addRow(offset) {
    const block=currentTableBlock(); if(!block)return;
    const rows=rowsFor(block); const width=logicalColumnCount(rows);
    const next=Array.from({length:width},()=>({text:"",align:"left",valign:"middle"}));
    rows.splice(Math.max(0,Math.min(rows.length,state.row+offset)),0,next); haptic(); sync(block);
  }
  function deleteRow() {
    const block=currentTableBlock(); if(!block)return;
    const rows=rowsFor(block); if(rows.length<=1){window.toast?.("الجدول لازم يبقى بيه صف واحد على الأقل");return;}
    rows.splice(state.row,1); haptic("medium"); sync(block);
  }
  function addColumn(offset) {
    const block=currentTableBlock(); if(!block)return;
    const rows=rowsFor(block); const index=Math.max(0,state.col+offset);
    rows.forEach(row=>row.splice(Math.min(index,row.length),0,{text:"",align:"left",valign:"middle"}));
    haptic(); sync(block);
  }
  function deleteColumn() {
    const block=currentTableBlock(); if(!block)return;
    const rows=rowsFor(block); const width=Math.max(0,...rows.map(row=>row.length));
    if(width<=1){window.toast?.("الجدول لازم يبقى بيه عمود واحد على الأقل");return;}
    rows.forEach(row=>{if(state.col<row.length)row.splice(state.col,1);}); haptic("medium"); sync(block);
  }
  function toggleTableFlag(key) {
    const block=currentTableBlock(); if(!block)return;
    const d=block.data||(block.data={});
    if(key==="is_bordered") d[key]=d[key]===false?true:false;
    else d[key]=d[key]?null:true;
    haptic(); sync(block);
  }

  const icons={
    left:'<svg viewBox="0 0 24 24"><path d="M5 5v14M8 8h10M8 12h7M8 16h10"/></svg>',
    center:'<svg viewBox="0 0 24 24"><path d="M12 4v16M6 8h12M8 12h8M6 16h12"/></svg>',
    right:'<svg viewBox="0 0 24 24"><path d="M19 5v14M6 8h10M9 12h7M6 16h10"/></svg>',
    top:'<svg viewBox="0 0 24 24"><path d="M5 5h14M8 8v10M12 8v7M16 8v10"/></svg>',
    middle:'<svg viewBox="0 0 24 24"><path d="M4 12h16M8 6v12M12 8v8M16 6v12"/></svg>',
    bottom:'<svg viewBox="0 0 24 24"><path d="M5 19h14M8 6v10M12 9v7M16 6v10"/></svg>',
    shade:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="m6 16 10-10M8 20 20 8M4 12l8-8"/></svg>',
    merge:'<svg viewBox="0 0 24 24"><rect x="3" y="7" width="7" height="10" rx="2"/><rect x="14" y="7" width="7" height="10" rx="2"/><path d="M9 12h6m-2-2 2 2-2 2"/></svg>',
    split:'<svg viewBox="0 0 24 24"><rect x="4" y="7" width="16" height="10" rx="2"/><path d="M12 7v10M10 10l-2 2 2 2M14 10l2 2-2 2"/></svg>',
    up:'<svg viewBox="0 0 24 24"><path d="M12 18V7m-4 4 4-4 4 4"/><path d="M5 20h14"/></svg>',
    down:'<svg viewBox="0 0 24 24"><path d="M12 6v11m-4-4 4 4 4-4"/><path d="M5 4h14"/></svg>',
    colLeft:'<svg viewBox="0 0 24 24"><path d="M8 4v16M15 5v14M4 12h4m-2-2-2 2 2 2"/></svg>',
    colRight:'<svg viewBox="0 0 24 24"><path d="M9 5v14M16 4v16m0-8h4m-2-2 2 2-2 2"/></svg>',
    border:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16"/></svg>',
    compact:'<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
    stripe:'<svg viewBox="0 0 24 24"><path d="M5 6h14M5 10h14M5 14h14M5 18h14"/></svg>',
    trash:'<svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M8 10v7M12 10v7M16 10v7M7 7l1 13h8l1-13"/></svg>',
  };

  function iconButton(label,svg,handler,active=false){
    const btn=document.createElement("button");btn.type="button";btn.className=`table-tool-icon${active?" active":""}`;btn.title=label;btn.setAttribute("aria-label",label);btn.innerHTML=svg;
    btn.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();handler();});return btn;
  }
  function actionRow(icon,title,handler,danger=false){
    const btn=document.createElement("button");btn.type="button";btn.className=`table-tool-row${danger?" danger":""}`;btn.innerHTML=`<span class="table-tool-row-icon">${icon}</span><strong>${title}</strong>`;
    btn.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();handler();});return btn;
  }

  function closeMenu(){state.menu?.remove?.();state.menu=null;}
  function clearSelectionVisuals(){
    document.querySelectorAll(".telegram-table td.table-cell-selected,.telegram-table td.table-column-selected").forEach(td=>td.classList.remove("table-cell-selected","table-column-selected"));
    document.querySelectorAll(".telegram-table tr.table-row-selected").forEach(tr=>tr.classList.remove("table-row-selected"));
    document.querySelectorAll(".table-cell-handle").forEach(handle=>handle.remove());
  }
  function refreshScopeVisuals(){
    document.querySelectorAll(".telegram-table td.table-column-selected").forEach(td=>td.classList.remove("table-column-selected"));
    document.querySelectorAll(".telegram-table tr.table-row-selected").forEach(tr=>tr.classList.remove("table-row-selected"));
    const blockEl=Array.from(document.querySelectorAll(".block[data-id]")).find(el=>String(el.dataset.id)===String(state.blockId));
    if(!blockEl)return;
    if(state.scope==="row")blockEl.querySelector(`.telegram-table tr:nth-child(${state.row+1})`)?.classList.add("table-row-selected");
    if(state.scope==="column")blockEl.querySelectorAll(`.telegram-table td:nth-child(${state.col+1})`).forEach(td=>td.classList.add("table-column-selected"));
  }

  function viewportBounds(){
    const vv=window.visualViewport;const left=Number(vv?.offsetLeft||0),top=Number(vv?.offsetTop||0),width=Number(vv?.width||window.innerWidth||1),height=Number(vv?.height||window.innerHeight||1);
    return{left,top,right:left+width,bottom:top+height};
  }
  function anchorRect(){if(state.anchor?.isConnected)state.anchorRect=state.anchor.getBoundingClientRect();return state.anchorRect;}
  function positionMenu(pin=null){
    if(!state.menu)return;const menu=state.menu,bounds=viewportBounds(),margin=10,width=menu.offsetWidth||304;let left,top;
    if(pin){left=pin.left;top=pin.top;}else{const anchor=anchorRect();if(!anchor)return;left=anchor.left;top=anchor.bottom+8;}
    left=Math.max(bounds.left+margin,Math.min(left,bounds.right-width-margin));
    top=Math.max(bounds.top+margin,top);
    menu.style.left=`${Math.round(left)}px`;menu.style.top=`${Math.round(top)}px`;
    menu.style.maxHeight=`${Math.max(150,Math.floor(bounds.bottom-top-margin))}px`;
  }

  function buildMenu({preserve=false}={}){
    const pin=preserve&&state.menu?state.menu.getBoundingClientRect():null;anchorRect();closeMenu();
    const block=currentTableBlock();if(!block)return;const rows=rowsFor(block),raw=rows[state.row]?.[state.col];if(raw===undefined)return;const cell=cellObject(raw),d=block.data||{};
    const menu=document.createElement("aside");menu.className="table-cell-menu";menu.setAttribute("role","dialog");menu.setAttribute("aria-label","تخصيص الجدول");menu.addEventListener("pointerdown",event=>event.stopPropagation());
    const scope=document.createElement("div");scope.className="table-scope-switch";
    [["cell","الخلية"],["row","الصف"],["column","العمود"]].forEach(([value,label])=>{const btn=document.createElement("button");btn.type="button";btn.textContent=label;btn.classList.toggle("active",state.scope===value);btn.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();if(state.scope===value)return;state.scope=value;refreshScopeVisuals();haptic();buildMenu({preserve:true});});scope.appendChild(btn);});
    menu.appendChild(scope);
    const compactLabel=d.is_compact
      ? (typeof mt==="function"?mt("table.uncompact"):"إلغاء الوضع المضغوط")
      : (typeof mt==="function"?mt("table.compact"):"وضع مضغوط");
    menu.appendChild(actionRow(icons.compact,compactLabel,()=>toggleTableFlag("is_compact")));
    const compactSep=document.createElement("div");compactSep.className="table-tool-sep";menu.appendChild(compactSep);
    const title=document.createElement("div");title.className="table-tool-title";title.textContent="المحاذاة";menu.appendChild(title);
    const representative=state.scope==="row"?cellObject(rows[state.row]?.[0]):state.scope==="column"?cellObject(rows.find(row=>row?.[state.col]!==undefined)?.[state.col]):cell;
    const align=document.createElement("div");align.className="table-align-grid";align.append(
      iconButton("محاذاة يسار",icons.left,()=>setHorizontal("left"),representative.align==="left"),iconButton("توسيط أفقي",icons.center,()=>setHorizontal("center"),representative.align==="center"),iconButton("محاذاة يمين",icons.right,()=>setHorizontal("right"),representative.align==="right"),
      iconButton("محاذاة للأعلى",icons.top,()=>setVertical("top"),representative.valign==="top"),iconButton("توسيط عمودي",icons.middle,()=>setVertical("middle"),!representative.valign||representative.valign==="middle"),iconButton("محاذاة للأسفل",icons.bottom,()=>setVertical("bottom"),representative.valign==="bottom")
    );menu.appendChild(align);
    const sep=()=>{const el=document.createElement("div");el.className="table-tool-sep";menu.appendChild(el);};sep();
    const scopeLabel=state.scope==="row"?"الصف":state.scope==="column"?"العمود":"الخلية";
    menu.appendChild(actionRow(icons.shade,`تلوين ${scopeLabel}`,toggleShade));
    if(state.scope==="cell"){menu.appendChild(actionRow(icons.merge,"دمج مع الخلية التالية",mergeRight));if(Number(cell.colspan||1)>1)menu.appendChild(actionRow(icons.split,"فك دمج الخلية",unmerge));}
    sep();
    menu.appendChild(actionRow(icons.up,"إضافة صف للأعلى",()=>addRow(0)));menu.appendChild(actionRow(icons.down,"إضافة صف للأسفل",()=>addRow(1)));menu.appendChild(actionRow(icons.trash,"حذف الصف",deleteRow,true));
    sep();
    menu.appendChild(actionRow(icons.colLeft,"إضافة عمود قبل",()=>addColumn(0)));menu.appendChild(actionRow(icons.colRight,"إضافة عمود بعد",()=>addColumn(1)));menu.appendChild(actionRow(icons.trash,"حذف العمود",deleteColumn,true));
    sep();
    menu.appendChild(actionRow(icons.border,d.is_bordered===false?"إظهار حدود الجدول":"إخفاء حدود الجدول",()=>toggleTableFlag("is_bordered")));
    menu.appendChild(actionRow(icons.stripe,d.is_striped?"إلغاء الصفوف المخططة":"صفوف مخططة",()=>toggleTableFlag("is_striped")));
    document.body.appendChild(menu);state.menu=menu;positionMenu(pin?{left:pin.left,top:pin.top}:null);requestAnimationFrame(()=>menu.classList.add("show"));
  }

  function selectCell(block,td,ri,ci){
    state.blockId=String(block.id);state.row=ri;state.col=ci;state.scope="cell";closeMenu();clearSelectionVisuals();td.classList.add("table-cell-selected");
    const handle=document.createElement("button");handle.type="button";handle.className="table-cell-handle";handle.setAttribute("aria-label","خيارات الخلية والصف والعمود");handle.innerHTML="<span></span><span></span><span></span>";
    handle.addEventListener("pointerdown",event=>event.stopPropagation());handle.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();state.anchor=handle;state.anchorRect=handle.getBoundingClientRect();haptic();buildMenu();});td.appendChild(handle);
  }

  // Rich live preview is the ACTUAL table editor (it replaces app.js's
  // tableEditor). Prevent Android WebView from interpreting swipes as editing.
  function attachTablePan(viewport, block) {
    let gesture=null, suppressClickUntil=0;
    const findTouch=(touches,id)=>Array.from(touches||[]).find(t=>t.identifier===id);
    viewport.addEventListener("touchstart",event=>{
      if(event.touches?.length!==1||event.target.closest?.(".table-cell-handle"))return;
      const t=event.touches[0];
      gesture={id:t.identifier,x:t.clientX,y:t.clientY,
        left:viewport.scrollLeft,top:viewport.scrollTop,moved:false};
    },{passive:true});
    viewport.addEventListener("touchmove",event=>{
      if(!gesture)return;
      const t=findTouch(event.touches,gesture.id);
      if(!t)return;
      const dx=t.clientX-gesture.x,dy=t.clientY-gesture.y;
      if(!gesture.moved&&Math.hypot(dx,dy)>7){
        gesture.moved=true;
        // Vertical movement belongs to the ordinary document scroller.
        // Only horizontal movement is handled by this table viewport.
        gesture.axis=Math.abs(dx)>Math.abs(dy)*1.15?"x":"y";
      }
      if(!gesture.moved)return;
      if(gesture.axis!=="x")return;
      if(event.cancelable)event.preventDefault();
      viewport.scrollLeft=gesture.left-dx;
      const focus=document.activeElement;
      if(focus?.classList?.contains("rich-table-cell-editor")&&viewport.contains(focus))focus.blur();
      activeTablePanId=block.id;
    },{passive:false});
    const finish=event=>{
      if(!gesture)return;
      if(gesture.moved){
        suppressClickUntil=Date.now()+350;
        if(event.cancelable)event.preventDefault();
      }
      gesture=null;
    };
    viewport.addEventListener("touchend",finish,{passive:false});
    viewport.addEventListener("touchcancel",finish,{passive:true});
    viewport.addEventListener("click",event=>{
      if(Date.now()<suppressClickUntil){
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },true);
    viewport.addEventListener("scroll",()=>{
      activeTablePanId=block.id;
    },{passive:true});
  }

  function enhancedTableEditor(block){
    const d=block.data||(block.data={});
    const wrap=document.createElement("div");
    wrap.className="telegram-table telegram-table-contextual";
    wrap.dataset.blockId=String(block.id);
    wrap.setAttribute("role","region");
    wrap.setAttribute("aria-label","جدول قابل للتمرير بالاتجاهين");
    wrap.setAttribute("dir","ltr"); // Consistent scrollLeft range across WebViews
    if(d.is_bordered===false)wrap.classList.add("no-borders");
    if(d.is_striped)wrap.classList.add("striped");
    if(d.is_compact)wrap.classList.add("compact");
    const table=document.createElement("table");
    const rtl=String(document.documentElement.lang||"ar").toLowerCase().startsWith("ar");
    table.setAttribute("dir",rtl?"rtl":"ltr");
    const rows=window.RichMiniAppTableRows?.(block)||[];
    const body=document.createElement("tbody");
    rows.forEach((row,ri)=>{
      const tr=document.createElement("tr");
      (Array.isArray(row)?row:[]).forEach((raw,ci)=>{
        const cell=cellObject(raw),td=document.createElement("td");
        td.dataset.row=String(ri);td.dataset.col=String(ci);
        td.tabIndex=0;
        if(cell.colspan)td.colSpan=Math.max(1,Number(cell.colspan));
        if(cell.rowspan)td.rowSpan=Math.max(1,Number(cell.rowspan));
        td.style.textAlign=cell.align||"left";
        td.style.verticalAlign=cell.valign||"middle";
        if(cell.is_header)td.classList.add("table-cell-shaded");
        const editor=createRichTableCellEditor(cell,`${ri+1}:${ci+1}`,{
          onFocus:()=>{
            selectBlock?.(block.id);
            if(state.blockId!==String(block.id)||state.row!==ri||state.col!==ci)
              selectCell(block,td,ri,ci);
          },
          onInput:({text,html})=>{
            const next=cellObject(rows[ri][ci]);
            next.text=text;next.html=html;delete next.rich_text;
            const parsed=window.RichCustomEmojiCode?.parseText?.(html);
            const withoutEmoji=html.replace(/<tg-emoji\s+emoji-id\s*=\s*(["'])[1-9][0-9]{0,19}\1\s*>[^<]*<\/tg-emoji\s*>/gi,"");
            if(block.data?.native&&parsed?.changed&&!withoutEmoji.includes("<"))next.rich_text=parsed.richText;
            if(!next.valign)next.valign="middle";
            rows[ri][ci]=next;
            try{rebuildTableHtml?.(block);}catch(_){}
            try{markDirty?.();}catch(_){}
          },
        });
        editor.contentEditable="false";
        editor.setAttribute("aria-readonly","true");
        editor.tabIndex=-1;
        editor.addEventListener("blur",()=>{
          editor.contentEditable="false";
          editor.setAttribute("aria-readonly","true");
          td.classList.remove("table-cell-editing");
        });
        const edit=()=>{
          if(current?.legacy_read_only)return;
          editor.contentEditable="true";
          editor.setAttribute("aria-readonly","false");
          td.classList.add("table-cell-editing");
          editor.focus({preventScroll:true});
        };
        const choose=()=>{
          if(state.blockId===String(block.id)&&state.row===ri&&state.col===ci
            &&td.classList.contains("table-cell-selected"))edit();
          else{selectBlock?.(block.id);selectCell(block,td,ri,ci);}
        };
        td.addEventListener("click",event=>{
          if(event.target.closest?.(".table-cell-handle"))return;
          if(td.classList.contains("table-cell-editing"))return;
          choose();event.stopPropagation();
        });
        td.addEventListener("keydown",event=>{
          if(event.target!==td||(event.key!=="Enter"&&event.key!==" "))return;
          event.preventDefault();choose();
        });
        td.appendChild(editor);tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    attachTablePan(wrap,block);
    return wrap;
  }

  window.RichLiveRenderer=window.RichLiveRenderer||{};
  window.RichLiveRenderer.table=enhancedTableEditor;
  document.addEventListener("pointerdown",event=>{const target=event.target,insideMenu=Boolean(state.menu?.contains?.(target)),onHandle=Boolean(target.closest?.(".table-cell-handle"));if(insideMenu||onHandle)return;if(state.menu)closeMenu();if(!target.closest?.(".telegram-table")){clearSelectionVisuals();state.anchor=null;state.anchorRect=null;}},true);
  const reposition=()=>positionMenu();window.addEventListener("resize",reposition,{passive:true});window.visualViewport?.addEventListener("resize",reposition,{passive:true});window.visualViewport?.addEventListener("scroll",reposition,{passive:true});window.addEventListener("scroll",reposition,{passive:true,capture:true});
})();