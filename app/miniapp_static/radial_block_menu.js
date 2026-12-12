(() => {
  "use strict";

  const R = 112;
  const STEP = 30;
  const BASE = 10;
  const FOCUS = 50;
  const MIN = -12;
  const MAX = 102;

  let isOpen = false;
  let isOpening = false;
  let off = 0;
  let raw = 0;
  let vel = 0;
  let mode = "";
  let chosen = -1;
  let ch = -1;
  let layer = null;
  let nameBubble = null;
  let plus = null;
  let container = null;
  let buttons = [];
  let items = [];
  let cx = 0;
  let cy = 0;
  let dir = 1;
  let geometryR = R;
  let geometryStep = STEP;
  let maxOff = 0;
  let rafId = 0;
  let dragPointer = null;
  let moved = false;
  let off0 = 0;
  let angle0 = 0;
  let prevRaw = 0;
  let prevTime = 0;
  let lastMoveTime = 0;
  let closeTimer = 0;
  let pointerStartX = 0;
  let pointerStartY = 0;
  let closeOnUp = false;

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

  function cancelLoop(){
    if(rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function catalogItems(){
    const catalog = window.RichEditorBlockCatalog;
    const source = typeof catalog?.items === "function" ? catalog.items() : [];
    return Array.isArray(source) ? source.filter(item => item && item.type) : [];
  }

  function haptic(type, style){
    try{
      const feedback = window.Telegram?.WebApp?.HapticFeedback;
      if(type === "selectionChanged") feedback?.selectionChanged?.();
      else feedback?.[type]?.(style);
    }catch(_){}
  }

  function setVerticalSwipes(enabled){
    try{
      const webApp = window.Telegram?.WebApp;
      if(enabled) webApp?.enableVerticalSwipes?.();
      else webApp?.disableVerticalSwipes?.();
    }catch(_){}
  }

  function ensureLayer(){
    if(layer) return;
    container = document.getElementById("editorView");
    plus = document.getElementById("addToolsBtn");
    if(!container || !plus) return;

    layer = document.createElement("div");
    layer.className = "radial-block-layer";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-label", "Add block");
    layer.hidden = true;

    nameBubble = document.createElement("div");
    nameBubble.className = "radial-block-name";
    nameBubble.setAttribute("aria-live", "polite");
    layer.appendChild(nameBubble);

    document.body.appendChild(layer);

    layer.addEventListener("pointerdown", onPointerDown);
    layer.addEventListener("pointermove", onPointerMove);
    layer.addEventListener("pointerup", onPointerUp);
    layer.addEventListener("pointercancel", onPointerUp);
    layer.addEventListener("wheel", onWheel, {passive:false});
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onGeometryChange, {passive:true});
    window.visualViewport?.addEventListener("resize", onGeometryChange, {passive:true});
  }

  function onGeometryChange(){
    if(!isOpen || isOpening) return;
    geometry();
    render(off);
  }

  function buildButtons(){
    if(!layer) return;
    for(const button of buttons) button.remove();
    buttons = [];
    items = catalogItems();
    maxOff = Math.max(0,(items.length - 1) * geometryStep - 80);

    for(let i=0;i<items.length;i++){
      const item = items[i];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "radial-block-circle";
      button.dataset.index = String(i);
      button.setAttribute("aria-label", item.label);
      button.innerHTML = window.MiniAppIcons?.markup?.(item.icon) || "";
      button.addEventListener("pointerdown", event => event.stopPropagation());
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        if(moved || isOpening || chosen >= 0) return;
        selectItem(i);
      });
      layer.appendChild(button);
      buttons.push(button);
    }
  }

  function rub(value){
    if(value < 0) return value * 0.35;
    if(value > maxOff) return maxOff + (value - maxOff) * 0.35;
    return value;
  }

  function snapOff(index){
    return clamp(index * geometryStep + BASE - FOCUS,0,maxOff);
  }

  function nearest(value){
    if(items.length < 1) return 0;
    let best = 0;
    let distance = Infinity;
    for(let i=0;i<items.length;i++){
      const candidate = snapOff(i);
      const next = Math.abs(candidate - value);
      if(next < distance){
        distance = next;
        best = i;
      }
    }
    return best;
  }

  function geometry(){
    if(!container) container = document.getElementById("editorView");
    if(!plus) plus = document.getElementById("addToolsBtn");
    if(!container || !plus) return;

    const bounds = layer?.getBoundingClientRect?.() || container.getBoundingClientRect();
    const plusBounds = plus.getBoundingClientRect();
    cx = plusBounds.left + plusBounds.width / 2 - bounds.left;
    cy = Math.max(136, plusBounds.top + plusBounds.height / 2 - bounds.top - 64);
    dir = cx > bounds.width / 2 ? -1 : 1;

    const viewportHeight = window.visualViewport?.height || window.innerHeight || bounds.height;
    const availableHeight = Math.max(88,cy - 24);
    const availableSide = dir === -1 ? cx - 24 : bounds.width - cx - 24;
    geometryR = R;
    if(viewportHeight < 540 || availableHeight < R + 24 || availableSide < R + 24) geometryR = 88;
    geometryR = clamp(geometryR,88,R);
    geometryStep = geometryR < R ? 26 : STEP;
    maxOff = items.length > 0 ? Math.max(0,(items.length - 1) * geometryStep - 80) : 0;
  }

  function angleAt(x,y){
    const dx = dir * (x - cx);
    const dy = -(y - cy);
    return Math.atan2(dx,dy) * 180 / Math.PI;
  }

  function render(displayOff){
    if(!layer) return;
    let focusIndex = -1;
    let focusDistance = Infinity;

    for(let i=0;i<buttons.length;i++){
      const button = buttons[i];
      if(chosen === i) continue;
      const p = BASE + i * geometryStep - displayOff;
      const visible = p >= MIN && p <= MAX;
      let transparency = 0;
      if(visible){
        const edge = p < MIN + 18 ? (p - MIN) / 18 :
          p > MAX - 18 ? (MAX - p) / 18 : 1;
        transparency = clamp(edge,0,1);
      }
      const g = Math.exp(-Math.pow((p - FOCUS)/24,2));
      const scale = 0.88 + 0.3 * g;
      const radians = p * Math.PI / 180;
      const x = dir * geometryR * Math.sin(radians);
      const y = -geometryR * Math.cos(radians);
      const distance = Math.abs(p - FOCUS);
      if(visible && distance < focusDistance){
        focusDistance = distance;
        focusIndex = i;
      }
      button.style.left = `${cx - 24}px`;
      button.style.top = `${cy - 24}px`;
      button.style.transform = `translate3d(${x}px,${y}px,0) scale(${scale})`;
      button.style.opacity = String(transparency);
      button.style.pointerEvents = transparency > 0.5 ? "auto" : "none";
      button.setAttribute("aria-hidden", transparency > 0.5 ? "false" : "true");
      button.classList.toggle("on",false);
      const icon = button.querySelector(".miniapp-svg-icon");
      if(icon) icon.style.transform = `rotate(${clamp(-vel * 90,-35,35)}deg)`;
    }

    if(focusIndex >= 0){
      const button = buttons[focusIndex];
      button.classList.add("on");
      if(ch !== focusIndex){
        const previous = ch;
        ch = focusIndex;
        if(previous >= 0) haptic("selectionChanged");
        nameBubble.textContent = items[focusIndex]?.label || "";
        nameBubble.classList.add("is-visible");
        nameBubble.style.left = `${cx}px`;
        nameBubble.style.top = `${Math.max(76,cy - geometryR - 52)}px`;
      }
    }else{
      nameBubble.classList.remove("is-visible");
    }
  }

  function openingLoop(start){
    const now = performance.now();
    const elapsed = now - start;
    const D = 340;
    const S = 38;
    isOpening = true;
    for(let i=0;i<buttons.length;i++){
      const button = buttons[i];
      if(chosen === i) continue;
      const p = BASE + i * geometryStep - off;
      const rk = clamp((p - MIN)/geometryStep,0,5);
      const delay = rk * S;
      const xProgress = clamp((elapsed - delay)/D,0,1);
      const a = 1 - Math.pow(1 - xProgress,3);
      const radians = p * Math.PI / 180;
      const spiral = p - (1 - a) * 112;
      const spiralRadians = spiral * Math.PI / 180;
      const openingR = geometryR * (0.18 + 0.82 * a);
      const x = dir * openingR * Math.sin(spiralRadians);
      const y = -openingR * Math.cos(spiralRadians);
      const opacity = clamp(a * 2,0,1) * (p >= MIN && p <= MAX ? 1 : 0);
      button.style.left = `${cx - 24}px`;
      button.style.top = `${cy - 24}px`;
      button.style.transform = `translate3d(${x}px,${y}px,0) scale(${0.5 + 0.5 * a})`;
      button.style.opacity = String(opacity);
      button.style.pointerEvents = "none";
    }
    if(elapsed < D + 5 * S){
      rafId = requestAnimationFrame(() => openingLoop(start));
    }else{
      rafId = 0;
      isOpening = false;
      for(const button of buttons) button.classList.add("anim");
      render(off);
    }
  }

  function closeReverse(){
    cancelLoop();
    clearTimeout(closeTimer);
    const start = performance.now();
    const D = 220;
    const S = 24;
    if(reducedMotion()){
      finishClose();
      return;
    }
    isOpening = true;
    for(const button of buttons) button.classList.remove("anim");
    plus?.classList.remove("radial-is-open");
    plus?.classList.add("radial-is-closing");

    function loop(){
      const elapsed = performance.now() - start;
      for(let i=0;i<buttons.length;i++){
        const button = buttons[i];
        if(chosen === i) continue;
        const p = BASE + i * geometryStep - off;
        const rk = clamp((p - MIN)/geometryStep,0,5);
        const delay = (5 - rk) * S;
        const xProgress = clamp((elapsed - delay)/D,0,1);
        const a = 1 - Math.pow(xProgress,3);
        const radians = p * Math.PI / 180;
        const openingR = geometryR * (0.18 + 0.82 * a);
        const x = dir * openingR * Math.sin(radians);
        const y = -openingR * Math.cos(radians);
        button.style.transform = `translate3d(${x}px,${y}px,0) scale(${0.5 + 0.5 * a})`;
        button.style.opacity = String(clamp(a * 2,0,1));
        button.style.pointerEvents = "none";
      }
      if(elapsed < D + 5 * S){
        rafId = requestAnimationFrame(loop);
      }else{
        finishClose();
      }
    }
    rafId = requestAnimationFrame(loop);
  }

  function finishClose(){
    cancelLoop();
    clearTimeout(closeTimer);
    isOpen = false;
    isOpening = false;
    mode = "";
    chosen = -1;
    ch = -1;
    vel = 0;
    if(layer){
      for(const button of buttons){
        button.style.opacity = "0";
        button.style.pointerEvents = "none";
        button.classList.remove("anim","on");
      }
      layer.classList.remove("is-open","is-reduced");
      layer.hidden = true;
    }
    nameBubble?.classList.remove("is-visible");
    plus?.classList.remove("radial-is-open","radial-is-closing");
    plus?.setAttribute("aria-expanded","false");
    document.documentElement.classList.remove("radial-menu-open");
    setVerticalSwipes(true);
  }

  function open(){
    ensureLayer();
    if(!layer || isOpen) return;
    items = catalogItems();
    layer.hidden = false;
    layer.classList.remove("is-open","is-reduced");
    geometry();
    buildButtons();
    geometry();
    off = 0;
    raw = 0;
    vel = 0;
    mode = "";
    chosen = -1;
    ch = -1;
    isOpen = true;
    isOpening = true;
    document.documentElement.classList.add("radial-menu-open");
    layer.hidden = false;
    layer.classList.toggle("is-reduced",reducedMotion());
    requestAnimationFrame(() => {
      layer.classList.add("is-open");
      plus?.classList.remove("radial-is-closing");
      plus?.classList.add("radial-is-open");
      plus?.setAttribute("aria-expanded","true");
      setVerticalSwipes(false);
      haptic("impactOccurred","light");
      if(reducedMotion()){
        for(const button of buttons) button.classList.add("anim");
        isOpening = false;
        render(off);
        return;
      }
      cancelLoop();
      for(const button of buttons) button.classList.remove("anim");
      openingLoop(performance.now());
    });
  }

  function close(){
    if(!isOpen) return;
    if(isOpening){
      cancelLoop();
      closeReverse();
      return;
    }
    closeReverse();
  }

  function onPointerDown(event){
    if(!isOpen || isOpening) return;
    if(event.target.closest?.(".radial-block-circle")) return;
    cancelLoop();
    dragPointer = event.pointerId;
    moved = false;
    pointerStartX = event.clientX;
    pointerStartY = event.clientY;
    closeOnUp = event.target === layer;
    off0 = off;
    const rect = layer.getBoundingClientRect();
    angle0 = angleAt(event.clientX - rect.left,event.clientY - rect.top);
    prevRaw = off;
    prevTime = performance.now();
    lastMoveTime = prevTime;
    try{layer.setPointerCapture?.(event.pointerId);}catch(_){}
  }

  function onPointerMove(event){
    if(dragPointer !== event.pointerId || isOpening) return;
    if(Math.hypot(event.clientX - pointerStartX,event.clientY - pointerStartY) >= 6) moved = true;
    const rect = layer.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const now = performance.now();
    const angle = angleAt(x,y);
    const startDistance = angle0;
    const delta = angle - startDistance;
    raw = off0 - delta;
    if(Math.abs(delta) >= 6) moved = true;
    off = rub(raw);
    const dt = Math.max(1,now - prevTime);
    vel = vel * 0.42 + ((raw - prevRaw)/dt) * 0.58;
    prevRaw = raw;
    prevTime = now;
    lastMoveTime = now;
    if(reducedMotion()){
      off = snapOff(nearest(clamp(raw,0,maxOff)));
      raw = off;
    }
    render(off);
  }

  function onPointerUp(event){
    if(dragPointer !== event.pointerId) return;
    try{layer.releasePointerCapture?.(event.pointerId);}catch(_){}
    dragPointer = null;
    if(performance.now() - lastMoveTime > 80) vel = 0;
    if(reducedMotion()){
      off = snapOff(nearest(clamp(raw,0,maxOff)));
      raw = off;
      if(!moved && closeOnUp) close();
      moved = false;
      render(off);
      return;
    }
    if(moved){
      setTimeout(() => {moved = false;},0);
      startFling();
    }else{
      if(closeOnUp) close();
      moved = false;
    }
  }

  function startFling(){
    if(!isOpen || isOpening) return;
    cancelLoop();

    function frame(){
      const dt = 16;
      raw += vel * dt;
      vel *= 0.925;
      if(raw < 0 || raw > maxOff){
        vel *= 0.8;
        const bounded = clamp(raw,0,maxOff);
        raw += (bounded - raw) * 0.2;
      }
      off = rub(raw);
      render(off);
      if(Math.abs(vel) < 0.008){
        vel = 0;
        raw = snapOff(nearest(clamp(raw,0,maxOff)));
        off = rub(raw);
        settle();
        return;
      }
      rafId = requestAnimationFrame(frame);
    }
    rafId = requestAnimationFrame(frame);
  }

  function settle(){
    if(!isOpen) return;
    cancelLoop();
    function frame(){
      off += (raw - off) * 0.32;
      if(Math.abs(raw - off) < 0.04){
        off = raw;
        render(off);
        rafId = 0;
        return;
      }
      render(off);
      rafId = requestAnimationFrame(frame);
    }
    rafId = requestAnimationFrame(frame);
  }

  function onWheel(event){
    if(!isOpen || isOpening || items.length < 1) return;
    event.preventDefault();
    cancelLoop();
    const direction = event.deltaY > 0 ? 1 : -1;
    const index = nearest(clamp(raw,0,maxOff));
    const next = clamp(index + direction,0,items.length - 1);
    raw = snapOff(next);
    if(reducedMotion()){
      off = raw;
      render(off);
    }else{
      settle();
    }
  }

  function selectItem(index){
    if(!isOpen || index < 0 || index >= items.length) return;
    chosen = index;
    ch = index;
    haptic("impactOccurred","light");
    const button = buttons[index];
    if(button){
      button.classList.remove("anim");
      button.style.transition = "transform 200ms ease,opacity 200ms ease";
      button.style.transform = (button.style.transform || "").replace(/scale\([^)]+\)/,"scale(1.6)");
      button.style.opacity = "0";
      button.style.pointerEvents = "none";
    }
    try{
      window.RichEditorBlockCatalog?.add?.(items[index].type);
    }catch(error){
      console.error("Radial block selection failed",error);
      try{
        window.RichMiniAppErrors?.report?.(error,{
          source:"radial_block_menu.select",
          block_type:String(items[index]?.type || ""),
        });
      }catch(_){}
    }
    closeTimer = window.setTimeout(closeReverse,140);
  }

  function onKeyDown(event){
    if(!isOpen) return;
    if(event.key === "Escape"){
      event.preventEvent?.();
      event.preventDefault();
      close();
      return;
    }
    if(event.key === "Enter" && ch >= 0){
      event.preventDefault();
      selectItem(ch);
      return;
    }
    if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const current = ch >= 0 ? ch : nearest(clamp(off,0,maxOff));
    const reverse = dir === -1 ? -1 : 1;
    let next = current;
    if(event.key === "ArrowRight") next += reverse;
    if(event.key === "ArrowLeft") next -= reverse;
    if(event.key === "ArrowUp") next -= 1;
    if(event.key === "ArrowDown") next += 1;
    next = clamp(next,0,items.length - 1);
    raw = snapOff(next);
    if(reducedMotion()){
      off = raw;
      render(off);
    }else{
      settle();
    }
  }

  plus?.setAttribute?.("aria-expanded","false");

  window.RadialBlockMenu = Object.freeze({
    open,
    close,
    isOpen: () => isOpen,
  });

  document.addEventListener("DOMContentLoaded",ensureLayer);
})();
