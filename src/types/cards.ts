// Cards (translation, note, sources, explanation, sharḥ) and reading marks.
// Re-exported by index.ts: outside types/, import them from `types`.

import type { TranslatedSegment } from './entities';
import type { ExplainPassage, PrintedCitation, SourceQuote, SourcesExplanation, SourceTotal } from './research';
import type {
  CloudProviderId,
  ProviderId,
  TranslationErrorKind,
  TranslationUsage,
} from './translation';

/**
 * Why a card's model is not the one its profile asked for: that model was
 * busy (Gemini 503 or 500, Claude 529 or 500) after its retries, and a
 * fallback model answered (translation/providers/fallback.ts). The card's own
 * `providerId` and `model` are the ones that answered; these name the one
 * asked for, which the cache key and the staleness check still use.
 */
export interface CardFallback {
  fromProviderId: CloudProviderId;
  fromModel: string;
  /** What the card says, e.g. "Flash Lite 3.5 was busy, so Flash 3.8 answered." */
  note: string;
}

/**
 * Fields shared by everything that can appear in the right-hand panel.
 * v2 adds HighlightCard and NoteCard alongside TranslationCard; they anchor the
 * same way and render in the same list.
 */
export interface CardBase {
  id: string;
  bookId: string;
  kind: string;
  startBlockId: string;
  startOffset: number; // char offset within the start block
  endBlockId: string;
  endOffset: number;
  createdAt: number;
  /**
   * Presentation only, and persisted so it survives a restart.
   *
   * Collapsing never touches the cache, the anchor, or the card's existence —
   * it is emphatically not a soft delete. A translation the user paid for and
   * may want mid-lesson must never have to be discarded to keep the panel
   * readable.
   */
  collapsed: boolean;
}

export type CardStatus = 'loading' | 'complete' | 'error';

/**
 * A gloss the app added to a segment's English from the glossary
 * (translation/glossaryPass.ts): the model kept the term and gave it no gloss
 * anywhere on the card. Recorded so the card can show which words are the
 * app's and not the model's.
 */
export interface GlossAdded {
  /** The segment's index in the card's `segments`. */
  segment: number;
  /** Where `text` begins in that segment's `english`. */
  at: number;
  /** What was added, with its leading space: « (proper conduct)». */
  text: string;
  /** The glossary entry it came from, by its Arabic. */
  arabic: string;
}

/**
 * A glossary term that stands in a segment's Arabic and that the segment's
 * English renders neither as the glossary says nor as the kept term. The
 * English is left as the model wrote it; the card says so under the segment.
 * The entry's Arabic and English are copied, not referenced, so the line still
 * reads after the glossary changes.
 */
export interface GlossaryFlag {
  segment: number;
  arabic: string;
  english: string;
}

/** A stretch of a passage the translation left out: its length and first words. */
export interface SkippedPassage {
  words: number;
  opening: string;
}

export interface TranslationCard extends CardBase {
  kind: 'translation';
  sourceText: string; // exact Arabic selected
  segments: TranslatedSegment[];
  /**
   * Share of the selected Arabic that came back translated, and whether the
   * passage's closing words did.
   *
   * Truncation already raises an error. This catches the quiet case: a
   * well-formed answer that stopped early, which every other layer accepts as
   * complete. Undefined on cards made before this was measured.
   */
  coverage?: number;
  reachedEnd?: boolean;
  /**
   * The longest stretch of the passage that did not come back, when it is long
   * enough to report. Undefined when there is none, and on cards made before
   * it was measured.
   */
  skipped?: SkippedPassage;
  profileId: string;
  promptVersion: number;
  glossaryHash: string;
  /**
   * Which service and which model produced this. Recorded on the card, not
   * just in settings, because the user is preparing lessons he will teach from
   * and needs to know at a glance whether a translation came from the free tier
   * or from Sonnet before he relies on it.
   */
  providerId: ProviderId;
  model: string;
  /** Set when a fallback model answered in place of the profile's (CardFallback). */
  fallback?: CardFallback;
  /**
   * On a failed retranslation: the cards it was meant to replace, the one
   * retranslated first, then whatever that one was itself meant to replace.
   * When a Retry of this card succeeds they go too, so retranslating A,
   * failing as F, then a successful Retry on F leaves one card, not A beside
   * the new one (FOUND_ISSUES 57.2). Absent everywhere else.
   */
  replacesCardIds?: string[];
  cacheKey: string;
  status: CardStatus;
  /** Token counts as the provider reported them. */
  usage?: TranslationUsage;
  /** Estimated USD. Null where the provider is billed in requests, not money. */
  costUsd?: number | null;
  /** Raw model output, kept when JSON parsing failed so nothing is lost. */
  rawResponse?: string;
  error?: string;
  /** Distinguishes "your key is wrong" from "wait a minute". */
  errorKind?: TranslationErrorKind;
  /**
   * Why the model stopped, as the provider reported it (Gemini's
   * finishReason), or 'none' when the reply's stream closed without one. Set
   * on a card that failed, or came back partial, because of how the reply
   * ended; absent on a reply that finished normally and on older cards.
   */
  stopReason?: string;
  /**
   * Set when only part of the passage came back: the reply stopped (or its
   * connection was cut) after some whole segments, which are kept as the
   * card's segments. `message` says why; `untranslatedFrom` is the offset in
   * `sourceText` where the untranslated rest begins, for "Translate the
   * rest", or null when the reply did not say which part it covered.
   */
  partial?: { message: string; untranslatedFrom: number | null };
  /**
   * What the glossary pass did when the card was made
   * (translation/glossaryPass.ts): the glosses it added to the model's
   * English, and the terms the model rendered otherwise than the glossary.
   * Each is absent when there was none, and on every card made before the
   * pass existed (FOUND_ISSUES 118), which is left as it is.
   */
  glossesAdded?: GlossAdded[];
  glossaryFlags?: GlossaryFlag[];
  usedExternalLookup?: boolean;
  /**
   * Translated as its own text, not as part of the block it is anchored on:
   * the dictionary's "Translate this entry". Its cache key carries a hash of
   * the text, and its request carries no surrounding context, block types,
   * ḥadīth numbers or verses (FOUND_ISSUES 26). Absent on every other card.
   */
  standalone?: boolean;
  /**
   * The card's Arabic vowelled, by segment, as its "Vowels" control filled it
   * (translation/cardVowelling.ts, docs/plans/reading-vowels.md): only what
   * was accepted, each entry with its source and the segment's Arabic it was
   * made for. A layer over the segments, never in place of them: `segments`
   * keep the book's Arabic as it was translated. Kept on the card, not in a
   * store of its own, so it is fetched once and travels wherever the card
   * does — the work backup, the tablet transfer, a shared chapter. Absent on
   * every card before it, and on a card that was never vowelled.
   */
  vowels?: SegmentVowelling[];
}

/**
 * One segment of a card vowelled (`TranslationCard.vowels`), and from where:
 *
 *   * `mushaf`: the bundled muṣḥaf's own words for the words a verse segment
 *     quotes (its Uthmānī spelling, not the book's), `reference` the verse;
 *   * `hadith-json` and `sunnah.com`: a ḥadīth segment's own letters with the
 *     harakāt of the source its English came from, only where its letters are
 *     one run of the source's; `reference` the ḥadīth;
 *   * `machine`: a model's harakāt on prose, accepted only where its letters
 *     are the segment's own and only harakāt were added; `model` the model.
 *
 * Shown only while the segment's Arabic is still `arabic`.
 */
export interface SegmentVowelling {
  /** The segment's index in the card's `segments`. */
  segment: number;
  /** The segment's Arabic it was made for. */
  arabic: string;
  /** What is shown in its place while the layer is on. */
  text: string;
  source: 'mushaf' | 'hadith-json' | 'sunnah.com' | 'machine';
  /**
   * `source` 'hadith-json' read from a file converted from sunnah.com's dump
   * (docs/plans/sunnah-dump-import.md, step 4's attribution): labelled
   * «sunnah.com (data dump)». Absent on every vowelling made before.
   */
  fromDump?: true;
  reference?: string;
  model?: string;
  createdAt: number;
}

/**
 * The machine vowelling (tashkīl) accepted for one paragraph in Reading mode:
 * the paragraph's text with harakāt added, the model that added them, and
 * when. Display only — `Block.text` is never changed, because every block
 * offset, mark, card anchor and cache key is measured on the text as
 * imported. Accepted only when it differs from the block's text in harakāt
 * alone, and checked against that text again before it is shown, so a block
 * re-imported with different words never shows a stale vowelling. Reading
 * mode's tashkīl step fills it; no row before that step has one.
 */
export interface Vowelling {
  text: string;
  model: string;
  createdAt: number;
}

/**
 * A Reading mode quick translation: one paragraph tapped (or translated ahead)
 * and shown under it in the reader. A row shaped exactly like a translation
 * card, keyed by the same `cacheKeyFor` and made by the same cloud pipeline,
 * so "Keep as card" is a plain copy and a kept card is never stale. Kept apart
 * from `cards`, in its own store (`quickTranslations`, version 14), so
 * Reading mode's cheap paragraph translations never crowd the card panel, its
 * cache lookups or its counts. Per book, in the work backup and the tablet
 * transfer like cards; never in a shared chapter.
 */
export type QuickTranslation = TranslationCard & {
  /** The machine vowelling accepted for the paragraph, if any (see Vowelling). */
  vowelling?: Vowelling;
};

/**
 * A preparation mark: what will be passed over in a session, and what will be
 * read out.
 *
 * The mapping mirrors the user's practice with a printed copy — highlight what
 * you skip, underline what you mention — so there is no new convention to
 * learn. Marks are visual only. They never hide, collapse, reorder or filter
 * anything; the book is read through normally and the marks are interpreted
 * while reading, exactly as pen marks would be.
 */
export interface Mark {
  id: string;
  bookId: string;
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  kind: 'skip' | 'read';
  /**
   * A block mark covers a whole paragraph and comes from the margin; a span
   * mark comes from a selection. Span always wins over block when they
   * overlap — an underlined sentence inside a highlighted paragraph is the
   * intended appearance, not a conflict.
   */
  scope: 'block' | 'span';
  note: string | null;
  createdAt: number;
  /** Only meaningful for marks that carry a note and so appear as cards. */
  collapsed: boolean;
}

/** One block's share of a mark, for rendering. */
export interface MarkRange {
  mark: Mark;
  blockId: string;
  start: number;
  end: number;
}

/**
 * A mark with a note, shown in the card panel.
 *
 * Bare marks are deliberately absent from the panel: a prepared volume holds
 * thousands of them and they would drown the cards.
 */
export interface NoteCard extends CardBase {
  kind: 'note';
  markId: string;
  markKind: Mark['kind'];
  note: string;
  sourceText: string;
}

/** A passage from the user's own library, cited to ج/ص. */
export interface LocalSourceRef {
  bookId: string;
  blockId: string;
  bookTitle: string;
  volume: number | null;
  printPage: number | null;
  excerpt: string;
}

/**
 * A web source. Weaker than a local one, and marked as such.
 *
 * Only on Explain cards made before Explain moved to library sources: Explain
 * no longer searches the web, but a card the user already has keeps what it
 * was given and still shows it.
 */
export interface WebSourceRef {
  url: string;
  title: string;
  siteName: string;
  /** One or two sentences. This card points at sources; it does not replace them. */
  excerpt: string;
}

/**
 * What the books say about a selection: quotes from the user's own books and
 * the research profile's library sources, found by search phrases the user
 * confirms, each sliced from its page and checked (the owner's order "Split
 * Explain into a free Sources and a paid Explain", 2026-12-02).
 *
 * Free: nothing on it is generated except what the user asks for on top — a
 * quote's English (Gemini Flash-Lite, prose only), suggested search phrases
 * (the same), and Claude's explanation of the quotes, which is labelled as
 * Claude's reading, unverified, with its cost.
 *
 * Kept in the `explanationCards` store beside the Explain cards made before
 * it (ResearchCard), so it is backed up and shared with no schema change.
 * Like an explanation, it hangs beneath the translation card the selection
 * falls inside and never modifies it.
 */
export interface SourcesCard extends CardBase {
  kind: 'sources';
  /** The translation card this attaches to, when the selection falls inside one. */
  parentCardId: string | null;
  /** The selected text, exactly. */
  selection: string;
  /**
   * The search phrases, one per line: prefilled from the selection
   * (sourceQuotes.ts `queryFromSelection`), edited by the user, and searched
   * only when the user confirms. After a search, what was searched.
   */
  query: string;
  /** Set when "Suggest terms" wrote the phrases in the box: the model that wrote them. */
  termsSuggestedBy?: string;
  /** 'draft' until the user confirms the search. */
  status: 'draft' | 'loading' | 'complete' | 'error';
  /** The research profile the search ran with, by id and by its name then. */
  profileId?: string;
  profileName?: string;
  /** The phrases searched, in order. */
  terms?: string[];
  /** Numbered from 1 in the order the pages were opened. */
  quotes: SourceQuote[];
  /** Each source's own count of matching pages, where it gives one. */
  totals?: SourceTotal[];
  /**
   * Pages a source returned for the phrases on which no phrase stands word for
   * word (a source that stems, or ranks pages by meaning): opened, and left
   * without a quote rather than quoted at a guess.
   */
  pagesWithoutQuote?: number;
  /** What happened at the sources: a rate limit and the handover, a source out of reach. */
  sourceNotes?: string[];
  /** "book vol/page" citations in the selection, with the page each resolves to. */
  printedCitations?: PrintedCitation[];
  /**
   * Claude's explanations of the quotes, oldest first. A failed one that kept
   * a paid reply stays, and a Retry adds another beside it; one that kept
   * nothing is replaced by its Retry.
   */
  explanations?: SourcesExplanation[];
  /** Why the search itself failed (status 'error'). */
  error?: string;
  errorKind?: TranslationErrorKind;
}

/**
 * An answer to "what does this phrase mean", as distinct from "what does it
 * say" — a research question rather than a translation one.
 *
 * Only made before 2026-12-02, when Explain became a button on a Sources
 * card: a card the user already has is kept, shown as it was, and can be
 * deleted, but is no longer made or retried (README, "Sources and Explain").
 *
 * It never modifies the translation card it hangs from. It renders beneath it,
 * visually distinct, collapsible, and independently deletable.
 */
export interface ExplanationCard extends CardBase {
  kind: 'explanation';
  /** The translation card this attaches to, when the phrase falls inside one. */
  parentCardId: string | null;
  /** The phrase that was asked about. */
  query: string;
  explanation: string;
  /**
   * The cards made before Explain moved to library sources: own-library
   * excerpts and web sources. A new card leaves both empty and carries
   * `passages` instead; an old card keeps and shows what it has.
   */
  localSources: LocalSourceRef[];
  webSources: WebSourceRef[];
  /** The research profile the card was made with, by id and by its name then. */
  profileId?: string;
  profileName?: string;
  /** The Arabic search terms the model wrote; the app ran the searches. */
  searchTerms?: string[];
  /**
   * The passages the explanation rests on, in the order its [1], [2] markers
   * number them. Each is sliced from a fetched page and checked word for word
   * against it; their references come from the sources' fields only.
   */
  passages?: ExplainPassage[];
  /** How many of the model's chosen quotations failed the check and were left off. */
  droppedQuotes?: number;
  /** What happened at the sources, said on the card: a rate limit and the handover, a source out of reach. */
  sourceNotes?: string[];
  /** "book vol/page" citations in the selection, with the page each resolves to. */
  printedCitations?: PrintedCitation[];
  status: CardStatus;
  providerId: ProviderId;
  model: string;
  usage?: TranslationUsage;
  costUsd?: number | null;
  /**
   * On a failed card, what the model wrote before the failure — the search
   * terms, an explanation that could not be read — kept as a translation card
   * keeps it (FOUND_ISSUES 54). Absent on older cards.
   */
  rawResponse?: string;
  error?: string;
  errorKind?: TranslationErrorKind;
}

/**
 * A ḥadīth's commentary, retrieved verbatim from an imported sharḥ.
 *
 * The one card kind with no provider, no model, no usage and no cost, because
 * nothing about it is generated. It is a passage from a book the reader
 * imported, located by searching that book for the ḥadīth's own words, and
 * shown in Arabic exactly as the work prints it.
 *
 * That is why it carries `bookTitle` and the matched block ids rather than a
 * `sourceText`: what it holds is a citation, and a reader checking it should be
 * able to find the same words in the same book.
 */
export interface SharhCard extends CardBase {
  kind: 'sharh';
  /** The commentary the passage came from. */
  sourceBookId: string;
  sourceBookTitle: string;
  /** The matn block in the commentary, then the commentary blocks. */
  matnText: string;
  passages: string[];
  /** Independent shingles matched, of how many were tried. Shown, not hidden:
   *  a 2-of-10 match and a 9-of-10 match deserve different confidence. */
  shingleHits: number;
  shinglesTried: number;
  truncated: boolean;
}

/** What the `explanationCards` store holds: Sources cards, and the Explain cards made before them. */
export type ResearchCard = SourcesCard | ExplanationCard;

export type Card = TranslationCard | NoteCard | SourcesCard | ExplanationCard | SharhCard;
