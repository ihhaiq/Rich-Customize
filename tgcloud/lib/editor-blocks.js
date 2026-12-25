import { isDeveloper } from 'lib/developer-access';
import { PLAN_LIMITS, resolveEditorEntitlement, checkEditorTextQuota, safePlanLimit } from 'lib/subscription-policy';
import { messageHtmlText, messageRichText } from 'lib/rich-text';
import { resolveLanguage, t } from 'lib/i18n';
// Serverless port of app/editor/models.py, app/editor/document.py,
// app/editor/builders.py, app/editor/limits.py and the first five adapters.

export const FIRST_BLOCK_TYPES = Object.freeze([
  'paragraph',
  'heading',
  'preformatted',
  'footer',
  'divider',
  'buttons',
]);

export const FINAL_RICH_BLOCK_TYPES = Object.freeze([
  'paragraph',
  'heading',
  'preformatted',
  'footer',
  'divider',
  'mathematical_expression',
  'anchor',
  'list',
  'blockquote',
  'expandable_blockquote',
  'pullquote',
  'collage',
  'slideshow',
  'table',
  'details',
  'map',
  'animation',
  'audio',
  'document',
  'photo',
  'video',
  'voice',
]);

export const MEDIA_CAPTION_TYPES = Object.freeze([
  'collage',
  'slideshow',
  'map',
  'animation',
  'audio',
  'document',
  'photo',
  'video',
  'voice',
]);

export const QUOTE_TYPES = Object.freeze(['blockquote', 'pullquote']);

export const DETAILS_CHILD_TYPES = Object.freeze([
  'paragraph', 'heading', 'preformatted', 'footer', 'divider',
  'mathematical_expression', 'anchor', 'list', 'blockquote', 'pullquote',
  'expandable_blockquote', 'buttons', 'details',
  'table', 'collage', 'slideshow', 'map', 'animation', 'audio',
  'document', 'photo', 'video', 'voice',
]);

export const EDITOR_SESSION_TTL_SECONDS = 2 * 60 * 60;
export const MAX_PAGE_BLOCKS = PLAN_LIMITS.free.blocks;
export const MAX_VISIBLE_CHARACTERS = PLAN_LIMITS.free.text;
// Telegram Rich Messages accept at most 20 table columns. The editor caps rows at 26.
export const MAX_TABLE_COLUMNS = 20;
export const MAX_TABLE_ROWS = 26;
export const MAX_SAVED_PAGES = 12;
export const BLOCK_SCROLL_SIZE = 8;

const CODE_LANGUAGE_RE = /^[A-Za-z0-9_+.#-]{1,32}$/;
const EXPANDABLE_BLOCKQUOTE_LABELS = Object.freeze({
  ar: 'اقتباس قابل للطي',
  en: 'Expandable quote',
  es: 'Cita expandible',
  de: 'Aufklappbares Zitat',
  it: 'Citazione espandibile',
  pt: 'Citação expansível',
  nl: 'Uitklapbaar citaat',
  pl: 'Rozwijany cytat',
  uk: 'Розгортана цитата',
  ru: 'Разворачиваемая цитата',
  tr: 'Genişletilebilir alıntı',
  ur: 'قابلِ توسیع اقتباس',
  hi: 'विस्तार योग्य उद्धरण',
  id: 'Kutipan yang dapat diperluas',
  ja: '展開できる引用',
  ko: '펼칠 수 있는 인용',
  vi: 'Trích dẫn có thể mở rộng',
  th: 'คำอ้างอิงแบบขยายได้',
  'zh-hans': '可展开引用',
  'zh-hant': '可展開引用',
});

export function blockLabel(blockType, languageCode) {
  const locale = resolveLanguage(languageCode);
  const kind = String(blockType || 'content');
  if (kind === 'expandable_blockquote') {
    return EXPANDABLE_BLOCKQUOTE_LABELS[locale] || EXPANDABLE_BLOCKQUOTE_LABELS.en;
  }
  try {
    return t(locale, 'block.' + kind);
  } catch {
    return t(locale, 'block.content');
  }
}


export function blockButtonText(block, index, languageCode) {
  return blockLabel(block?.type, languageCode) + ' #' + (Number(index) + 1);
}

export function blockId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return String(uuid).replaceAll('-', '').slice(0, 12);
  // Preserve the old 12-character random-id intent without relying on Node APIs.
  return (
    Math.random().toString(16).slice(2)
    + Date.now().toString(16)
    + Math.random().toString(16).slice(2)
  ).slice(0, 12);
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function sourceFor(data, source) {
  if (source === 'generated' || source === 'imported' || source === 'native') return source;
  if (data?.native || (data?.native_data && typeof data.native_data === 'object' && !Array.isArray(data.native_data))) {
    return 'native';
  }
  return 'generated';
}

export function makeBlock(blockType, data = {}, position = 0, source = null, id = null) {
  const payload = clone(data || {});
  const resolvedSource = sourceFor(payload, source);
  if (resolvedSource === 'native') payload.native = true;
  else if (payload.native === false) delete payload.native;
  return {
    id: id || blockId(),
    type: String(blockType),
    position: Number.parseInt(String(position), 10) || 0,
    source: resolvedSource,
    data: payload,
  };
}

function safePosition(value) {
  const parsed = Number.parseInt(String(value ?? 0), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function emptyDetailsChild() {
  return makeBlock(
    'paragraph',
    { text: '…', html: '<p>…</p>' },
    0,
  );
}

export function normalizeBlock(block, position = null) {
  if (!block.id) block.id = blockId();
  block.type = String(block.type || 'content');
  block.position = position == null ? safePosition(block.position) : Number(position);

  let data = block.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    data = {};
    block.data = data;
  }

  const source = sourceFor(data, block.source);
  block.source = source;
  if (source === 'native') data.native = true;

  let children = data.children;
  if (['details', 'expandable_blockquote'].includes(block.type) && !Array.isArray(children)) {
    children = [];
    data.children = children;
  }
  if (Array.isArray(children)) normalizeBlocks(children);
  if (
    ['details', 'expandable_blockquote'].includes(block.type)
    && Array.isArray(children)
    && !children.length
  ) {
    children.push(emptyDetailsChild());
    if (source === 'native') {
      block.source = 'generated';
      delete data.native;
      delete data.native_data;
      delete data.native_type;
    }
  }

  if (Array.isArray(data.items)) {
    for (const item of data.items) {
      if (item && typeof item === 'object' && !Array.isArray(item) && Array.isArray(item.blocks)) {
        normalizeBlocks(item.blocks);
      }
    }
  }
  return block;
}

export function normalizeBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  const valid = blocks.filter(
    (block) => block && typeof block === 'object' && !Array.isArray(block),
  );
  valid.sort((a, b) => safePosition(a.position) - safePosition(b.position));
  blocks.splice(0, blocks.length, ...valid);
  for (let index = 0; index < blocks.length; index += 1) {
    normalizeBlock(blocks[index], index);
  }
  return blocks;
}

export function getBlockById(blocks, id) {
  if (!id) return null;
  return (Array.isArray(blocks) ? blocks : []).find(
    (block) => block && typeof block === 'object' && String(block.id) === String(id),
  ) || null;
}

function reindexCurrentOrder(blocks) {
  for (let index = 0; index < blocks.length; index += 1) {
    normalizeBlock(blocks[index], index);
  }
  return blocks;
}

export function addBlock(blocks, block, index = null) {
  const list = Array.isArray(blocks) ? blocks : [];
  normalizeBlock(block);
  const target = index == null
    ? list.length
    : Math.max(0, Math.min(Number.parseInt(String(index), 10) || 0, list.length));
  list.splice(target, 0, block);
  reindexCurrentOrder(list);
  return block;
}

export function deleteBlock(blocks, id) {
  const list = Array.isArray(blocks) ? blocks : [];
  const current = getBlockById(list, id);
  if (!current) return false;
  const index = list.indexOf(current);
  list.splice(index, 1);
  reindexCurrentOrder(list);
  return true;
}

export function duplicateBlock(blocks, id, { after = true } = {}) {
  const list = Array.isArray(blocks) ? blocks : [];
  const current = getBlockById(list, id);
  if (!current) return null;
  const index = list.indexOf(current) + (after ? 1 : 0);
  const duplicate = makeBlock(
    String(current.type || 'content'),
    clone(current.data || {}),
    0,
    current.source,
  );
  addBlock(list, duplicate, index);
  return duplicate;
}

export function moveBlock(blocks, id, newIndex) {
  const list = normalizeBlocks(blocks);
  const current = getBlockById(list, id);
  const target = Number.parseInt(String(newIndex), 10);
  if (!current || !Number.isInteger(target) || target < 0 || target >= list.length) return false;
  const oldIndex = list.indexOf(current);
  if (oldIndex !== target) {
    list.splice(target, 0, list.splice(oldIndex, 1)[0]);
    reindexCurrentOrder(list);
  }
  return true;
}

export function replaceBlockData(blocks, id, data, source = null) {
  const list = Array.isArray(blocks) ? blocks : [];
  const current = getBlockById(list, id);
  if (!current) return null;
  const index = list.indexOf(current);
  const nextData = data && typeof data === 'object' && !Array.isArray(data)
    ? clone(data)
    : data;
  if (
    nextData
    && typeof nextData === 'object'
    && !Array.isArray(nextData)
    && !Object.hasOwn(nextData, 'rich_is_rtl')
    && typeof current?.data?.rich_is_rtl === 'boolean'
  ) {
    nextData.rich_is_rtl = current.data.rich_is_rtl;
  }
  let resolvedSource = source;
  if (resolvedSource == null) {
    resolvedSource = nextData?.native || (
      nextData?.native_data && typeof nextData.native_data === 'object' && !Array.isArray(nextData.native_data)
    )
      ? 'native'
      : 'generated';
  }
  const replacement = makeBlock(
    String(current.type || 'content'),
    nextData,
    Number(current.position || 0),
    resolvedSource,
    String(current.id),
  );
  list[index] = replacement;
  normalizeBlocks(list);
  return replacement;
}

function stripHtml(value) {
  if (typeof value !== 'string' || !value) return '';
  return value
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

export function plainRichText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(plainRichText).join('');
  if (typeof value === 'object') {
    if (value.type === 'custom_emoji') return String(value.alternative_text || '');
    return plainRichText(value.text ?? value.children ?? value.alternative_text ?? '');
  }
  return String(value);
}

function blockChildren(block) {
  const data = block?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const result = [];
  for (const key of ['children', 'media_children']) {
    if (Array.isArray(data[key])) {
      for (const child of data[key]) {
        if (child && typeof child === 'object' && !Array.isArray(child)) result.push(child);
      }
    }
  }
  if (Array.isArray(data.items)) {
    for (const item of data.items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      if (!Array.isArray(item.blocks)) continue;
      for (const child of item.blocks) {
        if (child && typeof child === 'object' && !Array.isArray(child)) result.push(child);
      }
    }
  }
  return result;
}

function quotaChildren(block) {
  const data = block?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  // A native import may retain editable child caches. Count only the effective
  // representation (native_data) to avoid charging twice.
  const native = data.native && data.native_data && typeof data.native_data === 'object'
    ? data.native_data : null;
  const result = [];
  const source = native || data;
  for (const key of native ? ['blocks'] : ['children', 'media_children']) {
    if (Array.isArray(source[key])) {
      result.push(...source[key].filter(child => child && typeof child === 'object' && !Array.isArray(child)));
    }
  }
  if (Array.isArray(source.items)) {
    for (const item of source.items) {
      if (Array.isArray(item?.blocks)) result.push(...item.blocks.filter(child => child && typeof child === 'object' && !Array.isArray(child)));
    }
  }
  return result;
}

const MEDIA_BLOCK_TYPES = new Set(['photo', 'video', 'animation', 'audio', 'document', 'voice', 'voice_note']);
const MAX_RICH_BLOCKS = 500;
const MAX_RICH_NESTING = 16;
const MAX_RICH_MEDIA = 50;
const MAX_RICH_TEXT = 32768;
const RICH_TEXT_FORMATS = new Set([
  'bold', 'italic', 'underline', 'strikethrough', 'spoiler', 'code',
  'pre', 'preformatted', 'url', 'text_link', 'blockquote', 'custom_emoji_parent',
]);
function formattingDepth(value, depth = 0) {
  if (!value || typeof value !== 'object') return depth;
  if (Array.isArray(value)) {
    return value.reduce((max, child) => Math.max(max, formattingDepth(child, depth)), depth);
  }
  const next = depth + (RICH_TEXT_FORMATS.has(String(value.type || '')) ? 1 : 0);
  let max = next;
  for (const key of ['text', 'children', 'content', 'nodes']) {
    if (value[key] && typeof value[key] === 'object') {
      max = Math.max(max, formattingDepth(value[key], next));
    }
  }
  return max;
}
export function editorQuotaUsage(blocks) {
  const usage = { blocks: 0, nestingDepth: 0, mediaAttachments: 0, text: visibleCharacterCount(blocks) };
  const visit = (items, level = 1) => {
    for (const block of Array.isArray(items) ? items : []) {
      if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
      usage.blocks += 1;
      const data = block?.data && typeof block.data === 'object' ? block.data : {};
      const effective = data.native && data.native_data && typeof data.native_data === 'object'
        ? data.native_data : data;
      const kind = String(block.type || '');
      usage.nestingDepth = Math.max(usage.nestingDepth, level);
      for (const key of ['rich_text', 'quote_rich_text', 'credit_rich_text', 'caption_rich_text',
        'summary_rich_text', 'text', 'caption', 'summary', 'credit']) {
        usage.nestingDepth = Math.max(usage.nestingDepth, level + formattingDepth(effective[key]));
      }
      if (kind === 'table') {
        const rows = Array.isArray(effective.cells) ? effective.cells : Array.isArray(effective.rows) ? effective.rows : [];
        const height = tableDimensions(rows.filter(Array.isArray)).height;
        usage.blocks += height; // Each logical row counts toward block budget.
        for (const row of rows) for (const cell of Array.isArray(row) ? row : []) {
          if (cell && typeof cell === 'object') {
            usage.nestingDepth = Math.max(usage.nestingDepth,
              level + formattingDepth(cell.rich_text ?? cell.text));
          }
        }
      }
      if (kind === 'list') {
        const items = Array.isArray(effective.items) ? effective.items : [];
        usage.blocks += items.length;
        for (const item of items) {
          if (item && typeof item === 'object') {
            usage.nestingDepth = Math.max(usage.nestingDepth,
              level + formattingDepth(item.rich_text ?? item.text));
          }
        }
      }
      if (MEDIA_BLOCK_TYPES.has(kind)) usage.mediaAttachments += 1;
      visit(quotaChildren(block), level + 1);
    }
  };
  visit(blocks);
  return usage;
}

export function editorBlockCount(blocks) {
  return editorQuotaUsage(blocks).blocks;
}

function nativeVisibleText(value, key = null) {
  if (value == null) return '';
  if (typeof value === 'string') {
    return new Set([
      'text', 'summary', 'caption', 'credit',
      'expression', 'alternative_text', 'name',
    ]).has(key) ? value : '';
  }
  if (Array.isArray(value)) {
    return value.map((item) => nativeVisibleText(item, key)).join('');
  }
  if (typeof value !== 'object') return '';
  return Object.entries(value)
    .map(([childKey, item]) => nativeVisibleText(item, childKey))
    .join('');
}

export function tableRows(block) {
  const data = block?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  if (Array.isArray(data.rows)) return data.rows.filter((row) => Array.isArray(row));
  const native = data.native_data;
  if (native && typeof native === 'object' && !Array.isArray(native) && Array.isArray(native.cells)) {
    return native.cells.filter((row) => Array.isArray(row));
  }
  return [];
}

// Account for both horizontal and vertical cell spans. Simple row-length
// checks miss columns occupied by a rowspan from an earlier row.
function tableDimensions(rows) {
  const occupiedUntil = [];
  let width = 0;
  let height = rows.length;
  const span = (raw, key) => {
    const parsed = Number.parseInt(String(raw?.[key] ?? 1), 10);
    return Math.max(1, Number.isFinite(parsed) ? parsed : 1);
  };
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    let column = 0;
    for (let i = 0; i < occupiedUntil.length; i += 1) {
      if (occupiedUntil[i] > rowIndex) width = Math.max(width, i + 1);
    }
    for (const raw of rows[rowIndex]) {
      const colspan = span(raw, 'colspan');
      const rowspan = span(raw, 'rowspan');
      // Find the first uninterrupted free range of the requested width.
      for (;;) {
        let collision = -1;
        for (let i = column; i < column + colspan && i <= MAX_TABLE_COLUMNS; i += 1) {
          if ((occupiedUntil[i] || 0) > rowIndex) {
            collision = i;
            break;
          }
        }
        if (collision < 0) break;
        column = collision + 1;
      }
      const right = column + colspan;
      width = Math.max(width, right);
      height = Math.max(height, rowIndex + rowspan);
      if (right > MAX_TABLE_COLUMNS) return { width, height };
      for (let i = column; i < right; i += 1) {
        occupiedUntil[i] = Math.max(occupiedUntil[i] || 0, rowIndex + rowspan);
      }
      column = right;
    }
  }
  return { width, height };
}

function cellText(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (raw.rich_text != null && raw.rich_text !== '') return plainRichText(raw.rich_text);
    if (raw.text != null && raw.text !== '') return plainRichText(raw.text);
    return stripHtml(raw.html);
  }
  return raw == null ? '' : String(raw);
}

function generatedVisibleText(block) {
  const kind = String(block?.type || '');
  const data = block?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '';

  const native = data.native_data;
  if (data.native && native && typeof native === 'object' && !Array.isArray(native)) {
    return nativeVisibleText(native);
  }

  if (kind === 'buttons') {
    return (Array.isArray(data.buttons) ? data.buttons : [])
      .map((button) => plainRichText(button?.text))
      .join('');
  }

  if (kind === 'list') {
    const items = Array.isArray(data.items) ? data.items : [];
    return items.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        if (Array.isArray(item.blocks)) return visibleCharacterText(item.blocks);
        return plainRichText(item.rich_text)
          || plainRichText(item.text)
          || stripHtml(item.html);
      }
      return item == null ? '' : String(item);
    }).join('');
  }

  if (kind === 'table') {
    return tableRows(block)
      .map((row) => row.map(cellText).join(''))
      .join('');
  }

  if (kind === 'details') {
    const summary = plainRichText(data.summary_rich_text)
      || plainRichText(data.summary_text)
      || stripHtml(data.summary_html);
    return summary + visibleCharacterText(blockChildren(block));
  }

  if (kind === 'collage' || kind === 'slideshow') {
    const caption = plainRichText(data.caption_rich_text)
      || plainRichText(data.caption_text)
      || stripHtml(data.caption_html);
    return caption + visibleCharacterText(blockChildren(block));
  }

  if (kind === 'blockquote' || kind === 'pullquote') {
    const quote = plainRichText(data.quote_rich_text)
      || plainRichText(data.quote_text)
      || stripHtml(data.quote_html)
      || stripHtml(data.html);
    const credit = plainRichText(data.credit_rich_text)
      || plainRichText(data.credit_text)
      || stripHtml(data.credit_html);
    return quote + credit + visibleCharacterText(blockChildren(block));
  }

  const caption = plainRichText(data.caption_rich_text)
    || plainRichText(data.caption_text)
    || stripHtml(data.caption_html);
  const credit = plainRichText(data.credit_rich_text)
    || plainRichText(data.credit_text)
    || stripHtml(data.credit_html);
  const text = plainRichText(data.rich_text)
    || plainRichText(data.text)
    || stripHtml(data.html);
  return text + caption + credit;
}

export function visibleCharacterText(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter((block) => block && typeof block === 'object' && !Array.isArray(block))
    .map(generatedVisibleText)
    .join('');
}

export function visibleCharacterCount(blocks) {
  return visibleCharacterText(blocks).length;
}

function strongTextDirection(text) {
  for (const char of String(text || '')) {
    if (!/\p{L}/u.test(char)) continue;
    const point = char.codePointAt(0);
    if (
      (point >= 0x0590 && point <= 0x08ff)
      || (point >= 0xfb1d && point <= 0xfdff)
      || (point >= 0xfe70 && point <= 0xfeff)
      || (point >= 0x10800 && point <= 0x10fff)
      || (point >= 0x1e800 && point <= 0x1eeff)
    ) {
      return true;
    }
    return false;
  }
  return null;
}

export function explicitRichDirection(blocks) {
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const value = block?.data?.rich_is_rtl;
    if (typeof value === 'boolean') return value;
  }
  return null;
}

export function detectedRichDirection(blocks) {
  return strongTextDirection(visibleCharacterText(blocks));
}

export function richMessageDirection(blocks) {
  const explicit = explicitRichDirection(blocks);
  return explicit !== null ? explicit : detectedRichDirection(blocks);
}

export function setRichMessageDirection(blocks, isRtl) {
  const list = Array.isArray(blocks) ? blocks : [];
  for (const block of list) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    if (!block.data || typeof block.data !== 'object' || Array.isArray(block.data)) {
      block.data = {};
    }
    block.data.rich_is_rtl = Boolean(isRtl);
  }
  return list;
}

// Hard table limits apply to every account, including developers.
export function validateTableRows(rows, _userId = null, { technicalOnly = false } = {}) {
  const list = Array.isArray(rows) ? rows.filter((row) => Array.isArray(row)) : [];
  const { width, height } = tableDimensions(list);
  // 26 rows is an editor product rule, not an official Telegram row ceiling.
  // Trusted saved legacy posts can be resent with their original row count.
  if (!technicalOnly && height > MAX_TABLE_ROWS) {
    return {
      ok: false,
      code: 'table_rows',
      limit: MAX_TABLE_ROWS,
      actual: height,
      source: 'telegram',
    };
  }
  if (width > MAX_TABLE_COLUMNS) {
    return {
      ok: false,
      code: 'table_columns',
      limit: MAX_TABLE_COLUMNS,
      actual: width,
      source: 'telegram',
    };
  }
  return { ok: true };
}

export function validateEditorLimits(blocks, userId = null, { previousBlocks = null, entitlement = null, technicalOnly = false } = {}) {
  const list = Array.isArray(blocks) ? blocks : [];
  const developer = isDeveloper(userId);
  const trustedEntitlement = entitlement || resolveEditorEntitlement();
  const usage = editorQuotaUsage(list);

  // Telegram transport limits apply to every account and every path.
  for (const [code, actual, limit] of [
    ['blocks', usage.blocks, MAX_RICH_BLOCKS],
    ['characters', usage.text, MAX_RICH_TEXT],
    ['nesting_depth', usage.nestingDepth, MAX_RICH_NESTING],
    ['media_attachments', usage.mediaAttachments, MAX_RICH_MEDIA],
  ]) {
    if (actual > limit) return { ok: false, code, limit, actual, source: 'telegram' };
  }

  if (!developer && !technicalOnly) {
    for (const [code, key, actual] of [
      ['blocks', 'blocks', usage.blocks],
      ['nesting_depth', 'nestingDepth', usage.nestingDepth],
      ['media_attachments', 'mediaAttachments', usage.mediaAttachments],
    ]) {
      const limit = safePlanLimit(trustedEntitlement, key);
      if (actual > limit) return { ok: false, code, limit, actual, source: 'plan' };
    }
    // Historical text allowances are no longer writable: old saved content
    // can be sent unchanged only through the trusted saved-page publish path.
    const quota = checkEditorTextQuota(trustedEntitlement, usage.text, {
      previousCount: Array.isArray(previousBlocks) ? visibleCharacterCount(previousBlocks) : 0,
    });
    if (!quota.allowed) return {
      ok: false,
      code: 'characters',
      limit: quota.limit,
      actual: usage.text,
      source: 'plan',
    };
  }

  const visit = (items) => {
    for (const block of Array.isArray(items) ? items : []) {
      if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
      if (String(block.type || '') === 'table') {
        const data = block.data && typeof block.data === 'object' ? block.data : {};
        const sources = [
          ...(Array.isArray(data.rows) ? [data.rows] : []),
          ...(Array.isArray(data.native_data?.cells) ? [data.native_data.cells] : []),
        ];
        if (!sources.length) sources.push(tableRows(block));
        for (const rows of sources) {
          const hard = validateTableRows(rows, null, { technicalOnly });
          if (!hard.ok) return hard;
          if (!developer && !technicalOnly) {
            const limit = safePlanLimit(trustedEntitlement, 'tableColumns');
            const actual = tableDimensions(Array.isArray(rows) ? rows.filter(Array.isArray) : []).width;
            if (actual > limit) return {
              ok: false,
              code: 'table_columns',
              limit,
              actual,
              source: 'plan',
            };
          }
        }
      }
      const nested = visit(quotaChildren(block));
      if (nested && !nested.ok) return nested;
    }
    return { ok: true };
  };
  return visit(list);
}

const VISIBLE_NATIVE_TEXT_KEYS = new Set([
  'text', 'summary', 'caption', 'credit', 'expression', 'alternative_text', 'name',
]);

function keepRichPrefix(value, budget) {
  if (typeof value === 'string') {
    const kept = value.slice(0, Math.max(0, budget));
    return { value: kept, remaining: Math.max(0, budget - kept.length) };
  }
  if (Array.isArray(value)) {
    let remaining = Math.max(0, budget);
    const kept = [];
    for (const item of value) {
      if (remaining <= 0) break;
      const result = keepRichPrefix(item, remaining);
      if (result.value != null) kept.push(result.value);
      remaining = result.remaining;
    }
    return { value: kept, remaining };
  }
  if (!value || typeof value !== 'object') {
    return { value, remaining: Math.max(0, budget) };
  }
  if (value.type === 'custom_emoji') {
    const text = String(value.alternative_text || '');
    return text.length <= budget
      ? { value: clone(value), remaining: budget - text.length }
      : { value: null, remaining: budget };
  }
  const key = ['text', 'children', 'content', 'alternative_text']
    .find((name) => Object.hasOwn(value, name) && value[name] != null);
  if (!key) return { value: clone(value), remaining: Math.max(0, budget) };
  const result = keepRichPrefix(value[key], budget);
  return {
    value: result.value == null ? null : { ...clone(value), [key]: result.value },
    remaining: result.remaining,
  };
}

function trimVisibleField(data, keys, budget) {
  const key = keys.find((name) => data[name] != null && data[name] !== '');
  if (!key || budget <= 0) return budget;
  const value = data[key];
  if (key.endsWith('_html') || key === 'html') {
    const plain = stripHtml(String(value));
    if (plain.length <= budget) return budget - plain.length;
    for (const name of [key, key.replace(/_html$/, '_rich_text'), key.replace(/_html$/, '_text')]) {
      if (name !== key) delete data[name];
    }
    data[key.replace(/_html$/, '_text').replace(/^html$/, 'text')] = plain.slice(0, budget);
    delete data[key];
    return 0;
  }
  const result = keepRichPrefix(value, budget);
  data[key] = result.value;
  return result.remaining;
}

function trimNativeText(value, budget, key = '') {
  if (typeof value === 'string') {
    if (!VISIBLE_NATIVE_TEXT_KEYS.has(key)) return { value, remaining: budget };
    const kept = value.slice(0, Math.max(0, budget));
    return { value: kept, remaining: Math.max(0, budget - kept.length) };
  }
  if (Array.isArray(value)) {
    let remaining = budget;
    const values = [];
    for (const item of value) {
      const result = trimNativeText(item, remaining, key);
      values.push(result.value);
      remaining = result.remaining;
    }
    return { value: values, remaining };
  }
  if (!value || typeof value !== 'object') return { value, remaining: budget };
  const output = {};
  let remaining = budget;
  for (const [childKey, child] of Object.entries(value)) {
    const result = trimNativeText(child, remaining, childKey);
    output[childKey] = result.value;
    remaining = result.remaining;
  }
  return { value: output, remaining };
}

function trimBlockText(block, budget) {
  const data = block?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return budget;
  if (data.native && data.native_data && typeof data.native_data === 'object') {
    const result = trimNativeText(data.native_data, budget);
    data.native_data = result.value;
    return result.remaining;
  }

  const type = String(block.type || '');
  if (type === 'buttons') {
    let remaining = budget;
    for (const button of Array.isArray(data.buttons) ? data.buttons : []) {
      if (!button || typeof button !== 'object' || Array.isArray(button)) continue;
      remaining = trimVisibleField(button, ['text'], remaining);
    }
    return remaining;
  }
  if (type === 'table') {
    const rows = Array.isArray(data.rows) ? data.rows : [];
    let remaining = budget;
    for (const row of rows) {
      for (const cell of Array.isArray(row) ? row : []) {
        if (!cell || typeof cell !== 'object' || Array.isArray(cell)) continue;
        remaining = trimVisibleField(cell, ['rich_text', 'text', 'html'], remaining);
      }
    }
    return remaining;
  }
  if (type === 'list') {
    let remaining = budget;
    for (const item of Array.isArray(data.items) ? data.items : []) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      remaining = trimVisibleField(item, ['rich_text', 'text', 'html'], remaining);
      remaining = trimBlocksText(item.blocks, remaining);
    }
    return remaining;
  }
  if (type === 'details') {
    let remaining = trimVisibleField(
      data,
      ['summary_rich_text', 'summary_text', 'summary_html'],
      budget,
    );
    return trimBlocksText(data.children, remaining);
  }
  if (type === 'expandable_blockquote') {
    let remaining = trimVisibleField(
      data,
      ['credit_rich_text', 'credit_text', 'credit_html'],
      budget,
    );
    return trimBlocksText(data.children, remaining);
  }
  if (type === 'collage' || type === 'slideshow') {
    let remaining = trimVisibleField(
      data,
      ['caption_rich_text', 'caption_text', 'caption_html'],
      budget,
    );
    return trimBlocksText(data.children, remaining);
  }
  if (type === 'blockquote' || type === 'pullquote') {
    let remaining = trimVisibleField(
      data,
      ['quote_rich_text', 'quote_text', 'quote_html', 'html'],
      budget,
    );
    remaining = trimVisibleField(data, ['credit_rich_text', 'credit_text', 'credit_html'], remaining);
    return trimBlocksText(data.media_children, remaining);
  }
  let remaining = trimVisibleField(data, ['rich_text', 'text', 'html'], budget);
  remaining = trimVisibleField(data, ['caption_rich_text', 'caption_text', 'caption_html'], remaining);
  return trimVisibleField(data, ['credit_rich_text', 'credit_text', 'credit_html'], remaining);
}

function trimBlocksText(blocks, budget) {
  let remaining = budget;
  for (const block of Array.isArray(blocks) ? blocks : []) {
    remaining = trimBlockText(block, remaining);
  }
  return remaining;
}

function childLists(block) {
  const data = block?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const source = data.native && data.native_data && typeof data.native_data === 'object'
    ? data.native_data : data;
  const lists = [];
  for (const key of ['children', 'media_children', 'blocks']) {
    if (Array.isArray(source[key])) lists.push(source[key]);
  }
  if (Array.isArray(source.items)) {
    for (const item of source.items) {
      if (Array.isArray(item?.blocks)) lists.push(item.blocks);
    }
  }
  return lists;
}

function removeLastMatching(blocks, matches, trimStructuredContent = false) {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    for (const children of childLists(block)) {
      if (removeLastMatching(children, matches, trimStructuredContent)) {
        const required = ['details', 'collage', 'slideshow'].includes(String(block.type || ''));
        if (required && !children.length) blocks.splice(index, 1);
        return true;
      }
    }
    if (trimStructuredContent) {
      const data = block.data && typeof block.data === 'object' ? block.data : {};
      if (block.type === 'table') {
        const rows = data.native && Array.isArray(data.native_data?.cells)
          ? data.native_data.cells
          : data.rows;
        if (Array.isArray(rows) && rows.length > 1) {
          rows.pop();
          if (Array.isArray(data.rows) && data.rows !== rows && data.rows.length > rows.length) data.rows.pop();
          return true;
        }
      }
      if (block.type === 'list' && Array.isArray(data.items) && data.items.length > 1) {
        data.items.pop();
        return true;
      }
    }
    if (matches(block)) {
      blocks.splice(index, 1);
      return true;
    }
    if (!trimStructuredContent) continue;
    blocks.splice(index, 1);
    return true;
  }
  return false;
}

function removeLastMedia(blocks) {
  return removeLastMatching(blocks, (block) => MEDIA_BLOCK_TYPES.has(String(block.type || '')));
}

function removeLastContentUnit(blocks) {
  return removeLastMatching(blocks, () => true, true);
}

function trimLastTable(blocks, code, limit) {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    for (const children of childLists(block)) {
      if (trimLastTable(children, code, limit)) return true;
    }
    if (block.type !== 'table') continue;
    const data = block.data && typeof block.data === 'object' ? block.data : {};
    const arrays = [];
    if (Array.isArray(data.rows)) arrays.push(data.rows);
    if (Array.isArray(data.native_data?.cells) && !arrays.includes(data.native_data.cells)) {
      arrays.push(data.native_data.cells);
    }
    if (!arrays.length) continue;
    let changed = false;
    for (const rows of arrays) {
      if (code === 'table_rows') {
        if (rows.length > limit) {
          rows.splice(limit);
          changed = true;
        }
        for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
          for (const cell of Array.isArray(rows[rowIndex]) ? rows[rowIndex] : []) {
            const maxSpan = limit - rowIndex;
            if (cell && Number(cell.rowspan) > maxSpan) {
              cell.rowspan = Math.max(1, maxSpan);
                changed = true;
            }
          }
        }
      } else {
        for (const row of rows) {
          if (!Array.isArray(row)) continue;
          let used = 0;
          for (let cellIndex = 0; cellIndex < row.length; cellIndex += 1) {
            const cell = row[cellIndex];
            const span = Math.max(1, Number(cell?.colspan) || 1);
            if (used + span > limit) {
              if (used < limit && cell && typeof cell === 'object') {
                cell.colspan = limit - used;
                row.splice(cellIndex + 1);
              } else {
                row.splice(cellIndex);
              }
              changed = true;
              break;
            }
            used += span;
          }
        }
      }
    }
    if (changed) return true;
    blocks.splice(index, 1);
    return true;
  }
  return false;
}

export function trimEditorBlocksToLimits(blocks, userId = null, options = {}) {
  const result = clone(Array.isArray(blocks) ? blocks : []);
  const validationOptions = { ...options };
  const maxPasses = MAX_RICH_BLOCKS + MAX_RICH_MEDIA + MAX_TABLE_ROWS + 4;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    const limit = validateEditorLimits(result, userId, validationOptions);
    if (limit.ok) return { blocks: result, changed: pass > 0 };
    let changed = false;
    if (limit.code === 'media_attachments') {
      changed = removeLastMedia(result);
    } else if (limit.code === 'characters') {
      const budget = Math.max(0, limit.limit);
      const remaining = trimBlocksText(result, budget);
      changed = remaining < budget;
      if (!changed) changed = removeLastContentUnit(result);
    } else if (limit.code === 'table_columns' || limit.code === 'table_rows') {
      changed = trimLastTable(result, limit.code, limit.limit);
    } else {
      changed = removeLastContentUnit(result);
    }
    if (!changed) {
      throw new Error('EDITOR_LIMIT_TRIM_FAILED:' + limit.code);
    }
  }
  throw new Error('EDITOR_LIMIT_TRIM_FAILED:iteration_limit');
}

export function preformattedData(plain) {
  let code = String(plain || '');
  let language = null;
  const lines = code.split(/\r\n|\r|\n/);
  if ((code.endsWith('\n') || code.endsWith('\r')) && lines.length) lines.pop();
  if (lines.length && lines[0].startsWith('\`\`\`')) {
    const candidate = lines[0].slice(3).trim();
    if (candidate && CODE_LANGUAGE_RE.test(candidate)) language = candidate;
    const body = lines.slice(1);
    if (body.length && body.at(-1).trim() === '\`\`\`') body.pop();
    code = body.join('\n');
  } else if (lines.length && lines[0].toLowerCase().startsWith('/lang ')) {
    const candidate = lines[0].slice(6).trim();
    if (CODE_LANGUAGE_RE.test(candidate)) {
      language = candidate;
      code = lines.slice(1).join('\n');
    }
  }
  const escaped = code
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#x27;');
  const html = language
    ? '<pre><code class="language-' + language + '">' + escaped + '</code></pre>'
    : '<pre>' + escaped + '</pre>';
  return { text: code, html, language };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function lineBounds(plain) {
  const text = String(plain || '');
  const bounds = [];
  let start = 0;
  for (let index = 0; index <= text.length; index += 1) {
    if (index !== text.length && text[index] !== '\n' && text[index] !== '\r') continue;
    let end = index;
    bounds.push([start, end]);
    if (index < text.length && text[index] === '\r' && text[index + 1] === '\n') index += 1;
    start = index + 1;
  }
  return bounds;
}

function trimBounds(plain, start, end) {
  while (start < end && /\s/u.test(plain[start])) start += 1;
  while (end > start && /\s/u.test(plain[end - 1])) end -= 1;
  return [start, end];
}

function clippedEntities(message, start, end) {
  const entities = Array.isArray(message?.entities) ? message.entities : [];
  const result = [];
  for (const raw of entities) {
    const offset = Number(raw?.offset);
    const length = Number(raw?.length);
    if (!Number.isInteger(offset) || !Number.isInteger(length) || length <= 0) continue;
    const entityEnd = offset + length;
    const overlapStart = Math.max(offset, start);
    const overlapEnd = Math.min(entityEnd, end);
    if (overlapStart >= overlapEnd) continue;
    result.push({
      ...raw,
      offset: overlapStart - start,
      length: overlapEnd - overlapStart,
    });
  }
  return result;
}

function formattedPayload(message, plain, start, end) {
  const text = plain.slice(start, end);
  const entities = clippedEntities(message, start, end);
  const html = messageHtmlText({ text, entities });
  if (html === escapeHtml(text)) return text;
  const rich = messageRichText({ text, entities });
  return { text: plainRichText(rich), html, rich_text: rich };
}

export function listData(plain, kind = 'bullet', message = null) {
  const source = String(plain || '');
  const safeKind = ['bullet', 'numbered', 'checklist'].includes(String(kind))
    ? String(kind)
    : 'bullet';
  const items = [];
  for (const [lineStart, lineEnd] of lineBounds(source)) {
    let [start, end] = trimBounds(source, lineStart, lineEnd);
    if (start >= end) continue;
    const line = source.slice(start, end);
    let contentStart = start;
    let checked = false;
    if (safeKind === 'checklist') {
      const done = line.match(/^(?:\[\s*[xX]\s*\]|✅|☑️?)\s*/u);
      const pending = line.match(/^(?:\[\s*\]|⬜|☐)\s*/u);
      const marker = done || pending;
      if (marker) {
        checked = Boolean(done);
        contentStart += marker[0].length;
      }
    } else if (safeKind === 'numbered') {
      const marker = line.match(/^\d+\s*[.)-]\s*/u);
      if (marker) contentStart += marker[0].length;
    } else {
      let relative = 0;
      while (relative < line.length && '-• '.includes(line[relative])) relative += 1;
      contentStart += relative;
    }
    [contentStart, end] = trimBounds(source, contentStart, end);
    if (contentStart >= end) continue;
    const payload = formattedPayload(message, source, contentStart, end);
    const item = typeof payload === 'string' ? { text: payload } : payload;
    if (safeKind === 'checklist') {
      item.has_checkbox = true;
      item.is_checked = checked;
    } else if (safeKind === 'numbered') {
      item.value = items.length + 1;
      item.type = '1';
    }
    items.push(item);
  }

  const tag = safeKind === 'numbered' ? 'ol' : 'ul';
  const html = '<' + tag + '>' + items.map((item) => {
    const prefix = safeKind === 'checklist'
      ? '<input type="checkbox"' + (item.is_checked ? ' checked' : '') + '>'
      : '';
    return '<li>' + prefix + (item.html || escapeHtml(item.text)) + '</li>';
  }).join('') + '</' + tag + '>';
  return { items, kind: safeKind, text: source, html };
}

export function tableData(plain, message = null) {
  const source = String(plain || '');
  const rows = [];
  for (const [lineStart, lineEnd] of lineBounds(source)) {
    if (!source.slice(lineStart, lineEnd).trim()) continue;
    const row = [];
    let cellStart = lineStart;
    for (let position = lineStart; position <= lineEnd; position += 1) {
      if (position !== lineEnd && source[position] !== '|') continue;
      const [start, end] = trimBounds(source, cellStart, position);
      row.push(formattedPayload(message, source, start, end));
      cellStart = position + 1;
    }
    rows.push(row);
  }

  const widest = Math.max(1, ...rows.map((row) => row.length));
  const normalized = rows.map((row) => {
    if (row.length !== 1 || widest <= 1) return row;
    const raw = row[0];
    return [raw && typeof raw === 'object' && !Array.isArray(raw)
      ? { ...raw, colspan: widest }
      : { text: String(raw ?? ''), colspan: widest }];
  });
  const html = '<table bordered>' + normalized.map((row) => (
    '<tr>' + row.map((raw) => {
      const cell = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? raw
        : { text: String(raw ?? '') };
      const span = cell.colspan ? ' colspan="' + Number(cell.colspan) + '"' : '';
      return '<td' + span + '>' + (cell.html || escapeHtml(cell.text || '')) + '</td>';
    }).join('') + '</tr>'
  )).join('') + '</table>';
  return { rows: normalized, text: source, html };
}

export function mapData(latitude, longitude) {
  return {
    latitude: Number(latitude),
    longitude: Number(longitude),
    zoom: 15,
    width: 600,
    height: 400,
    caption_html: null,
    credit_html: null,
  };
}

export function textData(message, blockType, headingSize = 2, _richText = null, richHtml = null, listKind = 'bullet') {
  const plain = ['paragraph', 'text', 'heading', 'footer'].includes(blockType) && _richText != null
    ? plainRichText(_richText) : String(message?.text || '');
  if (blockType === 'paragraph' || blockType === 'text') {
    const inner = richHtml ?? escapeHtml(plain);
    return { text: plain, html: '<p>' + inner + '</p>' };
  }
  if (blockType === 'heading') {
    const size = Math.max(1, Math.min(6, Number.parseInt(String(headingSize), 10) || 2));
    const inner = richHtml ?? escapeHtml(plain);
    return { text: plain, html: '<h' + size + '>' + inner + '</h' + size + '>', size };
  }
  if (blockType === 'preformatted') return preformattedData(plain);
  if (blockType === 'footer') {
    const inner = richHtml ?? escapeHtml(plain);
    return { text: plain, html: '<footer>' + inner + '</footer>' };
  }
  if (blockType === 'mathematical_expression') {
    return { text: plain, html: '<tg-math-block>' + escapeHtml(plain) + '</tg-math-block>' };
  }
  if (blockType === 'anchor') {
    const name = plain.trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 64);
    return { text: name, html: '<a name="' + escapeHtml(name) + '"></a>' };
  }
  if (blockType === 'list') return listData(plain, listKind, message);
  if (blockType === 'table') return tableData(plain, message);
  return { text: plain, html: richHtml ?? escapeHtml(plain) };
}

function editableCell(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { text: String(raw ?? '') };
  const cell = JSON.parse(JSON.stringify(raw));
  if (cell.text && typeof cell.text === 'object') {
    cell.rich_text = cell.text;
    cell.text = plainRichText(cell.text);
  }
  return cell;
}

export function editableTableData(block) {
  if (String(block?.type || '') !== 'table') return null;
  const rows = tableRows(block).map((row) => Array.isArray(row) ? row.map(editableCell) : []);
  if (!rows.length) return null;
  const old = block.data && typeof block.data === 'object' ? block.data : {};
  const native = old.native_data && typeof old.native_data === 'object' ? old.native_data : {};
  return {
    rows,
    is_bordered: old.is_bordered ?? native.is_bordered ?? true,
    is_striped: old.is_striped ?? native.is_striped ?? false,
    is_compact: old.is_compact ?? native.is_compact ?? false,
    caption_rich_text: old.caption_rich_text ?? native.caption ?? null,
    caption_html: old.caption_html ?? null,
    caption_text: old.caption_text ?? null,
  };
}

function nativeTableCell(raw) {
  const cell = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? clone(raw)
    : { text: String(raw ?? '') };

  if (cell.rich_text !== null && cell.rich_text !== undefined && cell.rich_text !== '') {
    cell.text = clone(cell.rich_text);
  }
  delete cell.rich_text;
  delete cell.html;
  delete cell._previous_align;
  return cell;
}

export function tableDataForStorage(block, editable) {
  const table = clone(editable || {});
  const current = block?.data && typeof block.data === 'object' && !Array.isArray(block.data)
    ? block.data
    : {};
  const native = current.native_data && typeof current.native_data === 'object' && !Array.isArray(current.native_data)
    ? current.native_data
    : null;

  if (!current.native || !native || !Array.isArray(native.cells)) return table;

  const nextNative = clone(native);
  nextNative.cells = (Array.isArray(table.rows) ? table.rows : [])
    .map((row) => (Array.isArray(row) ? row.map(nativeTableCell) : []));

  nextNative.is_bordered = table.is_bordered !== false;
  nextNative.is_striped = Boolean(table.is_striped);
  nextNative.is_compact = Boolean(table.is_compact);

  if (table.caption_rich_text !== null
      && table.caption_rich_text !== undefined
      && table.caption_rich_text !== '') {
    nextNative.caption = clone(table.caption_rich_text);
  } else {
    delete nextNative.caption;
  }

  return {
    ...clone(current),
    native: true,
    native_type: current.native_type || nextNative.type || 'table',
    native_data: nextNative,
    rows: clone(table.rows || []),
    is_bordered: table.is_bordered !== false,
    is_striped: Boolean(table.is_striped),
    is_compact: Boolean(table.is_compact),
    caption_rich_text: table.caption_rich_text ?? null,
    caption_html: table.caption_html ?? null,
    caption_text: table.caption_text ?? null,
  };
}

export function tableFlag(block, field) {
  const data = block?.data && typeof block.data === 'object' ? block.data : {};
  const native = data.native_data && typeof data.native_data === 'object' ? data.native_data : {};
  const fallback = field === 'is_bordered';
  return Boolean(data[field] ?? native[field] ?? fallback);
}

export function setTableCellStyle(data, rowIndex, columnIndex, { shaded = null, centered = null } = {}) {
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  if (!Number.isInteger(rowIndex) || !Number.isInteger(columnIndex)
      || rowIndex < 0 || columnIndex < 0
      || rowIndex >= rows.length || columnIndex >= rows[rowIndex].length) return false;
  const raw = rows[rowIndex][columnIndex];
  const cell = editableCell(raw);
  if (shaded !== null) cell.is_header = Boolean(shaded);
  if (centered !== null) {
    if (centered) {
      if (cell.align !== 'center') cell._previous_align = cell.align || 'left';
      cell.align = 'center';
    } else {
      cell.align = cell._previous_align || 'left';
      delete cell._previous_align;
    }
  }
  if (!cell.valign) cell.valign = 'middle';
  rows[rowIndex][columnIndex] = cell;
  return true;
}

export function setAllTableCellsStyle(data, options = {}) {
  if (!data || !Array.isArray(data.rows)) return false;
  let changed = false;
  for (let row = 0; row < data.rows.length; row += 1) {
    for (let col = 0; col < data.rows[row].length; col += 1) {
      changed = setTableCellStyle(data, row, col, options) || changed;
    }
  }
  return changed;
}

export function normalizeBlockScrollOffset(blockCount, value) {
  if (blockCount <= 0) return 0;
  const raw = Math.max(0, Number.parseInt(String(value || 0), 10) || 0);
  const last = Math.floor((blockCount - 1) / BLOCK_SCROLL_SIZE) * BLOCK_SCROLL_SIZE;
  const clamped = Math.min(raw, last);
  return Math.floor(clamped / BLOCK_SCROLL_SIZE) * BLOCK_SCROLL_SIZE;
}
