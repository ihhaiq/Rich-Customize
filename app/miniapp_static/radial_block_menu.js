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
  let chosen = -1;
  let chosenIndex = -1;
  let layer = null;
  let dragZone = null;
  let nameBubble = null;
  let plus = null;
  let send = null;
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
  let dragMoved = false;
  let off0 = 0;
  let angle0 = 0;
  let prevRaw = 0;
  let prevTime = 0;
  let lastMoveTime = 0;
  let closeTimer = 0;
  let plusRestRect = null;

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
    plus = document.getElementById("addToolsBtn");
    send = document.getElementById("sendBtn");
    if(!plus || !send) return;

    layer = document.createElement("div");
    layer.className = "radial-block-layer";
    layer.hidden = true;
    layer.setAttribute("aria-hidden","true");

    dragZone = document.createElement("div");
    dragZone.className = "radial-block-drag-zone";
    dragZone.setAttribute("aria-hidden","true");

    nameBubble = document.createElement("div");
    nameBubble.className = "radial-block-name";
    nameBubble.setAttribute("aria-live","polite");

    layer.append(dragZone,nameBubble);
    document.body.appendChild(layer);

    layer.addEventListener("pointerdown", onBackdropPointerDown);
    dragZone.addEventListener("pointerdown", onDragPointerDown);
    dragZone.addEventListener("pointermove", onDragPointerMove);
    dragZone.addEventListener("pointerup", onDragPointerUp);
    dragZone.addEventListener("pointercancel", onDragPointerUp);
    dragZone.addEventListener("wheel", onWheel, {passive:false});
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onGeometryChange, {passive:true});
    window.visualViewport?.addEventListener("resize", onGeometryChange, {passive:true});
  }

  function onGeometryChange(){
    if(!isOpen) return;
    geometry();
    if(!isOpening) render(off);
  }

  function buildButtons(){
    if(!dragZone) return;
    for(const button of buttons) button.remove();
    buttons = [];
    items = catalogItems();

    items.forEach((item,index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "radial-block-circle";
      button.dataset.index = String(index);
      button.setAttribute("aria-label",item.label);
      button.innerHTML = window.MiniAppIcons?.markup?.(item.icon) || "";
      button.addEventListener("pointerdown", event => event.stopPropagation());
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        if(dragMoved || isOpening) return;
        selectItem(index);
      });
      dragZone.appendChild(button);
      buttons.push(button);
    });
  }

  function geometry(){
    if(!layer || !plus || !send || !dragZone) return;
    const sendRect = send.getBoundingClientRect();
    cx = sendRect.left + sendRect.width / 2;
    cy = sendRect.top - 54;
    dir = document.documentElement.dir === "rtl" ? -1 : 1;

    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const availableAbove = cy - 24;
    const availableSide = cx;
    geometryR = R;
    if(viewportHeight < 540 || availableAbove < R + 24 || availableSide < R + 24) geometryR = 88;
    geometryR = clamp(geometryR,88,R);
    geometryStep = geometryR < R ? 26 : STEP;
    maxOff = items.length > 0 ? Math.max(0,(items.length - 1) * geometryStep - 80) : 0;

    const zoneSize = Math.min(viewportWidth - 24, geometryR * 2 + 128);
    dragZone.style.width = `${zoneSize}px`;
    dragZone.style.height = `${geometryR + 96}px`;
    dragZone.style.left = `${cx - zoneSize / 2}px`;
    dragZone.style.top = `${Math.max(12,cy - geometryR - 48)}px`;

    if(!plusRestRect) plusRestRect = plus.getBoundingClientRect();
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
    if(!items.length) return 0;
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
      const zoneRect = dragZone.getBoundingClientRect();
      const localCx = cx - zoneRect.left;
      const localCy = cy - zoneRect.top;
      const p = BASE + i * geometryStep - displayOff;
      const visible = p >= MIN && p <= MAX;
      let opacity = 0;
      if(visible){
        const edge = p < MIN + 18 ? (p - MIN) / 18 :
          p > MAX - 18 ? (MAX - p) / 18 : 1;
        opacity = clamp(edge,0,1);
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
      button.style.left = `${localCx - 24}px`;
      button.style.top = `${localCy - 24}px`;
      button.style.transform = `translate3d(${x}px,${y}px,0) scale(${scale})`;
      button.style.opacity = String(opacity);
      button.style.pointerEvents = opacity > 0.5 ? "auto" : "none";
      button.setAttribute("aria-hidden",opacity > 0.5 ? "false" : "true");
      button.classList.remove("on");
      const icon = button.querySelector(".miniapp-svg-icon");
      if(icon) icon.style.transform = `rotate(${clamp(-vel * 90,-18,18)}deg)`;
    }

    if(focusIndex >= 0){
      const previousIndex = chosenIndex;
      chosen = focusIndex;
      chosenIndex = focusIndex;
      const button = buttons[focusIndex];
      button.classList.add("on");
      if(items[focusIndex]){
        nameBubble.textContent = items[focusIndex].label;
        nameBubble.classList.add("is-visible");
        nameBubble.style.left = `${cx}px`;
        nameBubble.style.top = `${Math.max(12,cy - 106)}px`;
      }
      if(previousIndex >= 0 && previousIndex !== focusIndex) haptic("selectionChanged");
    }else{
      nameBubble.classList.remove("is-visible");
    }
  }

  function openingLoop(start){
    const elapsed = performance.now() - start;
    const D = 240;
    const S = 24;
    isOpening = true;

    for(let i=0;i<buttons.length;i++){
      const button = buttons[i];
      const zoneRect = dragZone.getBoundingClientRect();
      const localCx = cx - zoneRect.left;
      const localCy = cy - zoneRect.top;
      const p = BASE + i * geometryStep - off;
      const rk = clamp((p - MIN)/geometryStep,0,5);
      const progress = clamp((elapsed - rk * S)/D,0,1);
      const a = 1 - Math.pow(1 - progress,3);
      const spiral = p - (1 - a) * 112;
      const radians = spiral * Math.PI / 180;
      const openingR = geometryR * (0.2 + 0.8 * a);
      const x = dir * openingR * Math.sin(radians);
      const y = -openingR * Math.cos(radians);
      button.style.left = `${localCx - 24}px`;
      button.style.top = `${localCy - 24}px`;
      button.style.transform = `translate3d(${x}px,${y}px,0) scale(${0.5 + 0.5 * a})`;
      button.style.opacity = String(clamp(a * 2,0,1) * (p >= MIN && p <= MAX ? 1 : 0));
      button.style.pointerEvents = "none";
    }

    if(elapsed < D + 5 * S){
      rafId = requestAnimationFrame(() => openingLoop(start));
    }else{
      rafId = 0;
      isOpening = false;
      render(off);
    }
  }

  function closeReverse(){
    cancelLoop();
    clearTimeout(closeTimer);
    const start = performance.now();
    const D = 160;
    const S = 18;

    if(reducedMotion()){
      finishClose();
      return;
    }

    function loop(){
      const elapsed = performance.now() - start;
      for(let i=0;i<buttons.length;i++){
        const button = buttons[i];
        const zoneRect = dragZone.getBoundingClientRect();
        const localCx = cx - zoneRect.left;
        const localCy = cy - zoneRect.top;
        const p = BASE + i * geometryStep - off;
        const rk = clamp((p - MIN)/geometryStep,0,5);
        const progress = clamp((elapsed - (5 - rk) * S)/D,0,1);
        const a = 1 - Math.pow(progress,3);
        const radians = p * Math.PI / 180;
        const x = dir * geometryR * a * Math.sin(radians);
        const y = -geometryR * a * Math.cos(radians);
        button.style.left = `${localCx - 24}px`;
        button.style.top = `${localCy - 24}px`;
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

  function open(){
    ensureLayer();
    if(!layer || isOpen) return;
    items = catalogItems();
    buildButtons();
    geometry();
    off = 0;
    raw = 0;
    vel = 0;
    chosen = -1;
    chosenIndex = -1;
    isOpen = true;
    isOpening = true;
    layer.hidden = false;
    layer.setAttribute("aria-hidden","false");
    layer.classList.remove("is-closing");
    layer.classList.add("is-open");
    document.documentElement.classList.add("radial-menu-open");
    setVerticalSwipes(false);

    plusRestRect = plus?.getBoundingClientRect?.() || plusRestRect;
    plus?.classList.add("radial-is-open");
    plus?.style.setProperty("position","fixed","important");
    plus?.style.setProperty("left",`${plusRestRect.left}px`,"important");
    plus?.style.setProperty("top",`${plusRestRect.top}px`,"important");
    plus?.style.setProperty("z-index","1202","important");
    plus?.setAttribute("aria-expanded","true");
    haptic("impactOccurred","light");

    requestAnimationFrame(() => {
      plus?.style.setProperty("left",`${cx - 26}px`,"important");
      plus?.style.setProperty("top",`${cy - 26}px`,"important");
    });

    if(reducedMotion()){
      isOpening = false;
      render(off);
    }else{
      cancelLoop();
      openingLoop(performance.now());
    }
  }

  function close(){
    if(!isOpen) return;
    plus?.classList.remove("radial-is-open");
    plus?.classList.add("radial-is-closing");
    if(plusRestRect){
      plus?.style.setProperty("left",`${plusRestRect.left}px`,"important");
      plus?.style.setProperty("top",`${plusRestRect.top}px`,"important");
    }
    closeReverse();
  }

  function finishClose(){
    cancelLoop();
    clearTimeout(closeTimer);
    isOpen = false;
    isOpening = false;
    dragPointer = null;
    off = 0;
    raw = 0;
    vel = 0;
    chosen = -1;
    chosenIndex = -1;
    for(const button of buttons){
      button.style.opacity = "0";
      button.style.pointerEvents = "none";
      button.classList.remove("on");
    }
    nameBubble?.classList.remove("is-visible");
    layer.classList.remove("is-open","is-closing");
    layer.setAttribute("aria-hidden","true");
    layer.hidden = true;
    plus?.classList.remove("radial-is-open","radial-is-closing");
    plus?.setAttribute("aria-expanded","false");
    plus?.style.removeProperty("position");
    plus?.style.removeProperty("left");
    plus?.style.removeProperty("top");
    plus?.style.removeProperty("z-index");
    document.documentElement.classList.remove("radial-menu-open");
    setVerticalSwipes(true);
  }

  function onBackdropPointerDown(event){
    if(event.target !== layer) return;
    close();
  }

  function onDragPointerDown(event){
    if(!isOpen || isOpening) return;
    dragPointer = event.pointerId;
    dragMoved = false;
    angle0 = angleAt(event.clientX,event.clientY);
    off0 = off;
    prevRaw = off;
    prevTime = performance.now();
    lastMoveTime = prevTime;
    try{dragZone.setPointerCapture?.(event.pointerId);}catch(_){}
  }

  function onDragPointerMove(event){
    if(dragPointer !== event.pointerId || isOpening) return;
    const x = event.clientX;
    const y = event.clientY;
    const now = performance.now();
    const angle = angleAt(x,y);
    const delta = angle - angle0;
    if(Math.abs(delta) >= 6) dragMoved = true;
    raw = off0 - delta;
    off = rub(raw);
    const dt = Math.max(1,now - prevTime);
    vel = vel * 0.42 + ((raw - prevRaw)/dt) * 0.58;
    prevRaw = raw;
    prevTime = now;
    lastMoveTime = now;
    render(off);
  }

  function onDragPointerUp(event){
    if(dragPointer !== event.pointerId) return;
    try{dragZone.releasePointerCapture?.(event.pointerId);}catch(_){}
    dragPointer = null;
    if(performance.now() - lastMoveTime > 80) vel = 0;
    if(reducedMotion()){
      off = snapOff(nearest(clamp(raw,0,maxOff)));
      raw = off;
      render(off);
      dragMoved = false;
      return;
    }
    if(dragMoved){
      startFling();
      setTimeout(() => {dragMoved = false;},0);
    }else{
      dragMoved = false;
    }
  }

  function startFling(){
    cancelLoop();
    function frame(){
      raw += vel * 16;
      vel *= 0.925;
      if(raw < 0 || raw > maxOff){
        vel *= 0.8;
        raw += (clamp(raw,0,maxOff) - raw) * 0.2;
      }
      off = rub(raw);
      render(off);
      if(Math.abs(vel) < 0.008){
        vel = 0;
        raw = snapOff(nearest(clamp(raw,0,maxOff)));
        settle();
        return;
      }
      rafId = requestAnimationFrame(frame);
    }
    rafId = requestAnimationFrame(frame);
  }

  function settle(){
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
    if(!isOpen || isOpening) return;
    event.preventDefault();
    cancelLoop();
    const direction = event.deltaY > 0 ? 1 : -1;
    const index = clamp(nearest(clamp(raw,0,maxOff)) + direction,0,items.length - 1);
    raw = snapOff(index);
    off = raw;
    if(reducedMotion()) render(off);
    else settle();
  }

  function selectItem(index){
    if(!isOpen || index < 0 || index >= items.length) return;
    chosen = index;
    haptic("impactOccurred","light");
    const button = buttons[index];
    if(button){
      button.style.opacity = "0";
      button.style.pointerEvents = "none";
      button.style.transform += " scale(1.32)";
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
    closeTimer = setTimeout(closeReverse,140);
  }

  function onKeyDown(event){
    if(!isOpen) return;
    if(event.key === "Escape"){
      event.preventDefault();
      close();
      return;
    }
    if(event.key === "Enter" && chosenIndex >= 0){
      event.preventDefault();
      selectItem(chosenIndex);
      return;
    }
    if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const current = chosenIndex >= 0 ? chosenIndex : nearest(clamp(off,0,maxOff));
    const delta = ["ArrowRight","ArrowDown"].includes(event.key) ? 1 : -1;
    const next = clamp(current + delta,0,items.length - 1);
    raw = snapOff(next);
    off = raw;
    render(off);
  }

  plus?.setAttribute?.("aria-expanded","false");

  window.RadialBlockMenu = Object.freeze({
    open,
    close,
    isOpen: () => isOpen,
  });

  document.addEventListener("DOMContentLoaded",ensureLayer);
})();
