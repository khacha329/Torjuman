# Masʾala cards: save a ruling while reading, be asked about it later

Status: approved by the owner on 2026-12-27. The owner's own decision is at the end (nothing
to type); the points listed after it were assumed by Claude and can still change.
Base commit: 0bcc6a1 (main after PR 117, v0.6.44)

The owner is learning Ḥanbalī fiqh from the beginning, first in *Manhaj al-Sālikīn* (12099).
While reading, they save a masʾala. Days later the app asks it, they answer in their head or
aloud, look at the book's words, and tap how it went. **Nothing is ever typed.**

**Done when**, on the tablet: a masʾala of three paragraphs is saved and reviewed without the
keyboard opening; it comes back the next day with the network off; "Open in the book" goes to its
paragraph and Back returns to the card; and the cards and their history survive a work backup
restored on another tablet.

## What the books look like (sample pages, not a count)

- **12099** numbers its masāʾil. On the pages read (printed 40–44), one is one to four
  paragraphs: the ruling, then usually a verse or ḥadīth in a paragraph of its own.
- Numbers restart inside a masʾala (the steps of wuḍūʾ), so a number does not safely say where
  a masʾala begins or ends.
- Conditions and exceptions mostly sit inside the ruling's own sentence.
- **832**, its sharḥ, quotes the matn after «م/», then gives evidence, often several ḥadīth.

## The starting idea, challenged

| Starting idea | Changed to | Why |
| --- | --- | --- |
| Four boxes: ruling, conditions, evidence, exceptions | A question, and the book's paragraphs, each marked **Ruling** or **Evidence** | Four boxes is a form to fill on a tablet, often empty. Conditions and exceptions stay in the ruling's words |
| Someone writes the ruling | Nobody does. The answer is the book's text, copied | A retyped or generated ruling can be wrong, and review would then teach the error |
| A Gemini draft of the card | Gemini words only the **question**; with no network or key, the book's heading stands in | A bad question costs a tap; a bad ruling is learnt. It also keeps the rule that scripture is never model-written |
| A ruling is "the madhhab" | Every answer carries its book and page | Al-Saʿdī gives the view he finds strongest, which is not always the school's official one |
| A new kind of card in the panel | A screen of its own, and a line under the saved paragraph | The panel is for reading one book; review crosses books |

## What the owner sees

**Saving, in Reading mode.** An open paragraph has a quiet "Save masʾala". It opens a sheet
with the tapped paragraph in it:

1. If the masʾala goes on, "Add next" (or "Add previous"). Each paragraph says Ruling or
   Evidence: one that is a verse or ḥadīth starts as Evidence, and a tap switches it.
2. **Save.** Two taps for a masʾala of one paragraph. There is no text box. The paragraph then
   says "Saved · asked tomorrow", which opens the card again.

It is offered whatever a tap shows (Both, Translation, Sharḥ), and with no network or key.

**Review.** The Library's top bar has "Review · 6" when cards are due. One card at a time:

1. The question, the book and the chapter. The owner answers aloud or in their head; there is
   nowhere to write an answer.
2. "Show answer": the ruling, as printed, with its book and page. A stored translation can be
   opened; nothing is requested.
3. "Show evidence", if there is any.
4. **Forgot**, **Partly** or **Knew it**. The next date shows on each button.

"Open in the book" is on every shown answer, and so is "Another question", for one that is
poor or gives the answer away. Editing the question by hand is in the card's menu, never asked. Leaving half-way loses nothing: each answer is
stored when it is given.

**All cards.** From Review: every card by book and chapter, to open, set aside or delete.

## When a card returns

- Steps of **1, 3, 7, 16, 35, 90 and 180 days**, then every 180. The first is the day after saving.
- *Knew it*: next step. *Partly*: the same step again. *Forgot*: back to one day, and asked
  once more at the end of that review; that second answer changes no date.
- Counted from the day it was really answered, so a week away does not punish.
- **At most 20 a day**, most overdue first. The rest wait, and the screen says how many.
- A day begins at 4:00 local time, so a review after midnight belongs to the evening before.
- The steps are a sensible start, not a measured optimum. Every answer is kept, so another
  method can later recompute the dates. No new dependency.

**What this costs:** a card always known is asked 6 times in its first 5 months. So 20 a day
carries about **3 new masāʾil a day**; more than that, and cards start to wait.

## Storage

- One new store, `masalaCards`, `keyPath: 'id'`, index `byBook` on `shamelaId`.
- A row: the question and where it came from (the heading, the model, or the owner's own edit); `shamelaId`, book title,
  chapter, volume and page; the paragraphs (block id, text as copied, `ruling` or `evidence`);
  the answers (time, grade); set aside or not; created and updated times.
- **The due date is not stored as a fact of its own.** One pure function reads it from the
  answers, so two histories can be joined and the date recomputed.
- **Not per book**, as `matnSharhLinks`: deleting or replacing a book keeps its cards. The text
  is copied for the same reason. If the book is gone, or the paragraph's words differ, the card
  shows its copy and says so.
- **Database version 16 → 17**, or the next free one: other work may bump it first. Check every
  branch before PR 1 (skill `new-store`, Opus review). Both tablets need the same version for a
  whole-tablet transfer.
- **Work backup:** yes. Restoring *joins*: the later edit wins, and the answers of both copies
  are kept, so an old backup cannot undo weeks of review. A card deleted since that backup does
  come back, as translation cards do today.
- **Never in a shared chapter or a students' link.** Students do not see "Save masʾala".

## Where the question comes from

- **At once, offline:** the chapter's heading and the ruling's first three words, copied from
  the book. A card always has this, so it can always be asked.
- **Then Gemini's:** saving sends the paragraphs' prose and the heading to the quick model
  (`QUICK_TRANSLATION_MODEL`), on the owner's Gemini key: one small request per card. Marked
  verses and ḥadīth are cut out first. A card saved offline is asked for the next time the
  app is open online.
- **What it may be:** one short question in English, key terms in Arabic, that does not state
  the ruling. One that repeats four or more consecutive words of the passage is refused, and
  the heading stays. Refused, failed or no key: the card works the same.
- **Nobody checks it before it is asked,** so it is labelled "Question by Gemini", and the
  answer under it is always the book's.

## PRs, in order

| # | PR | Alone it is | Checks |
| --- | --- | --- | --- |
| 1 | The store, its version, backup and joining restore; the date function | harmless, stays empty | storage, `verify` (owner's PC), typecheck |
| 2 | "Save masʾala" in Reading mode with the heading as its question, delete, "Saved" under the paragraph | usable: cards collect | reader, selection, sharh, share, build |
| 3 | The Review screen, "Review · n" in the Library, Open in the book and Back | **the feature itself** | library, reader, build |
| 4 | Gemini's question, for cards already saved too, and "Another question" | usable, and what makes the cards pleasant | requests, translate, share |
| 5 | All cards, by book and chapter, with "set aside" | usable | library, build |

PRs 2, 3 and 5 carry screenshots at 960×600 and 600×960 with an invented book, and each new
screen joins `verify:markup`. By adb on the tablet: saving, a review offline, and Android Back
from the book, in DuckDuckGo. STATUS moves with each PR, ARCHITECTURE with 1 to 3. README's
"What is deliberately not built" still names notes, so PR 2 adds a line there.

PR 1 as built: version 17. An answer is not an edit: it leaves the row's updated time alone,
or a review on one tablet would undo a question changed on the other. One answer a day
counts, the first, so a card both tablets asked on one day moves one step. Left for PR 2:
naming the cards in the backup's count (`describeWorkBundle`). For PR 4: a question that
arrives from Gemini must change only the question of the row as stored, and only while the
card exists and still has the heading as its question; and it must not count as an edit later
than the owner's own when two tablets are joined.

PR 2 as built: a card needs at least one Ruling, so a verse saved alone must first be marked
so. "Add" passes over footnotes and dividers and stops at a heading; an added paragraph can
be removed from either end. A paragraph can be in more than one card, and has a line for each.
The heading is the nearest one printed above in the same section of the contents, or that
section's title. For PR 3: `placesOf` (`masala/draft.ts`) already says where a card's
paragraphs stand in the book now, for "Open in the book".

PR 3 as built: what is left to ask is read from the answers, so a card forgotten today is
asked its second time even if the review was left and opened again, and counts in "Review · n".
That second time its buttons show no date, since none can change. "Open in the book" goes to the first of
the card's paragraphs the book still has. The answer, evidence and grade buttons take no tap for their
first 0.4 s, against a double tap. On a later day a card left open starts as a question again. A wrong tap on a grade cannot be taken back. Left for PR 4, with the questions: editing
one by hand. With nothing due there is no "Review" in the Library, so PR 5 must give All
cards a way in of its own.

PR 4 as built: a question with an Arabic word that is not in the passage or its heading is
refused too, after the owner's trial of 2026-12-30 brought two misspelled ones, and a refused
question is asked for once more before the heading is left. a refused question marks the heading `refused` in the row, and is not asked for
again by itself. Everything in quotation marks is cut out with the marked verses and ḥadīth,
because 12099 prints its ḥadīth in plain quotation marks. "Edit question" stands beside
"Another question", and on the card in the reader. For PR 5: "set aside" must change only that
field of the row as stored, as `replaceMasalaQuestion` does, for `putMasalaCard` would write back
an old question; and joined with a question worded on another tablet, the later of the two
edits still wins the whole row.

After PR 4, use it for two weeks before deciding what comes next.

## Room for the later features

Same masʾala in another book, "why" tags (uṣūl rule, qāʿidah, maqṣad) and the study path can
each be an optional field on the row, which needs no new database version. None is designed here.

## Left out of version 1

Notifications; saving from a Study selection or part of a paragraph; evidence from a second
book on the same card; finding masāʾil automatically; typed answers marked by a model;
statistics; sharing cards.

## Risks

- **Too many cards.** The usual way review is abandoned. The daily limit hides it for a while;
  the waiting count is there to show it.
- **A paragraph holding several masāʾil** gives a long answer, and one question for
  all of it. Saving part of a paragraph may be needed later.
- **How good Gemini's questions are is not measured.** PR 4 shows the owner 20 of them, on real
  paragraphs, before it merges.
- **The chip and the sheet add height under a paragraph** in Reading mode, where rows are
  measured (trap 7): `verify:reader` and the tablet.
- **Not checked:** how the turath copy of 12099 splits its paragraphs, or any part of this on a
  device. The sample was read through Shamela.

## Decided and assumed

**The owner, 2026-12-27:** recalling the ruling is wanted only if it asks for no personal notes.
So there is no typing, in saving or in review. Read from that: the ruling and its evidence are
recalled in one's own words, not the matn word for word.

**Assumed by Claude,** and easy to change later:

1. The answer is the book's own text; only the question is generated.
2. The evidence is shown separately, after the ruling, with one grade for both.
3. At most 20 reviews a day, so about 3 new masāʾil. No notifications.
4. Saving from Reading mode only, by whole paragraphs.
