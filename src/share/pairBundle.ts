import type {
  Block,
  Entity,
  GlossaryEntry,
  MatnSharhLink,
  ShareReader,
  TocNode,
} from '../types';
import type { PageMeta } from '../platform/storage/StorageAdapter';
import type { SealedHadith } from '../retrieval/sealedHadith';
import type { ShareBundle, ShareSource } from './bundle';

// A matn and its sharḥ in one link, for the owner's students
// (docs/plans/share-matn-sharh.md). The exception to "a link holds a chapter,
// never a volume" is explained at the top of bundle.ts.
//
// It is a second kind of file and not a chapter with a book added: a chapter's
// `blocks`, `cards` and `marks` say nothing of which book they are in, and an
// app that knows only chapters must refuse it, not show half of it.
//
// The matches travel as the owner's tablet has them, choices included. A
// student's app never runs the matcher, so students see what the owner checked.

/** The format of a pair's file. A chapter's is SHARE_VERSION, 1. */
export const PAIR_VERSION = 2;

/** One whole book, as the reader needs it. No card, mark or stored translation: the owner's stay out. */
export interface SharedBook {
  sourceBook: ShareSource;
  blocks: Block[];
  pageMeta: PageMeta[];
  tocNodes: TocNode[];
  /** The āyāt, ḥadīth and names found in it, so that a student's app detects nothing. */
  entities: Entity[];
  /** The published English of the ḥadīth it quotes. Read it through `hadithIn`. */
  hadith?: SealedHadith;
}

export interface PairBundle {
  version: typeof PAIR_VERSION;
  id: string;
  title: string;
  /** When the link was first published. An update keeps it. */
  createdAt: number;
  /** Absent until the first update. */
  updatedAt?: number;
  /** 1 when published, one more on each update. */
  revision: number;
  matn: SharedBook;
  sharh: SharedBook;
  /** The matches, and the owner's choices among them. */
  link: MatnSharhLink;
  /** Read it through `readerOf`: without it, or with a bad one, the books open and nothing is translated. */
  reader?: ShareReader;
}

export function isPair(shared: ShareBundle | PairBundle): shared is PairBundle {
  return shared.version === PAIR_VERSION;
}

/** What a chapter's file has that a pair has not, empty. */
const NO_CHAPTER = {
  blocks: [],
  pageMeta: [],
  tocNodes: [],
  cards: [],
  explanations: [],
  sharh: [],
  marks: [],
  entities: [],
  resolved: { narrators: [], hadiths: [] },
};

/**
 * What is sealed: the pair, and an empty chapter around it. An app from before
 * pairs looks for a chapter first and only then at the version. Finding one, it
 * says that a newer app made the link and to reload the page, which is what
 * helps; without it, it would call the link broken.
 *
 * The pair's own fields come last: `sharh` is a list of cards in a chapter and
 * a book here, so an old app is given that list and `openShared` puts the book
 * back from `sharhBook`.
 */
export function pairFile({ sharh, ...pair }: PairBundle): object {
  return { ...NO_CHAPTER, sourceBook: pair.matn.sourceBook, ...pair, sharhBook: sharh };
}

/** The pair in an opened file, or null when it is damaged. Only the pair's own fields are kept. */
export function pairFromFile(file: unknown): PairBundle | null {
  if (file === null || typeof file !== 'object') return null;
  const { version, id, title, createdAt, updatedAt, revision, matn, sharhBook, link, reader } = file as Record<string, unknown>;
  const pair = { version, id, title, createdAt, updatedAt, revision, matn, sharh: sharhBook, link, reader };
  return isPairBundle(pair) ? pair : null;
}

function isSharedBook(value: unknown): value is SharedBook {
  const book = value as Partial<SharedBook> | null | undefined;
  return (
    typeof book?.sourceBook?.bookId === 'string' &&
    typeof book.sourceBook.shamelaId === 'number' &&
    typeof book.sourceBook.title === 'string' &&
    [book.pageMeta, book.tocNodes, book.entities].every(Array.isArray) &&
    Array.isArray(book.blocks) &&
    book.blocks.length > 0 &&
    book.blocks.every((block: Partial<Block> | null) => typeof block?.id === 'string' && typeof block.text === 'string')
  );
}

/** As `isShareBundle`: presence and shape, since the realistic failure is wholesale. */
function isPairBundle(value: object): value is PairBundle {
  const pair = value as Partial<PairBundle>;
  return (
    pair.version === PAIR_VERSION &&
    typeof pair.id === 'string' &&
    pair.id !== '' &&
    typeof pair.title === 'string' &&
    typeof pair.createdAt === 'number' &&
    typeof pair.revision === 'number' &&
    isSharedBook(pair.matn) &&
    isSharedBook(pair.sharh) &&
    pair.matn.sourceBook.bookId !== pair.sharh.sourceBook.bookId &&
    // The matches of these two books, and not of others.
    pair.link?.matnShamelaId === pair.matn.sourceBook.shamelaId &&
    pair.link.sharhShamelaId === pair.sharh.sourceBook.shamelaId &&
    pair.link.result?.kind === 'matched' &&
    Array.isArray(pair.link.result.notes) &&
    Array.isArray(pair.link.result.paragraphs) &&
    Array.isArray(pair.link.choices)
  );
}

/**
 * The part a student's taps translate with, or null when the file has none or
 * a damaged one: then the books still open, with nothing translated.
 */
export function readerOf({ reader }: { reader?: unknown }): ShareReader | null {
  const { geminiKey, profile, glossary } = (reader ?? {}) as Partial<ShareReader>;
  const whole =
    typeof geminiKey === 'string' &&
    geminiKey !== '' &&
    typeof profile?.id === 'string' &&
    typeof profile.systemPrompt === 'string' &&
    typeof profile.version === 'number' &&
    Array.isArray(glossary) &&
    glossary.every((entry: Partial<GlossaryEntry> | null) => typeof entry?.arabic === 'string' && typeof entry.english === 'string');
  return whole ? { geminiKey, profile, glossary } : null;
}

/** A book's ḥadīth, or undefined when the file has none or a damaged one: then their English is not shown. */
export function hadithIn({ hadith }: { hadith?: unknown }): SealedHadith | undefined {
  const { entries, quotations, unsure, marks } = (hadith ?? {}) as Partial<SealedHadith>;
  const whole =
    Array.isArray(entries) &&
    entries.every((one: Partial<SealedHadith['entries'][number]> | null) => typeof one?.collection === 'string' && [one.entry?.arabic, one.entry?.text, one.entry?.narrator].every((part) => typeof part === 'string')) &&
    Array.isArray(quotations) &&
    quotations.every((one: Partial<SealedHadith['quotations'][number]> | null) => typeof one?.words === 'string' && typeof one.match?.collection === 'string') &&
    Array.isArray(unsure) &&
    typeof marks === 'object' &&
    marks !== null;
  return whole ? { entries, quotations, unsure, marks } : undefined;
}

/** One of the pair as a chapter of its own, for `ShareStorageAdapter`. */
export function asChapter({ id, title, createdAt }: PairBundle, book: SharedBook): ShareBundle {
  return { ...NO_CHAPTER, version: 1, id, title, createdAt, ...book };
}
