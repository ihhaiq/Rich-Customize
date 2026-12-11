// Beta 0.3.10 — open the categorized block catalog, not slash-command results.
(() => {
  const moreBlocksButton = document.getElementById("allBlocksBtn");
  if (!moreBlocksButton) return;

  moreBlocksButton.setAttribute("aria-label", mt("top.more_blocks"));
  moreBlocksButton.setAttribute("title", mt("top.more_blocks"));

  document.addEventListener("click", event => {
    const target = event.target.closest?.("#allBlocksBtn");
    if (target !== moreBlocksButton) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    window.closeEditorToolsPanel?.();
    window.RichTextToolbarMenu?.close?.();
    openBlockCatalog("");
  }, true);

  // Expose the partition for future blocks so new toolbar sections can update
  // one explicit list instead of silently reintroducing duplicates.
  window.RichToolbarSections = {
    text: ["paragraph", "heading", "blockquote", "pullquote", "preformatted", "footer", "divider", "rich_button"],
    lists: ["list", "details"],
    table: ["table"],
    media: ["photo", "video", "animation", "audio", "voice", "document", "collage", "slideshow", "map"],
    math: ["mathematical_expression"],
    other: ["anchor"],
  };
})();
