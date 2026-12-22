import type { BlockType, GlossaryEntry, ProviderId } from '../types';
import { sha256 } from '../lib/hash';
import { estimateTokens } from './models';
import type { TranslationRequest } from './TranslationProvider';

// Prompt assembly, shared by every provider.
//
// Both providers call the same two functions, which is what makes "glossary
// terms are applied identically under both providers" true by construction
// rather than by two implementations happening to agree.
//
// The split matters for cost. `renderSystem` is byte-identical across every
// call in a session, so it is the cacheable prefix. `renderUser` holds
// everything that varies. Never move glossary or profile text into the user
// message, and never filter the glossary per call: a prefix that changes is a
// prefix that is re-billed in full every time.

/**
 * Order two strings by code point. `localeCompare` orders by the browser's
 * locale, so two devices could sort the same glossary differently, hash it
 * differently, and miss each other's cached cards after a tablet transfer
 * (FOUND_ISSUES 13). Code-point order is the same everywhere. Plain `<` would
 * compare UTF-16 units, which differs from code points only for characters
 * outside the BMP; comparing code points keeps the order exact for those too.
 */
function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a, (ch) => ch.codePointAt(0)!);
  const right = Array.from(b, (ch) => ch.codePointAt(0)!);
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return left.length - right.length;
}

export function glossaryHashOf(glossary: GlossaryEntry[]): string {
  const canonical = [...glossary]
    .sort((a, b) => compareCodePoints(a.arabic, b.arabic))
    .map((entry) => `${entry.arabic} ${entry.english} ${entry.note ?? ''}`)
    .join('');
  return sha256(canonical).slice(0, 16);
}

export const TRANSLITERATION_INSTRUCTION =
  'TRANSLITERATION\n' +
  'In addition to rule 5, give a Latin-script transliteration alongside each\n' +
  'Arabic term you keep in Arabic script, e.g. رحمه الله (raḥimahu llāh — may\n' +
  'Allah have mercy on him).';

/**
 * What Haiku 5.5 is told beyond the profile (`needsSegmentRules`, models.ts).
 *
 * The profile's text is the owner's and is not edited for one model's sake, so
 * these rules are added in flight, after the glossary. They are finer than the
 * profile's and never looser: verses and quoted ḥadīth are still never
 * translated, words the book itself marks as a quotation are quoted whatever
 * they look like, and where the model cannot tell a quotation from a retelling
 * it keeps the ḥadīth segment, since Arabic with no English is the lesser
 * fault of the two.
 */
export const SEGMENT_RULES = `BEFORE YOU ANSWER: WHAT IS ḤADĪTH AND WHAT IS COMMENTARY

The application shows a "hadith" segment in Arabic, without any English of
yours. So whatever you put in one that is not the ḥadīth itself is lost to the
reader.

- A "hadith" segment holds only quoted ḥadīth wording: the words as they were
  transmitted, with their isnād or takhrīj. Never translate that wording.
- Words inside ((…)) or «…», and text the source marks as hadith text (matn),
  are always quoted, whatever else is true of them.
- Qurʾānic words are always a "quran" segment, even a few of them quoted inside
  his explanation. Never translate them.
- Only a word or two that he is explaining may stay inside a "prose" segment:
  write them in Arabic script in your English sentence, then his explanation.
- The commentator's own words are "prose", and you translate all of them. That
  includes a report or story he RETELLS in his own words, even when it follows
  a well-known ḥadīth closely; his explanation of a word or phrase, often after
  يعني or أي or وهو; and the words that lead into a quotation, such as
  ثم قال النبي صلى الله عليه وسلم.
- Signs of a retelling, outside such marks: it speaks of the narrator in the
  third person where the narrator would say "I"; it names or describes people
  for the listener; it adds a remark, a reason or a prayer the ḥadīth does not
  have. A sentence with one of these is "prose", and is translated.
- Where he breaks into a quotation to explain it, split it: close the "hadith"
  segment, give his words a "prose" segment with English, then open a new
  "hadith" segment for the rest of the quotation.
- If there is no such sign and you cannot tell whether a sentence is quoted or
  retold, keep it "hadith".
- Every sentence of the passage is in exactly one segment, short clauses
  included. A "prose" segment always has English.
- The arabic field is the passage's own words, copied. Never add English to it.
- Do not use note to explain how you divided the passage.

BEFORE YOU ANSWER: THE GLOSSARY

- Where the glossary's rendering is (leave in Arabic), write the phrase in
  Arabic script inside your English sentence, every time it occurs, and never
  its English alone. Where its note gives a gloss, add it in parentheses the
  first time: Allah عز وجل (Mighty and Majestic) said.
- For every other glossary term, use the glossary's own rendering, not a
  synonym.`;

/** The stable, cacheable prefix: profile instructions followed by the glossary. */
export function renderSystem(request: TranslationRequest): string {
  const parts = [request.systemPrompt];

  if (request.glossary.length > 0) {
    const terms = request.glossary
      .map((entry) =>
        entry.note
          ? `${entry.arabic} = ${entry.english}  [${entry.note}]`
          : `${entry.arabic} = ${entry.english}`,
      )
      .join('\n');
    parts.push(
      `GLOSSARY\nRender these terms exactly as given wherever they appear:\n\n${terms}`,
    );
  } else {
    parts.push('GLOSSARY\n(empty — no fixed renderings have been set yet)');
  }

  return parts.join('\n\n');
}

const TYPE_LABELS: Record<BlockType, string> = {
  chapter_title: 'chapter heading',
  quran: 'Qurʾānic verse',
  hadith_matn: 'hadith text (matn)',
  takhrij: 'takhrīj (source attribution)',
  sharh: 'commentary',
  poetry: 'poetry',
  body: 'prose',
  footnote: 'footnote (the editor’s note)',
};

/**
 * The per-call content. Everything here varies, so none of it is cached.
 *
 * `numberedPieces` is the Gemini path's: the target as numbered pieces
 * (sourceUnits.ts `numberedUnits`), which its segments refer to by number
 * instead of writing the Arabic back. Without it the target is sent as the
 * plain text, as it always was, and Claude's request is unchanged.
 */
export function renderUser(request: TranslationRequest, numberedPieces?: string): string {
  const sections: string[] = [];

  if (request.contextBefore.trim()) {
    sections.push(
      '<context_before>\n' +
        'The passage that comes immediately before the target. Provided only so\n' +
        'you can resolve pronouns and follow the argument. DO NOT TRANSLATE IT.\n\n' +
        request.contextBefore +
        '\n</context_before>',
    );
  }

  const uniqueTypes = [...new Set(request.blockTypes.map((type) => TYPE_LABELS[type]))];
  const numbers = request.hadithNumbers?.filter(Boolean) ?? [];
  const verses = request.knownQuranRefs?.filter(Boolean) ?? [];

  sections.push(
    '<target>\n' +
      'This — and only this — is the text to translate.\n' +
      (uniqueTypes.length > 0 ? `The source marks it as: ${uniqueTypes.join(', ')}.\n` : '') +
      (numbers.length > 0
        ? `The source numbers this hadith ${numbers.join(', ')} in Riyāḍ aṣ-Ṣāliḥīn; ` +
          'use that in the reference field.\n'
        : '') +
      // Already matched against the muṣḥaf locally, so the model is told rather
      // than asked. It still emits the quran segment; it just does not have to
      // work out which verse it is, and cannot contradict a verified match.
      (verses.length > 0
        ? `The Qurʾānic verses quoted in this passage have already been identified ` +
          `as ${verses.join(', ')}. Use exactly these references and do not substitute your own.\n`
        : '') +
      (numberedPieces !== undefined
        ? 'It is given as numbered pieces. For each segment, give the numbers of the first and\n' +
          'last piece it covers as from and to, in order, every piece in exactly one segment.\n' +
          'Do not write the Arabic back: the application already has it.\n\n' +
          numberedPieces
        : '\n' + request.targetText) +
      '\n</target>',
  );

  if (request.contextAfter.trim()) {
    sections.push(
      '<context_after>\n' +
        'The passage that follows the target. Provided only for continuity.\n' +
        'DO NOT TRANSLATE IT.\n\n' +
        request.contextAfter +
        '\n</context_after>',
    );
  }

  sections.push(
    'Translate the <target> passage according to your instructions.\n' +
      'Respond with the JSON array only.',
  );

  return sections.join('\n\n');
}

/** What the glossary costs, so its weight is visible rather than invisible. */
export function glossaryTokenEstimate(glossary: GlossaryEntry[]): number {
  return estimateTokens(
    renderSystem({
      systemPrompt: '',
      glossary,
      targetText: '',
      contextBefore: '',
      contextAfter: '',
      blockTypes: [],
      model: '',
    }),
  );
}

/**
 * Cache key for a translation.
 *
 * providerId and model are part of the key. Without them, translating a
 * passage on Gemini and then switching to Sonnet would silently serve the
 * Gemini card — and since the entire point of the two tiers is that their
 * output differs, that would be actively misleading.
 */
export function cacheKeyFor(input: {
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  profileId: string;
  profileVersion: number;
  glossaryHash: string;
  providerId: ProviderId;
  model: string;
}): string {
  return sha256(
    [
      input.startBlockId,
      input.startOffset,
      input.endBlockId,
      input.endOffset,
      input.profileId,
      input.profileVersion,
      input.glossaryHash,
      input.providerId,
      input.model,
    ].join('|'),
  );
}
