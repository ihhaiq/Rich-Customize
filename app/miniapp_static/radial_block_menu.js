(() => {
  "use strict";

  let isOpen = false;
  let isOpening = false;
  let chosen = 0;
  let layer = null;
  let track = null;
  let nameBubble = null;
  let plus = null;
  let container = null;
  let buttons = [];
  let items = [];
  let rafId = 0;
  let trackOffset = 0;
  let rawOffset = 0;
  let velocity = 0;
  let dragPointer = null;
  let dragStartX = 0;
  let dragStartOffset = 0;
  let lastDragX = 0;
  let lastDragTime = 0;
  let moved = false;
  let closeTimer = 0;

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  const cancelLoop = () => {
    if(rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  };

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
    layer.hidden = true;
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-label", "Add block");

    nameBubble = document.createElement("div");
    nameBubble.className = "radial-block-name";
    nameBubble.setAttribute("aria-live", "polite");

    track = document.createElement("div");
    track.className = "radial-block-track";
    track.setAttribute("aria-label", "Block types");

    layer.append(nameBubble, track);
    document.body.appendChild(layer);

    track.addEventListener("pointerdown", onTrackPointerDown);
    track.addEventListener("pointermove", onTrackPointerMove);
    track.addEventListener("pointerup", onTrackPointerUp);
    track.addEventListener("pointercancel", onTrackPointerUp);
    track.addEventListener("wheel", onWheel, {passive:false});
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onGeometryChange, {passive:true});
    window.visualViewport?.addEventListener("resize", onGeometryChange, {passive:true});
  }

  function onGeometryChange(){
    if(!isOpen) return;
    geometry();
  }

  function geometry(){
    if(!plus || !track || !nameBubble) return;
    const plusRect = plus.getBoundingRect?.() || plus.getBoundingClientRect();
    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const trackWidth = Math.min(380, Math.max(224, viewportWidth - 32));
    const plusCenterX = plusRect.left + plusRect.width / 2;
    const trackLeft = clamp(plusCenterX - trackWidth / 2,16,Math.max(16,viewportWidth - trackWidth - 16));
    const trackTop = Math.max(96,plusRect.top - 92);

    track.style.width = `${trackWidth}px`;
    track.style.left = `${trackLeft}px`;
    track.style.top = `${trackTop}px`;
    nameBubble.style.left = `${plusCenterX}px`;
    nameBubble.style.top = `${Math.max(44,plusRect.top - 48)}px`;
  }

  function buildButtons(){
    if(!track) return;
    for(const button of buttons) button.remove();
    buttons = [];
    items = catalogItems();

    items.forEach((item,index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "radial-block-circle";
      button.dataset.index = String(index);
      button.setAttribute("aria-label", item.label);
      button.innerHTML = window.MiniAppIcons?.markup?.(item.icon) || "";
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        if(moved || isOpening) return;
        selectItem(index);
      });
      track.appendChild(button);
      buttons.push(button);
    });

    chosen = clamp(chosen,0,Math.max(0,items.length - 1));
    rawOffset = chosen * -60;
    trackOffset = rawOffset;
  }

  function nearestIndex(offset){
    if(!items.length) return 0;
    return clamp(Math.round(-offset / 60),0,items.length - 1);
  }

  function render(){
    if(!track) return;
    const visibleWidth = track.clientWidth;
    const center = visibleWidth / 2;
    for(let i=0;i<buttons.length;i++){
      const x = center - 24 + i * 60 + trackOffset;
      const distance = Math.abs(x + 24 - center);
      const scale = clamp(1.18 - distance / 520,0.88,1.18);
      const opacity = distance > visibleWidth * 0.48 ? 0 : 1;
      const button = buttons[i];
      button.style.transform = `translate3d(${x - (center - 24)}px,0,0) scale(${scale})`;
      button.style.opacity = String(opacity);
      button.style.pointerEvents = opacity ? "auto" : "none";
      button.setAttribute("aria-hidden", opacity ? "false" : "true");
      button.classList.toggle("on",i === chosen);
      const icon = button.querySelector(".miniapp-svg-icon");
      if(icon) icon.style.transform = `rotate(${clamp(-velocity * 30,-18,18)}deg)`;
    }
    if(items[chosen]){
      nameBubble.textContent = items[chosen].label;
      nameBubble.classList.add("is-visible");
    }else{
      nameBubble.classList.remove("is-visible");
    }
  }

  function settle(){
    cancelLoop();
    function frame(){
      const target = nearestIndex(trackOffset) * -60;
      trackOffset += (target - trackOffset) * (reducedMotion() ? 1 : 0.28);
      rawOffset = trackOffset;
      if(Math.abs(target - trackOffset) < 0.5){
        trackOffset = target;
        chosen = nearestIndex(trackOffset);
        render();
        rafId = 0;
        return;
      }
      chosen = nearestIndex(trackOffset);
      render();
      rafId = requestAnimationFrame(frame);
    }
    if(reducedMotion()){
      chosen = nearestIndex(trackOffset);
      trackOffset = chosen * -60;
      render();
    }else{
      rafId = requestAnimationFrame(frame);
    }
  }

  function open(){
    ensureLayer();
    if(!layer || isOpen) return;
    items = catalogItems();
    chosen = 0;
    buildButtons();
    layer.hidden = false;
    isOpen = true;
    isOpening = true;
    geometry();
    render();
    document.documentElement.classList.add("radial-menu-open");
    layer.classList.remove("is-closing");
    layer.classList.add("is-open");
    plus?.classList.remove("radial-is-closing");
    plus?.classList.add("radial-is-open");
    plus?.setAttribute("aria-expanded","true");
    setVerticalSwipes(false);
    haptic("impactOccurred","light");

    if(reducedMotion()){
      isOpening = false;
      return;
    }
    const start = performance.now();
    function fadeIn(){
      const elapsed = performance.now() - start;
      const progress = clamp(elapsed / 180,0,1);
      const eased = 1 - Math.pow(1 - progress,3);
      track.style.opacity = String(eased);
      track.style.transform = `translate3d(0,${16 * (1 - eased)}px,0) scale(${0.94 + eased * 0.06})`;
      for(let i=0;i<buttons.length;i++){
        const delay = i * 24;
        const local = clamp((elapsed - delay) / 180,0,1);
        buttons[i].style.opacity = String(local);
        if(items[i]) buttons[i].style.pointerEvents = local > 0.55 ? "auto" : "none";
      }
      if(progress < 1){
        rafId = requestAnimationFrame(fadeIn);
      }else{
        isOpening = false;
        render();
      }
    }
    fadeIn();
  }

  function close(){
    if(!isOpen) return;
    cancelLoop();
    clearTimeout(closeTimer);
    isOpening = false;
    layer?.classList.remove("is-open");
    layer?.classList.add("is-closing");
    plus?.classList.remove("radial-is-open");
    plus?.classList.add("radial-is-closing");

    if(reducedMotion()){
      finishClose();
      return;
    }
    const start = performance.now();
    function fadeOut(){
      const elapsed = performance.now() - start;
      const progress = clamp(elapsed / 140,0,1);
      const eased = 1 - Math.pow(progress,3);
      track.style.opacity = String(eased);
      track.style.transform = `translate3d(0,${12 * progress}px,0) scale(${1 - progress * 0.06})`;
      if(progress < 1){
        rafId = requestAnimationFrame(fadeOut);
      }else{
        finishClose();
      }
    }
    fadeOut();
  }

  function finishClose(){
    cancelLoop();
    clearTimeout(closeTimer);
    isOpen = false;
    isOpening = false;
    dragPointer = null;
    velocity = 0;
    track.style.opacity = "0";
    track.style.transform = "none";
    nameBubble?.classList.remove("is-visible");
    layer.hidden = true;
    layer.classList.remove("is-open","is-closing");
    plus?.classList.remove("radial-is-open","radial-is-closing");
    plus?.setAttribute("aria-expanded","false");
    document.documentElement.classList.remove("radial-menu-open");
    setVerticalSwipes(true);
  }

  function onTrackPointerDown(event){
    if(!isOpen || isOpening) return;
    if(event.target.closest?.("button") && event.target.closest("button") !== track) {
      if(Math.abs(event.clientX - dragStartX) < 6) return;
    }
    dragPointer = event.pointerId;
    moved = false;
    dragStartX = event.clientX;
    dragStartOffset = trackOffset;
    lastDragX = event.clientX;
    lastDragTime = performance.now();
    cancelLoop();
    try{track.setPointerCapture?.(event.pointerId);}catch(_){}
  }

  function onTrackPointerMove(event){
    if(dragPointer !== event.pointerId || isOpening) return;
    const now = performance.now();
    const dx = event.clientX - dragStartX;
    if(Math.abs(dx) >= 6) moved = true;
    trackOffset = dragStartOffset + dx;
    rawOffset = trackOffset;
    const dt = Math.max(1,now - lastDragTime);
    velocity = velocity * 0.35 + ((event.clientX - lastDragX)/dt) * 0.65;
    lastDragX = event.clientX;
    lastDragTime = now;
    chosen = nearestIndex(trackOffset);
    render();
  }

  function onTrackPointerUp(event){
    if(dragPointer !== event.pointerId) return;
    try{track.releasePointerCapture?.(event.pointerId);}catch(_){}
    dragPointer = null;
    if(performance.now() - lastDragTime > 80) velocity = 0;
    if(!moved){
      return;
    }
    const target = nearestIndex(trackOffset);
    trackOffset = target * -60;
    chosen = target;
    if(reducedMotion()){
      render();
    }else{
      settle();
    }
    setTimeout(() => {moved = false;},0);
  }

  function onWheel(event){
    if(!isOpen || isOpening) return;
    event.preventDefault();
    cancelLoop();
    const direction = event.deltaY > 0 ? 1 : -1;
    chosen = clamp(chosen + direction,0,items.length - 1);
    trackOffset = chosen * -60;
    if(reducedMotion()){
      render();
    }else{
      settle();
    }
  }

  function selectItem(index){
    if(!isOpen || index < 0 || index >= items.length) return;
    chosen = index;
    haptic("impactOccurred","light");
    const button = buttons[index];
    if(button){
      button.style.transform = "translate3d(" + ((track.clientWidth / 2 - 24) - (index * 60 + trackOffset)) + "px,0,0) scale(1.32)";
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
    closeTimer = setTimeout(close,140);
  }

  function onKeyDown(event){
    if(!isOpen) return;
    if(event.key === "Escape"){
      event.preventDefault();
      close();
      return;
    }
    if(event.key === "Enter"){
      event.preventDefault();
      selectItem(chosen);
      return;
    }
    if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const delta = ["ArrowRight","ArrowDown"].includes(event.key) ? 1 : -1;
    chosen = clamp(chosen + delta,0,items.length - 1);
    trackOffset = chosen * -60;
    settle();
  }

  window.RadialBlockMenu = Object.freeze({
    open,
    close,
    isOpen: () => isOpen,
  });

  document.addEventListener("DOMContentLoaded",ensureLayer);
})();
