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
// sources"). Category ids are Shamela's own (retrieval/library/categories.ts).

/** Every source Explain can consult, in the order a new profile lists them. */
export const LIBRARY_SOURCE_IDS: readonly LibrarySourceId[] = ['own-books', 'shamela-mcp'];

export const LIBRARY_SOURCE_LABELS: Readonly<Record<LibrarySourceId, string>> = {
  'own-books': 'Your books',
  'shamela-mcp': 'Shamela (online)',
};

export const SEEDED_RESEARCH_PROFILES: readonly ResearchProfile[] = [
  {
    id: 'research-same-author',
    name: 'Same author first',
    sources: ['own-books', 'shamela-mcp'],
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
    sources: ['own-books', 'shamela-mcp'],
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
    sources: ['own-books', 'shamela-mcp'],
    categoryIds: [29, 30, 31], // كتب اللغة، الغريب والمعاجم، النحو والصرف
    sameAuthor: false,
    includeDictionaries: true,
    focus: 'The root and lexical meaning of the key word, and its grammar or idiom, as the lexicographers and grammarians give them.',
    output: 'The root and its lexical meaning first, then the sense the word has in this passage, then grammar or idiom where the sources give it.',
  },
  {
    id: 'research-hanafi-fiqh',
    name: 'Ḥanafī fiqh',
    sources: ['own-books', 'shamela-mcp'],
    categoryIds: [14], // الفقه الحنفي
    sameAuthor: false,
    includeDictionaries: false,
    focus: 'The Ḥanafī position: the ruling, the evidence the Ḥanafī jurists give for it, and the terms they use.',
    output:
      'The Ḥanafī ruling as the jurists state it, then their evidence, then any difference inside the madhhab. Give no other madhhab’s position; say so plainly if the passages do not settle the ruling.',
  },
];

export const DEFAULT_RESEARCH_PROFILE_ID = SEEDED_RESEARCH_PROFILES[0].id;

/**
 * The profile Explain runs with: the active one, else the first saved, else
 * the first seed. Never undefined, so a deleted active profile cannot stop
 * Explain.
 */
export function activeResearchProfile(profiles: readonly ResearchProfile[] | undefined, activeId: string | undefined): ResearchProfile {
  const list = profiles && profiles.length > 0 ? profiles : SEEDED_RESEARCH_PROFILES;
  return list.find((profile) => profile.id === activeId) ?? list[0];
}
