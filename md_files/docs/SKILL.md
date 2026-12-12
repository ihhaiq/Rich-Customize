---
name: telegram-editor-polish
description: Redesign and polish the Rich Customize Telegram Mini App editor (Arabic / RTL) so it feels hand-designed, calm and consistent instead of AI-generated. Use when asked to improve the look, spacing, colors, animations or UX of the rich-message editor mini app, or to apply the 60-30-10 color rule to it.
---

# Telegram Mini App Editor: Polish & Redesign

## Goal
Take the existing editor (blocks, formatting toolbar, send bar) and make it feel designed by a human:
few elements, calm colors, consistent spacing, restrained motion.
**Do not change features or data logic.** Only layout, hierarchy, color, type, spacing, motion.

The owner explicitly approves a full visual redesign of the editor screens (HTML/CSS and presentation JS),
within the scope limits in "Scope limits" below.

## Diagnosis of the current editor (fix all of these)
1. Sizes and spacing are random: buttons, icons, paddings and gaps all differ.
2. Too many elements visible at once: top bar, 7 tool buttons with clipped labels, title card, block toolbar, send bar, error toast.
3. Heavy dark-on-dark background with weak separation between layers; glass effect applied everywhere.
4. Clipped Arabic labels in the toolbar ("الإيم..."), icon + text mixed inconsistently.
5. Error toast sits on top of the send button; red text blocks the flow.
6. Transitions are abrupt or exaggerated; nothing feels connected.
7. No clear single primary action.

## Reference to imitate (the second editor the owner likes)
- Soft light background with a very subtle lavender-to-pink tint.
- One white rounded card holding the content; inside it a compact toolbar and the text field.
- Small quiet icons in one row; the active tool is a soft tinted pill, not a loud fill.
- Block controls (drag handle, type, up, down, add, delete) in ONE slim row inside the block.
- One floating "+" button and ONE full-width primary button at the bottom.
- Timestamp / meta text tiny and muted.

## Scope limits (do not touch)
- No per-user custom colors; no new storage of colors (Serverless, D1, Cloudflare, anywhere).
- No changes to Mini App authentication, page permissions, prices, subscriptions, entitlements or Rich Donate behavior.
- Plus (blue) and Golden (gold) plan colors stay as they are, only as a secondary highlight on plan cards; they must not recolor the rest of the UI. If a plan card is touched, also review `subscription-rollout.md`.
- Do not change the content or final layout of the published post; only the editor UI around it.
- This is a visual change only: after implementing, run visual and accessibility checks (see Acceptance criteria). Never claim the redesign guarantees Telegram compliance or contrast by itself.

## Color: the 60-30-10 rule (strict)
Matches the reference video: the 60 is a calm light base, the 30 is a clearly *different* color that gives structure, the 10 is one loud accent.

- **60% main:** screen background and large surfaces (cards, sheets, text area).
- **30% secondary:** must be visibly different from the background, not a near-gray of it. It is the ink color: text, icons, headings, outlines, toolbar glyphs, selected-state borders. Quiet surfaces (fields, inactive chips) sit between 60 and 30 using the line/muted tokens.
- **10% accent:** one loud color, used ONLY on: the primary send/save button, the "+" button, the text caret / focus ring, and the active tool tint. Nothing else. No second accent, no gradients on buttons, no neon glow.
- Danger red is semantic only: delete icon and error helper text, never a large fill.
- The ratios are a visual balance rule per main screen, not pixel measurements. Blur a screenshot: it should read as mostly calm base, some ink, a tiny accent.

### Source of truth for colors
Use the palettes below (the skill's palette is the reference). From Telegram read ONLY `Telegram.WebApp.colorScheme`
to pick light or dark; do not inherit arbitrary `tg-theme-*` colors, because users' Telegram themes vary and would
destroy the soft look. Expose everything as CSS variables and reuse the existing variable names where they exist
(`--bg`, `--panel`, `--panel2`, `--muted`, `--line`, `--accent`, `--accentText`, `--danger`) by mapping them to the tokens below,
so nothing else in the project breaks. Never hard-code a color outside the tokens, except the semantic ones above and the Plus/Golden plan colors.

### Light theme (default, matches the reference)
| Role | Token | Value |
|---|---|---|
| 60 main bg | --bg | #F3F1FA (optional tint to #F8EEF3, max 4% shift, top to bottom) |
| Editor stage (approved exception) | --editor-stage | #E7F5FF |
| 60 surface/card | --surface (--panel) | #FFFFFF |
| quiet surface/field | --panel2 | #F7F6FC |
| 30 ink (text, icons) | --ink | #1E2A44 |
| 30 ink muted | --ink-muted (--muted) | #6B7692 |
| outline/divider | --line | #E3E6F0 |
| 10 accent | --accent | #1A9DF0 |
| text on accent | --accentText | #FFFFFF |
| accent tint (active tool) | --accent-tint | rgba(26,157,240,.12) |
| danger | --danger | #D64550 |

### Dark theme
| Role | Token | Value |
|---|---|---|
| Fixed main bg | --bg | #F3F1FA |
| Fixed editor stage | --editor-stage | #E7F5FF |
| Fixed surface/card | --surface (--panel) | #FFFFFF |
| Fixed quiet surface/field | --panel2 | #F7F6FC |
| Fixed ink | --ink | #1E2A44 |
| Fixed ink muted | --ink-muted (--muted) | #6B7692 |
| Fixed outline | --line | #E3E6F0 |
| Fixed accent | --accent | #1A9DF0 |
| Fixed text on accent | --accentText | #FFFFFF |
| Fixed accent tint | --accent-tint | rgba(26,157,240,.12) |
| Fixed danger | --danger | #D64550 |

Use `color-mix()` only for weak derivatives of the accent (tint, soft border), never to invent new shades per element.

The owner approved one additional editor-only stage color on 2026-12-12:
`--editor-stage` is the calm blue field behind the floating editor surfaces.
It is not a new accent and must not be used on buttons, icons or unrelated
Mini App screens. The owner fixed the light presentation for both Telegram
color schemes on 2026-12-12, so this value is shared in both themes.

### Contrast (measurable)
- Body text and muted text on their surface: at least 4.5:1.
- Icons and control borders: at least 3:1.
- In dark mode never fade secondary text to a gray that falls below 4.5:1.
- Never express state by color alone: selected/active also gets a border, check mark or weight change; error also gets an icon and text.

### State colors
| State | Treatment |
|---|---|
| Normal | `--ink` on `--surface` |
| Active / selected | `--accent` or `--accent-tint` plus a visible border or mark |
| Pending / partly saved | `--ink-muted` text with a clear status label; never red |
| Error / delete | `--danger` only when there is an error or a destructive action, with icon + text |
| Badge / star | limited use, never as a general background |
| Plus / Golden plans | existing blue / gold as a secondary highlight on plan cards only |

## Glass (Liquid Glass) usage: restricted
The project has `app/miniapp_static/liquid_glass.css`, `liquid_glass_dark.css`, `liquid_glass_transparent.css`. Keep them, but shrink where they apply:
- Glass ONLY on: the floating toolbar, the bottom sheet (block / tools menu) and the top bar when content scrolls under it.
- Flat solid surfaces (`--surface`, `--panel2`, 1px `--line`) for: cards, blocks, text fields, saved-pages list, publishing destinations.
- The single loud accent stays on the primary action. Do not re-tint elements in extra blues or purples; consistency comes from the same surface, border and opacity values, not from more colors.
- Glass must never reduce readability: opaque enough for text contrast, never blur as a replacement for a real surface, never overlap the text input, block tools or list rows.
- No decorative shine or highlights; disable all shine/shimmer under `prefers-reduced-motion`.

## Layout & spacing (4px grid, nothing outside this scale)
- Spacing scale: 4, 8, 12, 16, 24, 32. No other values.
- Screen horizontal padding 16. Gap between cards 12. Padding inside cards 12 to 16.
- Radius: cards 16, controls 10, pills and FAB 999. Keep the existing rounded touch rhythm.
- Minimum touch target 44x44 (icon can be 20, hit area stays 44).
- Safe areas: `padding-bottom: max(16px, env(safe-area-inset-bottom))`.
- CSS logical properties everywhere (`margin-inline-start`, `padding-inline`, `inset-inline-end`). Must work in RTL and LTR.
- Mirror directional icons in RTL (undo/redo, arrows). Do not mirror B / I / U / S, link, trash.

## Typography
- Arabic-first stack: `"IBM Plex Sans Arabic", "Tajawal", "Cairo", system-ui, sans-serif`.
- Sizes: body 15/24, secondary 13/20, caption 11/16. Weights 400, 500, 600 only.
- Never clip labels with ellipsis. If a label does not fit, show icon only and move the label to the sheet or a tooltip.
- No all-caps, no letter-spacing tricks on Arabic.

## Reduce the clutter (information hierarchy)
1. **Top:** only the title (editable, muted placeholder) and save state as small text. No extra icon rows.
2. **Formatting toolbar:** one row, horizontal scroll if needed, icons only: Bold, Italic, Underline, Strike, Link, Spoiler, Code. Active = accent tint pill with border.
3. **Block types and extra tools** (buttons, emoji, other blocks, undo/redo): behind "+" in a bottom sheet, grid of icon + full label (2 or 3 columns).
4. **Block controls** (drag, type, up, down, delete): only on the focused block, one slim row.
5. **Bottom:** one full-width primary button, 52px, accent fill, label "إرسال". Secondary actions (cancel, direction) in a "..." menu in the header.
6. **Errors:** inline helper text under the field in `--danger`, 13px, with icon. The send button stays visible, disabled until valid. No overlay toast over controls.

## Motion (calm and quick)
- 150 to 220ms. Easing `cubic-bezier(.2,.8,.2,1)` for enter, `cubic-bezier(.4,0,1,1)` for exit.
- Animate only `transform` and `opacity`. Never width, height, top or margins.
- Press feedback: scale .97, 100ms. Active tool tint fades in 120ms.
- Sheets slide up with a 40% scrim. Block reorder: 180ms translate.
- No bounce, spring overshoot, shaking, pulsing, glow or parallax.
- Haptics: `Telegram.WebApp.HapticFeedback.impactOccurred('light')` on add, reorder, delete; `notificationOccurred('success')` on send.
- `prefers-reduced-motion`: disable everything except opacity fades, and remove glass shine.

## Icons
- One set only (Lucide or Phosphor, regular), 20px, stroke 1.75, `--ink-muted`, active `--accent`.
- No emoji as UI icons.

## Anti "AI slop" checklist (reject the design if any is true)
- Gradient buttons, purple-to-blue neon, glass blur on everything.
- Different shadows on different cards. Use one: `0 1px 2px rgba(20,30,60,.06), 0 4px 16px rgba(20,30,60,.06)` (none in dark; use `--line` borders).
- Border AND shadow AND fill on the same element.
- More than 3 font sizes on one screen.
- More than one accent-colored element competing in a viewport (except send button plus "+").
- Centered text in cards for no reason, decorative badges, tooltips covering buttons.

## Process
1. Read the current HTML/CSS/JS. List every element and its role. Keep all functionality.
2. Create `tokens.css` with the variables above (colors, spacing, radius, motion, type); map existing variable names to them; replace hard-coded values.
3. Rebuild layout using "Reduce the clutter".
4. Apply the restricted glass rules.
5. Add light and dark themes via `[data-theme]` set from `Telegram.WebApp.colorScheme`.
6. Add motion last.
7. Run the Acceptance criteria and fix failures before presenting.

## Acceptance criteria
- [ ] Only spacing values from the scale; all touch targets at least 44px.
- [ ] Colors only from tokens; 60-30-10 balance holds per main screen (editor, floating bar, block menu, saved pages, publishing, subscriptions): accent is a small fraction and only on its allowed elements.
- [ ] Send button and active states are clear in both light and dark; selection is visible without relying on color alone.
- [ ] Contrast thresholds met (4.5:1 text, 3:1 icons) in both themes.
- [ ] No clipped labels; RTL and LTR both correct; directional icons mirrored in RTL.
- [ ] Error text inline; send button never covered; glass never overlaps input, block tools or list rows.
- [ ] Animations only transform/opacity, 150 to 220ms, reduced-motion handled.
- [ ] Checked at the smallest and largest supported screen sizes, with the keyboard open (input never hidden behind the send bar), and with glass transparency variants.

## Output format
Return: (1) changed files in full, (2) a short list of what changed and why, (3) what you intentionally did not change.