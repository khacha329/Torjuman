import type { SelectionAction } from '../../types';
import type { TermLevel } from '../../qul/terms';
import type { SelectionPeek } from './selection';

// Which actions the selection rail offers, decided apart from the rail
// (docs/plans/selection.md, Design §3 and step P4b). The conditions and their
// comments moved here verbatim from SelectionRail.tsx, where they sat around
// the buttons; the rail now renders the list it is given and calls `run`.
// Pure: it reads only its arguments, so the rules can be checked without a
// DOM, and a second presenter would offer exactly what the rail offers.

/** What the offer depends on besides the selection itself. */
export interface SelectionActionContext {
  /** True inside a shared view (app/readOnly.ts). */
  readOnly: boolean;
  /** A translation is under way. */
  busy: boolean;
  dictionaryAvailable: boolean;
  meaningAvailable: boolean;
  /** Whether any biographical work is imported and indexed. */
  biographyAvailable: boolean;
  /**
   * What the imported glossary has for the selection (useTerms.ts): a clear
   * term, which has a button of its own, or only an everyday word that is also
   * a term, which is found under the dictionary. Null in a shared view.
   */
  term: TermLevel | null;
}

/** The actions offered for a selection, in the rail's order. */
export function actionsFor(
  peek: Pick<SelectionPeek, 'singleWord' | 'shortSelection'>,
  context: SelectionActionContext,
): SelectionAction[] {
  const { singleWord, shortSelection } = peek;
  const { readOnly, busy, dictionaryAvailable, meaningAvailable, biographyAvailable, term } = context;
  const actions: SelectionAction[] = [];

  // Translate spends somebody's money on somebody's key, and Sources
  // makes a card whose Explain does. In a shared view there is neither
  // key nor a card list to add to, so they are absent rather than
  // disabled — see app/readOnly.ts.
  if (!readOnly) {
    actions.push({ id: 'translate', group: 'phrase', state: busy ? 'busy' : 'ready' });
    // A Sources card for the selection: a search box, prefilled, searched
    // only when confirmed. Free: it asks no model. Explain is a button on
    // the card it makes.
    actions.push({ id: 'sources', group: 'phrase', state: 'ready' });
  }

  // Biography sits between the phrase actions and the word actions
  // because a name is neither: one to five words, which is shorter than a
  // phrase worth translating and longer than a word worth glossing.
  //
  // Deliberately NOT a pre-marked tint on every name in the text. A
  // six-volume commentary names hundreds of people, and tinting them all
  // would bury the marks, entities and translated ranges already
  // competing for the same visual channels. On demand costs nothing when
  // unused.
  //
  // Only for a selection short enough to be a name — roughly one to five
  // words. Longer than that is a phrase, and offering to look it up in a
  // biographical dictionary would be an affordance that never succeeds.
  if (shortSelection) {
    actions.push({
      id: 'biography',
      group: 'name',
      state: biographyAvailable ? 'ready' : 'unavailable',
    });
  }

  // Absent when there is nothing to show, not greyed out: most words are no
  // technical term, and the reader cannot make one of them.
  if (term === 'clear') actions.push({ id: 'term', group: 'word', state: 'ready' });

  // The word actions, for a selection of exactly one word.
  if (singleWord) {
    // Meaning is a model call; Dictionary is a lookup in a book the
    // visitor may have imported themselves, and stays.
    if (!readOnly) {
      actions.push({
        id: 'meaning',
        group: 'word',
        state: meaningAvailable ? 'ready' : 'unavailable',
      });
    }
  }
  // The dictionary looks up one word. An everyday word that is also a term has
  // its card folded in the same sheet, so the sheet is offered for that alone
  // too: with no dictionary imported, and for a phrase.
  if (singleWord || term === 'everyday') {
    actions.push({
      id: 'dictionary',
      group: 'word',
      state: (singleWord && dictionaryAvailable) || term ? 'ready' : 'unavailable',
    });
  }

  // The author's marks are shown in a shared view but cannot be changed:
  // they are the preparation being handed over, not a shared workspace.
  if (!readOnly) {
    actions.push({ id: 'markRead', group: 'marks', state: 'ready' });
    actions.push({ id: 'markSkip', group: 'marks', state: 'ready' });
    actions.push({ id: 'clearMarks', group: 'marks', state: 'ready' });
  }

  return actions;
}
