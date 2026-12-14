(() => {
  const ORBIT_TYPES = Object.freeze([
    "paragraph",
    "heading",
    "blockquote",
    "pullquote",
    "preformatted",
    "footer",
    "divider",
    "list",
    "details",
    "table",
    "photo",
    "video",
    "audio",
    "document",
    "buttons",
    "mathematical_expression",
  ]);
  const RADIUS = 152;
  const STEP = 21;
  const FOCUS = 50;
  const ITEM_COUNT = ORBIT_TYPES.length;
  const OPEN_DURATION = 280;
  const STAGGER = 28;
  const MAX_STAGGER = 5 * STAGGER;

  const fab = document.getElementById("addToolsBtn");
  const sendBtn = document.getElementById("sendBtn");
  if (!fab || typeof BLOCKS === "undefined" || typeof addBlock !== "function") return;

  const blockByType = new Map(BLOCKS.map(block => [block.type, block]));
  const missingTypes = ORBIT_TYPES.filter(type => !blockByType.has(type));
  if (missingTypes.length) {
    throw new Error(`Orbit block types are missing from BLOCKS: ${missingTypes.join(", ")}`);
  }

  const blockList = ORBIT_TYPES.map(type => blockByType.get(type));
  const fabHome = fab.parentElement;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const wrap = delta => ((delta + ITEM_COUNT / 2) % ITEM_COUNT + ITEM_COUNT) % ITEM_COUNT - ITEM_COUNT / 2;
  const easeOutCubic = value => 1 - Math.pow(1 - value, 3);
  const reducedMotion = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

  let position = 0;
  let velocity = 0;
  let mode = "idle";
  let focusedIndex = -1;
  let rafId = null;
  let isOpen = false;
  let dragging = false;
  let moved = false;
  let startItemIndex = -1;
  let startX = 0;
  let startY = 0;
  let startAngle = 0;
  let startPosition = 0;
  let previousPosition = 0;
  let lastMoveTime = 0;
  let suppressClickUntil = 0;
  let fabMotion = null;
  let centerX = 0;
  let centerY = 0;
  let inlineEndSign = 1;
  let itemElements = [];
  let itemCenters = [];

  const root = document.getElementById("editorView") || document.body;
  const scrim = document.createElement("div");
  scrim.className = "radial-scrim";
  scrim.setAttribute("aria-hidden", "true");
  const layer = document.createElement("div");
  layer.className = "radial-layer";
  layer.id = "radialBlockMenu";
  layer.setAttribute("role", "menu");
  layer.setAttribute("aria-label", "Block types");
  const label = document.createElement("div");
  label.className = "radial-label";
  label.setAttribute("aria-hidden", "true");
  root.append(scrim, layer, label);

  function hapticSelection() {
    const feedback = window.Telegram?.WebApp?.HapticFeedback;
    if (typeof feedback?.selectionChanged === "function") feedback.selectionChanged();
  }

  function setTgSwipes(disable) {
    const webApp = window.Telegram?.WebApp;
    if (!webApp) return;
    if (disable) webApp.disableVerticalSwipes?.();
    else webApp.enableVerticalSwipes?.();
  }

  function positionFabAboveSend() {
    if (!sendBtn) return;
    const viewport = window.visualViewport;
    const visibleLeft = Number(viewport?.offsetLeft || 0);
    const visibleWidth = Number(viewport?.width || window.innerWidth);
    const sendRect = sendBtn.getBoundingClientRect();
    const size = 52;
    const left = clamp(
      sendRect.left + sendRect.width / 2 - size / 2,
      visibleLeft + 12,
      visibleLeft + visibleWidth - size - 12,
    );
    const top = Math.max(Number(viewport?.offsetTop || 0) + 12, sendRect.top - size - 12);
    fab.classList.add("radial-fab-open");
    fab.style.left = `${Math.round(left)}px`;
    fab.style.top = `${Math.round(top)}px`;
  }

  function animateFabMovement(fromRect, toRect, duration) {
    if (
      reducedMotion()
      || typeof fab.animate !== "function"
      || !fromRect?.width
      || !toRect?.width
    ) return;
    fabMotion?.cancel();
    const animation = fab.animate([
      {
        transform: `translate3d(${fromRect.left - toRect.left}px,${fromRect.top - toRect.top}px,0) scale(.92)`,
      },
      {transform:"translate3d(0,0,0) scale(1)"},
    ], {duration,easing:"cubic-bezier(.2,.8,.2,1)"});
    fabMotion = animation;
    animation.onfinish = () => {
      if (fabMotion === animation) fabMotion = null;
    };
  }

  function resetFabPosition(restoreFocus) {
    fab.classList.remove("radial-fab-open");
    fab.style.left = "";
    fab.style.top = "";
    if (fabHome && fab.parentElement !== fabHome) {
      fabHome.insertBefore(fab, sendBtn?.parentElement === fabHome ? sendBtn : null);
    }
    if (restoreFocus) fab.focus({preventScroll:true});
  }

  function buildItems() {
    if (itemElements.length) return;
    itemElements = blockList.map((block, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.id = `radial-block-${block.type}`;
      button.className = "radial-item";
      button.setAttribute("role", "menuitem");
      button.setAttribute("aria-label", block.label || block.type);
      button.tabIndex = -1;
      if (window.MiniAppIcons?.mount) {
        window.MiniAppIcons.mount(button, block.icon || "generic");
      } else {
        button.textContent = (block.label || block.type).slice(0, 2);
      }
      button.addEventListener("click", event => {
        event.stopPropagation();
        if (event.detail === 0 && performance.now() >= suppressClickUntil && mode === "open") {
          selectBlock(index, button);
        }
      });
      layer.appendChild(button);
      return button;
    });
  }

  function computeGeometry() {
    const rect = fab.getBoundingClientRect();
    centerX = rect.left + rect.width / 2;
    centerY = rect.top + rect.height / 2;
    inlineEndSign = (document.documentElement.dir || "ltr") === "rtl" ? -1 : 1;
    itemElements.forEach(button => {
      button.style.left = `${centerX - 24}px`;
      button.style.top = `${centerY - 24}px`;
    });
    const labelX = centerX + inlineEndSign * 38;
    const labelY = centerY - 38;
    label.style.left = `${labelX}px`;
    label.style.top = `${labelY}px`;
  }

  function updateActiveItem(index) {
    if (index === focusedIndex) return;
    focusedIndex = index;
    const block = blockList[index];
    if (!block) return;
    label.textContent = block.label || block.type;
    layer.setAttribute("aria-activedescendant", `radial-block-${block.type}`);
    itemElements.forEach((button, itemIndex) => {
      button.classList.toggle("on", itemIndex === index);
      button.tabIndex = itemIndex === index ? 0 : -1;
    });
    if (isOpen && mode !== "opening" && mode !== "closing") hapticSelection();
  }

  function render(currentPosition) {
    let bestIndex = -1;
    let bestDistance = Infinity;
    itemCenters = new Array(ITEM_COUNT);

    itemElements.forEach((button, index) => {
      const delta = wrap(index - currentPosition);
      const phi = FOCUS + delta * STEP;
      const distance = Math.abs(phi - FOCUS);
      const visibility = clamp((52 - distance) / 14, 0, 1);
      const extent = clamp(1 - distance / (ITEM_COUNT * STEP / 2), 0, 1);
      const scale = (.6 + .4 * extent)
        * (.7 + .3 * visibility)
        * (1 + .12 * clamp(1 - distance / 12, 0, 1));
      const radians = phi * Math.PI / 180;
      const x = centerX + inlineEndSign * RADIUS * Math.sin(radians);
      const y = centerY - RADIUS * Math.cos(radians);
      itemCenters[index] = {x, y};
      button.style.opacity = visibility.toFixed(3);
      button.style.pointerEvents = visibility > .3 ? "auto" : "none";
      button.style.transform = `translate3d(${(x - centerX).toFixed(2)}px,${(y - centerY).toFixed(2)}px,0) scale(${scale.toFixed(3)})`;
      button.setAttribute("aria-hidden", visibility > .3 ? "false" : "true");

      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });

    if (bestIndex !== -1) updateActiveItem(bestIndex);
  }

  function stopAnimation() {
    if (rafId === null) return;
    cancelAnimationFrame(rafId);
    rafId = null;
  }

  function finishClose(restoreFocus) {
    const fromRect = fab.getBoundingClientRect();
    mode = "idle";
    scrim.classList.remove("open");
    label.classList.remove("show");
    itemElements.forEach(button => {
      button.classList.remove("anim");
      button.style.opacity = "0";
      button.style.pointerEvents = "none";
      button.setAttribute("aria-hidden", "true");
    });
    layer.removeAttribute("aria-activedescendant");
    resetFabPosition(restoreFocus);
    animateFabMovement(fromRect, fab.getBoundingClientRect(), OPEN_DURATION / 1.5);
  }

  function animateOrbit(opening, restoreFocus = false) {
    stopAnimation();
    itemElements.forEach(button => {
      button.classList.remove("anim");
      button.style.pointerEvents = "none";
    });

    if (reducedMotion()) {
      if (opening) {
        mode = "open";
        render(position);
        label.classList.add("show");
      } else {
        itemElements.forEach(button => {
          button.style.opacity = "0";
          button.setAttribute("aria-hidden", "true");
        });
        window.setTimeout(() => finishClose(restoreFocus), 150);
      }
      return;
    }

    const duration = opening ? OPEN_DURATION : OPEN_DURATION / 1.5;
    const total = duration + MAX_STAGGER;
    const startedAt = performance.now();
    mode = opening ? "opening" : "closing";

    function frame(now) {
      const elapsed = now - startedAt;
      itemElements.forEach((button, index) => {
        const delta = wrap(index - position);
        const basePhi = FOCUS + delta * STEP;
        const visibility = clamp((52 - Math.abs(basePhi - FOCUS)) / 14, 0, 1);
        const stagger = Math.min(Math.abs(delta), 5) * STAGGER;
        const delay = opening ? stagger : MAX_STAGGER - stagger;
        const progress = clamp((elapsed - delay) / duration, 0, 1);
        const ease = easeOutCubic(progress);
        const extent = opening ? ease : 1 - ease;
        const phi = basePhi + (1 - extent) * 80;
        const radius = RADIUS * extent;
        const radians = phi * Math.PI / 180;
        const x = centerX + inlineEndSign * radius * Math.sin(radians);
        const y = centerY - radius * Math.cos(radians);
        const scale = .6 + .4 * extent;
        button.style.opacity = (visibility * extent).toFixed(3);
        button.style.transform = `translate3d(${(x - centerX).toFixed(2)}px,${(y - centerY).toFixed(2)}px,0) scale(${scale.toFixed(3)})`;
      });

      if (elapsed < total) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      rafId = null;
      if (opening) {
        mode = "open";
        itemElements.forEach(button => button.classList.add("anim"));
        render(position);
        label.classList.add("show");
        itemElements[focusedIndex]?.focus({preventScroll:true});
      } else {
        finishClose(restoreFocus);
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  function openMenu() {
    if (isOpen) return;
    if (typeof closeSheets === "function") closeSheets();
    if (typeof hideMenus === "function") hideMenus();
    buildItems();
    isOpen = true;
    mode = "opening";
    focusedIndex = -1;
    fab.setAttribute("aria-expanded", "true");
    fab.setAttribute("aria-controls", layer.id);
    const fromRect = fab.getBoundingClientRect();
    root.appendChild(fab);
    positionFabAboveSend();
    animateFabMovement(fromRect, fab.getBoundingClientRect(), OPEN_DURATION);
    computeGeometry();
    render(position);
    scrim.classList.add("open");
    setTgSwipes(true);
    animateOrbit(true);
  }

  function closeMenu(restoreFocus = true) {
    if (!isOpen) return;
    isOpen = false;
    dragging = false;
    velocity = 0;
    mode = "closing";
    fab.setAttribute("aria-expanded", "false");
    label.classList.remove("show");
    scrim.classList.remove("open");
    setTgSwipes(false);
    animateOrbit(false, restoreFocus);
  }

  function itemAtPoint(clientX, clientY, centers = itemCenters, elements = itemElements) {
    let bestIndex = -1;
    let bestDistance = 34;
    centers.forEach((center, index) => {
      if (!center || elements[index]?.style.pointerEvents !== "auto") return;
      const distance = Math.hypot(clientX - center.x, clientY - center.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    return bestIndex;
  }

  function selectBlock(index, source) {
    if (mode !== "open" || !blockList[index]) return;
    const block = blockList[index];
    closeMenu(false);
    addBlock(block.type, undefined, "", {orbitSource:source});
  }

  function pointerAngle(clientX, clientY) {
    return Math.atan2(
      inlineEndSign * (clientX - centerX),
      -(clientY - centerY),
    ) * 180 / Math.PI;
  }

  function beginDrag(event) {
    if (!isOpen || mode !== "open" || dragging) return;
    if (event.button !== undefined && event.button !== 0) return;
    if (Math.hypot(event.clientX - centerX, event.clientY - centerY) < 44) return;
    stopAnimation();
    itemElements.forEach(button => button.classList.remove("anim"));
    dragging = true;
    moved = false;
    const target = event.target.closest?.(".radial-item");
    startItemIndex = target ? itemElements.indexOf(target) : -1;
    startX = event.clientX;
    startY = event.clientY;
    startAngle = pointerAngle(event.clientX, event.clientY);
    startPosition = position;
    previousPosition = position;
    velocity = 0;
    lastMoveTime = performance.now();
  }

  function moveDrag(event) {
    if (!dragging) return;
    const distance = Math.hypot(event.clientX - startX, event.clientY - startY);
    if (!moved && distance < 8) return;
    moved = true;
    const now = performance.now();
    const elapsed = Math.max(1, now - lastMoveTime);
    let delta = pointerAngle(event.clientX, event.clientY) - startAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    position = startPosition - delta / STEP;
    velocity = .7 * velocity + .3 * ((position - previousPosition) / elapsed);
    previousPosition = position;
    lastMoveTime = now;
    mode = "dragging";
    render(position);
  }

  function startFling() {
    stopAnimation();
    let previousFrame = performance.now();
    mode = "fling";

    function frame(now) {
      const elapsed = clamp(now - previousFrame, 1, 50);
      previousFrame = now;
      if (mode === "fling") {
        position += velocity * elapsed;
        velocity *= Math.exp(-elapsed / 320);
        render(position);
        if (Math.abs(velocity) < .0006) mode = "snap";
      } else if (mode === "snap") {
        const target = Math.round(position);
        position += (target - position) * (1 - Math.exp(-elapsed / 90));
        render(position);
        if (Math.abs(target - position) < .0001) {
          position = target;
          render(position);
          mode = "open";
          itemElements.forEach(button => button.classList.add("anim"));
          itemElements[focusedIndex]?.focus({preventScroll:true});
          rafId = null;
          return;
        }
      } else {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
  }

  function finishDrag(event) {
    if (!dragging) return;
    dragging = false;
    const distance = Math.hypot(event.clientX - startX, event.clientY - startY);
    if (!moved || (startItemIndex !== -1 && distance < 18)) {
      if (moved) {
        position = startPosition;
        render(position);
        mode = "open";
      }
      const index = startItemIndex !== -1 && distance < 18
        ? startItemIndex
        : itemAtPoint(event.clientX, event.clientY);
      startItemIndex = -1;
      if (index !== -1) selectBlock(index, itemElements[index]);
      else if (!moved) closeMenu();
      return;
    }
    startItemIndex = -1;
    event.preventDefault?.();
    suppressClickUntil = performance.now() + 120;
    if (performance.now() - lastMoveTime > 90) velocity = 0;
    startFling();
  }

  function cancelDrag() {
    if (!dragging) return;
    dragging = false;
    moved = false;
    velocity = 0;
    position = startPosition;
    startItemIndex = -1;
    mode = "open";
    render(position);
    itemElements.forEach(button => button.classList.add("anim"));
  }

  function moveFocus(delta) {
    if (mode !== "open") return;
    position = Math.round(position + delta);
    render(position);
    itemElements[focusedIndex]?.focus({preventScroll:true});
  }

  function onKeyDown(event) {
    if (!isOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    const rtl = inlineEndSign === -1;
    if (event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight")) {
      event.preventDefault();
      moveFocus(1);
    } else if (event.key === "ArrowUp" || event.key === (rtl ? "ArrowRight" : "ArrowLeft")) {
      event.preventDefault();
      moveFocus(-1);
    } else if (event.key === "Enter" && focusedIndex !== -1) {
      event.preventDefault();
      selectBlock(focusedIndex, itemElements[focusedIndex]);
    }
  }

  function onWheel(event) {
    if (!isOpen || mode !== "open") return;
    event.preventDefault();
    position += Math.sign(event.deltaY || event.deltaX) * .5;
    velocity = 0;
    startFling();
  }

  fab.setAttribute("aria-expanded", "false");
  fab.setAttribute("aria-controls", layer.id);
  fab.onclick = event => {
    event.preventDefault();
    event.stopPropagation();
    if (isOpen) closeMenu();
    else openMenu();
  };
  scrim.addEventListener("pointerdown", beginDrag);
  layer.addEventListener("pointerdown", beginDrag);
  scrim.addEventListener("click", event => {
    if (event.target === scrim && mode === "open" && performance.now() >= suppressClickUntil) closeMenu();
  });
  window.addEventListener("pointermove", moveDrag);
  window.addEventListener("pointerup", finishDrag);
  window.addEventListener("pointercancel", cancelDrag);
  scrim.addEventListener("wheel", onWheel, {passive:false});
  layer.addEventListener("wheel", onWheel, {passive:false});
  window.addEventListener("keydown", onKeyDown);

  const handleResize = () => {
    if (!isOpen) return;
    positionFabAboveSend();
    computeGeometry();
    render(position);
  };
  window.addEventListener("resize", handleResize);
  window.visualViewport?.addEventListener("resize", handleResize);

  window.RadialBlockMenu = Object.freeze({
    open:openMenu,
    close:closeMenu,
    types:ORBIT_TYPES,
  });
})();
