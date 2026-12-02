import { isRtlLocale, resolveUserLanguage } from 'lib/i18n';
import { api, db } from 'sdk';
import { and, eq, isNull, sql } from 'sdk/db';
import { marketingCampaignAttribution } from 'schema';
import { isDeveloper } from 'lib/developer-access';
import { marketingCopy } from 'lib/marketing-copy';

const CAMPAIGNS = [
  { source: 'ad_a', label: 'A · فضول', button: 'A' },
  { source: 'ad_b', label: 'B · بدون برمجة', button: 'B' },
  { source: 'ad_c', label: 'C · النتيجة', button: 'C' },
];
const SOURCES = new Set(CAMPAIGNS.map(({ source }) => source));

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function positiveUserId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function nonNegativeCount(value) {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export function normalizeMarketingSource(value) {
  const source = String(value || '').trim().toLowerCase();
  return SOURCES.has(source) ? source : '';
}

export async function recordMarketingStart(userId, source) {
  const id = positiveUserId(userId);
  const normalized = normalizeMarketingSource(source);
  if (id === null || !normalized) return false;

  const stamp = nowSeconds();
  const inserted = await db.insert(marketingCampaignAttribution).values({
    userId: id,
    source: normalized,
    attributedAt: stamp,
    firstPublishAt: null,
    updatedAt: stamp,
  }).onConflictDoNothing({
    target: marketingCampaignAttribution.userId,
  }).returning({ userId: marketingCampaignAttribution.userId }).run();
  return Boolean(inserted?.length);
}

export async function recordMarketingPublish(userId) {
  const id = positiveUserId(userId);
  if (id === null) return false;

  const stamp = nowSeconds();
  const updated = await db.update(marketingCampaignAttribution).set({
    firstPublishAt: stamp,
    updatedAt: stamp,
  }).where(and(
    eq(marketingCampaignAttribution.userId, id),
    isNull(marketingCampaignAttribution.firstPublishAt),
  )).returning({ userId: marketingCampaignAttribution.userId }).run();
  return Boolean(updated?.length);
}

export async function sendMarketingLanding(message, source) {
  const normalized = normalizeMarketingSource(source);
  if (!normalized || !message?.chat?.id || !message?.from?.id) return false;

  try {
    await recordMarketingStart(message.from.id, normalized);
  } catch (error) {
    console.warn('Could not record campaign attribution; continuing with landing message', error);
  }
  const locale = await resolveUserLanguage(message.from);
  const copy = marketingCopy(locale, normalized);
  const campaign = copy.campaign;

  await api.sendRichMessage({
    chat_id: message.chat.id,
    rich_message: {
      blocks: [
        { type: 'heading', size: 2, text: campaign.heading },
        { type: 'paragraph', text: campaign.body },
        {
          type: 'details',
          summary: copy.detailsTitle,
          blocks: [{
            type: 'list',
            items: copy.detailsItems.map((text) => ({
              blocks: [{ type: 'paragraph', text }],
            })),
          }],
        },
        { type: 'divider' },
        { type: 'footer', text: campaign.note + '\n@RichCustomizebot' },
      ],
      ...(isRtlLocale(locale) ? { is_rtl: true } : {}),
    },
    reply_markup: {
      inline_keyboard: [
        [{
          text: copy.startButton,
          callback_data: 'r:starteditor',
          style: 'primary',
        }],
      ],
    },
  });
  return true;
}

export async function sendMarketingCampaignSummary(message) {
  if (!message?.chat?.id || !isDeveloper(message?.from?.id)) return false;

  const rows = await db.all(sql.raw(`
    SELECT source,
      COUNT(*) AS attributed,
      SUM(CASE WHEN first_publish_at IS NOT NULL THEN 1 ELSE 0 END) AS published
    FROM marketing_campaign_attribution
    WHERE source IN ('ad_a', 'ad_b', 'ad_c')
    GROUP BY source
  `));
  const bySource = new Map(rows.map((row) => [
    normalizeMarketingSource(row?.source),
    {
      attributed: nonNegativeCount(row?.attributed),
      published: nonNegativeCount(row?.published),
    },
  ]).filter(([source]) => source));

  const data = CAMPAIGNS.map(({ source, label }) => {
    const item = bySource.get(source) || { attributed: 0, published: 0 };
    const published = Math.min(item.attributed, item.published);
    const rate = item.attributed
      ? Math.round((published / item.attributed) * 1000) / 10
      : 0;
    return { label, attributed: item.attributed, published, rate };
  });

  const totalIn = data.reduce((sum, item) => sum + item.attributed, 0);
  const totalPublished = data.reduce((sum, item) => sum + item.published, 0);
  const totalRate = totalIn
    ? Math.round((totalPublished / totalIn) * 1000) / 10
    : 0;

  const active = data.filter((item) => item.attributed > 0);
  const best = active.length
    ? [...active].sort((a, b) => b.rate - a.rate || b.published - a.published)[0]
    : null;

  const tableRows = [
    [
      { text: 'الحملة', is_header: true, align: 'center' },
      { text: 'دخلوا', is_header: true, align: 'center' },
      { text: 'نشروا', is_header: true, align: 'center' },
      { text: 'التحويل', is_header: true, align: 'center' },
    ],
    ...data.map((item) => ([
      { text: item.label, align: 'center' },
      { text: String(item.attributed), align: 'center' },
      { text: String(item.published), align: 'center' },
      { text: String(item.rate) + '%', align: 'center' },
    ])),
    [
      { text: 'الإجمالي', is_header: true, align: 'center' },
      { text: String(totalIn), is_header: true, align: 'center' },
      { text: String(totalPublished), is_header: true, align: 'center' },
      { text: String(totalRate) + '%', is_header: true, align: 'center' },
    ],
  ];

  const blocks = [
    { type: 'heading', size: 2, text: 'إحصائيات الحملات' },
    {
      type: 'paragraph',
      text: totalIn
        ? 'المهم هنا مو عدد اللي دخلوا فقط؛ شوف منو وصل لأول نشر فعلي.'
        : 'لحد الآن ماكو بيانات. افتح روابط الحملات وابدأ التجربة.',
    },
    {
      type: 'table',
      cells: tableRows,
      is_bordered: true,
      is_compact: true,
      is_striped: true,
    },
    { type: 'divider' },
    {
      type: 'paragraph',
      text: [
        'الإجمالي: ' + totalIn + ' دخلوا',
        'أول نشر: ' + totalPublished,
        'نسبة التحويل: ' + totalRate + '%',
      ].join('\n'),
    },
  ];

  if (best) {
    blocks.push({
      type: 'footer',
      text: 'الأفضل هسه: ' + best.label + ' — ' + best.rate + '% وصلوا لأول نشر.',
    });
  } else {
    blocks.push({
      type: 'footer',
      text: 'روابط التجربة: /start ad_a · /start ad_b · /start ad_c',
    });
  }

  await api.sendRichMessage({
    chat_id: message.chat.id,
    rich_message: {
      is_rtl: true,
      blocks,
    },
    reply_markup: {
      inline_keyboard: [CAMPAIGNS.map(({ source, button }) => ({
        text: button,
        url: 'https://t.me/RichCustomizebot?start=' + source,
      }))],
    },
  });
  return true;
}
