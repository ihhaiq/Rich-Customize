import { index, integer, json, real, table, text, uniqueIndex } from 'sdk/db';

export const richPages = table('rich_pages', {
  pageId: text('page_id').primaryKey(),
  ownerId: integer('owner_id').notNull(),
  title: text('title').notNull(),
  blocks: json('blocks').notNull().default([]),
  buttons: json('buttons').notNull().default([]),
  buttonsPerRow: integer('buttons_per_row').notNull().default(1),
  buttonsAlign: text('buttons_align').notNull().default('center'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  revision: integer('revision').notNull().default(1),
  syncSeq: integer('sync_seq').notNull().default(0),
  visibility: text('visibility').notNull().default('private'),
  // 1 = existing page (publish only); 2 = new page under unified quotas.
  quotaVersion: integer('quota_version').notNull().default(1),
}, (t) => ({
  ownerUpdatedIdx: index('idx_rich_pages_owner_updated').on(t.ownerId, t.updatedAt),
}));

// Editor subscriptions are distinct from Managed Bot licenses.
// Only trusted Telegram-side billing code may write verified entitlements.
export const editorSubscriptions = table('editor_subscriptions', {
  userId: integer('user_id').primaryKey(),
  plan: text('plan').notNull().default('free'),
  status: text('status').notNull().default('inactive'),
  source: text('source').notNull().default(''),
  startedAt: integer('started_at').notNull().default(0),
  expiresAt: integer('expires_at').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  expiresIdx: index('idx_editor_subscriptions_expires').on(t.status, t.expiresAt),
}));

// Each verified donation event is also the durable entitlement record. This
// keeps event idempotency and the benefit grant in one atomic row.
export const editorEntitlementEvents = table('editor_entitlement_events', {
  eventId: text('event_id').primaryKey(),
  kind: text('kind').notNull(),
  orderId: text('order_id').notNull(),
  purchaseOrderId: text('purchase_order_id'),
  refundOrderId: text('refund_order_id'),
  userId: integer('user_id').notNull(),
  plan: text('plan').notNull(),
  permanentBranding: integer('permanent_branding').notNull().default(0),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull(),
  purchaseChargeId: text('purchase_charge_id'),
  referenceChargeId: text('reference_charge_id'),
  paidAt: integer('paid_at').notNull(),
  receivedAt: integer('received_at').notNull(),
}, (t) => ({
  userPaidIdx: index('idx_editor_entitlement_events_user_paid').on(t.userId, t.paidAt),
  orderIdx: index('idx_editor_entitlement_events_order').on(t.orderId),
  purchaseOrderUnique: uniqueIndex('uq_editor_entitlement_purchase_order').on(t.purchaseOrderId),
  purchaseChargeUnique: uniqueIndex('uq_editor_entitlement_purchase_charge').on(t.purchaseChargeId),
  refundOrderUnique: uniqueIndex('uq_editor_entitlement_refund_order').on(t.refundOrderId),
}));

export const editorGiftEntitlements = table('editor_gift_entitlements', {
  requestId: text('request_id').primaryKey(),
  actorId: integer('actor_id').notNull(),
  userId: integer('user_id').notNull(),
  plan: text('plan').notNull(),
  months: integer('months').notNull(),
  startedAt: integer('started_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  createdAt: integer('created_at').notNull(),
  notificationStatus: text('notification_status').notNull().default('pending'),
  notificationLeaseUntil: integer('notification_lease_until').notNull().default(0),
  notificationAttempts: integer('notification_attempts').notNull().default(0),
}, (t) => ({
  userStartIdx: index('idx_editor_gift_entitlements_user_start').on(t.userId, t.startedAt),
}));

export const richDonateBridge = table('richdonate_bridge', {
  key: text('key').primaryKey(),
  botId: integer('bot_id').notNull(),
  pinnedAt: integer('pinned_at').notNull(),
});

export const developerStates = table('developer_states', {
  userId: integer('user_id').primaryKey(),
  state: text('state').notNull(),
  fileId: text('file_id'),
  fileName: text('file_name'),
  createdAt: integer('created_at').notNull(),
  summary: json('summary'),
});

export const legacyStates = table('legacy_states', {
  namespace: text('namespace').primaryKey(),
  payload: json('payload').notNull().default({}),
  updatedAt: integer('updated_at').notNull(),
});

export const usageUsers = table('usage_users', {
  userId: integer('user_id').primaryKey(),
  username: text('username'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  languageCode: text('language_code'),
  firstSeen: integer('first_seen').notNull(),
  lastSeen: integer('last_seen').notNull(),
  privateSeenAt: integer('private_seen_at'),
  events: integer('events').notNull().default(0),
}, (t) => ({
  recentIdx: index('idx_usage_users_recent').on(t.lastSeen),
  privateSeenIdx: index('idx_usage_users_private_seen').on(t.privateSeenAt),
}));

export const startAttributions = table('start_attributions', {
  userId: integer('user_id').primaryKey(),
  source: text('source').notNull().default('direct'),
  startedAt: integer('started_at').notNull(),
}, (t) => ({
  startedSourceIdx: index('idx_start_attributions_started_source').on(t.startedAt, t.source),
}));

export const userAliases = table('user_aliases', {
  username: text('username').primaryKey(),
  userId: integer('user_id').notNull(),
  checkedAt: integer('checked_at').notNull(),
}, (t) => ({
  userIdx: index('idx_user_aliases_user').on(t.userId),
}));

export const userAliasSyncs = table('user_alias_syncs', {
  userId: integer('user_id').primaryKey(),
  checkedAt: integer('checked_at').notNull(),
});

export const usageMinutes = table('usage_minutes', {
  minute: integer('minute').primaryKey(),
  updates: integer('updates').notNull().default(0),
  failures: integer('failures').notNull().default(0),
  durationMs: real('duration_ms').notNull().default(0),
});

export const usageRuntime = table('usage_runtime', {
  id: integer('id').primaryKey(),
  startedAt: integer('started_at').notNull(),
  totalUpdates: integer('total_updates').notNull().default(0),
  failedUpdates: integer('failed_updates').notNull().default(0),
  handlerMsTotal: real('handler_ms_total').notNull().default(0),
  handlerMsMax: real('handler_ms_max').notNull().default(0),
  previewSuccess: integer('preview_success').notNull().default(0),
  previewFailed: integer('preview_failed').notNull().default(0),
  publishSuccess: integer('publish_success').notNull().default(0),
  publishFailed: integer('publish_failed').notNull().default(0),
  rateLimited: integer('rate_limited').notNull().default(0),
});

export const pageSnapshots = table('page_snapshots', {
  snapshotId: text('snapshot_id').primaryKey(),
  payload: json('payload').notNull().default({}),
  createdAt: integer('created_at').notNull(),
  pageCount: integer('page_count').notNull().default(0),
});

export const pageBackupTransfers = table('page_backup_transfers', {
  code: text('code').primaryKey(),
  sourceId: integer('source_id').notNull(),
  destinationId: integer('destination_id'),
  status: text('status').notNull().default('pending'),
  sourceSnapshot: json('source_snapshot').notNull().default([]),
  destinationSnapshot: json('destination_snapshot').notNull().default([]),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  confirmedAt: integer('confirmed_at'),
  recoveryExpiresAt: integer('recovery_expires_at'),
}, (t) => ({
  sourceIdx: index('idx_page_backup_transfers_source').on(t.sourceId, t.status),
  destinationIdx: index('idx_page_backup_transfers_destination').on(t.destinationId, t.status),
  expiresIdx: index('idx_page_backup_transfers_expires').on(t.expiresAt),
  recoveryIdx: index('idx_page_backup_transfers_recovery').on(t.recoveryExpiresAt),
}));

export const maintenanceLocks = table('maintenance_locks', {
  name: text('name').primaryKey(),
  expiresAt: integer('expires_at').notNull(),
});


export const editorSessions = table('editor_sessions', {
  userId: integer('user_id').primaryKey(),
  chatId: integer('chat_id').notNull(),
  state: text('state').notNull().default('managing'),
  blocks: json('blocks').notNull().default([]),
  messageButtons: json('message_buttons').notNull().default([]),
  buttonsPerRow: integer('buttons_per_row').notNull().default(1),
  buttonsAlign: text('buttons_align').notNull().default('center'),
  currentPageId: text('current_page_id'),
  currentPageTitle: text('current_page_title'),
  currentBlockId: text('current_block_id'),
  pendingAddType: text('pending_add_type'),
  addStep: text('add_step'),
  addPayload: json('add_payload').notNull().default({}),
  premiumEmojiPack: json('premium_emoji_pack'),
  expectedType: text('expected_type'),
  editField: text('edit_field'),
  headingSize: integer('heading_size'),
  addPromptChatId: integer('add_prompt_chat_id'),
  addPromptMessageId: integer('add_prompt_message_id'),
  managementChatId: integer('management_chat_id'),
  managementMessageId: integer('management_message_id'),
  blockScrollOffset: integer('block_scroll_offset').notNull().default(0),
  blockScrollEnabled: integer('block_scroll_enabled').notNull().default(1),
  currentButtonId: text('current_button_id'),
  pendingButtonAction: text('pending_button_action'),
  pendingButtonText: text('pending_button_text'),
  pendingButtonType: text('pending_button_type'),
  pendingChildType: text('pending_child_type'),
  nestedDetailsId: text('nested_details_id'),
  nestedChildId: text('nested_child_id'),
  nestedAction: text('nested_action'),
  pagesSearchQuery: text('pages_search_query').notNull().default(''),
  pagesSortMode: text('pages_sort_mode').notNull().default('updated'),
  renamePageId: text('rename_page_id'),
  pagesPageIndex: integer('pages_page_index').notNull().default(0),
  deletedPageId: text('deleted_page_id'),
  deletedPageSnapshot: json('deleted_page_snapshot'),
  deletedPageIndex: integer('deleted_page_index'),
  deletedPageWasCurrent: integer('deleted_page_was_current'),
  undoStack: json('undo_stack').notNull().default([]),
  redoStack: json('redo_stack').notNull().default([]),
  previewMessageIds: json('preview_message_ids').notNull().default([]),
  blockPreviewMessageIds: json('block_preview_message_ids').notNull().default({}),
  blockPeekMessageId: integer('block_peek_message_id'),
  pendingUserState: json('pending_user_state'),
  resumingUserButtons: integer('resuming_user_buttons').notNull().default(0),
  buttonPreviewMessageId: integer('button_preview_message_id'),
  postSelectedChatIds: json('post_selected_chat_ids').notNull().default([]),
  postSilent: integer('post_silent').notNull().default(0),
  postProtected: integer('post_protected').notNull().default(0),
  postSchedulePending: integer('post_schedule_pending').notNull().default(0),
  lastActivityAt: integer('last_activity_at').notNull(),
}, (t) => ({
  activityIdx: index('idx_editor_sessions_activity').on(t.lastActivityAt),
}));


export const pageNavigationSessions = table('page_navigation_sessions', {
  token: text('token').primaryKey(),
  userId: integer('user_id').notNull(),
  stack: json('stack').notNull().default([]),
  previousStack: json('previous_stack'),
  externalRoot: integer('external_root').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  userUpdatedIdx: index('idx_page_navigation_user_updated').on(t.userId, t.updatedAt),
}));

export const popupStates = table('popup_states', {
  token: text('token').primaryKey(),
  text: text('text').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  updatedIdx: index('idx_popup_states_updated').on(t.updatedAt),
}));


export const processedUpdates = table('processed_updates', {
  updateId: integer('update_id').primaryKey(),
  expiresAt: integer('expires_at').notNull(),
}, (t) => ({
  expiresIdx: index('idx_processed_updates_expires').on(t.expiresAt),
}));

export const requestWindows = table('request_windows', {
  key: text('key').primaryKey(),
  timestamps: json('timestamps').notNull().default([]),
  version: integer('version').notNull().default(0),
  expiresAt: integer('expires_at').notNull(),
}, (t) => ({
  expiresIdx: index('idx_request_windows_expires').on(t.expiresAt),
}));


export const miniappSyncState = table('miniapp_sync_state', {
  id: integer('id').primaryKey(),
  seq: integer('seq').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const miniappSyncOutbox = table('miniapp_sync_outbox', {
  outboxKey: text('outbox_key').primaryKey(),
  eventType: text('event_type').notNull(),
  syncId: text('sync_id').notNull(),
  ownerId: integer('owner_id').notNull(),
  pageId: text('page_id').notNull(),
  revision: integer('revision').notNull(),
  syncSeq: integer('sync_seq').notNull(),
  payload: json('payload').notNull().default({}),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: integer('next_attempt_at').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  dueIdx: index('idx_miniapp_sync_outbox_due').on(t.status, t.nextAttemptAt),
  syncIdx: index('idx_miniapp_sync_outbox_sync').on(t.syncId),
}));

export const miniappBridgeRequests = table('miniapp_bridge_requests', {
  requestId: text('request_id').primaryKey(),
  action: text('action').notNull(),
  senderBotId: integer('sender_bot_id').notNull(),
  userId: integer('user_id'),
  status: text('status').notNull().default('processing'),
  result: json('result'),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, (t) => ({
  expiresIdx: index('idx_miniapp_bridge_requests_expires').on(t.expiresAt),
  senderIdx: index('idx_miniapp_bridge_requests_sender').on(t.senderBotId),
}));


export const miniappUserPickerRequests = table('miniapp_user_picker_requests', {
  requestId: integer('request_id').primaryKey(),
  ownerId: integer('owner_id').notNull(),
  pageId: text('page_id').notNull(),
  blockId: text('block_id').notNull(),
  marker: text('marker'),
  title: text('title').notNull(),
  color: text('color'),
  baseUpdatedAt: integer('base_updated_at').notNull(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, (t) => ({
  ownerIdx: index('idx_miniapp_user_picker_owner').on(t.ownerId),
  expiresIdx: index('idx_miniapp_user_picker_expires').on(t.expiresAt),
}));

export const guestMessages = table('guest_messages', {
  inlineMessageId: text('inline_message_id').primaryKey(),
  chatId: integer('chat_id').notNull(),
  chatType: text('chat_type').notNull().default(''),
  createdAt: integer('created_at').notNull(),
});


export const editorAlbumItems = table('editor_album_items', {
  key: text('key').primaryKey(),
  userId: integer('user_id').notNull(),
  mediaGroupId: text('media_group_id').notNull(),
  messageId: integer('message_id').notNull(),
  blocks: json('blocks').notNull().default([]),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userGroupIdx: index('idx_editor_album_user_group').on(t.userId, t.mediaGroupId),
  createdIdx: index('idx_editor_album_created').on(t.createdAt),
}));


export const managedChats = table('managed_chats', {
  key: text('key').primaryKey(),
  userId: integer('user_id').notNull(),
  chatId: integer('chat_id').notNull(),
  title: text('title').notNull(),
  type: text('type').notNull().default(''),
  username: text('username'),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  userIdx: index('idx_managed_chats_user').on(t.userId),
  chatIdx: index('idx_managed_chats_chat').on(t.chatId),
}));

export const developerBroadcastChats = table('developer_broadcast_chats', {
  chatId: integer('chat_id').primaryKey(),
  title: text('title').notNull().default(''),
  type: text('type').notNull(),
  username: text('username'),
  discoveredAt: integer('discovered_at').notNull(),
});

export const developerBroadcastExclusions = table('developer_broadcast_exclusions', {
  destinationId: integer('destination_id').primaryKey(),
  destinationType: text('destination_type').notNull(),
  reasonCode: text('reason_code').notNull(),
  reasonDetail: text('reason_detail').notNull().default(''),
  excludedAt: integer('excluded_at').notNull(),
});

// One topic choice per forum group. This is owned by the GROUP (not by an
// editor account); every admin may change the default with /default.
export const forumTopicDefaults = table('forum_topic_defaults', {
  chatId: integer('chat_id').primaryKey(),
  threadId: integer('thread_id').notNull(),
  topicTitle: text('topic_title').notNull().default(''),
  updatedBy: integer('updated_by').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const managedPublishPanels = table('managed_publish_panels', {
  userId: integer('user_id').primaryKey(),
  chatId: integer('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  selectedChatIds: json('selected_chat_ids').notNull().default([]),
  updatedAt: integer('updated_at').notNull(),
});


export const brandingEntitlements = table('branding_entitlements', {
  userId: integer('user_id').primaryKey(),
  rightsRemoved: integer('rights_removed').notNull().default(0),
  source: text('source').notNull().default(''),
  currency: text('currency'),
  amount: integer('amount'),
  telegramPaymentChargeId: text('telegram_payment_charge_id'),
  paidAt: integer('paid_at'),
  updatedAt: integer('updated_at').notNull(),
});

export const brandingPreferences = table('branding_preferences', {
  userId: integer('user_id').primaryKey(),
  includeBranding: integer('include_branding').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const managedBotOrders = table('managed_bot_orders', {
  orderId: text('order_id').primaryKey(),
  userId: integer('user_id').notNull(),
  planId: text('plan_id').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull().default('XTR'),
  invoicePayload: text('invoice_payload').notNull(),
  status: text('status').notNull().default('pending'),
  licenseId: text('license_id'),
  createdAt: integer('created_at').notNull(),
  paidAt: integer('paid_at'),
}, (t) => ({
  userIdx: index('idx_managed_bot_orders_user').on(t.userId, t.createdAt),
  payloadIdx: index('idx_managed_bot_orders_payload').on(t.invoicePayload),
}));

export const managedBotPayments = table('managed_bot_payments', {
  chargeId: text('charge_id').primaryKey(),
  orderId: text('order_id').notNull(),
  userId: integer('user_id').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull().default('XTR'),
  paidAt: integer('paid_at').notNull(),
  refundedAt: integer('refunded_at'),
}, (t) => ({
  orderIdx: index('idx_managed_bot_payments_order').on(t.orderId),
  userIdx: index('idx_managed_bot_payments_user').on(t.userId, t.paidAt),
}));

export const managedBotLicenses = table('managed_bot_licenses', {
  licenseId: text('license_id').primaryKey(),
  ownerId: integer('owner_id').notNull(),
  planId: text('plan_id').notNull(),
  status: text('status').notNull().default('active'),
  expiresAt: integer('expires_at').notNull(),
  version: integer('version').notNull().default(1),
  sourcePaymentId: text('source_payment_id').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  ownerIdx: index('idx_managed_bot_licenses_owner').on(t.ownerId, t.status, t.expiresAt),
}));

export const marketingCampaignAttribution = table('marketing_campaign_attribution', {
  userId: integer('user_id').primaryKey(),
  source: text('source').notNull(),
  attributedAt: integer('attributed_at').notNull(),
  firstPublishAt: integer('first_publish_at'),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  sourceIdx: index('idx_marketing_campaign_source').on(t.source),
}));

 
// Scheduled post contents and destination states remain on Telegram Serverless.
export const scheduledPosts = table('scheduled_posts', {
  jobId: text('job_id').primaryKey(),
  ownerId: integer('owner_id').notNull(),
  revision: integer('revision').notNull().default(1),
  runAt: integer('run_at').notNull(),
  status: text('status').notNull().default('registering'),
  snapshot: json('snapshot').notNull(),
  leaseUntil: integer('lease_until').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  ownerIdx: index('idx_scheduled_posts_owner').on(t.ownerId, t.createdAt),
}));
export const scheduledPostDestinations = table('scheduled_post_destinations', {
  key: text('key').primaryKey(),
  jobId: text('job_id').notNull(),
  chatId: integer('chat_id').notNull(),
  status: text('status').notNull().default('pending'),
  failureCode: text('failure_code'),
  sentMessageId: integer('sent_message_id'),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  jobIdx: index('idx_scheduled_destinations_job').on(t.jobId),
}));

// Monthly gifts are independent of paid subscriptions and permanent branding.
export const goldenCampaigns = table('golden_campaigns', {
  month: text('month').primaryKey(),
  jobId: text('job_id').notNull(),
  issuedAt: integer('issued_at').notNull(),
  claimUntil: integer('claim_until').notNull(),
  duration: integer('duration').notNull(),
  reminderReady: integer('reminder_ready').notNull().default(0),
});
export const goldenClaims = table('golden_claims', {
  key: text('key').primaryKey(),
  userId: integer('user_id').notNull(),
  jobId: text('job_id').notNull(),
  activatedAt: integer('activated_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  reminderReady: integer('reminder_ready').notNull().default(0),
}, (t) => ({ ownerIdx: index('idx_golden_claim_owner').on(t.userId) }));

// Resumable birthday announcement queue; message content remains in Serverless.
export const goldenBroadcasts = table('golden_broadcasts', {
  round: integer('round').notNull().default(1),
  month: text('month').primaryKey(),
  jobId: text('job_id').notNull(),
  actorId: integer('actor_id').notNull(),
  revision: integer('revision').notNull().default(1),
  cursor: integer('cursor').notNull().default(0),
  runAt: integer('run_at').notNull(),
  leaseUntil: integer('lease_until').notNull().default(0),
  status: text('status').notNull().default('pending'),
});
export const goldenAnnouncements = table('golden_announcements', {
  round: integer('round').notNull().default(1),
  key: text('key').primaryKey(),
  month: text('month').notNull(),
  userId: integer('user_id').notNull(),
  status: text('status').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({ campaignIdx:index('idx_golden_announcement_month').on(t.month) }));


// Per-day cursor and at-most-once delivery ledger for subscription expiry notices.
export const subscriptionReminderScans = table('subscription_reminder_scans', {
  id: text('id').primaryKey(),
  day: integer('day').notNull(),
  cursor: text('cursor').notNull().default('0'),
  leaseUntil: integer('lease_until').notNull().default(0),
});
export const subscriptionReminderDeliveries = table('subscription_reminder_deliveries', {
  key: text('key').primaryKey(),
  userId: integer('user_id').notNull(),
  source: text('source').notNull(),
  expiresAt: integer('expires_at').notNull(),
  day: integer('day').notNull(),
  status: text('status').notNull().default('sending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: integer('next_attempt_at').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
}, (t)=>({dayIdx:index('idx_subscription_reminder_day').on(t.day,t.status)}));

export const featureBetaUsers = table('feature_beta_users', {
  userId: integer('user_id').primaryKey(),
  addedBy: integer('added_by').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const featureWaitlist = table('feature_waitlist', {
  key: text('key').primaryKey(),
  userId: integer('user_id').notNull(),
  featureKey: text('feature_key').notNull(),
  languageCode: text('language_code').notNull().default('en'),
  status: text('status').notNull().default('waiting'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: integer('next_attempt_at').notNull().default(0),
  leaseUntil: integer('lease_until').notNull().default(0),
  notifiedAt: integer('notified_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  featureStatusIdx: index('idx_feature_waitlist_status').on(t.featureKey, t.status, t.nextAttemptAt),
}));

export const autoCompletionConfigs = table('auto_completion_configs', {
  chatId: integer('chat_id').primaryKey(),
  ownerId: integer('owner_id').notNull(),
  sourcePageId: text('source_page_id'),
  blocks: json('blocks').notNull().default([]),
  groups: json('groups').notNull().default([]),
  pendingInput: json('pending_input'),
  enabled: integer('enabled').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  ownerIdx: index('idx_auto_completion_owner').on(t.ownerId, t.updatedAt),
}));

export const autoCompletionPostEvents = table('auto_completion_post_events', {
  key: text('key').primaryKey(),
  chatId: integer('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  status: text('status').notNull(),
  expiresAt: integer('expires_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  expiresIdx: index('idx_auto_completion_post_events_expires').on(t.expiresAt),
}));

export const autoCompletionReactions = table('auto_completion_reactions', {
  key: text('key').primaryKey(),
  chatId: integer('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  userId: integer('user_id').notNull(),
  groupId: text('group_id').notNull(),
  reactionIndex: integer('reaction_index').notNull(),
  active: integer('active').notNull().default(0),
  expiresAt: integer('expires_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  postIdx: index('idx_auto_completion_reactions_post').on(t.chatId, t.messageId, t.groupId, t.reactionIndex, t.active),
  expiresIdx: index('idx_auto_completion_reactions_expires').on(t.expiresAt),
}));
