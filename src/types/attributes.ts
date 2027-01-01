// Allah's attributes as Yunus Blum's cards give them, imported from a private
// file (scripts/build-attributes-file.ts, docs/plans/attributes.md).
// Re-exported by index.ts: outside types/, import them from `types`.

/** Words of an āyah, first and last, counted from 0 by `mushafWords`. */
export type WordRun = [first: number, last: number];

export interface AttributeQuote {
  who: string;
  /** Hijrī, as the source writes it: "311". */
  died?: string;
  work: string;
  /** "vol. 1, p. 118" */
  place?: string;
  arabic: string;
  english: string;
  /** One link, or several joined by " ; ". */
  url?: string;
  note?: string;
  /** On a tafsīr note: what it explains, "5:64" or "Muslim 2620". */
  explains?: string;
  /** The words were found in the book it cites when the file was made. */
  checked: boolean;
}

export interface AttributeVerse {
  /** "5:64" or "67:16–17", as the source cites it. */
  ref: string;
  /** Where the words that prove the attribute stand, āyah by āyah. */
  words: { ayah: string; words: WordRun[] }[];
}

export interface AttributeHadith {
  /** "Bukhari 7410", as the source cites it. */
  ref: string;
  narrator: string | null;
  /** The words that prove the attribute stand between ⟦ and ⟧. */
  arabic: string;
  url: string;
}

export interface AttributeCard {
  key: string;
  name: string;
  translit: string;
  arabic: string;
  category: string;
  meaning: string;
  verses: AttributeVerse[];
  hadith: AttributeHadith[];
  groups: { school: string; name: string; quotes: AttributeQuote[] }[];
  tafsir: AttributeQuote[];
  /** The source's own notice that some of the quotes speak of several attributes. */
  sharedQuotes?: string;
  /** The author's own sentence on how others read it, and his answer to them. */
  otherReadings: string;
  reply?: string;
}

/** A card as stored, key `attribute:<key>`. */
export interface AttributeRecord {
  t: 'attribute';
  card: AttributeCard;
}

/**
 * The reverse index, built at import, key `ayah:5:64`: the attributes an āyah
 * proves, in the file's order, and the words that prove each.
 */
export interface AttributesForAyah {
  t: 'attributes-for-ayah';
  marks: { key: string; words: WordRun[] }[];
}

/** A card's ḥadīth, with the card it is on. */
export interface HadithProof extends AttributeHadith {
  key: string;
}

/** Every card's ḥadīth in one row, built at import: a ḥadīth is found by its words, so all are looked through. */
export interface HadithProofs {
  t: 'hadith-proofs';
  proofs: HadithProof[];
}

/** Whose work a resource is, shown wherever it is. */
export interface ResourceCredit {
  name: string;
  site: string;
  url: string;
}
