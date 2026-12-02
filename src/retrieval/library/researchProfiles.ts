import type { LibrarySourceId, ResearchProfile } from '../../types';

// The research profiles Settings starts with. The owner named the four
// (2026-12-01): "Same author first", "Ḥadīth commentary", "Language",
// "Ḥanafī fiqh". Each is editable; these are only the defaults a fresh
// install, or settings saved before profiles existed, are given.
//
// The filters are the ones the source spike found working: Shamela's
// category ids (`category_ids` on shamela_find, a priority; 14 returned only
// Ḥanafī books), and an author scope (`author_names` on shamela_find_scoped,
// which the spike did not exercise: DECISIONS, "Explain via library
// sources"). Category ids are Shamela's own (retrieval/library/categories.ts),
// and turath.io's are the same numbers (spike: 9260 is 7 on both; `cat=14`
// returned only Ḥanafī books), a strict filter there.
//
// Every seed lists your books, turath.io, then Shamela: the order the spike
// recommended and the owner chose ("Add turath to Explain", 2026-12-01).
// turath answers first online, and Shamela takes over when turath fails, is
// rate-limited, or finds nothing for a phrase the selection quotes. A
// profile marked `descriptive` asks Shamela first (research.ts). Profiles
// already saved keep their own source lists: turath is offered there as
// "(not used)" until it is ticked.

/** Every source a Sources search can consult, in the order a new profile lists them. */
export const LIBRARY_SOURCE_IDS: readonly LibrarySourceId[] = ['own-books', 'turath', 'shamela-mcp'];

export const LIBRARY_SOURCE_LABELS: Readonly<Record<LibrarySourceId, string>> = {
  'own-books': 'Your books',
  turath: 'turath.io (online)',
  'shamela-mcp': 'Shamela (online)',
};

export const SEEDED_RESEARCH_PROFILES: readonly ResearchProfile[] = [
  {
    id: 'research-same-author',
    name: 'Same author first',
    sources: ['own-books', 'turath', 'shamela-mcp'],
    categoryIds: [],
    sameAuthor: true,
    includeDictionaries: false,
    focus:
      'How the author of the selected book uses and explains this phrase elsewhere in his own works; then how other scholars use it.',
    output:
      'Begin with what the author himself says, then what other scholars add if the passages show it, then where the concept stops.',
  },
  {
    id: 'research-hadith-commentary',
    name: 'Ḥadīth commentary',
    sources: ['own-books', 'turath', 'shamela-mcp'],
    categoryIds: [7], // شروح الحديث
    sameAuthor: false,
    includeDictionaries: false,
    focus:
      'How the commentators on the ḥadīth explain this phrase: its meaning, what they draw from it, and where they differ.',
    output:
      'The meaning as the commentators give it, then the points they draw from it, then any difference between them, each attributed to the commentator who holds it.',
  },
  {
    id: 'research-language',
    name: 'Language',
    sources: ['own-books', 'turath', 'shamela-mcp'],
    categoryIds: [29, 30, 31], // كتب اللغة، الغريب والمعاجم، النحو والصرف
    sameAuthor: false,
    includeDictionaries: true,
    focus: 'The root and lexical meaning of the key word, and its grammar or idiom, as the lexicographers and grammarians give them.',
    output: 'The root and its lexical meaning first, then the sense the word has in this passage, then grammar or idiom where the sources give it.',
  },
  {
    id: 'research-hanafi-fiqh',
    name: 'Ḥanafī fiqh',
    sources: ['own-books', 'turath', 'shamela-mcp'],
    categoryIds: [14], // الفقه الحنفي
    // A ruling, its evidence and the madhhab's terms are asked about from
    // several angles in words the books need not share: Shamela's ranked,
    // multi-phrase search leads, and turath takes over if it fails.
    descriptive: true,
    sameAuthor: false,
    includeDictionaries: false,
    focus: 'The Ḥanafī position: the ruling, the evidence the Ḥanafī jurists give for it, and the terms they use.',
    output:
      'The Ḥanafī ruling as the jurists state it, then their evidence, then any difference inside the madhhab. Give no other madhhab’s position; say so plainly if the passages do not settle the ruling.',
  },
];

export const DEFAULT_RESEARCH_PROFILE_ID = SEEDED_RESEARCH_PROFILES[0].id;

/**
 * The profile a Sources card searches with (and its explanation reads the
 * focus and answer shape of): the active one, else the first saved, else the
 * first seed. Never undefined, so a deleted active profile cannot stop it.
 */
export function activeResearchProfile(profiles: readonly ResearchProfile[] | undefined, activeId: string | undefined): ResearchProfile {
  const list = profiles && profiles.length > 0 ? profiles : SEEDED_RESEARCH_PROFILES;
  return list.find((profile) => profile.id === activeId) ?? list[0];
}
