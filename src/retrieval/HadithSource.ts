import type { HttpClient } from '../platform/http/HttpClient';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { HadithChoice, HadithRecord, HadithSourceId } from '../types';
import {
  fetchHadith,
  parseHadithReference,
  SUNNAH_CAP_NOTE,
  SUNNAH_COM_SKIPPED,
  sunnahRecordAgrees,
  sunnahRecordIsStale,
  sunnahRefusedNote,
} from './sunnah';
import { sunnahLimiter } from './sunnahLimits';
import { hadithChoicesFor } from './hadithChoices';
import { searchDorar, type DorarDiagnostics } from './dorar';
import { narratorIn } from './narrator';
import {
  composeEnglish,
  findLocalHadith,
  fromSunnahDump,
  HADITH_JSON_ATTRIBUTION,
  hadithCitation,
  hadithJsonCollection,
  hadithNumberingOf,
  hadithResourceFor,
  SUNNAH_DUMP_ATTRIBUTION,
  type HadithCitation,
} from './hadithJson';
import type { HadithJsonEntry } from '../types';
import { loadHadithIndexes, searchHadithText, type IndexProgress } from './hadithTextIndex';
import { numberHintFor, type NumberHint } from './hadithText';
import { findShortQuote, shortQuoteIsPart, shortQuotePhrase, textMatchIsPart } from './hadithShortQuote';
import { recordRetrieval } from '../services/retrievalLog';

// The seam between the app and whichever service knows about a ḥadīth.
//
// ---------------------------------------------------------------------------
// Two sources, and they are not interchangeable
//
// sunnah.com answers by reference — "riyadussalihin:412" — and carries a
// verified English translation. dorar.net answers by text search and carries
// something sunnah.com's API does not expose at all: the narrator, the scholar
// who graded it, where the grading was printed, and the grade itself.
//
// dorar returns Arabic only. That was checked rather than assumed, and the
// consequence is written into the shape of this file: `providesEnglish` is a
// property of the source, DorarSource sets it false, and `english` is never
// populated from a source that does not provide it. A ḥadīth with no verified
// English is still shown as Arabic plus an honest note — the invariant is
// untouched, because dorar changes what metadata is available, not who is
// permitted to generate scripture.
// ---------------------------------------------------------------------------

export interface HadithQuery {
  /** "riyadussalihin:412", when the book's numbering maps to a collection. */
  reference: string;
  /** The matn as it stands in the book. dorar searches by text, not by number. */
  arabicText: string;
  /**
   * The passage around the matn, where the isnād formula lives.
   *
   * The narrator is what decides which dorar records belong to this narration,
   * and «وعن أبي هريرة رضي الله عنه قال» sits *before* the matn — so the entity
   * range alone is usually not enough to read it from.
   */
  contextText?: string;
  /**
   * The hadith-json collection the book's ḥadīth belong to (`hadithScopeFor`),
   * and the number the book prints. When the reference does not find the
   * ḥadīth — a sharḥ of one of the six main books, whose numbers are its own,
   * or a Riyāḍ number that does not confirm (Q19) — it is looked for by its
   * text in this one collection. The number orders what the text found; for
   * Riyāḍ and the Forty, whose printed numbers are the dataset's, it can also
   * settle two near-equally matching ḥadīth when one lies within
   * ±NEIGHBOUR_WINDOW of it and agrees with the text (`findHadithByText`'s one
   * exception). It never makes a match on its own.
   */
  scope?: { collection: string; numberHint?: number };
  /**
   * 'text' for a ḥadīth found mid-text by its words (`Entity.matchedBy`): the
   * answer comes from the imported collections alone. Neither sunnah.com nor
   * dorar is asked, and nothing is read from or written to the `hadiths`
   * cache, whose records stand for a whole ḥadīth under its reference, while
   * this span is a fragment the book quotes (R6 of
   * docs/plans/hadith-text-matching.md; the owner's Q28 of
   * docs/plans/tester-bundle.md). So the sheet shows no grading for it.
   */
  matchedBy?: 'text';
}

/** What the text search in the book's collection came to, for the sheet's wording. */
export type TextLookup =
  | {
      status: 'matched';
      collection: string;
      /**
       * The book's words are only part of the matched ḥadīth
       * (`textMatchIsPart`, or `shortQuoteIsPart` for a short quotation). The
       * sheet says so above the whole ḥadīth; the on-device cut shows no
       * English for such an entity (FOUND_ISSUES 115).
       */
      partial: boolean;
      repetitions: number;
      /** Found as a short quotation from a number (docs/plans/hadith-short-quote.md). */
      short?: true;
      /**
       * Present on a `partial` match the search could not stand behind
       * (`TextMatchResult.confident`, FOUND_ISSUES 125): the chosen first and
       * the other ḥadīth the words may be. The on-device cut offers them on
       * the part instead of the whole ḥadīth's English, as the card path does.
       */
      choices?: HadithChoice[];
    }
  | {
      // `too-short`: under three words or twelve letters, so neither search
      // can take it; `none-near`: a short quotation that no ḥadīth near the
      // book's number contains; `common`: a short quotation in more than
      // MAX_POSTINGS ḥadīth (Design 7, for the sheet).
      status: 'no-match' | 'ambiguous' | 'not-imported' | 'too-short' | 'none-near' | 'common';
      collection: string;
    };

export interface HadithLookupResult {
  record: HadithRecord | null;
  /** Present whenever dorar was consulted. Feeds the diagnostics view. */
  diagnostics: DorarDiagnostics | null;
  /**
   * Present when the query carried a scope and Arabic and the reference found
   * nothing. `matched` only when the English returned is that match's: a
   * sunnah.com English that wins over it (cached, or the preferred source)
   * leaves no `text`, so nothing claims the text identified it (review of
   * 78a5be2).
   */
  text?: TextLookup;
  /**
   * Why no sunnah.com English is shown although one was in reach: a record
   * whose Arabic does not agree with the book's (FOUND_ISSUES 116), or the
   * app's daily count of requests used up (sunnahLimits.ts). The sheet shows
   * it under the missing English.
   */
  sunnahNote?: string;
}

export interface HadithSourceOptions {
  sunnahApiKey: string;
}

export interface HadithSourceDescriptor {
  id: HadithSourceId;
  displayName: string;
  /** Whether this source can supply a verified English translation. */
  providesEnglish: boolean;
  needsKey: boolean;
  note: string;
}

export const HADITH_SOURCES: HadithSourceDescriptor[] = [
  {
    id: 'sunnah',
    displayName: 'sunnah.com',
    providesEnglish: true,
    needsKey: true,
    note: 'The only source here that carries a verified English translation. Needs a key, issued on request.',
  },
  {
    id: 'dorar',
    displayName: 'dorar.net',
    providesEnglish: false,
    needsKey: false,
    note: 'Arabic only — no English. Gives the narrator, the grading scholar and the grade, which sunnah.com’s API does not expose.',
  },
  {
    id: 'hadith-json',
    displayName: 'Imported files (local)',
    providesEnglish: true,
    needsKey: false,
    note: `English from files you import in Settings (Ḥadīth English) — Riyāḍ aṣ-Ṣāliḥīn, Nawawī’s Forty and the nine books but ad-Dārimī: hadith-json’s, attributed “${HADITH_JSON_ATTRIBUTION}”, or, for all but Mālik and Aḥmad, sunnah.com’s own data dump converted on the PC, attributed “${SUNNAH_DUMP_ATTRIBUTION}”. Works offline, needs no key, and is always tried first once imported; choosing it here only stops the sunnah.com key being spent on a ḥadīth it already covers.`,
  },
];

export function hadithSourceFor(id: HadithSourceId): HadithSourceDescriptor {
  return HADITH_SOURCES.find((source) => source.id === id) ?? HADITH_SOURCES[0];
}

/**
 * Look a ḥadīth up, merging what each source is actually good for.
 *
 * Order is not a preference between equals. sunnah.com is tried first whenever
 * its key is present because it is the only path to a verified translation, and
 * dorar is then consulted for the grading and takhrīj that sunnah.com does not
 * return — so a ḥadīth with a key present ends up with both, and one without a
 * key ends up with Arabic, a grade, and no English.
 *
 * Every response is cached permanently by reference: a ḥadīth looked up once
 * over the network is available on the tablet with no network thereafter.
 */
export async function lookupHadith(
  http: HttpClient,
  storage: StorageAdapter,
  query: HadithQuery,
  options: HadithSourceOptions & {
    preferred: HadithSourceId;
    online: boolean;
    /** Progress of a first-use index build (self-heal), for the spinner. */
    onIndexProgress?: (progress: IndexProgress) => void;
    /** What a shared matn and sharḥ carries for this ḥadīth (`sealedAnswer`): the imported collections are not asked. */
    sealed?: LocalHadithAnswer;
  },
): Promise<HadithLookupResult> {
  const inline = query.matchedBy === 'text';
  const cached = query.reference && !inline ? await storage.getHadith(query.reference) : undefined;

  // The imported dataset, if any, confirmed against the book's own matn. It is
  // applied to what is RETURNED and never to what is cached: the cache is read
  // by backups and shared chapters, and this text is the user's private import,
  // deletable in Settings. Writing it into `hadiths` would outlive that delete.
  const { local, text } = options.sealed ?? (await localHadith(storage, query, options.onIndexProgress));
  const finish = (record: HadithRecord | null): HadithRecord | null =>
    withLocalEnglish(record, local, query);
  const parsed = query.reference ? parseHadithReference(query.reference) : null;
  // Not asked of sunnah.com by number, as Mālik and Aḥmad are not: a
  // collection whose newest import is sunnah.com's own dump, unless sunnah.com
  // was chosen as the preferred source (FOUND_ISSUES 149). The import above
  // answers by sunnah.com's numbers, Muslim's letters and the Forty included;
  // where it found nothing, sunnah.com's record at the same number holds the
  // same Arabic, and «Muslim 8» or a Forty number is a 404 there. The card has
  // the same rule (`enrichHadith`). A refresh of a cached record is not
  // affected: terms ask that it be kept current.
  // A ḥadīth found mid-text is never asked either (R6): without this, a
  // reached daily cap would add a note about a service it never called.
  const notAsked =
    inline ||
    !parsed ||
    SUNNAH_COM_SKIPPED.has(parsed.collection) ||
    (options.preferred !== 'sunnah' &&
      hadithResourceFor(await storage.listQulResources(), parsed.collection)?.numbering === 'sunnah');
  // The answer, with `text` dropped when a matched text's English is not the
  // English returned (an English already on the record wins in withLocalEnglish).
  // A sunnah.com English is checked against the book's matn first and dropped
  // when it does not agree, so the imported English, if any, can take its
  // place (FOUND_ISSUES 116). The cache keeps the record: it is sunnah.com's
  // ḥadīth at that number, only not the one quoted here.
  const done = (record: HadithRecord | null, diagnostics: DorarDiagnostics | null): HadithLookupResult => {
    let sunnahNote: string | undefined;
    let checked = record;
    if (record?.english && !sunnahRecordAgrees(record, query.arabicText)) {
      const name = `${record.collection}:${record.number}`;
      sunnahNote = sunnahRefusedNote(name);
      recordRetrieval({
        kind: 'hadith',
        outcome: 'no-match',
        query: query.arabicText.slice(0, 80),
        summary: `sunnah.com's ${name}, fetched by its cited number, does not agree with the text, so its English is not shown.`,
        detail: [['reference', query.reference || '(none)']],
      });
      // Nor its Arabic: the sheet would show another ḥadīth's text over the
      // book's. dorar's gradings stay, and its one grade where it had one
      // hit, as the merge below keeps it; they were matched on the book's
      // text. sunnah.com's own grade goes with its English.
      checked = {
        ...record,
        arabic: query.arabicText,
        english: '',
        grade: record.gradings?.length === 1 ? (record.gradings[0].grade ?? null) : null,
        sourceUrl: record.gradings ? 'https://dorar.net/hadith' : null,
        sourceId: record.gradings ? 'dorar' : record.sourceId,
      };
    } else if (
      !record?.english &&
      options.online &&
      options.sunnahApiKey &&
      !notAsked &&
      sunnahLimiter.capReached()
    ) {
      sunnahNote = SUNNAH_CAP_NOTE;
    }
    const finished = finish(checked);
    const shown = text?.status === 'matched' && finished?.sourceId !== 'hadith-json' ? undefined : text;
    return { record: finished, diagnostics, text: shown, ...(sunnahNote ? { sunnahNote } : {}) };
  };

  // A ḥadīth found mid-text stops here, with what the imported collections
  // said: no network, no cache (`HadithQuery.matchedBy`).
  if (inline) return done(null, null);

  // A cached sunnah.com English older than a month is fetched again while in
  // use online (sunnah.com's terms; `fetchHadith` does the refresh).
  const refresh = Boolean(
    cached?.english && options.online && options.sunnahApiKey && parsed && sunnahRecordIsStale(cached),
  );

  // A cached record that already carries its gradings is finished. One without
  // them is worth topping up once there is a network again.
  if (!refresh && (cached?.gradings || (cached && !options.online))) {
    return done(cached, null);
  }
  if (!options.online) return done(cached ?? null, null);

  let record: HadithRecord | null = cached ?? null;

  // A key is not spent on a ḥadīth the imported dataset already answers, unless
  // sunnah.com was chosen as the preferred source. A refresh is the exception:
  // the record is already cached, and terms ask that it be kept current.
  const wantSunnah = options.preferred === 'sunnah' || Boolean(options.sunnahApiKey);
  if (
    (refresh ||
      (!record?.english &&
        wantSunnah &&
        !notAsked &&
        (!local || options.preferred === 'sunnah'))) &&
    parsed &&
    options.sunnahApiKey
  ) {
    record = (await fetchHadith(http, storage, parsed, options.sunnahApiKey, { online: options.online })) ?? record;
  }
  // A refreshed record that already had dorar's gradings is finished: dorar
  // is not asked again for what it already answered.
  if (refresh && record?.gradings) return done(record, null);

  // dorar is consulted for what it is for: grading and takhrīj. It is never
  // consulted for English, and cannot supply any — see the header.
  if (query.arabicText.trim() === '') {
    return done(record, null);
  }

  // The narrator comes from the surrounding passage where possible: the isnād
  // formula sits before the matn, so the entity range alone usually does not
  // carry it.
  const narrator =
    narratorIn(query.contextText ?? '') ?? narratorIn(query.arabicText) ?? null;

  const { hits, diagnostics } = await searchDorar(http, {
    arabicText: query.arabicText,
    narrator,
  });

  // An empty list is still an answer, and it is recorded as one: without it a
  // ḥadīth whose narrator matched nothing would be re-queried on every tap.
  record = {
    reference: query.reference || `dorar:${diagnostics.query.slice(0, 40)}`,
    collection: record?.collection ?? parsed?.collection ?? 'dorar',
    number: record?.number ?? parsed?.number ?? '',
    // The book's own matn wins over dorar's copy, and this is not a preference.
    // dorar is a text search, so a hit is a *narration* of the same ḥadīth
    // rather than the same wording — the top hit for «إنما الأعمال بالنيات»
    // comes back with bracketed editorial notes. Showing that in place of what
    // the reader has in front of them would rewrite the text of the book.
    arabic: record?.arabic || query.arabicText,
    // Deliberately not touched. dorar has no English to give.
    english: record?.english ?? '',
    // No single representative grade: with several gradings there is no such
    // thing, and with none there is nothing to report.
    grade: hits.length === 1 ? (hits[0].attribution.grade ?? null) : (record?.grade ?? null),
    sourceUrl: record?.sourceUrl ?? 'https://dorar.net/hadith',
    // A sunnah.com English keeps the time it was fetched, which is what the
    // monthly refresh reads; adding dorar's gradings does not make it newer.
    fetchedAt: record?.english ? record.fetchedAt : Date.now(),
    sourceId: record?.english ? 'sunnah' : 'dorar',
    gradings: hits.map((hit) => hit.attribution),
    narrator,
  };

  if (record.reference) await storage.putHadith(record);

  return done(record, diagnostics);
}

/** What the imported collections say of the ḥadīth: by its reference, else by its text. */
export async function localHadith(
  storage: StorageAdapter,
  query: HadithQuery,
  onIndexProgress?: (progress: IndexProgress) => void,
): Promise<LocalHadithAnswer> {
  const byReference = query.reference
    ? await findLocalHadith(storage, query.reference, query.arabicText)
    : null;
  if (byReference) return { local: localEnglish(byReference.collection, byReference.entry, byReference.english) };
  if (query.reference) {
    // A collection reference whose number did not confirm (a Riyāḍ or Forty
    // number, say): the same short-quotation search the card runs, so a tap
    // and a card agree (Q19; docs/plans/hadith-short-quote.md, step 5).
    const short = await findShortByReference(storage, query.reference, query.arabicText);
    if (short) return short;
  }
  if (query.scope && query.arabicText.trim() !== '') {
    return lookupByText(storage, query.scope, query.arabicText, onIndexProgress);
  }
  return { local: null };
}

export interface LocalHadithAnswer {
  local: LocalEnglish | null;
  text?: TextLookup;
}

/** The English laid over a record, from either the reference or the text. */
interface LocalEnglish {
  english: string;
  collection: string;
  citable: boolean;
  /** The dataset's position: never shown as a citation. */
  number: number;
  entry: HadithJsonEntry;
  /** `hadithCitation`: the number shown and linked; null when not `citable` (plan step 4). */
  citation: HadithCitation | null;
  /** From a file converted from sunnah.com's dump: its attribution, and its grade where it gives one. */
  fromDump?: true;
  sunnahGrade?: string;
}

/** The imported English of one entry, as the sheet and the device take it. */
export function localEnglish(collection: string, entry: HadithJsonEntry, english: string): LocalEnglish {
  const citation = hadithCitation(collection, entry);
  return {
    english,
    collection,
    citable: citation !== null,
    number: entry.number,
    entry,
    citation,
    ...(fromSunnahDump(entry) ? { fromDump: true as const } : {}),
    ...(fromSunnahDump(entry) && entry.grade ? { sunnahGrade: entry.grade } : {}),
  };
}

/**
 * The book's matn looked for by its text in the book's one collection.
 *
 * Errors are an answer, not a failure of the sheet: a collection whose index
 * cannot be built, or a read that throws, reads as no match, and the reason
 * goes to the retrieval log (Settings → Retrieval) as the card path's does.
 * Nothing is cached (the rule at the top of `lookupHadith`).
 */
export async function lookupByText(
  storage: StorageAdapter,
  scope: NonNullable<HadithQuery['scope']>,
  arabicText: string,
  onProgress?: (progress: IndexProgress) => void,
): Promise<{ local: LocalEnglish | null; text: TextLookup }> {
  const collection = scope.collection;
  try {
    const imported = (await storage.listQulResources()).some(
      (resource) => resource.kind === 'hadith-json' && resource.collection === collection,
    );
    if (!imported) return { local: null, text: { status: 'not-imported', collection } };
    const loaded = await loadHadithIndexes(storage, [collection], onProgress, (_, error) =>
      recordFailure(collection, error),
    );
    if (loaded.length === 0) return { local: null, text: { status: 'no-match', collection } };
    // The book's printed number, in the import's own numbering (plan step 3).
    const hint =
      scope.numberHint !== undefined
        ? numberHintFor(collection, scope.numberHint, await hadithNumberingOf(storage, loaded[0].resource))
        : undefined;
    const hints: NumberHint[] = hint ? [hint] : [];
    const result = await searchHadithText(storage, loaded, arabicText, { mode: 'segment', hints });
    if (result.ambiguous) return { local: null, text: { status: 'ambiguous', collection } };
    const chosen = result.chosen;
    const entry = chosen ? result.entries.get(`${chosen.collection}:${chosen.number}`) : undefined;
    const english = entry ? composeEnglish(entry) : '';
    if (chosen && english === '') return { local: null, text: { status: 'no-match', collection } };
    if (!chosen) {
      // No candidate from the text search (a quotation too short for it, or
      // one that matched nothing): the short-quotation search, from the
      // book's printed number, as the card runs it from a cited one. Without
      // a number it cannot run (a short phrase alone is the wrong ḥadīth as
      // often as the right one: plan, M2).
      if (scope.numberHint !== undefined) {
        try {
          const short = await shortFromSearch(storage, collection, scope.numberHint, arabicText);
          if (short.found) return short.found;
          return { local: null, text: { status: short.miss, collection } };
        } catch (error) {
          recordFailure(collection, error, 'short');
          return { local: null, text: { status: 'no-match', collection } };
        }
      }
      const phrase = shortQuotePhrase(arabicText);
      const tooShort = 'refused' in phrase && phrase.refused !== 'too-long';
      return { local: null, text: { status: tooShort ? 'too-short' : 'no-match', collection } };
    }
    const partial = entry !== undefined && textMatchIsPart(chosen.coverageOfMatn, entry.arabic, arabicText);
    const choices = partial && !result.confident ? hadithChoicesFor(result, result.entries) : [];
    return {
      // `entry` is set: `english` was read from it.
      local: localEnglish(collection, entry!, english),
      text: {
        status: 'matched',
        collection,
        partial,
        repetitions: result.repetitions,
        ...(choices.length > 0 ? { choices } : {}),
      },
    };
  } catch (error) {
    recordFailure(collection, error);
    return { local: null, text: { status: 'no-match', collection } };
  }
}

const COLLECTION_REFERENCE = /^([a-z0-9]+):(\d+)$/;

/**
 * A short quotation found from a collection reference («riyadussalihin:12»),
 * for the sheet and the on-device translator alike; null when the reference
 * is not a collection's, nothing matched, or the read failed (logged).
 */
export async function findShortByReference(
  storage: StorageAdapter,
  reference: string,
  arabicText: string,
): Promise<{ local: LocalEnglish; text: TextLookup } | null> {
  const parsed = COLLECTION_REFERENCE.exec(reference);
  if (!parsed || !hadithJsonCollection(parsed[1]) || arabicText.trim() === '') return null;
  try {
    return (await shortFromSearch(storage, parsed[1], Number(parsed[2]), arabicText)).found;
  } catch (error) {
    recordFailure(parsed[1], error, 'short');
    return null;
  }
}

/** One short-quotation search, as the sheet's answer. A read that throws reaches the caller. */
async function shortFromSearch(
  storage: StorageAdapter,
  collection: string,
  cited: number,
  arabicText: string,
): Promise<{
  found: { local: LocalEnglish; text: TextLookup } | null;
  miss: 'no-match' | 'too-short' | 'none-near' | 'ambiguous' | 'common';
}> {
  const { result } = await findShortQuote(storage, collection, cited, arabicText);
  if (result.status === 'matched') {
    const english = composeEnglish(result.entry);
    if (english !== '') {
      return {
        found: {
          local: localEnglish(collection, result.entry, english),
          // Three to five words are a part of nearly every ḥadīth they are
          // found in; measured, because on device a part shows no English
          // (FOUND_ISSUES 115) and a matn can be that short.
          text: {
            status: 'matched',
            collection,
            partial: shortQuoteIsPart(result.entry.arabic, arabicText),
            repetitions: result.family.length - 1,
            short: true,
          },
        },
        miss: 'no-match',
      };
    }
  }
  const miss =
    result.status === 'too-short' || result.status === 'empty'
      ? 'too-short'
      : result.status === 'none-near'
        ? 'none-near'
        : result.status === 'ambiguous'
          ? 'ambiguous'
          : result.status === 'common'
            ? 'common'
            : 'no-match';
  return { found: null, miss };
}

function recordFailure(collection: string, error: unknown, search: 'text' | 'short' = 'text'): void {
  const name = search === 'text' ? 'text search' : 'short-quotation search';
  recordRetrieval({
    kind: 'hadith',
    outcome: 'lookup-failed',
    query: `${name} in ${collection}`,
    summary: `The ${name} could not run, so it gives no English for this ḥadīth.`,
    detail: [['error', error instanceof Error ? error.message : String(error)]],
  });
}

/**
 * Lay the imported English over a record, unless a verified English is already
 * there (sunnah.com's own, fetched with a key, wins over a scrape of it).
 *
 * The Arabic is never touched: the reader keeps the book's matn, and the
 * dataset's Arabic exists only to have confirmed the match.
 */
function withLocalEnglish(
  record: HadithRecord | null,
  local: LocalEnglish | null,
  query: HadithQuery,
): HadithRecord | null {
  if (!local || record?.english) return record;
  const parsed = query.reference ? parseHadithReference(query.reference) : null;
  return {
    reference: record?.reference ?? query.reference,
    collection: record?.collection ?? parsed?.collection ?? local.collection,
    number: record?.number ?? parsed?.number ?? local.citation?.number ?? '',
    arabic: record?.arabic ?? '',
    english: local.english,
    grade: record?.grade ?? null,
    // No link built from a number that is only the dataset's own position: on
    // sunnah.com it would open a different ḥadīth (an entry `entryCitable`
    // refuses).
    // An introduction row, or a number of a form the app does not read, is
    // named but has no page to link (`hadithCitation`).
    sourceUrl: local.citation ? local.citation.url : (record?.sourceUrl ?? null),
    fetchedAt: record?.fetchedAt ?? Date.now(),
    sourceId: 'hadith-json',
    gradings: record?.gradings,
    narrator: record?.narrator,
    ...(local.fromDump ? { fromDump: true as const } : {}),
    ...(local.sunnahGrade ? { sunnahGrade: local.sunnahGrade } : {}),
  };
}
