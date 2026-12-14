# Frontend Design Expert: research and operating guide

## Purpose and limits

This workspace now includes an opt-in VS Code agent and a project-local skill for UI/UX and frontend work. These are instructions and reusable references, not model training, a UI library, or proof of design ability. They do not grant browser, screenshot, design-file, or production access. The agent must report what it actually inspected and tested.

Use [DESIGN.md](../../DESIGN.md) for product tokens, [the Agent Skill](../../.github/skills/frontend-design/SKILL.md) for the repeatable workflow, and [the polish checklist](./design-polish-checklist.md) for final review.

## Sources reviewed and decisions

Source branches and license files were checked on 2026-12-12. Guidance below is a synthesis; no upstream skill or source code was copied into this repository.

| Source | Reviewed material and useful method | Decision and license |
| --- | --- | --- |
| [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | README workflow and searchable catalog structure; plugin metadata; style, product, palette, typography, stack, and UX data categories. Its workflow matches product/context to multiple design domains and outputs tokens plus anti-patterns. No root `SKILL.md` was present at the checked paths; the repository organizes its implementation under plugin data/scripts/templates. | Adopt context-based research and explicit anti-pattern checks. Do not install its CLI, import large catalogs, or generate a new system for every route; existing tokens and scope are authoritative. MIT. |
| [Anthropic frontend-design](https://github.com/anthropics/skills/tree/main/skills/frontend-design) | `SKILL.md` and `LICENSE.txt`: subject-grounded visual direction, deliberate type/layout, avoid defaults, concise purposeful copy, two-pass self-critique. | Adopt distinctive but product-specific art direction and restrained visual choices. Apache-2.0; principles summarized, no text copied. |
| [Vercel web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) | README, `AGENTS.md`, and license: keyboard/focus, touch/form behavior, motion, responsive layout, robust content, semantics, and measured performance. | Adopt as a practical checklist, but treat brand-specific recommendations as optional and resolve conflicts in favor of Rich Customize and locale behavior. MIT. |
| [Google DESIGN.md](https://github.com/google-labs-code/design.md) | README, `PHILOSOPHY.md`, and license: combine a token front matter with prose that explains context and intent; stable semantic roles and a lightweight lint/diff path. The format is marked alpha. | Use a readable `DESIGN.md` with tokens and rationale. Do not install its CLI for this small repository; validate tokens and contrast with focused checks. Apache-2.0. |
| [RC's Frontend Skill](https://github.com/RitvikChunamari/rcs-frontend-skill) | README, `SKILL.md`, license, and design-system architecture reference: inspect first, keep real API behavior, define an interaction contract, render/critique, test, and separate tested evidence from aspirations. Its full collection is large and tool-dependent. | Adopt the staged workflow and honest evidence reporting, not the full upstream package, scripts, or dependencies. MIT. |
| [Better Design](https://github.com/Moddingflow/better-design) | README, `SKILL.md`, and license: product-grounded direction, measured responsive/zoom matrix, existing `DESIGN.md` as source of truth, scoped contracts, and actual-state review. | Adopt project-token-first and browser-zoom checks; do not adopt prescriptive art-direction algorithms for routine fixes. MIT. |
| [Awesome AI Design](https://github.com/jangtrinh/awesome-ai-design) | README and license: a curated, categorized inventory with price, license, platform, and check date for design tools/skills. The full 114-entry inventory was not individually audited. | Use only as a discovery index when a real project need remains after checking local tools. Do not add a tool or MCP merely because it is listed. CC0-1.0. |

### Compatibility and conflict handling

- The six practice sources overlap on design intent, existing systems, accessibility, responsive behavior, and rendered evidence. Those shared principles are consolidated in the local skill rather than stacked as six competing instruction sets.
- No third-party skill, CLI, component package, font, MCP, or design service was installed. `DESIGN.md` follows the useful token-plus-prose shape but remains project-owned; the upstream format is alpha and is not treated as an external compliance standard.
- Resolve instruction conflicts in this order: explicit user request and existing project invariants → active product system and runtime → platform accessibility requirements → this checklist → optional reference guidance.
- Mini App direction is locale/user-driven. The agent must preserve the direction selected by current runtime data, use logical CSS, and verify RTL and LTR where the same component supports both. Do not infer that the whole app is RTL from Arabic copy or set document direction globally.
- The generic Open Graph recommendation is conditional: editor routes are authenticated and `noindex`, so social preview assets do not apply there. Keep browser zoom enabled.
- The polish list is a set of review questions, not a demand to add gradients, urgency, motion, or decorative styling. User task, clarity, accessibility, and existing behavior take precedence.

## Learning and improvement plan

1. **Understand the user and product.** Inspect the route, audience/task, content, current design tokens, runtime locale, platform constraints, real API/state behavior, and local changes.
2. **Choose a scoped direction.** Reuse the current system for focused work. For a substantial new surface, define a concise concept, hierarchy, palette/type roles, layout, key states, responsive behavior, and one reasoned alternative before implementation.
3. **Engineer the interaction.** Keep the existing stack and contracts. Use native semantics, reusable components only where repeated needs justify them, keyboard/touch support, real loading/empty/error/success states, and explicit behavior for cancellation/retry.
4. **Review the rendered product.** When a browser is available, inspect realistic content at narrow, typical, and wide widths in each supported direction; exercise keyboard, zoom, reduced motion, long text, and failure states; fix and recheck findings.
5. **Record evidence and recalibrate.** Run the smallest relevant tests, list unrun checks, note any mismatch between tokens and live components, and update this system only when a repeated product need supports it.

### Real-project exercise and current evidence

The Mini App editor is the initial project exercise. Source review found browser zoom disabled on three entry pages, an explicit focus-ring removal for editor fields, and measured token pairs below the stated text contrast target. The bot-management page also lacked a `noindex` directive despite its authenticated use. This task restores zoom and field focus, adds `noindex` there, and adjusts muted/accent foreground tokens. The focused regression test covers zoom, robots metadata, and focus style. This does **not** substitute for running screenshots, a real Telegram WebView, all 20 locale combinations, automated WCAG auditing, or production validation.

## Use in VS Code

- Select **Frontend Design Expert** from the VS Code Chat agent picker for a new UI, redesign, component refinement, visual audit, or frontend QA task. The agent definition is `.github/agents/frontend-design.agent.md`.
- The workspace skill is `.github/skills/frontend-design/SKILL.md`. It links the shared design contract and checklist so later tasks do not need to restate them.
- For a focused existing Mini App editor redesign, also read the narrower [Telegram editor polish skill](./SKILL.md); its explicit scope limits and owner-approved visual choices remain in force.
- If visual tools are unavailable, ask the agent to complete the source/test portion and report visual QA as **not run**. Never call a static check a screenshot review.

## Remaining limitations

The agent is not independently fine-tuned, and loading these files does not install an expert model. The current source palette's editor-stage use, every legacy 10px/11px label, all interactive border pairs, and all 20 locale layouts still need systematic rendered review. No real user study, assistive-technology test, Telegram WebView screenshot, performance profile, or live API test was performed as part of this setup.
