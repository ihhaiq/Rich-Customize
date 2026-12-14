# AGENTS.md — Rich Customize

Work on `serverless-cleanup`. Active editor runtime and Mini App frontend are hosted on Telegram Serverless/Telegram Cloud. Cloudflare hosts supporting Mini App API/bridge services plus a separate ID-only Cron reminder Worker for scheduled posts, NOT the frontend or main bot.
Read [docs/README.md](docs/README.md), [sups.md](md_files/sups.md) and [docs/subscription-rollout.md](md_files/docs/subscription-rollout.md). Archived material is historical, never implementation authority.

## Request execution and authorization
- Fulfill the owner's explicit requests directly and end-to-end where feasible; do not stop at advice when implementation or execution was requested.
- For consequential external actions, including production deployment, obtain explicit authorization and confirm the target environment and scope if they are not clear. Once authorized, execute the requested action and verify the actual outcome.
- Authorization is limited to the confirmed action and scope. It does not imply approval for separate migrations, webhook changes, production data changes, or unrelated work.
- If a higher-priority policy, platform restriction, or missing capability prevents execution, state the blocker plainly and do not claim completion.

## Critical engineering stance and scale target
- Be direct, skeptical, and evidence-led. Do not flatter, rubber-stamp plans, or call a feature reliable, production-ready, secure, or scalable without evidence. State material defects and tradeoffs plainly.
- For every project task, inspect the relevant code and tests for critical reliability, authorization, data-integrity, UX, operational, and scale risks. Surface only issues supported by repository evidence; separate confirmed defects from unverified risks and suggestions. Do not derail a narrow change with unrelated nitpicks.
- Treat 250,000 to 1,000,000 registered users as an aspiration, not a capacity claim or a concurrent-user assumption. Never promise readiness from code inspection or unit tests alone.
- Before claiming scale readiness, require an explicit workload model (active/concurrent users, update and publish rates, payload sizes, destination fan-out, and retention), representative load and soak tests, measured Telegram/Serverless/Cloudflare/D1 limits, and documented SLOs, backpressure, recovery, monitoring, and cost. Report measured capacity and bottlenecks; do not invent a pass threshold.
- Prioritize critical/high-impact risks and fixes by severity, likelihood, evidence, and user impact. Prefer concrete remediation and verification steps over generic advice; distinguish implemented, locally tested, deployed, and production-validated states.

## Layout and runtime
- `tgcloud/schema.js`: persistent schema.
- `tgcloud/handlers/*.js`: flat Telegram update handlers.
- `tgcloud/lib/**/*.js`: editor, renderer, page delivery, publishing, quotas, localization and compatibility.
- `app/miniapp_static/**`: active browser UI.
- `functions/**`, `cloudflare/d1/**`: Mini App authentication, bridge, upload, support and scheduled-reminder metadata (never post contents).
- `workers/schedule-reminders/**`: separate Cron-only Worker using existing D1 and B2B relay credentials.
- `tests/serverless/*.test.mjs`: active JS suite, `npm test` from root; Node 24.
- `md_files/docs/archive/**`: historical Markdown plans; `docs/archive/**` retains README files and Python tests as text. Neither is active runtime/tests.
- Billing is maintained in `ihhaiq/richDonate` on `main`; no active `subscription-bot/` project in this repository.

## Frontend design and UI work
- Before designing or changing a frontend, read [DESIGN.md](DESIGN.md), [the design skill](.github/skills/frontend-design/SKILL.md), and [the polish checklist](md_files/docs/design-polish-checklist.md). Use the [Frontend Design Expert](.github/agents/frontend-design.agent.md) when a focused UI/UX workflow is useful.
- Preserve the active product's direction and real behavior; do not install or copy third-party skills wholesale. The research and adopted principles are recorded in [frontend-design-agent.md](md_files/docs/frontend-design-agent.md).
- Mini App direction is locale/user-driven. Never force RTL or LTR globally: respect the runtime's `lang`/`dir`, use logical CSS properties, and verify both directions when relevant.
- Keep authenticated Telegram Mini App pages `noindex`; do not add Open Graph preview assets to those pages. Browser zoom must remain available.
- For visual claims, require rendered evidence from actual pages and states. If browser/WebView access is unavailable, state that visual QA was not performed. Do not equate static/unit tests with visual or Telegram WebView validation.

Use SDK `api`, `db`, `fetch`, `InputFile` in the isolated V8 runtime. No filesystem/npm runtime dependencies.
Prefer relative project imports ending in `.js`; existing `schema`/`lib/...` module-name imports are supported.
Await DB calls. Code deployment and schema migration are separate. Do not reintroduce Aiogram, Railway, PostgreSQL or Redis runtime.
Telegram Serverless has a hard ceiling of 100 deployable modules. Before adding a runtime module, count `tgcloud/schema.js`, `tgcloud/handlers/*.js`, `tgcloud/endpoints/*.js` and every `tgcloud/lib/**/*.js` file (including locale modules). Keep the total at or below 100; consolidate related code into an existing module before adding a module when necessary, then verify all imports and tests. If the platform rejects a deployment at that count, reduce the count further before retrying.

## Data and authorization
Telegram Serverless owns `rich_pages`, editor sessions, publish destinations/permissions, user-picker state, usage, error configuration and compatibility.
D1 retains existing bridge correlation/identity, owner-scoped advisory page mirrors and legacy emoji-pack records pending verified migration. The Mini App's active custom-emoji pack registry moves to Telegram Serverless on per-user import; keep D1 records for recovery until migration is verified. D1 must not become a second authoritative page database or billing store.
Binding is `DB`. Do not silently remove/migrate existing packs or mirrors.
Authenticate Telegram initData before UI access and on the server. No client owner/plan/developer flag can grant access.
Check owner and revision before page changes; preserve CAS, request deduplication, mutation locks and global backpressure.
Do not delete compatibility tables, old callbacks or imported state because their original Python implementation is gone.

## RCB1 Mini App bridge
Relay: `@Richminiappsbot`; main: `@RichCustomizebot`; private bridge chat: `-1003993506865`; protocol: `RCB1`.
Preserve exact bridge chat, target username and sender checks. Numeric relay identity is pinned via PING.
Bot-to-Bot Mode is required. Commands include ping/pages/page/create/save/delete/destinations/publish/user_picker/err.
Keep legacy `rcb_client_error` compatibility. SAVE/DELETE require revision tokens.
Never stale-retry PUBLISH or USER_PICKER. Errors must exclude tokens, initData, page contents and payment secrets.

## Editor and publication
Fetch user pages at every Mini App startup; block editing until startup succeeds.
Preserve native-picker resume and explicit Save; local drafts are not authoritative saved pages.
Startup failure retains the blocking X state and localized retry behavior.
Never send an empty rich message. Telemetry failure must not turn successful Telegram publication into a failed publish result.
Branding visibility is a persistent Telegram Serverless account preference, separate from the financial `branding_entitlements` record. Only a trusted active plan, developer entitlement or permanent branding purchase may change it; eligible accounts default to hidden, while other users retain the purchase link.
Saved rendering uses authenticated stored owner and quota baseline, including inline/guest/page navigation.
Content sync must not overwrite a saved page's name with a stale session title.
Exact normalized own-page names can be called in inline/guest; duplicate names refuse selection. Shared page-code behavior is preserved.
Save/rename/restore and Mini App create/save reject normalized names used by another page of the same owner; updating the same page is allowed.
Owner mutation locks have leases; unit tests do not prove exactly-once or full production concurrency.

## Developer access and localization
IDs: `tgcloud/lib/developer-access.js`. Preserve configured local IDs.
Only `isDeveloper` on a trusted Telegram actor grants internal product quota exemptions.
Authentication, ownership, revision checks, deduplication, locks, transport bounds and Telegram API limits still apply.
Supported locales: ar/en/es/de/it/pt/nl/pl/uk/ru/tr/ur/hi/id/ja/ko/vi/th/zh-hans/zh-hant.
Removed locales: fr/fa/ku/he. Catalogs: `tgcloud/lib/lang/`; developer panel Arabic-only.
Arabic copy uses the owner's wording, including «تليكرام».

## Subscriptions: approved specification versus current runtime
`md_files/sups.md` is the approved product specification, dated 2026-10-10:
- Text: 20000/25000/32768.
- Total nested blocks/items: 50/200/500.
- Depth: 4/8/16; media per message: 10/25/50; columns per table: 8/12/20.
- Saved pages: 12/50/150; emoji packs: 2/8/50.
- Plus 150 Stars, Golden 350 per 30 days; manual renewal.
- Branding: separate permanent 99-Star purchase, or included while Plus/Golden is active.
- Golden early access has no named experimental features yet.

Do NOT claim these new numbers are enforced merely because they appear in docs/donation UI.
Editor runtime still has older caps; [rollout](md_files/docs/subscription-rollout.md) tracks remaining work.
`editor-subscriptions.js` receives, validates and persists RDB purchase/refund
events from Rich Donate, and acknowledges accepted or duplicate events. The
event ledger and gift-entitlement path exist in this repository; a live
Bot-to-Bot handshake, Telegram Stars acceptance, and production entitlement
activation/renewal/refund remain unverified. Do not describe those live flows
as complete based on local code or tests alone; see the [rollout](md_files/docs/subscription-rollout.md).
Legacy trusted records from `richdonate:verified` remain readable.
For every subscription, payment, purchase, branding, renewal, refund, gift, receipt, reminder, or billing-contract change, inspect the current local integration and [rollout](md_files/docs/subscription-rollout.md), then explicitly tell the owner whether `ihhaiq/richDonate` also needs a change. If it does, list the required behavior/contract and verification still needed; if it does not, say so. Do not claim a change in that separate repository is implemented or verified without evidence, and do not edit it unless the owner explicitly asks.
Saved templates and saved page history remain cancelled. Scheduled publishing is deployed and the owner confirmed using it on 2026-10-25. `tgcloud/lib/scheduled-publish.js` stores message snapshots and consumes verified RCB1 reminders; `workers/schedule-reminders/` is the separate Cloudflare Cron Worker. Cloudflare holds IDs/times only. `/scheduled` supports listing and canceling pending jobs; rescheduling an existing job is not implemented. Date entry uses Baghdad `MM-DD hh:mm AM/PM`; Free is limited to four days and active Plus/Golden to two calendar months. See `md_files/docs/scheduling.md` for architecture, known reliability gaps and tests. Free allows 2 destinations per scheduled post; Plus=5 and Golden=15 remain provisional.
Operational `page_snapshots`, revision CAS and session undo/redo remain required.

Preserve old saved content over the free text cap without allowing expansion. Trusted baseline must come from owner-verified stored pages, never unsaved session blocks.
Cloudflare PUT may use a matching owner-specific mirror; missing/stale mirrors fail closed to Free.
Serverless independently rechecks. Unsaved direct publication has no grandfather exception.
Final Telegram message limits include branding/generated text/blocks. Developer cannot bypass Telegram limits.
Do not assume `String.length`, Unicode characters and UTF-8 byte counts are identical.
The branding purchase button deep-links to `https://t.me/richDonateBot?start=cart_branding` only for users without branding rights. Permanent-rights holders and active Plus/Golden subscribers can choose to show or hide branding per post; old paid receipts/branding rights must remain valid.
The welcome «بوتاتي» button is removed; legacy runtime/data were not deleted.

## Cleanup and change log
- Every completed code, test, schema, UI or documentation change updates `md_files/log.md` in the same batch.
- Record date, change, reason, files, actual tests and GitHub versus deployment state. Never log secrets/private content.
- `md_files/log.md` is the only active change history. `md_files/PROJECT-LOG.md` is a pointer to its archived baseline.
- Remove/move only files proven obsolete; validate imports, links and tests. Keep uncertain runtime modules and SQL until a separate dependency/data audit.
- No unrelated feature work during cleanup. Do not change financial behavior just to tidy files.

## Deployment
User authorized Cloudflare Pages Git auto-deploy from `serverless-cleanup`; no `[CF-Pages-Skip]` unless reversed. Verify deployment separately.
Run Telegram Serverless `tgcloud push` only after the owner explicitly authorizes the deployment and confirms its target and scope. After an authorized push, verify the deployed revision and served assets; supplying commands or pushing GitHub does not prove Telegram deployment.
Migrations, webhook changes, production data cleanup and architecture changes require separate explicit authorization.
Review schema and diff before any separately authorized production action. Never commit `.tgcloud/`, tokens, `.env` or `node_modules/`.

## Documentation locations
- Markdown documents now live under `md_files/`, retaining their prior relative hierarchy. README and AGENT/AGENTS files stay at their original paths. Keep links current.
