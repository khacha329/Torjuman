// How a book is structured and how the card panel is shown.
// Re-exported by index.ts: outside types/, import them from `types`.

export type StructureProfile = 'generic' | 'hadith-commentary';

/**
 * The three card-panel scopes. Persisted in AppSettings, so it lives here
 * rather than in the panel that renders it; the scoping functions themselves
 * are in ui/reader/cardLayout.ts.
 */
export type PanelScope = 'visible' | 'section' | 'all';

/**
 * Where the card panel goes. 'auto' decides by whether the text and the panel
 * both fit side by side (src/ui/useLayoutMode.ts); the other two force it.
 * Persisted per device, like `panelCollapsed`.
 */
export type PanelPosition = 'auto' | 'beside' | 'sheet';

/**
 * The actions offered on a selection, in the order the selection rail shows
 * them. A type of their own, apart from the rail that presents them, so that
 * another presenter (a native menu in a Capacitor build, say) can take the
 * same type from `types`, which `platform` may import, without reaching into
 * `ui/reader` (docs/plans/selection.md, Design §3). Grow joins it with the
 * action itself, in step P7.
 */
export type SelectionActionId =
  | 'translate'
  | 'sources'
  | 'biography'
  | 'term'
  | 'meaning'
  | 'dictionary'
  | 'markRead'
  | 'markSkip'
  | 'clearMarks';

/**
 * One action as offered for the selection now.
 *
 * - `group`: the actions fall in four groups, and a presenter separates them
 *   (the rail draws a divider before every group but the first, 'phrase').
 * - `state`: 'ready' to run; 'busy' while it cannot run yet (Translate,
 *   while any translation is under way: a retranslate or a batch counts
 *   too); 'unavailable' when what it needs is missing (no biographical work
 *   or dictionary imported, a meaning not cached and no way to ask). Both of
 *   the last two are shown disabled.
 */
export interface SelectionAction {
  id: SelectionActionId;
  group: 'phrase' | 'name' | 'word' | 'marks';
  state: 'ready' | 'busy' | 'unavailable';
}
