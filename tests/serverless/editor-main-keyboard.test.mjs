import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

test('publish button sits below editor tools and is absent from extra tools', async () => {
  const h = await harness();
  const editor = h.ui.buildEditorKeyboard({ blocks: [] }, 'ar').inline_keyboard;
  const tools = h.ui.buildEditorToolsKeyboard('ar').inline_keyboard;
  const managedTools = h.ui.buildEditorToolsKeyboard('ar', { canManage: true }).inline_keyboard;
  assert.equal(tools[0][0].text, '📣 أدوات القنوات');
  assert.deepEqual(JSON.parse(JSON.stringify(
    managedTools.slice(0, 2).map(row => row.map(button => button.callback_data)),
  )), [['r:channels_soon'], ['r:branding-toggle:1', 'r:pages']]);
  assert.ok(tools.flat().some(button => button.text === '© إزالة الحقوق — 99 ⭐️'));
  assert.ok(h.ui.buildEditorToolsKeyboard('ar', { canManage: true })
    .inline_keyboard.flat().some(button => button.text === '© إظهار الحقوق'
      && button.callback_data === 'r:branding-toggle:1'));
  assert.ok(h.ui.buildEditorToolsKeyboard('ar', { canManage: true, includeBranding: true })
    .inline_keyboard.flat().some(button => button.text === '© إخفاء الحقوق'
      && button.callback_data === 'r:branding-toggle:0'));
  assert.equal(
    h.ui.editorCopy('ar').toolsText,
    '🛠 أدوات إضافية\n\n📣 أدوات القنوات: أدوات تساعدك على النشر في قنواتك بتنسيقات غنية.'
      + '\n\nإظهار الحقوق: تحكم بظهور حقوق البوت أسفل منشوراتك، إذا كان الخيار متاحًا لحسابك.'
      + '\n\n📚 صفحاتي: احفظ رسائلك الغنية كصفحات، وارجع لها لتعديلها أو استخدامها من جديد.',
  );
  assert.equal(
    h.ui.editorCopy('ar').toolsTextHtml,
    '🛠 أدوات إضافية\n\n<b>📣 أدوات القنوات</b>: أدوات تساعدك على النشر في قنواتك بتنسيقات غنية.'
      + '\n\n<b>© إظهار الحقوق</b>: تحكم بظهور حقوق البوت أسفل منشوراتك، إذا كان الخيار متاحًا لحسابك.'
      + '\n\n<b>📚 صفحاتي</b>: احفظ رسائلك الغنية كصفحات، وارجع لها لتعديلها أو استخدامها من جديد.',
  );
  for (const locale of h.i18n.supportedLocales()) {
    const copy = h.ui.editorCopy(locale);
    const paragraphs = copy.toolsText.split('\n\n');
    assert.equal(paragraphs.length, 4, `${locale} tools copy should have a title and three sections`);
    assert.ok(paragraphs.every(paragraph => paragraph.trim()), `${locale} tools copy should not have empty sections`);
    assert.doesNotMatch(copy.toolsText, /Choose the tool you need:/);
    assert.equal((copy.toolsTextHtml.match(/<b>/g) || []).length, 3);
    assert.ok(copy.toolsTextHtml.includes(`<b>${copy.channelToolsButton}</b>`));
    assert.match(copy.toolsTextHtml, /<b>© .+<\/b>/);
    const localeTools = h.ui.buildEditorToolsKeyboard(locale, { canManage: true }).inline_keyboard.flat();
    const channelButton = localeTools.find(button => button.callback_data === 'r:channels_soon');
    const rightsButton = localeTools.find(button => button.callback_data === 'r:branding-toggle:1');
    assert.equal(channelButton.text, copy.channelToolsButton);
    assert.ok(rightsButton.text.startsWith('© '));
  }
  const toolsRow = editor.findIndex((row) => row.some((button) => button.callback_data === 'r:tools'));
  const publishRow = editor.findIndex((row) => row.some((button) => button.callback_data === 'r:post'));

  assert.equal(publishRow, toolsRow + 1);
  assert.deepEqual(JSON.parse(JSON.stringify(editor[publishRow])), [{
    text: h.ui.editorCopy('ar').publish,
    callback_data: 'r:post',
    style: 'success',
  }]);
  assert.equal(tools.flat().some((button) => button.callback_data === 'r:post'), false);
  assert.equal(tools.flat().some((button) => button.callback_data === 'r:emoji:open'), false);
  assert.equal(tools.flat().some((button) => button.callback_data === 'r:buttons'), false);
  assert.equal(
    h.ui.buildEditorToolsKeyboard('ar', { premiumEmojiEnabled: true })
      .inline_keyboard.flat().some((button) => button.callback_data === 'r:emoji:open'),
    true,
  );
  assert.equal(
    h.ui.buildEditorToolsKeyboard('ar', { includeManageButtons: true })
      .inline_keyboard.flat().some((button) => button.callback_data === 'r:buttons'),
    true,
  );

  const populated = h.ui.buildEditorKeyboard({
    blocks: [{ id: 'block-1', type: 'paragraph', position: 0 }],
  }, 'ar').inline_keyboard;
  const populatedToolsRow = populated.findIndex((row) => row.some((button) => button.callback_data === 'r:tools'));
  const populatedPublishRow = populated.findIndex((row) => row.some((button) => button.callback_data === 'r:post'));
  assert.equal(populatedPublishRow, populatedToolsRow + 1);
});

test('editor tools show button management only when opened from an editor with blocks', async () => {
  const h = await harness({ extraModules: { editorBlockFlow: 'lib/editor-block-flow' } });
  await h.session.createEditorSession(1, 1, 100);
  const query = () => ({
    id: 'editor-tools',
    from: { id: 1, language_code: 'ar' },
    data: 'r:tools',
    message: { chat: { id: 1, type: 'private' }, message_id: 100 },
  });

  await h.editorBlockFlow.handleEditorBlockCallback(query());
  let tools = [...h.calls].reverse().find(call =>
    call.method === 'editMessageText' && call.args.text === h.ui.editorCopy('ar').toolsTextHtml);
  assert.equal(tools.args.parse_mode, 'HTML');
  assert.equal(tools.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:buttons'), false);

  await h.session.updateEditorSession(1, {
    blocks: [h.blocks.makeBlock('paragraph', { text: 'Existing block' })],
  });
  await h.editorBlockFlow.handleEditorBlockCallback(query());
  tools = [...h.calls].reverse().find(call =>
    call.method === 'editMessageText' && call.args.text === h.ui.editorCopy('ar').toolsTextHtml);
  assert.equal(tools.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:buttons'), true);
});
