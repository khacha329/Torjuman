# Link a matn to a sharh that quotes it

Status: **approved by the owner on 2026-12-27**, who had answered the five questions
the same day, pass marks included, before anything was measured.
PR 1 is built and measured: `sharh-layouts-results.md`.
Base commit: 0bcc6a1   Builds on: `docs/plans/matn-sharh.md`

Goal: al-Wāsiṭiyya (matn 18098) linked to Ibn ʿUthaymīn's sharḥ (11250), as
11126/11257 and 30850/9923 already are. This sharḥ has no numbered notes: it
quotes a passage of the matn and then explains it.

## What the books show (2026-12-27)

Counted by script on turath's files, or read at about 15 places. No match was
measured. The scripts and books are in `local-data/sharh-layouts/` (gitignored).

- **The app today** does not refuse 11250. It returns 2 notes, neither certain, so
  the Library would link it. The older plan promised "not supported yet".
- **The signs change inside the book:**

| Part | How a passage usually opens |
| --- | --- |
| Start of volume 1 | "the author said" and a quote, then a line that says only "sharḥ" (71 such lines, none in the last fifth) |
| The verses | "the first verse", "the second verse", and the verse in ﴿﴾ (93) |
| Volume 2 | a star, "his words", and a quote (about 310), with a `* * *` line between passages (153) |

- **A star alone is no sign:** 441 starred paragraphs have no quote at their start.
- **Two levels:** a passage is quoted whole, then again phrase by phrase.
- **Quotes that open a paragraph:** 1,940, about 12,700 words. 62 do not close in
  their own paragraph; some run on to the next page.
- **Some passages are not quoted:** a few stand as plain text or as a heading.
- **The matn repeats itself:** 12% of its three-word runs occur more than once, 5%
  of its five-word runs. A short quote alone cannot be placed.
- **Matn paragraphs** are long, up to 220 words, and break where the page does. One
  holds about 23 quoted verses or ḥadīth, others 14, 13 and 11.
- **Size:** aligning every opening quote takes about 69 million cells of the 100
  million allowed, and all quotes and verses about 117 million.
- **Harrās (22934)** was not opened for this plan. An earlier lookup of 1 to 3 places
  saw the matn in brackets, then a sign that opens the sharḥ. He is the unseen test.

## Decisions

### The owner's, 2026-12-27

- **Q1. One note is one passage,** up to the next passage. The phrases explained
  inside it show after one more tap, and each opens the sharḥ at its own place.
- **Q2. In a crowded paragraph** the note for the words tapped comes first, and the
  rest follow in the matn's order.
- **Q3. The owner approves a book once, in the app.** The Library's Sharh page shows
  10 of its matches. Until they are approved, its notes say "Not checked yet". One
  marked wrong turns all of that book's notes "Not sure".
- **Q5. If 11250 passes and 22934 fails,** the feature works for 11250 only. Every
  other sharḥ laid out this way says "This sharh's layout is not supported yet".

### Chosen by Claude, easy to change

- **One general rule, not a mark style per book.** The signs change inside 11250, so
  a style per book would really be several, and each new book would need its own.
- **A second reader beside the first.** `readNumberedNotes`, `matnAlign.ts` and their
  numbers stay as they are. The numbered reader runs first, and the new one only when
  it places almost nothing with certainty.
- **No word-by-word table for this layout.** Passages are looked up in an index of the
  matn's word runs, so the 100-million limit does not apply.
- **Sharing with students** refuses such a pair in this version.

## How it would work

1. **Find candidates.** A paragraph whose opening words are a quote, in any of the
   books' quote marks or brackets, alone or after a short lead-in. A quote left open
   is joined to the next paragraph or page.
2. **Find its words in the matn,** folded by `matnFold`, allowing for small
   differences between the two printings.
3. **Choose the best run in the matn's order** over the whole sharḥ. A quote that
   moves forward opens a new passage. One inside the current passage is a phrase of
   it. One that goes back is a mention, not a note.
4. **Certain** needs both a sign that opens a passage and a clear place in the order.

| Case | Result |
| --- | --- |
| Sign, and words that fit the order | certain |
| Words that fit the order, no sign | "Not sure" |
| Sign, but words that fit two places | "Not sure", with the places offered |
| Sign, but words not in the matn | not a note: it belongs to the passage above |
| A quote of one or two words | only ever a phrase |
| A verse or ḥadīth the matn does not have there | commentary |

5. **A passage over several matn paragraphs** stands under each of them.
6. **Too little found:** if fewer than half the matn's paragraphs get a certain note,
   the layout is "not supported yet". This also ends today's 2-note link.

## Pass marks (Q4: agreed by the owner on 2026-12-27, before any measuring)

Counted on passages, the same marks for both sharḥs.

| | Mark | Pair 2's result, for comparison |
| --- | --- | --- |
| Wrong but shown as certain, in a random hand check | at most 1 in 60 | 0 in 30 |
| Right matn paragraph, of the notes found | at least 95% | 97.8% |
| Matched with certainty, of the passages counted by hand | at least 80% | 97.8% |
| Pairs 11126/11257 and 30850/9923 | exactly the same notes as now | – |

Order of the test, once the plan is approved:
1. Count the passages of 11250 by hand, and freeze the count with a checksum.
2. Save the present results of the two older pairs, to compare note by note.
3. Build and tune on 11250 only.
4. Freeze the matcher. Count 22934 by hand without running it, then run it once.
   Nothing is fixed between that run and the report.

Limits to say with the result: Claude makes both counts and writes the matcher, and
the 11250 figure is optimistic because the rules are tuned on it.

## PRs, in order

| # | PR | Alone it is | Checks |
| --- | --- | --- | --- |
| 1 | The new reader, a pure module `retrieval/matnQuotes.ts`, and the measure script. **Stop here if 11250 misses a mark** | harmless, nothing calls it | typecheck, `verify` (owner's PC, invented pages), layers, `measure:matn-sharh` |
| 2 | Optional fields on a stored link: a note's first word, the passage a phrase belongs to, the owner's approval. Backup and restore carry them (Opus review) | harmless | storage |
| 3 | Reading mode: passages, phrases one tap deeper, the tapped words' note first, "Not checked yet" | harmless until PR 4 | sharh, reader, selection, `verify` |
| 4 | The Library's Sharh page: the 10 samples. It turns the new reader on and raises `MATCHER_VERSION` | the feature | sharh, library, share, markup |

- **No new store,** and optional fields in existing rows need no `DB_VERSION` bump.
- **Raising `MATCHER_VERSION`** rebuilds every link once. Choices stay, because their
  words do not change. A shared pair must be matched again before it is republished.
- PRs 3 and 4 carry screenshots at 960×600 and 600×960, and update STATUS and
  ARCHITECTURE.

**Only the tablet can show:** the time to match 835 pages (it runs in the existing
worker), whether a tap finds the right verse in Chrome and DuckDuckGo, and Android
Back from a phrase.

## Risks

- **An early mention of a later verse** could pull the order forward. The best run
  over the whole book should reject it; the hand count must include such places.
- **Passages printed without quote marks** are missed. The paragraph then says it has
  no note of its own, although the sharḥ does explain it.
  *Suggested by Claude, not yet decided by the owner:* for this layout say "No note
  found" instead. To settle before PR 3.
- **"Not sure" answers** stored only where a passage ends. Its start matters, since a
  passage stands under each paragraph it covers: PR 2 stores both for a place chosen. "None of these" keeps only the ends.
- **Two books, one matn:** passing both does not show that fiqh books will work.

## Left out

Fiqh books and their layouts; several sharḥs at once; Study mode; English previews;
sharing such a pair with students; any change to the numbered-notes matcher.
