# Share a matn and its sharḥ with students

Status: approved by the owner on 2026-12-25 ("lets start"): the key rule's text and
the order of the six PRs. One PR at a time.
Base commit: 493af95 (main after PR #110)

One link opens two linked books. A student reads the matn, taps a paragraph for
its translation and tashkeel, opens a note in the sharḥ, taps there too, and
goes back. Nothing else of the app is in the link. It is for 4 students, each
reading in their own time.

## Decided (the owner, 2026-12-25)

- **Both whole books** go in one link, as an exception to "a link holds a
  chapter, never a volume". Only through the proxy, never the public repository.
- **The owner's stored translations stay out.** Students make their own.
- **Only the two books:** no Library, Settings, Study mode, cards or marks.
- **Each student's device remembers** their place in both books, their
  translations and the tashkeel. Never the Gemini key.
- **A "Matn | Sharḥ" switch.** The link opens on the matn; "Back to matn" still
  returns to the paragraph.
- **The published English of the ḥadīth these two books quote** goes in the link.

**Still open: the notes that are "Not sure".** The owner has not seen them yet.
Until then the plan shows a student the note marked "Place not certain", with no
question to answer. A note set aside with "None of these" is not shown. Changing
this later touches one component and no stored data.

## Taken from part 4 of `share-updates.md` (approved 2026-12-12, not built)

Kept: the dedicated "Gemini key for shared chapters", sealed inside the encrypted
file (Q32); the owner's profile and glossary sealed with it (Q34); Gemini only,
never Claude (Q35); tashkeel on (Q36); no translate ahead (Q37); the limits set at
Google (Q42); the visitor's own error wording (Q43).

Different for a pair:

- **Q39** kept a visitor's translations in memory only. They are now saved.
- **Q40** showed a Study | Reading switch. A pair has none.
- **Revocation:** the file is never in git, so Withdraw deletes the only published
  copy. A student who opened the link has still had the key, so the key itself is
  stopped only by rotating it at Google.
- **The key's quota belongs to its Google project**, not to the key (Google's
  rate-limit page, read 2026-12-25). A dedicated key protects the owner's own
  allowance only if it is made in a project of its own.

Its line numbers are out of date: use its rules, not its places. The box for
ordinary shared chapters stays held.

## Measured and checked (2026-12-25)

- **Size:** 11126 and 11257 are about 120 KB compressed, and about 160 KB with the
  matcher's full output; 30850 and 9923 are 94 and 143. The limit is 1 MiB.
  Contents, glossary and ḥadīth come on top and are not measured. The publish
  page shows the real size.
- **Ḥadīth:** sunnah.com's About page (section 8) permits "selections of hadith for
  a teaching/didactic/presentation purpose" and refuses scraping and whole
  collections. `docs/RESOURCES.md` says the imported files are never bundled:
  PR 6 adds this one exception there.
- **What blocks it today:** a share holds one book; its route has no place for a
  second book or a block; `ShareStorageAdapter` answers "none" for matn links,
  places and quick translations; Reading mode is off in a share.
- **Not checked:** whether production's proxy has the `/shares/` route and its
  token. PR 5 needs both. Deploying the proxy is the owner's step.

## Design

**The file.** A second kind of bundle, format 2: the two books (blocks, pages,
contents, detected verses, ḥadīth and names), the match result with the owner's
choices, the reader part (key, profile, glossary) and the ḥadīth. An app older than
this says "made by a newer version, reload". Ordinary shares stay format 1.

**PR 2 as built (2026-12-25).** The file carries the blocks as stored, with their
search text and hashes: estimated at 257 and 204 KB compressed for the two pairs,
without names, ḥadīth, contents and glossary. Entities (āyāt, ḥadīth and names) are in it; the
records behind them are not: ḥadīth texts are PR 6's, and narrators' profiles were
never in this plan, so PR 4 decides what a tap on a name shows. An empty chapter
around the pair is what makes an older app ask for a reload.

**The matches are used as sealed.** A student's app never runs the matcher, so
students see exactly what the owner checked, and a later matcher changes nothing
until the owner presses Update.

**The address.** `#/share/<id>/<key>`, then optionally the book and the block.
Opening a note adds a history entry, as in the app, so Android Back and "Back to
matn" stay the same thing. The file is fetched once, not at every move.

**On the student's device.** One new store, `shareVisits`: a place for each book,
and quick translations, keyed by the share's id. Not the existing stores: a visit
must never appear in the student's own Library, work backup or transfer, and the
owner opening the link must not mix it with their own work. Translations are keyed
by the paragraph's words, so after an update only changed paragraphs are asked for
again. Database version 15 → 16; whichever branch bumps first takes 16.

**PR 3 as built (2026-12-25).** One row for each place and each translation, keyed
by share, kind and id. The whole-tablet transfer copies every store, so this one is
flagged to be passed over both ways: not sent, and not erased on a tablet that
receives. PR 4 decides how a translation is found again by its words.

**What a student sees.** Header: "Matn | Sharḥ" (or "Back to matn"), title,
Contents, Search. No text selection rail. Retranslate stays: a short translation
needs it, and each tap is one request.

**PR 4 as built (2026-12-25).** "Matn | Sharh" replaces the history entry; only a note
adds one. A tap on a name shows nothing, and names are not marked, since their
records are not in the file. A translation is found by its paragraph's words; words
printed twice in a book are asked again after an update that moves them. "Place not
certain" stands until the owner has looked at the "Not sure" notes. On a phone the
title has a line of its own. An āyah's verified English is still fetched, as in the app.

**Publishing.** On the Library's Sharh page, "Share with students": the size, how
many notes are not sure, the key warning, Publish. Update and Withdraw are in
Settings → Published chapters, as for every link. Update keeps the link; a student
gets the new version on the next open.

**PR 5 as built (2026-12-25).** One link per pair: "Share with students" updates the
link when there is one. The key for shared chapters is required, and refused when it
is the owner's own Gemini key. The view for a link without a key stays, unused.

## PRs, in order

| # | PR | Alone it is | Checks |
| --- | --- | --- | --- |
| 1 | `translateOnCloud` takes its keys from the caller; the dedicated key's field in Settings, in `API_KEY_STORAGE_KEYS` (part 4, steps 17 and 19; Opus review) | harmless | translate, requests, storage, markup |
| 2 | The pair's file: build, seal, open, refuse a bad one; the adapter for two books (Opus review) | harmless, nothing makes one | share, layers |
| 3 | The `shareVisits` store (skill `new-store`; Opus review) | harmless, stays empty | storage |
| 4 | The student's view: route, switch, notes, Back, tap to translate on the sealed key, tashkeel, saved place and translations (Opus review) | works on a file the check makes | share, translate, reader, selection |
| 5 | Publish, Update and Withdraw (Opus review) | the feature, without ḥadīth English | share, sharh, library, markup |
| 6 | The ḥadīth these two books quote | their English shown | share, translate, `verify` (owner's PC) |

PR 6 is last because it has a trap. The app names a ḥadīth by comparing it with the
whole collection. Against a small selection a wrong ḥadīth can look certain, since
its rivals are missing. So the owner's tablet matches both books against the full
collections when it publishes, and the file carries the answers with their text;
the student's app looks them up and searches nothing. PR 6 is kept only if, on both
pairs, no student sees a different ḥadīth than the owner does.

**PR 6 as built (2026-12-25).** Kept: on both pairs, with the hadith-json files, each
quotation tried 17 ways (cut longer, shorter, with a citation), never a different ḥadīth.
74 quotations are answered: 4 and 39 in the first pair, 1 and 30 in the second. The
owner sees some a student does not: a quotation cut very differently shows no English.
How Gemini really cuts them was not measured. One difference stays: where the
translation cites another ḥadīth of the Riyāḍ or the Forty that holds the same words,
the owner is offered the two to pick from and a student is shown the one the words
alone name.

PR 1's field is in Settings → Publishing chapters, beside the publishing token, not
under API keys as step 19 of part 4 says: the token moved there on 2026-12-14. From
PR 4, `verify:share` also looks for the sealed key in the page, the console and IndexedDB.

PRs 4 and 5 carry screenshots at 960×600, 600×960 and a phone's width: students
may not have a tablet. The owner checks 4 and 5 on the tablet with a real link.

## Before the first real link (the owner)

1. Make the dedicated key in its own Google project, with the limits of Q42, and
   type it into Settings on the tablet. Never in chat.
2. Settle the "Not sure" notes in the Library, on the matn's Sharh page.
3. Release the app, and check that the proxy's `/shares/` route is live.

## Risks

- **The key can be read** by anyone with the link. Accepted on 2026-12-12; bounded
  by the limit at Google.
- **A forwarded link forwards the whole sharḥ**, and Withdraw does not reach a copy
  someone has saved. Accepted for a small private group.
- **The free tier may run out** when several students read at once: a new paragraph
  can take two requests. Billing on that project lifts it.
- **A phone's browser may clear saved data** when a site is not opened for a while. The
  link still works; places and translations are lost.

## Left out of version 1

Reading offline; several sharḥs; one link for each student; cards, marks and notes;
seeing who reads; the key box for ordinary chapters; bulk translation.

## Approved (2026-12-25)

1. **The rules' text.** CLAUDE.md allows the key in "a shared chapter". Add: "or a
   shared matn and sharḥ (`docs/plans/share-matn-sharh.md`), published only through
   the proxy". `share/bundle.ts` and RESOURCES get the matching sentences.
   Yes. CLAUDE.md in PR 1; the other two with the code they describe (PRs 2 and 6).
2. **The order above, all six PRs**, one at a time. Yes.
