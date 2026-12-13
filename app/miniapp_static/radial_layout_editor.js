(() => {
  "use strict";

  let layer = null;
  let closeButton = null;
  let nameBubble = null;
  let dragging = null;
  let startX = 0;
  let startY = 0;
  let itemStartX = 0;
  let itemStartY = 0;
  let items = [];
  let isOpen = false;

  const storageKey = "rich_customize_radial_layout_v1";

  function getPositions(){
    try{
      return JSON.parse(localStorage.getItem(storageKey) || "{}");
    }catch(_){
      return {};
    }
  }

  function savePositions(){
    const positions = {};
    for(const item of items){
      const rect = item.getBoundingClientRect();
      positions[item.dataset.layoutId] = {
        left: rect.left,
        top: rect.top,
      };
    }
    localStorage.setItem(storageKey,JSON.stringify(positions));
  }

  function catalog(){
    const source = window.RichEditorBlockCatalog?.items?.();
    return Array.isArray(source) ? source.slice(0,16) : [];
  }

  function ensure(){
    if(layer) return;
    const send = document.getElementById("sendBtn");
    if(!send) return;

    layer = document.createElement("div");
    layer.className = "radial-layout-layer";

    nameBubble = document.createElement("div");
    nameBubble.className = "radial-layout-name";
    nameBubble.dataset.layoutId = "name";
    nameBubble.textContent = "عنوان";

    closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "radial-layout-close";
    closeButton.dataset.layoutId = "close";
    closeButton.setAttribute("aria-label","إغلاق قائمة البلوكات");

    layer.append(nameBubble,closeButton);

    const blocks = catalog();
    blocks.forEach((item,index)=>{
      const button = document.createElement("button");
      button.type = "button";
      button.className = "radial-layout-block" + (index === 0 ? " on" : "");
      button.dataset.layoutId = "block-" + index;
      button.dataset.label = item.label;
      button.setAttribute("aria-label",item.label);
      button.innerHTML = window.MiniAppIcons?.markup?.(item.icon) || "";
      button.addEventListener("click",event=>{
        event.preventDefault();
        event.stopPropagation();
        if(dragging) return;
        layer.querySelectorAll(".radial-layout-block").forEach(node=>node.classList.remove("on"));
        button.classList.add("on");
        nameBubble.textContent = item.label;
      });
      layer.appendChild(button);
    });

    document.body.appendChild(layer);
    items = [closeButton,nameBubble,...layer.querySelectorAll(".radial-layout-block")];

    const positions = getPositions();
    for(const item of items){
      const saved = positions[item.dataset.layoutId];
      if(saved) item.style.left = saved.left + "px";
      if(saved) item.style.top = saved.top + "px";
    }

    closeButton.addEventListener("click",event=>{
      event.preventDefault();
      event.stopPropagation();
      close();
    });

    for(const item of items){
      item.addEventListener("pointerdown",startDrag);
    }

    window.addEventListener("pointermove",moveDrag,{passive:false});
    window.addEventListener("pointerup",endDrag,{passive:true});
    window.addEventListener("resize",applyDefaults,{passive:true});
  }

  function applyDefaults(){
    if(!isOpen || !layer) return;
    const send = document.getElementById("sendBtn");
    if(!send) return;
    const rect = send.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top - 96;

    const saved = getPositions();
    if(saved.close || saved.name){
      if(saved.close){
        closeButton.style.left = saved.close.left + "px";
        closeButton.style.top = saved.close.top + "px";
      }
      if(saved.name){
        nameBubble.style.left = saved.name.left + "px";
        nameBubble.style.top = saved.name.top + "px";
      }
    }else{
      closeButton.style.left = (cx - 26) + "px";
      closeButton.style.top = (cy - 26) + "px";
      nameBubble.style.left = (cx - 44) + "px";
      nameBubble.style.top = (cy - 82) + "px";
    }

    const blocks = [...layer.querySelectorAll(".radial-layout-block")];
    blocks.forEach((block,index)=>{
      if(saved["block-" + index]){
        block.style.left = saved["block-" + index].left + "px";
        block.style.top = saved["block-" + index].top + "px";
        return;
      }
      const angle = -70 + index * (140 / Math.max(1,blocks.length - 1));
      const radius = 112;
      const x = cx + Math.sin(angle * Math.PI / 180) * radius;
      const y = cy - Math.cos(angle * Math.PI / 180) * radius;
      block.style.left = (x - 24) + "px";
      block.style.top = (y - 24) + "px";
    });
  }

  function startDrag(event){
    if(!isOpen) return;
    const item = event.currentTarget;
    dragging = item;
    startX = event.clientX;
    startY = event.clientY;
    const rect = item.getBoundingClientRect();
    itemStartX = rect.left;
    itemStartY = rect.top;
    item.classList.add("radial-layout-dragging");
    try{item.setPointerCapture?.(event.pointerId);}catch(_){}
  }

  function moveDrag(event){
    if(!dragging) return;
    event.preventDefault();
    dragging.style.left = (itemStartX + event.clientX - startX) + "px";
    dragging.style.top = (itemStartY + event.clientY - startY) + "px";
  }

  function endDrag(){
    if(!dragging) return;
    dragging.classList.remove("radial-layout-dragging");
    dragging = null;
    savePositions();
  }

  function open(){
    ensure();
    if(!layer || isOpen) return;
    isOpen = true;
    layer.classList.add("is-open");
    applyDefaults();
  }

  function close(){
    if(!isOpen) return;
    savePositions();
    isOpen = false;
    layer.classList.remove("is-open");
  }

  window.RadialLayoutEditor = Object.freeze({open,close,isOpen:()=>isOpen});
})();
