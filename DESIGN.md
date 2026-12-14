---
name: Rich Customize Mini App
description: Editor-first visual foundations for the Telegram-hosted Mini App. Preserve each screen's established direction and behavior.
version: "1"
colors:
  canvas: "#F3F1FA"
  editor-stage: "#E7F5FF"
  surface: "#F8FAFD"
  surface-subtle: "#EFF4F8"
  text: "#1E2A44"
  text-muted: "#5C6783"
  border: "#E3E6F0"
  control-border: "#5C6783"
  accent: "#0B74BE"
  on-accent: "#FFFFFF"
  accent-tint: "rgba(11, 116, 190, .12)"
  danger: "#C0343F"
dark:
  canvas: "#0F1420"
  editor-stage: "#0F1420"
  surface: "#171E2D"
  surface-subtle: "#1D2536"
  text: "#E9EDF5"
  text-muted: "#8A94AB"
  border: "#28324A"
  control-border: "#8A94AB"
  accent: "#4DB2FF"
  on-accent: "#0B1220"
  accent-tint: "rgba(77, 178, 255, .16)"
  danger: "#FF6B76"
typography:
  body:
    fontFamily: '"IBM Plex Sans Arabic", "Tajawal", "Cairo", system-ui, sans-serif'
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
  secondary:
    fontFamily: '"IBM Plex Sans Arabic", "Tajawal", "Cairo", system-ui, sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
  caption:
    fontFamily: '"IBM Plex Sans Arabic", "Tajawal", "Cairo", system-ui, sans-serif'
    fontSize: 11px
    fontWeight: 400
    lineHeight: 16px
rounded:
  control: 10px
  card: 16px
  pill: 999px
spacing:
  "1": 4px
  "2": 8px
  "3": 12px
  "4": 16px
  "5": 24px
  "6": 32px
motion:
  press: 100ms
  active: 120ms
  enter: 180ms
  exit: 180ms
  sheet: 220ms
  morph: 740ms
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.pill}"
    height: 52px
    padding: 16px
  button-secondary:
    backgroundColor: "{colors.surface-subtle}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: 44px
    padding: 12px
---

## Overview

This is an editor-first foundation for the existing Telegram-hosted Mini App, not a mandate to make every screen look like the editor. The editor is the currently tokenized surface; other screens still have separate/legacy styling. Treat these tokens as the direction for new editor work and deliberate future alignment, not proof that every route already uses them. Keep the calm, locale-aware editor palette and compact touch-first controls where they fit; let a page's task determine its hierarchy and composition. The editor selects only the light or dark palette from `Telegram.WebApp.colorScheme`; it does not inherit arbitrary Telegram theme colors.

The Mini App follows the current user's locale and text direction. Do not force RTL or LTR globally. Preserve the active runtime's `lang` and `dir`, use CSS logical properties, and test both directions for shared components. User-authored text should use the existing direction handling or `dir="auto"` where appropriate.

## Colors

The current CSS source of truth is `app/miniapp_static/tokens.css`. `editor-stage` is specific to the editor; do not extend it to unrelated surfaces without a product reason. Use semantic roles, not per-component ad hoc hues. Plan colors remain secondary to the product palette.

Color pairs must be measured in both themes before claiming contrast compliance. The subtle `border` token is for separation, not the sole indication of an interactive, focused, selected, or error state. Use a stronger visible control border, visible focus indicator, and non-color state cues.

Do not inherit arbitrary `tg-theme-*` variables. Use only `Telegram.WebApp.colorScheme` to select the declared light or dark tokens.

## Typography

Use the Arabic-capable stack for Arabic UI and allow the locale's preferred system fallback for other scripts. Body is 15/24, secondary is 13/20, and caption is 11/16. Keep essential instructions and data at readable sizes; captions are for non-essential metadata only.

Use a code font only for code or technical values. When zero/letter-O ambiguity matters, verify the chosen font actually renders a slashed zero; do not assume every system monospace does.

## Layout

Use the 4px spacing scale as the default rhythm. The editor content is capped at 760px and uses 16px screen padding; reflow naturally with grid/flex and preserve 44px touch targets. Existing narrow-screen rules include 320/360/430px cases and the wider editor breakpoint at 760px. Treat these as verification points, not a requirement to add a breakpoint to every component.

Use logical properties for inline/block spacing and positioning. No page-level horizontal overflow; explicitly scrollable tables, toolbars, and code/data regions are allowed when their content cannot sensibly reflow, and must remain operable by touch and keyboard. Account for safe areas and the Telegram keyboard. Prefer `100svh` for stable full-height layouts with a `100vh` fallback; use dynamic viewport sizing only where the changing viewport is intentional and tested.

Public, indexable pages need accurate titles, descriptions, and social preview metadata/assets. Authenticated Mini App routes are `noindex`; do not add Open Graph images or make private editor content crawlable merely to satisfy a generic checklist. Keep the viewport zoomable.

## Elevation & Depth

Use the existing tinted card shadow sparingly and consistently in light mode. Dark mode uses no card shadow; use boundaries instead. A border, fill, and shadow should not all compete on every surface. The low-contrast divider token is not a focus ring or a substitute for readable component boundaries.

## Shapes

Use 10px for controls, 16px for cards, and pill radius for pill controls. The 44px target is a hit-area minimum, independent of icon glyph size. Keep nested radii visually coherent and preserve established component silhouettes.

## Motion & Micro-interaction

Use the existing 100–220ms motion range for purposeful, interruptible feedback. The block-to-card Morph is a deliberate 740ms exception. Animate `transform` and `opacity` rather than layout, except for the Morph's specified `clip-path`. Honor `prefers-reduced-motion`; motion is optional and should clarify a state transition, not decorate every section. For motion that is actually used, 24 FPS is the minimum user-requested floor and 60 FPS is preferred; report this only after measuring representative devices.

## Voice & Content Strategy

Use the user's locale, direction, punctuation, number/date formats, and established product wording. Keep errors specific and actionable; provide real loading, empty, success, and recovery states. Use truthful urgency only when a real deadline or consequence exists. Do not use ellipses, labels, or badges as decoration.

## Components

Use semantic HTML before ARIA. Every control needs an accessible name, a visible keyboard focus state, and a touch target suitable for its context. Buttons state the actual action; links navigate. Forms keep labels, inline field errors, validation, and submission feedback together. Dialogs and sheets manage focus and support Escape/back dismissal where appropriate.

Reuse existing Mini App components and CSS tokens before adding abstractions or dependencies. Keep API/auth/data behavior unchanged during visual work unless the request explicitly includes it; preserve startup blocking, explicit save, ownership, revision checks, and existing error recovery.

## Do's and Don'ts

- Do inspect the actual route, existing CSS tokens, state flows, and working tree before changing UI.
- Do keep visual direction specific to the product and task; record a brief rationale for substantial new screens.
- Do preserve locale-driven RTL/LTR behavior. Never use global `direction: rtl` or `direction: ltr` as a shortcut.
- Do verify browser zoom, keyboard focus, reduced motion, narrow viewports, long content, and error/empty states.
- Do distinguish code/unit checks from screenshots, browser interaction tests, Telegram WebView checks, and production deployment.
- Don't install a full design-skill bundle or add a frontend dependency when the local playbook and current stack are sufficient.
- Don't add generic gradients, glows, cards, motion, urgency, or social metadata without a product-specific reason.
- Don't claim visual polish, contrast compliance, or production readiness without corresponding evidence.
