# Telegram Serverless notes for Rich Customize

Primary reference: https://core.telegram.org/bots/serverless

## Platform model

- Isolated V8 runtime.
- Built-in persistent SQLite-backed database.
- The deployable source set is `tgcloud/schema.js`, `tgcloud/lib/**/*.js`,
  `tgcloud/endpoints/*.js`, and one-level `tgcloud/handlers/*.js`. A
  configured Mini App static build can be hosted with the bot. Run CLI from
  the repository root; the current live deployment is not inferred here.
- Prefer project-relative imports ending in `.js`; existing module-name imports (`schema`, `lib/...`) are still present. SDK imports use `sdk` and `sdk/db`.
- The Serverless SDK supplies `api`, `db`, `fetch`, `InputFile`, `BotApiError`, and `EndpointError`.
- `api.getFileContent(file_id)` returns a `Uint8Array`; Bot API downloads are capped at 20 MB.
- `InputFile` uploads raw bytes through Bot API methods.
- `push` and `migrate` are separate operations.
- Since 2026-10-06, Telegram Serverless supports hosting a configured Mini App static build at `https://app<app_id>.tgcloud.ai/` and Mini App `endpoints/` called with `Telegram.WebApp.Serverless.call`. Endpoints receive verified `ctx.initData`; see the [official Serverless guide](https://core.telegram.org/bots/serverless) and the [Mini App migration plan](./miniapp-serverless-migration.md).
- If SQLite or a required table is unavailable, database-backed work fails closed. Unsaved editor drafts remain local and are not authoritative saved pages.

## Serverless SQL DB limits reported by the owner

Measurements supplied on 2026-12-02:

- Total stored database payload: 496.0625 MiB was accepted; another 64 KiB
  failed.
- Single BLOB insert: 62 MiB passed; 63 MiB hit the query-memory limit.
- Rows inserted in one statement: 10,000 passed; 10,001 was rejected.
- Rows scanned by one query: 50,000 passed; 50,001 was rejected.

These are observed platform/database boundaries, not safe operating targets
or request-rate/concurrency guarantees. Keep headroom and validate with the
actual workload; the results do not define a supported requests-per-second
rate.

## Current persistent tables

- `rich_pages` — saved pages, preserving legacy IDs and payload fields.
- `editor_sessions`, `editor_album_items` — persistent editor/FSM and album-collection state.
- `editor_gift_entitlements` — idempotent Rich Donate developer gifts and their recipient-notification retry state; this is separate from Stars events and monthly campaign gifts.
- `managed_chats`, `managed_publish_panels` — publish destinations and the saved publish-management panel.
- `guest_messages`, `page_navigation_sessions`, `popup_states` — Guest/published-message callback compatibility.
- `developer_states` — short-lived /dev import flow state.
- `legacy_states` — compatibility copy of imported legacy JSON namespaces; converted subsystems hydrate or lazily restore their live tables from it.
- `processed_updates`, `request_windows` — idempotency and throttling state.
- `miniapp_bridge_requests` — short-lived RCB1 Mini App bridge request IDs/status for deduplication and mutation-response replay.
- `miniapp_user_picker_requests` — short-lived native Mini App `request_users` state, bound to owner/page/block/revision.
- `usage_users`, `usage_minutes`, `usage_runtime` — persistent Serverless usage/operational statistics.
- `start_attributions` — one first-`/start` source per newly observed user, keyed by the existing Telegram user ID; stores only the allowlisted source and timestamp, not another profile field.
- `user_aliases`, `user_alias_syncs` — usernames learned for users from authenticated Telegram updates and `getChat`, indexed for `/info` and guest username lookup.
- Telegram Guest Mode updates arrive through `handlers/guest_message.js`, not the normal `handlers/message.js` path. Enable Guest Mode for the bot in BotFather. Guest requests can receive exactly one reply, sent with `answerGuestQuery`; `/info @username`, `/info@RichCustomizebot @username`, and `/id` use this response path and do not require the bot to join the group. Telegram's Bot API 10.0 documentation describes the guest update and the `answerGuestQuery` contract: [Guest Bots](https://core.telegram.org/bots/features#guest-bots), [answerGuestQuery](https://core.telegram.org/bots/api#answerguestquery).
- `/info @username` or `/info <user-id>` looks up a stored account in any chat, including group/guest use; `/info@RichCustomizebot @username` is accepted. `/id` and `/id@RichCustomizebot` show the invoking user's own profile using the same layout. Replying to a user's message or sending `/info` without an argument also works. Account details appear as ordinary bullet paragraphs, followed by a divider and an open-by-default «صورة الحساب» details block containing only the available profile photo. The numeric account ID is available through its copy button, without a duplicate text row. The profile also shows all usernames currently available from Telegram and the trusted subscription tier; configured developers display their Developer tier, not Free. Profile fields use Telegram updates or `usage_users`; primary usernames are indexed directly, and `getChat`'s optional `active_usernames` are indexed when the user next interacts with the bot. Consequently, an additional username becomes searchable after that user's next observed update; historical users are indexed gradually, not by scanning the entire user table. Telegram does not resolve arbitrary private-user usernames to IDs, so a username not yet present in the bot's indexed data cannot be looked up. A cached alias is confirmed against `getChat` when that request succeeds; if Telegram lookup fails, cached secondary usernames are used only when they were confirmed within the previous seven days. An alias Telegram no longer reports as active is rejected when Telegram lookup succeeds. A bare mention such as `@RichCustomizebot @username` is delivered through Telegram Guest Mode only when the bot's Guest Mode is enabled in BotFather; otherwise group privacy settings may prevent the bot from receiving it. If the bot is a group member, `/info@RichCustomizebot @username` is the addressed command alternative. Telegram `getUserProfilePhotos` is queried for the selected user's numeric ID; the largest size from the latest photo set is embedded as `photo: { type: 'photo', media: file_id }` per `InputRichBlockPhoto`. If no photo exists, the list appears without a photo section or no-photo message. If fetching the photo fails, the list includes a localized photo-error footer. If Telegram denies photo sending in a group, `/info` retries the rich message without the photo section or a user-visible error; other send failures are surfaced instead of silently replacing the rich layout with plain text. Guest `/info` failures are logged under `guest_message` and return a localized safe diagnostic with the update reference.
- Guest page and user lookup use distinct input forms: `@RichCustomizebot @username` is a username lookup; `/info@RichCustomizebot <numeric-id>` is a numeric user lookup; `/id` is the caller's own account. A standalone exact token after the guest bot mention is a page code, while other text resolves only as the caller's exact saved-page name. Use `@RichCustomizebot /page <name>` to force name matching when a page title resembles a username or code. Page names are never split into arbitrary code candidates, and a numeric user ID is not inferred from a bare guest mention.
- A Guest page lookup that finds no matching owned name or visible code is ignored: do not call `answerGuestQuery` and do not send a page-unavailable message. Rendering failures after a match remain reportable and receive a safe response.
- Saved-page visibility is authoritative in Telegram Serverless `rich_pages.visibility`: `private` is the schema default and applies to older rows; `everyone` allows non-owners to open a page by its exact code only. Page names resolve only against the caller's own pages. The owner changes visibility from the page editor; every callback checks page ownership. Both a missing code and a private page return the same neutral unavailable response. Inline and Guest page-code lookups are limited to 15 per user and 120 globally per 10 seconds. New page codes remain eight random hexadecimal characters; allocation checks collisions without changing the existing code format. Changing a page to private blocks future lookups/open callbacks but cannot retract messages or copies already published elsewhere.
- The developer's public demo page is `رسالة Rich التجريبية` with the reserved code `AAAaj`. It is created automatically when the configured developer opens `/pages` or starts the page section. It remains public for guest code lookup and is protected at bot, Mini App bridge, backup-import, rename, save and restore paths against use by another owner. Normal generated page codes remain eight random hexadecimal characters; `AAAaj` is a reserved explicit demo code, not a format change for generated codes.
- The public demo page follows owner authorization: any guest may invoke `AAAaj` by code, while edit, rename, delete and visibility callbacks require the configured developer owner. Page-transfer, backup-import and restore paths reject/reject preserving the reserved demo identity under another owner.
- Private chat also accepts an exact public saved-page code directly or through `/page <code>` and renders the page for that caller. Private name lookup remains owner-only; a missing/private code does not expose page existence. Guest Mode remains required for code lookup in group chats.
- The schema change is declared in `tgcloud/schema.js`; Telegram Serverless' schema-diff migrator is the migration (no separate hand-written `ALTER TABLE` file). Review with `npm run migrate -- --local --dry-run`; it must show only the expected new `rich_pages.visibility` column and `start_attributions` table. Before applying, make and verify a database backup and confirm the target environment. Then run the separately authorized `npm run migrate -- --local` and verify a repeated dry-run reports no pending changes. The `visibility` default preserves old rows as private. Page backups include visibility, and old backup files without it import as private. A source change or local test does not apply the migration or deploy the bot.
- Private `/stats` is restricted to configured developers. It reports first-`/start` new-user counts for `direct`, `rn`, `rc`, `ex`, `tt`, `ig`, `yt`, and `fb`; today follows Baghdad midnight and the 7-day figure is a rolling 7×24 hours. An existing user is not newly attributed, and the first recorded source is never overwritten. Counts begin after migration and deployment and cannot be backfilled. The exact campaign text and owner-provided channel links are in the [promotion plan](./promotion-plan.md).
- Opening a saved page from a Guest inline message responds with `sendRichMessage` using `ephemeral_message_parameters.callback_query_id` and `replace_callback_query_message`, without `chat_id` or `receiver_user_id`. This lets Telegram resolve the callback's chat and display the page ephemerally instead of sending it to the clicking user's private chat. Telegram excludes channel direct-message chats from ephemeral replies. Subscriber-only page buttons still require the recorded Guest message chat context for membership verification.
- `/info` through a guest update is handled in the dedicated guest handler; it uses the sender's guest-message context and `answerGuestQuery` rather than attempting `sendMessage` to a group where the bot is not a member. A plain-text mention can still be delivered only when Telegram recognizes it as a Guest Mode invocation; the bot must have Guest Mode enabled in BotFather. Guest Mode provides a single reply and does not grant chat history or ongoing updates.
- `page_snapshots` — bounded page recovery snapshots.
- `maintenance_locks` — prevents duplicate import/export/snapshot/refresh operations.

## Developer panel

The old Python /dev actions have Serverless equivalents. PostgreSQL/Redis-specific diagnostics were replaced with Serverless SQLite diagnostics rather than emulated. Editor/FSM activity is backed by the persistent `editor_sessions` table and is part of the migrated Serverless implementation.

The panel has a **Beta testers** section for adding/removing Telegram IDs; this
controls tester membership only and does not change a feature's public release
state. The panel's **Guide** button describes the current menu paths. See the
[developer panel guide](./developer-panel.md).

Feature access, early-access registration and the first auto-completion
groups, block selection, filters and current media limitations are documented
in [auto-completion.md](./auto-completion.md).
The corresponding `feature_beta_users`, `feature_waitlist`,
`auto_completion_configs`, `auto_completion_post_events` and
`auto_completion_reactions` tables are declared in the schema. As with other
schema changes, deployment and migration are separate; tests do not imply that
either has been performed.

Backup import keeps legacy pages even above 12. The limit is a new-page creation rule only.

The old backup format `rich-customize-json-backup-v1` remains supported so Railway exports can be moved into Serverless without rewriting page IDs. `managed_chats.json` is imported into the live publish tables, and new exports regenerate that legacy-format file from the live Serverless rows. `rich_media.json` remains compatibility metadata only because the page blocks themselves retain the Telegram media `file_id` values used for rendering.

The developer tools menu includes Telegram Bot API settings backed by
`setMySettings`. Each action changes only its selected setting; an empty
inline-query placeholder restores Telegram's default. Callback-query mode is
kept at `default` because current developer actions require message-bearing
callbacks. This is source/test coverage, not confirmation that the settings
were accepted by Telegram in production.

The editor and Mini App support `expandable_blockquote` rich blocks, including
nested supported blocks, optional author credit, import, editing, preview and
rendering. Both `expandable_blockquote` and Telegram's alternate
`expandable_block_quotation` input spelling are normalized to the canonical
output type. Live deployment and Telegram acceptance remain unverified.


## Mini App B2B bridge

The repository configures a Serverless static build and direct Mini App
endpoints. A prior deployment note records revision 136 with 70 static files;
the live revision and BotFather launch URL are not verified here. Direct
endpoints cover editor identity, pages, destinations, publishing, native
user-picker, and custom-emoji pack/import/preview operations. Media,
performance telemetry, and first-time legacy emoji-pack import still use
Cloudflare; the Cloudflare-origin `/me` does not provide trusted paid-plan
data. If the first import fails, only a trusted configured developer may add
packs while migration remains pending; later import merges old names without
dropping those new packs. D1 keeps bridge/support metadata and legacy emoji
pack data; records are not deleted during import. Serverless page CRUD no
longer sends saved pages to Cloudflare; old owner-specific D1 mirrors remain
untouched and may be stale. The legacy `full_sync` bridge action is disabled.
See the [migration plan](./miniapp-serverless-migration.md) for the boundary
and outstanding acceptance gates.

Serverless bridge commands are accepted only from `@Richminiappsbot` in private bridge chat `-1003993506865`, addressed to `@RichCustomizebot` with protocol `RCB1`. Numeric relay identity is paired only by the initial PING.

The bridge supports page list/read/create/save/delete, destination discovery, publishing and native user-picker preparation. Page/destination reads use JSON documents where appropriate. SAVE and DELETE require revision tokens. PUBLISH and USER_PICKER are never stale-retried because they create external side effects.

Bridge errors, transport failures, rate-limit alerts and unauthorized access attempts are sent through the existing error-log subsystem when its developer-configured channel is enabled.

### Request-rate guards

- Direct Mini App endpoint requests share a code-level limit of 120 per 10
  seconds. Non-priority actions are capped at 100 in that window, leaving up
  to 20 slots for `create`, `save`, `delete` and `publish`; the combined total
  still cannot exceed 120.
- Per-user limits are tracked per action: 6 mutations or 15 reads per 10
  seconds, with `custom_emoji_pack_read` allowed 60. Developers bypass these
  per-user limits, not the global endpoint limit.
- RCB1 bridge traffic uses a separate global limit of 120 per sender bot per
  10 seconds, with per-owner/per-action limits. These are application guards,
  not Telegram Serverless SQL or Telegram API capacity guarantees. Exceeding
  a guard returns a rate-limit error; a durable general operation queue is not
  implemented.

## Legacy published callback compatibility

Published Telegram messages keep their original `callback_data`, so Serverless must continue accepting callback formats emitted by the Python bot.

- `r:page:<page_id>[:source_page_id[:navigation_token]]` and `r:spage:...` remain the canonical page callbacks.
- Legacy raw `r:cbd:...` and `r:cbds:...` callbacks are accepted as aliases for `r:page:...` and `r:spage:...`.
- Imported `button_popups.json` is retained in `legacy_states`; missing popup tokens are restored lazily into `popup_states` when an old published button is pressed.
- Imported `guest_messages.json` is retained in `legacy_states`; missing Guest inline-message context is restored lazily into `guest_messages`.
- `page_navigation.json` is accepted by backup import and valid navigation sessions are restored lazily into `page_navigation_sessions` while they are still within the same 24-hour TTL used by main.
- Expired navigation tokens are intentionally not revived.
- Page visibility is checked again on every `r:page:`/`r:spage:` open and navigation render, so a saved navigation token does not preserve guest access after a page becomes private.
