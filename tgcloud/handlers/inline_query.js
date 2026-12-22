import { api } from 'sdk';
import {
  ambiguousPageQueryResult,
  normalizePageCode,
  resolveSavedPageReference,
  savedPageQueryResult,
  unavailablePageQueryResult,
} from 'lib/page-delivery';
import { allowPageLookup, claimUpdate, releaseUpdate } from 'lib/request-guard';
import { resolveUserLanguage } from 'lib/i18n';
import { logError } from 'lib/error-log';

export default async function (query, ctx = {}) {
  const updateId = ctx?.update?.update_id;
  if (!await claimUpdate(updateId)) return;

  try {
    const raw = String(query?.query || '').trim();
    const language = await resolveUserLanguage(query?.from);
    if (!await allowPageLookup(query?.from?.id)) {
      await api.answerInlineQuery({
        inline_query_id: query.id,
        results: normalizePageCode(raw) ? [unavailablePageQueryResult(language)] : [],
        cache_time: 0,
        is_personal: true,
      });
      return;
    }
    const resolved = await resolveSavedPageReference(raw, query?.from?.id);
    if (resolved.status !== 'found') {
      if (resolved.status === 'missing') {
        await logError(
          'inline_query.lookup_missing',
          new Error('PAGE_LOOKUP_MISSING: inline lookup did not resolve'),
          {
            updateId,
            userId: query?.from?.id,
            extra: 'lookup_kind=' + (normalizePageCode(raw) ? 'code' : 'name'),
          },
        );
      }
      await api.answerInlineQuery({
        inline_query_id: query.id,
        results: resolved.status === 'ambiguous'
          ? [ambiguousPageQueryResult(language)]
          : normalizePageCode(raw) ? [unavailablePageQueryResult(language)] : [],
        cache_time: 0,
        is_personal: true,
      });
      return;
    }
    const pageId = resolved.pageId;

    let result = null;
    try {
      result = await savedPageQueryResult(
        pageId,
        language,
        query?.from?.id,
      );
    } catch (error) {
      console.error('Failed to render inline saved page', error);
      await logError('inline_query.render', error, {
        updateId,
        userId: query?.from?.id,
        extra: pageId ? 'page=' + pageId : null,
      });
    }
    if (!result) {
      await logError(
        'page_lookup.inline_render_missing',
        new Error('PAGE_LOOKUP_RENDER_MISSING: resolved inline page could not be rendered'),
        {
          updateId,
          userId: query?.from?.id,
          extra: 'resolved_page_id=' + String(pageId || ''),
        },
      );
    }
    await api.answerInlineQuery({
      inline_query_id: query.id,
      results: result
        ? [result]
        : [unavailablePageQueryResult(language)],
      cache_time: 0,
      is_personal: true,
    });
  } catch (error) {
    await logError('inline_query', error, {
      updateId,
      userId: query?.from?.id,
    });
    await releaseUpdate(updateId);
    throw error;
  }
}
