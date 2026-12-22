import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

test('footer URL entities do not split inline button markers in editor previews', async () => {
  const h = await harness({ extraModules: { editorBlocks: 'lib/editor-block-flow' } });
  const userId = 98765;
  const marker = '{القناة - https://t.me/RichCustomizebot}';
  const url = 'https://t.me/RichCustomizebot';

  await h.session.createEditorSession(userId, userId, 900);
  await h.session.updateEditorSession(userId, {
    state: 'adding_block',
    pendingAddType: 'footer',
    addStep: 'content',
  });
  await h.editorBlocks.handleEditorBlockMessage({
    from: { id: userId, language_code: 'ar' },
    chat: { id: userId, type: 'private' },
    message_id: 901,
    text: marker,
    entities: [{
      type: 'url',
      offset: marker.indexOf(url),
      length: url.length,
    }],
  });

  const session = await h.session.loadEditorSession(userId, { touch: false });
  const preview = h.renderer.buildInputRichMessage(session.blocks, { technicalOnly: true });
  assert.deepEqual(JSON.parse(JSON.stringify(preview.blocks[0])), {
    type: 'footer',
    text: {
      type: 'button',
      button: { text: 'القناة', url },
    },
  });
});
