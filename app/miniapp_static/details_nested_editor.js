// Beta 0.3.6 — true nested editing inside Details blocks.
(() => {
  const TEXT_TYPES = new Set([
    "paragraph", "text", "caption", "heading", "footer", "preformatted",
    "blockquote", "pullquote", "anchor", "mathematical_expression",
  ]);

  function orderedChildren(detailsBlock) {
    const d = detailsBlock.data || (detailsBlock.data = {});
    if (!Array.isArray(d.children)) d.children = [];
    d.children.sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));
    d.children.forEach((child, index) => {
      if (child && typeof child === "object") child.position = index;
    });
    return d.children;
  }

  function ensureFirstParagraph(detailsBlock) {
    const children = orderedChildren(detailsBlock);
    if (children.length) return children;
    const paragraph = defaultBlock("paragraph");
    paragraph.position = 0;
    children.push(paragraph);
    return children;
  }

  function syncChildPositions(detailsBlock) {
    const d = detailsBlock.data || (detailsBlock.data = {});
    if (!Array.isArray(d.children)) d.children = [];
    d.children.forEach((child, index) => {
      if (child && typeof child === "object") child.position = index;
    });
  }

  function focusNestedChild(parentId, childId) {
    requestAnimationFrame(() => {
      const parent = blocksEl?.querySelector?.(`.block[data-id="${parentId}"]`);
      if (!parent) return;
      const child = Array.from(parent.querySelectorAll(".details-child-editor[data-child-id]"))
        .find(element => element.dataset.childId === String(childId));
      const target = child?.querySelector?.('[contenteditable="true"],input,textarea,button');
      target?.focus?.();
      target?.scrollIntoView?.({block:"center", behavior:"smooth"});
    });
  }

  function applyNestedOptions(child, options) {
    if (!options || typeof options !== "object") return;
    const data = child.data || (child.data = {});
    if (child.type === "list" && ["bullet", "numbered", "checklist"].includes(options.kind)) {
      data.kind = options.kind;
    }
    if (child.type === "heading" && Number.isInteger(options.headingLevel)) {
      data.size = Math.max(1, Math.min(6, options.headingLevel));
      applyText(child, blockText(child));
    }
  }

  function addNestedBlock(parentBlock, type, at = null, initialText = "", options = null, rootBlock = parentBlock) {
    const children = orderedChildren(parentBlock);
    const child = defaultBlock(type);
    if (initialText && TEXT_TYPES.has(type)) applyText(child, initialText);
    applyNestedOptions(child, options);
    const index = Number.isInteger(at)
      ? Math.max(0, Math.min(at, children.length))
      : children.length;
    children.splice(index, 0, child);
    syncChildPositions(parentBlock);
    markDirty();
    pushHistory();
    renderBlocks();
    focusNestedChild(rootBlock.id, child.id);
    return child;
  }

  function replaceNestedBlock(parentBlock, childId, type, options = null, rootBlock = parentBlock) {
    const children = orderedChildren(parentBlock);
    const index = children.findIndex(child => String(child?.id) === String(childId));
    if (index < 0) return null;
    const replacement = defaultBlock(type);
    applyNestedOptions(replacement, options);
    replacement.position = index;
    children.splice(index, 1, replacement);
    syncChildPositions(parentBlock);
    markDirty();
    pushHistory();
    renderBlocks();
    focusNestedChild(rootBlock.id, replacement.id);
    return replacement;
  }

  function removeNestedBlock(parentBlock, childId, rootBlock = parentBlock) {
    const children = orderedChildren(parentBlock);
    const index = children.findIndex(child => String(child?.id) === String(childId));
    if (index < 0) return;
    children.splice(index, 1);
    if (!children.length) {
      const paragraph = defaultBlock("paragraph");
      paragraph.position = 0;
      children.push(paragraph);
    }
    syncChildPositions(parentBlock);
    markDirty();
    pushHistory();
    renderBlocks();
  }

  function moveNestedBlock(parentBlock, childId, delta, rootBlock = parentBlock) {
    const children = orderedChildren(parentBlock);
    const index = children.findIndex(child => String(child?.id) === String(childId));
    const next = index + delta;
    if (index < 0 || next < 0 || next >= children.length) return;
    [children[index], children[next]] = [children[next], children[index]];
    syncChildPositions(parentBlock);
    markDirty();
    pushHistory();
    renderBlocks();
    focusNestedChild(rootBlock.id, childId);
  }

  function menuBounds() {
    const vv = window.visualViewport;
    const left = vv?.offsetLeft || 0;
    const top = vv?.offsetTop || 0;
    const width = vv?.width || window.innerWidth;
    const height = vv?.height || window.innerHeight;
    return {left, top, right:left + width, bottom:top + height};
  }

  function placeNestedMenu(menu, anchor) {
    if (!menu || !anchor) return;
    const bounds = menuBounds();
    const margin = 10;
    menu.style.visibility = "hidden";
    menu.style.left = `${bounds.left + margin}px`;
    menu.style.top = `${bounds.top + margin}px`;
    menu.classList.remove("hidden");
    const rect = menu.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    let left = document.dir === "rtl" ? anchorRect.right - rect.width : anchorRect.left;
    left = Math.max(bounds.left + margin, Math.min(left, bounds.right - rect.width - margin));
    const below = anchorRect.bottom + 7;
    const above = anchorRect.top - rect.height - 7;
    let top = below;
    if (below + rect.height > bounds.bottom - margin && above >= bounds.top + margin) top = above;
    top = Math.max(bounds.top + margin, Math.min(top, bounds.bottom - rect.height - margin));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = "visible";
  }

  function filteredNestedBlocks(query = "") {
    const q = String(query || "").trim().toLowerCase();
    return BLOCKS.filter(item => !q || `${item.type} ${item.label} ${item.keys || ""}`.toLowerCase().includes(q));
  }

  function nestedVariantOptions(type) {
    if (type === "heading") {
      return Array.from({length:6}, (_, index) => ({
        icon:"heading",
        label:mt("heading.level",{level:index + 1}),
        options:{headingLevel:index + 1},
      }));
    }
    if (type === "list") {
      return [
        {icon:"list",label:mt("list.bulleted"),options:{kind:"bullet"}},
        {icon:"numbered",label:mt("list.numbered"),options:{kind:"numbered"}},
        {icon:"checklist",label:mt("list.tasks"),options:{kind:"checklist"}},
      ];
    }
    return null;
  }

  function makeNestedCommandMenu(parentBlock, anchor, replaceChildId = null, query = "", initialItem = null, rootBlock = parentBlock) {
    const menu = document.createElement("aside");
    menu.className = "popup-menu details-command-menu";
    menu.setAttribute("aria-label", mt("details.add_inner"));
    const head = document.createElement("div");
    head.className = "menu-head";
    const list = document.createElement("div");
    list.className = "menu-list";
    menu.append(head, list);

    function choose(type, options = null) {
      menu.remove();
      if (replaceChildId) replaceNestedBlock(parentBlock, replaceChildId, type, options, rootBlock);
      else addNestedBlock(parentBlock, type, null, "", options, rootBlock);
    }

    function showVariants(item) {
      const variants = nestedVariantOptions(item.type);
      if (!variants) {
        choose(item.type);
        return;
      }
      head.replaceChildren();
      const back = document.createElement("button");
      back.type = "button";
      back.className = "nested-menu-back";
      back.textContent = mt("details.back");
      back.setAttribute("aria-label", mt("details.back"));
      back.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        renderBlocks();
      });
      const title = document.createElement("strong");
      title.textContent = item.label;
      head.append(back, title);
      list.replaceChildren();
      variants.forEach(variant => {
        list.appendChild(menuButton(variant.icon, variant.label, "", () => choose(item.type, variant.options)));
      });
    }

    function renderBlocks() {
      head.textContent = query ? `/${query}` : mt("details.add_inner");
      list.replaceChildren();
      const items = filteredNestedBlocks(query);
      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.textContent = mt("editor.no_block_match");
        list.appendChild(empty);
        return;
      }
      items.forEach((item, index) => {
        list.appendChild(menuButton(item.icon, item.label, item.desc || "", () => showVariants(item), index === 0 ? "active" : ""));
      });
    }

    if (initialItem) showVariants(initialItem);
    else renderBlocks();
    document.body.appendChild(menu);
    placeNestedMenu(menu, anchor);

    const close = event => {
      if (menu.contains(event.target) || anchor.contains?.(event.target)) return;
      menu.remove();
      document.removeEventListener("pointerdown", close, true);
    };
    setTimeout(() => document.addEventListener("pointerdown", close, true), 0);
    return menu;
  }

  function textChildEditor(parentBlock, child, rootBlock = parentBlock) {
    const d = child.data || (child.data = {});
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.spellcheck = true;
    editor.className = "details-child-text live-editor rich-inline-editor";
    if (child.type === "heading") {
      const level = Math.max(1, Math.min(6, Number(d.size || 2)));
      editor.classList.add(`live-heading-${level}`);
    } else if (child.type === "footer") editor.classList.add("live-footer");
    else if (child.type === "preformatted") editor.classList.add("live-pre");
    else if (child.type === "blockquote" || child.type === "pullquote") {
      editor.classList.add("live-quote");
      if (child.type === "pullquote") editor.classList.add("live-pullquote");
    } else editor.classList.add("live-paragraph");

    editor.dataset.placeholder = child.type === "paragraph" ? mt("details.write_inside") : info(child.type).label;
    const rawHtml = String(
      child.type === "blockquote" || child.type === "pullquote"
        ? d.quote_html || ""
        : d.html || "",
    );
    if (rawHtml && window.RichInlineTextTools?.sanitizeInlineHtml) {
      const template = document.createElement("template");
      template.innerHTML = window.RichInlineTextTools.sanitizeInlineHtml(rawHtml);
      const wrapperTag = child.type === "heading"
        ? `H${Math.max(1, Math.min(6, Number(d.size || 2)))}`
        : child.type === "footer" ? "FOOTER"
          : child.type === "preformatted" ? "PRE"
            : ["paragraph", "text", "caption"].includes(child.type) ? "P" : "";
      const first = template.content.firstElementChild;
      editor.innerHTML = wrapperTag && template.content.childElementCount === 1 && first?.tagName === wrapperTag
        ? first.innerHTML
        : template.innerHTML;
    } else {
      editor.textContent = blockText(child);
    }
    const convertsCustomEmoji = !["preformatted", "anchor", "mathematical_expression"].includes(child.type);

    function syncText() {
      if (convertsCustomEmoji) window.RichCustomEmojiCode?.convertEditor?.(editor);
      const value = editor.innerText.replace(/\r/g, "");
      const html = window.RichInlineTextTools?.sanitizeInlineHtml?.(editor.innerHTML) || escapeHtml(value);
      const hasCustomEmoji = convertsCustomEmoji && /<tg-emoji\b[^>]*\bemoji-id=/i.test(html);
      if (!hasCustomEmoji) {
        applyText(child, value);
        return value;
      }
      if (child.type === "blockquote" || child.type === "pullquote") {
        d.quote_text = value;
        d.quote_html = html;
      } else {
        d.text = value;
        d.rich_text = null;
        if (child.type === "heading") {
          const level = Math.max(1, Math.min(6, Number(d.size || 2)));
          d.html = `<h${level}>${html}</h${level}>`;
        } else if (child.type === "footer") d.html = `<footer>${html}</footer>`;
        else d.html = `<p>${html}</p>`;
      }
      return value;
    }

    let commandMenu = null;
    const closeCommandMenu = () => {
      commandMenu?.remove?.();
      commandMenu = null;
    };
    const refreshCommandMenu = value => {
      closeCommandMenu();
      if (child.type !== "paragraph" || !value.startsWith("/")) return;
      commandMenu = makeNestedCommandMenu(parentBlock, editor, child.id, value.slice(1), null, rootBlock);
    };

    editor.addEventListener("focus", () => selectBlock(rootBlock.id));
    editor.addEventListener("input", () => {
      const value = syncText();
      markDirty();
      refreshCommandMenu(value.trim());
    });
    editor.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        closeCommandMenu();
        return;
      }
      if (event.key !== "Enter" || event.shiftKey) return;
      const value = editor.innerText.replace(/\r/g, "").trim();
      if (child.type === "paragraph" && value.startsWith("/")) {
        const first = filteredNestedBlocks(value.slice(1))[0];
        if (first) {
          event.preventDefault();
          closeCommandMenu();
          const variants = nestedVariantOptions(first.type);
          if (variants) commandMenu = makeNestedCommandMenu(parentBlock, editor, child.id, value.slice(1), first, rootBlock);
          else replaceNestedBlock(parentBlock, child.id, first.type, null, rootBlock);
        }
        return;
      }
      if (child.type === "paragraph") {
        event.preventDefault();
        const children = orderedChildren(parentBlock);
        const index = children.findIndex(item => String(item?.id) === String(child.id));
        addNestedBlock(parentBlock, "paragraph", index + 1, "", null, rootBlock);
      }
    });
    editor.addEventListener("blur", () => setTimeout(closeCommandMenu, 160));
    requestAnimationFrame(() => {
      if (convertsCustomEmoji && window.RichCustomEmojiCode?.convertEditor?.(editor)) syncText();
    });
    return editor;
  }

  function summaryEditor(block, parentId = block.id) {
    const d = block.data || (block.data = {});
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.spellcheck = true;
    editor.className = "details-summary-live details-title-input rich-inline-editor";
    editor.dataset.richBlockId = block.id;
    editor.dataset.placeholder = mt("details.title_placeholder");
    const stored = d.summary_rich_text != null
      ? window.RichInlineTextTools?.richTextToHtml?.(d.summary_rich_text)
      : d.summary_html || escapeHtml(d.summary_text || mt("details.title"));
    editor.innerHTML = window.RichInlineTextTools?.sanitizeInlineHtml?.(stored)
      || escapeHtml(d.summary_text || mt("details.title"));

    function sync(mark = true) {
      window.RichCustomEmojiCode?.convertEditor?.(editor);
      const value = window.RichInlineTextTools?.serializeEditor?.(editor)
        || {text:editor.textContent || "",html:editor.innerHTML};
      d.summary_text = value.text;
      d.summary_html = value.html;
      d.summary_rich_text = null;
      if (mark) markDirty();
    }

    editor.addEventListener("focus", () => selectBlock(parentId));
    editor.addEventListener("click", event => event.stopPropagation());
    editor.addEventListener("input", () => sync());
    editor.addEventListener("keydown", event => {
      if (event.key === "Enter") event.preventDefault();
    });
    requestAnimationFrame(() => {
      if (editor.isConnected && window.RichCustomEmojiCode?.convertEditor?.(editor)) sync(false);
    });
    return editor;
  }

  function listChildEditor(detailsBlock, child, rootBlock = detailsBlock) {
    const d = child.data || (child.data = {});
    const kind = d.kind || "bullet";
    const list = document.createElement(kind === "numbered" ? "ol" : "ul");
    list.className = `telegram-list details-inner-list${kind === "checklist" ? " telegram-checklist" : ""}`;
    const values = (Array.isArray(d.items) && d.items.length ? d.items : [{text:""}])
      .map(item => typeof item === "object" ? String(item.text || "") : String(item || ""));

    function sync(mark = true) {
      const editors = Array.from(list.querySelectorAll('[contenteditable="true"]'));
      const checkboxes = Array.from(list.querySelectorAll(".checklist-toggle"));
      const entries = editors.map(editor => {
        window.RichCustomEmojiCode?.convertEditor?.(editor);
        const text = editor.innerText.replace(/\r/g, "");
        const html = window.RichInlineTextTools?.sanitizeInlineHtml?.(editor.innerHTML) || escapeHtml(text);
        return {text, html};
      });
      d.items = entries.map(({text, html}, index) => kind === "checklist"
        ? {text, html, has_checkbox:true, is_checked:Boolean(checkboxes[index]?.checked)}
        : kind === "numbered"
          ? {text, html, value:index + 1, type:"1"}
          : {text, html});
      list.querySelectorAll("li").forEach((li, index) => {
        if (kind === "checklist") li.classList.toggle("is-checked", Boolean(checkboxes[index]?.checked));
      });
      const lines = entries.map(entry => entry.text);
      d.text = lines.join("\n");
      const tag = kind === "numbered" ? "ol" : "ul";
      d.html = `<${tag}>${entries.map(entry => `<li>${entry.html}</li>`).join("")}</${tag}>`;
      if (mark) markDirty();
    }

    function makeListItem(value, item = {}) {
      const li = document.createElement("li");
      if (kind === "checklist") {
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "checklist-toggle";
        checkbox.checked = Boolean(item?.is_checked);
        checkbox.setAttribute("aria-label", String(value || mt("list.task")));
        checkbox.addEventListener("change", () => sync());
        li.classList.toggle("is-checked", checkbox.checked);
        li.appendChild(checkbox);
      }
      const input = document.createElement("div");
      input.contentEditable = "true";
      input.spellcheck = true;
      input.className = "rich-inline-editor details-child-list-item";
      input.innerHTML = window.RichInlineTextTools?.sanitizeInlineHtml?.(item?.html)
        || escapeHtml(value);
      input.addEventListener("focus", () => selectBlock(rootBlock.id));
      input.addEventListener("input", sync);
      input.addEventListener("keydown", event => {
        if (event.key !== "Enter" || event.shiftKey) return;
        event.preventDefault();
        const next = makeListItem("", {is_checked:false});
        li.after(next);
        next.querySelector('[contenteditable="true"]')?.focus();
        sync();
      });
      li.appendChild(input);
      return li;
    }

    values.forEach((value, index) => {
      const item = d.items?.[index];
      const input = makeListItem(value, item);
      list.appendChild(input);
      requestAnimationFrame(() => {
        const editor = input.querySelector('[contenteditable="true"]');
        if (window.RichCustomEmojiCode?.convertEditor?.(editor)) sync(false);
      });
    });
    return list;
  }

  function tableChildEditor(detailsBlock, child, rootBlock = detailsBlock) {
    const d = child.data || (child.data = {});
    const wrap = document.createElement("div");
    wrap.className = "telegram-table details-inner-table";
    if (d.is_bordered === false) wrap.classList.add("no-borders");
    if (d.is_striped) wrap.classList.add("striped");
    if (d.is_compact) wrap.classList.add("compact");
    const table = document.createElement("table");
    const rows = typeof window.RichMiniAppTableRows === "function"
      ? window.RichMiniAppTableRows(child)
      : (d.rows || (d.rows = [["", ""], ["", ""]]));
    rows.forEach((row, ri) => {
      const tr = document.createElement("tr");
      row.forEach((raw, ci) => {
        const cell = typeof raw === "object" ? raw : {text:String(raw ?? "")};
        const td = document.createElement("td");
        if (cell.colspan) td.colSpan = Number(cell.colspan);
        if (cell.rowspan) td.rowSpan = Number(cell.rowspan);
        if (cell.align) td.style.textAlign = cell.align;
        const editor = window.RichTableCellEditor?.create?.(cell, `${ri + 1}:${ci + 1}`, {
          onFocus:() => selectBlock(rootBlock.id),
          onInput:({text,html}) => {
            const currentCell = rows[ri]?.[ci];
            const next = typeof currentCell === "object" && currentCell !== null
              ? {...currentCell}
              : {text:String(currentCell ?? "")};
            next.text = text;
            next.html = html;
            delete next.rich_text;
            rows[ri][ci] = next;
            rebuildTableHtml(child);
            markDirty();
          },
        });
        if (editor) {
          td.appendChild(editor);
        } else {
          const input = document.createElement("input");
          input.value = cell.text || "";
          input.placeholder = `${ri + 1}:${ci + 1}`;
          input.addEventListener("focus", () => selectBlock(rootBlock.id));
          input.addEventListener("input", () => {
            rows[ri][ci] = typeof raw === "object" ? {...raw, text:input.value} : input.value;
            rebuildTableHtml(child);
            markDirty();
          });
          td.appendChild(input);
        }
        tr.appendChild(td);
      });
      table.appendChild(tr);
    });
    wrap.appendChild(table);
    return wrap;
  }

  function nestedDetailsEditor(parentDetails, child, depth, rootBlock = parentDetails) {
    const d = child.data || (child.data = {});
    if (!Array.isArray(d.children)) d.children = [];
    if (!d.children.length) {
      const paragraph = defaultBlock("paragraph");
      paragraph.position = 0;
      d.children.push(paragraph);
    }
    const section = document.createElement("div");
    section.className = "details-nested-editable";
    section.appendChild(summaryEditor(child, rootBlock.id));
    if (depth < 2) {
      d.children.forEach(grandchild => section.appendChild(buildNestedChild(child, grandchild, depth + 1, rootBlock)));
    }
    return section;
  }

  function mediaChildEditor(detailsBlock, child, rootBlock = detailsBlock) {
    const wrap = document.createElement("div");
    wrap.className = "details-inner-media";
    const editor = mediaEditor(child);
    editor.addEventListener("click", () => setTimeout(() => selectBlock(rootBlock.id), 0), true);
    wrap.appendChild(editor);
    return wrap;
  }

  function buildNestedChild(parentBlock, child, depth = 0, rootBlock = parentBlock) {
    const wrapper = document.createElement("div");
    wrapper.className = "details-child-editor";
    wrapper.dataset.childId = child.id;
    wrapper.dataset.parentDetailsId = parentBlock.id;
    wrapper.dataset.childType = child.type;

    let editor;
    if (TEXT_TYPES.has(child.type)) editor = textChildEditor(parentBlock, child, rootBlock);
    else if (child.type === "list") editor = listChildEditor(parentBlock, child, rootBlock);
    else if (child.type === "table") editor = tableChildEditor(parentBlock, child, rootBlock);
    else if (child.type === "divider") {
      editor = document.createElement("div");
      editor.className = "divider-line";
    } else if (child.type === "details") editor = nestedDetailsEditor(parentBlock, child, depth, rootBlock);
    else if (child.type === "expandable_blockquote") editor = expandableBlockquoteEditor(child, rootBlock, depth + 1);
    else editor = mediaChildEditor(parentBlock, child, rootBlock);

    wrapper.appendChild(editor);

    const actions = document.createElement("div");
    actions.className = "details-child-actions";
    const children = orderedChildren(parentBlock);
    const index = children.findIndex(item => String(item?.id) === String(child.id));
    const up = document.createElement("button");
    up.type = "button";
    MiniAppIcons.mount(up,"up");
    up.disabled = index <= 0;
    up.setAttribute("aria-label", mt("action.move_up"));
    up.addEventListener("click", event => {event.stopPropagation(); moveNestedBlock(parentBlock, child.id, -1, rootBlock);});
    const down = document.createElement("button");
    down.type = "button";
    MiniAppIcons.mount(down,"down");
    down.disabled = index >= children.length - 1;
    down.setAttribute("aria-label", mt("action.move_down"));
    down.addEventListener("click", event => {event.stopPropagation(); moveNestedBlock(parentBlock, child.id, 1, rootBlock);});
    const remove = document.createElement("button");
    remove.type = "button";
    MiniAppIcons.mount(remove,"delete");
    remove.className = "danger";
    remove.setAttribute("aria-label", mt("details.delete_inner"));
    remove.addEventListener("click", event => {event.stopPropagation(); removeNestedBlock(parentBlock, child.id, rootBlock);});
    actions.append(up, down, remove);
    wrapper.appendChild(actions);

    wrapper.addEventListener("focusin", () => {
      wrapper.classList.add("is-active");
      selectBlock(rootBlock.id);
    });
    wrapper.addEventListener("focusout", event => {
      if (!wrapper.contains(event.relatedTarget)) wrapper.classList.remove("is-active");
    });
    return wrapper;
  }

  function renderExpandableBlockquoteEditor(block, rootBlock = block, depth = 0) {
    const d = block.data || (block.data = {});
    const wrap = document.createElement("div");
    wrap.className = "live-quote-wrap expandable-quote-editor";
    const quote = document.createElement("blockquote");
    quote.className = "live-quote";
    const childrenHost = document.createElement("div");
    childrenHost.className = "details-children-host";
    orderedChildren(block).forEach(child => {
      childrenHost.appendChild(buildNestedChild(block, child, depth + 1, rootBlock));
    });
    quote.appendChild(childrenHost);

    const credit = document.createElement("div");
    credit.className = "live-editor live-credit";
    credit.contentEditable = "true";
    credit.spellcheck = true;
    credit.dataset.placeholder = mt("editor.add_author");
    const storedCredit = d.credit_rich_text != null
      ? window.RichInlineTextTools?.richTextToHtml?.(d.credit_rich_text)
      : d.credit_html || escapeHtml(d.credit_text || "");
    credit.innerHTML = window.RichInlineTextTools?.sanitizeInlineHtml?.(storedCredit)
      || escapeHtml(d.credit_text || "");
    credit.addEventListener("focus", () => selectBlock(rootBlock.id));
    credit.addEventListener("input", () => {
      window.RichCustomEmojiCode?.convertEditor?.(credit);
      const value = window.RichInlineTextTools?.serializeEditor?.(credit)
        || {text:credit.innerText.replace(/\r/g, ""),html:credit.innerHTML};
      d.credit_text = value.text;
      d.credit_html = value.html || null;
      d.credit_rich_text = null;
      markDirty();
    });
    wrap.append(quote, credit);

    const add = document.createElement("button");
    add.type = "button";
    add.className = "details-add-block-btn";
    add.innerHTML = '<span class="details-add-icon"></span><span class="details-add-label"></span>';
    MiniAppIcons.mount(add.querySelector(".details-add-icon"), "add");
    add.querySelector(".details-add-label").textContent = mt("details.add_inner");
    add.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      selectBlock(rootBlock.id);
      makeNestedCommandMenu(block, add, null, "", null, rootBlock);
    });
    wrap.appendChild(add);
    return wrap;
  }

  detailsEditor = function(block) {
    const d = block.data || (block.data = {});
    ensureFirstParagraph(block);
    if (typeof d.is_open !== "boolean") {
      d.is_open = typeof d.expanded === "boolean" ? d.expanded : true;
    }
    d.expanded = d.is_open;

    const shell = document.createElement("section");
    shell.className = `telegram-details telegram-details-v036${d.is_open ? " is-expanded" : " is-collapsed"}`;

    const header = document.createElement("div");
    header.className = "details-header-row";
    const titleSide = document.createElement("div");
    titleSide.className = "details-title-side";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "details-toggle-btn";
    toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 9 5 5 5-5"/></svg>';
    const input = summaryEditor(block);
    titleSide.append(toggle, input);

    const state = document.createElement("span");
    state.className = "details-expand-state";
    const body = document.createElement("div");
    body.className = "details-body details-live-body details-edit-body";
    const childrenHost = document.createElement("div");
    childrenHost.className = "details-children-host";
    orderedChildren(block).forEach(child => childrenHost.appendChild(buildNestedChild(block, child, 0, block)));

    const addRow = document.createElement("div");
    addRow.className = "details-add-row";
    const add = document.createElement("button");
    add.type = "button";
    add.className = "details-add-block-btn";
    add.innerHTML = '<span class="details-add-icon"></span><span class="details-add-label"></span>';
    MiniAppIcons.mount(add.querySelector(".details-add-icon"),"add");
    add.querySelector(".details-add-label").textContent=mt("details.add_inner");
    add.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      selectBlock(block.id);
      makeNestedCommandMenu(block, add);
    });
    addRow.appendChild(add);
    body.append(childrenHost, addRow);

    function setOpen(open, persist = true) {
      d.is_open = Boolean(open);
      d.expanded = d.is_open;
      shell.classList.toggle("is-expanded", d.is_open);
      shell.classList.toggle("is-collapsed", !d.is_open);
      toggle.setAttribute("aria-expanded", String(d.is_open));
      toggle.setAttribute("aria-label", d.is_open ? mt("details.collapse") : mt("details.expand"));
      state.textContent = d.is_open ? mt("details.expanded") : mt("details.collapsed");
      body.hidden = !d.is_open;
      if (persist) markDirty();
    }

    toggle.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      selectBlock(block.id);
      setOpen(!d.is_open);
      window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
    });

    header.append(titleSide, state);
    shell.append(header, body);
    setOpen(d.is_open, false);
    return shell;
  };

  expandableBlockquoteEditor = function(block, rootBlock = block, depth = 0) {
    return renderExpandableBlockquoteEditor(block, rootBlock, depth);
  };

  window.RichDetailsNestedEditor = {
    addNestedBlock,
    replaceNestedBlock,
    removeNestedBlock,
    moveNestedBlock,
  };
})();
