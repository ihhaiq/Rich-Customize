import { rememberShowcaseChannelPost } from 'lib/showcase';
import { claimUpdate, releaseUpdate } from 'lib/request-guard';
import { observeRequest } from 'lib/usage-stats';
import { logError } from 'lib/error-log';

export default async function (message, ctx = {}) {
  const updateId = ctx?.update?.update_id;
  if (!await claimUpdate(updateId)) return;
  const started = Date.now();
  let failed = false;
  try {
    await rememberShowcaseChannelPost(message);
  } catch (error) {
    failed = true;
    await logError('edited_channel_post', error, {
      updateId,
      chatId: message?.chat?.id,
      chatType: message?.chat?.type,
      chatUsername: message?.chat?.username,
      messageId: message?.message_id,
      userId: message?.from?.is_bot ? null : message?.from?.id,
    });
    await releaseUpdate(updateId);
    throw error;
  } finally {
    try {
      await observeRequest(message?.from, Date.now() - started, failed);
    } catch {}
  }
}
