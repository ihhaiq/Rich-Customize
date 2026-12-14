# Design polish checklist

Use this as a review gate, not a recipe to add every visual effect. For each item mark **pass**, **fail**, or **not applicable** and record evidence for material claims. A justified exception is better than a UI change that harms the product.

1. **Grid and alignment** — Align related content to a deliberate grid/baseline. Remove competing edges; preserve optical adjustments where they improve clarity.
2. **Metadata and previews** — Give public, indexable pages accurate title/description and Open Graph metadata with a real, licensed preview image. Authenticated or `noindex` routes are exempt; never expose private content to crawlers.
3. **Motion performance** — Add motion only when it clarifies cause/effect. Honor reduced motion; prefer `transform`/`opacity`. If motion is material, profile it on a representative device: 24 FPS is the minimum floor, 60 FPS preferred. Do not infer frame rate from source code.
4. **Color family** — Use semantic tokens and coherent shades. Measure text and meaningful control contrast; do not introduce new near-duplicate hues to patch isolated selectors.
5. **Action alignment** — Keep related actions aligned and ordered consistently. Allow wrapping/reflow on narrow screens and mirror visual order only when the user's direction calls for it.
6. **Gradients** — Use only when they serve the product's art direction and remain restrained. A gradient is not a substitute for hierarchy or contrast.
7. **Numeral clarity** — For code/data that contains zero and capital O, select and verify a font with distinguishable or slashed zero. Do not apply code typography to ordinary UI labels.
8. **Coordinated motion** — Animate overlapping elements as one intentional group; avoid independent motion that breaks spatial relationships.
9. **Hierarchy** — Make the primary action and important state obvious through position, wording, scale, and contrast. State must not depend on color alone.
10. **Existing design system** — Follow [DESIGN.md](../../DESIGN.md) and current component patterns. Extend semantic tokens only for a real recurring need; do not copy a reference screen.
11. **Keyboard focus** — Every keyboard-operable control needs an unobscured `:focus-visible` indicator. Test tab order, dialogs/sheets, focus return, and sticky/fixed control overlap.
12. **Horizontal overflow** — Eliminate unintended page-level horizontal scrolling. Retain intentional nested scrolling (for example, dense tables) only with clear affordance and touch/keyboard support.
13. **Readable text** — Avoid thin, tiny, or low-contrast text. Use 12px as the default minimum for secondary/caption content and larger for essential instructions; an explicit editor token may use 11px only for nonessential caption metadata. Verify zoom and text scaling, and audit legacy smaller labels individually rather than blindly inflating dense controls.
14. **Truthful urgency** — Mention urgency only when the deadline or consequence is real, specific, and useful. Otherwise omit it.
15. **Mobile viewport height** — Use `100svh` for stable full-height screens where appropriate, with a fallback. Use dynamic viewport units when their resizing behavior is intended and tested with browser bars/keyboard.
16. **Shadows** — Tint shadows to the surrounding palette and use them sparingly. Check contrast and layering against the actual surface; avoid a different shadow on every card.
17. **Typography and punctuation** — Use locale-appropriate punctuation, quotes, wrapping, and hanging punctuation when supported. Respect user direction and do not impose English punctuation rules on Arabic or other locales.

## Evidence record

For a UI change, record:

- Routes/screens and states reviewed.
- Viewports and locales/directions tested.
- Commands and automated accessibility checks run.
- Browser screenshots/interactions actually reviewed, if available.
- Known failures and checks not run.
- Whether behavior/API data was mocked or connected to the real service.

Static inspection is not visual QA. A successful unit test is not a Telegram WebView test. A source change is not a deployment.
