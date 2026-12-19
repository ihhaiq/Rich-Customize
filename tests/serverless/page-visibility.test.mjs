import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const ownerId = 5134669938;
const pageId = 'a1b2c3d4';
const message = {
  message_id: 100,
  chat: { id: ownerId, type: 'private' },
};

function callback(id, fromId, data) {
  return {
    id,
    from: { id: fromId, language_code: 'ar' },
    message,
    data,
  };
}

function visibilityButtons(richMessage) {
  return richMessage.blocks.find((block) =>
    block.type === 'buttons' && block.buttons.some((button) => button.text === 'خاصة'));
}

test('owner can toggle visibility immediately; selected button is primary and repeats do nothing', async () => {
  const h = await harness({ extraModules: { callback: 'handlers/callback_query' } });
  await h.session.createEditorSession(ownerId, ownerId, message.message_id);
  h.records.richPages.push({
    pageId,
    ownerId,
    title: 'Private page',
    blocks: [{ type: 'paragraph', text: 'Page content' }],
    buttons: [],
    buttonsPerRow: 1,
    buttonsAlign: 'center',
    createdAt: 1,
    updatedAt: 1,
    revision: 1,
  });

  await h.callback.default(callback('open', ownerId, 'r:pageopen:' + pageId), {
    update: { update_id: 101 },
  });
  let editorView = h.calls.filter((call) => call.method === 'editMessageText').at(-1);
  let visibility = visibilityButtons(editorView.args.rich_message);
  assert.equal(visibility.buttons[0].text, 'خاصة');
  assert.equal(visibility.buttons[0].style, 'primary');
  assert.equal(visibility.buttons[1].text, 'للجميع');
  assert.equal(visibility.buttons[1].style, undefined);
  assert.match(JSON.stringify(editorView.args.rich_message), /يمكن فتحها من صاحب الصفحة فقط/);

  await h.callback.default(callback(
    'public', ownerId, 'r:pvisibility:' + pageId + ':everyone',
  ), { update: { update_id: 102 } });
  assert.equal(h.records.richPages[0].visibility, 'everyone');
  editorView = h.calls.filter((call) => call.method === 'editMessageText').at(-1);
  visibility = visibilityButtons(editorView.args.rich_message);
  assert.equal(visibility.buttons[0].style, undefined);
  assert.equal(visibility.buttons[1].style, 'primary');

  const editsBeforeRepeat = h.calls.filter((call) => call.method === 'editMessageText').length;
  await h.callback.default(callback(
    'repeat-public', ownerId, 'r:pvisibility:' + pageId + ':everyone',
  ), { update: { update_id: 103 } });
  assert.equal(h.records.richPages[0].visibility, 'everyone');
  assert.equal(
    h.calls.filter((call) => call.method === 'editMessageText').length,
    editsBeforeRepeat,
  );

  await h.callback.default(callback(
    'private', ownerId, 'r:pvisibility:' + pageId + ':private',
  ), { update: { update_id: 104 } });
  assert.equal(h.records.richPages[0].visibility, 'private');
  editorView = h.calls.filter((call) => call.method === 'editMessageText').at(-1);
  visibility = visibilityButtons(editorView.args.rich_message);
  assert.equal(visibility.buttons[0].style, 'primary');
  assert.equal(visibility.buttons[1].style, undefined);
});

test('non-owner cannot change visibility and legacy pages display as private', async () => {
  const h = await harness({ extraModules: { callback: 'handlers/callback_query' } });
  await h.session.createEditorSession(ownerId, ownerId, message.message_id);
  h.records.richPages.push({
    pageId,
    ownerId,
    title: 'Legacy page',
    blocks: [],
    buttons: [],
    createdAt: 1,
    updatedAt: 1,
  });

  await h.callback.default(callback('not-owner', ownerId + 1,
    'r:pvisibility:' + pageId + ':everyone'), { update: { update_id: 105 } });
  assert.equal(h.records.richPages[0].visibility, undefined);
  const alert = h.calls.find((call) =>
    call.method === 'answerCallbackQuery' && call.args.callback_query_id === 'not-owner');
  assert.equal(alert.args.text, 'تعذر فتح الصفحة.');

  await h.callback.default(callback('open-legacy', ownerId, 'r:pageopen:' + pageId), {
    update: { update_id: 106 },
  });
  const editorView = h.calls.filter((call) => call.method === 'editMessageText').at(-1);
  const visibility = visibilityButtons(editorView.args.rich_message);
  assert.equal(visibility.buttons[0].style, 'primary');
  assert.equal(visibility.buttons[1].style, undefined);
  assert.match(JSON.stringify(editorView.args.rich_message), /الظهور الحالي: خاصة/);
});

test('page backup export preserves public visibility and defaults old pages to private', async () => {
  const h = await harness({ extraModules: { backup: 'lib/backup-import' } });
  h.records.richPages.push(
    { pageId: 'public01', ownerId, title: 'Public', visibility: 'everyone' },
    { pageId: 'legacy01', ownerId, title: 'Legacy' },
  );
  const pages = await h.backup.pagesObjectFromDatabase();
  assert.equal(pages.public01.visibility, 'everyone');
  assert.equal(pages.legacy01.visibility, 'private');
});
