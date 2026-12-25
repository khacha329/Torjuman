# Link a matn to its sharh in the reader

Status: approved by the owner on 2026-12-24, with the two decisions at the end
Base commit: 29e80e2 (main after PR #74)   Branch: claude/matn-sharh

The owner reads only the matn. In Reading mode a tap still translates, and also
offers the sharh of that paragraph. Opening a note goes to that exact place in
the sharh, and Back returns to the tapped paragraph.

**Result: the unchanged matcher met all three marks on a second, unseen pair**
(pair 2 below). The first pair had missed one of its two marks, 88.1% against 90%.

## Pair 1: matn 11126, sharh 11257 (2026-12-24)

Turath's files through the app's own importer and fold (`matnFold`); scripts, books
and lists are in `local-data/matn-sharh/` (gitignored). The 177 notes were counted
by hand, apart from the matcher and before its first run.

| | First run | After the rules below |
| --- | --- | --- |
| Notes in the hand count | 177 | 177 |
| Never detected | 0 | 0 |
| Confident and right | 150 | **156 (88.1%)** |
| Confident and wrong | 10 | **0** |
| Not sure: first suggestion right / wrong / only a range | 3 / 0 / 14 | 9 / 2 / 10 |

- **The second column is optimistic:** its rules were written after seeing the
  first run's errors on this same pair. Pair 2 is the test of them.
- **The right matn paragraph** is known for 172 of 177 notes (97.2%).
- **The 21 unsure notes:** mostly notes with no usable marker in the printed matn.
- **Hand check of 30:** 28 confident, all right; 2 unsure, with the right place
  inside what is offered. The owner checked ten of them: all fine.
- **Hard pages:** 36, 41, 71, 75, 181 confident and right; 18 right but unsure;
  180 one right, two unsure. **«والدليل»:** all 28 places on the right sharh page.
- **Matn paragraphs (70):** 57 with a confident note, 1 with only an unsure one, 10
  printed with no marker inside, 2 (title and author) not found.
- **Note length:** 129 of 177 end on their own page; the longest runs about 14.

## Pair 2: matn 30850, sharh 9923 (2026-12-24, one run, nothing fixed)

Same method. The matcher was frozen (checksum), and the owner set the marks and
the 136 notes were counted by hand, all before the run.

| | Mark | First run |
| --- | --- | --- |
| Confident matches wrong in the hand check of 30 | at most 1 | **0** (all 30 confident) |
| Right matn paragraph known | 95% | **97.8%** (133 of 136) |
| Matched with confidence | 85% | **97.8%** (133: 131 right, 2 wrong) |

- **Never detected:** 0. **Not sure:** 3, one with a wrong first suggestion in the
  right paragraph, two with only a range.
- **The two confident errors** are outside the 30, both from misprinted markers.
  Page 69's marker sits three paragraphs before the words its note explains. Page
  90 prints (1) three times, and the first was taken for the second.
- **The second sharh** (pages 100–140): no note, marker or word from it was used.
- **Matn paragraphs (137):** 57 have a confident note, 28 are printed without one,
  52 are not found. Of the 52, 43 are the matn editor's chapter headings, 1 is a
  stray citation, and 8 (pages 27–29) are a passage this sharh does not print.
- **Limits of this test:** the same commentator and page layout as pair 1, and the
  count was made by Claude, who also wrote the matcher.
- **Speed on the PC:** 0.7 s for pair 1, 2.2 s for pair 2. Not measured on the tablet.

## How the matching works

1. **Put the sharh's pages in printed order.** Pair 1's pages 47–59 are out of place
   in the file; unsorted, only 138 notes are confident and right.
2. **Separate printed matn from notes** by the divider and the paragraphs that open
   with (n). Citation lists are not notes.
3. **Align once,** word by word: all the printed matn against the whole matn.
4. **Pair notes with markers in order, within one printed page,** because the
   numbering restarts there.
5. **Confident** needs the same number and aligned words around the marker, or a
   note that opens by quoting the matn. Everything else is "Not sure".

**Size limit:** the table is matn × printed matn: 6.5 million cells for pair 1, 27.8
million for pair 2. Above 100 million the app matches nothing and says "These books
are too long to match in this version", never a silent failure.

**Sharh 11250** (al-Wāsiṭiyya, 835 pages) fits, by an estimate from file sizes and
nine sampled pages: 50–65 million cells, counting only the matn it quotes. **But its
layout is different:** those pages have no divider and no numbered notes; the matn is
quoted inside the commentary's sentences. Version 1 should find no notes there, and
must say "This sharh's layout is not supported yet". Supporting it is separate work.

## Decisions (the owner, 2026-12-24)

- **Linking:** by hand, once; the app only suggests sharhs by title. Afterwards
  it shows the match count, a warning when low, and the unmatched paragraphs.
  This lives on a "Sharh" page in the matn's Library menu. Both books must be
  fully imported.
- **Tap:** the whole paragraph. Under the translation, one closed line, "Sharh ·
  12 notes"; a single note shows its preview directly. It needs no network, no
  key and no finished translation.
- **Preview:** the matn words, about two lines of the note in Arabic, and its
  length when it runs over a page. No English.
- **Opening:** the real sharh, at the note's first line, briefly highlighted; at
  the printed matn words if the note cannot be placed. That visit is in Reading
  mode without changing the saved mode. Nothing is translated until a tap.
- **Going back:** "Back to matn" and Android Back both return to the tapped
  paragraph with its translation open, however many notes were stepped through
  (next and previous replace the history entry). The sharh's saved place does
  not move until the owner scrolls.
- **A note** runs until the next one, with no page limit. The sharh's text stays
  as printed; only previews skip dotted lines and repeats.
- **Four cases:** matched; "Not sure" with up to 3 places and "None of these",
  changeable later; "No note of its own · see the next note", which opens that note;
  "Not found in the sharh".
- **One sharh per matn.** Replacing it keeps the first one's choices.
- **When a book or the matcher changes,** the matches are rebuilt. A choice stays
  if its matn words and note are unchanged; otherwise it is unsure again.

**Left out of version 1:** the Sharh button on the selection rail; Study mode
and shared chapters; several sharhs at once; tuning for other page layouts;
automatic linking; English previews and bulk translation; going from any place
in the sharh to its matn; any change to `findSharh`'s cards.

## Storage

- A new store, `matnSharhLinks`: one row per pair, keyed by both Shamela ids,
  with the active flag, matches, choices and matcher version. Like
  `bookPlacements` it is not per-book, so deleting or replacing a book keeps it.
- **Database version 14 → 15.** On 2026-12-24 every local and remote branch is at
  14, and so are the three open PRs (59, 62, 68) and the uncommitted work in the
  other worktrees. Whichever branch bumps first takes 15: check again before PR 4.
- **An older work backup must still restore.** By reading: `isWorkBundle` asks
  only for cards and marks, and `importWork` skips a list the file lacks. PR 4
  proves it with a version 14 backup in check D; existing links must survive.
- A whole-tablet transfer needs both tablets on the same app version.

## PRs, in order

| # | PR | Alone it is | Checks |
| --- | --- | --- | --- |
| 1 | Open a book at a block (reference-works step 9a): `router.ts`, `App.tsx`, `ReaderScreen.tsx`, `useReaderNavigation.ts`, `useReadingPosition.ts` | usable by the reference works | typecheck, build, reader, selection |
| 2 | The contents drawer scrolls to the current heading: `TocDrawer.tsx` | usable in every book | build, markup, reader |
| 3 | The matcher as a pure module, `retrieval/matnSharh.ts`, plus an owner's-PC measure script | harmless, nothing calls it | `verify` (owner's PC) with invented pages, layers |
| 4 | The store, its backup and version 15 (skill `new-store`; Opus review) | harmless, stays empty | storage |
| 5 | The Library's "Sharh" page: link, replace, unlink, count, unmatched list | usable: unmatched paragraphs open in the matn | library, markup |
| 6 | Reading mode: the closed line, the list, previews, opening a note, Back | the feature itself | reader, selection, translate |
| 6b | "Back to matn" in the sharh, moved forward from PR 8 (the owner, 2026-12-25) | usable | reader, markup |
| 7 | "Not sure" choices, "None of these", changing a choice | usable | storage, reader |
| 7b | What a tap shows: Both, Translation or Sharh, chosen in Reading mode (the owner, 2026-12-25) | usable | sharh, reader, selection, translate, `verify` |
| 8 | In the sharh: next / previous note, Reading mode for the visit | usable | reader, selection |

PR 1 as built: a block the book lacks opens the saved position; once the reader's own
place is saved the block leaves the address, so a reload or a return from Settings
stays there. It also changed `blockLayout.ts`: a jump to the top of the screen is
checked a second time, as centred ones were, since a fresh load landed 55 px low.

PR 4 as built: a choice is held to its whole matn paragraph and its whole note, as
words. One that lapses is kept, marked, and shown as "Not sure"; it stands again if its
words come back. A restore joins a backup's links to the tablet's: of a pair in both, the
row changed later, with the choices of both. Left for PR 5: what identifies a book's text
in `matchedFrom`, and naming the links in the backup's count (`describeWorkBundle`).
For PR 7: "None of these" on a note that has only a range must name the range's ends as
offered, or no matn word holds it; and a choice taken back must be stored as an answer,
or an older backup brings it in again. A choice is found by block id: a line added to a
page moves the ids after it, and the choices there are asked again.

PR 5 as built: the matcher blocked the tablet for 0.65 s on pair 2, so the owner chose a
worker (2026-12-24). A book's text is identified by a hash of all the matcher reads of
it. The matches are checked when the Sharh page opens, so PR 6 must call `refreshLink`
before the reader shows any. "Not found" lists the paragraphs that are `absent`; those
printed with no note of their own, and those only unsure notes may be about, are counted
and not listed. A sharḥ that cannot be matched is not linked, and says why.

PR 6 as built: the matches are checked once each time the matn is opened in Reading mode,
and an open paragraph says so meanwhile. The way back is kept in the history entry's own
state (`returnPlace.ts`), so only Back uses it, once. Back asks for no translation: it shows
what is stored, or awaits the request still out. An unsure note with only a range stands
under every paragraph of it. "At the printed matn words if the note cannot be placed" has no
case: every note the matcher returns has its own block. The visit opens in the sharḥ's own
saved mode until PR 8. The scroll risk below: in desktop Chromium, Back between two entries
of one open book lands right, because the address names the block and the reader jumps to it. So it does
on the tablet, in Chrome and DuckDuckGo. Chrome's Back passes over an entry that a script
added with no touch: PR 8's steps must come from taps.

PR 6b as built: on the tablet the owner opened a note and did not see how to return, so
the button came before PR 7. It is the browser's own Back, so it cannot differ from
Android's. The sharḥ's history entry says it was opened from a note, and still says so
after a reload or a scroll there; opened from the Library, there is no button. It stands in
the Library button's place, because with both the header took a second line in portrait.
PR 8's steps must replace the entry and keep its state (`replaceRoute` does).

PR 7 as built: a note that is not sure asks its question in place, in the reader and on the
Library's Sharh page, which also lists the notes settled: one set aside with "None of
these" stands under no paragraph, so only there can it be changed later. In the reader,
an answer that takes the note away says so, with Undo. The question shows the note (700
letters) and each place with the matn either side of it. The places are ends of clauses
between the certain notes on either side, the matcher's own guess first (`matnPlaces.ts`).
Measured on both pairs, for the 39 unsure notes: the right paragraph is offered for all
39, the exact place for 30, and one within six words of it for 34. For the 12 with only
a range, the exact place for 6. The rule was written and measured on the same books.
An answer taken back is stored as `open`: an app older than this cannot read that row.

PR 7b as built: the choice opens from Reading, tapped again, because the header has no
room for a button in portrait. It is there only in a matn with a sharh. Sharh alone sends
nothing to Gemini, and a heading or footnote, which has no notes, says so and does not open. The
students' page can use the same choice (`tapShows.ts` holds no key and no store).

PRs 5–8 carry screenshots at 960×600 and 600×960. The owner checks 1, 2, 6 and 8
on the tablet, with Android Back in Chrome and in DuckDuckGo. Each PR updates
STATUS, and ARCHITECTURE where a flow changes.

## Risks

- PRs 6 and 8: Android Back to an entry of the same open book relies on the browser's own
  scroll restoration, which PR 1 does not check. Test it before relying on it.
- Two pairs, one layout, one source: books crawled from shamela.ws may split
  paragraphs differently and were not measured.

## Decisions added at approval (the owner, 2026-12-24)

- **PR 3:** a note is "Not sure" when its page prints the same number twice. Measure
  both pairs before and after. Keep the rule only if both stay at 85% or more
  matched with confidence, with no new wrong matches.
- **The matn's chapter headings** show no sharh line at all, and do not count as
  unmatched paragraphs.
