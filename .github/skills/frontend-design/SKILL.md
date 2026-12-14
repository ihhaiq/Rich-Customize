---
name: rich-customize-frontend-design
description: Apply the Rich Customize design system and evidence-led UI/UX workflow to frontend creation, refinement, audits, accessibility, and visual QA.
---

# Rich Customize Frontend Design Skill

This skill complements the **Frontend Design Expert** agent; it does not replace repository rules or provide browser access.

## Required references

- [`DESIGN.md`](../../../DESIGN.md) — palette, type, spacing, layout, components, and direction behavior.
- [`design-polish-checklist.md`](../../../md_files/docs/design-polish-checklist.md) — 17 adapted review checks and evidence record.
- [`frontend-design-agent.md`](../../../md_files/docs/frontend-design-agent.md) — source study, license/disposition, and learning plan.
- [`AGENTS.md`](../../../AGENTS.md) — product, runtime, privacy, and deployment invariants.

For changes to the Telegram editor's visual design, also read [`md_files/docs/SKILL.md`](../../../md_files/docs/SKILL.md).

## Operating sequence

1. Inspect the actual page, project tokens, user task, existing worktree changes, relevant tests, and live behavior before proposing a direction.
2. Preserve established design language for a focused change. For a substantial new surface, establish a specific visual concept and interaction contract; avoid generic SaaS/card/gradient defaults.
3. Use semantic tokens and native HTML; preserve existing stack, API, auth, data, and navigation behavior. Keep the layout locale-driven and direction-safe with logical CSS.
4. Implement useful empty/loading/error/success/recovery states, accessible names, visible keyboard focus, zoom support, touch targets, responsive overflow handling, and reduced-motion behavior.
5. Run focused tests and inspect rendered views if a browser is available. Recheck repaired states at matching widths and locales/directions.
6. Return only evidence-backed conclusions. Separate source review, automated checks, browser screenshots/interactions, Telegram WebView checks, and deployment. Mark anything not run.

## Guardrails

- Do not force RTL or LTR. Follow the active user's locale/runtime direction and test both where applicable.
- Do not add Open Graph assets to authenticated `noindex` Mini App pages.
- Use `100svh` only for appropriate full-height layouts; test viewport/keyboard behavior. Do not disable browser zoom.
- Apply the checklist contextually. No mandatory gradients, glows, urgency copy, or animation; no copy of third-party layouts/assets.
- Do not claim WCAG conformance, performance, production readiness, or visual completion without the necessary measurements and runtime evidence.
