# Reading mode rename, and vowelling on cards

The owner's request of 2026-12-02 (verbatim points in "Goal"), built on
branch `claude/reading-vowels` from main at 0b8995f. Lecture mode itself is
`docs/plans/lecture-mode.md`; this plan changes its name and carries its
machine vowelling over to translation cards.

## Goal

1. **Rename Lecture mode to Reading mode** everywhere the user sees it: the
   Study / Reading switch, Settings, the Quick tab's wording, the README.
   Code identifiers may be renamed too, but each book's saved mode must
   survive: a book saved as "lecture" opens in Reading mode. A V check.
2. **Vowelling on cards** (Study mode), behind the same Experimental features
   switch. A "Vowels" control on a translation card shows the card's Arabic
   with harakāt, as a layer; `Block.text` and the card's stored Arabic are
   never changed. Per segment, from the best source:
   - verse: the muṣḥaf's vowelled text from the app's own Qurʾān data, for
     exactly the words the card quotes, labelled "muṣḥaf";
   - ḥadīth: the matched source's Arabic (hadith-json, sunnah.com, or the
     sunnah.com dump once imported), only if its letters with harakāt
     stripped are identical to the card's matn, labelled by its source;
     otherwise unvowelled and never sent to the model;
   - prose: Gemini Flash-Lite through the same code as Reading mode's
     machine vowelling, accepted only when its letters are the card's own and
     only harakāt were added, labelled "machine vowelling".
   Stored with the card (fetched once), in the work backup, shown in shared
   views; a visitor sees stored vowelling and no control to request it. No
   new store if the card can hold it.
3. **Keep as card carries the vowelling** (the owner's addition): a quick
   translation with accepted machine vowelling, kept as a card, gives the card
   that vowelling with its labels, shown with no new request.
4. **"Show vowelling (harakāt)"** in Settings → Reading, on by default. Off:
   cards and Reading mode show plain text, stored vowelling stays stored,
   nothing is requested. Experimental features still decides whether new
   machine vowelling may be requested.

Checks: T, B and V green; V sections for the rename and the carry-over, each
source (verse, matched ḥadīth, mismatched ḥadīth left plain, prose accepted,
prose rejected), stored vowelling through a backup round trip and a shared
view, Keep as card copying the vowelling, and the display switch hiding it
without losing it; Q recorded for one prose vowelling request. Merge when
green, no tag; FOUND_ISSUES numbered at merge time.

## Design

### D1. The rename

User-visible text says Reading mode everywhere. Identifiers follow: the mode
value is `'reading'`, the flag `inReadingMode`, `lectureTap.ts` becomes
`readingTap.ts`, the CSS class `.reader-reading-mode`, the U captures
`reader-reading-mode*`, the P groups "Reading mode, …" and their scenario ids
`reading-*`. The plan file `lecture-mode.md`, and the DECISIONS and
FOUND_ISSUES entries written before today, keep the old name: they are a
record of what was decided then.

**The saved mode.** A book's entry `shamela-reader.reading-mode.<bookId>` is
written `reading` from now on and read as Reading mode when it is `reading`
or `lecture`, so a book saved before the rename opens as it was left. The old
value is not rewritten on read: the next switch writes the new one, and an
entry nobody touches keeps working.

### D2. Where a card's vowelling lives

On the card: `TranslationCard.vowelling?: SegmentVowelling[]`, one entry per
vowelled segment — its index, the segment's Arabic it was made for, the
vowelled text, its source (`mushaf`, `hadith-json`, `sunnah.com`, `machine`),
the reference or model behind it, and when. No new store and no index, so no
DB version change: the cards store holds any field, the work backup and the
whole-tablet transfer copy cards whole, and a shared chapter's bundle keeps
every field but the cost ones (`withoutTelemetry`).

An entry is shown only while its segment's Arabic is still exactly the one it
was made for. A retranslation makes a new card, so its vowelling starts
empty.

Only accepted vowelling is stored. A segment left plain (a verse not found as
quoted, a ḥadīth whose source does not match, prose the check refused) keeps
its reason in memory for the session, as Reading mode's discarded vowelling
does (lecture-mode D12): local sources cost nothing to ask again, and a
refused machine vowelling is asked again after a reload, not on every press.

### D3. Verse: the muṣḥaf's words

`QuranIndex.vowelledQuote(quoted, reference)` folds the segment's Arabic
(after trimming brackets and punctuation at either end) and finds it in the
bundled muṣḥaf's folded corpus: inside the segment's reference when it has
one, otherwise only when it occurs once. The matched span is mapped back onto
the muṣḥaf's words. A span that starts or ends inside a muṣḥaf word (a book
leaving off «وَ») is cut to the part of that word it covers; when the cut
cannot be found, nothing is shown rather than a word the card does not quote.
The text shown is the muṣḥaf's (Uthmānī script, its own spelling), labelled
"muṣḥaf" with the reference. The letters are not compared with the card's:
the two orthographies differ by design (quranFold's header), and the
match itself is the proof.

### D4. Ḥadīth: the matched source's Arabic

The source is found again from what the card stores:

- a segment from sunnah.com: the cached record for its reference (no
  request; the record was cached when the card was made);
- a segment from hadith-json, whole or a part with a reference: the imported
  entry `findLocalHadith` confirms against the segment's text, near the
  reference.

Then the letter check: the card's matn, its Arabic letters only (no spaces,
punctuation, digits or tatweel), must be one contiguous run of the source's
letters, each the same letter. If it is, the source's harakāt are laid on the
card's own letters (`transferHarakat` in lib/arabic.ts), so the text shown is
the card's words, spacing and punctuation with the source's vowels, and a
haraka the card already has must be the source's too. If not, the segment is
plain with the reason. A ḥadīth is never sent to the model.

There is no sunnah.com dump import in the app yet. When one lands it is one
more source in `hadithVowelSource`, tried after hadith-json.

### D5. Prose: machine vowelling

Every segment that is not a verse or a ḥadīth (prose and poetry). The
scripture inside it is cut out first with Reading mode's code: the reader's
verse and ḥadīth entities and the book's `quran`/`quote` spans over the
card's blocks, found in the segment by their text (`tashkilPieces`). One
`requestTashkil` per press, all the card's prose pieces in one list, through
the same Gemini call, model and prompt as Reading mode. Each segment is
assembled and checked on its own (`checkTashkil`); a segment the check
refuses is plain with the reason, and the others are kept. (Reading mode's
paragraph is all or nothing, lecture-mode D12; a card's segments are
independent texts, so a bad one does not cost the good ones.)

Nothing is sent before the book's entities have loaded, without a Gemini
key, or offline. The request counts in the session line, as a vowelling does
in Reading mode.

### D6. The control

A "Vowels" button in the card's footer, where Show vowelling is on, the
card is complete and not in a shared view, and either new vowelling may be
asked for (Experimental features and Machine vowelling both on) or the card
already has some stored (then the button only shows or hides it). Pressed, it shows the vowelled layer and fills
what is missing (verse and ḥadīth locally, prose in one request); pressed
again, it hides the layer. Shown or hidden is per card, in memory; a card
that has stored vowelling opens with it shown. Each vowelled segment carries
its label under the Arabic; a segment left plain says why.

In a shared view a card shows its stored vowelling (while the visitor's Show
vowelling is on, as it is by default) and has no button.

### D7. Keep as card

`cardFromQuick` takes the quick row's accepted machine vowelling (a whole
paragraph, letters equal to the block's) and lays it on each of the new
card's prose segments with the same `transferHarakat`, labelled "machine
vowelling" with the row's model. Verses and ḥadīth in Reading mode are left
as printed and so carry nothing to copy; on the card they are vowelled from
their sources, which cost no request, the first time Vowels is pressed.

### D8. Show vowelling (harakāt)

`AppSettings.showVowelling`, default on, in Settings → Reading beside the
other reading settings, not behind Experimental features (it hides stored
text, which exists only if the feature was used). Off: Reading mode's
inline view and every card show plain text, the Vowels button is gone, and
nothing is requested anywhere. Nothing stored is touched.

## Steps

1. The rename, the saved-mode carry-over and its V check; U, P and R
   re-recorded for the new words and names.
2. The card vowelling, core and UI in one step (the UI is thin, and the
   core's checks need its callers to be worth anything end to end): types,
   `transferHarakat`, `QuranIndex.vowelledQuote`, the ḥadīth source, the
   prose request and the per-segment assembly (`translation/cardVowelling.ts`),
   the Vowels control and labels, the display switch, Keep as card carrying
   the vowelling, the shared view; V sections, the Q entry, a U capture, a P
   group.
3. README, DECISIONS, FOUND_ISSUES, CLAUDE.md map; full gates; merge.

Each step: T, B, L and the checks it can affect, then `torjuman-reviewer`.

## Risks

- Uthmānī script is shown for verses: it is the muṣḥaf's spelling, not the
  book's (ٱ, small marks, defective alifs). Labelled so.
- `findLocalHadith` searches near the reference; a ḥadīth identified by text
  far from its cited number is left plain (no new search is run for
  vowelling).
- The DB version does not change, so a tablet on the previous app version
  accepts a whole-tablet transfer from this one; its cards simply ignore the
  new field, and its reader reads a book saved as `reading` as Study.
