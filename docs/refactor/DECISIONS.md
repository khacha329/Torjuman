# Decisions on found issues

The owner's decisions on the issues in `FOUND_ISSUES.md`, recorded
2026-11-17 after Phase 5. Each lane in `LANES.md` applies these exactly. A
fix that needs a decision not written here stops and asks the owner first.
Numbers are `FOUND_ISSUES.md` section numbers.

## To fix

- **24. Replacing a book from a Library transfer file deletes its cards and
  marks.** Keep the user's work when a book is replaced. Import the new
  copy first, and remove the old one only after the import succeeds. A
  failed import leaves the original untouched. Change the dialog text to
  match this behaviour.
- **13. The translation cache key depends on the device's locale.** Make the
  glossary hash locale-independent: sort by code point, not with
  `localeCompare`. Accept that cache entries under the current hash stop
  matching, once. Cards themselves are unaffected.
- **41. A failed card is served from the translation cache.** Serve only
  successful cards from the cache. Failed cards stay visible and persisted,
  with their raw text. Translating the same passage again makes a new
  request. The same applies to Translate all.
- **42. Retranslate deletes the card before the key check refuses.**
  Retranslate checks the key and every other precondition first. It keeps
  the old card until the new one succeeds, and replaces it only then. On
  failure, keep the old card and show the failure.
- **36. `digDeeper` is unreachable.** Delete `digDeeper` and everything that
  only serves it.
- **33. When Meaning is offered.** Offer Meaning when the word's gloss is
  cached, or when the device is online and has a key.

## Not to fix

- **3** (`npm run verify` cannot run on a fresh clone) and **20** (databases
  from before v7 cannot be checked): by design. Skip both.

## Fixed elsewhere

- **5** (a detached and miscounted comment about the API keys) and **17**
  (RESTRUCTURE §4 T-e on `ShareStorageAdapter`): fixed in lane D.

## Delegated to lane B, 2026-11-17

The owner delegated these to lane B, within limits: a paid response is never
discarded, scripture is never model-generated, no API key in any error
message, no new dependency, and no change to the number of requests sent
(the SDK's retries and Gemini's `MAX_RETRIES` stay). Each is the smallest fix
lane B found.

- **11. Error handling differs between the Claude call sites.** One Anthropic
  mapping (`toTranslationError`) for translate, the key check, Explain, gloss
  and compile; `anthropicCallError` removed. A date-form `retry-after` is read
  as a date (`translation/retryAfter.ts`), on the Claude and Gemini paths.
  Compile's Gemini branch maps errors with the provider's
  `geminiHttpError` (moved to `translation/gemini.ts`) and reports a 429's
  wait, but still does not retry. `ANTHROPIC_VERSION` removed.
- **12. A network failure passes the Claude key check.** A status-less
  `APIError` throws the mapped network error ("Could not reach Claude: …")
  instead of returning `true`.
- **14. Five error paths.** All five fixed: a body drop is kind `network` at
  every Gemini and Anthropic site; a stream error event reads its own message;
  Gemini's `blockReason` is a refusal; research turns are joined by a blank
  line.
- **15. Four more error paths.** All four fixed: compile's non-JSON 200 is a
  `TranslationError` with the body as raw; in translate, a stream error
  after earlier paid output keeps that output (research notes, streamed tool
  JSON) as raw (Explain does not yet: FOUND_ISSUES 54); progress joins text
  blocks with a newline; `retry-after-ms` is read before `retry-after`, as
  the SDK reads it.
- **11, after review.** A `retry-after` date already past is no usable wait
  (null), so Gemini keeps its backoff; the shared Claude 429 message says
  "try again", since Explain, gloss and compile show it too.
- **26. "Translate this entry".** The card stays on the visible block for
  display, but is marked `standalone`. Its cache key uses the block id plus a
  hash of the entry text (`cacheKeyFor` itself unchanged), and its request is
  the entry alone: no context, block types, ḥadīth numbers or verses. On the
  on-device provider it is refused with a notice, since that path cuts text
  from the book's blocks.
- **29. `busy`.** A count of translations in flight; busy while above zero.
- **35. Offline ḥadīth reads.** Only the ḥadīth whose blocks overlap the
  selection, read with one `Promise.all`.
- **43. "web search" on a Gemini card.** Label only. The Claude provider
  reports whether its research pass used the search tool, and the card
  records that. The label also requires a Claude card, for cards stored
  before. Gemini gains no search.
- **61. The offline translator fix.** LANES.md's "fix to the offline
  translator" is FOUND_ISSUES 61 (numbered 52 on lane B's branch when the
  owner confirmed it: "52 is it"), by the owner's word (2026-11-17). Only
  verses and ḥadīth are cut out of the prose on the on-device path; a marked
  name (`narrator`, `person`) stays in the prose around it. A piece inside
  one already emitted (a verse quoted in a ḥadīth) is skipped, and one that
  runs past it emits only the part not yet shown, so no text of the book is
  sliced twice. (A clipped verse is still shown as its whole muṣḥaf text, so
  that edge case can show the overlap twice: FOUND_ISSUES 61.) Pieces are
  ordered by start, then the longer first, then a ḥadīth before a verse, so
  an exact tie cannot drop the ḥadīth (FOUND_ISSUES 72). What reaches
  the model is still only prose.
- **68. An unresolved ḥadīth on device.** Fixed in lane B at the owner's
  word (2026-11-18). `segmentSelection` no longer skips `unresolved`
  entities: an unnumbered matn is emitted as a ḥadīth, in Arabic with the
  no-offline-source note, and nothing is looked up for it. No detector
  marks a verse `unresolved`; one would get the existing
  unresolved-verse note, not the model.

## Lane B2, cloud translation, 2026-11-26

The owner's work order for lane B2, and the owner's answers to the questions
it left open, given in the lane's session on 2026-11-26.

- **Gemini models.** Offer `gemini-3.8-flash`, `gemini-3.6-flash`,
  `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite`, checked against the
  API's model page. Default `gemini-3.5-flash-lite` (it works for the owner).
  Migrate saved profiles off retired IDs. In Test key, call models.list and
  mark the configured models the key cannot use.
- **Busy models.** Retry 503 and 500 with backoff and jitter, then fall back
  through 3.8 Flash → 3.6 Flash → 3.5 Flash Lite → 3.1 Flash Lite, then to
  `claude-haiku-5-5` if a Claude key is set and a new Settings switch
  (default on) allows crossing providers; the same in reverse for Claude's
  529. The card's badge shows the model that answered, with a note why.
  Never fall back to the offline model. Map the "retired for new users"
  error to a clear message.
  - *Which Gemini models:* every other one, in that order, from the
    profile's own (so from 3.5 Flash Lite: 3.8, 3.6, 3.1 Flash Lite, then
    Haiku 5.5). A model the key cannot use is stepped over.
  - *Claude's 529:* after the SDK's own retries, each cheaper Claude model
    (never a pricier one), then the Gemini models in the order above.
  - *The cache:* a card a fallback model answered is stored under the key of
    the model asked for, so translating the passage again serves it.
    Retranslate asks again.
- **67.** Cap Gemini's 429 wait at 60 s. A longer `retry-after` is not slept
  through: the card fails at once as a rate limit and says how long Gemini
  asked to wait.
- **45.** Leaving the reader stops a batch translation after the block in
  flight, as Stop does. Cards already written stay.
- **57.** All three change: (1) a success removes the earlier failed cards
  for the same passage that hold no paid text (failed cards with raw output
  stay); (2) if retranslating card A fails as F and Retry on F then
  succeeds, A is removed as well; (3) a card's Retranslate is disabled while
  a retranslation of that card is running.
- **62.** Wire the online signal to request outcomes: a cloud translation
  that cannot connect marks the app offline; any request that gets a
  response, or the browser's own online event, clears it.
- **53.** Recognise old "Translate this entry" cards on use: a card with no
  standalone flag whose text is not its block's text is treated as an entry
  card — never served for the block, retranslated on its own. Stored data is
  left alone.
- **The issues.** Fix FOUND_ISSUES 45, 53, 54, 55, 57, 58, 59, 60, 62, 63,
  64, 65, 66 and 67 (the work order). Those not named above needed no
  decision beyond their entry; each fix is its own commit.

Answers to the lane's review, the owner's, later on 2026-11-26:

- **Translate the rest on a fallback card** asks the model the card asked
  for, through the same chain, under that model's key — not the model that
  answered. A Gemini card that Haiku answered goes back to Gemini first.
- **Web lookup across providers.** When the chain crosses from Gemini to
  Claude, Haiku 5.5 gets the request without the research pass: a plain
  translation, as Gemini would have given, and no web search.
- **62, how far.** Only the reader's cloud translations report outcomes;
  that is recorded, not widened. FOUND_ISSUES 97 (76 on the lane's branch)
  is fixed with it: the window listeners are registered once, so the
  browser's online event always clears an assumption of offline.
- **Check U.** The entries only the Linux container can record are
  re-recorded by a cloud session on the lane's branch before the merge.
  *Superseded 2026-11-27:* no cloud session could be started from the
  owner's PC, and the owner asked for the merge once T, B, L and the lane's
  checks pass. The entries left for the container are listed in the PR, as
  lanes B, C, A2 and B3 left theirs.

The owner's word on 2026-11-27, with lanes C, A2 and B3 merged:

- **Order with UI-1.** Lane B2 merges before UI-1 (#30, Settings in
  tabs). UI-1 does not change `KeysSection` or `TranslationSection`, only how
  `SettingsScreen` arranges them, so it takes in the Test key note and the
  fallback switch when it merges main. Lane B2's findings follow main's
  highest, as 97–102.

## Decided for lane A2, 2026-11-26

The owner's answers, relayed from the session that started lane A2, each
picked from the options lane A2 put to him.

- **47. A popover that fits neither below nor above covers its anchor.**
  "Larger side, scroll." Put the popover on whichever side of its anchor
  has more room, cap its height to that side, and scroll inside it. Never
  cover the anchor. Where the larger side cannot show at least half of the
  popover's content, open the content as the app's bottom sheet instead, as
  in portrait today. Asked as a follow-up the same day: the owner first
  chose the sheet below about 160 px of room ("Bottom sheet"), then replaced
  that fixed threshold with this one ("Under half its content").
- **52. A read-mark arrow does nothing for a mark that cannot reach the
  middle.** "Count as reached." A mark that is already on screen counts as
  reached, so the arrow goes on to the next mark, or turns off if there is
  none.

## Decided for lane C, 2026-11-26

- **19. Share records outlive their book.** Keep them, and say so. A
  removed book's share records stay: the chapter's link keeps working for
  others, and the record holds the only copy of its key besides the link.
  The code, README and the remove-book confirm say so. (The owner's answer
  to lane C's question; the alternative was deleting them with the book.)
- **18. Compiled QUL views in the work backup.** Keep them in it, knowing
  the limit: a compilation's cache key includes the ids of the resources
  installed when it was made, and a hand-imported resource gets a random id,
  so on a new tablet whose tafsīrs are imported afresh a restored
  compilation is almost never found. It comes back on the same tablet, after
  a whole-tablet transfer, or for a seeded resource. (The owner's answer to
  lane C's question after review; the alternative was leaving them out.)

## Answered for lane B3, 2026-11-26

The owner's answers to lane B3's questions, asked in its session because the
fixes needed decisions not recorded above.

- **71. The ḥadīth invariant before the entities load.** Keep the fix as
  made: `segmentSelection` cuts a `hadith_matn` block as ḥadīth by its type,
  whatever the entities are, rather than refusing an on-device translation
  until they load. Accepted cost: a card made before the entities load shows
  the no-offline-source note even where a verified English is cached, under
  the same cache key, until it is retranslated.
- **73. Part of a verified ḥadīth on device.** (Replaced on 2026-11-28 for
  what a part shows: below, "Answered for the reproduction harness,
  2026-11-28".) When the selection holds only
  part of a ḥadīth whose verified English is cached, the segment shows the
  book's selected words, the whole ḥadīth's English, and the card path's note
  «Quoted in part; this is the whole ḥadīth.» — as Q5 of
  `docs/plans/hadith-text-matching.md` decided for the card path. The whole
  ḥadīth selected still shows the verified Arabic and English.
- **86 and 87. Verses without an entity, and ḥadīth quoted in a `quote`
  span, reaching the on-device model.** Recorded only; not fixed in lane B3.
  Each needs a rule for spans the parser only guesses at, in its own change.

## Lane UI-1 (Settings), 2026-11-26

The owner's answers to the two questions lane UI-1 asked.

- **8. Byte sizes.** Asked which one format the places in FOUND_ISSUES 8
  should use (the tablet transfer file's size, the "not enough space"
  message, the book export's status, the offline storage line, and the
  offline model's file list), the owner chose `formatBytes` in
  `lib/format.ts` ("512 B", "300 KB", "2.5 MB") with a gigabyte step added
  ("1.4 GB"), so a tablet's free space does not read "52345.6 MB". The
  "not enough space" message stops rounding up. Sizes elsewhere were not
  part of the question (FOUND_ISSUES 106).
- **Where "What works offline" goes.** The brief's five Settings tabs did
  not place it. It goes in About, above "This build" and "Retrieval".

Not a question, recorded so the history reads right: **9** (the import
screen's and the batch translation bar's own progress bars) was fixed under
the owner's brief for this lane ("Fix FOUND_ISSUES 8 and 9"), which
supersedes the Phase 2 Q5 answer to keep the two bars' own markup.
## Answered for the reproduction harness, 2026-11-27

The owner's words in the harness's session (`claude/repro-harness`), recorded
because its fixes are outside the four lanes and one of them changes an
approved definition.

- **Where the fixes go.** The owner asked for the harness and for what it
  finds to be fixed on its own branch, one bug per commit, each with a
  permanent check ("FIX, branch claude/repro-harness, one bug per commit").
  So 107, 108, 110 and 111 are fixed there, though 107 and 108 touch the reader's
  files and 110 the ḥadīth matcher's, and the case list was approved before
  any fix ("Approve the list").
- **110. What one ḥadīth is.** Keep the fix ("keep fix 100", its number
  before lanes B2, UI-1 and UI-2 merged): two entries
  are one family when their Arabic agrees as wholes, as
  `docs/plans/hadith-text-matching.md` Design 3.4 and
  `docs/plans/hadith-short-quote.md` Design 3 define it, or when their matns
  agree with each one's chain of narrators left out, each matn at least
  thirteen words. Asked after the review, with the re-measurement in
  FOUND_ISSUES 110 before him. The answer of 2026-11-22 stands: a number
  never chooses between two families.

## Answered for the reproduction harness, 2026-11-28

The owner's instruction for one of the harness's findings, recorded because it
replaces two decisions above and in the ḥadīth plan.

- **115. Part of a verified ḥadīth shows no English.** The owner's report:
  "Quoted ḥadīth fragments show the whole ḥadīth's English (e.g. 8 quoted
  words carrying 32 words of English). Happens on the cloud path with both
  Claude and Gemini; B3 fixed only on-device. Cases: part-0082tt,
  part-0b106p, rerun-part-claude, rerun-part-gemini." And his standing rule:
  "a ḥadīth or verse with no verified English shows the Arabic with a note,
  never model text." So a segment that holds only part of a verified ḥadīth
  shows the quoted Arabic as the book prints it, no English, its reference
  where one is citable, and a note naming the ḥadīth it is part of («Part of
  Riyāḍ aṣ-Ṣāliḥīn 60. The English of the whole ḥadīth is not shown under
  part of it.»; a collection whose numbers are not citable is named without
  one). A segment that holds the whole ḥadīth is unchanged, as far as the
  app can measure whole and part: FOUND_ISSUES 115 has the count on the
  owner's Riyāḍ sharḥ, where 142 of 1,563 matn blocks found by text have
  under nine tenths of the words of the ḥadīth the dataset prints and now
  show no English on a card.

  This **replaces Q5** of `docs/plans/hadith-text-matching.md` ("the whole
  English with a 'quoted in part' note") for a card, and **replaces 73**
  above ("Answered for lane B3": the whole ḥadīth's English and the card
  path's note for part of a ḥadīth on device). B3's fix had made the
  on-device path show the whole English under a part as well, as 73 then
  said it should, so both paths change. `selectsWhole` and the rest of 71
  and 73 stand.

  Applied by the same rule, not asked one by one, so the owner can object:
  - Three words confirmed at the cited number by the old exact-number rule
    (the answer of 2026-11-23, "old rules first") still identify the ḥadīth,
    and now show no English either. They showed the whole English with no
    note at all.
  - On device, a marked quotation that is itself only part of the ḥadīth
    found for it (a few quoted words in a sharḥ) is a part even when the
    selection holds all of it.
  - "Three to five words are always a part" is now measured against the
    matn, with the text search's threshold, since a part no longer shows
    English: a short quotation that is its ḥadīth's whole matn keeps the
    English.
  - A text match is a part only when it is under the existing threshold
    (0.9 of the matn) both by the words that matched, the old note's test,
    and by its count of words. The old test alone put 458 of those 1,563
    blocks under the line, 316 of them whole by their count of words
    (counted, not read), and would have taken their English away. The sheet's «Quoted in part» follows the same
    two tests.
  - The owner's first Bukhārī test («إنما الأعمال بالنيات», three words,
    check V's "owner's tablet case") is such a part: found and named, with no
    English, where the short-quotation search had been built to give it the
    English.

  Not decided here, and left as they are: the sheet a tap opens, which shows
  the whole ḥadīth and says «Quoted in part; this is the whole ḥadīth.»; and
  a ḥadīth confirmed only by its number, which is not measured as whole or
  part (FOUND_ISSUES 116). Open for the owner: whether a matn block that
  holds most but not all of a ḥadīth (the 142) should show the whole
  English, as it does on device by the number route, or none, as it now
  does on a card.

- **118. The glossary is applied by the app after translation.** The owner's
  instruction: "Glossary post-processing, for every provider: after
  translation, where a glossary term's Arabic appears in the English without
  its gloss, insert "(gloss)"; where the model used a different English
  rendering of a glossary term, flag it on the card. The comparison found
  Gemini left 427 Arabic terms bare vs 95 in my cards." And for the whole
  piece of work: every fix "becomes a permanent check (fixture + recorded
  response) so it stays fixed without live calls. No book text beyond the
  short passage in the repo", with the standing rule that a ḥadīth or verse
  is never model text and is never rewritten.

  Applied by that instruction and not asked one by one, so the owner can
  object (FOUND_ISSUES 118 and the README's section have each in full):
  - A gloss is added once a card, after the term's first bare place, and
    not at every place: the Gemini profile's "the FIRST time the term
    appears in the passage", and the glossary's own "Gloss on first use".
  - "A glossary term's Arabic" is read as the kept term in either script:
    «عبادة», and the `adab` of `adab (proper conduct)`.
  - The gloss is the entry's parenthesis, or its English where it has none
    («صلاة (prayer)»). An entry whose English is `(leave in Arabic)` has a
    gloss only if its note begins "Gloss …:"; «تعالى», «ﷺ» and the formulae
    whose note is itself the gloss get none. That is the owner's to change
    in the glossary, by writing such a note.
  - An entry whose note makes the rendering depend on the sense ("when",
    "sense", "context", "sometimes", "depends") gets neither a gloss nor a
    flag. Other terms are flagged by whole words whatever their sense, so
    a flag is a place to look.
  - `faith` alone for `īmān (faith)`, a rendering without its article, and
    one of two alternatives are not flagged.
  - Cards already stored are left as they are; only a new translation or a
    retranslation is passed over. In a shared chapter the added glosses are
    marked and the flags are not shown.

  Open for the owner: whether the flags should be fewer (209 on 97 of his
  own 181 cards' answers, some of them a word in another sense), and
  whether a `(leave in Arabic)` entry's free note should count as its gloss.
- **123. One ḥadīth refused as two.** The owner's order: "A ḥadīth appearing
  twice in Riyāḍ (e.g. 316 and 370) is refused as ambiguous. When all
  candidates are the same ḥadīth, show it. Only stay silent when the
  candidates genuinely differ." That is the outcome he asked for. How "the
  same ḥadīth" is decided changes what 110 recorded above, and **the rule
  has not been put to him**: a third test after 110's two, the longest
  common subsequence of the two matns' words at least three quarters of the
  longer, each matn at least thirteen words. Open for the owner: whether to
  keep it, and whether the line should be 0.70, which would also resolve his
  card of Riyāḍ 587 and Bukhārī 52 (0.71) and at which ten sampled pairs
  were all one ḥadīth (FOUND_ISSUES 123). His example is not a case of it:
  316 and 370 are two ḥadīth, and stay silent. The answer of 2026-11-22
  stands: a number never chooses between two families.
- **124. A citation with words around it.** Not asked of the owner; found
  under his "Find and fix the cause" and fixed as a fault. It has a cost he
  should see (FOUND_ISSUES 124): reading the second collection of «Bukhārī N;
  Muslim M (…)» puts Muslim among the collections searched first, and on his
  cards one part that was named after Bukhārī is now "matches more than
  one" (Bukhārī's copy and Muslim's, one ḥadīth too far apart for 123), and
  one part of Riyāḍ 54 is named after Muslim's copy. No English changed.
  With a sunnah.com key a citation that is now read is fetched there by its
  number alone (116).
- **128. The whole ḥadīth's English behind a toggle on a part.** The owner's
  words: "For a quoted ḥadīth fragment you now show the Arabic plus a note
  instead of English. Add the whole ḥadīth's English behind a "show the full
  ḥadīth" toggle on that segment, so the verified translation is one tap
  away." So a segment that holds part of a verified ḥadīth (115) has, under
  its note, a button "Show the full ḥadīth", closed by default; open, it
  shows that ḥadīth's verified English. 115's rule stands: the default card
  is the book's Arabic and the note, and the segment's own English is empty.
  Only published, verified English is ever behind it (the imported
  hadith-json English; on device also a cached sunnah.com record's), never a
  model's; a ḥadīth with no English has no button.

  Decided here and not said by him, so the owner can object (FOUND_ISSUES
  128 has each in full):
  - **The heading has no number where the collection's are not citable.**
    The order for this work asked for the whole ḥadīth to be labelled with
    "collection and number", as the owner's wish (relayed; his words above
    do not say it). The heading gives the number for Riyāḍ and the Forty
    (and for a sunnah.com record), and for the other collections says «The
    whole of a ḥadīth of Ṣaḥīḥ al-Bukhārī»: the dataset's position there is
    not the printed number (127 measured Tirmidhī seventy ahead and Muslim
    at two and a half times it), and the app never prints it as one. The
    model's own citation, where it stands, is still in the segment's
    heading above.
  - **The wording says "found in", not "translation".** «This is the ḥadīth
    the quoted words were found in, in its published English. It is not a
    translation of the quoted words alone.» Because the search sometimes
    names a different ḥadīth (125), whose English is then one tap away. No
    warning that the ḥadīth may be the wrong one was added.
  - **English only.** The whole ḥadīth's Arabic is not shown or stored: the
    Arabic above stays the book's words, the English reads as a whole
    without it, the whole Arabic is what a tap on the ḥadīth in the page
    shows, and storing it would about double what each such segment adds to
    a card, a backup and a shared chapter.
  - **It is not the segment's English.** The panel's filter does not search
    it and "Copy English" does not copy it, open or closed.
  - **Where it sits and how big.** Under the note, the full width of the
    segment, 44 px high. Open or closed is not stored: a card drawn afresh
    is closed. Its tap opens the ḥadīth and does not bring the card's text
    to the middle of the screen, as a tap elsewhere on a card does.
  - **A card opens as a popover or a sheet as before.** The hidden English
    is not counted in the length that chooses. Opened inside a popover, a
    long ḥadīth turns it into the bottom sheet, with the ḥadīth still open.
  - **A shared chapter carries it**, so a visitor has the button too.
  - **Cards made before this have no button** until they are retranslated;
    nothing rewrites stored cards.

  Open for the owner: whether the heading should print the dataset's
  position after all, marked as the file's own; whether the opened English
  should be searched by the filter or copied by "Copy English"; whether the
  whole Arabic should be shown beside it; and whether the label should warn
  that the ḥadīth may be the wrong one while 125 stands.

## Answered for the reproduction harness, 2026-11-29

The owner's order for the verse defects the comparison showed: "Fix 119–122
now, the wrong-verse one first. References must be matched to segments by
position in the selection, not handed out in order; a segment whose
quotation doesn't match its reference's text gets no English, only the Arabic
and a note. Fetch multi-verse ranges verse by verse. Add checks covering the
37 cards from the comparison." The questions the work raised were answered by
the session that runs the harness, **on the owner's behalf, so he can
object**; each is recorded here with what it decided.

- **119. Where the fold lives.** `quranFold` moved unchanged from
  quran/quranIndex.ts into lib/arabic.ts (still exported from quranIndex):
  retrieval/ needs it to check a verse's text, and quran/ already imports
  retrieval/narrator, so importing quran/ from retrieval/ is a cycle the layer
  check refuses.
- **119. When a quotation "matches its reference's text".** The words of
  the segment and of the verse are aligned word by word (longest common
  subsequence of their `quranFold`ed words, «يا أيها» joined as the muṣḥaf
  writes it), cut into clusters where two aligned words are more than 3
  apart, and the cluster with the most aligned words is kept.
  It matches when the cluster has at least 3 aligned words at a density of at
  least 0.6 (three words in order never matched by chance on the 181 cards;
  under six in ten is commentary with some of the verse's words); or two
  words adjacent both in the segment and in the verse, with at most 4 other
  words in the segment («خذ العفو» under «فقوله تعالى»; two words prove
  nothing inside a longer passage); or the whole of a verse of one or two
  words. A cluster under half of the segment's words must also be marked as
  a quotation, bracketed or vocalised (half its letters marked): a few words
  of a verse woven into commentary are an allusion. The numbers are
  constants in retrieval/verseFit.ts with these reasons beside them.
- **119. What a segment is given.** The detected verses under its words,
  most words first, then the model's reference; an ambiguous detection (the
  same words elsewhere in the muṣḥaf) after the model's, so it yields when
  the model's fits too. The first that fits is shown. None fits: the Arabic,
  no English, no reference above it, and a note that the words do not match
  the reference, under the card's amber "Translation unavailable", which
  stays (no change to the card's markup). A reference that cannot be fetched
  keeps the "could not be retrieved" note.
- **119–122. Cards already stored are left as they are.** A card made
  before these fixes keeps its verses until it is retranslated
  (Retranslate): the cache key is unchanged, so selecting the passage again
  serves the stored card, wrong verse and all. The stored card does not hold
  the model's segments as they came back, so it cannot be enriched again.
- **119. The prompt is unchanged.** The model is still told the detected
  references as one list, the selected blocks' whole (check Q identical).
  Only the enrichment uses places.
- **120. How a range is shown.** One verified segment per verse, in
  order, each fetched by itself; a verse is shown only when at least two of
  its words (all, for a verse of one) are in the quotation; at most 10
  verses a reference. A passage is shown only when every verse of it was
  fetched: one that fails leaves the whole segment its Arabic and the "could
  not be retrieved" note, rather than English under some of its words and
  none, unexplained, under the rest (phase 1 had proposed cutting the words
  at each verse; it is not needed for this and was not done).
- **121. A verse left in the model's prose.** Only a detection the book
  marks as a quotation (bracketed, or vocalised: half its letters or more
  marked) is acted on. The prose that is the quotation and at most 4 other
  words becomes a verse segment. Woven into longer commentary, the prose and
  its model English stay, with a note saying so, and the verse's verified
  segments are inserted after it, with the muṣḥaf's text. The unmarked
  phrases, mostly 4–5 words and often not quotations, are left as they are,
  with no note.
- **122. What a verified verse shows.** The book's own words it stands on,
  not the muṣḥaf's text (the verse's sheet shows that): nothing the segment
  covered leaves the card. A run of 8 words or more beyond the verse is its
  own segment, the Arabic and a note; fewer (a lead-in, a citation) stay with
  the verse. The card's coverage is measured after enrichment, on the
  passage's words as the card holds them: a verse shown after its prose (121)
  is left out, and a ḥadīth is measured as the model gave it, since
  sunnah.com's whole text may replace its Arabic (`arabicForCoverage`).
- **Open for the owner: part of a verse.** A verse segment that quotes part
  of a verse shows the whole verse's verified English, as before. 115 decided
  the opposite for part of a ḥadīth. Whether verses should follow it is his
  to say; nothing here changes it. *Answered by the owner's order of
  2026-11-29: verses follow it (132, "Answered for the verse fragments"
  below).*

## Answered for the verse fragments, 2026-11-29

The owner's order (items 1 and 2 of three): part of a verse treated like a
ḥadīth fragment, and the model's own rendering of a verse woven into its
prose marked as the model's. The rules below were chosen by the session
that implements it, **on the owner's behalf, so he can object**; each
replaces the item "Open for the owner: part of a verse" above where it says
so.

- **132. When a verse is quoted in part.** When any word of the verse lies
  outside the stretch the quotation quotes (inside the stretch, up to three
  unpaired verse words in a row are allowed, for spellings that differ; a
  quotation that leaves out three middle words reads as whole) (retrieval/verseFit.ts
  `quotedShareOf`, `VERSE_PART_BELOW`): measured on the verse's own words
  (those with letters; the bundled muṣḥaf writes a tanwīn alif apart as a
  word of its own), from the first word the alignment pairs to the last,
  the pairs cut where they jump along the verse, each end carried on over
  words that agree without wāw and yāʾ. Not 115's 0.9: that margin is for a
  dataset that words a ḥadīth otherwise; a verse is compared with its own
  text, and at 0.9 11:65 quoted without «فعقروها» would show the English of a
  clause the book does not quote. On the 181 cards: 158 of 280 verse
  segments are parts, 122 whole; none read wrong by hand (FOUND_ISSUES 132).
- **132. What a part shows.** The book's words, no English, no source, the
  verse's reference, «Part of 9:40. The English of the whole verse is not
  shown under part of it.», and 128's button "Show the full verse", closed by
  default. Open: «The whole of Qurʾān 9:40», a sentence that it is the whole
  verse and not a translation of the quoted words, whose English it is, the
  verse's muṣḥaf text and its verified English. The muṣḥaf text is shown
  (128 leaves a ḥadīth's Arabic out): a verse is short, and beside it the
  English reads as the whole verse's. A range is measured verse by verse.
- **132. A verse shown after the prose that quotes it (121) is unchanged.**
  It is the whole verse in the muṣḥaf's text, so its English is of the words
  it shows, part or not of what the prose quotes (20 of 32 on the 181 cards
  are quoted in part there).
- **132. On device the same rule.** A detected verse whose selected words
  hold part of it is cut per verse: whole verses as before, the part the
  book's words with the bundled English behind the toggle.
- **132. Stored, and as 128.** `partOf` on a verse segment (its reference)
  and a new optional `wholeVerse`; no cache key, schema or prompt change;
  cards made before keep the whole verse's English until retranslated; the
  filter and "Copy English" leave the hidden verse out.
- **133. Where the model's wording of scripture is in its English.** Found
  only by the quotation marks the model carries over from the book, matched
  in order when the Arabic and the English hold as many quotations (three
  words or more; citations, glosses after Arabic words and square brackets
  aside); anything else marks the whole English of the segment. No prompt
  change. On the 181 cards: verses 11 exact, 12 whole of 23; ḥadīth 35 exact,
  16 whole of 51; every exact span read right by hand (FOUND_ISSUES 133).
- **133. The style and the label.** An exact span: italics and a dashed
  underline; a whole segment: italics and a dashed line down its left. The
  label under the English names the style and the scripture: «In italics,
  dashed underline: the model's wording of 9:40; verified translation
  below.» / «Dashed line: this English is the model's and may hold its own
  wording of 9:40; verified translation below.» The 121 note on the segment
  stays.
- **133. Ḥadīth wording in prose.** It exists (52 runs in 51 segments of the
  Gemini cards, 33 in 32 of the owner's). A run between ((…)) or «…» of three
  words or more in a prose segment is marked as the model's wording. Named
  after a ḥadīth segment of the same card whose words it is and whose English
  is verified, with «verified translation above/below»; otherwise «a quoted
  ḥadīth or report; no verified translation is shown». No new lookup
  is made for it, and no verified ḥadīth segment is added (121 adds verses;
  that is not asked here). The same on device, where these quotations reach
  the on-device model.
- **133. Left as 121 decided:** unmarked verse phrases in prose get no mark.

## Decided for 125, 2026-11-29

The owner's order (item 3 of three): "125, the matcher choosing the wrong
ḥadīth (at least 10 of 3,459): list the cases you can find, and fix what's
fixable. Where the choice stays uncertain, show "Show the full ḥadīth" only
when the match is confident; otherwise show the candidates' numbers and let
me pick, rather than opening one that may be wrong." The rules below were
decided by the session that coordinates the work, **on the owner's behalf,
so he can object** (FOUND_ISSUES 125 has the measurements).

- **What the search chooses does not change.** No rule was found that makes
  any of the ten wrong choices right without loosening `MIN_MATN_WORDS`; the
  ones measured and rejected are listed in FOUND_ISSUES 125.
- **Confident means eight.** A part found by its text keeps "Show the full
  ḥadīth" only when the chosen matched at least eight matn words that are not
  the narrative formula (`CONFIDENT_PROOF_WORDS`), no candidate of another
  family matched within two words of it (`CONFIDENT_MARGIN_WORDS`), and no
  Riyāḍ or Forty citation confirmed by the quoted words names another ḥadīth.
  Eight, not six: at six two of the ten wrong choices stayed confident, and
  at eight all ten fall to the picker. The cost on the owner's cards: 29 of
  the 96 parts with a toggle offer candidates instead, all of them right
  choices by reading.
- **Short quotations.** Found by a cited number, a part is confident only
  where the citation is confirmed by the entry's own words inside the cited
  collection's window. Every short-quotation match meets that today
  (`chooseShortQuote` accepts nothing outside the window); the test stands so
  that a wider search cannot open one found far from its citation.
- **Numbers.** A candidate shows its collection and number where the
  collection's numbers are citable (Riyāḍ, the Forty), and six words of the
  dataset's own Arabic. Where they are not, it shows «position N in the
  file» in muted text, never as a citation.
- **Storage.** `hadithChoices` and `hadithPicked`, optional fields of a card's
  segment; no schema change. The pick is kept on that card only, is lost when
  the card is retranslated, and a shared chapter shows it labelled as the
  owner's choice. The uncertain part's stored note says the search could not
  identify the ḥadīth and names the candidates as a part note names a ḥadīth,
  so an older build, which knows no buttons, reads it correctly.
- **Left as they were**, not asked: a whole ḥadīth found with a choice that is
  not confident shows its English (46 of 1,428 such whole-block matches on the
  owner's sharḥ; none on his cards); the sheet a tap opens still shows the
  ḥadīth the search chose.

## Decided for the ḥadīth numbering order, 2026-11-30

The owner's order of 2026-11-30 (items 1, 2 and 4; item 3 is another
session's). The rules below were decided by the session that implemented it,
**on the owner's behalf, so he can object** (FOUND_ISSUES 135 onward has the
measurements).

- **Which numbers line up** (135). Measured on his books and cards: Riyāḍ,
  the Forty, Abū Dāwūd, an-Nasāʾī and Ibn Mājah land within ten of their
  ḥadīth in the file; Bukhārī, Muslim and Tirmidhī do not. Mālik and Aḥmad
  have no evidence and are treated as not lining up, with no tiebreak: left
  as they were. an-Nasāʾī's and Ibn Mājah's verdicts rest on one citation
  each and the files' counts.
- **"The cited number only as a tiebreaker"** (135) is read as: the number is
  carried to where it lands in the file (Bukhārī's existing window, Tirmidhī
  +100, Muslim along measured pairs ±75) and used there for two things only,
  to refuse a family nowhere near it, as before, and to choose between
  families the words fit equally when exactly one lies there. Not "accept any
  family the words are unique to": measured for the short-quotation plan
  (M2), a unique short phrase with no number is the wrong ḥadīth about as
  often as the right one.
- **A tie a number broke is offered, not opened** (135): the chosen and the
  nearest other, two at most, to pick from (the owner's item 4 wording),
  whole or part. Only on the card path; the sheet and on device keep the old
  rule. Where numbers line up the earlier answer stands (the number never
  chooses between two).
- **Muslim's pairs are kept in the code** (135): thirteen pairs of numbers,
  a printed ʿAbd al-Bāqī number and a file position, measured on the owner's
  al-Minhāj. Numbers only, no text of either; the alternative, a scale
  factor, misses by 104 at the median.
- **The card's and the passage's context** (136). "A neighbouring segment of
  the same card or block" is read as: another ḥadīth segment of the same card
  identified with confidence, and the numbered matn blocks the selection holds
  or follows (the last before it, not stopped at «[الشرح]»). Only for books
  whose numbers line up with their collection's file. A neighbour that is
  only offered among candidates gives no context. Order: a ḥadīth in a
  collection the segment cites, then the passage's, then the card's nearest.
- **What "contains this quote" means** (136): the quotation's words, folded
  as a short quotation is, consecutive in the ḥadīth's matn, at least three
  words and twelve letters (the short quotation's floor), and two words not
  the narrative formula nor «الله», «تعالى», «عن» and the like. Not "the
  words in order with gaps": a three-word
  phrase scattered through a long matn proves nothing. Context also settles a
  part 125 offered among candidates (14 on the stored cards).
- **What is offered** (137): two at most, each with an English, only where
  the search had exactly two contenders, each matched on six words past the
  narrative formula; a short quotation's two only where one lies where the
  cited number lands. Never a ḥadīth's English until it is tapped, labelled
  «your choice» as 125's picks are.
- **The confirmation's key** (137): book id, the block that holds the quoted
  words, and the words folded, not offsets (the model's segments and
  brackets differ between two cards over the same words). Shown on every card
  of the book whose segment offers the confirmed candidate; written onto no
  card but the one tapped. Per book, in the work backup and the tablet
  transfer; a shared chapter carries none.

## Decided for 138, 2026-11-30

The owner's order of 2026-11-30, item 3: "Verified excerpt for parts, as
asked before: the model picks the sentence span of the verified English that
matches the quoted Arabic; accept it only as a verbatim substring; show it
inline labelled "excerpt from <collection> <number>"; the full ḥadīth stays
behind the toggle. The model selects, never writes. Test on B." No earlier
request for it was found (FOUND_ISSUES, DECISIONS, docs/plans, the harness's
results), so his words here are the wording. Decided by the session that
coordinates the work, **on the owner's behalf, so he can object**
(FOUND_ISSUES 138 has the measurements):

1. **Who chooses.** Claude Haiku 5.5 whenever a Claude key is set, whatever
   the card's provider; otherwise the card's own Gemini model on its key;
   nothing on device or offline.
2. **Sentences.** The units are the English's sentences, as the owner wrote,
   the narrator's line one of them; no cut at «;» or a comma. Measured in
   phase 1 on the 67 confident parts of the stored cards, by where the
   quoted words lie: a span of sentences was a median of 40 words, of
   clauses 27; B's sentence is 54 words, the five pillars, for eleven quoted
   words.
3. **An uncertain part** (125, 137) asks nothing at translation; when the
   reader picks or confirms a candidate, that candidate's excerpt is asked
   for, checked the same way, and kept on that candidate on the card.
4. **"Copy English" and the panel's filter** take the excerpt, with its
   label «Excerpt from …: …». 128's rule for the whole ḥadīth behind the
   toggle stands.
5. **The excerpt's cost is the card's**: added to `costUsd`, priced by its own
   model; the session counts each request under its provider.
6. **The harness's live cases** are in `local-data/cases.json`, a new kind
   `excerpt`.

Decided by the implementing session, within those, so the owner can object:

- **What "verbatim substring" means.** The model answers with two sentence
  numbers; the excerpt is the app's slice of the stored English between
  them, so it is a substring by construction, and is checked to be one all
  the same. Nothing is normalised at the check: the stored English is
  `composeEnglish`'s (white space collapsed to one space, ends trimmed, a
  trailing « .» dropped when it was composed), and only the slice's own ends
  are trimmed.
- **The checks that keep a choice.** Not the whole English (the toggle shows
  that), not the narrator's line alone, at most 2.5 English words per quoted
  word plus its longest sentence (Riyāḍ's English has 1.49 words per Arabic
  word at the median, 2.15 at the 95th centile), at least half a word per
  quoted word (so a few sentences of a long quotation are not shown as all
  of it), and within 0.15 of where the quoted words lie, by share of the
  matn after its chain and of the English after the narrator's line, since
  the dataset gives neither text sentence by sentence. The last two were set
  from the live run (FOUND_ISSUES 138): a sentence beside the place, and a
  chain of 44 words, put right sentences outside a narrower test.
- **When nothing is asked.** An English of one sentence after the narrator,
  quoted words the app cannot place in the Arabic, a part not identified on
  this translation's own answer (a stored card is not reworked: cards made
  before keep no excerpt until retranslated), and a retranslation whose
  replaced card has the excerpt for the same ḥadīth and words.
- **One try, twenty seconds.** No SDK retries for the excerpt; the card waits
  at most 20 s for it, and is stored without it after.
- **How it is shown.** Directly under the book's Arabic, in the verified
  English's style (none of 133's marks of the model's wording), with the
  dataset's chip and a line that the model chose the sentences and wrote none
  of them. A non-citable collection is named without a number, as the note
  names it.

## Explain via library sources, 2026-12-01

The owner's order "Explain via library sources — Shamela MCP + turath behind
one interface" (branch `claude/turath-explain`), read against the source
spike's findings (`local-data/results/sources.md`, 2026-11-30). Where the two
differed, the owner answered before anything was built:

- **turath.io is left out for now.** Its API sends CORS headers only to its
  own app and has no terms, so reaching it would mean routing around that
  choice through our Worker. `LibrarySource` keeps the shape a `TurathSource`
  needs (search, open pages, printed page, quote check), so adding it later is
  a class and a table entry, and Explain does not change; turath then becomes
  the first source, once Nuqayah answers.
- **Shamela's MCP server through the Worker**, the `/shamela-mcp` route
  (POST only; `Origin` never forwarded, since the server refuses any request
  that has one).
- **No database change.** The spike found the same book and page ids on all
  three libraries, so no id mapping is kept; turath's printed-page index,
  the one thing worth caching, is moot without turath.
- **With Shamela the only outside source:** own books first; `find_scoped`
  with `book_ids` whenever the book or author is known; every page opened and
  every quotation checked locally, since Shamela has no quote check.

Decided by the implementing session, within those, so the owner can object:

1. **Shamela's instructions to an LLM are not passed on.** Its `initialize`
   returns about 4 KB of Arabic answer-writing guidance and every search a
   `notice`; Explain's model sees only page text, under its own rules (only
   the supplied texts, footnotes are the editor's, no references).
2. **Quoted speech in a passage is treated as a possible ḥadīth.** A passage
   from another book has no ḥadīth entities, so every ((…)) or «…» quotation
   of three words or more in its prose is cut out and shown in Arabic with a
   note, never translated. Some of these will be a scholar's words, not a
   ḥadīth; the rule errs toward the scripture rule.
3. **Retry of a failed card that kept a reply makes a new card beside it**,
   so the kept reply is never overwritten; with nothing kept, it runs again in
   place.
4. **Budgets.** At most four pages a source; a page's text at most 6,000
   characters to the model, cut at a sentence (a sentence over 400
   characters is cut at a comma, else at a space); a passage at most twelve
   sentences and at least three words. **Rate limits**, read after the
   review of ccb6f26: the one retry is per source per Explain, not per call;
   it waits what the source asks (2 s when it does not say), and a source
   asking for more than 10 s is not retried, since retrying sooner would be
   working around the limit. The Worker exposes Shamela's `Retry-After`.
   Say if either reading should go the other way.
5. **"Same author first" on Shamela** sends `author_names` with the selected
   book's author as the import recorded him, the death date removed
   («محمد بن صالح بن محمد العثيمين»). The spike never exercised
   `author_names`; Shamela's results name the same author «ابن عثيمين», so
   whether the server resolves the full name is not measured. If it finds
   nothing, the profile's library-wide search follows.
6. **Printed citations resolve against your own books only** (Shamela has no
   tool for it). A citation to a book you do not hold is shown with "not in
   your library"; a bare «(n/ n)» after words is shown with those words as
   its title. A verse range and a bare ḥadīth number are not citations.
7. **References link to shamela.ws.** The reader has no route to a page of
   another book, so a passage from your own books says "your library" and
   links to the same page on shamela.ws; jumping there in the app would be a
   router change of its own.
8. **The passage's own selection is excluded by its blocks only.** Until now
   every block of the selected book that held the phrase was skipped, which
   also dropped the author's other uses of it — the point of "Same author
   first". The own page is built without the selected blocks, and another
   source's copy of a selected page is not opened.
9. **Research profiles live in `AppSettings`** (`researchProfiles`,
   `activeResearchProfileId`), absent until the first save, so the work
   backup carries them as settings and no store was added.
10. **Explain stays on Claude**: three tool requests (search terms, the
    explanation with its picks, the passages' prose). `WEB_SEARCH_TOOL`
    stays: translation's "external lookup" uses it. Old cards keep and show
    their web sources.
11. **Footnote attribution covers Shamela's pages.** Your imported books keep
    no footnotes (the crawl drops them; spike: none in the five exports), so
    their pages have none to attribute.
12. **Passage numbers are the model's.** A passage keeps its place in the
    model's list, so a dropped pick leaves a gap the card names ("[1] has no
    passage") rather than renumbering the rest under the wrong markers.
13. **No caller gives Shamela book ids yet.** The source sends
    `find_scoped` with `book_ids` when asked, but the only "known book" in a
    run today is a printed citation's, and those resolve only against your
    own books, so a cited book you do not hold has no id to scope by. A
    same-author profile scopes by author name instead.

Open for the owner:

- **The staging Worker.** The order says to deploy the route to staging
  only, but there is no staging proxy: `scripts/stage.mjs` points staging
  builds at the production Worker (`hashiya-proxy`). Nothing was deployed.
  Either deploy `proxy/worker.js` from this branch yourself, or say whether a
  separate staging proxy should be made.
- **A turath parser in check V.** The order asked V to run "both parsers"
  over the recordings; with turath out there is one. turath's recordings stay
  in `fixtures/sources/turath/` for when it is added.

## Explain with turath, 2026-12-01

The owner's order "Add turath to Explain" (branch `claude/explain-turath`).

**The owner's decision:** use api.turath.io through our Worker **without
asking Nuqayah first**. Its CORS allows only app.turath.io and it publishes no
terms, so this goes against its stated choice, and it may block us at any
time. If turath objects or blocks the Worker, stop using it. Keep use small
and polite. (This replaces "turath.io is left out for now" above. A request to
Nuqayah was drafted and not sent: `local-data/results/turath-permission-request.md`.)

As ordered: the `/turath-api` route in the Worker, the dev proxy and
`WebHttpClient`, GET only, no Cookie, Origin or Referer, a User-Agent naming
the app and the repository; at most two requests a second, no prefetching or
background fetching, pages and book indexes in memory for the session only, no
store and no `DB_VERSION` change; a 429 or 5xx retried once after its
`Retry-After`, then handed to Shamela with a note on the card. `TurathSource`
(`retrieval/library/turath.ts`): search with book, author and category filters
and stemming left on; pages split at the footnote line, the footnotes the
editor's; the honorific ligatures written out before folding and display; the
printed-page index; the quote check; references to shamela.ws, credited to
turath. Order: your books, turath, Shamela. Book files are not used.

Decided by the implementing session, within that, so the owner can object:

1. **"An exact match was expected"** is read as: a search term of three words
   or more that stands word for word in the selected phrase or the text
   around it. turath counting no page for it beyond the selected pages
   themselves means it has nothing more to show, and Shamela is asked too,
   with a note ("found no page beyond the selection for «…»"). This is read
   from turath's own count per term and the pages of its first results, taken
   before its hits are cut to the limit (the review of ef859fb: a later term
   kept one hit, which could be the selected page). A phrase unique to the
   selected page, as a sharḥ's own wording often is, therefore asks Shamela.
   A term the selection does not quote expects nothing: if turath finds
   nothing for it, Shamela is not asked.
2. **Which profile is descriptive.** Only *Ḥanafī fiqh* is marked: a ruling,
   its evidence and the madhhab's terms are asked from several angles in
   words the books need not share. A descriptive profile asks Shamela first,
   and turath takes over if Shamela fails. *Same author first*, *Ḥadīth
   commentary* and *Language* look for wording as written, where turath is
   strongest (stemming finds a root's forms, which Shamela's search did not in
   the spike). Settings has a "Descriptive or conceptual questions" box per
   profile.
3. **Your own books are always searched,** wherever a profile lists them; the
   takeover rule applies to the online sources only. An online source that
   drops out while opening its pages hands over too: the next online source
   is searched then and opens its share (the review of ef859fb). A source says it is
   local (`local`) and what it suits (`suitedTo`), so `research.ts` still
   names no source.
4. **A 5xx is a new error kind, `temporary`**, given the same one retry as a
   429. Only turath raises it; Shamela's 5xx stays "unreachable", handed over
   at once, as before.
5. **Profiles already saved are not changed.** The seeds list turath; a
   profile you saved keeps its own list, with turath offered as "(not used)"
   to tick. Your settings were not migrated, since they are your choices.
6. **An author scope on turath** needs turath's author id, which only its
   record of the selected book gives (`/book?id=`, a few hundred bytes, kept
   for the session). A selected book turath does not hold has no author scope
   there; the category scope follows.
7. **`checkQuote` is built and checked but not called.** Every passage is
   already sliced from the page turath sent and checked word for word; asking
   turath again would be a request a passage for no new signal.
8. **The ligature list** (`HONORIFIC_LIGATURES`, `lib/arabic.ts`) is exactly
   the eighteen honorific ligatures turath's 9260 file uses, two more than the
   list Explain had (﵎ تبارك وتعالى, ﵏ رحمهم الله). With it, every page of that
   file the import has text for matches the import (check V). Three pages the
   import left empty are FOUND_ISSUES 152.
9. **The Worker's own answers are named as the Worker's.** A deployed Worker
   without the route answers 404 "No route for …": read as "the deployed
   proxy has no /turath-api route yet", not as "turath does not have this
   book", and not kept for the session. Its origin refusal (403) and its
   "could not reach" (502, its own 25 s upstream timeout included) are said
   to be the proxy's; that 502 hands over to the next source at once rather
   than taking a 5xx's one retry, since turath never answered it.
10. **The printed-citation notes** now name the sources asked ("No page with
   that volume and page number in your books or turath.io"), and "nothing was
   found" names only the sources searched, since Shamela is often not asked.

Open for the owner:

- **The staging Worker** (again). The order says to deploy the Worker to
  staging only, but there is still no staging proxy: `scripts/stage.mjs`
  points staging builds at the production Worker (`hashiya-proxy`), and the
  deployed Worker predates both `/shamela-mcp` and `/turath-api` (it answers
  "This proxy forwards GET requests only."). Nothing was deployed. A staging
  Worker would be a second Worker (`[env.staging]` in `wrangler.toml`, its own
  name and KV binding) and `stage.mjs` pointed at it.
- **turath's own books.** turath also holds books of its own, with ids
  outside Shamela's (2000011 on its home page). A hit from one would link to a
  shamela.ws page that does not exist. None was met in the spike; nothing
  filters them.

## Questions from fix batch 2, 2026-11-30

The batch's order: stop on an issue that is something other than its entry
says or needs the owner's decision, write it here, and carry on. Numbers are
`FOUND_ISSUES.md` section numbers.

- **77. Where an unfinished import's staged rows are cleared — answered
  2026-12-01: both (Remove and boot); fixed.** Reproduced as the entry says: on a copy of the
  harness's profile, an import of book 9260 closed mid-way left 357 table of
  contents rows, 3,500 pages and 2,500 blocks under `staging:shamela-9260`,
  which no book lists. The entry leaves the choice to the owner. The
  options:
  1. **Library → Remove clears them too** (`deleteBook(id)` also deleting
     `stagedId(id)`). Always safe, but reaches only a book that is listed:
     a fresh import that died leaves nothing to tap Remove on.
  2. **On boot**, after the database opens, every staged row is removed.
     Reaches all of them, and no import is running in this tab at boot; a
     second tab importing at that moment would lose its staged rows and fail
     its count check, keeping the book as it was (the same as any failed
     import since 24).
  3. Both. *Recommended*: 1 costs nothing, and 2 is the only one that
     reaches every case; a staged copy is at most one book's text.
  The whole-tablet transfer would keep copying whatever is left until then.
  *Correction, 2026-12-01:* option 1's "always safe" and option 2's "fail
  its count check, keeping the book as it was" were not true as written: the
  count check counted the file's lines, not the stored rows, so a sweep or a
  Remove mid-import would have left a partial book marked complete (measured:
  423 of 7,423 blocks). The fix makes them true: `adoptStagedBook` now checks
  the rows it moves and refuses a short copy (FOUND_ISSUES 77).
- **130. Six four-word runs no longer detected — fixed; confirm the trade.**
  Rounding a run's end down to a whole word of the muṣḥaf, as the entry
  proposed, drops runs whose last book word matched only the opening of a
  muṣḥaf word. Over the comparison's 181 cards that is six: two of the dhikr
  «الحمد لله الذي لا يحمد على مكروه سواه» («لا» against «لَمۡ»), two ḥadīth
  wordings («وفي سبيل الله ما لقيت», «في نار جهنم خالداً مخلداً»), and two
  loose quotations of a verse («إذا غشيهم موج كالظل» for 31:32's
  «كَٱلظُّلَلِ», «الذين يقتلون في سبيل الله» for 61:4's «سَبِيلِهِۦ»). The
  first four were never verses; the last two are the price. Rounding the
  start the same way was tried and taken back: it lost quotations that
  leave off a word's prefix («كلمة الله هي العليا», 9:40). Say if the trade
  should go the other way.
- **Step 1. Tapping the highlighted Gemini card while a profile is parked —
  left as it is; confirm.** With Experimental features off, a profile set to
  on-device shows Gemini's card selected, with the note. Tapping that card,
  which looks like doing nothing, saves the profile as Gemini on its default
  model and drops the on-device setting, with no prompt (it is
  `chooseProvider`, as for any card). Choosing a model in the list does the
  same, on purpose. Alternatives: make a tap on the already-running card do
  nothing while parked, or ask first.
- **81. A book added while another is importing — fixed by waiting;
  queuing is the alternative.** Add book's Import is now disabled, with a
  line saying which page of how many the other import is on, until that
  crawl finishes or is paused; nothing is created meanwhile. Under a catalog
  batch that can mean waiting the batch out (it pauses between books only for
  a preview). The alternative is a queue in `Crawler`: Import accepted at
  once, the book created and shown as waiting, crawled after the running
  one — which would also cover 142 (a batch's book started while a hand-added
  one crawls). Say if you want the queue.
- **98. Check U's screenshots on the Windows PC — the DOM part fixed; the
  screenshot part waits for this.** The six DOM captures that never matched
  (`reader-retranslate`, `settings--offline-translation`,
  `settings--offline-downloading`, at both sizes) were not a Windows effect:
  89a124b (2026-11-21) renamed NLLB-200 «— better» to «— larger» and changed
  its size and note, which all six show, and U was not re-recorded. Their
  `.html` lines are re-recorded from this PC (DOM is the same on both
  platforms; it matched for every other capture), with the batch's own
  changes. What remains is every screenshot: of the record's 125 PNG lines, 2 match on
  this PC and 123 differ, because the fonts render differently; and 56 more
  PNGs have no line at all (54 left out by earlier lanes on purpose, 2 for the
  new section), which U counts as differing on every machine, the container
  included, until they are written. So U cannot pass here as recorded.
  The options:
  1. Record per platform: a second manifest for Windows, written here with
     `--write-manifest`, U comparing against the one for the platform it
     runs on. Both must be kept up to date by whoever changes a screen.
  2. Compare screenshots only on the platform the manifest was written on
     (the manifest says which); elsewhere, compare DOM only and say so.
     Cheap, but on this PC U then checks no pixels at all.
  3. Leave it: U is compared with the record only in the container (after
     a `--write-manifest` there, since it fails there too as the record
     stands), and on this PC with a dump of main made here, as lanes have
     done (98's own advice).
  *Recommended*: 2, with the run's summary saying plainly that the
  screenshots were not compared. CLAUDE.md forbids weakening a check to get
  green, which is why this is the owner's call and not done here. Either
  way the PNG lines for the screens whose text changed (onboarding,
  onboarding--claude, reader-retranslate, and since 89a124b the two Offline
  translation captures) and the missing ones need a container
  `--write-manifest`, which this PC cannot make.

## sunnah.com safety fixes, 2026-12-01

The owner's order (key obtained; sunnah.com's terms by email): 116 for the
sunnah.com route, the rate limits, the monthly refresh. Readings taken where
the order left a choice, for the owner to confirm or change:

- **Five a second is a wait, not a skip.** The order says that at the cap
  sunnah.com is skipped for the day and never queued; that is read as the
  daily cap. A sixth request in one second waits for the oldest of five to
  be a second old (under a second, inside the same lookup); nothing is kept
  for later. Skipping it would lose English on any card citing three ḥadīth
  with two collections each.
- **The day is UTC.** sunnah.com does not say whose day; not measured.
- **The count is per device**, in localStorage, carried by the whole-tablet
  transfer like every `shamela-reader.` entry. 4,500 leaves 500 for other
  devices and the harness, which spend from the same key unseen.
- **A refused record's note is on the card only when the card ends without
  English.** Where a later citation or the imported dataset gives English,
  the refusal is only in the retrieval log. A refused record stays in the
  cache: it is sunnah.com's ḥadīth at that number, only not the one quoted.
- **An agreeing record's Arabic still replaces the book's on a card**, as
  before; whether a record fetched by number should replace the book's
  Arabic at all is the open half of 116.
- **A stale record that cannot be refreshed is still shown** (offline, no
  key, at the cap, or the fetch failed): the refresh happens on the next use
  that can make it. Without a key, a record past 30 days is never refreshed;
  whether it should then be hidden is the owner's call.

## The proxy in code, with a staging copy, 2026-12-02

The owner's order "PROXY WORKER: put it in code, with a staging copy" (branch
`claude/proxy-config`). No route in `proxy/worker.js` changed.

As ordered: `proxy/wrangler.toml` holds production (`hashiya-proxy`) and
`[env.staging]` (`hashiya-proxy-staging`), `ALLOWED_ORIGINS` in `[vars]`,
`keep_vars = true`, a fixed `compatibility_date`; `npm run proxy:stage` and
`npm run proxy:deploy` (which names its target and asks); every proxy command
passes `--config proxy/wrangler.toml`; `npm run stage` builds against the
staging proxy unless given `--production-proxy`. The staging proxy was
deployed and smoke-tested; production was not touched.

Found and decided by the implementing session, so the owner can object:

1. **Production's origins were five, not four.** Its live version
   (2026-11-18, read with `wrangler versions view`) allowed
   `https://hashiya-staging.khacha329.workers.dev` besides the four this file
   listed; all five are kept.
2. **The staging site lives at `khacha329.workers.dev`.** This account's
   subdomain is khacha329 (wrangler prints it); the staging site answers only
   there, and `hashiya-staging.khacha.workers.dev`, the origin the order
   named, answers Cloudflare error 1042. The staging proxy allows both
   spellings; `stage.mjs` now names khacha329 for the site and both proxies
   (production's still answers on both).
3. **Staging has its own transfer storage**, a new KV namespace
   `TRANSFERS_STAGING` (`80df435ad5444b01b57efd5978d917c3`), bound as
   `TRANSFERS`: environments do not inherit bindings, and sharing
   production's would put staging's pieces in production's storage.
4. **`keep_vars` is top-level only.** wrangler refuses it inside an
   environment ("Unexpected fields"), so the one top-level line covers both.
5. **`proxy:deploy` has no flag to skip its question** and refuses without a
   terminal; production deploys are a person's act. Its refusal path was not
   run here (the session's permissions do not run a production deploy
   command at all), only read.
6. **The staging site's deploy names its config too.** `stage.mjs` now
   passes `--config staging/wrangler.toml`, so neither Worker's deploy
   depends on the folder it runs in.
7. **`check.ps1` fails two checks on production and staging alike**
   (FOUND_ISSUES 153); the routes themselves answered in the smoke test.

## Decided for Lecture mode, 2026-12-01 to 2026-12-02 — awaiting the owner's word

The owner's request of 2026-12-01 (docs/plans/lecture-mode.md, Goal) asked for
the feature and said to merge it to main when green. Where it left a choice,
the session that built it chose as below, **on the owner's behalf, so the
owner can object**; each can be reversed in its own change. D-numbers are the
plan's Design decisions, Q-numbers its questions.

- **D1 / Q1. A quick translation is the card's cloud pipeline, not
  `segmentSelection`.** The spec said "segmentSelection cuts scripture before
  translation"; in the code only the on-device path calls it. A cloud card
  sends the passage whole and cuts scripture after the answer, in
  `enrichSegments`: verses and ḥadīth replaced by their verified text or
  "translation unavailable", the model's wording of scripture woven into
  prose kept and marked (FOUND_ISSUES 133). Quick translations do exactly
  that (`translateOnCloud`), so they follow the same rule as a card.
  *Alternative*: pre-cut with `segmentSelection` and send only the prose — a
  pipeline no card uses, on the parked on-device path.
- **D2.** Quick translations are `TranslationCard`-shaped rows in their own
  store, keyed by `cacheKeyFor` unchanged with the quick provider and model;
  the active profile's prompt and glossary. *Alternative*: a seeded Lecture
  profile.
- **D3.** Study / Lecture is kept per book on this device in localStorage, in
  the whole-tablet transfer, not in the work backup. *Alternative*: a field on
  the `positions` row. (FOUND_ISSUES 156 is its one edge.)
- **D4.** Which paragraphs are open is kept in memory only: after a reload
  every paragraph is closed and rows are their estimated height (trap 7).
- **D5.** A tap waits 300 ms, so a double-tap never opens and closes a
  paragraph; entity taps go through the same wait in Lecture. The delay's feel
  is the owner's to judge on the tablet.
- **D6.** Selection is off by CSS in Lecture (the quick translation too), and
  double-tap finds its word by measuring the text under the finger
  (`wordAtPoint`, rect walk only, nearest line within half a line).
- **D7.** Translate ahead starts from the last paragraph tapped open, one
  request ahead at a time, within the table-of-contents node (or up to the
  next heading). A paragraph tapped while its own request ahead is loading
  stops that run, so the paragraphs after it wait for their own tap.
  *Alternative*: start a run when that loading row completes.
- **D8.** A card of the same paragraph on the same model is shown in place of
  a quick translation, never copied.
- **D9.** Keep as card copies the row; the quick row stays.
- **D10.** The Quick tab is a fourth button, not a saved panel scope; offered
  in Lecture and in Study where the book has quick rows; never in a shared
  chapter. A card made active leaves it — also the card already active,
  which in Study now scrolls the panel to that card again.
- **D11.** Quick and vowelling requests count in the same session line (which
  says "translations" for requests: a vowelling is counted as one).
- **D12.** Machine vowelling is all or nothing per paragraph, stored on the
  quick row only when accepted; a discarded one is kept in memory with its
  reason and asked again after a reload.
- **D13.** Both settings in Settings → Reading; Machine vowelling inside
  Experimental features.
- **D14.** The `quickTranslations` store, DB version 14: per book, kept when a
  book is replaced, in the work backup and the whole-tablet transfer, never in
  a shared chapter; not counted in "Restored N card(s)".
- **D15.** No Gemini key: Lecture mode says so and asks nothing; it never
  falls to the profile's provider.
- **Q2.** The Quick tab has Delete (one tap, as a card's).
- **Q3.** Requests ahead use the same fallback chain as a tap, the
  cross-provider switch included, so a busy Gemini can hand one to Claude
  Haiku (paid) when that switch is on.
- **Q4.** Machine vowelling must keep every haraka the paragraph already has.
- **As built: the inline view leaves out a prose segment's Arabic** (it is the
  paragraph above); a verse, ḥadīth or poetry segment keeps its words.
- **As built: a paragraph that is entirely a verse** is tapped for its sheet
  (the tap lands on the verse), not for a quick translation.
- **As built: what machine vowelling may add.** Only the harakāt — tanwīn,
  fatḥa, ḍamma, kasra, shadda, sukūn — **and the dagger alif (U+0670)**, which
  vowelled print writes in هٰذا and ذٰلك. Every other mark (honorific signs,
  pause marks, ۞, a combining hamza NFC does not compose) counts as a letter
  and fails the check, and so does a letter given two vowels by the model.
  *Say if the dagger alif should be refused too.*
- **As built: what machine vowelling leaves as printed.** Besides the marked
  verses and ḥadīth (entity ranges), the book's own printed verse text and
  quoted prophetic speech (block spans `quran` and `quote`), so a quoted lemma
  in ((…)) is left unvowelled too. Nothing is vowelled before the book's
  entities have loaded.
- **For item 98's container `--write-manifest`.** This branch re-recorded
  only `.html` lines on the owner's PC, so these PNG lines are out of date or
  missing and need the container run as well: settings--reading,
  settings-tab-reading, settings-proxy-tab-reading (the Reading section's two
  new controls); settings--experimental-features, settings-tab-about,
  settings-proxy-tab-about (the list's new line); reader-header, reader-page,
  reader-page-cards (the Study / Lecture switch); and the new reader-lecture,
  reader-lecture-vowelled and reader-quick-tab — each at 960x600 and 600x960.
- **Where each check the owner asked for lives.** The per-book toggle, the
  translate-ahead limits, Keep as card and the tashkīl letter check (accept,
  reject, skip-scripture) are V sections in `scripts/verify-parsers.ts`. The
  scripture cut in quick translations is check P (`lecture-scripture`,
  `lecture-scripture-verse`: it needs the reader and enrichment, not a pure
  function), and the quick cache's backup round-trip is check D (the work
  backup's export and `import-fresh`, and `import-without-quickTranslations`).
  P and D also cover the rest of what V cannot: translate ahead's stops, the
  Quick tab, machine vowelling through the reader.
- **What changed in Study.** The header's switch; the Quick tab where the book
  has quick translations; and the card panel scrolling again to a card made
  active that already was. Nothing else Study does changed (checks R, S, U, P
  on Study's paths unchanged).

## Sources and Explain, split, 2026-12-02

The owner's order "Split Explain into a free Sources and a paid Explain"
(branch `claude/sources-split`): "what is verified should be free, and what is
the model's reading should be paid for on request and labelled as such."
The rail's Explain is now **Sources**, a card of quotes the app cut from the
pages the profile's sources returned; **Explain** is a button on that card,
one Claude request over its quotes. The old three-request path (search terms,
passages picked from whole pages, the passages' prose translated) is removed.

As ordered: the search box prefilled from the selection and searched only on
the user's confirmation; "Suggest terms" on Gemini Flash-Lite, phrases only;
the search order and handover unchanged; quotes sliced verbatim and checked
as before, referenced from the sources' fields, footnotes labelled, the
shamela.ws link, a source's total where it gives one; "Translate" per quote on
Gemini Flash-Lite with `segmentSelection` first; Explain on the profile's
Claude model else Sonnet 5.5, citing [n], a [n] naming no quote removed and
counted, labelled "Explanation (Claude's reading, unverified)" with its cost,
a paid reply never discarded; paid controls hidden in a shared view.

Read and decided by the implementing session, so the owner can object:

1. **No new store and no version bump.** A Sources card is a new card kind
   (`kind: 'sources'`) in the `explanationCards` store, beside the Explain
   cards made before it (`ResearchCard`). Backup, tablet transfer and shares
   carry it as they carry those rows. A shared Sources card has its
   explanations' and its quotes' translations' cost, usage and raw reply
   stripped, as every shared card's are.
2. **The prefill rule:** the selection's first sentence, as plain letters
   (harakāt, punctuation, brackets and honorific ligatures out; hamza and tāʾ
   marbūṭa as written, since each source folds by its own rules), cut to six
   words. Why six is in `sourceQuotes.ts` (`QUERY_MAX_WORDS`). One phrase per
   line, at most four, searched as typed after the same cleaning.
3. **Where a quote comes from.** For each phrase on each opened page: its
   words in order, a page's word allowed a joined و ف ب ك ل (and li- over the
   article: للنفس for النفس) that the phrase's word lacks; else all its words
   in one sentence. The quote is that sentence, widened by one sentence each
   side while under twelve words, at most two quotes from a page's body and two
   from its footnotes. A page on which no phrase stands gets no quote and is
   counted on the card ("N more pages came back … without holding them word
   for word"): turath stems and Shamela ranks by meaning, and a quote at a
   guess would put words on the card that were never found. The proclitic
   allowance was added when the Q fixtures showed «ومعنى» missing «معنى»;
   nothing else is folded («الحبس» is not «حبس»).
4. **"The same pipeline as Lecture mode's quick translations."** Lecture mode
   (merged into main as PR #42 while this was built) runs the translation card's whole
   cloud pipeline on Gemini Flash-Lite, sending the passage whole and laying
   verified English over the model's afterwards. A quote's translation keeps
   the order's "segmentSelection first" instead: the quote is cut
   (`passageCut.ts`), its ḥadīth pieces go through the card path's
   enrichment (the text search over the imported collections, no sunnah.com
   key and no scope), and only its prose is sent, in one request on the same
   model. What is shared is the model, the cut and the enrichment, not the
   request. One request, no retry; a failure says why on the quote and keeps
   what came back.
5. **"Unidentified ḥadīth"** covers both a ḥadīth the collections do not
   recognise and speech a commentary quotes between ((…)) or «…», which the
   cut treats as possibly a ḥadīth; its note says it may be a scholar's words.
   A part of a recognised ḥadīth keeps the enrichment's note, which names it.
6. **What Explain is sent:** the selection, the profile's focus and answer
   shape, and the quotes, each with its number, book, author and whether it is
   a footnote. Not the surrounding paragraph (the order said "the selection
   plus the card's quotes"). Its tool's one field is the explanation; a title
   or page written in its prose is forbidden by the prompt only, and not
   detected.
7. **Searching again** makes a new draft card beside the searched one: a card's
   quote numbers never change, since its explanations cite them.
8. **Cost.** Suggest terms and Translate are on Gemini, which `models.ts`
   prices in requests (free tier), so their cost is shown as none. Explain is
   one Claude request.
9. **Old Explain cards** are shown as they were and can be deleted; their
   Retry is gone, since the path that made them is.
10. **The rail's Sources is absent in a shared view**, as Translate is: it
    makes a card, and a shared view has no card list to add to.
11. **Suggest terms sends the selection and its paragraph to Gemini as they
    are**, verses and ḥadīth included. The order's "never sent to Gemini" is
    about a quote's scripture, which Translate never sends; Suggest terms
    writes Arabic search phrases only, never English, so no model's rendering
    of scripture comes of it.
12. **From the review of 6cc893c.** A search, a quote's translation and an
    explanation are stored as 'loading' while out, so a closed tab left them
    so for good; they are now read back settled (`settleInterrupted`, on load
    and in a share). Offline, Translate says it needs a connection rather
    than a key. An explanation that cost anything is kept beside its Retry. A
    ḥadīth part the search could not choose for keeps a note naming the
    candidates, since a Sources card draws no picker. "Search differently"
    takes the active profile. `limitCitations` reads ranges and
    Arabic-Indic digits. A verse or ḥadīth `segmentSelection` does not detect
    is sent as prose, now to Gemini rather than Claude: not new, and not
    closed here.

## Decided for Reading mode and vowelling on cards, 2026-12-02 — awaiting the owner's word

The owner's request of 2026-12-02 (docs/plans/reading-vowels.md, Goal), with
its two additions (Keep as card carries the vowelling; Show vowelling), said
to merge to main when green. Where it left a choice, the session that built
it chose as below, **on the owner's behalf, so the owner can object**; each
can be reversed in its own change. D-numbers are the plan's.

- **D1. The saved mode is written `reading`, and `lecture` is still read as
  Reading mode.** Not rewritten when read. *Alternative*: keep writing
  `lecture` forever (an old app version reading a new tablet's entry would
  then still see Lecture). Every identifier was renamed too (`'reading'`,
  `inReadingMode`, `readingTap.ts`, `.reader-reading-mode`, the U captures
  `reader-reading-mode*`, the P groups and scenario ids); the plan file
  `lecture-mode.md` and the entries above keep the old name. Check P's
  Reading mode groups still open the book from a `lecture` entry, so they
  show the carry-over through the real reader; check V covers `reading`.
- **D2. No new store, no DB version change.** A card's vowelling is a field
  on the card, `TranslationCard.vowels` (one entry per segment, with its
  source and the segment's Arabic it was made for). The DB stays at
  version 14.
- **D2. Only what is accepted is stored.** A segment left plain keeps its
  reason for the session; a refused machine vowelling is asked again after a
  reload, not on every press (as Reading mode's D12).
- **D3. Verses show the muṣḥaf's own words** — its Uthmānī spelling and
  small marks, not the book's letters with harakāt — for exactly the words
  the card quotes: a word the book quotes without its «وَ» is cut to the
  part quoted; where no clean cut exists, nothing is shown. Found inside the
  segment's reference; without one, only when the words occur once in the
  muṣḥaf. The letters are not compared with the card's (the orthographies
  differ by design); the fold's match is the proof. *Say if the book's own
  letters, vowelled from the muṣḥaf, are wanted instead.*
- **D4. "Identical letters" for a ḥadīth means:** the card's matn, its
  Arabic letters only (spaces, punctuation, digits, tatweel and marks left
  out), is one unbroken run of the source's letters, each the same letter —
  so a matn that is part of its source's text (the source has the isnād)
  qualifies, and أ against ا does not. The harakāt are laid on the card's
  own text (its spacing and punctuation), and a haraka the card already has
  must be the source's too. If the run occurs twice in the source with
  different vowels, nothing is chosen.
- **D4. Where the source's Arabic comes from:** the sunnah.com record cached
  when the card was made; the imported hadith-json entry that
  `findLocalHadith` confirms near the segment's reference. Nothing is
  fetched. A ḥadīth identified by text far from its cited number is left
  plain (FOUND_ISSUES, new). **There is no sunnah.com dump import in the
  app**; when there is, it is one more source in `hadithVowelSource`.
  (Since the sunnah-dump import, 2026-12-03: a dump file is an import like
  hadith-json's, read by the same two routes, named by sunnah.com's number
  and labelled «sunnah.com (data dump)».)
- **D5. A card's prose is checked segment by segment**, not all or nothing:
  a refused segment is plain with its reason and the others are kept.
  Reading mode's paragraph stays all or nothing. Poetry counts as prose.
- **D5. Scripture inside a card's prose** is cut by text: the verse and
  ḥadīth ranges of the card's blocks (Reading mode's
  `blockScriptureRanges`), clipped to the selection, found in each prose
  segment, including a verse's part at a segment's start or end.
- **D6. The Vowels button** is in the card's footer when Show vowelling is
  on and the card is complete, and either new vowelling may be asked for or
  the card has some stored (then it only shows or hides). A card with
  stored vowelling opens with it shown. Shown or hidden per card is memory
  only.
- **D6. In a shared view** the visitor sees the stored vowelling (while
  their Show vowelling is on, the default) and no button at all.
- **D7. Keep as card** lays the paragraph's machine vowelling on each prose
  segment whose letters it holds, labelled with the row's model. Reading
  mode leaves verses and ḥadīth as printed, so there is no verse or ḥadīth
  vowelling on a quick row to copy; the card vowels them from their sources
  (no request) the first time Vowels is pressed.
- **D8. Show vowelling (harakāt)** sits in Settings → Reading, outside
  Experimental features. Off: no vowelling shown on cards or in Reading mode,
  no Vowels button, nothing requested; nothing stored touched. Since it now
  decides display, Reading mode shows a paragraph's stored vowelling while it
  is on even with Machine vowelling off (before, turning Machine vowelling
  off hid it).
- **The vowelling switch's label** reads "Machine vowelling in Reading mode
  and on cards". The owner said "behind the same Experimental features
  switch"; the card's Vowels is put behind Machine vowelling too (which sits
  inside Experimental features), so one switch turns all machine vowelling
  on and off. That also gates the verse and ḥadīth vowelling, which needs no
  model. *Say if Experimental features alone should offer Vowels, with
  Machine vowelling deciding only the prose.*
- **A segment left plain because of a failed request** (a 429, no
  connection) is not asked again until a reload, just as a segment the check
  refused is not (Reading mode's D12 does the same).
- **For item 98's container `--write-manifest`.** This branch re-recorded
  only `.html` lines on the owner's PC, so these PNG lines are out of date or
  missing and need the container run as well, at 960x600 and 600x960: the
  captures named in the Lecture mode entry above, under their new names
  (reader-lecture and reader-lecture-vowelled are now reader-reading-mode
  and reader-reading-mode-vowelled; reader-header, reader-page,
  reader-page-cards and reader-quick-tab show the Study / Reading switch);
  the Reading section's new Show vowelling (settings--reading,
  settings-tab-reading, settings-proxy-tab-reading) and the Experimental
  list's changed line (settings--experimental-features, settings-tab-about,
  settings-proxy-tab-about); and the new reader-card-vowels.
- **Where each check the owner asked for lives.** The rename's carry-over,
  every vowelling source (verse; ḥadīth matched, part, sunnah.com,
  mismatched, absent), prose accepted and refused, the backup round trip,
  Keep as card and the display switch are V sections ("Vowelling on cards",
  and "Reading mode: the mode, kept per book"); the shared view is in V's
  "Shared views". Q records one card prose request
  (`tashkil.gemini.card-prose`). P's group "Card vowelling" presses Vowels
  through the real reader (only the prose sent, the verse from the muṣḥaf,
  hide, Show vowelling off and on). U's reader-card-vowels draws the layer
  and its labels.

## Questions from fix batch 4, 2026-12-02 — answered 2026-12-03

Four choices this batch made or left that you may want otherwise. Numbers
are `FOUND_ISSUES.md` section numbers. The owner's answers, 2026-12-03, are
under each question.

- **156, second half: a deleted book's reading mode.** The restore half of
  156 is fixed (a whole-tablet restore replaces this tablet's reading modes
  with the sender's). The other half, that deleting a book leaves its
  `shamela-reader.reading-mode.<bookId>` entry so the book imported again
  under the same id opens in Reading mode, is left for you, because the
  Library already does the opposite on purpose for the book's place:
  `BookPlacement` outlives `deleteBook` so that a book deleted and imported
  afresh comes back pinned, in its folder and in its place (types/library.ts,
  check L's "deleted and imported again keeping its place").
  - (a) **Keep it, as the placement is kept** (recommended). Deleting and
    importing a book again is how a book is refreshed; it then opens as it
    was read. The entry is a few bytes. Nothing to build; FOUND_ISSUES 156
    is closed as decided.
  - (b) Forget it on delete. Both delete sites (LibraryScreen, Reference
    works) remove the entry, so a book imported again opens in Study, like
    any new book. Small: a helper beside `READING_MODE_PREFIX` in
    lib/localKeys.ts, called at the two sites, and a check in V.

  **Answer (2026-12-03): (a).** Keep the reading mode when a book is
  deleted, as its place is kept. Nothing is built; FOUND_ISSUES 156 is
  closed.
- **104. Check U's PNG lines for the sections it now captures whole.** U
  now lets a Settings section, or a whole tab panel, that is taller than
  Settings' scrolling area spill onto the page for its screenshot, so the
  PNG shows all of it instead of stopping at the area's bottom edge
  (FOUND_ISSUES 104). On this PC that changes 18 PNGs and nothing else
  (all 193 `.html` and the other 175 PNGs byte-identical between a dump of
  main and one of the branch, both made here): at 960x600
  settings--api-keys, settings--glossary--open, settings--glossary--search,
  settings--hadith-source, settings--reading, settings--translation-profiles,
  settings--translation-profiles--claude, settings--what-works-offline; and
  settings-proxy-tab-about, -data, -library, -reading and -translation at
  both sizes. Six of them have a line in `docs/refactor/phase2/markup.sha256`
  (960x600 settings--api-keys, settings--hadith-source, settings--reading,
  settings--translation-profiles, settings--translation-profiles--claude and
  settings--what-works-offline; at 600x960 those six fit and do not change);
  the twelve others have none (left out by earlier lanes). The record's PNG lines were
  written in the Linux container and none of these matched on this PC before
  the change either (item 98), so a hash written here would be this PC's
  renderer, not the record's. The manifest was therefore **not** edited.
  Options:
  1. A container `--write-manifest` (with item 98's list), then keep only
     the PNG lines this change moves, checking the others are unchanged
     there too.
  2. Write this PC's hashes for those six lines now, knowing they fail in
     the container as all PNG lines fail here.
  *Recommended*: 1. Which captures change in the container may differ at
  the margin: the rule is "taller than the scrolling area's visible height",
  and with Linux's font metrics a section within a few pixels of it (600x960
  settings--translation-profiles: 853 CSS px against about 856) may land on
  the other side.

  **Answer (2026-12-03): option 1**, a re-record in the Linux container,
  run by the owner from a cloud session. No PNG hash is written on the
  Windows PC. The exact steps (the command, the PNG lines to expect, and how
  to check every other line is unchanged) are in FOUND_ISSUES 104, "The
  container re-record".
- **100. The session line says "requests", not "translations".** Since the
  fix, the line counts every HTTP request a translation sent (each retry, each
  model the fallback asked), so one translation can be four or thirteen
  requests, and "4 translations" for one would be wrong. The options:
  1. **"N requests"** for the total, as now. *Recommended*: it is what the
     number is, and D11 already counted a vowelling as one. An on-device
     translation, which sends no request, still adds one to the total.
  2. Keep "N translations" as a count of translations (one per card, quick
     row or vowelling, as before), and count requests only in the
     per-provider parts ("Claude: 3", "Gemini: 5 requests"). Two counters
     instead of one, and a failed translation would have to decide which it
     adds to.

  **Answer (2026-12-03): 1, "N requests"**, as built.
- **101. Should a busy or rate-limited half keep the earlier text?** Since
  the fix, a part after a RECITATION split that fails before any whole
  segment came back keeps the earlier replies' text on its error, but only
  when the error is not one the fallback chain acts on (busy, not offered
  to the key, rate-limited, refused key). The chain reads any text on an
  error as output it must not throw away (`providers/fallback.ts`), so with
  the text there a busy first half ended in a failed card showing `[ {`,
  where before another model translated the passage; the review of 101
  narrowed the fix so that never happens. The text of a busy or
  rate-limited half is therefore still dropped, as before. One effect that
  stays: a failed Gemini card that now keeps such text (after a 400, say) is
  kept when the passage is translated again by a new selection or Translate
  all, as any failed card with raw text is (`dropSuperseded`); Retry or
  Retranslate on the card itself still replaces it. The options:
  1. **As now** (recommended for now): nothing the chain does changes; a
     failed half keeps its text only where the card fails anyway.
  2. **Only paid text stops the chain**: a free provider's (Gemini's) text
     and usage ride on every such error and are dropped when another model
     answers, so the card keeps the text when no model answers. A rule in
     `fallback.ts` by `isFree`: a change to the chain you set, for a
     fragment rarely worth reading, so it is yours to ask for.

  **Answer (2026-12-03): 1, as now.** The fallback chain is unchanged.

## Fix batch 3 (scripture and detection), 2026-12-02 — merged on the owner's word; the owner's answers of 2026-12-03 under each question

### 152. Pages 2442–2444 of 9260: shamela.ws serves them empty

**What was found.** Neither the parser nor the crawl lost these pages.
shamela.ws serves `/book/9260/2442`, `/2443` and `/2444` with an empty text
container: the `div.nass` holds one `<p>` with the paragraph's copy button
and no text (fetched 2026-12-02; 2441 and 2445 beside them have their text).
The app's `parsePage`, run on those three responses, returns the right page
ids, ج٤ ص٥٨٤–٥٨٦ and no blocks, which is what the import stored. Shamela's
database has the text: the same responses' `<meta name="description">`
holds each page's opening words (for 2442, the bāb heading and «٩٥٨ - عن
ابن …»). So it is the site's rendering of the page body that fails, not
missing content. turath.io's `/page?book_id=9260&pg=2442` and the desktop
Shamela library's copy also have it. The three empty pages are exactly the
bāb whose title ends «/٠» (2442 opens it, 2445 opens the next), the only
heading in the book that ends that way: a likely cause on the site's side,
not tested.

**Do books already on the tablet need these pages re-imported?** Today no
re-import helps: shamela.ws would send the same empty pages. And Resume
import and Retry failed never touch them even after the site is fixed: the
crawler treats the set of stored pages as its progress and never fetches a
stored page again (`ingest/crawler.ts`), and these were stored, not failed.
Once shamela.ws serves them, only **deleting the book and importing it
again** (or option 1's "Fetch this page again", if built) brings them in.
Deleting a book deletes everything kept per book (cards, marks, Explain and
sharḥ cards, ḥadīth confirmations, quick translations, the reading
position: `deleteBook` in `platform/storage/idbLibrary.ts`). They can be
kept: make a work backup first and restore it after the import. Block ids
are made from the page and the block's place on it, so the restored work
binds to the re-imported book (`importWork`).

**Options.**

1. **Report it to Shamela, and wait** (recommended). The text is in their
   database, so the fix is theirs and the text then comes from the same
   source as the rest of the book. Check V keeps pinning the three pages
   against the owner's export in local-data/, so a fixed import shows there
   once the book is imported again and a new export replaces that file. To
   take the text in without deleting the book, a small "Fetch this page
   again" action on a page with no blocks would fetch it from shamela.ws
   once and store what comes back (one request per tap, no new source).
2. **Fill an empty page from turath.io.** When a page's `div.nass` parses
   to no blocks, ask turath's `/page` for the same page id, make blocks
   from its text, store them, marked as turath's. The proxy route exists
   (Explain uses it). **This changes the owner's turath terms** (DECISIONS,
   "Explain with turath, 2026-12-01"): turath's pages were to be kept in
   memory for the session only, never stored, with no background fetching;
   this stores turath's text in IndexedDB for good and fetches during the
   crawl. If turath later blocks the Worker, the text already filled stays
   and the fallback stops. It would also fire on every page of any book that
   parses to nothing, whether or not that page is meant to be blank, and
   only 9260's page numbering is shown to be Shamela's on turath (check V
   compares turath's book file for 9260, page by page: 3,781 match, these
   three are the import's gap). As a crawl-time fallback it does nothing
   for the 9260 already on the tablet, whose empty pages are stored and
   never fetched again: that needs delete-and-import, or a "Fill empty
   pages" action on the book that runs the fallback over its pages with no
   blocks (three requests for 9260).
3. **Leave it.** Three pages out of 3,784; check V already pins them.

Nothing was built. Check V's line «the pages turath has and the import left
empty: 2442–2444» stays as it is and still describes the import.

**The owner's answer (2026-12-03): option 1.** He reports the empty pages to
Shamela himself. The app gets a small "Fetch this page again" action on a page
with no blocks: one request per tap, shamela.ws only, no turath fill. A plan
first, nothing built: `docs/plans/fetch-page-again.md`.

### 145. How near must the book's word be to join two verse runs?

Detection now joins two verse runs one book word apart when they are
consecutive in the muṣḥaf around exactly one word and the book's word is
at most two letters from the muṣḥaf's (`joinAcrossOneWord`). Letters are
counted after the fold, which drops every alif and hamza («أن» is one
letter, «لما» two, «وإتياء» three): two words of at most two such letters
always join; a three-letter one joins when at least one letter agrees in
place; a longer one must be within two letters. The review asked whether
to require also that fewer than half the letters differ.

Measured on book 9260: with that bound, four joins are lost, each a real
quotation printed with one short word different («في» for 62:10's «مِن»,
«أن» for 2:109's «لَوۡ», «وإتياء» in 24:37, «لما» in 2:134), and nothing
wrong is joined without it. The joined entity takes the book's word into
the tint and names the āyah from both sides.

**Decided here, so the owner can object:** no extra bound (the four are
kept). Say if a short word of the book's own should rather split the
quotation.

**The owner's answer (2026-12-03): accepted as decided** (at most two letters
apart, counted after the fold; no further bound).

### 140. Which run decides the eleven-letter floor?

Since 140, tied runs are compared by the letters in whole words on both
sides. The floor (a run must reach eleven folded letters) is applied to
the longest raw run among those that tie, which is what it was applied to
before (review of 140: applied to the first tie's run, it made a phrase of
ten letters depend on which āyah comes first in the muṣḥaf). The stricter
choice, the floor on the whole-word length, would drop phrases such as «يا
أيها الذين آمنوا» (ten letters) everywhere; they are found today only as
ties, named after the first āyah. **Decided here: the floor as before.**
Say if the stricter floor is wanted.

**The owner's answer (2026-12-03): as before** (the longest raw run among the
tied ones).

### 140. Short words at a verse run's edge: the comparison's two worse cases

Found by comparing the batch's verse detection with its base on book 9260
(FOUND_ISSUES 140, last paragraphs). Ties are now compared without a book
word of two folded letters or fewer at a run's edge. That is any short
word once alif and hamza are folded away, not only particles: «وما», «أن»,
«فإن», «قال», but also «أملا», «أحد», «شيء», «أمر», «إله». It took every
phrase of the commentary that the batch had named after one āyah, as
exact, back to a tie, and about thirty more that the base itself called
exact are gone or ties. Two things are still worse than the base, at the
level of the reader's tint (no card shows anything different):

1. **Thirteen stock phrases are newly detected, as ties** («في سبيل الله
   أو», «في سبيل الله، وما», «بالله واليوم الآخر أن»): four words with a
   short word at the edge, which reach the four-word floor. A partial tint
   where there was none.
2. **18:46 quoted from the start of a block**, whose last word «أملا» folds
   to two letters, is now a tie with 19:76, which differs only in that word.

**Options.** (a) Accept both. (b) Also apply the four-word floor to the
core, so a run needs four words without its short edge words: removes the
thirteen and most stock phrases like them, and loses real four-word
quotations with a short word at the edge (not measured; the owner's open
question on 130's floor is the same kind). (c) Count only one-letter words
as short (fold of one letter): keeps 18:46 exact, and lets «وما», «فإن»
(two letters) decide ties again.

**Recommendation: (a) now, (b) measured as its own change** together with
130's floor question. **The owner accepted (a) and the merge (2026-12-02,
"Yes, merge").** (b) is still open.

**The owner's answer (2026-12-03): (b) is left open**, to be measured later
together with 130's floor question (DECISIONS, "Questions from fix batch 2").

### 116. Six routes that show a whole ḥadīth's English without measuring the share quoted

FOUND_ISSUES 116 lists the routes; the sunnah.com one was fixed on
2026-12-01 (a record must agree with the book's matn). What is left needs
a choice, not a fix, because each measure trades one error for another:

1. **The three-word route at the cited number** (`shortQuoteHolds`): where
   `isnadEnd` leaves three words or fewer of the entry, the share is 1 and
   the three words show the whole English. The entry's suggested fix,
   falling back to the whole entry's length on the short routes, is what
   115's first version did and dropped: it calls a genuinely short matn
   with a long chain («لا ضرر ولا ضرار», four words) a part, and takes its
   English away.
2. **The count of words** (`shareOfMatnByCount`) reads too high when a
   model's segment holds commentary or an unstripped chain, and too low
   when the book opens the ḥadīth with «أخرجه …».
3. **`findLocalHadith` by shingles** asks how much of the book's words the
   entry holds, not how much of the entry the book quotes.
4. **On device**, a cached record or that shingle agreement for an entity
   that is itself a quotation of part of the ḥadīth.
5. **Riyāḍ: card and device disagree.** A card looks by text first and
   called 142 of the owner's 458 low-coverage matn blocks parts (no
   English); on device and on a tap the number route calls them whole.

**Options.**

- **A. Measure the share on every route by `textMatchIsPart`'s two tests**
  (coverage of the matn and count of words), with the short routes keeping
  their own floor. Consistent, and the card and device would agree; costs
  English on blocks that print a ḥadīth shorter than the dataset (the 142).
- **B. Leave the routes, make device and tap follow the card for Riyāḍ**,
  so at least the two paths agree. Smaller; the routes' own errors stay.
- **C. Leave all as it is**, documented.

**Recommendation: A, measured first** on the owner's Riyāḍ sharḥ the way
115 was (the 1,654 numbered matn blocks), with the 142 read by hand before
anything is merged: whether a block that prints two thirds of the ḥadīth
the dataset prints should show the whole English is the question the
owner has to answer, and A makes that answer the same everywhere. Nothing
was built in fix batch 3.

**The owner's answer (2026-12-03): option A, measured first.** Measured on his
Riyāḍ sharḥ the way 115 was, with 20 of the blocks it would turn from whole to
part shown to him (the block's Arabic, the dataset's ḥadīth, the share),
chosen to cover the range, in `local-data/results/116-sample.md`; he decides
from those. No change to the routes is merged before he answers.

### 128. The whole ḥadīth behind "Show the full ḥadīth": what is still open

The toggle was built on 2026-11-28 (FOUND_ISSUES 128) and, since 125, is
drawn only for a confident choice. The entry left these for the owner:

1. **The whole ḥadīth's Arabic.** Only its English is shown and stored.
   - a) Keep it so (today). The Arabic above is the book's words; a tap on
     the ḥadīth in the page shows the whole of it in both languages.
   - b) Store and show the dataset's Arabic under the English. About
     doubles what each part adds to a card (chain included), and a shared
     chapter carries it too.
   - c) Show it without storing it: read from the imported collection when
     the toggle opens (as Vowels does since 160). Nothing grows, but a card
     opened where the collection is not imported shows English only.
   **Recommendation: c**, falling back to (a) silently when the collection
   is not there; it follows the rule that verified text is read from its
   source, not copied into the card.
2. **The number in the heading** for the eight collections whose dataset
   positions are not the printed numbers. Today the heading names the
   collection only. Options: keep that; or print the model's citation
   («cited as 3358») beside it, labelled as the citation, not the dataset's.
   **Recommendation: keep it**: 127 measured the gap (Tirmidhī +70, Muslim
   ×2.5), and a number next to the dataset's English reads as its address.
3. **Open or closed is not stored.** A card drawn afresh is closed (after a
   reload, after turning the tablet). **Recommendation: leave it**; storing
   it would write the card on every tap.
4. **Cards made before 128 have no button** until retranslated. Options: a
   one-off pass that fills `wholeHadith` on stored parts from the imported
   collections (by their `partOf`, through the same search), or leave them.
   **Recommendation: leave them**; a retranslation of the card gives the
   button, and a pass that rewrites stored cards is a migration the owner
   should ask for.

Nothing was built.

**The owner's answers (2026-12-03): 1c, built** (the whole ḥadīth's Arabic is
read from the imported collection when the toggle opens, never stored, and
silently left out when the collection is not imported); **2 keep; 3 leave;
4 leave.**

## sunnah.com dump import, 2026-12-03 — the owner said to merge when green; the questions below still stand

The plan is `docs/plans/sunnah-dump-import.md`, approved on 2026-12-02
("Accept all eleven"; Q7 "normalize"). Each step's decisions and
measurements are recorded there. Two readings were taken where the plan or
the order left a choice, and one part of an issue is left for you.

1. **The age Settings shows is the copy's, counted from the conversion.**
   This departs from the plan's Design 7, which says "the dump's age". The
   dump dates each collection by sunnah.com's last edit to it. In the
   2026-06 dump that is 2020-12-10 for the Forty and 2025-04-27 for Riyāḍ,
   so counted from those dates every collection would read "over 30 days
   old" on the day you download it, and the Forty would for good. The
   converter stamps each file when it runs (`convertedAt`), and Settings
   counts from that, in local calendar days. Converting an old download
   gives a fresh date.
   - (a) **Keep it** (recommended).
   - (b) Count from the dump's own build date, which is in the gzip header
     (2026-06-19 for yours). That is also stale for good while sunnah.com
     does not publish a newer dump. It needs a converter change.
   - (c) Count from sunnah.com's last edit, as the plan worded it.
2. **FOUND_ISSUES 150 is closed as moot; 149 is fixed for the dump's
   collections.** Every collection sunnah.com can be asked for is one of the
   eight converted from its dump, or Mālik or Aḥmad, which are never asked.
   Where the import finds nothing, sunnah.com's record at the same number
   holds the same Arabic, so it could not be shown either. Yet the card and
   the sheet still asked sunnah.com, and spent a request on «Muslim 8» or a
   Forty number. Neither now asks for a collection imported from the dump,
   as for Mālik and Aḥmad. The sheet still asks when you chose sunnah.com as
   the preferred source. **The trade:** for those collections, cards and
   sheets no longer get sunnah.com's later edits to the English since the
   dump (step 1 found them in 7 of 21 saved answers), nor sunnah.com's full
   Arabic over the book's. Converting a fresh dump monthly, as Settings asks,
   keeps the first small. Object if you would rather the API be asked first.
   Both issues remain for a collection left on hadith-json's file, or not
   imported. Say if you want them fixed for that case. Each fix costs
   requests under the daily cap.
3. **FOUND_ISSUES 151: the English copied into cards.** Two of 151's three
   parts are fixed: a visitor's re-fetch of a shared chapter's record, and the
   records whose dates the old merge reset. The third is not. A card keeps
   the English it was given, whether from sunnah.com's API or from its dump.
   Re-importing a fresher dump refreshes the import, not the cards. Work
   backups and shared chapters carry copies too.
   - (a) **Ask sunnah.com** whether ḥadīth English quoted in your own
     translation cards counts as the offline copy their terms ask to
     refresh, and leave the cards as they are meanwhile (recommended). The
     reply to their email is the place.
   - (b) Refresh on use: when a card is opened online, its sunnah.com or
     dump English older than 30 days is read again from the import (by its
     reference, its text confirmed) or from sunnah.com (under the cap), and
     the card rewritten. A part's excerpt is cut from that English, so it
     must be checked again, or dropped. Shared chapters already sent and
     backups already taken keep their copies. This rewrites stored cards and
     needs its own plan.
   - (c) Refresh at a re-import: the import walks every card of the
     collection and rewrites the dump English it can match by `urn`. The
     same caveats as (b), and it covers only the dump's English, not the
     API's.
4. **Check U's PNG lines, and three `.html` lines, need the container.**
   This branch changed seven captures (14 files, both sizes) and wrote their
   `.html` lines from this PC, where they match. Three of them,
   `settings--hadith-english--imported`, `settings-tab-library` and
   `settings-proxy-tab-library`, already differ on this PC from main's
   container-made lines. So a container `--write-manifest` is owed before
   the tag, as it already was for v0.6.34.
5. **The tablet check (M)** before any tag:
   - import the converted files;
   - open a Muslim and a Bukhārī ḥadīth;
   - check that a confirmation made before the re-import still shows on a
     card made after it;
   - check that Settings shows each collection's source and age.

## Dark mode, at merge, 2026-12-04 — the owner's word

The plan is `docs/plans/dark-mode.md` (approved 2026-12-03, "Approve as
recommended"); its "At merge" section under step 7 records how each of these
was built.

1. **The default theme is Light for the first release, so nothing changes
   for anyone until they pick Dark.** It moves to **System after the
   owner's tablet check in daylight and at night** (the plan's step 7). The
   default is `DEFAULT_THEME` in `src/app/theme.ts`, with a copy in the
   pre-paint script in `index.html` (check C fails when they differ). It is
   never stored: `AppSettings.theme` stays unset until a choice is made, so
   changing those two lines moves every device that never chose. A device
   with Light stored keeps Light. While nothing is chosen the select already
   shows Light, so picking Light again stores nothing: a reader who wants
   Light for good picks another option first, then Light. A dev or staging
   origin used before this change may hold a stored System from the old
   default. The same change moves check U's
   `theme-default` and share comparisons (`chosenAgainstSystem`) and check
   R's "no choice stays light" check, which say so.
2. **A shared chapter takes the default too** ("Shares light too"). The
   plan's D6, a share following the visitor's system, returns with the move
   to System.
3. **Both proposed CLAUDE.md rules are accepted**: check C's Commands row
   with the colour-token Style rule (`8ce5da6`), and C before pushing
   (`662040e`).

## Tester bundle: the starter pack parked, 2026-12-04 — the owner's word

The plan is `docs/plans/tester-bundle.md` (approved 2026-12-03).

1. **The starter pack is parked, not merged.** Steps 2a–2c are built on
   `claude/starter-pack` ([#62](https://github.com/khacha329/Torjuman/pull/62),
   now a draft) and their gates passed (check D's pack scenarios, U), but
   neither the tablet run nor the PC run was done.
2. **Testers get a "tester baseline" instead.** The owner prepares one clean
   install (tester books, the resources that may be shared, glossary, a Gemini
   profile; no cards, marks or personal keys) and sends it with the existing
   whole-tablet transfer: Settings → Move to another tablet → Send through the
   proxy, by code. The tester types the code on the first screen. The tester
   guide and the owner's checklist for building the baseline, both step 4,
   are written around this route.
3. **When the pack comes back:** only if testers need packs that cross DB
   versions, or that merge into an install they already use. The whole-tablet
   transfer refuses a different schema version and replaces everything on the
   receiving tablet, which is what a pack was for.
4. **The staging proxy's dev origins are parked with it.**
   [#68](https://github.com/khacha329/Torjuman/pull/68) (now a draft) added
   `http://localhost:5183` and `http://127.0.0.1:5183` to the staging Worker,
   for the pack's tablet run through the relay from the dev server. Nothing
   merged needs it. The staging Worker still runs that branch's
   `ALLOWED_ORIGINS` (deployed 2026-12-04), which is harmless; the next
   `npm run proxy:stage` from main drops the two origins. Production was never
   changed.

## Lecture-mode D5 and D6 changed, 2026-12-05 — the owner's request (selection step P5)

The owner's request of 2026-12-03 (`docs/plans/selection.md`, Goal, item 7;
approved with its answers Q6–Q8): "In Reading mode, tap = translate the
paragraph, long-press = select text", a tap always translating the whole
paragraph, even on a verse, ḥadīth or name, whose details open from inside
the quick translation, and a tap while text is selected only clearing it.
Built on `claude/reading-long-press`. Two of the decisions recorded above
under "Decided for Lecture mode" change:

- **D5** ("entity taps go through the same wait in Lecture") **changes for
  Reading mode**: a tap on a verse, ḥadīth or name there is its paragraph's
  tap, and opens the quick translation, not the sheet. The sheets open from
  the "In this paragraph:" chips under the quick translation (Q8), shown
  whatever its state. The 300 ms wait stays, for the double-tap. Study is
  unchanged: a tap on a marked word opens its sheet at once.
- **D6** ("Selection is off by CSS in Lecture") **is reversed**: Reading
  mode's paragraphs and their marked words select as in Study, so a long
  press brings the native handles, the system bar and the rail, with
  Study's whole list (Q6), marks included (Q7); the margin stays inert. The
  quick translation stays unselectable. D6 had rejected clearing a
  selection on `selectionchange` because the handles would flash; nothing
  here clears a selection a tap did not make. What keeps a long press's
  click and a tap while selected from translating is the controller's tap
  rule (step P4c, `tapAllowed`), not CSS.
- **Double-tap** keeps `wordAtPoint`, now as the fallback of every
  double-tap, in Study too: it takes the browser's word selection where the
  double-tap made one, and the word under the point where it did not, as on
  the tablet (W8 by finger, 2026-12-05).
- **Kept as the fallback, not built**: selection off by CSS with a
  long-press timer of our own that selects with `setBaseAndExtent` (the
  plan's rejected alternative, R2), if W7 shows the native long-press
  misbehaving in DuckDuckGo.

## The default theme moves to System, 2026-12-07 — the owner's word

The owner: "lets make system the default starting theme setting for the
app". Item 1 of "Dark mode, at merge" set Light for the first release
(v0.6.36) and System later; this is that move.

1. **`DEFAULT_THEME` is `'system'`** in `src/app/theme.ts`, and the
   pre-paint script's `fallback` in `index.html` is `'system'` (check C
   holds the two equal). A device that never chose a theme now follows its
   own light or dark setting from the first frame. A device with Light or
   Dark stored keeps it.
2. **Shares follow the visitor's system again**, as the plan's D6 has it:
   a share takes the default, which is now System.
3. **Checks follow the constant.** Check U's `theme-default` and share
   comparisons, and check R's "no choice" check, read `DEFAULT_THEME` and
   expect what it resolves to, so a later move needs no change to their
   code (U's `theme-default--display` lines and the dark PNGs would still be
   re-recorded).
4. **The tablet.** "Dark mode, at merge" tied this move to the owner's
   tablet check in daylight and at night. The owner checked Dark on the
   tablet in DuckDuckGo on 2026-12-04 ("Dark looks right", "Looks good on
   the tablet"); a device that never chose, under System, has not been
   looked at. This move is on the owner's word of 2026-12-07. Still the
   owner's to see: which setting System follows in DuckDuckGo when its own
   theme differs from Android's (the plan's R4), the light manifest splash
   before a dark first frame on a dark tablet (Q9), and the status bar.
5. **Choosing System while nothing is chosen stores nothing**, since the
   select already shows System: such a device keeps following the default
   if it ever moves again. To keep System for good, pick another option,
   then System.

## Shared chapters: updates and āyah ranges, 2026-12-11 to 2026-12-13 — the owner's word

The plan is `docs/plans/share-updates.md` (parts 1–3 approved 2026-12-11,
part 4 on 2026-12-12). Its "Owner's answers" quote each answer in full; these
are the ones that settle how shares behave. FOUND_ISSUES 235–241 are the
plan's.

1. **Q2. One ḥizb at most per link by āyāt**: four consecutive rubʿ, or a
   sūrah that fits within them (corrected by the owner on 2026-12-12 from
   "two rubʿ"). A longer sūrah is shared by ḥizb or rubʿ. Widening by an
   update is held to the same cap. Only āyāt count toward it (2026-12-13,
   "Allow it"). Chapter mode keeps its 40-entry limit.
2. **Q5 (a). The deployed-copy fallback stays**, documented, and the two
   texts that said a withdrawal is immediate are corrected (235).
3. **Q7. History is accepted.** Link holders can read every committed
   version, deleted notes included. The update panel and README say so, and
   "Publish as a new link" is the way to cut them off.
4. **Q9. The rubʿ table comes from Tanzil's metadata**, cross-checked
   against quran.com when built. The owner read and accepted Tanzil's terms
   (2026-12-12) and ruled rubʿ 106 at 15:49. Whether the app must credit
   Tanzil is still open (241).
5. **Part 3, Q17. A visitor's file is tried on the Worker first**, then raw,
   then the deployed copy, with the link unchanged.
6. **Part 3, Q21. The share publishing token is an API key.** CLAUDE.md's
   Never rule names it.
7. **Part 3, Q23. Shares on Cloudflare are kept until withdrawn**, with no
   TTL.
8. **Part 3, Q31. No GitHub contents API** (the plan's P3-D6).
9. **Order (2026-12-13).** Step 9 ("Updated on …" in a shared view) is
   skipped. Part 3 (steps 11–14) is next, on a new branch from main, and
   part 4 is held until the owner says so. This replaces Q44's answer, which
   put part 4 before part 3.

## Claude 5.6 and Fable 5.2, 2026-12-22 — the owner's word

1. **Explain always runs on Sonnet 5.6**, whatever the profile's model. This
   replaces "the profile's Claude model else Sonnet 5.5" (2026-12-02): a
   profile moved to Haiku would have moved Explain with it, silently.
2. **Opus 5.6 runs at high effort**, as Opus 5.5 did.
3. **The default Claude translation model stays Sonnet**, now 5.6, until the
   comparison with Haiku 5.5 on the owner's own cards has been read.

Decided by the implementing session, so the owner can object:

4. Sonnet 5.6 is left at its own default effort, `medium`. Sonnet 5.5's
   default was `high`, so translation and Explain on Sonnet may think less
   than before. Anthropic says to start at `medium` and that levels do not
   compare between the two; nothing was measured here.
5. A reply that ends with the new `schema_enforcement_failed` (Sonnet 5.6,
   Opus 5.6) is a failure with its text and cost kept, never a card, and is
   not resent without being asked.
