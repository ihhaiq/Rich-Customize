(() => {
  const root = document.documentElement;
  const toolbar = document.querySelector(".composer-toolbar");
  const toolsGrid = document.getElementById("toolsGrid");
  const toolsPanel = document.getElementById("toolsPanel");
  const backdrop = document.getElementById("backdrop");
  if (!toolbar || !toolsGrid || !toolsPanel) return;

  const secondaryToolSelectors = [
    "#undoBtn",
    "#redoBtn",
    '[data-tool="text"]',
    "#allBlocksBtn",
    "#emojiBtn",
  ];
  secondaryToolSelectors.forEach(selector => {
    const button = toolbar.querySelector(selector);
    if (button) toolsGrid.appendChild(button);
  });
  toolbar.querySelectorAll(".toolbar-bubble").forEach(group => {
    if (!group.childElementCount) group.remove();
  });

  document.querySelectorAll(".composer-toolbar [data-format]").forEach(button => {
    button.addEventListener("click", () => {
      window.RichInlineTextTools?.applyFormat?.(button.dataset.format);
    });
  });

  window.closeEditorToolsPanel = () => {
    if (!toolsPanel.classList.contains("hidden")) backdrop?.click();
  };
  toolsGrid.addEventListener("click", event => {
    if (event.target.closest?.("#undoBtn, #redoBtn")) return;
    window.closeEditorToolsPanel();
  }, true);
  window.RichEditorPolish = {
    haptic(method, value) {
      const feedback = window.Telegram?.WebApp?.HapticFeedback;
      if (!feedback || typeof feedback[method] !== "function") return;
      try {
        feedback[method](value);
      } catch (_) {
        // Haptics are optional and must not affect editor or publish actions.
      }
    },
  };

  function syncKeyboardInset() {
    const viewport = window.visualViewport;
    const inset = viewport
      ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      : 0;
    root.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
  }

  syncKeyboardInset();
  window.visualViewport?.addEventListener("resize", syncKeyboardInset, {passive:true});
  window.visualViewport?.addEventListener("scroll", syncKeyboardInset, {passive:true});
})();
