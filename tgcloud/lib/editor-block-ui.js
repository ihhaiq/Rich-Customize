import {
  anchorDisplayName,
  anchorTargetId,
  anchorTargets,
} from 'lib/editor-anchors';
import {
  BLOCK_SCROLL_SIZE,
  DETAILS_CHILD_TYPES,
  MEDIA_CAPTION_TYPES,
  QUOTE_TYPES,
  blockButtonText,
  blockLabel,
  normalizeBlockScrollOffset,
  richMessageDirection,
} from 'lib/editor-blocks';
import {
  checklistSettingsHint,
  checklistTaskStateLabel,
  resolveLanguage,
  t,
  tr,
} from 'lib/i18n';
import { buildSingleBlockRichMessage } from 'lib/editor-renderer';
import { featureText } from 'lib/feature-access';
import { richTextToHtml } from 'lib/rich-text';

function labelSeparator(text) {
  const separators = [text.indexOf(':'), text.indexOf('：')].filter(index => index >= 0);
  const separator = Math.min(...separators);
  if (!Number.isInteger(separator) || separator < 1) {
    throw new Error('Editor tools copy section is missing its label separator');
  }
  return separator;
}

function localizeToolsChannelLabel(text, channelToolsButton) {
  const sections = text.split('\n\n');
  if (sections.length !== 4) throw new Error('Editor tools copy must contain three labeled sections');
  const separator = labelSeparator(sections[1]);
  sections[1] = channelToolsButton + sections[1].slice(separator);
  return sections.join('\n\n');
}

function toolsTextHtml(text) {
  const sections = text.split('\n\n');
  if (sections.length !== 4) throw new Error('Editor tools copy must contain three labeled sections');
  const boldLabel = (section, prefix = '') => {
    const separator = labelSeparator(section);
    return [
      { type: 'bold', text: prefix + section.slice(0, separator) },
      section.slice(separator),
    ];
  };
  return richTextToHtml([
    sections[0],
    '\n\n',
    ...boldLabel(sections[1]),
    '\n\n',
    ...boldLabel(sections[2], '© '),
    '\n\n',
    ...boldLabel(sections[3]),
  ]);
}

export function editorLanguage(languageCode) {
  return resolveLanguage(languageCode);
}

export function editorCopy(languageCode) {
  const locale = resolveLanguage(languageCode);
  const channelToolsButton = '📣 ' + featureText(locale, 'channelsToolsButton');
  const toolsText = localizeToolsChannelLabel(t(locale, 'editor.tools_text'), channelToolsButton);
  return {
    customize: t(locale, 'editor.customize_title'),
    savePage: t(locale, 'save_page'),
    chooseAction: t(locale, 'common.choose_action'),
    chooseBlock: t(locale, 'editor.choose_block'),
    choosePosition: t(locale, 'common.choose_action'),
    addBlock: t(locale, 'add_block'),
    pages: t(locale, 'pages'),
    channelToolsButton,
    preview: t(locale, 'ux.editor.preview'),
    emptyRecovery: tr(locale, 'The previous editor panel stopped working. I opened a fresh editor panel and kept any existing blocks. You can continue editing or add blocks.'),
    undo: t(locale, 'editor.undo_button'),
    redo: t(locale, 'editor.redo_button'),
    tools: t(locale, 'editor.tools_button'),
    toolsText,
    toolsTextHtml: toolsTextHtml(toolsText),
    manageButtons: t(locale, 'ux.editor.manage_buttons'),
    publish: t(locale, 'ux.editor.publish'),
    currentPositionNotice: t(locale, 'block.position_text', { current: 1, total: 1 }),
    retry: t(locale, 'ux.common.retry'),
    back: t(locale, 'ux.common.back'),
    scrollUp: t(locale, 'editor.scroll_up'),
    scrollDown: t(locale, 'editor.scroll_down'),
    chooseNewBlock: t(locale, 'editor.choose_new_block_type'),
    chooseHeading: t(locale, 'editor.choose_heading_level'),
    chooseNewHeading: t(locale, 'editor.choose_new_heading_level'),
    text: t(locale, 'block.text'),
    paragraph: t(locale, 'block.paragraph'),
    heading: t(locale, 'block.heading'),
    preformatted: t(locale, 'block.preformatted'),
    footer: t(locale, 'block.footer'),
    divider: t(locale, 'block.divider'),
    headingLevels: Array.from({ length: 6 }, (_, index) => t(locale, 'heading.level_' + (index + 1))),
    previewBlock: t(locale, 'preview_block'),
    edit: t(locale, 'edit'),
    duplicate: t(locale, 'block.duplicate_button'),
    duplicated: t(locale, 'block.duplicated'),
    delete: t(locale, 'delete'),
    changeTarget: t(locale, 'anchor.change_target'),
    moveAnchorTo: (target) => t(locale, 'anchor.move_before_target', { target }),
    deleteWithAnchor: t(locale, 'anchor.delete_with_target'),
    linkedDeleteWarning: (count) => t(locale, 'anchor.target_delete_warning', { count }),
    anchorDeleted: t(locale, 'anchor.deleted'),
    moveUp: t(locale, 'block.move_up'),
    moveDown: t(locale, 'block.move_down'),
    yesDelete: t(locale, 'ux.common.yes_delete'),
    cancel: t(locale, 'common.cancel'),
    manage: t(locale, 'edit'),
    currentPosition: t(locale, 'block.position_text', { current: 1, total: 1 }),
    positionJoin: ' / ',
    order: t(locale, 'block.order_text'),
    added: t(locale, 'block_added'),
    deleted: t(locale, 'delete'),
    empty: t(locale, 'editor.empty_hint'),
  };
}


export function editorMainText(languageCode) {
  const copy = editorCopy(languageCode);
  return copy.customize + '\n\n' + copy.chooseBlock;
}

export function editorDashboardText(session, languageCode, notice = null) {
  const locale = resolveLanguage(languageCode);
  const blocks = Array.isArray(session?.blocks) ? session.blocks : [];
  const buttons = Array.isArray(session?.messageButtons) ? session.messageButtons : [];
  const groupChat = Number(session?.managementChatId || session?.chatId) < 0;
  const lines = [];
  if (notice) lines.push(notice, '');
  lines.push(
    t(locale, 'customize'),
    t(locale, 'editor.block_count', { count: blocks.length }),
    t(locale, 'ux.editor.buttons', { count: buttons.length }),
    '',
    pageInfoTitle(languageCode) + ': '
      + (session?.currentPageId
        ? (session.currentPageTitle || (
            groupChat ? tr(locale, 'Untitled page') : session.currentPageId
          ))
        : pageUnsavedText(languageCode)),
    '',
    t(locale, 'common.choose_action'),
  );
  return lines.join('\n');
}

const PAGE_INFO_EMOJI_ID = '5334544901428229844';
const PAGE_SAVE_EMOJI_ID = '5188563846415014158';

function pageInfoTitle(languageCode) {
  const locale = resolveLanguage(languageCode);
  return locale === 'ar' ? 'معلومات الصفحة' : tr(locale, 'Page information');
}

function pageUnsavedText(languageCode) {
  const locale = resolveLanguage(languageCode);
  return locale === 'ar' ? 'غير محفوظة' : tr(locale, 'Unsaved');
}

function pageSyncText(languageCode, session) {
  const locale = resolveLanguage(languageCode);
  if (session?.channelPostTarget) return t(locale, 'channel_post.edit') + ' ✏️';
  if (!session?.currentPageId) {
    const saveText = locale === 'ar' ? 'حفظ' : tr(locale, 'Save');
    return [
      saveText + ' ',
      {
        type:'custom_emoji',
        custom_emoji_id:PAGE_SAVE_EMOJI_ID,
        alternative_text:'⬇️',
      },
    ];
  }
  return (locale === 'ar' ? 'مزامنة الصفحة' : tr(locale, 'Sync page')) + ' 🔄';
}

function pageInfoRichText(languageCode) {
  return [
    {
      type:'custom_emoji',
      custom_emoji_id:PAGE_INFO_EMOJI_ID,
      alternative_text:'ℹ️',
    },
    ' ',
    pageInfoTitle(languageCode),
  ];
}

function pageInfoButtons(session, languageCode) {
  const pageId = String(session?.currentPageId || '');
  const groupChat = Number(session?.managementChatId || session?.chatId) < 0;
  const pageTitle = String(session?.currentPageTitle || (
    groupChat ? tr(resolveLanguage(languageCode), 'Untitled page') : pageId
  ) || '');
  const pageButton = pageId
    ? groupChat
      ? {
          text:pageTitle,
          disabled:{},
          style:'primary',
        }
      : {
        text:pageTitle || pageId,
        copy_text:{ text:pageId },
        style:'primary',
      }
    : {
        text:pageUnsavedText(languageCode),
        disabled:{},
      };

  return {
    type:'buttons',
    buttons:[
      pageButton,
      {
        text:pageSyncText(languageCode, session),
        callback_data:session?.channelPostTarget ? 'r:channel:confirm' : 'r:syncpage',
        style:'success',
      },
    ],
    align:['ar', 'ur'].includes(resolveLanguage(languageCode)) ? 'right' : 'left',
  };
}

export function editorDirectionLabel(session, languageCode) {
  const locale = resolveLanguage(languageCode);
  return richMessageDirection(session?.blocks || []) === true
    ? t(locale, 'editor.direction_rtl')
    : t(locale, 'editor.direction_ltr');
}

export function editorDashboardRichMessage(session, languageCode, notice = null) {
  const locale = resolveLanguage(languageCode);
  const blocks = Array.isArray(session?.blocks) ? session.blocks : [];
  const buttons = Array.isArray(session?.messageButtons) ? session.messageButtons : [];
  const pageId = String(session?.currentPageId || '');
  const pageVisibility = session?.pageVisibility === 'everyone' ? 'everyone' : 'private';
  const summary = [];
  if (notice) summary.push(notice, '');
  summary.push(
    t(locale, 'customize'),
    t(locale, 'editor.block_count', { count: blocks.length }),
    t(locale, 'ux.editor.buttons', { count: buttons.length }),
  );
  return {
    is_rtl: ['ar', 'ur'].includes(locale),
    blocks: [
      { type:'paragraph', text:summary.join('\n') },
      { type:'paragraph', text:pageInfoRichText(languageCode) },
      pageInfoButtons(session, languageCode),
      ...(pageId ? [{
        type: 'paragraph',
        text: locale === 'ar'
          ? pageVisibility === 'everyone'
            ? 'الظهور الحالي: للجميع — يمكن فتحها بالكود فقط.'
            : 'الظهور الحالي: خاصة — يمكن فتحها من صاحب الصفحة فقط.'
          : pageVisibility === 'everyone'
            ? 'Current visibility: everyone — accessible by code only.'
            : 'Current visibility: private — only the owner can open it.',
      }, {
        type: 'buttons',
        buttons: [
          {
            text: 'خاصة',
            callback_data: 'r:pvisibility:' + pageId + ':private',
            ...(pageVisibility === 'private' ? { style: 'primary' } : {}),
          },
          {
            text: 'للجميع',
            callback_data: 'r:pvisibility:' + pageId + ':everyone',
            ...(pageVisibility === 'everyone' ? { style: 'primary' } : {}),
          },
        ],
        align: ['ar', 'ur'].includes(locale) ? 'right' : 'left',
      }] : []),
      {
        type:'buttons',
        buttons:[{
          text:editorDirectionLabel(session, languageCode),
          callback_data:'r:dir',
        }],
        align:['ar', 'ur'].includes(locale) ? 'right' : 'left',
      },
      { type:'paragraph', text:t(locale, 'common.choose_action') },
    ],
  };
}

export function blockEditorRichMessage(block, blocks, languageCode, userId = null) {
  const locale = resolveLanguage(languageCode);
  const ordered = [...(Array.isArray(blocks) ? blocks : [])]
    .sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));
  let index = ordered.findIndex((item) => String(item?.id) === String(block?.id));
  if (index < 0) index = 0;

  const name = blockLabel(block?.type, languageCode);
  const header = [
    t(locale, 'block.manage_title', { name }),
    t(locale, 'block.position_text', { current: index + 1, total: ordered.length }),
    t(locale, 'block.order_text'),
    ...ordered.map((item, position) => (
      (String(item?.id) === String(block?.id) ? '◀️ ' : '')
      + (position + 1)
      + '. '
      + blockLabel(item?.type, languageCode)
    )),
  ].join('\n');

  try {
    const accountButton = block?.type === 'buttons'
      ? (Array.isArray(block.data?.buttons) ? block.data.buttons : [])
        .find((button) => /^tg:(?:\/\/)?user(?:[/?#]|$)/i.test(String(button?.url || '')))
      : null;
    const preview = accountButton
      ? {
          blocks: [{
            type: 'paragraph',
            text: tr(
              locale,
              'This account button uses a user-ID link that Telegram rejected. Edit it and select an account with a public @username.',
            ),
          }],
        }
      : buildSingleBlockRichMessage(block, { userId });
    return {
      ...preview,
      is_rtl: typeof preview?.is_rtl === 'boolean'
        ? preview.is_rtl
        : ['ar', 'ur'].includes(locale),
      blocks: [
        { type:'paragraph', text:header },
        { type:'divider' },
        ...(Array.isArray(preview?.blocks) ? preview.blocks : []),
        { type:'divider' },
        { type:'paragraph', text:t(locale, 'common.choose_action') },
      ],
    };
  } catch (error) {
    const problem = /^EDITOR_LIMIT:(table_rows|table_columns):\d+:(\d+)$/.exec(
      String(error?.message || error),
    );
    // Do not send a malformed table back to Telegram merely to open its edit
    // controls. Preserve the block and explain which dimension needs fixing.
    const notice = problem
      ? t(locale, 'limits.' + problem[1], { limit: Number(problem[2]) })
      : blockLabel(block?.type, languageCode);
    return {
      is_rtl: ['ar', 'ur'].includes(locale),
      blocks: [
        { type:'paragraph', text:header },
        { type:'divider' },
        { type:'paragraph', text:notice },
        { type:'divider' },
        { type:'paragraph', text:t(locale, 'common.choose_action') },
      ],
    };
  }
}

export function buildEditorKeyboard(session, languageCode) {
  const copy = editorCopy(languageCode);
  const blocks = [...(Array.isArray(session?.blocks) ? session.blocks : [])]
    .sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));

  if (!blocks.length) {
    return {
      inline_keyboard: [
        [{ text:copy.pages, callback_data:'r:pages' }],
        [
          { text:copy.tools, callback_data:'r:tools', style:'danger' },
          { text:copy.addBlock, callback_data:'r:addmenu', style:'primary' },
        ],
        [{ text:copy.publish, callback_data:'r:post', style:'success' }],
      ],
    };
  }

  const offset = normalizeBlockScrollOffset(blocks.length, session?.blockScrollOffset);
  const visible = blocks.slice(offset, offset + BLOCK_SCROLL_SIZE);
  const rows = [];

  if (offset > 0) {
    rows.push([{ text: copy.scrollUp, callback_data: 'r:blockscroll:' + Math.max(0, offset - BLOCK_SCROLL_SIZE) }]);
  }

  for (let index = 0; index < visible.length; index += 1) {
    const block = visible[index];
    const absolute = offset + index;
    const button = {
      text: blockButtonText(block, absolute, languageCode),
      callback_data: 'r:b:' + block.id,
    };
    if (block.type === 'divider') button.style = 'primary';
    rows.push([button]);
  }

  if (offset + BLOCK_SCROLL_SIZE < blocks.length) {
    rows.push([{ text: copy.scrollDown, callback_data: 'r:blockscroll:' + (offset + BLOCK_SCROLL_SIZE) }]);
  }

  rows.push([{ text: copy.preview, callback_data: 'r:result', style: 'primary' }]);

  if (blocks.length >= 2) {
    rows.push([
      { text: copy.undo, callback_data: 'r:undo' },
      { text: copy.redo, callback_data: 'r:redo' },
    ]);
  }
  rows.push([
    { text:copy.tools, callback_data:'r:tools', style:'danger' },
    { text:copy.addBlock, callback_data:'r:addmenu', style:'primary' },
  ]);
  rows.push([{ text:copy.publish, callback_data:'r:post', style:'success' }]);
  return { inline_keyboard: rows };
}

export function buildEditorToolsKeyboard(languageCode, {
  canManage = false,
  includeBranding = false,
  premiumEmojiEnabled = false,
  includeManageButtons = false,
} = {}) {
  const copy = editorCopy(languageCode);
  const locale=resolveLanguage(languageCode);
  const brandingAction = canManage
    ? [{
        text: locale === 'ar'
          ? '© ' + (includeBranding ? 'إخفاء الحقوق' : 'إظهار الحقوق')
          : '© ' + (includeBranding ? tr(locale, 'Hide branding') : tr(locale, 'Show branding')),
        callback_data: 'r:branding-toggle:' + (includeBranding ? '0' : '1'),
      }]
    : [{
        text: '© ' + (locale === 'ar'
          ? 'إزالة الحقوق — 99 ⭐️'
          : tr(locale, 'Remove branding — 99 ⭐️')),
        url: 'https://t.me/richDonateBot?start=cart_branding',
      }];
  const rows = [];
  rows.push(
    [{
      text: copy.channelToolsButton,
      callback_data: 'r:channels_soon',
    }],
    [brandingAction[0], { text: copy.pages, callback_data: 'r:pages' }],
  );
  if (premiumEmojiEnabled) {
    rows.push([{ text: t(locale, 'emoji.title'), callback_data: 'r:emoji:open' }]);
  }
  if (includeManageButtons) {
    rows.push([{ text: copy.manageButtons, callback_data: 'r:buttons' }]);
  }
  rows.push([{ text: copy.back, callback_data: 'r:back' }]);
  return { inline_keyboard: rows };
}

export function buildAddBlockKeyboard(languageCode) {
  const copy = editorCopy(languageCode);
  const choices = [
    ['paragraph', 'r:add:paragraph'],
    ['heading', 'r:add:heading'],
    ['preformatted', 'r:add:preformatted'],
    ['buttons', 'r:add:buttons'],
    ['media', 'r:add:media'],
    ['footer', 'r:add:footer'],
    ['divider', 'r:add:divider'],
    ['mathematical_expression', 'r:add:mathematical_expression'],
    ['anchor', 'r:add:anchor'],
    ['list', 'r:add:listmenu'],
    ['blockquote', 'r:add:blockquote'],
    ['pullquote', 'r:add:pullquote'],
    ['slideshow', 'r:add:slideshow'],
    ['table', 'r:add:table'],
    ['details', 'r:add:details'],
    ['map', 'r:add:map'],
  ];
  const rows = [];
  for (let index = 0; index < choices.length; index += 2) {
    rows.push(choices.slice(index, index + 2).map(([kind, callbackData]) => ({
      text: kind === 'media'
        ? '📎 ' + tr(languageCode, 'Media')
        : blockLabel(kind, languageCode),
      callback_data: callbackData,
    })));
  }
  rows.push([{ text: copy.back, callback_data: 'r:back' }]);
  return { inline_keyboard: rows };
}

export function buildListTypeKeyboard(languageCode, callbackPrefix = 'r:addlist', backData = 'r:addmenu') {
  const locale = resolveLanguage(languageCode);
  return {
    inline_keyboard: [
      [{ text: t(locale, 'list.bullet'), callback_data: callbackPrefix + ':bullet' }],
      [{ text: t(locale, 'list.numbered'), callback_data: callbackPrefix + ':numbered' }],
      [{ text: t(locale, 'list.checklist'), callback_data: callbackPrefix + ':checklist' }],
      [{ text: t(locale, 'common.cancel'), callback_data: backData }],
    ],
  };
}

export function buildHeadingLevelKeyboard(action, languageCode, blockId = null) {
  const copy = editorCopy(languageCode);
  const suffix = blockId ? ':' + blockId : '';
  const rows = [];
  for (let start = 1; start <= 6; start += 2) {
    const row = [];
    for (let level = start; level < Math.min(start + 2, 7); level += 1) {
      row.push({
        text: copy.headingLevels[level - 1],
        callback_data: 'r:hs:' + action + ':' + level + suffix,
      });
    }
    rows.push(row);
  }
  rows.push([{
    text: copy.back,
    callback_data: action === 'add'
      ? 'r:addmenu'
      : action === 'details'
        ? 'r:details:add'
        : 'r:b:' + blockId,
  }]);
  return { inline_keyboard: rows };
}

export function blockPage(block, blocks, languageCode) {
  const copy = editorCopy(languageCode);
  const ordered = [...blocks].sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));
  let index = ordered.findIndex((item) => String(item?.id) === String(block?.id));
  if (index < 0) index = 0;
  const locale = resolveLanguage(languageCode);
  const name = blockLabel(block?.type, languageCode);
  const lines = [
    t(locale, 'block.manage_title', { name }),
    t(locale, 'block.position_text', { current: index + 1, total: ordered.length }),
    '',
    t(locale, 'block.order_text'),
  ];
  for (let position = 0; position < ordered.length; position += 1) {
    const item = ordered[position];
    const marker = String(item?.id) === String(block?.id) ? '◀️ ' : '';
    lines.push(marker + (position + 1) + '. ' + blockLabel(item?.type, languageCode));
  }
  if (block.type === 'list' && String(block?.data?.kind || '') === 'checklist') {
    lines.push('', checklistSettingsHint(languageCode));
  }
  lines.push('', copy.chooseAction);
  return lines.join('\n');
}

export function buildBlockEditorKeyboard(block, blocks, languageCode) {
  const copy = editorCopy(languageCode);
  const ordered = [...blocks].sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));
  const position = Math.max(0, ordered.findIndex((item) => String(item?.id) === String(block?.id)));
  const id = String(block.id);
  const linkedAnchor = block.type === 'anchor' && Boolean(anchorTargetId(block));
  const positionLabel = (position + 1) + '/' + ordered.length;
  const rows = [];

  if (block.type === 'slideshow') {
    rows.push([{
      text: tr(resolveLanguage(languageCode), 'Add media to slideshow'),
      callback_data: 'r:slides:edit:add:' + id,
      style: 'primary',
    }]);
  } else if (
    block.type === 'collage'
    || QUOTE_TYPES.includes(String(block.type))
    || ['photo', 'video', 'animation', 'audio', 'voice', 'document'].includes(String(block.type))
  ) {
    rows.push([{
      text: t(resolveLanguage(languageCode), 'media.add_more'),
      callback_data: 'r:media:edit:add:' + id,
      style: 'primary',
    }]);
  }

  function containsCustomEmoji(value) {
    if (Array.isArray(value)) return value.some(containsCustomEmoji);
    if (!value || typeof value !== 'object') return false;
    if (value.type === 'custom_emoji' && value.custom_emoji_id) return true;
    return Object.values(value).some(containsCustomEmoji);
  }

  if (containsCustomEmoji(block)) {
    rows.push([{
      text: t(resolveLanguage(languageCode), 'emoji.reorder'),
      callback_data: 'r:emoji:reorder:' + id,
      style: 'primary',
    }]);
  }

  if (block.type !== 'divider') {
    rows.push([{ text: copy.edit, callback_data: 'r:e:' + id }]);
  }
  if (block.type === 'anchor') {
    rows.push([{ text: copy.changeTarget, callback_data: 'r:am:' + id }]);
  }
  if (block.type === 'details') {
    rows.push([{
      text: t(resolveLanguage(languageCode), 'details.edit_title_button'),
      callback_data: 'r:f:' + id + ':summary',
    }]);
    rows.push([{
      text: t(resolveLanguage(languageCode), 'details.inner_manage_button'),
      callback_data: 'r:dim:' + id,
      style: 'primary',
    }]);
  }
  if (block.type === 'table') {
    rows.push([{
      text: t(resolveLanguage(languageCode), 'table.cell_settings_button'),
      callback_data: 'r:tm:' + id,
    }]);
  }
  if (block.type === 'list' && String(block?.data?.kind || '') === 'checklist') {
    const items = Array.isArray(block?.data?.items) ? block.data.items : [];
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const checked = Boolean(item.is_checked);
      let label = String(item.text || (t(resolveLanguage(languageCode), 'list.unnamed_task')));
      if (label.length > 36) label = label.slice(0, 35) + '…';
      rows.push([{
        text: (checked ? '☑️ ' : '☐ ')
          + checklistTaskStateLabel(languageCode, checked)
          + ': '
          + label,
        callback_data: 'r:ct:' + id + ':' + index,
        ...(checked ? { style: 'success' } : {}),
      }]);
    }
  }
  if (MEDIA_CAPTION_TYPES.includes(String(block.type))) {
    rows.push([
      {
        text: t(resolveLanguage(languageCode), 'media.edit_caption_button'),
        callback_data: 'r:f:' + id + ':caption',
      },
      {
        text: t(resolveLanguage(languageCode), 'media.edit_source_button'),
        callback_data: 'r:f:' + id + ':credit',
      },
    ]);
  } else if (
    QUOTE_TYPES.includes(String(block.type))
    || block.type === 'expandable_blockquote'
  ) {
    rows.push([{
      text: t(resolveLanguage(languageCode), 'quote.edit_author_button'),
      callback_data: 'r:f:' + id + ':credit',
    }]);
  }
  if (block.type !== 'anchor') {
    rows.push([{ text: copy.duplicate, callback_data: 'r:dup:' + id }]);
  }
  rows.push([{ text: copy.delete, callback_data: 'r:d:' + id, style: 'danger' }]);
  if (!linkedAnchor) {
    rows.push([
      position <= 0
        ? { text: copy.moveUp + ' · ' + positionLabel, disabled: {} }
        : { text: copy.moveUp + ' · ' + positionLabel, callback_data: 'r:mu:' + id },
      position >= ordered.length - 1
        ? { text: copy.moveDown + ' · ' + positionLabel, disabled: {} }
        : { text: copy.moveDown + ' · ' + positionLabel, callback_data: 'r:md:' + id },
    ]);
  }
  rows.push([{ text: copy.back, callback_data: 'r:back' }]);
  return { inline_keyboard: rows };
}

export function buildDetailsContentKeyboard(childCount, languageCode, nestedDetails = false) {
  const locale = resolveLanguage(languageCode);
  const rows = [[{
    text: t(locale, 'details.inner_add_button'),
    callback_data: 'r:details:add',
    style: 'primary',
  }]];
  if (nestedDetails) {
    rows.push([{
      text: tr(locale, 'Add a sibling block'),
      callback_data: 'r:details:add_sibling',
    }]);
  }
  if (Number(childCount) > 0) {
    rows.push([{
      text: t(locale, 'details.finish_button', { count: Number(childCount) }),
      callback_data: 'r:details:finish',
      style: 'success',
    }]);
  }
  rows.push([{ text: t(locale, 'ux.common.back'), callback_data: 'r:details:cancel' }]);
  return { inline_keyboard: rows };
}

export function buildDetailsChildTypeKeyboard(languageCode) {
  const rows = [];
  for (let index = 0; index < DETAILS_CHILD_TYPES.length; index += 2) {
    rows.push(DETAILS_CHILD_TYPES.slice(index, index + 2).map((kind) => ({
      text: blockLabel(kind, languageCode),
      callback_data: 'r:details:type:' + kind,
    })));
  }
  rows.push([{ text: editorCopy(languageCode).back, callback_data: 'r:details:content' }]);
  return { inline_keyboard: rows };
}

export function buildDetailsInnerBlocksKeyboard(details, languageCode) {
  const id = String(details?.id || '');
  const children = [...(Array.isArray(details?.data?.children) ? details.data.children : [])]
    .sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));
  const rows = children.map((child, index) => [{
    text: (index + 1) + '. ' + blockLabel(child?.type, languageCode),
    callback_data: 'r:di:' + id + ':' + child.id,
  }]);
  rows.push([{ text: editorCopy(languageCode).back, callback_data: 'r:b:' + id }]);
  return { inline_keyboard: rows };
}

export function buildDetailsInnerBlockKeyboard(details, child, languageCode) {
  const detailsId = String(details?.id || '');
  const childId = String(child?.id || '');
  const children = [...(Array.isArray(details?.data?.children) ? details.data.children : [])]
    .sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));
  const position = Math.max(0, children.findIndex((item) => String(item?.id) === childId));
  const prefix = detailsId + ':' + childId;
  const locale = resolveLanguage(languageCode);
  const rows = [];
  if (child?.type !== 'divider') rows.push([{ text: t(locale, 'edit'), callback_data: 'r:die:' + prefix }]);
  if (child?.type === 'details') {
    rows.push([{
      text: t(locale, 'details.inner_manage_button'),
      callback_data: 'r:dim:' + childId,
      style: 'primary',
    }]);
  } else if (child?.type === 'slideshow') {
    rows.push([{
      text: tr(locale, 'Add media to slideshow'),
      callback_data: 'r:dslides:edit:add:' + prefix,
      style: 'primary',
    }]);
  } else if (
    child?.type === 'collage'
    || QUOTE_TYPES.includes(String(child?.type || ''))
    || ['photo', 'video', 'animation', 'audio', 'voice', 'document'].includes(String(child?.type || ''))
  ) {
    rows.push([{
      text: t(locale, 'media.add_more'),
      callback_data: 'r:dmedia:edit:add:' + prefix,
      style: 'primary',
    }]);
  }
  if (MEDIA_CAPTION_TYPES.includes(String(child?.type || ''))) {
    rows.push([
      { text: t(locale, 'media.edit_caption_button'), callback_data: 'r:dif:' + prefix + ':caption' },
      { text: t(locale, 'media.edit_source_button'), callback_data: 'r:dif:' + prefix + ':credit' },
    ]);
  } else if (QUOTE_TYPES.includes(String(child?.type || ''))) {
    rows.push([{ text: t(locale, 'quote.edit_author_button'), callback_data: 'r:dif:' + prefix + ':credit' }]);
  } else if (!['footer', 'divider', 'anchor'].includes(String(child?.type || ''))) {
    rows.push([{ text: t(locale, 'details.inner_add_footer'), callback_data: 'r:dif:' + prefix + ':add_footer' }]);
  }
  rows.push([{ text: t(locale, 'delete'), callback_data: 'r:did:' + prefix, style: 'danger' }]);
  rows.push([
    position <= 0 ? { text: t(locale, 'block.move_up'), disabled: {} } : { text: t(locale, 'block.move_up'), callback_data: 'r:dimu:' + prefix },
    position >= children.length - 1 ? { text: t(locale, 'block.move_down'), disabled: {} } : { text: t(locale, 'block.move_down'), callback_data: 'r:dimd:' + prefix },
  ]);
  rows.push([{ text: t(locale, 'ux.common.back'), callback_data: 'r:dim:' + detailsId }]);
  return { inline_keyboard: rows };
}

export function buildDetailsInnerDeleteKeyboard(detailsId, childId, languageCode) {
  return {
    inline_keyboard: [[
      { text: editorCopy(languageCode).yesDelete, callback_data: 'r:didok:' + detailsId + ':' + childId, style: 'danger' },
      { text: editorCopy(languageCode).cancel, callback_data: 'r:di:' + detailsId + ':' + childId },
    ]],
  };
}

export function buildBlockPositionKeyboard(blocks, blockId, languageCode) {
  const copy = editorCopy(languageCode);
  const ordered = [...(Array.isArray(blocks) ? blocks : [])]
    .sort((a, b) => Number(a?.position || 0) - Number(b?.position || 0));
  const rows = ordered.map((block, index) => {
    const current = String(block?.id) === String(blockId);
    return [{
      text: (current ? '✅ ' : '') + String(index + 1),
      ...(current
        ? { disabled: {} }
        : { callback_data: 'r:mt:' + blockId + ':' + index }),
    }];
  });
  rows.push([{ text: copy.back, callback_data: 'r:b:' + blockId }]);
  return { inline_keyboard: rows };
}

export function buildDeleteConfirmationKeyboard(blockId, languageCode) {
  const copy = editorCopy(languageCode);
  return {
    inline_keyboard: [[
      { text: copy.yesDelete, callback_data: 'r:dc:' + blockId, style: 'danger' },
      { text: copy.cancel, callback_data: 'r:b:' + blockId },
    ]],
  };
}


export function buildErrorRecoveryKeyboard(languageCode) {
  const copy = editorCopy(languageCode);
  return {
    inline_keyboard: [[
      { text: copy.retry, callback_data: 'r:result', style: 'primary' },
      { text: copy.back, callback_data: 'r:back' },
    ]],
  };
}


export function linkedAnchorDeleteText(count, languageCode) {
  return editorCopy(languageCode).linkedDeleteWarning(count);
}

export function buildLinkedAnchorDeleteKeyboard(blockId, blocks, languageCode) {
  const copy = editorCopy(languageCode);
  const ordered = [...(Array.isArray(blocks) ? blocks : [])].sort(
    (a, b) => Number(a?.position || 0) - Number(b?.position || 0),
  );
  const candidates = anchorTargets(ordered, [blockId]);
  const rows = candidates.map((target) => {
    const index = ordered.findIndex((item) => String(item?.id) === String(target?.id));
    return [{
      text: copy.moveAnchorTo(blockButtonText(target, Math.max(0, index), languageCode)),
      callback_data: 'r:adr:' + blockId + ':' + target.id,
    }];
  });
  rows.push([{
    text: copy.deleteWithAnchor,
    callback_data: 'r:adc:' + blockId,
    style: 'danger',
  }]);
  rows.push([{ text: copy.cancel, callback_data: 'r:b:' + blockId }]);
  return { inline_keyboard: rows };
}

export function buildAnchorTargetKeyboard(blocks, languageCode, callbackPrefix, backData) {
  const copy = editorCopy(languageCode);
  const ordered = [...(Array.isArray(blocks) ? blocks : [])].sort(
    (a, b) => Number(a?.position || 0) - Number(b?.position || 0),
  );
  const rows = anchorTargets(ordered).map((target) => {
    const index = ordered.findIndex((item) => String(item?.id) === String(target?.id));
    return [{
      text: blockButtonText(target, Math.max(0, index), languageCode),
      callback_data: callbackPrefix + ':' + target.id,
    }];
  });
  rows.push([{ text: copy.cancel, callback_data: backData }]);
  return { inline_keyboard: rows };
}

export function anchorTargetPrompt(block, languageCode) {
  const name = anchorDisplayName(block);
  return t(resolveLanguage(languageCode), 'anchor.choose_target', { name });
}
