# Shamela Reader & Translation Study Tool

A personal Arabic study application for reading Islamic texts from the Shamela
digital library with on-demand, LLM-powered English translation of selected
passages.

Everything runs client-side. There is no backend.

Testing it: testers follow [docs/TESTER_GUIDE.md](docs/TESTER_GUIDE.md), one
page with no keys in it; the owner builds the setup they receive, the tester
baseline sent through the whole-tablet transfer, with
[docs/TESTER_BASELINE.md](docs/TESTER_BASELINE.md).

## Running it

```bash
npm install
npm run dev        # http://localhost:5173, also served on the LAN for the tablet
```

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run verify` | Runs the parsers and the ingest pipeline over real Shamela HTML in `fixtures/`. 70 checks. |
| `npm run glossary` | Merges `glossary-sources/*.json` into `glossary-import.json`, reporting every overridden term. |
| `npm run catalog` | Rebuilds `public/catalog.json` by reading each recommended book's page off Shamela. Needs the dev server running. |
| `npm run attributes` | Turns Yunus Blum's attribute cards into the private file that Settings → Library imports, checking each quote on its page. Needs `local-data/attributes/` ([plan](docs/plans/attributes.md)). |
| `npm run terms` | Turns Yunus Blum's glossary into the private file of technical terms, checking each definition on its page. Needs `local-data/terms/` ([plan](docs/plans/terms.md)). |
| `npm run scholars` | Turns Yunus Blum's tree of scholarship and a hand-made list of short names into the private file of scholars. Needs `local-data/scholars/` ([plan](docs/plans/scholars.md)). |
| `npm run measure:hadith-attributes -- <book> [Bukhari\|Muslim]` | Which attributes a book's ḥadīth reach by their words. Needs the private file and the book's turath file. |
| `npm run measure:attributes -- <book>` | How often the attributes a paragraph's verses prove are what it speaks of. Needs the private file and the book's turath file ([plan](docs/plans/attributes.md)). |
| `npm run build` | Type-checks and produces a production bundle. |
| `npm run typecheck` | Types only. |

`npm run dev` binds to all interfaces, so the tablet can open
`http://<your-machine-ip>:5173`. Because that is plain HTTP rather than HTTPS,
`crypto.subtle` and `crypto.randomUUID` are unavailable there — the SHA-256 and
ID generation are written in plain JS for exactly this reason
(`src/lib/hash.ts`, `src/lib/id.ts`).

## How it fits together

```
src/
  main.tsx, App.tsx  mount, PWA registration, route switch + onboarding gates
  types/             the domain types, one file per area; import `types`
  app/               composition root (AppContext), hash router, PWA update,
                     online state, read-only context
  services/          shared singletons: API keys, retrieval log, activity
  platform/          the two swap points for Capacitor
    http/            HttpClient interface + WebHttpClient (uses the proxy),
                     and proxyUrl, the Worker's address
    storage/         StorageAdapter interface + IdbStorageAdapter, which hands
                     each method to an idb*.ts file: idbSchema (the STORES
                     table and the upgrade), idbWork, idbReference,
                     idbLibrary, idbBackup, idbTransfer, idbPurge
  lib/               pure helpers: arabic, hash, id, saveFile, takhrij,
                     providers, delay, format, gzip
  components/        BidiText
  shamela/           parsers: parseBook, parsePage, structure, quranRefs, urls
  ingest/            importer (metadata, TOC, block building) + crawler
  dictionary/        roots and the root index
  quran/             verse and ḥadīth detection, the bundled muṣḥaf index
  biography/         narrator names and rijāl profiles
  retrieval/         quran.com, sunnah.com, dorar.net, sharḥ, enrichment
    library/         Sources' libraries (own books, turath, Shamela's MCP server),
                     the search, the quotes and their check, research profiles
  qul/               Qurʾān Universal Library resources
  translation/       provider contract, models, profiles, prompt, schema,
                     parsing, Sources' Gemini calls, Explain, word gloss
    providers/       Anthropic, Gemini, and the registry of both
    offline/         the on-device model
  library/           moving a book or a whole tablet, the relay
  share/             encrypted shared chapters
  catalog/           the recommended books and batch import
  madhhab/           which words name a school, and which books show it
  masala/            when a saved masʾala is asked again
  ui/                screens; reader/ and settings/ hold most of it
    review/          the masāʾil due today, one at a time
    kit/             the shared pieces every screen uses
proxy/               the Cloudflare Worker: CORS proxy + transfer relay
scripts/             verify-*, check-layers, build tools
fixtures/            unmodified HTML fetched from shamela.ws (not committed)
```

`IdbStorageAdapter.ts` and the `idb*.ts` files beside it are the only code
that uses the IndexedDB API, and `platform/http/` is the only place that
calls `fetch` through the proxy.
A few modules fetch directly, on purpose, because they need what
`HttpClient` — text `GET`s, and one text `POST` for Shamela's MCP server — does not do or because their host allows
browser requests: the Gemini API (`GeminiProvider.ts`, `qul/compile.ts`;
their model calls go through `translation/gemini.ts`, the key check's `GET`
does not), the
transfer relay's binary `PUT`/`GET`/`DELETE` (`library/relayTransfer.ts`), and
static files — the optional remote catalog (`catalog/catalogService.ts`),
shared-chapter bundles (`share/loadShare.ts`), and the app's own bundled
assets (`qul/seed.ts`, `quran/quranIndex.ts`). Two libraries make their own
requests: the Anthropic SDK calls the Anthropic API from the browser
(`AnthropicProvider.ts`, `explain.ts`, `gloss.ts`, `qul/compile.ts`, each
through the one client in `translation/anthropic.ts`), and
transformers.js downloads the offline model's weights from the Hugging Face
Hub (`translation/offline/OfflineProvider.ts`).

`npm run layers` prints the actual dependency graph by directory. The code is
being restructured into clean layers, one approved phase at a time; the plan,
the rules and the progress log are in [`docs/refactor/`](docs/refactor/), and
the working rules for Claude are in [`CLAUDE.md`](CLAUDE.md).

## Notes on the Shamela markup

Every selector was written against real fetched HTML, kept in `fixtures/`.
What the site actually gives you:

- **Content lives in** `div.nass[data-page-id][data-page-num]`.
  `data-page-id` is the sequential index in the URL; `data-page-num` is the
  printed page (ص), and is `"0"` on front matter with no printed number.
- **Blocks are `<p>` children**, each opening with an empty `span.anchor` whose
  id (`p1`, `p2`, …) is Shamela's own deep-link target, and closing with an
  `a.btn_tag` copy button. Both are stripped; the anchor id is kept.
- **Inline runs use generated classes `c2`/`c4`/`c5`** which are *not* semantic
  and *not* stable across volumes — a verse citation is `c2` with parentheses in
  volume 1 and `c4` with brackets in volume 3. The parser therefore classifies
  runs by content, not by class number.
- **The page count is nowhere on the landing page.** It comes from the pager at
  the foot of any content page, which links to the last page. Book 9260 has
  **3,784 pages**, not the ~2,500 the spec estimated.
- **Volume boundaries** come from the "ج" dropdown: 1, 587, 1201, 1871, 2559,
  3080 for book 9260.
- **The TOC is complete inline** for book 9260 (357 entries). Other books
  leave branches collapsed behind `ajax/titlechilds/{book}/{title}`, which the
  importer expands before showing the confirmation screen
  (`ingest/expandContents.ts`). A branch's own lines can be collapsed in turn
  (al-Iṣāba's people sit four to seven levels down), so every level is
  opened: breadth-first, a level at a time, at the crawl's pace (the
  `RateLimiter`, three in flight, four a second, slowing on a 429, a 5xx or
  a timeout), each branch tried three times, a request with no answer at
  all included (one that still has none fails the whole read and stops the
  branches still waiting, so nothing keeps asking Shamela unseen). Nodes are
  appended in the order
  each level lists them, so a book is numbered the same however the answers
  arrive, and a book whose contents open one level deep is numbered as the
  old one-level expansion numbered it (its stored ids are
  `${bookId}:toc${order}`); depth-first would renumber everything after its
  first nested branch. The expander was `<a class="exp_bu">` and since
  2026-12-03 is `<button class="exp_bu">`; both are read (FOUND_ISSUES 193,
  221). A branch that still fails is counted and shown beside "Index
  entries" on the preview ("n branches could not be read"); reading the
  contents can be cancelled, which brings the form back. It is slow for the
  biographies (the catalog's `CATALOG_ONLY` paragraph has the times), and it
  runs before the preview offers the fast import, which does not use it:
  turath's file carries its own contents.
- **Stored HTML is the `div.nass` container only** (~1.7 KB) rather than the full
  page (~44 KB). The rest is navigation chrome identical on all 3,784 pages, and
  keeping it would put ~150 MB per book in IndexedDB. Re-parsing without
  re-fetching still works.

### Qurʾān appears inline, not as its own block

The single biggest thing the markup forced. A verse is almost never a standalone
paragraph — it sits mid-sentence inside a commentary paragraph:

> … كما قال الله تعالى: (وَإِذْ تَأَذَّنَ رَبُّكُمْ …) (إبراهيم: ٧) . وفي قصتهم …

One `type` per block cannot express that, so `Block` carries an added
`spans: InlineSpan[]` field recording inline runs by character offset. `text`
stays completely lossless — offsets index into it and nothing is rewritten —
while the reader can style verses inline, and citations resolve to `14:7` for
retrieval.

## Things you should know

### Khattab's "The Clear Qurʾān" is no longer retrievable

The spec asks for Dr. Mustafa Khattab's translation. It has been **withdrawn
from the public quran.com API**. Checked against the live API:
`/resources/translations` lists 126 resources and none is Khattab; requesting
its old ID returns HTTP 200 with an empty result rather than an error. It is
absent from quranenc.com and the other open mirrors too — it is exclusively
licensed.

The translation is therefore a **setting**, with the dropdown populated live from
the API, defaulting to **Saheeh International**. If Khattab returns, or you
obtain Quran Foundation credentials that include it, it appears in the list with
no code change. Settings explains this where you choose.

The spec's hard rule is kept either way: when retrieval fails, the verse shows
Arabic with an explicit "translation unavailable" marker. A model-generated
rendering of a verse is never substituted.

### sunnah.com needs a key

`api.sunnah.com` returns 403 without one; there is no open public tier, and
Riyāḍ aṣ-Ṣāliḥīn is not on any open mirror. Put a key in Settings when you have
one. Without it, and without an imported hadith-json file that covers the
ḥadīth (below), hadith segments show the Arabic with an explicit note that no
verified English translation was retrieved — again, never a model-generated one.

The sharḥ's hadith numbering maps directly: `١/٤١٢ ـ` means hadith 1 of the bāb /
412 of the book, and the parser captures **412**, which is what sunnah.com
indexes by.

With a key, three rules from sunnah.com's terms and from FOUND_ISSUES 116
hold wherever its English is shown (card, sheet, on-device cut):

- **Confirmed by text.** A record fetched by the cited number, or read from
  the cache, is shown only if its Arabic agrees with the book's matn by the
  shingle test a hadith-json entry at a cited number passes (60% of the
  book's four-word shingles, at least two). One that does not is dropped,
  logged in Settings → Retrieval, and the next citation is tried; the card
  (on device too) and the sheet say so where they end without English. A
  quotation under four words never agrees here: the short-quotation rule
  needs twenty neighbours fetched to rule out a formula.
- **Counted.** The app sends at most 5 requests a second (a sixth waits for
  the second to pass, inside the same lookup) and 4,500 a day, counted per
  UTC day in localStorage (`retrieval/sunnahLimits.ts`); sunnah.com allows
  5,000, and the key is shared by every device. At the cap sunnah.com is not
  asked until the next day and the card says why. Nothing is queued.
- **Refreshed.** A cached record older than 30 days is fetched again when it
  is in use (a card or a tap) online, with a key, under the cap; otherwise,
  or if the fetch fails, the cached copy is shown. Nothing is fetched in the
  background.

### Ḥadīth English from sunnah.com's own data dump

sunnah.com publishes its database as a dump (`HadithTable.sql.gz`, downloaded
in a browser; its Cloudflare check refuses scripts). On the PC,

    node scripts/sunnah-dump-convert.mjs <HadithTable.sql.gz> <folder> --books <books.json>

writes one file per collection in the shape Settings → Ḥadīth English imports,
for Bukhārī, Muslim, Tirmidhī, Abū Dāwūd, Nasāʾī, Ibn Mājah, Riyāḍ and the
Forty. Importing one replaces that collection's hadith-json file. Mālik is not
in the dump, and Aḥmad stays on hadith-json until its 15 unmatched entries are
looked at. Nothing of the dump, or made from it, is committed.
`docs/plans/sunnah-dump-import.md` is the design and its measurements.

What changes with a dump file:

- **Numbers are sunnah.com's.** A cited «Ṣaḥīḥ Muslim 8» reaches «8a» … «8e»
  and «Ṣaḥīḥ al-Bukhārī 6116» its row, and the ḥadīth is named and linked as
  sunnah.com names it («Ṣaḥīḥ Muslim 8a», `sunnah.com/muslim:8a`). A number is
  still never trusted alone: the text must agree, at the number or within ten
  of it, or found by its text. With a hadith-json file only Riyāḍ's and the
  Forty's numbers are citable.
- **Attributed to the dump**, «sunnah.com (data dump)», with sunnah.com's grade
  where it gives one («Grade (sunnah.com): Sahih»), beside dorar's.
- **Your confirmations are carried** across the re-import: each is matched to
  the new file by its Arabic and renamed. One that cannot be matched is
  dropped and counted, never pointed at another ḥadīth. Make a work backup
  first; Settings says so. Cards made before the switch keep their own pick
  but no longer show a carried confirmation until retranslated. A part's
  «Show the full ḥadīth» on such a card loses the whole ḥadīth's Arabic,
  because its stored English is hadith-json's wording, not the dump's; no
  other ḥadīth's Arabic is shown in its place. Retranslating normally
  restores it, where the part is again found as a part of that ḥadīth.
- **Settings shows each collection's source and age.** The age is counted
  from the day the file was converted. sunnah.com's terms ask that an offline
  copy be refreshed at least monthly, so past 30 days Settings says how:
  download the dump again, convert it, import the files. Nothing is fetched
  for you.

### Ḥadīth English from hadith-json, found by text

sunnah.com's English is also available as the hadith-json dataset, which the
owner downloads and imports in Settings → Ḥadīth English: Riyāḍ, Nawawī's Forty
and the nine books but ad-Dārimī (its file has no English). Nothing of it is
bundled or committed. Mālik and Aḥmad are never asked of sunnah.com: their
editions' numbers differ too much to trust a cited number there.

Only Riyāḍ's and the Forty's dataset numbers are the numbers a book prints
(`citableNumbers`); Bukhārī's drift 286 behind by the end and Muslim's follow
neither the standard nor sunnah.com's. So a number is never trusted alone —
an imported English is shown only when it agrees with the book's own text
(sunnah.com's own English, fetched with a key, is shown by its reference as
before):

- **Cards (cloud translation, Claude or Gemini alike):** the `hadith` segment
  is first looked for by its text in the imported collections — the book's own
  and the ones the model cited, then all of them — and when the text finds
  nothing (or fails, or is ambiguous while the model cited a collection that
  was not searched) the old path runs (sunnah.com, then the cited number
  checked against the text). For Riyāḍ and the Forty the reference shown is
  the matched number; for the other collections it is the collection's name
  with no number, unless the model's number is within ten of the match.
- **Taps and on-device translation:** Riyāḍ and the Forty go by their printed
  number first, then by text if it does not confirm; a sharḥ of one of the six
  main books (recognised by Shamela's «شروح الحديث» category and a title
  fragment) has book-scoped references, so its matns are found by text in that
  one collection.
- **Ambiguity is never guessed:** two different ḥadīth matching the text
  equally well show the Arabic and say so (on a card, unless the model cited a
  collection that was not searched: then the old path is tried). A printed or
  cited number may settle it only for Riyāḍ and the Forty. Two copies of one
  ḥadīth are not two ḥadīth: entries whose Arabic agrees are one family, and
  since FOUND_ISSUES 110 that is asked of the matns as well, each one's chain
  of narrators left out, because Riyāḍ's copy and Muslim's open with
  different chains and fell short of agreeing as wholes. Since FOUND_ISSUES
  123 two matns that are three quarters of each other word for word in
  order (of the longer one) are one ḥadīth as well: the same ḥadīth printed
  twice in Riyāḍ differs by a word every few words, which leaves too few
  four-word runs to agree, and a whole matn block of the sharḥ was refused
  as two ḥadīth. Contenders that are different ḥadīth sharing a sentence
  stay ambiguous. Since FOUND_ISSUES 135 a number cited in Bukhārī, Muslim or
  Tirmidhī may break such a tie on a card, and the card then offers the
  ḥadīth to pick from (below, "Where a cited number lands in the file").
- **Part of a ḥadīth carries no English.** A verified English is of a whole
  ḥadīth. A card segment that holds only part of one shows the book's words,
  the reference, and a note naming the ḥadīth: «Part of Riyāḍ aṣ-Ṣāliḥīn 60.
  The English of the whole ḥadīth is not shown under part of it.», or «Part
  of a ḥadīth of Ṣaḥīḥ al-Bukhārī. …» where the dataset's number is not
  citable. It is a part when it has under nine tenths of the matn
  (`QUOTED_IN_PART_BELOW`): for a short quotation by its count of words
  against the entry's matn, its chain and its closing takhrīj left out; for
  a text match by that count and by the words that matched, both
  (`textMatchIsPart`), because the matched words alone put 458 of the 1,563
  matn blocks of the owner's Riyāḍ sharḥ under the line, 316 of them whole
  by their count of words (counted, not read: ḥadīth the dataset words a
  little differently or prints with a takhrīj).
  On device it is also a part when the selection stops short of the ḥadīth's
  first or last word, or when the marked quotation is itself a part of the
  ḥadīth found for it. No English, because the whole ḥadīth's is not what
  those words say (on one of the owner's cards the same 361 English words
  stood under six quoted ones and again under eleven) and a model's is never
  shown. The
  card shows the note where "Translation unavailable" would stand, since
  nothing failed (`partOf` on the segment). The whole ḥadīth keeps its
  English. A tap is a look-up of the ḥadīth, so the sheet still shows the
  whole of it and says «Quoted in part; this is the whole ḥadīth.», by the
  same test. The
  owner's instruction of 2026-11-28 (FOUND_ISSUES 115), which replaced the
  plan's Q5: until then a part carried the whole English under that
  sentence. Not measured yet: a quotation confirmed only by its cited number
  (sunnah.com's record, or four words and more agreeing with the dataset's
  entry at that number), which still shows the whole ḥadīth (FOUND_ISSUES
  116).
- **The whole ḥadīth is one tap away.** Under the note such a segment has a
  button, "Show the full ḥadīth", closed by default (the card is otherwise
  exactly the one above). Open, it shows the whole ḥadīth's verified English
  under the heading «The whole of Riyāḍ aṣ-Ṣāliḥīn 60» (or «The whole of a
  ḥadīth of Ṣaḥīḥ al-Bukhārī»: the name the note uses, so a dataset's own
  position is never printed as a number), the source it is attributed to as
  on a whole ḥadīth («sunnah.com (via hadith-json)»), and the sentence «This
  is the ḥadīth the quoted words were found in, in its published English. It
  is not a translation of the quoted words alone.» That wording is on
  purpose: the text search sometimes names a different ḥadīth (FOUND_ISSUES
  125), and then it is that ḥadīth's English that is shown; since 125's fix
  the button is there only for a confident choice (next item). The Arabic
  above stays the book's words. Since the owner's answer of 2026-12-03 the
  whole ḥadīth's Arabic stands above its English, read from the imported
  collection when the button opens and never stored on the card: the entry
  is found again (by the part's reference where it names one, by the text
  search, or, for a quotation of three to five words, by reading the
  collection its note names) and taken only when its English is exactly the
  English the part keeps. Where the collection is not imported, or no entry
  has that English, it is left out and the toggle reads as before
  (`retrieval/wholeHadithArabic.ts`). A quick translation in Reading mode
  draws the same toggle and shows it too. The
  English is kept on the
  segment (`wholeHadith`: the text and whose it is), set where the part is
  made and never by a model; a ḥadīth with no English stores nothing and has
  no button, and neither has a card made before this until it is
  retranslated. It is not the segment's English: the panel's filter does not
  search it and "Copy English" does not copy it, open or closed. The button
  is 44 px high and needs no hover. Whether it is open is kept by the card,
  and for a card opened from a margin marker by the popover above its panel,
  because opening it can turn a popover into the bottom sheet, which until
  fix batch 4 drew the card afresh (FOUND_ISSUES 84); the state stayed in
  the popover when that was fixed, so the toggle does not depend on how the
  panel draws. On device the cut keeps the same field, from the verified
  English it already holds for the whole ḥadīth. The
  owner's request of 2026-11-28 (FOUND_ISSUES 128).
- **Only a confident match opens the whole ḥadīth.** The text search
  sometimes names a part after a different ḥadīth (ten of 3,466 choices on
  the owner's Riyāḍ sharḥ, mostly a quotation that opens «قال رسول الله»
  and matched an entry where that formula is read as matn). So a part gets
  "Show the full ḥadīth" only where the choice is confident: at least eight
  of its matched matn words are not the narrative formula, no ḥadīth of
  another family matched within two words, and no Riyāḍ or Forty citation
  its words confirm names another ḥadīth (`TextMatchResult.confident`,
  retrieval/hadithText.ts; `citedElsewhere`, enrich.ts). Otherwise the part
  offers the candidates instead (`hadithChoices`, retrieval/hadithChoices.ts):
  a 44 px button each, with its name (a number only where it is citable),
  «position N in the file» in muted text where it is not, and six of its
  own Arabic words. A tap opens that ḥadīth's English as «your choice»; the
  pick is kept on that card only (`hadithPicked`) and is lost when the card
  is retranslated, and a shared chapter shows it as the owner's. The
  search's choice itself is unchanged, and its note says it could not be
  sure, which is all an older build shows. The owner's order of 2026-11-29
  (FOUND_ISSUES 125).
- **A part shows the sentences of the verified English that hold its
  words.** Under the book's Arabic of a confident part stands «Excerpt from
  Riyāḍ aṣ-Ṣāliḥīn 60» (or «… a ḥadīth of Ṣaḥīḥ al-Bukhārī», as the note names
  it) and the sentences of that ḥadīth's published English that render the
  quoted words, in the verified English's own style, with its chip and a line
  saying a model chose the sentences and wrote none of them; the whole stays
  behind "Show the full ḥadīth". The app cuts the English into numbered
  sentences (the narrator's line one of them; retrieval/excerptUnits.ts) and
  asks a model which run of them renders the quotation
  (translation/hadithExcerpt.ts): its answer is two numbers, and what is
  shown is the app's own slice of the English between them, never text the
  model wrote. The slice is kept only if it is not the whole English, not
  longer than 2.5 words for each quoted word plus its longest sentence, not
  shorter than half a word for each, and near where the quoted words lie in
  the ḥadīth's matn (within 0.15 of the text, measured as a share of the matn
  after its chain and of the English after the narrator's line, since the
  dataset is not aligned sentence by sentence). Asked right after enrichment, whose rule that it
  reaches no model stands, of Claude Haiku 5.5 whenever a Claude key is set
  (about 0.0003 USD a part, added to the card's cost), otherwise of the
  card's Gemini model; never on device or offline, and not where the English
  is one sentence. An uncertain part asks when a candidate is picked, and
  keeps it on that candidate. A retranslation keeps the excerpt the replaced
  card had for the same words. "Copy English" and the panel's filter take the
  excerpt with its label. Any failure leaves the part as it was. The owner's
  order of 2026-11-30 (FOUND_ISSUES 138).
- **Part of a verse carries no English either.** A verse segment whose words
  do not run from the verse's first word to its last (`isVersePart` in
  retrieval/verseFit.ts, measured on the verse's own words, its ends matched
  loosely, up to three unpaired words in a row allowed inside for spellings
  that differ, a range verse by verse) shows the book's words, the reference, «Part of 9:40. The English
  of the whole verse is not shown under part of it.», and a button "Show the
  full verse" that opens the verse's muṣḥaf text and verified English
  (`wholeVerse`). Not 115's nine tenths: a verse is measured against its own
  text, and one word left out of eleven was a clause of English the book
  does not quote. A verse shown after the prose that quotes it is the whole
  verse in the muṣḥaf's text and keeps its English. The same on device. The
  owner's order of 2026-11-29 (FOUND_ISSUES 132).
- **The model's wording of scripture is marked as the model's.** Where a
  verse woven into commentary (121) or a ḥadīth the commentary quotes between
  ((…)) or «…» stays in the model's prose, its English is the model's. The
  card marks it: the rendering itself in italics with a dashed underline
  where it can be found (the n-th quotation of the English for the n-th of
  the Arabic, when both hold as many), otherwise the whole English with a
  dashed line beside it; and a label under it, «In italics, dashed
  underline: the model's wording of 9:40; verified translation below.»
  (`retrieval/modelWording.ts`, `modelWording` on the segment). Nothing is
  asked of the model for it. A ḥadīth is named only when its words are a
  verified ḥadīth segment's on the same card. The owner's order of
  2026-11-29 (FOUND_ISSUES 133).

The text index (four-word windows, hashed, per collection) is built at import
and stored beside the ḥadīth in the QUL entry store, so no schema change was
needed; collections imported earlier build theirs on first use. The design,
the measurements and the owner's answers are in
`docs/plans/hadith-text-matching.md`.

**Short quotations.** A sharḥ often quotes three words of a ḥadīth and names
it in a footnote («إنما الأعمال بالخواتيم», Bukhārī 6607). That is too short
for the text search (six words past the isnād) and, for Bukhārī, too far
from the file's own position for the number path (the file has it at 6366).
So a third search (`retrieval/hadithShortQuote.ts`) takes three to five words
of at least twelve letters, and only with a cited or printed number: measured
on the real files, a short phrase found in one ḥadīth is the wrong ḥadīth
about as often as the right one, so the number has to carry half the proof.
The phrase must lie, as whole words past the isnād (a «و» or «ف» fused to the
first word allowed), in exactly one family of the *whole* collection, in no
more than 25 ḥadīth, and that family must have a member near the cited
number: up to 300 below and 10 above for Bukhārī, whose file runs behind the
standard numbering, ±10 everywhere else. The number never chooses between
two families. On a card a match comes before sunnah.com; an ambiguity does
not end the card, and sunnah.com and the old number check still get their
turn. A match names the ḥadīth the words are from; its English is shown only
where they are its whole matn (above, "Part of a ḥadīth carries no English").
Taps and on-device translation run the same search, and on device the
lookups get the ḥadīth's own words, as a tap does. When a cited collection
is imported and nothing matched, the card says why (too short, too common,
nothing near the number, a different ḥadīth at it) instead of only asking
for a sunnah.com key, which it mentions only where a key would make a
request. `npm run measure:short-quote` re-measures the rule on the owner's
PC; the plan is `docs/plans/hadith-short-quote.md`.

**Where a cited number lands in the file** (FOUND_ISSUES 135, the owner's
order of 2026-11-30). Measured per collection on the owner's books and cards:
the numbers of Riyāḍ, the Forty, Abū Dāwūd, an-Nasāʾī and Ibn Mājah land
within ten of the same ḥadīth in the file (`numbersLineUp`); Bukhārī's,
Muslim's and Tirmidhī's do not, and none of those files carries the number
books cite. Bukhārī's file runs behind by up to 287 (Fatḥ al-Bārī's printed
numbers), Tirmidhī's ahead by up to 70 (the cards' citations), and Muslim's
is sunnah.com's list of every chain as its own entry, about two and a half
per printed number, its introduction first: Ḥadīth Jibrīl, Muslim 8, is the
file's 92. For those three the window is drawn where the number lands:
Bukhārī's as above, Tirmidhī's 10 below to 100 above, Muslim's 75 either side
of a line through pairs measured on al-Minhāj, Nawawī's sharḥ, which prints
ʿAbd al-Bāqī's numbers (`citedPositions`; numbers only). And there the
number is only a tiebreaker: on a card, where the words are in more than one
ḥadīth and exactly one of them lies in that window, the card offers that one
and the nearest other to pick from (`tiebroken`), for a short quotation and
for the text search alike, and opens neither. For the collections whose
numbers line up the rule above stands (the number never chooses), and so
does the sheet's and on-device search, which is not given the tiebreak.
Mālik's and Aḥmad's numbers were never measured, and are left as they were.

**The card's and the passage's own ḥadīth** (FOUND_ISSUES 136, the owner's
order of 2026-11-30). A sharḥ quotes the ḥadīth it explains a few words at a
time and cites nothing. So once a card's ḥadīth segments are looked up, one
that is still unidentified, or only offered among candidates, is looked for
in the ḥadīth its context names: another segment of the same card found with
confidence, and the numbered ḥadīth the passage holds or comments on (the
matn blocks in the selection and the last one before it, in a book whose
numbers line up with its collection's file, each confirmed by its own matn).
The words are the proof, as with a short quotation: three or more, twelve
letters, two that are not «قال رسول الله» and the like, lying in that
ḥadīth's matn as consecutive whole words. What shows is the part rule above,
with a note saying where the ḥadīth was found. A citation's «…, no. 2» is
read too («Forty Hadith of an-Nawawī, no. 2»).

**Candidates where the search cannot choose, and the owner's confirmation**
(FOUND_ISSUES 137, the owner's order of 2026-11-30). Where the text search
ends between exactly two ḥadīth, each matched past the narrative formula and
each with an English, or a short quotation is in exactly two families one of
which lies where the cited number lands, the card offers the two in 125's picker
instead of only "Translation unavailable"; neither's English shows until it
is tapped. A tap is kept on the card and, as the owner's confirmation, per
passage (`hadithConfirmations`, DB 13): by the book, the block holding the
quoted words and those words folded, so a retranslation and any other card
over the same words show it picked. It is shown on those cards, never
written onto them, and a tap taking it back removes it. In the work backup
and the tablet transfer; a shared chapter carries none.

### Dependencies beyond the spec's list

Three, all flagged rather than assumed:

- **`@anthropic-ai/sdk`** (runtime) — the spec requires Anthropic API calls but
  did not list a client. Using the official SDK rather than hand-rolled `fetch`.
- **`jsdom`** (dev only) — gives `npm run verify` a DOM so the parsers can be
  run against real HTML in Node. Nothing in `src/` imports it.
- **`sql.js`** (runtime, named by Amendment 12) — reads a QUL SQLite resource
  once at import. It is loaded by dynamic import, so the 40 KB loader and the
  640 KB WASM runtime are fetched the first time someone imports a SQLite file
  and never on a cold start. Both are precached, so that import still works
  offline. Nothing keeps a runtime alive afterwards — see below.

No routing library: `src/app/router.ts` is a ~40-line hash router, which is
enough for four screens and keeps the app working from a file path.

### API keys are kept out of backups

Both keys live in `localStorage` (per the spec's web-phase allowance) and are
deliberately excluded from `AppSettings`, so the backup JSON never carries a
billable key. Under Capacitor they move to encrypted preferences; only
`src/services/secrets.ts` changes.

### Direction and alignment

The app's chrome is English and its books are Arabic, so every screen mixes
the two. Three rules keep each in its own direction. Every English container
is `dir="ltr"` with the `ltr-isolate` class (`unicode-bidi: isolate`), so its
direction cannot leak into a sibling. Every Arabic island inside it, from a
reader paragraph to a quote in a card, is `dir="rtl"`; an Arabic run inside
an English sentence goes through `BidiText` (`components/BidiText.tsx`), one
`<bdi>` per run. And alignment is **inherited as `start`**, not set as
`left` or `right`, so each element resolves it in its own direction: an
English container's text starts at the left, an Arabic block inside it at
the right.

`ltr-isolate` used to say `text-align: left`. text-align is inherited, and
`left` is absolute, so every Arabic block below an English container (the
reader's own paragraphs included: the reader's root is one) was set flush
left, its last line ending at the left edge. A tester reported it, in words
that swapped left and right (`docs/plans/ui-feedback.md`, item 4). Alignment
moves no line break, so the fix changed no block's height and no jump.
Arabic inside a button, which centres its content by default (the Library
card's title, the contents rows), says so with the button's own `text-right`.
And an Arabic value that belongs beside an English label in a
box stretched to the end of its row (`dir="auto"` on a `flex-1` cell, as the
ḥadīth sheet's diagnostics are, or on a grid's `1fr` cell, as the retrieval
log's details are) keeps `text-left`, or `start` would carry it a screen's
width away from its label.

## The glossary sources

`glossary-sources/retained.json` and `glossary-sources/project.json` hold the two
supplied term lists. They were transcribed by hand rather than decoded: the
markdown arrived as UTF-8 read as Latin-1, and Arabic letters encode as `D8`/`D9`
followed by a byte that is very often an invisible C1 control — those bytes do
not survive being copied, so a mechanical decode loses roughly half of every
Arabic word.

`npm run glossary` merges them (project overrides retained, matched on the
normalized Arabic so `ة/ه` and `ى/ي` variants do not split a term), prints every
override, and writes `glossary-import.json`. Load that with **Settings →
Glossary → Import JSON**, which matches existing terms the same way and updates
rather than duplicating them.

## Tappable verses and ḥadīth

The full Uthmānī muṣḥaf ships with the app (`public/quran/uthmani.json`, 1.33 MB,
built by `node scripts/build-quran-asset.mjs`). At import, every quoted verse is
matched against it locally — **no model call and no network** — and stored as an
`Entity` in its own store. Tapping a marked span opens a sheet with the muṣḥaf
Arabic, the English from the configured source, and a "translate the surrounding
passage" action.

Entities are derived data. **Settings → Verse and ḥadīth detection** re-runs
detection over a book; it rebuilds the markers only and leaves cards, glossary
and caches untouched.

### Detection is driven by content, not delimiters

Delimiter scanning fails on this text in four separate ways, each producing a
silently unmarked verse: the delimiter sets are mixed and sometimes mismatched
(book 9260 uses ASCII parentheses and not one ornate bracket); citations use the
same delimiters as quotations; short phrases are woven in with no delimiters at
all; and a quotation crossing a page break leaves its brackets unbalanced.

So the muṣḥaf is the evidence. Each block's words are matched against an anchor
index — one entry per Qurʾānic word, keyed on folded characters rather than word
shingles, because the muṣḥaf joins `يَٰٓأَيُّهَا` where the sharḥ writes two
words and word shingles would never align. Matches extend greedily in both
directions, need four words minimum, and the longest wins on overlap. Delimiters
are then used only to tidy the edges of a span already proved. A citation needs
no special case: it is a reference, not verse text, so it is simply not in the
corpus.

Switching from delimiter scanning to content matching took detection over the
first 50 pages from **29 candidates / 26 resolved** to **53 found / 53 resolved**
(49 exact), with 5 spanning a page break. Detection costs ~76 ms per 50 pages —
about 0.9 s for volume 1, ~6 s for all 3,784 pages.

### Block-search `normalize` alone does not make the two orthographies meet
Three systematic differences survive it, each enough on its own to make a verse
fail to resolve: the muṣḥaf writes long ā as a dagger alef (`ٱلسَّمَٰوَٰتِ`)
where the sharḥ writes it plene; it spells صلاة/زكاة/حياة with a wāw
(`ٱلصَّلَوٰةِ`); and it joins `يَٰٓأَيُّهَا` where the sharḥ writes two words.
`quranFold` in `src/quran/quranIndex.ts` layers on top of `normalize` to remove
all three. `normalize` itself is untouched and remains the single fold behind
block search — except for one genuine bug it did have: the Ḥafṣ "open" tanwīn
marks live at U+08F0–U+08F2, outside every range the spec listed, so they were
never stripped.

Cross-checked against the edition's own printed citations, parsed independently:
**23 agree, 2 differ**, and both differences are the edition printing fewer
citations than the block quotes — not a mis-resolution.

**Settings → Verse and ḥadīth detection** also lists any bracketed span that
looks like a quotation but matched no āyah. That list is the one worth reading:
it catches detection failures and text corrupted by the Shamela parse at import
time rather than mid-lesson. On the first 50 pages it holds exactly one entry, a
two-word fragment below the four-word threshold.

### Ḥadīth quoted mid-text

Until step 3c a ḥadīth was an entity only when it was a whole `hadith_matn`
block, numbered or not; one the commentary quotes inside its own prose was found
by nothing. `quran/inlineHadith.ts` is the detector for those (step 3a of
`docs/plans/tester-bundle.md`, which is step 6 of
`docs/plans/hadith-text-matching.md`). Unlike verses, a ḥadīth is not found by
content alone: the collections' narrative and chain formulae recur in any
commentary. So a match counts only after a cue — «قال رسول الله», «عن النبي …
أنه قال», «قوله ﷺ», «في الحديث» and the rest of the plan's list — and only when
the matched words start within twelve words of it. «قوله تعالى» and «قوله ﷿» are
verse cues and open nothing: the cues are read on their own fold, the sign
written out and only the persons' honorifics deleted, because the matcher's fold
deletes «عز وجل» with every phrase of the honorific table (FOUND_ISSUES 186). A
`hadith_matn` block is never scanned, so Riyāḍ's numbered matn keep their
entities exactly. A confident match is an `exact` entity with the dataset's
reference; an ambiguous or unconfident one is `partial` and unnamed; a cue
followed by a quotation nothing matched is `unresolved` (not marked).

**Where it runs.** `regenerateEntities` runs it after `detectEntities`, at the
end of an import, after a book transfer, from Re-detect, and on open when stale,
over every ḥadīth collection imported in Settings (the book's own first, then
Bukhārī, Muslim, the rest). **With no collection imported it finds nothing**,
and a book is written exactly as before. The book row records which collections
it was detected against (`Book.hadithIndexStamp`), so importing a collection
re-detects each book on its next open, the way finishing a biographical work
does for names. A dictionary gets none. Settings → Verse and ḥadīth detection
counts the ḥadīth found mid-text and the unidentified cues, and how long the
detection took.

**The sheet stays local.** A mark found mid-text (`Entity.matchedBy: 'text'`)
answers from the imported collections only: it asks neither sunnah.com nor
dorar, and reads and writes nothing in the `hadiths` cache, whose records stand
for a whole ḥadīth while the mark is a fragment of one (R6 of the old plan, the
owner's Q28). So its sheet shows no grading. On device, the ḥadīth in a
selection are looked up per entity, not per reference, so two quotations of one
ḥadīth stay two; `segmentSelection` cuts the marks and the unidentified cues out
of the model's prose like every other ḥadīth, and machine vowelling leaves
them as they are, unidentified cues included, as it does every ḥadīth entity
(`blockScriptureRanges`).

**Measured** by `npm run measure:inline-hadith` on the tester books' turath files
and the ten hadith-json collections (2026-12-04; the plan's Design 3.6 holds the
table). Precision, on labels made by Claude and not yet checked by the owner, is
1.00 on the four short books, 0.97 on Ibn ʿUthaymīn's sharḥ of the Forty and
0.98 on a 120-mark sample of 9260's 779 marks: the owner's floor of 0.95 (Q23)
holds. **Recall is low:** 12 of the 73 ḥadīth quotations listed on the sampled
pages are marked (0.75 in the Forty itself, 0.06–0.17 in the sharḥs, none or
nearly none in the Uṣūl books). Of the 61 missed, 29 the matcher finds without
the cue gate, 29 nothing finds (short pieces under scan mode's six-word floor,
prayer formulas, wording woven into the author's sentence), 3 a cue saw and
nothing matched. One tuning came from the labels (step 3b): Riyāḍ and the
Forty keep an-Nawawī's takhrīj, gradings and glosses inside each entry, and a
chain that starts in them is refused (`entryApparatus`), which removed five of
the ten wrong marks. Check H holds the synthetic cases; check V asserts over
9260's fixture pages that no mark found mid-text lies in a numbered matn block.

## Offline operation

A new user with no API key can install the app, download a book once, and
thereafter read, navigate, look up and translate with no connectivity. Network
is needed only to download books, download the on-device model, and use a cloud
provider.

The service worker precaches the whole shell — JS, CSS, the Arabic webfonts, and
the bundled muṣḥaf with its translation, 3.8 MB in 32 entries. Nothing is fetched
from a CDN at runtime; a remote font in particular does not fail loudly, it
falls back to a face that clips harakāt. `navigator.storage.persist()` runs at
startup so Android does not evict an hour of crawling under storage pressure.

**This only works from an installed build over HTTPS.** Service workers do not
register over plain HTTP, so the LAN dev-server address is a development
convenience, not the way to run this on the tablet long-term.

### The on-device translator is parked

Since 2026-11-30 the on-device translator sits behind **Settings → About →
Experimental features**, off by default. Its open gaps break the invariant
below or mislabel scripture — a verse without an entity and a ḥadīth quoted
in the commentary reach the model (FOUND_ISSUES 86, 87), the verse note names
a translator that is not bundled (90), and two quotations of one ḥadīth share
one lookup (117) — and each fix needs a decision the owner has not made. So
it is hidden, not deleted: with the switch off, Settings does not show Offline
translation, a card's Retranslate menu does not offer the on-device models,
and "What works offline" says that translating needs a network. A profile
already set to on-device keeps that setting, but runs on the default cloud
provider's default model (`runnableProvider` in
`translation/providers/registry.ts`), and Settings → Translation says so on
that provider's card; Retranslate on an old on-device card goes the same way.
Turning the switch on brings everything back as it was, downloaded weights
included. The switch is one general setting (`experimentalFeatures`), not an
on-device one: Reading mode's machine vowelling (tashkīl) sits behind it too
(see "Reading mode").

Without a network, then, nothing new is translated while the switch is off;
everything else this section describes is unchanged.

### The bundled translation is Pickthall, and why

The offline path bundles **Pickthall (1930)**, not Khattab.

The Clear Qurʾān is exclusively licensed. Bundling it into a repository that is
public is redistribution, and that permission is not this project's to grant, so
it was removed. Pickthall died in 1936, which puts his text out of copyright and
makes it shippable without asking anyone.

The cost is real and worth stating: Pickthall's English is archaic
("overtaketh", "thou"), which is hardest on exactly the readers a translation
exists for. So it is a **floor, not a ceiling**. It is used only when nothing
better is available; **Settings → Qurʾān translation** points the online lookup
at any translation quran.com carries, and whatever is selected there wins on
every verse sheet. Selecting Khattab on your own device fetches it for you,
which is a different act from redistributing it to everyone else.

The same principle governs `public/qul/` — see [docs/RESOURCES.md](docs/RESOURCES.md).

### The invariant

> A ḥadīth with no offline source must never reach the translation model. Not as
> a fallback, not as a last resort.

This is structural, not remembered. `offline/segmentSelection.ts` cuts the
selection at every verse and ḥadīth boundary *before* anything is
translated — a ḥadīth with no number included (FOUND_ISSUES 68); a marked
name cuts nothing (FOUND_ISSUES 61); a `hadith_matn` block is ḥadīth by its
type, so the cut holds before the book's entities have loaded, or if they
never do (FOUND_ISSUES 71) — and returns
two things: finished segments, and a list of plain prose spans. Verses are
resolved from the bundled muṣḥaf; ḥadīth take a verified local translation if
one is cached, and Arabic plus an honest note if not. **Scripture is never added
to the prose list**, and the prose list is the only thing the model receives — so
the guard is the shape of the data, not a conditional someone could forget.

The offline path is also deliberately *not* a `TranslationProvider`. It is not
in the registry and `TranslationProvider.id` is narrowed to the cloud providers,
so no code can treat the three interchangeably and hand the on-device model a
whole selection with scripture in it. The type checker enforced that during this
change rather than after it.

Everything else degrades gracefully — a rough rendering of Ibn ʿUthaymīn's
commentary is just rough, and the badge says so.

### Which ONNX weights actually run

**What was wrong.** On the deployed site (desktop Chrome, clean caches) the
`q8` model downloaded the right files and then failed session creation:

    qdq_actions.cc:137 TransposeDQWeightsForMatMulNBits
    Missing required scale: model.shared.weight_merged_0_scale

An earlier version of this section said q8 had been verified. It had not been,
not in the runtime the app uses: "fp32, q8 and q4 all load and translate" was
measured under **onnxruntime-node**, and the browser runs **onnxruntime-web**
(WASM). The error comes out of the optimiser (`qdq_actions`) that runs when the
session is created, and it goes away at a lower optimisation level (the table
below), so the artifact is fine and the optimiser is what trips on it. Why the
two runtimes differ there was not investigated. The `MatMulNBits` in the message
had been read as "a q4 file was loaded"; q8 files were loaded, as the
diagnostics now show.

**Measured in a real browser** (Chromium 1243 under Playwright, onnxruntime-web
from Transformers.js 4.2, `scripts/probe-offline.mjs`, fresh cache each time,
`Xenova/opus-mt-ar-en`, device `wasm`):

| dtype | graph optimisation | result |
| --- | --- | --- |
| q8 | runtime default (`all`) | **fails** — the error above |
| q8 | `basic` | loads and translates |
| q8 | `disabled` | loads and translates |

`basic` is the smallest change that works, so the app pins
`OFFLINE_GRAPH_OPTIMIZATION = 'basic'` (`session_options.graphOptimizationLevel`)
and keeps q8, which is the small download.

Timings, same Chromium on a desktop PC, five paragraphs of book 9260
(`scripts/measure-offline.mjs --fp32`, which also writes the Arabic with each
translation to the gitignored `.verify/offline-samples.md` — book text is never
committed). A paragraph is one to a few model calls; the figures are means:

| dtype / optimisation | first load (download + session) | cached load | per paragraph | per sentence |
| --- | --- | --- | --- | --- |
| q8 / `basic` | 17.1 s | 0.9 s | 2.3 s | 1.6 s |
| fp32 (default) | 35.6 s | 2.6 s | 1.9 s | 1.3 s |

These are a desktop on a fast link, not the tablet; the tablet's numbers are
not measured. On the five samples q8 and fp32 gave similar English with small word-level differences; both are rough (the model renders some words wrongly), which is the model, not the precision.

**NLLB-200 distilled 600M**, measured the same way
(`scripts/measure-offline.mjs --models opus-mt-ar-en,nllb-200-distilled-600M`):
it loads at q8 / `basic` once it is told the languages (`arb_Arab` →
`eng_Latn`; Transformers.js throws without the target). Its q8 files are 400 MB
+ 453 MB plus a 17 MB tokenizer, ~870 MB, not the 480 MB first listed. First
load 94 s, about 10 s a sentence against OPUS-MT's 1.5 s. On the same five
paragraphs its English was more fluent and closer to the register ("All praise
is due to Allah", "the Straight Path"), but it dropped clauses (one paragraph
came back as two sentences of five) and invented others ("I am His slave" for
"Muhammad is His servant"; العصر as "evening prayer"). Dropped text is the worse
fault, since a card looks complete. In the Playwright context its files were
not kept in Cache Storage, so a second load downloaded them again; the cause
(most likely that context's storage quota) is not confirmed, and the tablet is
not measured.

Other facts, still true:

- **Neither repo publishes a `_q8` file.** The suffixes on offer are `(none)`,
  `_fp16`, `_int8`, `_uint8`, `_quantized`, `_q4`, `_q4f16`, `_bnb4`.
  Transformers.js maps the *dtype name* `q8` onto the **`_quantized` file**, so
  `q8` is correct — `int8` and `uint8` name different artifacts.
- `q8` fetches `encoder_model_quantized.onnx` (49.4 MB) and
  `decoder_model_merged_quantized.onnx` (56.4 MB), plus a 6.4 MB tokenizer:
  112 MB in all.
- q4 is *larger* than q8 here — 135 MB + 140 MB — because these Marian exports
  are dominated by a shared embedding that block quantization does not shrink.
  It was never the cheaper option.

Both the dtype and the device are pinned, and the dtype is given per session
file (`encoder_model`, `decoder_model_merged`) rather than as a bare string.
`auto` is avoided deliberately: it resolves per device, so the desktop and the
tablet would silently run different weights.

**One copy of the weights.** Transformers.js stores every file it loads in the
Cache Storage cache `transformers-cache` and serves it from there, offline
included. The service worker used to have a `runtimeCaching` rule for
huggingface.co as well, which stored a second copy under `offline-models` and
answered the library's requests before the page could see them. The rule is
gone. A tablet that has the old cache has it deleted after the next successful
model load, when the weights are certainly in `transformers-cache`.

**Diagnostics** (Settings → Offline translation → model diagnostics, and the
copyable build diagnostics) list every file the last load used and whether it
came from the **network** or the **cache**. That comes from the library's own
`env.fetch` hook plus its progress events, not from patching `globalThis.fetch`:
Transformers.js keeps its own reference to `fetch`, so the patch never saw a
request and the screen said "every artifact came from Cache Storage" on a first
download. The same screen can load any dtype with any graph optimisation level
for a probe, and **Clear cached weights** empties both caches.

### What the on-device model cannot do

It is a dedicated NMT model (OPUS-MT, ~112 MB; NLLB-200 distilled, ~870 MB) run
through Transformers.js — no native plugin, no Capacitor work. It beats a 1–3B
general LLM at pure translation at a fraction of the size and avoids the
instruction-following failures that make small LLMs unsafe here. No on-device
general LLM is attempted.

It cannot follow the translation profile, apply the glossary by instruction,
emit anything but `prose` segments, recognise poetry, or preserve an isnād
reliably. The glossary is applied by **placeholder substitution** instead —
terms swapped for opaque tokens before translation and restored after, with a
check that the tokens survived and a fallback to untouched text if they did not.

Offline cards carry their own slate badge, never the free tier's green, so one
is never mistaken for a Sonnet card when preparing a lesson. "Retranslate ▾"
upgrades one to a cloud provider when connectivity returns.

## Moving between devices

Block IDs are **derived, not allocated**: `bookId:p{page}:{index}`. Same book,
same page, same position, same ID — on any device, in any order. The earlier
monotonic counter was not reproducible, so a second import of the same book
minted different IDs and stranded every card and mark pointing at the old ones.
That is why the whole ID-reuse-and-matching machinery is gone: with a derived
ID, a re-parse produces the same IDs by construction.

Backups are split accordingly, because one monolithic file is impractical —
9260's stored HTML alone runs to tens of megabytes:

- **Work backup** (`Settings → Work backup`) — translation cards,
  explanations, sharḥ cards, marks and notes, the glossary, profiles, reading
  positions, the word-gloss cache, the Qurʾān-verse and ḥadīth caches, share
  records (with their decryption keys: besides the link itself, the record is
  the only place a published chapter's key is kept), compiled QUL views (which
  bind again only where the same QUL resource ids exist: the same tablet, a
  whole-tablet transfer, or a seeded resource), how the library is arranged
  (pins, the manual order, folders; see *Arranging the library*), the ḥadīth
  confirmed per passage, Reading mode's quick translations, matns linked to
  their sharḥs, saved masāʾil, and settings —
  every store in
  `WORK_STORES` (`platform/storage/idbBackup.ts`) plus the settings row. A
  share record outlives its book on purpose: removing a book leaves the
  chapters published from it working, and listed under `Settings → Published
  chapters`, since apart from the link the record is the only place its key
  is kept. Small and irreplaceable. It records which books it references by
  Shamela ID and reports any that are missing on restore. It leaves by the whole-tablet transfer's
  routes (below): `Save to Downloads`, `Send through the proxy`, and `Send…`
  where the browser accepts a JSON file. Saving was once the only one, and on
  the owner's tablet it produced nothing (CLAUDE.md trap 8). A relayed or
  shared backup lands on the receive screen, which tells it from a tablet file
  by its bytes (gzip or not; `library/workBackup.ts`) and, on a yes, adds it to
  that tablet's work as `Restore from a work backup` does — nothing is emptied.
- **Library transfer** (`Settings → Library transfer`) — one file per book,
  `.hashiya.gz`.

For picking things up piecemeal — a few books onto a second device — import
the books there, then restore the work backup on top. It binds correctly
because the IDs match. **API keys are never in either file.**

### Moving a whole tablet

`Settings → Move to another tablet` is the other case: the same person, a
second tablet, and everything carried across in one file — books, QUL
resources, Itqan narrator profiles, dictionaries, biographies, glossary,
cards, marks, positions, settings, and the setup flags — so nothing is fetched,
seeded or imported again. The receiving tablet is **replaced**, not merged.

- **One store stays behind.** `shareVisits`, a visitor's own reading of a matn
  and sharḥ shared with them, is neither sent nor erased by receiving
  (`staysOnDevice` in `platform/storage/idbSchema.ts`).
- **A copy, not an export.** Every other IndexedDB store travels row for row,
  untouched — including `Page.rawHtml`, which the per-book transfer drops, so
  the receiving tablet can re-parse exactly as the sending one could. Nothing
  is recomputed on arrival. Gzipped NDJSON, streamed batch by batch in both
  directions so a large library never sits in memory.
- **Checked before anything is touched.** Restoring reads the file twice. The
  first pass proves it complete — per-store counts in the header, an end
  marker, gzip read to the end — and checks storage quota, writing nothing.
  Only after the user confirms does the second pass clear the database and
  write. A file cut short in transit is refused with the tablet untouched.
- **Same app version on both.** The header records the database schema
  version and a mismatch is refused, rather than writing rows shaped for
  another schema.
- **API keys only when asked.** A checkbox, on by default for this one file,
  says plainly that the file then holds them as plain text. Keys entered only
  on the receiving tablet are never removed.
- **Sent from the Files app.** Chrome's Web Share API sends only an allowlist
  of file types (images, audio, video, PDF, text — Chromium's
  `third_party/blink/renderer/modules/webshare/FILE_TYPES.md`) and gzip is not
  on it, so the main action is `Save to Downloads`, and the file goes over
  Quick Share or Drive from the Files app. A `Send…` button appears by itself
  wherever `navigator.canShare` accepts the file. On the receiving side, the
  installed app is a **share target** for the file: the manifest's
  `share_target` POSTs it to `receive-transfer`, which
  `public/share-target.js` (pulled into the service worker) parks in a cache
  and redirects to `#/receive/shared`. A fresh tablet can also start from the
  onboarding screen's "Moving from another tablet?" link.

**Through the proxy instead of a file.** WebView-based browsers — DuckDuckGo
on Android — cannot save the file at all: a `blob:` download comes out 0 bytes
because Android's download manager cannot read it, and a `data:` link the size
of a library crashes the tab. So `Send through the proxy` uploads the same file
to the Worker (`/transfer/` in `proxy/worker.js`) in 8 MB pieces with plain
`fetch()`, and the other tablet enters a 16-character code to fetch it back,
then checks and restores it exactly as above. The code yields both the storage
id (a hash) and the AES-GCM key (HKDF), so the Worker holds only ciphertext and
never sees the code; each piece is bound to its position, pieces expire after
an hour, and the receiver deletes them once restored. It needs a KV namespace
bound to the Worker — see `proxy/README.md`.

The offline translation model lives in the browser cache, not the database,
and is not carried; it downloads again on the new tablet.

### The transfer format

Re-crawling on the target device is not an option in a production build: the
proxy that works around Shamela's missing CORS headers is a dev-server feature.

The file carries the book metadata, the TOC, the ج/ص mapping and each block's
text. It leaves out four things, three of which are derived and free to rebuild:
`Page.rawHtml` (by far the largest), `Block.normalized`, `Block.contentHash`,
and the entity records. Measured on one page: **74% smaller before gzip**.

It is **NDJSON, not one JSON document** — a whole-file parse would force tens of
thousands of blocks into memory at once, which on a phone is an out-of-memory
risk. Records stream in and insert in batches of 500. `JSON.stringify` emits raw
UTF-8, which matters: Arabic escaped as `\uXXXX` costs six bytes per character
instead of two.

The header carries a format version and the block count, so a truncated
transfer is rejected rather than read as a short book. The incoming copy is
written under staged ids (`staging:` before each key, `stagedId` in
`StorageAdapter.ts`) and becomes the book only once the whole file is in and
its counts check out, in one IndexedDB transaction (`adoptStagedBook`). So an
import that fails before then — a file cut short, a newer format, a quota
error, the tab closed — leaves the device as it was: a new book is not
added — a half-imported book looks valid and reads as though pages were
missing — and a book being **replaced** keeps its old copy. Only rebuilding
the derived index can fail after it, and that says the book was imported
(`BookIndexingError`): a reading book's entities are rebuilt when it is
opened, a dictionary's root index from `Settings → Reference works`. A
replacement swaps the text and what is derived from it (entities, dictionary and
biography entries, a Taqrīb's narrator profiles) and keeps the user's work on
the book — marks, translation, explanation and sharḥ cards, the reading
position — which anchors to block ids that are the same in both copies. Until
it is adopted the staged copy takes room beside the old one, and while the
swap commits briefly more. An import that never finishes (the tab closed)
leaves its staged rows behind; they go at the next boot, before anything can
import, with Library → Remove of that book, or when it is imported again
(FOUND_ISSUES 77). It once deleted the old
copy first, work and all, and a replacement cut short left no copy
(FOUND_ISSUES 24).

### Shared chapters

A chapter goes to a study circle as a link, with the owner's cards, marks
and notes on it: **Share this chapter** in the reader. The unit is the bāb,
never the book; the header of `src/share/bundle.ts` says why. The bundle is
gzipped and sealed with AES-GCM, and the key travels in the link's fragment
(`#/share/<id>/<key>`), which a browser never sends, so the repository and
GitHub hold only ciphertext. The file is committed to `public/shares/`
(`npm run share:add`) and fetched from `main` on raw.githubusercontent.com,
so publishing is a commit, not a release. When raw cannot be reached, the
copy deployed with the last release answers instead.
[`public/shares/README.md`](public/shares/README.md) has the steps.

- **An update keeps the link.** It reseals a new body under the same id and
  the same key (`share/updateShare.ts`). A new key would be a new link, since
  the link carries it. **Settings → Published chapters → Update** rebuilds
  the published paragraphs from the first and last block ids on the record.
  Block ids never change, while contents ids can (FOUND_ISSUES 230). The
  update is refused as "contents changed" unless both ends and the paragraph
  count match what was published: it never publishes a passage the owner did
  not preview. To widen, narrow or re-pick, use **Publish as** in the share
  sheet. A record from before updates has no range. It gets one only by
  being re-picked there, not by matching its label against contents titles,
  because titles repeat in a tafsīr («قوله تعالى …»).
- **What the visitor sees.** The new version arrives on the next load,
  once GitHub's cache lets go of the old file (minutes). A page already
  open keeps what it loaded. The deployed fallback serves an older version
  after an update. After a withdrawal it keeps answering the link. Both
  last until the next release (FOUND_ISSUES 235).
- **History is readable.** Git keeps every pushed version under the one
  key, so anyone with the link can read every earlier version, including
  notes deleted since. Anything they must not read goes under a new link.
- **Two tablets.** After a transfer, both tablets hold the record and either
  can update. The last push wins. The revision number is for display, not a
  lock.

**By āyāt.** A tafsīr is divided by the muṣḥaf, not by its own headings,
and Shamela's contents for one are often a sūrah per entry or nothing
usable. A study circle covers a rubʿ or a ḥizb at a sitting, so for a
tafsīr that is the bāb. The share sheet offers "By chapter" or "By āyāt":
a sūrah, ḥizb or rubʿ, with "Through" for the units after it. The rubʿ
table `src/quran/divisions.ts` is generated from Tanzil's metadata and
cross-checked against quran.com (rubʿ 106 starts at 15:49 by the owner's
ruling). `src/quran/ayahUnits.ts` places each unit in the book:

- A paragraph's āyah is the book's own citation first (its first referenced
  quotation), else the verse detection found, exact before partial. The *lemmas*
  are the longest non-decreasing run of those āyāt in reading order, so a
  verse the commentary quotes from elsewhere drops out.
- Commentary belongs to the lemma before it, but a heading goes forward. A
  new contents entry that is not inside the previous lemma's own entry
  opens the next unit, so a sūrah's heading and introduction start its
  unit. A «مسألة» sub-entry stays with its lemma.
- The first unit walks back to its sūrah's heading, never into the book's
  preface.
- The sheet opens on the unit whose span holds the paragraph on screen.
- A quotation of the next unit's first āyah at the end of the previous
  commentary is not guessed at. The preview shows **Starts** and **Ends**
  by their first words, and the owner adjusts.

**The cap.** One link holds at most one ḥizb: four consecutive rubʿ, or a
sūrah that fits within them. A longer sūrah is offered only by ḥizb or
rubʿ. A pick or a widening past the cap is refused with "Publish the next
part as a new link". The cap keeps a share to the circle's portion, never
the volume, which is what the bāb rule exists for. Only āyāt count toward
it, so commentary beside a unit can come in at the cap. Chapter mode keeps
its 40-entry limit.

**Narrowing by paragraph.** **Adjust by paragraph**, under Starts/Ends,
carries the pick's two ends into "By paragraphs": two selects, each listing
the 20 paragraphs on either side of its end (a select of hundreds is
unusable on the tablet). The same cap applies, and a choice that holds no
āyah is refused. The share is recorded as a paragraph range under the unit's
label, and Update rebuilds it from its stored ends as for any other kind. The
owner chose this over trim buttons in the by-āyāt view.

The rubʿ table's CC BY 3.0 credit to Tanzil is in the generated file's
header and `docs/RESOURCES.md`, but nowhere in the app (FOUND_ISSUES 241).

**From the tablet, through the proxy.** On a build with a proxy and a
publishing token saved (Settings → Publishing chapters, folded by default),
the preview offers "Publish through the proxy" first: the sealed file goes to
the Worker's `/shares/<id>` (KV, kept until withdrawn), and the record says
so (`host: 'proxy'`). It is live at once; elsewhere within about a minute.
Visitors try the proxy before git, and fall through when it has nothing or a
file that will not open. Update and Withdraw in Published chapters act on
the proxy too; downloading an update of a proxy-hosted link warns that the
proxy's copy is what visitors get. KV keeps no old versions, but git keeps
any committed copy. The token is an API key; proxy/README.md says how to
set, rotate and probe it (`check.ps1 -Shares`). A leaked token can also put
back an older sealed copy of a chapter it has seen; the owner accepted that
risk on 2026-12-14, and rotating the token is the fix.

The same section holds the "Gemini key for shared chapters", a key of its own
for the readers of a share to translate with
(`docs/plans/share-matn-sharh.md`). It is sealed into the link of a matn and
its sharḥ, below, and this app never translates with it for its owner: `translateOnCloud` is given its providers' keys by the
caller, so a reader's taps can run on the sealed key and on no provider key of
their own. (A sunnah.com key saved on the device is still read there.)

**A matn and its sharḥ in one file.** The one exception to "never the book",
for the owner's students. It is a second kind of file (`share/pairBundle.ts`,
format 2): both whole books, the matches with the owner's choices, and the
Gemini key, profile and glossary the students' taps will use.

- `buildPair` refuses matches made from any other text than the two books now
  have, because a student's app never runs the matcher. It detects the āyāt,
  ḥadīth and names first where they are out of date, since a shared view never does.
- An empty chapter is sealed around the pair, so an app from before it says
  "made by a newer version" and not that the link is broken.
- `PairStorageAdapter` serves both books read-only, each under its own id. It
  never holds the sealed key.

A student's device remembers their place in both books and their
translations, in a store of its own, `shareVisits` (version 16), under the
share's id: the reader's own stores would mix a visit with the owner's work.
It is in no work backup and stays out of the whole-tablet transfer.

**What a student sees.** The reader in Reading mode, and nothing else of the app:
"Matn | Sharh" where the Library button is, Contents and Search. A tap on a
paragraph shows its translation with the harakāt, and its notes in the sharḥ;
a note opens there, with "Back to matn". What differs from the owner's Reading
mode is asked of one place, `useSharedPair` (`app/sharedPair.ts`), which is null
everywhere else:

- **Whose key.** The sealed one, or none: never the student's own, even when their
  app has one. The same for the prompt and glossary. Gemini only, nothing translated
  ahead. A refused key or a spent quota is said without naming Settings.
- **The matches are read, never run.** A place the matcher was not sure of says
  "Place not certain" and asks nothing.
- **A translation is found by its paragraph's words** (`share/visitKey.ts`), so an
  update asks again only for paragraphs whose words changed, even when they moved.
  Words printed twice are not guessed at.
- **The switch replaces the address** and a note adds to it, so the browser's Back
  goes from a note to the matn and never through every switch.
- Names are not marked: their records are not in the file.
- **A ḥadīth's English is looked up, never searched for** (`retrieval/sealedHadith.ts`).
  A ḥadīth is named by comparing it with whole collections, and against a selection
  a wrong one would look certain. So when the link is made the owner's app asks its own
  collections about every quotation in both books (`share/sealHadith.ts`), and once more
  for each collection a translation might cite, since a citation is searched first.
  The file carries the entries. The student's app compares words: the same quotation,
  or one that differs by less than a quarter and is of one ḥadīth. Anything else is
  shown with no English. The student's own imports and sunnah.com key are not used.
  Measured on both real pairs by `npm run measure:share-hadith -- <hadith-json folder>`
  (owner's PC), which fails if a student would see another ḥadīth than the owner.

**Publishing one.** On the matn's Sharh page, "Share with students"
(`ui/SharePair.tsx`, `share/publishPair.ts`). It brings the matches up to date, seals
both books, and shows the real size, how many notes are not sure, and that the key
can be read by anyone with the link. Through the proxy only: there is no download
to commit. It refuses to go on without the key for shared chapters, or when that is
the owner's own Gemini key.

There is one link per pair. Publishing again, there or with Update in Settings →
Published chapters, replaces the file under the same link. Withdraw deletes it
from the proxy; the key inside is stopped only by deleting it at Google, and the
page says so. A first publish is recorded before it is sent, so a file whose answer
was lost can still be withdrawn. The record holds `pair` and `readerKey: true`, never the key, and is
not offered under "Publish as" in the reader, where a chapter could replace both books.

## Structured output

The model is no longer *asked* for JSON — the shape is enforced. Anthropic gets
a strict tool (`emit_translation`, `strict: true`), Gemini a `responseSchema`;
both come back as parsed data with no fences, preamble, or narration possible.
The JSON-only instruction is stripped from the system prompt in flight on those
paths, since once the shape is enforced it merely invites the model to write the
JSON out as text. The profile text on disk is never edited.

The current Claude models reject a forced `tool_choice` (`tool` or `any`) with a
400, so every Anthropic call that wants a tool uses `tool_choice: auto` and the
system prompt tells the model to answer by calling it. Strict mode guarantees a
call's input matches the schema; it cannot guarantee the call happens. So every
such path falls back to parsing JSON out of the reply's text before giving up —
a reply that has been paid for is never thrown away.

**Translation with external lookup runs as two passes.** A profile with
"Allow external lookup on every request" (`allowExternalLookup`) sends Claude
translations this way; it was once the per-card "dig deeper" toggle, which
Explain replaced (FOUND_ISSUES 36, 56). Pass 1, the research pass, searches and reasons in prose with
`tool_choice: auto`; pass 2 turns those notes into segments with the tool and no
search. Pass 2 is short in and short out. The split was needed when the tool was
forced, since that prevented search entirely; with `auto` one pass would now
work, but merging them is its own change.

Text is read from **every** content block, never `content[0]` — with search
enabled the array holds `server_tool_use` and `web_search_tool_result` blocks
interleaved with several text blocks, which is the most likely reason dig-deeper
failed far more often than plain translation.

Truncation is distinguished from a parse failure: `stop_reason` /
`finishReason` is checked on every response, and a token-limit stop retries once
automatically with a larger budget before reporting anything: Gemini's doubled
(ceiling 32k), Claude's raised to the model's own ceiling (128k on the current
models). `max_tokens` also moved to a 4× multiplier with a 2,048 floor — every
segment carries the Arabic *and* the English plus the JSON envelope, so output
routinely exceeds input.

**Claude's limit also holds its thinking.** The current Claude models think
before they answer when a request does not say otherwise, the thinking counts
against `max_tokens`, and on the current Sonnet, Opus and Fable it cannot be
switched off.
A limit sized for the answer alone was spent on thinking: 63 of the owner's 82
Sonnet 5.5 cards went over their first limit and paid for a request that was
cut off, and a card could fail on the retry too (FOUND_ISSUES 113). So a Claude
translation's first limit is the answer's allowance plus room for thinking —
16,000 tokens, or twice the answer's allowance where that is more
(`translateMaxTokens` in `translation/models.ts`, with the measurements).
Explain's request has the same room and the same one retry at the
ceiling (`explainStructureMaxTokens`, FOUND_ISSUES 114): sized from a short
phrase, its 2,048 was cut off on Sonnet 5.5 and the card failed as a parse
error.
Output is billed as generated, so unused room costs nothing. How much the model
thinks is `output_config.effort`, which translation leaves at each model's
default, except Opus 5.6, which it sets to `high`. Sonnet's default went from
`high` on 5.5 to `medium` on 5.6. Any other level is the owner's choice, not
made here.

**A paid response is never discarded.** On any failure the card shows what did
come back, in readable form, with the specific reason — truncated, no structured
output, provider error — a Retry button, and the raw text persisted so it
survives navigating away.

### How a Gemini reply ends

**Gemini no longer writes the Arabic back.** Its segments used to echo each
segment's Arabic verbatim, and Gemini stops a reply whose output reproduces a
known text with `finishReason: RECITATION` — classical books are exactly that
text. The owner saw replies end after `[ {`, reported as "No structured output
returned … No JSON array found". Now the passage is sent as numbered pieces
(`translation/sourceUnits.ts`: cut after clause punctuation, at line breaks and
around ﴿﴾ and «»), each segment returns `from` and `to` piece numbers with its
English, and the app fills the Arabic in from the text it sent. Piece numbers,
not character offsets: a small model miscounts characters and an offset cuts a
word in half. Claude's `emit_translation` tool keeps its `arabic` field — Claude
has no such stop, and its cards and requests stay as they were. The parser
still reads an echoed `arabic`, so older replies and cards are unaffected.

**Every finish reason is named.** `GEMINI_FINISH_REASONS` in
`translation/gemini.ts` holds each value of the API's `FinishReason` enum with
its own message; content filters (SAFETY, PROHIBITED_CONTENT, BLOCKLIST, SPII,
ESCALATION) are `refusal`, the rest `stopped`, an unknown value is still named.
Only a reply that finished with STOP and still cannot be read is a parse
failure. A stream that closes with **no** finish reason was cut: errorKind
`interrupted`, "Connection interrupted", with Retry. The card shows the reason
(`stopReason`, or "none") under the message.

**On RECITATION the passage is retried once in two halves**, cut at the piece
boundary nearest the middle, each its own request with the rest of the passage
as context. It costs one or two more free-tier requests, only when Gemini stops.

**Whole segments are kept when a reply stops part-way.** The array is read
object by object (`parseSegmentRecords`), so three whole segments before a
fourth cut mid-string are three segments, not a parse failure. The card shows
them with a notice saying why the rest is missing and a **Translate the rest**
button, which walks the offset where the reply stopped back to a block anchor
(`remainderAnchor`) and translates that as a card of its own. A partial card is
not a cache hit: selecting the passage again asks for it whole.

The cache key (`cacheKeyFor`) is unchanged — prompt and schema are not among its
inputs — so every cached Gemini card is still served.

### When a model is busy, another answers

Gemini turned translations away with "This model is currently experiencing
high demand" (503), and the card failed at once. Now (lane B2, 2026-11-26):

- **Retried first.** Gemini translate retries a 503 or a 500 twice, after
  about 1 s and 2 s, each wait cut by up to a quarter at random — the shape of
  the Anthropic SDK's own two retries of Claude's 529 and 500, which wait about
  0.5 s and 1 s (or a `retry-after`). A 429 keeps its
  own retries, and waits at most 60 s for a `retry-after`: a longer one fails
  the card at once and says how long Gemini asked to wait (FOUND_ISSUES 67).
  A 503 or 500 that Gemini sends inside a reply it had begun counts the same
  (FOUND_ISSUES 249).
- **Then the fallback chain** (`translation/providers/fallback.ts`). A Gemini
  profile asks its own model, then every other offered Gemini model in the
  order 3.8 Flash → 3.6 Flash → 3.5 Flash Lite → 3.1 Flash Lite, then Claude
  Haiku 5.5. A Claude profile asks its own model, then each cheaper Claude
  model, then the Gemini models in that order. Crossing to the other provider
  needs its key and the Settings switch "When a provider's models are busy,
  ask the other provider" (on by default), and drops the profile's web lookup:
  Haiku taking over a Gemini translation gives the plain translation, with no
  paid research pass. The on-device model is never asked.
- **Only an overload starts it**, and only one with nothing paid on it: an
  overload in the middle of a Claude reply has billed tokens in its raw text,
  and the failed card keeps them. A model further down the chain that is busy,
  not offered to the key, rate-limited or refuses the key is stepped over.
- **The card says who answered.** Its badge names the model that answered;
  a line under it says which was asked and why it did not answer ("Flash Lite
  3.5 was busy, so Flash 3.8 answered"). The card is stored under the cache
  key of the model asked for, so selecting the passage again serves it, and it
  is stale only when that model's key would differ. Retranslate asks the
  profile's model again.
- **A model closed to the key is said plainly.** The 2.5 models are refused
  to keys that never used them; that error reads "Google no longer offers …
  to new API keys", never as a rejected key. Settings → API keys → Test key
  reads the key's model list and names the configured models it leaves out.

## Offline dictionary

Single-word lookup against al-Miṣbāḥ al-Munīr (Shamela **12145**), imported
through the existing pipeline. **No model call and no network**: this is a
lexical lookup, not a translation task.

Dictionaries carry `role: 'dictionary'`, stay out of the reading library, and
live in **Settings → Reference works**.

The root index comes straight from the table of contents. The spec expected to
read roots out of page titles; the book is kinder than that — its TOC leaves
*are* the roots, printed as `(ء ب ب)`, while section headings use square
brackets and are skipped by the same pattern.

Root candidates are generated deterministically in `src/dictionary/roots.ts`:
proclitics and enclitics stripped at every depth (not just the deepest),
trilateral reductions over the augment set, and — the case naive stripping
always fails — weak radicals, where a hollow verb like قال writes its middle
radical as alef. Every candidate is looked up and every hit returned, ranked,
rather than one being picked: the user reads Arabic and can judge which entry
applies better than a heuristic. If the index misses entirely, a normalized
full-text search of the dictionary's own blocks catches inflected forms cited
inside entries. If both miss, that is said plainly — nothing is invented.

A root wāw the word writes as a yāʾ, or not at all, has a rule of its own
(FOUND_ISSUES 109). نِيّة is from ن و ي: the wāw is assimilated into the yāʾ,
and the doubling is a mark that normalization removes. سيّد and ميّت are from
س و د and م و ت, and قيل from ق و ل: the yāʾ is what is written. A stem that
is one letter, a yāʾ and a feminine or plural ending gets C-و-ي and C-ي-ي, and
a three-letter stem with yāʾ in the middle gets its hollow wāw form. These
are the weakest guesses, so they rank below every other candidate, and a word
that had a hit in the root index opens on the entry it opened on before. A
word that had none opens on the guess, and the full-text search, which runs
only when the index has nothing, is no longer reached for it. The sheet shows
the twelve best hits; a root from this rule is shown after them even when the
twelve are full, since a long word like «بالنيات» fills them before its real
root is reached. A bare two-letter word ending in yāʾ (طيّ، حيّ) gets nothing:
most such words are particles.

One ordering subtlety worth knowing: affixes are stripped on the ordinary
orthography and hamza is folded to ء only at the end. Folding first turns
الصلاة into ءلصلءه, and the definite article — now ءل — stops matching the
proclitic list entirely.

No new gesture: the floating toolbar gains **Dictionary** when the selection is
a single word, and double-tap opens it directly, from the browser's own word
selection where it makes one and from the word under the point where it does
not (see "Selection actions").

### Meaning — the English half

Dictionary answers "what does this root mean in Arabic". **Meaning** answers
"what does this word mean here, in English", which is the more common need
mid-session. Neither replaces the other: Dictionary is the offline, scholarly
path; Meaning is the fast, English one, and both render in the same sheet with
Meaning above.

It is a separate, minimal request — deliberately **not** routed through the
translation profile, whose glossary alone would dominate the token cost of a
lookup this small. Structured via a strict tool, a few hundred output tokens,
and cached by normalized word form, so a repeated word is free and works offline
afterwards. Lookups never write to the glossary.

## Biographies and commentaries

Biography looks a selected name up in the imported biographical works
(a reference work whose Shamela category is التراجم: Usd al-Ghāba,
al-Iṣāba, Siyar …). The reference-works plan (`docs/plans/reference-works.md`)
reworks this area step by step; this section grows with it.

**The name index is built from the work's own contents.** Each contents
line that reads as a person becomes an entry (`biography/buildIndex.ts`),
and where a work numbers its entries only the numbered lines count, which
drops the subsections («إسلامه», «مقتله» …) and the front matter. The index is
built lazily, the first time a book opens in the reader after the work is
imported (`ensureBiographyIndexes`), and is never migrated: it can always be
rebuilt from the contents.

**A work whose contents are not people is refused, and the reason is
shown.** Under 100 person-like lines, or under half of them, the index is
not built: a Siyar crawled while the importer opened only one level of
its contents (FOUND_ISSUES 221) had 106 lines, 81 of them names. Taqrīb's
249 lines are letter headings, so it is refused by design and read from its
body as narrator profiles instead (`biography/narratorService.ts`). A refusal is remembered by absence (the work simply has no
entries, and the build is retried on each reader open, so a better edition
or a re-read of the contents takes effect by itself), and its reason used
to be computed and dropped: a refused work looked exactly like one that did
not have the person (FOUND_ISSUES 226). A work refused for thin contents is
repaired with **Re-read contents** on its row (see "Re-reading a book's
contents" under Importing a book), which rebuilds the index at once. Since step 4 the reason is
recomputed from the contents when it is shown, and nothing new is stored:

- **Settings → Library → Reference works** gives each biographical work a
  line under its row: "Name index: 7,713 entries", "No name index:" and the
  builder's reason (as a notice, since the work stays readable and
  searchable as an ordinary book), "not built yet" for a work no reader
  open has indexed, or, for Taqrīb, that it has no name index by design and
  is read as narrator profiles. The contents are read only for a work with no entries.
- **The biography sheet** adds one line when any imported biographical work
  has no index (Taqrīb aside, which the sheet does search, as profiles):
  "Not searched, because it has no name index:" and the works' titles, with a link to that Settings tab. It comes from the rows
  the lookup reads already, so it costs no extra read. A visitor to a
  shared chapter is not shown it, as they are not sent to Settings for
  anything else.

**A sharḥ is found by runs of the matn's words, and a run that is
everywhere is not evidence.** The sharḥ card (`retrieval/sharh.ts`,
`findSharh`) cuts the ḥadīth's matn into up to ten four-word runs
("shingles"), searches the commentary for each on letters alone, and takes
the block that two or more different runs reach. A run that matches more
than 40 blocks of the commentary is a formula of the isnād or of praise, not
this ḥadīth's words, and since reference-works step 8 it is dropped: it used to contribute
its first 40 hits in book order, so two such runs met in an early block
(Hady al-Sārī, Nawawī's introduction) and that block came back as the
passage (FOUND_ISSUES 227). A dropped run is not counted in the card's "n of
m passages matched", and the retrieval log lists it. Measured on the owner's
exports with 30 Riyāḍ ḥadīth (`npm run measure:reference-works -- sharh`,
2026-12-07): Fatḥ al-Bārī right 20 → 21, wrong 4 → 2; al-Minhāj right 13,
wrong 5 → 2; three ḥadīth that are in a commentary are no longer found (one
in Fatḥ, two in al-Minhāj; inferred, not measured: only generic runs reached
their passage). Leaving the books' front matter out of the search as well
was measured and changes none of these numbers, so it was not added (the
owner's Q9). Of Fatḥ's 280 runs 40 are generic, of al-Minhāj's 26.

**A matn is matched to its own sharḥ in two halves.**
(`docs/plans/matn-sharh.md`, PR 3.) `retrieval/matnSharh.ts` reads the
sharḥ's page layout: which words are matn, and where each explanation starts.
`retrieval/matnAlign.ts` lines those words up with the matn and places the
explanations; it knows no divider, number or marker, so a sharḥ laid out
another way needs only another first half. A note is confident or "not sure",
and a note whose number its page prints twice in the matn is never confident.
Measured on two pairs counted by hand (`npm run measure:matn-sharh`,
2026-12-24): confident 152 of 177 with none wrong, and 122 of 136 with one
wrong. A match is synchronous, and on the tablet took 0.25 s and 0.65 s for the
two pairs, so the app runs it in a worker (below).

**A sharḥ that quotes its matn has a reader of its own.**
(`docs/plans/sharh-layouts.md`, PR 1.) `retrieval/matnQuotes.ts` is for a sharḥ
with no numbered notes, which quotes a passage and then explains it. The signs
that open a passage change inside one book, so none is relied on alone: every
paragraph that opens with a quotation is looked up in the matn, and the best run
that only moves forward decides which are passages, which are phrases of one, and
which are mentions. Figures: `docs/plans/sharh-layouts-results.md`.

**A matn's link to its sharḥ is one row, and holds the owner's choices.**
(PR 4.) `matnSharhLinks` (version 15) is keyed by both
Shamela IDs and, like the library's arrangement, is not per book: both books
can be deleted and the row stays. It keeps the matcher's result as returned,
what that was made from, and the choices beside it, so a rebuild replaces the
one and carries the other. One sharḥ of a matn is active; a replaced one keeps
its row and choices, turned off. A choice stays only while the whole matn
paragraph and the whole note, up to the next one, have the same words
(`carryChoices`, `retrieval/matnChoices.ts`; vowels and punctuation do not
count). Otherwise the note is "Not sure" again, even where the matcher is now
confident, and the choice is kept in case its words come back. A work backup
carries the links, and a restore joins them to the tablet's own rather than
writing over them, because one row holds every choice for a pair of books.
For a sharḥ that quotes its matn the row can also hold a passage's first word,
the passage a phrase belongs to, and the owner's word on the whole sharḥ
(`approval`), which names the matches it was said of and holds for no others.
These are optional fields, so the version did not move.

Reading mode shows such a link by passage (PR 3, `retrieval/matnNotes.ts`): under
every paragraph a passage covers, the passage of the word tapped first, and its
phrases one tap deeper. That word is found by `wordAtPoint`, and kept in the
history entry with the open phrases, so Back finds the list as it was. Until the
owner has approved these matches the line says "Not checked yet"; called wrong,
every note is "Not sure". A paragraph with no passage says "No note found".

Which reader a sharḥ gets is decided by `matchBooks` (PR 4,
`retrieval/matnMatches.ts`): the numbered one first, and the quoting one when
that places under half its notes with certainty. When neither works, numbered
notes are kept with the page's warning only at one or more for every ten pages;
fewer are stray numbers, and the layout is "not supported yet". The owner approves such a sharḥ
once, on its Sharh page (`ui/SharhSamples.tsx`): ten certain passages, one from
each tenth of the book, drawn by a hash of the two texts (`samplesOf`). Ten
called right approve it, one called wrong makes every note "Not sure", and either
can be taken back. `judgeSharh` stores it, only of the matches that were shown.
Changed texts, or another `MATCHER_VERSION`, ask for the owner's word again. Such
a pair cannot be shared with students yet (`buildPair` refuses it).

**The owner links a matn to its sharḥ on the Library's Sharh page, and the
matches are checked each time it opens.** (PR 5; `ui/SharhScreen.tsx`, from a
book's ⋯ menu.) The app only suggests, by title (`suggestSharhs`). Nothing
watches for a changed book: whoever is about to show matches calls
`refreshLink` (`retrieval/matnLinking.ts`), which hashes all the matcher reads
of both books and rebuilds when a hash or `MATCHER_VERSION` is not the stored
one, carrying the choices over. Hashing and matching run in a worker
(`matnMatches.worker.ts`): on the tablet, linking pair 2 took 0.9 s, opening the
page again 0.2 s, and the screen never waited more than 41 ms (Chrome and
DuckDuckGo, 2026-12-24). A sharḥ that cannot be matched is not linked, so the
one before it stays. The page warns when under half the notes are matched: the
two pairs have 86% and 90%, and each matn with the other's sharḥ 1.5% and 3.4%.
"Not found" leaves out headings, and the ordinary paragraphs right under a
heading that repeat its words, which a turath book prints (`headingIds`,
`retrieval/matnMatches.ts`). Checked by `npm run verify:sharh`, and the rebuild
and the counts by `npm run verify`.

**In Reading mode a paragraph shows its notes, and Back returns to it.** (PR 6.)
Under the translation of an open paragraph stands what the sharḥ has on it
(`ui/reader/useMatnSharh.ts`, `retrieval/matnNotes.ts`), with no key, network or
finished translation needed: a paragraph with no Gemini key still opens for it.
A note opens the sharḥ through the block link of PR 1, which leaves the sharḥ's
saved place alone until the reader scrolls. The paragraph to come back to is
kept in the matn's own history entry (`returnPlace.ts`): a variable would also
catch the matn opened from the Library, and an address would send every reload
there. Back spends nothing: it shows the stored translation, or awaits a request
still out (`requestsOut`, `useQuickTranslations.ts`), never sending a second.
"Back to matn", in the sharḥ's header where the Library button was, is that same
Back. The sharḥ's entry records that a note opened it, so the button is there on
that visit only.

**What a tap shows can be chosen: Both, Translation or Sharh.** In a matn with a
sharḥ, Reading tapped again in the header opens the choice (it has no button of its
own because portrait has no room for one). It is kept per book on the device
(`ui/reader/tapShows.ts`), Both being no entry at all. Sharh alone sends nothing to
a model: no translation, none ahead, no machine vowelling. A stored translation is
put away, not deleted. A paragraph opened for its sharḥ and then tapped with
translations shown again is translated, where a tap would otherwise close it.

**A note the matcher was not sure of is a question to the owner.** (PR 7.) It offers
up to three places (`retrieval/matnPlaces.ts`): the matcher's guess, then ends of
clauses between the certain notes on either side, by the words each shares with the
note. The same question (`ui/NotePlaces.tsx`) stands under the paragraph and on the
Sharh page, which alone lists the notes set aside with "None of these". An answer
taken back is stored as one, or an older backup would bring the first in again.

**The biography sheet and the sharḥ card draw their Arabic as the reader
does.** Since step 5 the sheet's header, its candidate names and the
entry's blocks, and the sharḥ card's matn and passages, are set in the
reader's own font (`'${settings.fontFamily}', 'Amiri', serif`, as the
dictionary and Qurʾān sheets are; the `arabic` class sets no family), and an
honorific sign (﵁ ﷺ …) in them is drawn as its words through the reader's
renderer (`withHonorifics`, `ui/reader/HonorificText.tsx`). Before, both
printed the sign raw in the system font (FOUND_ISSUES 223), and the five
reference works use 16 signs that Amiri lacks (what Android's own fonts
draw for them has not been seen; check M on the tablet). Neither surface is offset-mapped, so plain `expandHonorifics`
would have done; the shared renderer keeps them looking like the reader,
and brings its one cost: the drawn words cannot be highlighted or
hit-tested there either (FOUND_ISSUES 190), which loses nothing, since
neither has a selection-to-card path.

## Sources and Explain

"Dig deeper" used to re-translate a passage with web search, overwriting work
the user already had. It became **Explain**, on a text selection, answering a
different question: not what the words say but what the phrase means as a
concept. Since 2026-12-02 it is two things (the owner's order "Split Explain
into a free Sources and a paid Explain"): *what is verified is free, and what
is the model's reading is paid for on request and labelled as such.*

- **Sources** (free, no Claude) is the rail's button. It makes a
  `SourcesCard`: the books' own words about the selection, each quote cut by
  the app from a page a source returned and checked, with its reference from
  the source.
- **Explain** (paid, Claude) is a button on that card: one request, Claude's
  reading of the card's quotes, citing them as [n], labelled **"Explanation
  (Claude's reading, unverified)"** with its cost.

A Sources card hangs beneath the translation it falls inside, like an
explanation, and never modifies it. It is kept in the `explanationCards`
store beside the Explain cards made before it, so it is backed up, moved and
shared with no schema change and no new database version. Those older cards
are shown as they were and can be deleted; they are no longer made or
retried.

### Books, not the web

Since 2026-12-01 everything here comes from books only. Explain used to
research with Anthropic's server-side web search and offer the user's library
alongside as excerpts; the owner replaced that, and nothing here searches the
web (translation's own "external lookup" is a separate switch and unchanged).
What a search consults is set by the active **research profile** (Settings →
Translation → Research profiles): which sources, in what order, with which
filters (book, author, category), and what Suggest terms and Explain are told
to look for and how Explain shapes its answer. Four are seeded — *Same author
first*, *Ḥadīth commentary*, *Language*, *Ḥanafī fiqh* — and each is editable.
They live in `AppSettings`, so the feature added no IndexedDB store.

The sources (`src/retrieval/library/`) share one interface, `LibrarySource`:
search, open pages, and, where a source can, resolve a printed page or check a
quotation. A search walks the profile's list through that interface and names
no source, so another library is a class and an entry in the table:

| Source | What it is | Search | Printed page | Quote check |
| --- | --- | --- | --- | --- |
| Your books | the imported books in IndexedDB; works offline | block search, the phrases then their longest words | from the import's own ج/ص records | — |
| turath.io | turath's search API (`api.turath.io`, `ver=3`), through the Worker's `/turath-api` route | `/search`, one request per phrase, with the profile's categories (`cat`, strict) and, for the same author, the author id from turath's record of the selected book; stemming left on; a hit count | `print_pg_to_pg` from `/book?include=indexes`, kept for the session | `/search` in the book: count 0 is not found, a hit confirmed on the page (not called) |
| Shamela | Shamela's hosted MCP server (`mcp.shamela.ws`), through the Worker | `shamela_find_scoped` on the author when the profile asks for the same author (and on book ids when a caller gives them; none does yet), otherwise `shamela_find` with the profile's categories as a priority | — (no tool for it) | — (none offered) |

**turath.io is used without its maker's say-so.** Its API sends CORS headers
only to its own app and publishes no terms; the owner decided to use it through
the Worker anyway, small and politely, and to stop if turath objects or blocks
the Worker (DECISIONS, "Explain with turath"). So the Worker forwards GET only,
none of the page's Origin, Referer or Cookie, with a User-Agent naming this app
and its repository; the app sends at most two requests a second, only when a
search the user confirmed asks, and keeps each page and book index it fetched
in memory for the session (no store). Its text writes honorifics as ligatures
(ﷺ, ﵀, ﵁ …), written out (`expandHonorifics`, `lib/arabic.ts`) before
anything is shown or folded; footnotes follow a line of underscores and are
split off as the editor's. A turath quote is credited "turath.io" and links to
shamela.ws. turath's book files (`files.turath.io`) are not used; import stays
on the Shamela crawl. The source spike that measured both services is in
`local-data/results/sources.md` (gitignored), its recorded responses in
`fixtures/sources/`.

**Which sources are asked.** Your books always. Of the online sources, the
first in the profile's order is asked, and each later one takes over only when
the one before it fails, is rate-limited past its one retry, or finds nothing
(beyond the selection itself) for a phrase of three words or more that the
selection quotes. The seeded profiles list your books, turath, then Shamela:
turath answers precise questions; Shamela steps in where turath cannot. A
profile marked **descriptive or conceptual** (seeded: *Ḥanafī fiqh*) asks
Shamela first, whose ranked, multi-phrase search suits a concept asked from
several angles, and turath takes over if Shamela fails. Profiles saved before
turath existed keep their own lists; turath is offered there to tick.

All three libraries number books and pages the same way — the spike compared
all 3,784 page ids of 9260 — so a reference is Shamela's book and page id
everywhere, `shamela.ws/book/<book>/<page>` is the link on every card, and no
mapping table is kept. A page two sources both find is kept once, as the
earlier source's in the profile's order (own books first, so the reader's copy
wins and Shamela is not asked to open it).

### How a Sources card is made

1. **The search box.** The card opens with an editable box, one phrase per
   line (at most four), prefilled from the selection: its first sentence, as
   plain letters (no harakāt, punctuation or brackets), cut to six words.
   turath searches every word of a phrase, so a whole paragraph would find
   nothing but itself; six words keep a short selection whole and give a long
   one a start to edit (`queryFromSelection`, `retrieval/library/sourceQuotes.ts`,
   says why in full). **Nothing is searched until the user taps Search.**
2. **Suggest terms** (optional, a tap): Gemini Flash-Lite writes one to four
   Arabic search phrases into the box, from the selection, its paragraph and
   the profile's focus. That is all it writes; the user edits them and still
   taps Search. It needs a Gemini key and a connection. The selection and its
   paragraph go to Gemini as they are, verses and ḥadīth included (the
   scripture rule is about what a model writes, and this writes search
   phrases only, never English).
3. **Pages.** Your books and the lead online source are searched (the others
   only on a handover, above) — a same-author scope first when the profile
   asks for one — and at most four pages a source are opened, body and
   footnotes. A "book vol/page" in the selection is resolved to its page (by
   your books, then turath; Shamela cannot) and opened first. A search snippet
   is never quoted; only opened pages are.
4. **Quotes.** On each opened page the app finds each phrase — its words in
   order, a page's word allowed a joined و ف ب ك ل the phrase's does not
   («وحبس النفس» for «حبس النفس»), else all its words in one sentence — and
   quotes the sentence that holds it, with the sentence before and after when
   it is short. The slice is the page's own characters (`pageUnits` offsets
   into the text as fetched) and passes the same check every quoted passage
   has passed since Explain moved to library sources (`checkQuote`: after
   `normalize`, the letter fold and the honorific ligatures, the slice is a
   run of the page's words). A page on which no phrase stands word for word
   gets no quote and is counted on the card: turath stems and Shamela ranks
   by meaning, and a quote at a guess would put words on the card that were
   never found. Quotes are numbered from 1 once, when the card is made.
   Fetched text and `Block.text` are never altered. A quote's reference is the
   page's own fields — book, author, ج/ص, page id, the shamela.ws link —
   and where a source counts its hits (turath), the card shows its total.

A quote from a page's footnotes is labelled as the editor's or a
commentator's, never the author's. Shamela's results are read only through
their fields; the instructions its server sends an LLM client are not used.

**Translate**, per quote, on a tap: the quote goes through `segmentSelection`
first (`translation/offline/passageCut.ts`), so a verse carries the bundled
muṣḥaf's English; a ḥadīth, including speech quoted between ((…)) or «…», is
looked for by its text in the imported collections (the card path's
enrichment) and carries their verified English when recognised whole, else its
Arabic with the ḥadīth it is part of named in English («Ṣaḥīḥ al-Bukhārī 1»),
else its Arabic labelled an unidentified ḥadīth. Only the prose between them
is sent, to Gemini Flash-Lite in one request, and the card marks it as the
model's. A quote that is scripture alone asks no model; one with prose and no
Gemini key says so and sends nothing.

### How Explain runs

One Claude request: the selection, the profile's focus and answer shape, and
the card's quotes, numbered as the card numbers them, each with its book,
author, and whether it is a footnote. Claude's tool has one field, the
explanation, so there is nowhere for a quotation or a reference of its own;
it is told to cite quotes as [n] and never to quote a book or write a title,
page or link. Every [n] that names no quote on the card is removed and
counted (`limitCitations`, `translation/explain.ts`; a range or Arabic-Indic
digits are read too), and when any was removed, the reply as it came is kept
beside it. The model is always Sonnet 5.6, whatever the
profile's (the owner's order, 2026-12-22): a profile on Haiku does not move
Explain to Haiku.

**Nothing is thrown away.** The request's limit has room for thinking and a
reply cut off is retried once at the model's ceiling (FOUND_ISSUES 114; see
"Claude's limit also holds its thinking"). A failure keeps what came back with
the reason and a **Retry**; a retry of one that kept a reply, or cost
anything, is a new explanation beside it, so neither is ever overwritten. A
search, translation or explanation cut off by a closed tab is read back as
cut off, with Search again, Translate or Retry, never as a spinner that
cannot end (`settleInterrupted`).

**Rate limits.** A source that limits requests (HTTP 429), or turath answering
a 5xx, is retried once in a search, after the wait it asks for (the Worker
passes `Retry-After` on for Shamela and turath), and if it limits again it is
left for the rest of that search; the next source carries on, and the card
says so. A source that asks for more than 10 s is not retried at all. A limit
is never worked around. A source out of reach is handed over at once, also with
a note.

The selected passage is never its own evidence: your books' page is built
without the selected blocks, and another source's copy of the selected page
is not opened.

**Offline, or with no keys**, Sources still searches your books and quotes
them with their ج/ص — a first-class answer, not a consolation. Suggest terms,
Translate and Explain need a connection and their key. A shared chapter shows
Sources cards read-only, quotes, translations and explanations included, but
never their cost, and offers none of the controls.

Cards made before 2026-12-01 keep their own-library excerpts and web sources,
and those made between then and 2026-12-02 their passages, and still show
them.

## Reading mode

A second way to read a book, for following a lesson live: tap a paragraph,
read its quick translation under it, keep reading. Study mode — select,
translate into a card, mark — is unchanged. Called Lecture mode until the
owner renamed it on 2026-12-02 (`docs/plans/reading-vowels.md`, D1); the plan
it was built from is `docs/plans/lecture-mode.md`. The header's **Study |
Reading** switch is per book and remembered on this device
(`shamela-reader.reading-mode.<bookId>` in localStorage, written `reading`;
an entry written `lecture` before the rename still opens the book in Reading
mode; it travels in a whole-tablet transfer, not in the work backup). A
shared chapter is always read in Study and shows no switch: a visitor has no
key.

**Gestures: a tap translates, a long press selects** (selection step P5,
`docs/plans/selection.md`, at the owner's request; it reversed two of
`lecture-mode.md`'s decisions, D5 and D6, as DECISIONS records).

- **A tap anywhere on a paragraph** opens or closes its quick translation —
  on a verse, a ḥadīth or a name in it too, so a paragraph that is entirely
  a verse is translated like any other. A block with no words in it (a divider,
  a lone bracket) opens nothing. The tap waits 300 ms first
  (`readingTap.ts`), so the two clicks of a double-tap never open and close
  it. Under the quick translation, **"In this paragraph:"** has a chip for
  each verse, ḥadīth and name marked in the paragraph; a chip opens the same
  sheet a tap on the words opens in Study, anchored to the chip. The chips
  show whatever the translation's state, loading or failed included.
- **A long press selects**, natively, as in Study: the same handles, the
  same system bar, and once the selection settles the same rail with
  Study's whole list (Translate, Sources, Biography, Meaning, Dictionary and
  the marks). Only the quick translation stays unselectable
  (`.reader-reading-mode` in `index.css`). The click a long press may send
  translates nothing, and a tap while text is selected only clears it: both
  are refused by the selection controller's tap rule (`tapAllowed`, see
  "When a selection counts, and when a tap does").
- **The margin is not a marking control** (marks still show), so a tap near
  it while following a lesson marks nothing; marks are made from the rail.
- **A double-tap opens the dictionary**, as in Study (see "Selection
  actions").
- Switching from Study to Reading clears any selection.

**The same pipeline as a card, a cheaper model.** A quick translation is the
paragraph whole, translated by `translateOnCloud` (`ui/reader/cloudTranslation.ts`)
— the card's own cloud half, moved out of `translate` so both run the same
steps: the profile's prompt and glossary, the fallback chain and the
cross-provider switch, the verses and ḥadīth replaced by their verified text
or "translation unavailable" (`enrichSegments`), the model's wording of
scripture inside prose marked, the verified excerpts, the glossary pass. Only
the model (`QUICK_TRANSLATION_MODEL`, Gemini's default, Flash Lite 3.5) and
the store differ. Cloud cards cut scripture *after* the answer, in
enrichment; `segmentSelection`, which cuts it before, is the on-device
path's, and a quick translation follows the cloud card (DECISIONS, "Decided
for Lecture mode", D1). No Gemini key: a notice, and nothing falls to the
profile's provider. A paid response is never discarded: a failure is stored
with what came back and the reason, and shown under the paragraph with Retry.
While it is in flight the paragraph says "Translating…" and nothing else —
the stream is the model's raw reply.

**Retranslate** asks for a finished translation again, always on the same
quick model: a quiet word at the end of its first line, or a button in the
notice where the app itself says words are missing (a reply can be well-formed
and still leave some out). The old translation stays on screen and in the
store until the new one is stored. A new one that fails is shown above it with
Retry; one that stops part-way where the old did not stays in the Quick tab
and does not take its place. The harakāt already there are kept, so one tap is
one translation request. Asked on "Your card", it makes a quick translation
that is shown instead; the card itself is not changed, and the new one can be
kept as a card beside it (`isKeptAsCard`).

**Where they are kept.** In their own store, `quickTranslations` (DB version
**14**), rows shaped like a card, keyed by `quickCacheKeyFor` — `cacheKeyFor`
unchanged, with the quick provider and model in place of the profile's. So a
card of the same paragraph on the same model is the same translation: shown
for nothing, never copied. Per book, kept when a book is replaced, deleted
with it, in the work backup (an older backup without them restores as
before) and the whole-tablet transfer (which refuses a v13 file: update both
tablets together), never in a shared chapter. Which paragraphs are open is
memory only, so after a reload every row is its estimated height again
(trap 7).

**Translate ahead.** After a tap, the next N paragraphs of the chapter
(Settings → Reading, 0–5, default 2; `translateAhead.ts`) are asked for in
the background, one at a time, stored and not opened: within the same table
of contents node, or up to the next heading where a block has none; empty
blocks, dividers and headings not counted; a paragraph with any row under
today's key, a request out, or a served card passed over. Never while
offline, never while the last quick request failed (until one succeeds).
Each opening tap takes the run's id at once, so another tap, switching to
Study or leaving the book stops a run before its next request. Each request
counts in the session line. A paragraph tapped while its own request ahead is
loading stops that run: the paragraphs after it wait for their own tap.

**The Quick tab.** A fourth button in the card panel, beside Visible, Section
and All — not a saved scope. Offered in Reading mode, and in Study where the book
has quick translations; never in a shared chapter. It lists them in book
order with **Keep as card** (a copy into `cards`: a new id, open, the rest as
it is, so the cache serves it to a Study selection of the paragraph on that
model) and **Delete**. Prose whose English holds the model's wording of a
verse or ḥadīth is marked, with a card's whole-segment label. A card made
active leaves the tab for the cards, and the panel brings it into view —
also when it is the card already active, which in Study now scrolls the
panel to it again.

**Machine vowelling (tashkīl)**, behind Experimental features and its own
switch in Settings → Reading. An open paragraph's quick translation brings
one more request: the paragraph's prose, vowelled by Gemini
(`translation/tashkil.ts`). Display only — `Block.text` is never changed —
and labelled "Machine vowelling — harakāt added by Gemini …, not the book's".
Never a block that is a verse or a ḥadīth matn; in any other block the marked
verses and ḥadīth (entity ranges, once the book's entities have loaded) and
the book's own printed verse text and quoted prophetic speech (`spans`) are
cut out and never sent, and come back as printed. Accepted only if, with its
harakāt removed (fatḥa, ḍamma, kasra, sukūn, shadda, tanwīn, the dagger
alif — no other mark), its letters are the paragraph's own (NFC; hamza
seats, alif forms, tāʾ marbūṭa and tatweel not folded), every haraka the
paragraph already had is kept, and no letter the model wrote on has two vowels; otherwise
discarded, with the reason, and the paragraph shown plain. An accepted one is
stored on the quick row and checked again, letters and scripture, before it
is shown. A reply Gemini stops (RECITATION is likely on well-known texts) is
discarded too. A failed quick row's error panel shows the raw reply, which
may hold the model's wording of a verse — as a failed card's does.

**Show vowelling (harakāt)**, in Settings → Reading and on by default,
decides whether any vowelling is shown at all: off, a paragraph shows no
vowelling and none is asked for (see "Vowelling on cards").

## Vowelling on cards

A translation card's Arabic shown again with harakāt, as a layer, behind the
same switches as Reading mode's machine vowelling (Experimental features,
then Machine vowelling in Settings → Reading). Plan:
`docs/plans/reading-vowels.md`; code: `translation/cardVowelling.ts` and
the card's control, `ui/reader/useCardVowels.ts`. The segments are never
changed: what is accepted is stored beside them, on the card
(`TranslationCard.vowels`, one entry per segment, with its source and the
segment's Arabic it was made for, shown only while the segment still reads
so). No new store and no DB version change: the field travels wherever the
card does — the work backup, the tablet transfer, a shared chapter.

**The Vowels button**, in the card's footer, fills what is missing and shows
the layer; pressed again it hides it. A card with stored vowelling opens with
it shown. Each segment gets its vowels from its own kind of source, and never
another's:

- **A verse**: the bundled muṣḥaf's own words for exactly the words the card
  quotes (`QuranIndex.vowelledQuote`): the quotation, its brackets aside,
  folded and found in the muṣḥaf (inside its reference, or only where it
  occurs once), mapped back onto the muṣḥaf's words; a word quoted without
  its «وَ» is cut to the part quoted. The text is the muṣḥaf's Uthmānī
  spelling, labelled "Vowelled from the muṣḥaf". No request.
- **A ḥadīth**: the Arabic of the source its English came from — the
  sunnah.com record cached when the card was made, or the imported
  hadith-json entry confirmed against the segment near its reference — laid
  on the card's own letters (`transferHarakat` in `lib/arabic.ts`) only when
  the matn's Arabic letters are one unbroken run of the source's, letter for
  letter; a haraka the card already has must be the source's too. Labelled
  with its source. Otherwise shown as printed, with the reason, and never
  sent to a model. Nothing is fetched. (No sunnah.com dump import exists yet;
  it would be one more source in `hadithVowelSource`.)
- **Prose and poetry**: Reading mode's machine vowelling, one
  `requestTashkil` per press for all the card's prose, with the verses and
  ḥadīth the reader knows of in the card's blocks cut out first
  (`blockScriptureRanges`, the same ranges Reading mode cuts, clipped to the
  selection and found in each segment). Each segment is checked on its own
  (`checkTashkil`) and kept or refused on its own. Not before the book's
  entities have loaded, not without a Gemini key, not offline; counted in the
  session line. A refused segment is not asked again until a reload.

**Keep as card** lays the quick row's accepted machine vowelling on the new
card's prose segments (`vowelsFromQuick`, the same letter-for-letter
transfer), so the card shows it with no request.

**In a shared chapter** the visitor sees the stored vowelling and no button.

**Show vowelling (harakāt)** (`AppSettings.showVowelling`, Settings →
Reading, on by default, not experimental): off, cards and Reading mode show
the plain text, the Vowels button is gone and nothing is asked for; nothing
stored is touched, and it all comes back when it is on.

## Selection actions

Selection actions live in a **bar pinned to the bottom edge**, not a toolbar
floating over the selection.

On Android the system draws its own action bar (Copy / Share / Select all) next
to the selected text, above the WebView. A floating toolbar competes for exactly
that space and loses — the app's actions end up covered. A bottom bar sits clear
of it, both are visible at once, and the native handles stay usable while the
app's actions remain reachable.

Two consequences follow, and both simplify things:

- **The selection is never cleared**, so its native highlight is what the user
  sees. No pending-selection layer is needed.
- **Anchors are resolved when an action is tapped**, never when the selection is
  made. Nothing is stored in between — no `Range`, no rect — so there is no
  dangling reference across a virtualized scroll, and a range still being
  adjusted with the handles is never read half-finished.

The signal is `selectionchange` on `document`, debounced at 150 ms. It is not
`pointerup` on the reader: on Android the selection handles are native UI drawn
above the WebView, so dragging them delivers no pointer event to the page at
all — a `pointerup` handler fires only on some later, unrelated tap.

### When a selection counts, and when a tap does

`ui/reader/useSelectionController.ts` owns the selection's state, in four
steps (docs/plans/selection.md, step P4c):

- **idle**: nothing selected.
- **selecting**: a selection exists and is changing. Either a pointer is down
  on the text, or the last `selectionchange` came less than 150 ms ago. The
  handles send no pointer events, so for a handle drag the time is the only
  signal.
- **settled**: still for 150 ms, with no pointer down on the text. The rail
  shows only here, so it is out of the way while a selection is being made
  or a handle dragged.
- **acting**: an action is running. The `selectionchange` its own clearing
  sends is ignored, then the state is idle again.

**A tap is decided at pointerdown, not at click.** On Android a tap on the page
collapses the selection *before* its click arrives. P3 measured it in
DuckDuckGo on the tablet: "range" at pointerdown, "caret" at click (H2). So a
tap meant only to clear a selection looked, by the time of its click, like a
tap on bare text, and opened the name or verse under it.

The controller remembers each gesture on the text from its pointerdown, using
capture-phase passive listeners. `tapAllowed`, which BlockList asks before an
entity tap in Study or a paragraph tap in Reading mode (where text selects
too since step P5), says no when the gesture:
- began with a selection;
- was held 500 ms or longer (Android's long-press time on the tablet);
- moved 8 px or more;
- was cancelled; or
- made a selection.

The clearing itself is still the browser's. Each transition goes to the
selection log as a `state` record, and so does each tap the gesture refused,
with its reason. A tap refused because a selection still stood at its click
is not recorded.

### The page scrolls, not a box inside it

A selection several screens long has to be dragged with the native handles,
and Android's handles only autoscroll the **document** — dragged to the edge of
a nested scroller nothing moves, and they clip wrongly against its edges. So
the reader is a window virtualizer (`useWindowVirtualizer`): the page itself
scrolls, the header is `position: sticky`, and in side-by-side layout the card
panel (or Search, in its place) is a sticky column scrolling on its own; in
portrait the cards sheet is held to the bottom of the screen, and Search is a
drawer over the text, as it is beside the text with the cards hidden.

The margin is wide — 200 blocks either side of the screen stay mounted — so a
finger-dragged selection of about 200 paragraphs never spans an unmounted
block. Each paragraph renders with `content-visibility: auto` and a
`contain-intrinsic-size` from the height estimate, so the browser skips laying
out the off-screen ones and rows are memoized so a scroll frame does not
rebuild them. Two things keep positions honest with that much off-screen text:

- the estimate is the text's estimated height (from the column's real width)
  **plus exactly the block type's margins and padding**, so a never-shown block
  measures exactly its estimate and does not nudge the scroll position as it
  mounts;
- a jump (ج/ص, contents, search, read marks, the saved position on load)
  checks where its target actually landed and repeats until it stays put.

When the column changes width (the screen turned, the panel dragged or hidden),
every height above the reader changes. The heights are then estimated afresh
and the block being read is held under the header, at the same share of its
length, until they settle or the reader touches the page (`useKeepPlace.ts`,
FOUND_ISSUES 252).

The contents drawer lies over the page with a list that scrolls on its own. It
opens with the current heading in the middle of that list, by setting the
list's `scrollTop`: `scrollIntoView` may scroll the page as well. The list
contains its overscroll, so a flick past its end does not scroll the text
behind (`TocDrawer.tsx`).

The endpoint pins (`selectionPins.ts`) stay as a safety net for a selection
longer than the margin. Checked in Chromium on touch profiles by
`npm run verify:selection` and `npm run verify:reader`.

Selectability is opt-in. Every non-text surface carries `user-select: none`, so
aiming at a control never starts a selection and never summons the system bar
over the app.

Double-tap on a word skips the bar entirely and opens the dictionary sheet
directly, since the intent there is unambiguous. The word is the browser's
word selection where the double-tap made one (Chrome on a desktop), and
otherwise the word measured under the point (`wordAtPoint`); either way the
selection, or the caret, is cleared (`dictionaryWordFor` in
`useSelectionController.ts`). Both, because DuckDuckGo on the owner's tablet
sends both taps and a `dblclick` but selects no word, leaving a caret (W8 by
finger, 2026-12-05): before selection step P5 Study read the selection only
and opened nothing there. The drawn words of an honorific have no
characters to measure, so a double-tap on them finds nothing on the tablet
(FOUND_ISSUES 190). A Reading-mode tap still waiting for its 300 ms is
dropped by the double-tap.

### Selection log

Selection goes wrong on the tablet, in DuckDuckGo's WebView, which cannot be
inspected. So while **Experimental features** is on, the reader keeps a log
of what it saw (`services/selectionLog.ts`), and Settings → About → Selection
log copies it out as plain text with the version ("Copy selection report"),
for a bug report or a PR. Its excerpts are book text and the repository is
public, so a report goes into a PR only when it was made on the synthetic
books the checks build, never on a real book.

- **What it records:** each touch, pen or mouse pointer that goes down on the
  text (type, rounded position, how long, how far it moved), the clicks,
  double-clicks and context menus, the debounced selection peek with the raw
  `selectionchange` events counted since the last, every action tapped with
  the anchor it resolved (block ids and offsets), viewport and orientation
  changes, and the browser's user agent once per session. Each pointer and
  click record says whether a selection existed at that moment.
- **What it never records:** an API key, or a whole selection. A selection
  is its length and its first and last 12 characters. The retrieval log's
  rules apply as written.
- **Where it lives:** memory only, the last 500 records. It survives moving
  to Settings, not a reload.
- **What it costs:** with the switch off, one boolean test per
  `selectionchange`; its pointer, click and viewport listeners are not
  attached at all.

The selection controller's states are recorded as `state` records: every
transition with its cause, and every tap refused with its reason (step P4c
of `docs/plans/selection.md`). Restored or lost selections (P6) will be
recorded too; their record kinds are already named.

### Testing on the tablet

Check W (`npm run verify:device`, `scripts/verify-device.mjs`) makes real
touches in DuckDuckGo on the tablet through adb and asserts on what the app
recorded. It runs on the owner's PC with the tablet on USB:

1. Once: on the tablet, Developer options → USB debugging on; connect it and
   accept "Allow USB debugging?". `adb devices` must list it as `device`.
2. In one terminal, and left running: `npm run dev -- --port 5181 --strictPort`.
3. In another: `npm run verify:device`. It runs `adb reverse tcp:5181
   tcp:5181` itself, opens DuckDuckGo on `http://localhost:5181`, and turns
   the tablet to landscape and then portrait (and back as it was at the
   end). The first time, dismiss whatever DuckDuckGo shows over the page,
   and run it again. `--only W1,W12` and `--orientation landscape` narrow a
   run; `--dry` prints the gestures without touching anything. `--bar
   bottom` is for a DuckDuckGo with its address bar moved to the bottom.

It touches only DuckDuckGo's page. Each orientation starts by reading the
WebView's bounds from Android (`uiautomator dump`), and a gesture with any
point outside them, or above the page's top as calibration follows it, is
refused and stops that case. The first tablet runs guessed the page's place
instead, missed Samsung's taskbar, and opened Google Messages and Google
Photos from it. And it normally opens one tab per run: DuckDuckGo opens every intent
in a new tab (Chrome's `com.android.browser.application_id` does not stop
it), so after the first case the harness leaves the next seed route at the
dev server's `/__hashiya/go`, and the harness tab, polling while in front,
goes there itself; when it does not within 6 s, an intent opens another
tab. A harness tab sent to the background goes to
`about:blank`, so it cannot save its reading position over the next seed's.

It prints PASS, FAIL, NOT-REALISTIC (adb cannot make the gesture as a finger
does: a double-tap's two taps come too far apart) or BASELINE (a case for a
later step, recorded and not judged) per case and orientation, then what the
run says about the plan's questions H1–H10. Screenshots go to
`.verify/device/`, which is gitignored.

How it sees anything: in a dev build only, `src/app/devHooks.ts` sends every
selection-log record to the dev server (`/__hashiya/selection-log`, a Vite
plugin in `vite.config.ts` that answers loopback only), and reports where the
fixture's words, the selection's ends and the rail are on screen. The
harness reads that back. `#/dev/seed/device` writes the synthetic books of
`scripts/selectionFixture.mjs` (the ones check S selects in Chromium) and
turns **Experimental features on for that origin**, where it stays on until
switched off; nothing else in a dev session touches settings, and nothing
touches a key. `localhost:5181` is an origin of its own, so the owner's
library is never seen. None of it reaches a build: `npm run build` (and with
it the deploy and `npm run stage`) fails if `dist/` holds the sink's path or
the dev hook's marker (`scripts/check-dev-only.mjs`).

Checks S and R also run in Playwright's WebKit as an early warning for the
iPad: `VERIFY_BROWSER=webkit node scripts/verify-selection.mjs` (S) and
`VERIFY_BROWSER=webkit node scripts/verify-reader-scroll.mjs` (R's
Reading-mode scenarios), against a build, after `npx playwright install
webkit` once. They report and never gate. At P3, S passed 149 of 171 there:
WebKit refuses the page's clipboard calls without a gesture, so the five
selection-report checks fail in each profile; FOUND_ISSUES 187's tanwīn case
in each; 190's double-tap on ﷺ on touch; and, in landscape on touch, a
selection across marked text and Biography for a name. R's Reading-mode
scenarios passed 19 of 21.

What only a finger shows: the S Pen's side button, a real double-tap, and
how the long-press and the system bar feel.

## Reading marks

Preparation marks mirroring the practice with a printed copy: **skip** is a
background highlight (pass over this), **read** is an underline (cover this).
They are visual only — nothing hides, collapses, reorders or filters, and there
is deliberately no "session view".

- **Margin tap** (right margin, the start side in RTL) toggles skip on a block;
  tapping an existing band clears it. A long press opens Skip / Read / Clear /
  Add note. The 44px target distinguishes tap from press by hand, cancelling on
  more than 8px of movement, so scrolling through the margin never marks
  anything.
- **The selection toolbar** gains Skip / Read / Clear for span-scope marks.
- Marks **with notes** appear in the card panel as note cards, sharing collapse,
  inline markers and scoping with translation cards. Bare marks do not — a
  prepared volume holds thousands and they would drown the panel.

### The rendering problem

A block can carry six overlapping layers at once: block-type styling, parser
inline runs, entity tinting, a skip mark, a read mark, and the live selection.
Overlapping ranges **cannot** be nested — the markup breaks and so does text
selection across the seams. `annotations.ts` instead collects every boundary any
layer introduces, sorts them, and emits one element per gap carrying the union
of the styles over it. The DOM stays flat, selection works across the whole
block, and a seventh layer is one more field.

Each layer gets its own channel: skip is a warm amber background
(`--tint-skip`) plus a margin band (`--color-skip-band`), read is an
`accent` underline offset clear of Arabic descenders, verses and ḥadīth are
tints (`--tint-verse`, `--tint-hadith`), translated ranges are a border in
the *left* margin, and block type is text style. Each is a token with a
light and a dark value (see "Dark mode"). Skip's real signal is the band,
which lets its background stay faint enough that a skipped passage is still
comfortable to read — which matters, since the user may still be asked
about one.

Two subtleties worth knowing:

- **Span mark offsets snap outward to whole words.** Arabic is cursive; a
  boundary inside a word would put its letters in separate elements and risk
  breaking the join.
- **A subdivided entity is never isolated piecewise.** `unicode-bidi: isolate`
  is applied only when a segment covers its entity whole — isolating each
  fragment separately would split one quotation across several isolates and
  change how it resolves, the opposite of the intent.

### The schools' names in colour

In *al-Fiqh ʿalā al-Madhāhib al-Arbaʿa* (9849) the plural names of the four
schools can be coloured, in every paragraph, footnotes included: Mālikī
yellow, Ḥanafī green, Ḥanbalī red, Shāfiʿī blue
(`docs/plans/madhhab-colours.md`). Dark draws a coloured underline and light
colours the word. The switch is in the book's Library menu, off by default and
kept per book in localStorage (`madhhab/shownNames.ts`); like the reading
mode, it travels in a whole-tablet transfer, not in the work backup, and a
shared chapter shows no colours. It is offered only for turath's copy, the
text the rule was measured on: 120 of 120 names right, no other word coloured.

A name is one more layer in `annotations.ts`, drawn in an element of its own
inside the segment's: a read mark underlines too, and one element has one
underline. It goes round a search hit, so a hit keeps its own text colour, and
a name inside a verse is not marked. It takes no taps. Checked by
`npm run verify:madhhab` (the rule and the switch) and
`npm run verify:madhhab-reader` (the reader and the menu).

### Masāʾil saved to be asked again

(`docs/plans/masala-cards.md`, PRs 1 to 4.) In Reading mode the last line under an open paragraph is "Save
masʾala" (`ui/reader/useMasala.ts`, `MasalaLine.tsx`, `MasalaSheet.tsx`). Its sheet
holds that paragraph, takes the ones before and after it up to the next heading,
and says of each whether it is the ruling or its evidence. Nothing has to be
typed, and saving needs nothing sent: the question is the chapter's heading and the
ruling's first three words (`masala/draft.ts`), until Gemini has worded one. A paragraph opens for this line alone, so it can
be saved with no key, no network and whatever a tap shows. Headings and footnotes
offer none, and a shared view never does. Once saved the line says when the card
is asked, and opens it, to read or delete. The card is found again by its
paragraph's id and words: a book imported again may number its paragraphs
differently, so the same words elsewhere are followed, and changed or missing
words are said on the card, which shows its own copy.

**Review** (`ui/review/ReviewScreen.tsx`) is the Library's "Review · n", there only
when a card is due. One card at a time: the question, then the ruling, then the
evidence, each when tapped, then Forgot, Partly or Knew it with the next date on
each. It asks no key and no network: a translation is offered only where one is
stored. Every answer is stored as it is given, and what is left to ask is read
from the answers (`reviewQueue`), so leaving half-way loses nothing; a card
forgotten today comes once more at the end. "Show answer", "Show evidence" and
the grades take no tap for their first 0.4 s, because they stand where the last
ones did: a double tap on "Show answer" would grade the card. "Open in the book"
keeps the card, as far as it was open, in Review's own history entry, so
Android's Back and the reader's "Back to review" return to it. Opened from the
Library, or on a later day, Review starts with a question.

**Gemini's question** (`masala/question.ts`, `app/masalaQuestions.ts`). While the app
is open and online with a Gemini key, on any screen but a shared one, the cards that
still ask with the heading are sent one at a time to the quick model: the heading and
the paragraphs' prose. Verses, ḥadīth and whatever stands in quotation marks are cut out
first, for many books print a ḥadīth with no other mark; of a paragraph that a quotation
runs into or out of, nothing is sent, and a heading that brings in a verse or a ḥadīth is
left out. Where the marks are is read from the book as it stands, so nothing is sent of a
card whose book is gone, has changed there, or has still to be looked through for them
(`entitiesAreCurrent`, `quran/entityService.ts`), or whose import has not finished. The
limits: a ḥadīth the book quotes in plain words, and nobody has marked, is prose to the app,
and a quotation is followed over six paragraphs. And a book in which no verse, ḥadīth or
name at all was found counts as not looked through: its cards keep the heading. What comes back must be one question in English that repeats no four words of the
passage in a row, and whose Arabic words are all in the passage or its heading, prefixes and
endings aside, for a model misspells («النجاة» for «النجاسة»). If it is not, Gemini is told
why and asked once more. After that the heading stays, marked `refused`, so that the card is not
asked for again at every opening. A lost network, a rejected key or a busy model marks
nothing and is tried again at the next opening, return to the app or save. Nobody has read the question
before it is asked, so it says "Question by Gemini". "Another question", under a shown
answer in Review, asks for a different one; "Edit question", there and on the card in the
reader, is the owner's own wording, and never needed.

`masalaCards` (version 17) holds a question, the paragraphs
copied from the book, and every answer given. Like a matn's link it is not per
book: the cards stay when the book is deleted or replaced.

**The next date is not stored.** `dueDay` (`masala/review.ts`) works it out from
the day the card was saved and its answers, so a restore can join two tablets'
histories and need not choose between two dates. One answer a day counts, the
first: the second asking of a forgotten card is marked `again`, and a card two
tablets both asked in one day was still reviewed once. Days are calendar days
on the device's clock, turning at 4:00, so a clock change moves nothing.

**An answer does not touch `updatedAt`.** Of two copies of a card a restore keeps
the one edited later, with the answers of both, each once
(`mergeMasalaCards`, `idbWork.ts`). Were an answer an edit, reviewing on one
tablet would undo a question changed on the other. For the same reason
`addMasalaAnswer` adds to the row as stored, and `putMasalaCard` never drops an
answer. A question is written by `replaceMasalaQuestion`, only in the place of the one
it was asked for, so one from Gemini that arrives late never replaces the owner's. One
the app fetched by itself is no edit either; a join takes it where the copy kept still
has the heading. A card deleted since a backup was made comes back with it, as
translation cards do. Checked by `npm run verify:masala` (the dates, what a card
is made of, what is sent and which question is refused), `npm run verify:masala-reader` (saving, deleting and Gemini's question in the reader),
`npm run verify:masala-review` (Review), `npm run verify:requests` (the request)
and `npm run verify:storage` (the store and the join).

## Dark mode

Settings → Display → **Theme**: System, Light or Dark, kept per device. The
plan, with every measurement and the owner's answers, is
[docs/plans/dark-mode.md](docs/plans/dark-mode.md).

### The default: System

A device that has not chosen draws `DEFAULT_THEME` (`src/app/theme.ts`):
**System**, so the page follows the device's light or dark setting. It was
Light in v0.6.36, the first release with dark mode, so that nothing looked
different to anyone until they chose Dark; the owner moved it to System on
2026-12-07 (docs/refactor/DECISIONS.md). The default is not stored:
`AppSettings.theme` stays unset until a choice is made, and the
localStorage mirror is removed while it is unset, so changing the one
constant (and the pre-paint script's copy, which check C holds equal) moved
every device that never chose, from its first frame, while one that chose
Light keeps Light. A default written into the settings row would have
stayed Light on every device that had saved any setting.

### Tokens, not `dark:` classes

Every colour is a token in `src/index.css`. The `@theme` block holds the light
values, and Tailwind v4 compiles a utility such as `bg-surface` to
`var(--color-surface)`; `:root[data-theme='dark']` gives every token its dark
value. A component writes `bg-surface`, never `bg-white` and never
`dark:bg-…`. One class per element means the two themes cannot drift apart:
a theme is a second set of values, not a second set of classes to keep in
step by hand across some fifty files. The reading tints (verse, ḥadīth, skip,
selection) are custom properties in a plain `:root` block and again in the
dark block, because dark draws them at other strengths. Check C fails on any
palette class, bracketed colour, quoted hex or colour function in `src/`
outside `index.css` (the two black shadows excepted; a named colour like
`'white'` in a style object it does not see), on any `dark:` variant, which
in Tailwind v4 follows the system rather than the chosen theme, and on a
colour token with no dark value.

Tailwind orders utilities of one property by name, not by where they appear
in `className`, so renaming a class can change which of two conflicting ones
wins. Step 2 of the plan renamed every colour class and compared U's dumps
through the rename map to show that nothing else changed: the light theme
stayed byte-identical.

### Before the first paint

Settings live in IndexedDB, which opens only after React has mounted. Waiting
for it would paint the page light and then switch, a white flash at night.
So `ThemeSync` (`src/app/theme.ts`) mirrors the choice into localStorage
(`shamela-reader.theme`), and an inline script in `index.html` reads it and
sets `<html data-theme>` before the body is parsed. Without the attribute the
page is light, so a failed script leaves the app as it looked before dark
mode. Check U loads every page it captures this way and requires the
resolved theme on `<html>` when `<body>` is inserted, and no other value
after. With no mirror (no choice made) the script draws its copy of the
default. Headless Chromium on the owner's PC paints only for a screenshot, so
the frame itself cannot be caught; nothing paints before `<body>`, and the
colours follow the attribute alone.

The mirror is out of step with the settings row only after a whole-tablet
file with no mirror in it is restored: one from a device that never chose a
theme (the mirror is removed while nothing is chosen) or from a build before
dark mode. The restore copies the file's `shamela-reader.*` entries over
this tablet's and leaves this tablet's mirror, so the next load is drawn in
this tablet's old theme until ThemeSync runs (FOUND_ISSUES 206). A
work-backup import calls `reload()` in the same page, and a whole-tablet
restore of a file that has a mirror copies it with the row.

### Shares and the status bar

A shared chapter (`#/share/<id>/<key>`) is drawn in the default, whatever
this device has chosen: it is someone else's text. With the default at
System it follows the visitor's system setting, read in the visitor's own
light, as the plan's D6 has it (v0.6.36, with a Light default, drew every
share light). The pre-paint script tests the hash with the same pattern
`parseHash` uses, and check C holds the two equal.

Android's status bar takes its colour from two `theme-color` metas with
`prefers-color-scheme` media queries, which serve System with no script. An
explicit Light or Dark, which a media query cannot express, is written into
both by the script and by `applyTheme`; each meta keeps its own colour in
`data-own` for a return to System. The installed app's splash comes from the
manifest's single `background_color`, which stays light until the tablet
check decides otherwise (the plan's Q9).

### The palette

A warm dark grey, not black: page `#1c1a17`, cards `#25221e`, text
`#e8e1d4`. Arabic body text is 13.35:1 (light 15.43:1), inside the 12–15:1
band that keeps ḥarakāt crisp without the halation of near-white on black,
which on a dimmed tablet smears thin strokes. Pure black was rejected: the
screen is not known to be OLED, and maximum contrast is the night-reading
failure, not the goal. Verse teal, name indigo and the accent's brown keep
their hues, lightened until each reads at 7–9:1. Tints are stronger than in
light (verse 12%, ḥadīth 9%) because a faint tint vanishes on a dark page,
and the selection turns slate (`#7f9cc0` at 30%) because brown sat too close
to the skip highlight. The values are a starting point; the tablet check may
move them.

### Check C

`npm run verify:contrast` (`scripts/verify-contrast.mjs`, about 2 s, no
browser) reads the tokens from `index.css` and computes, in both themes:

- **WCAG contrast** for every listed pair: 77 held to a floor (4.5:1 for text,
  3:1 for marks; a pair only one theme draws is measured in that one) and
  seven quiet ones reported only (rules, the translated-range strip, the
  narrator and name underlines, the matn edge, Ḥanbalī's underline on a search
  hit, and the hovered marker count, FOUND_ISSUES 205). The tightest is
  `muted` on the page in light, 4.50 (4.501), shared by takhrīj, footnotes and
  the ج/ص numbers.
- **CIEDE2000 distinctness**: at least 10 between the column's text colours,
  between the schools' names as light words, and between the markers (madhhab,
  the skip and read bands, verse, name), at least 3 between tints that sit
  side by side on the page.
- **The sources**: no colour outside `index.css` and no `dark:` variant;
  every colour token with a dark value; `index.html`'s key, default, share
  pattern and theme-color metas against `theme.ts`, `router.ts` and the
  page colours.

`ALLOWED` lists a shortfall C lets pass while it gets no worse, each with its
FOUND_ISSUES entry. It is empty: the four light shortfalls C found when it
was written (the skip band, ص, the verse reference, the marker count:
FOUND_ISSUES 201–204) were fixed, which is why the light skip band is now
darker than the other skip marks (`--color-skip-band`). The deploy workflow
runs C beside the layer and map checks.

### What check U can and cannot show

U's `.html` is the same in both themes, because the theme lives in CSS and on
`<html>`, which no capture holds. So U asserts that each dark `.html` equals
its light twin (Settings' "Right now: dark." hint excepted), and that a
chosen theme draws, pixel for pixel, what that theme's system setting draws.
Its seeded pages choose System, so the dark profiles draw dark; with no
choice, and in a share, each profile draws what `DEFAULT_THEME` resolves to
there (its own theme under System), also pixel for pixel. R checks that a
dark device with no choice draws what the default says, then switches the
theme with System chosen.
The colours themselves are only in the PNGs, and PNG lines are written in
the Linux container (DECISIONS item 98): on the PC a dark screenshot is
compared with no record, only with another of the same run. U's synthetic
book has no verse reference, no light skip band and no marker count above
one in view, so those three fixes are C's arithmetic and the tablet's to
see.

## The text column

The book text sits in one column between two gutters, and the gutters are only
as wide as what is drawn in them. On the right, the margin side, 48 px: the
44 px margin tap target (tap to mark a paragraph skipped, hold for the menu)
and the card dot. On the left, 64 px from 640 px up for the ج/ص citation of a
page's first paragraph, and 16 px below that, where the citation is hidden and
only the translated bar is drawn. Until testers said there was too much empty
space either side of the Arabic (`docs/plans/ui-feedback.md`, item 1) the
gutters were 80 px each (48 below 640 px); the constants and what each holds are in
`ui/useLayoutMode.ts` (`GUTTER_*`), and `BlockList`'s padding classes match
them.

How long a line may run is a setting, **Settings → Reading → Text width**:
Narrow (672 px of text, the cap the reader always had), Medium (832 px, about
74 characters a line at the default size, and the default) or Full (no cap).
The caps are in px, not em, so a larger font does not also widen the column.
Like Theme, the setting is unset until chosen and drawn as the default, so a
later default reaches every device that never chose; it travels in the work
backup and the whole-tablet transfer, and a shared chapter uses the visitor's
own.

On a tablet the setting rarely decides. With the card panel beside the text
at 960×600 the panel leaves less than any cap (406 px of text since the panel
was limited to 40% of the screen, `PANEL_MAX_SHARE`; it was 45%), and in
portrait the screen does. It decides with the cards hidden in landscape and
on a wide screen.

A wider or narrower column changes every paragraph's line count and so its
height (trap 7). Nothing encodes a width: the height estimates read the
measured column (`textHeightFor` in `ui/reader/blockLayout.ts`), so a new
Text width is the same event as rotating the tablet or opening the panel;
`TYPE_CHROME` holds vertical margins only; and the reading position is a
block order, restored when the reader comes back from Settings. Check R jumps
at Narrow and Full and changes the width in Settings and back; in landscape
it hides the cards first, so the two widths really differ, and in portrait,
narrower than every cap, it checks the jump and the position only.

### A link can open a book at a block

`#/read/<book>/<block>` opens a book at one of its blocks instead of at the
saved reading position (`app/router.ts`; `docs/plans/matn-sharh.md`, PR 1).
Nothing in the app makes such a link yet: the matn's sharḥ and the reference
works will. The block's first line lands under the header and flashes. Until
the reader scrolls, or jumps from Contents, Search or a card, it is a quick
look and the saved position stays as it was. After that the new place is saved
and the block is taken out of the address, so a reload, or coming back from
Settings, returns to where he was and not to the link. A link to another block
of the open book moves the page without mounting the reader again, and a block
the book does not have opens it at its saved position. Check R follows such
links in both layouts.

### Search finds pages too

The header used to hold a jump to a printed page: a ج box, a ص box and a Go
button. Testers found it redundant beside Search, and it took about a third of
the header's first line, which in portrait pushed the header onto a second
line (`docs/plans/ui-feedback.md`, item 2). It is gone. A page number typed
into **Search** now offers the page, and the ج/ص chip in the header, which
shows where the reader is, is a button that opens Search with the box
focused, so the jump is still one tap from where it was.

- **The forms** (`readPageQuery` in `lib/arabic.ts`): the whole query must be
  `١٢`, `ص١٢` (or `ص ١٢`), `ج٢ ص١٢` in either order with or without spaces,
  or `٢/١٢`. Digits may be Western, Arabic-Indic (٠–٩) or the Extended set a
  Persian or Urdu keyboard types (۰–۹), mixed (`foldDigits`). A number inside
  a phrase ("باب ١٢") is a text search only: it is what a reader types to find
  a chapter heading, not a page. `parseArabicNumber`, which the Shamela parsers
  use, was not changed.
- **Volumes.** "Page ١٢" is the printed page (ص), as the old box meant it.
  Printed pages start again in every part, so there is one "Go to ج… ص١٢" row
  per part that has page ١٢, the part the reader is in first; typing the part
  (`ج٢ ص١٢`, `٢/١٢`) leaves one. A page with no printed number cannot be named;
  a number the book does not have gets one disabled row, "No page ١٢ in this
  book" ("in this chapter" in a shared chapter, which holds only its own
  pages), where the old box did nothing at all.
- **Rows first, then the text.** The text search still runs for a number: a
  Shamela book prints numbers (footnote markers, cited pages), and searching
  for them is real. The page rows come first, because a number on its own is
  far more often a page, and **Enter** takes the first row.
- **Close, then jump.** A row closes Search and the jump is made two animation
  frames later (`jumpToPageFromSearch` in `ReaderScreen`). While Search still
  opened as a column beside the text (beside the panel, or beside hidden
  cards), closing it gave the text its width back, which changes every paragraph's height (trap 7), and a jump aimed
  before that was computed from the narrow column. Since Search takes the
  panel's place or a drawer (below), closing it changes no width, so the wait
  is a guard: what closing draws (the panel back in Search's place, the
  drawer gone) is laid out before the jump is aimed, and the jump is the one
  Contents makes. It stays because a later change to where Search opens could
  bring a width change back, and R's count of the jump's writes would then
  show a jump aimed too early.

**Where Search opens.** Beside the text, Search takes the card panel's place
while it is open: the panel, its divider and its edge tab are not drawn, and
Search is exactly as wide as the panel and divider were, so the text column
keeps its width and opening Search moves nothing (trap 7). It used to open as
a fixed 384 px column beside the panel, which left the text 0 px wide at
960×600 (FOUND_ISSUES 210). The header's button reads Show cards while Search
has the place, and gives it back. In portrait, and beside the text with the
cards hidden, Search is a drawer over the text, like Contents; a result, a
"Go to" row or a tap on the shaded text closes it. So Search never changes
the text's width: a column added beside hidden cards narrowed the text, and a
long "Go to" jump made just after it closed was aimed from heights measured
at the narrow width and missed by hundreds of blocks (FOUND_ISSUES 219).

Check R types the number in each digit set, presses the row and presses
Enter (and counts the jump's writes: one for a page near the top, so the jump
was aimed after Search closed), asks for a page the book does not have,
searches a two-part book, and checks Search's place at both tablet sizes and
with the cards hidden, where it makes the two long jumps that once missed;
every scenario that jumped with the old box now jumps through Search with the
same criteria.

## The card panel

Three mechanisms keep the panel usable once it holds hundreds of cards, all
implemented in `src/ui/reader/cardLayout.ts` against the shared `CardBase`
anchor fields rather than against `TranslationCard` — so v2's highlights and
notes inherit them:

- **Collapse**, persisted per card. Collapsed cards stay visible as a compact
  row (opening Arabic, ج/ص, provider) rather than disappearing. It is
  presentation only and never touches the cache, the anchor, or the card.
- **Margin markers** at the start of each translated range, in the right
  margin — the start side in RTL. Cards starting in the same block share one
  marker with a count. With the panel open a tap scrolls and expands the card;
  with it closed a tap opens an anchored panel instead, so the layout does not
  reflow mid-sentence.

### Anchored panels do not close when you scroll them

Amendment 3 specified "dismisses on scroll", which is right for a one-line
glance and wrong once the panel holds a paragraph. The first implementation was
also plainly broken: `scroll` does not bubble, so the handler was attached to the
window in capture phase and fired for scrolls *inside* the panel too — reading a
translation closed it. Underneath that sat scroll chaining, where a panel
scrolled to its end hands the rest of the gesture to the reader behind it, which
scrolls and dismisses the panel; constant on a touchscreen.

`AnchoredPanel` fixes both — scrolls originating inside the panel are ignored,
and `overscroll-behavior: contain` stops the chaining — and then changes the
behaviour: the popover follows its anchor as the reader scrolls and closes only
when the anchored text actually leaves the viewport. Scrolling the Arabic to see
what came before a passage while its translation stays open is precisely what
this is for. The popover sits below its anchor, or above it if it fits only
there; where it fits on neither side it takes the side with more room, its
height capped to that room and its body scrolling, and never covers the anchor;
where that side cannot show half of its content, it opens as the bottom sheet
instead (the owner's decision on FOUND_ISSUES 47). Long content (a full passage
translation, or several cards) opens as a bottom sheet instead, which can go
near-full-height without covering the anchor and carries an obvious drag
affordance.
- **Scoping**, in three tabs — see below.

### Three scopes, defaulting to Visible

Amendment 3 gave the panel two modes and defaulted to the current section. A bāb
still holds too many cards, and — the part that actually hurt — scrolling
*within* a section does not change what the panel shows, so the panel and the
reader drift apart until the panel is answering about a page you left ten
minutes ago.

| Tab | Shows |
|---|---|
| **Visible** (default) | Cards anchored to what is on screen, plus half a screen either side |
| **Section** | Every card in the chapter or bāb, by TOC node |
| **All** | Every card in the book, in position order — the only tab with the filter box |

Three things make Visible usable rather than twitchy:

- **The buffer is half a screen, computed from the visible run** rather than a
  fixed block count — which means something different at 26px than at 44px. A
  card does not vanish the instant its anchor crosses the edge.
- **The scroll signal is debounced** (220ms) before the panel sees it. The live
  range still drives the ج/ص margin and the saved reading position; only the
  panel gets the settled one. This is the fix that stops a flick strobing the
  list.
- **Cards animate in and out.** A card that leaves scope stays mounted at the
  index it held until its exit finishes (`useAnimatedList`), so the list fades
  rather than jumping. Both animations are off under `prefers-reduced-motion`.

Collapse state needs nothing special to survive a scope change: it is a
persisted field on the card, not panel state.

**A marker always opens its card**, including one the active scope filters out —
`scopeContaining` finds the narrowest scope that holds it and the panel switches.
A marker that silently does nothing is a marker the user reasonably concludes is
broken.

### The panel collapses from the browser too

`Ctrl`/`⌘` + `\`, or the header button, or the slim edge tab that the panel
leaves behind when collapsed. The edge tab is the point: a control that
disappears along with the thing it controls is how a collapsed panel becomes a
permanently collapsed one. Both the collapsed state and the divider position are
persisted per device, so reopening restores the width it had.

## Selection actions are a left rail

Amendment 10 moved these to a bar pinned to the bottom edge, to get clear of the
system selection toolbar Android draws above the WebView. That held until Chrome
began rendering its own "search the selected text" suggestion chip near the
bottom of the viewport — also above page content, also on top of the bar. Two
pieces of browser chrome now compete for the bottom edge and the app loses both
times.

`SelectionRail` is a vertical, icons-only rail on the **left**, and left is
right for three reasons that have nothing to do with the chip: the reading
surface is RTL so the left edge is the *trailing* margin and least likely to
hold the text just selected; the right margin already carries mark bands and the
translated-range indicator; and a vertical rail simply is not in the space the
system chip occupies.

- **Its width is reserved in the reader layout**, not floated over the text. The
  Arabic column measures the same with a selection as without one — text that
  reflows the moment you select it is worse than a slightly narrower column, and
  this way it is neither.
- Centred on the selection, clamped so it stays wholly on screen — the case that
  matters is a selection in the first or last line, where centring alone puts
  half the actions out of reach.
- 44px targets, `user-select: none` (without it a tap on the rail alters the very
  selection every action is about to read), and `env(safe-area-inset-left)`.
- Labels come from `title` on a pointer and a long-press flyout on a touchscreen,
  where neither hover nor tooltips exist.
- Meaning and Dictionary appear only for a single-word selection, as before; Term only for
  a technical term of the imported glossary, and Dictionary for its everyday phrases too.
- **It decides nothing itself.** Which actions are offered, and whether each
  is ready, busy or unavailable, is `actionsFor` in
  `ui/reader/selectionActions.ts`, a pure function of the selection (one
  word, short enough to be a name, a technical term), the shared view, whether a translation is
  under way, what is imported, and whether a meaning is cached or can be asked
  for. The rail renders that list and calls `run(id)`. A native menu in a
  Capacitor build would take the same list (`SelectionAction` in `types`)
  (docs/plans/selection.md, step P4b).

Positioning needs the selection's top and bottom, so `peekSelection` returns
them. That is a *position* read fresh on each debounced `selectionchange`, not a
stored `Range` — anchors are still resolved at action time by `readSelection`, so
Amendment 10's rule is intact. Measuring is best-effort: a virtualized reader can
present a range whose nodes were unmounted, and the rail falls back to centring
on the viewport rather than throwing.

This is built as the primary interaction surface, not as a workaround. A
Capacitor build can override `startActionMode` and suppress the system chip
entirely — at which point the rail stays, because it is better.

Both gutters are absolutely positioned inside the container's padding, and the
container's max width is widened to offset them exactly, so the Arabic column
keeps the same measure it had before markers existed.

Android's own selection bar can reach the left edge too, over the rail. The page
cannot see the bar, but it is drawn just above the first selected line when there
is room, so `railPlace.ts` keeps the rail out of that strip: centred on the
selection if that is clear of it, else under it, else over it. In a page too
short for either (landscape in DuckDuckGo), Translate is the button kept clear:
always for a passage, and for one to five words, whose rail is taller, except
where the selection is just under the header. The rail is placed when the
selection settles and again when a scroll stops (FOUND_ISSUES 256).

## QUL resources and the tabbed verse sheet

Tapping a verse opens a sheet with tabs. Only tabs with data behind them are
shown, the default is Translation, and **every one of them resolves offline with
no model call** — the reference was already proved against the bundled muṣḥaf at
import time, and every QUL resource is keyed by exactly that.

| Tab | Needs | Source |
|---|---|---|
| Translation | nothing — bundled | muṣḥaf + Pickthall, or the online choice |
| Tafsīr | a tafsīr import | what the mufassir wrote |
| Similar | an ayah-matching import | QUL's matches, rendered from the muṣḥaf |
| Topics | a topics import | QUL's editorial grouping |
| Surah | a surah-info import | QUL's background text |

Resources are imported from files you download from QUL in a browser
(Settings → QUL resources). **No download URL is constructed.** QUL does not
publish a stable one, and a guessed URL breaks silently the day they reorganise
— which looks like a bug in this app rather than a change at theirs.

### Detection is by content, not by filename

The format is decided from the first bytes (`SQLite format 3\0`), and the kind
from the shape inside: which keys, which columns, which fields. What was
detected is shown — with counts and a real excerpt — before anything is written,
because these files are downloaded by hand from a page offering a dozen of them
and "I imported the wrong one" is the likely mistake. An unrecognised shape is
refused with a message naming what was found; a resource silently short by four
thousand āyāt looks exactly like a complete one.

### Tafsīr grouping is preserved, not flattened

al-Muyassar treats several āyāt as one unit 625 times, and QUL stores that as a
passage on the group's first āyah with the other members pointing at it. Both
forms are kept. Tapping 4:68 follows the pointer to the passage written on 4:66
**and says it covers 4:66–68** — returning that text as if it were about the one
āyah tapped would be a misquotation, not a shortcut.

### No SQL engine stays loaded

SQLite is a transport format here and nothing more. The file is read once at
import, its rows are normalized into the app's own IndexedDB stores, and the
runtime is dropped on the way out of `readSqliteTables`. That is checkable
rather than merely intended: `liveSqlJsRuntimes()` is incremented on creation
and decremented in the `finally` that closes the database. Every lookup
afterwards goes through the single `StorageAdapter` path, like every other
lookup in the app.

### Allah's attributes, from a private file

The verse sheet's Attributes tab says which of Allah's attributes the quoted words prove, and
what the Salaf said of it. The content is Yunus Blum's (ilmpath.xyz), used with his permission,
credited on every card and never in this repository: `npm run attributes` makes the file and
Settings → Library imports it. It is a resource of the kind `attributes` in the QUL store, for the
reason the ḥadīth collections are: a key, a row and one delete, with no new database version.
A shared view leaves it out (`ShareStorageAdapter.listQulResources`), even on a device that has it.

A verse is not enough to show the tab. A book often quotes another part of the same verse, and
then the attribute is not its subject, so the file marks the proving words by number, and
`attributesFor` (`qul/attributes.ts`) shows an attribute only when all the words of one of its
marks are among those quoted. The numbers are `mushafWords`' over the bundled muṣḥaf, so a file
made for another edition is refused. The Salaf and Ahl al-Ḥadīth stand open; every other school is
folded, under its own name. It is shown only for a verse the reader asks about: a line under each
paragraph was tried on a whole book and named something else than the paragraph's subject one
time in three.

A ḥadīth's sheet has the same, in a fold under the ḥadīth, and also by words
(`qul/hadithAttributes.ts`): a proving word must stand with the words beside it on the card, five in
all. Not by number, since Riyāḍ and the sharḥs number ḥadīth their own way. All the cards' ḥadīth are
one row, looked through on the tap. Plan: `docs/plans/attributes.md`.

### Technical terms, from a private file

A selected word or phrase that is a technical term of creed, fiqh or uṣūl has a **Term** button on
the rail, and a card with its meaning, a scholar's definition and its source. This is Yunus Blum's
glossary, private and credited as the attributes are: `npm run terms` makes the file, Settings →
Library imports it, and the two share their import and removal (`qul/privateFile.ts`,
`PrivateFileSection`). A shared view leaves it out.

`termsOfSelection` (`qul/terms.ts`) finds the term, by a list of spellings in the file, with the
words around the selection, so one word of a phrase is enough. A spelling is either clear, and has
the button, or also an everyday word. Those fitted their sentence in only 28 of 40 tries, so they
never take the button: they are a closed line, "Also a term", under the dictionary's entry, and
the sheet opens for that line even where no dictionary is imported. Nothing is named unasked: a
line under each paragraph was tried on four books and missed its mark on the fiqh one.

**All terms**, on a card in the Term sheet and in Settings, lists the whole glossary for studying without a book, by
field and with a search (`searchTerms`) that needs no dots, no ʿayn and no article. Plan:
`docs/plans/terms.md`.

### Scholars, from a private file

**Biography** on a selected name begins with who he is: school and death, a line about him, works,
teachers and students that open in place, and under "More" his creed label and the sources. It is
Yunus Blum's tree of 693 scholars, private and credited as the other two files are: `npm run scholars`
makes it, Settings → Library imports it, and a shared view leaves it out. The narrator card and the
entries of the biographical works stay below, and the button works without any of those.

The file also holds 463 short names as the books write them («الباجي»). `scholarsIn`
(`qul/scholars.ts`) finds the names in a paragraph. It names a man only
when the name is his alone or the words beside it settle it; every other name comes with everyone it
may be. Tested once on four unopened books, it named the right man in 97 of 100 cases. Those books
are spent, so its rules may only be changed to name less. Teachers and works with one of the author's marks
that he explains nowhere are not shown. Plan: `docs/plans/scholars.md`.

### Compile generates, and is fenced accordingly

Off by default. When enabled it adds a **Compiled** tab — an addition, never a
replacement, with the source tabs left individually readable, which is what
makes a compiled paragraph checkable rather than authoritative. The prompt
physically contains only the retrieved material already on screen, the request
carries no tools at all (web search included), and the output is badged as
generated on every render. Cached per āyah and per resource set, so installing
another tafsīr regenerates it instead of leaving a paragraph describing material
it never saw.

## dorar.net: grading, and no English

`fixtures/dorar-search.json` is a real response — a search for
«إنما الأعمال بالنيات», fifteen records — and it contains **zero Latin
characters**. That answers the amendment's question directly: the endpoint
returns Arabic only. The English toggle belongs to the website, not to the API.

So dorar is wired up for what it actually provides, which is something the app
had no source for at all: the narrator, the grading scholar, the source book,
the page or number, and the grade. `english` is never populated from it by any
path, and a ḥadīth with no verified English is still shown in Arabic with an
honest note. **The invariant is untouched: dorar changes what metadata is
available, not who is permitted to generate scripture.**

Three details worth knowing:

- It answers **403 to a plain request** and accepts one that identifies as a
  browser, so the `/dorar` dev proxy sets a User-Agent and Referer exactly as
  the Shamela proxy does. It also answers JSONP rather than CORS headers, which
  the same proxy makes moot.
- Fields are read by the **Arabic label** dorar prints before each one, not by
  class name — the same reasoning as the Shamela parser, where class numbers
  turned out to be unstable. `خلاصة حكم المحدث` contains `المحدث`, so labels are
  matched longest-first or every grade would be read as a scholar's name.
- dorar is a **text search**, so a hit is a narration of the same ḥadīth rather
  than the same wording — the top match here comes back with bracketed editorial
  notes. The book's own matn is what stays on screen; dorar's copy is used only
  if the book gave us nothing.

### Which record — the narrator decides

Text overlap is not enough, and the fixture proves it on this project's own
primary text. A search for «إنما الأعمال بالنيات» returns fifteen records:

| Rank | Narrator | Grader | Grading |
|---|---|---|---|
| 1 | Abū Saʿīd al-Khudrī | Ibn ʿAbd al-Barr | an error in the isnād |
| 2 | ʿUmar ibn al-Khaṭṭāb | an-Nawawī | established, agreed upon as ṣaḥīḥ |

Riyāḍ aṣ-Ṣāliḥīn's ḥadīth is ʿUmar's, and it opens both Ṣaḥīḥs. **Taking the
top hit would attach a defective-narration grading to the strongest ḥadīth in
the collection** — and no scoring rule over the matn can prevent that, because
the difference is not in the text.

So there are three rules, and they are structural:

1. **Never auto-select.** `searchDorar` returns a list; there is no "best hit".
2. **Filter by narrator.** The book states it — «وعن أمير المؤمنين أبي حفص عمر
   بن الخطاب رضي الله عنه قال» — so `narratorIn` reads it out of the passage
   *around* the matn (the isnād precedes it, so the entity's own range does not
   carry it) and `narratorMatches` compares it against dorar's `الراوي`. Nine
   of the fifteen records survive that filter; Abū Saʿīd's four do not.
3. **No match means no grading.** An unmatched grading is worse than an absent
   one — it is a false statement about a ḥadīth the user is about to teach from.

Comparing the two sides needs its own fold, because none of these differences
survive the search `normalize` alone: brackets on one side (`[عمر بن الخطاب]`),
an honorific on the other, the genitive after «عن» against dorar's nominative
(`أبي سعيد` / `أبو سعيد`), `ابن` against `بن`, and a stray U+200F that
JavaScript's `\s` does not match. `normalize` itself is untouched — every block
index in the database was built with it.

Several scholars grading one narration differently is normal, and all of them
are shown, each with its grader and source. Merging or picking a representative
would resolve a scholarly disagreement on the user's behalf; surfacing it lets
him flag it honestly when teaching.

The sheet also carries a **diagnostics disclosure**: the request, the raw reply,
the narrator matched against, every narrator dorar returned, and how many passed
the filter. This is scraped markup behind a JSON envelope and it *will* break
when dorar changes their page — at which point "what came back and what was it
matched against" is the only useful question. Every parse failure degrades to
"no result" rather than throwing.

## Takhrīj comes from a table

«متفق عليه», «رواه البخاري», «رواه الأربعة» — about thirty phrases, each meaning
exactly one thing. `src/lib/takhrij.ts` renders them, and both translation paths
call the same function: the offline path finishes them in `segmentSelection`
before the on-device model is offered anything, and the cloud path overwrites
whatever the model produced in `enrich.ts`.

A table beats a model on every axis that matters here. It is identical offline
and online, it is free, it needs no network, and «متفق عليه» renders the same
way in a lesson prepared in March as in one prepared in September — which
matters, because these lines are read out loud. A line that is only half a
takhrīj is left to the translator; a partial rendering would be worse than none.

## Testing a model against the owner's own cards

`npm run repro:compare` asks whether a cheaper model could replace the one
the owner's cards were made with. It translates the passages of his existing
cards again on the model named by `--model`, through the real app, and sets the
two side by side. His cards are the control and are never translated again.
Everything it reads and writes stays in the gitignored `local-data/`, each
model in its own `results/comparison-<model>/`.

- **A hard cap in dollars**, 2 for a Claude model, over the whole comparison:
  every run, every part running at once, and the judge
  (`scripts/repro-spend.mjs`). A request is reserved at its worst case before
  it is sent and refused if that could pass the cap. A request with web search
  is always refused, since its cost cannot be known. The count is kept in the
  comparison's folder, so another folder (`--out`) starts a count of its own.
- **No fallback.** A request to any model but the one under test is refused, so
  an answer is that model's or a failure.
- **Text with no English** (`scripts/repro-dropped.mjs`): source words that have
  English in one version and none in the other, because they are missing, their
  segment is empty, or they were drawn into a ḥadīth or verse segment. The
  count is a list of places to read, not a verdict: it also counts ḥadīth wording that the other
  version wrongly translated, and a repeated sentence can be a false alarm.
- **The commentary is compared without glossary terms and scripture**, which are
  reported apart, since the old cards predate today's glossary and imports.
- **A judge and a blind page.** Sonnet 5.6 reads the cards that differ most,
  unnamed and in random order. The blind page (`scripts/repro-blind.mjs`, this
  machine only) shows pairs as A and B and names the models only after a
  choice is saved.

`npm run verify:compare` checks the count of dollars, the search for text with no
English and the blind page, offline. `repro.mjs --canned` runs the whole path on
made-up replies and sends no key.

**Haiku 5.5, December 2026** (181 cards: 102 made on Sonnet 5, 78 on
Sonnet 5.5, one on the device): $0.62 against the $10.72 the cards had cost. Blind, the owner
preferred Haiku on 9 of 15 pairs and Sonnet 5.5 on 6 (10 and 5 by their own later
correction of one), and marked none misleading. It lost on two things,
FOUND_ISSUES 244 and 245, and got the rules below for them. With those, and with
a skipped paragraph now reported (246), the owner made it the default Claude
model for translation on 2026-12-22, Sonnet staying for passages where 244
matters. The default is what a profile gets when it is put on Claude; a saved
profile keeps the model it names. Explain stays on Sonnet 5.6.

**Rules for Haiku 5.5 only.** Its request carries `SEGMENT_RULES`
(`translation/prompt.ts`) after the profile and the glossary: what is quoted
ḥadīth and what is the commentator's own retelling, and that a phrase the
glossary leaves in Arabic is written in Arabic. `needsSegmentRules`
(`models.ts`) names the models that get them; the profile's text is the owner's
and is not edited for one model. Retested on 96 of the cards, the 56 Haiku had
done worst on and 40 it had done well on, each translated once more without the
rules and once with them, because a card chosen for being bad looks better the
second time by chance alone (on the 56, 1,043 words with no English became 552
with nothing changed, and 503 with the rules, so what the rules gain on that
fault shows in the reading, not in the script's count). 12 of the 96 had been
used to try the wording:

| 96 cards | Without the rules | With them |
| --- | --- | --- |
| Glossary terms as the glossary says (the owner's cards: 88%) | 74% | 86% |
| Cards with the author's own commentary left in Arabic, read by hand | 9 | 4 |
| Cards with only a lead-in or short phrase left in Arabic | about 9 | 0 |
| Ḥadīth quotations translated that the other run left in Arabic, read by hand | about 12 | 4 |
| Cost; median time a card | $0.39; 27.5 s | $0.47; 31.2 s |

Two lines were added after that run, from the PR's review: words inside the
book's own `((…))` or `«…»` are always quoted, and Qurʾānic words are never
translated, even inside an explanation. They were tried on the 20 cards most at
risk only: no quotation of four words or more in the book's marks was
translated any more (2 before), and an unmarked one still was now and then. One
of the 20 came back without a paragraph of 45 words (FOUND_ISSUES 246).

## The glossary is applied by the app, not only asked of the model

The glossary and the profile's rule 5 ("Arabic terms stay in Arabic script
with a brief English gloss immediately following in parentheses") are
instructions in the system prompt, and a model follows them as far as it does.
Measured on the owner's cards translated again by Gemini Flash-Lite
(`scripts/repro-compare.mjs`, FOUND_ISSUES 118; the 180 of 181 that are whole
in both versions): the free model kept 744
Arabic terms in its English and left 469 of them with no gloss, where his own
cards left 104 of 1,087. What the glossary says about a term is known to the
app, so `translation/glossaryPass.ts` does two things itself, once, on the card
`translate` is about to store, after the verses and ḥadīth are filled in, for
every provider and on the device (`withGlossaryPass` in
`ui/reader/translationSteps.ts`; Translate the rest, Retranslate and Translate
all go through `translate`):

- **A gloss is added** where a term stands in a segment's English as the kept
  term and nothing on the card glosses it: «عبادة» becomes «عبادة (worship)»,
  «īmān» becomes «īmān (faith)». The kept term is the glossary's Arabic in
  Arabic script, or the part of its English before the parenthesis where the
  English has the shape `adab (proper conduct)`. The gloss is the glossary's
  parenthesis, or, for an entry without one, its English. It goes after the
  term's **first bare place on the card** and nowhere else: the seeded
  profile's rule 5 does not say how often, the owner's Gemini profile says
  "the FIRST time the term appears in the passage", and a card is one passage.
- **Another rendering is flagged.** Where a term stands in a segment's Arabic
  and that segment's English has neither the glossary's rendering nor the kept
  term, the card says so under the segment. The English is left as the model
  wrote it.

**Scripture is never touched.** Only a `prose` or `poetry` segment whose
English the model wrote (`source` `model`, or `offline`) is read or changed. A
`quran` or `hadith` segment, and English from quran.com, sunnah.com,
hadith-json, dorar.net or the takhrīj table, comes back as the same object.

**A gloss that is there is not doubled**, as far as one can be recognised. A
term counts as glossed when a parenthesis follows it (a quote mark or markdown
emphasis may stand between), when it is itself the parenthesis after the
English («worship (عبادة)»), or when the gloss's own words stand within sixty
characters of it, parentheses not counted («adab, that is, proper conduct»).
One such place anywhere on the card and no gloss is added for that term. What
is not recognised is a gloss in the model's own words with no parenthesis
(«adab, good manners,»): the glossary's is then added beside it. A term inside
a longer Arabic quotation, inside a parenthesis, or joined to what follows
it («adab-based», «عبادة's») is never given one. A transliteration is glossed only
in a segment whose Arabic has the term's letters, so an entry whose English
begins with an ordinary word cannot scatter its parenthesis. Two entries with
the same Arabic («دين» religion, «دين» debt) are one term: either rendering
counts, and no gloss is added, since nothing says which is meant.

**What a glossary entry's note does.** The note is free text written for the
model. The pass reads three things in it and nothing else:

| The note | What the pass does |
| --- | --- |
| begins, or has a line that begins, "Gloss …:" (`Gloss on first use: may Allah have mercy on him`) | The words after the colon, to the first full stop, are the gloss. That clause is not searched for the condition words of the third row, so `Gloss when first used: …` is a gloss, not a condition; the rest of the note is. This is how an entry whose English is `(leave in Arabic)` gets one; with any other note it has none to add, because a note that is itself the gloss cannot be told from a remark. |
| says "do not gloss" or "no gloss" | Nothing is ever added after that term. |
| says "when", "sense", "context", "sometimes" or "depends" (`Gloss this way when used in the Jibrīl-ḥadīth sense`) | The entry is left to the reader: no gloss, no flag. Nothing here can tell which sense a word has where it stands. |

A term whose sense is marked some other way (`Grading`), or not at all («ملك»
the angel, found for the king), is flagged wherever the word stands. A flag
is a place to look, not a verdict.

**Whole words.** A term is found in Arabic through `lib/arabic.ts`' fold, as
whole words, with the article or a one-letter particle before it: «بر» is not
found in «برهان», «عباده» is not «عبادة», and a plural or a suffixed form is
not the term. A formula takes its words before a one-word entry inside it.

**On the card.** An added gloss is drawn in the muted colour with a dotted
underline, and the segment's note line says "Gloss added from the glossary:
(worship) for عبادة.", so the app's words are told from the model's. Each
flag is one line in the same small italic: "Glossary: نية = intention. Not in
this English." A shared chapter shows the marks and not the flags, which are
about the translator's own glossary. Copy English copies the gloss with the
rest.

**Stored on the card** as two optional fields, `glossesAdded` and
`glossaryFlags`, each absent when empty. A card is a plain row, so there is no
schema change, and the work backup, the whole-tablet transfer and a shared
chapter carry them as they carry every card field (so a shared chapter's file
holds the flags, though its reader is not shown them). The cache key is unchanged
(`cacheKeyFor` does not know the pass exists), and a card served from the cache
or made before the pass is the card as it was stored: only a new translation,
or a retranslation, is passed over.

**What it does not do.** It does not rewrite a rendering, add a gloss for a
term the glossary has no gloss for («تعالى», «ﷺ»: about half of the kept
terms the Gemini cards still have bare after the pass are the ṣalawāt, which
the glossary says to leave as the glyph), or gloss Arabic that is not in the
glossary. The comparison's "with neither" count sees every Arabic run and so
stays above zero by design: 469 before the pass and 220 after on those cards,
104 and 89 on the owner's.

## Arranging the library

The Library shows **Pinned** first, then each **folder** in the order it was
made, then **Unfiled**. A book can be pinned, dragged to any place in any
section, moved one place earlier or later from its menu, and filed in at
most one folder; a folder can be created, renamed,
collapsed and deleted, and deleting one moves its books to Unfiled — no book
is deleted with it. With no pin and no folder there are no headings and the
order is the one the Library always had, newest import first. The rules are
`library/arrangement.ts`; the screen is `ui/LibraryScreen.tsx` with its card,
menu and folder heading beside it.

**Drag, armed by a long press.** Each card has Pin and ⋯, and the card
itself drags: on a touchscreen (finger or S Pen) after a still half-second
hold, which lifts it; with a mouse as soon as it moves 6 px with the button
down. A bar in the accent colour shows where it will land, and the Library's
box scrolls when the pointer nears its top or bottom edge. Every section is a
drop target, its heading too, so a book is dragged into or out of a folder,
Pinned or Unfiled, and a collapsed or empty folder takes it on its heading,
at the top. The place in a row is read in the grid's own direction, so a
right-to-left Library would need no change to the drag. The menu keeps
**Move earlier** / **Move later** for the keyboard, a screen reader, or a
place a drag cannot reach comfortably.

This reverses an earlier decision: until this change the cards had Move up and
Move down arrows and no drag. A tester found the arrows made no sense where
the grid runs left to right (the PC, three to a row): "up" moved a book one
place left, "down" one place right. The two objections to dragging were met
this way (docs/plans/ui-feedback.md, D3). *A drag fights the tablet's
scroll*: the card keeps the browser's own panning, so a swipe that starts on
a card still scrolls the Library; only after the hold does a non-passive
`touchmove` listener, on the card since before the touch began (Chromium
decides at `touchstart` whether a touch's moves can be cancelled), stop the
pan, and the card takes pointer capture. A finger that moves before the hold
is up was scrolling, and the press is dropped. *A press-and-hold starts a
text selection*: the card is `select-none` with `-webkit-touch-callout: none`
while arranging, and `contextmenu` is always cancelled — taken as the hold
when it comes during a press, as Android's own long press does. No library
for it: Pointer Events, capture, a non-passive `touchmove`,
`getBoundingClientRect` and `requestAnimationFrame` are all it needs
(`ui/useCardDrag.ts`).

A long press still opens the menu: held and let go **without moving**, a
card opens the same menu as ⋯; a right-click opens it too. The hold is
`useCardDrag`'s own timer on pointer events (500 ms, `HOLD_MS`, which it
imports from `ui/useLongPress.ts` with the slop and the click-dropping), not
`contextmenu` alone, which Android Chrome does not fire over text it would
rather select. After that lift, and after a mouse's
drag, the click it produces is dropped at the window, within 400 ms: in
Chromium it lands on whatever is under the pointer when it lifts — the
menu's backdrop, which would close the menu again, or a title, which would
open a book. A touch that has moved produces no click, so none is waited for
(waiting ate the next real tap). Escape, or the system cancelling the
pointer, ends a drag with nothing written. Arranging writes go one at a time,
each computed from the stores as they are then, so a quick second tap or
drop cannot undo the first.

**Stored apart from the book, by Shamela ID.** Pins, places and folder
membership are rows in `bookPlacements`, keyed by Shamela ID; the folders are
rows in `libraryFolders` (both version 12). Not fields on `Book`: a book is
replaced in three ways — a per-book file over the copy on the device, "Add
book" again with the same ID, or deleting it and importing it afresh — and
each rewrites or removes the `books` row. A placement row is touched by none
of them, so the book comes back pinned, in its place and in its folder; for
that reason `deleteBook` leaves it (it is a few bytes). A row for a book that
is not on the device is ignored until the book arrives, which is also what a
work backup restored onto a new tablet relies on: both stores are in
`WORK_STORES`, and the whole-tablet transfer carries them like every store.

**A place is relative to its section.** `position` orders a book among the
others in its section and nothing else; a move renumbers the whole section
0, 1, 2…, so the books in it that had no place take one and nothing can jump
past them later. A book with no place sits above the placed ones, newest
first, so a book just imported appears at the top of Unfiled, where it
always has. A book that changes section by Pin, Unpin or the menu's folder
list arrives at the top of the section it enters; one dragged there arrives
where it is dropped, and only that section is renumbered (`placeBook`). A
pinned book is shown only under Pinned and goes back to its folder when
unpinned; dragged out of Pinned, it goes where it is dropped instead.

**Hidden in share mode.** Every arranging control is under `useReadOnly()`
(`app/readOnly.ts` says why hidden rather than disabled), and
`ShareStorageAdapter` lists no placements or folders and ignores their writes.
The shared route never shows the Library today; this is the backstop if it
ever does.

Checked by `npm run verify:library` (Playwright, both tablet sizes and a
desktop: every control above, a long press on a title and on a card, drags
with a held raw touch on the tablets and a mouse on the desktop — before and
after a card by its halves, into a folder (empty, and among its books), from
a folder into Pinned (its folder kept, so Unpin sends it home), onto a
collapsed folder's heading (at its top, before the book already in it), out
of Pinned, out of a folder into Unfiled, a swipe that must scroll and move
nothing, a drag cancelled, the box scrolled at its edge — the layout and the
stored rows after each, a reload, a book deleted and its `books` row written
again as an import would, and screenshots into `.verify/library/`)
and by check D (the two stores through both upgrade branches, every backup and
transfer path, and the share adapter).

## Importing a book

### The crawl: download and parse apart, four pages a second at most

A Shamela book is crawled page by page (`ingest/crawler.ts`). Until December
2026 that was one request at a time with a fixed 300–500 ms pause after each,
and four IndexedDB transactions a page: about one page a second, so an hour for
the 3,784 pages of 9260. Measured on the owner's PC through the dev proxy, the
129 pages of 11244 took **207 s** that way and take **38 s** now, with the same
page rows (volume, printed page, stored HTML), the same 594 blocks (id, type,
text, ḥadīth number, contents node, spans and anchor compared) and the same
156 entities.

- **Two stages, run together.** Stage 1 downloads through the `HttpClient`
  and hands each page's raw HTML on; stage 2 parses it into the page row and
  its blocks (`parseDownloadedPage`, no network, no storage) while the next
  pages are on the wire. They are apart because the Android build will move
  the download into a native background service that runs with the app
  closed; only stage 1 changes then.
- **The pace** (`ingest/rateLimiter.ts`, the owner's numbers): at most three
  requests in flight and four a second. A 429, a 5xx or a timeout (30 s)
  halves the rate at once, once per episode; a Retry-After holds every new
  request until it has passed (five minutes at most); the rate climbs back
  half a page a second per fifty clean pages. Retry-After reaches the page
  only because the proxy's `/shamela` route exposes it (`proxy/worker.js`;
  deploy it before the tag that ships this). Shamela is a free scholarly
  library: the crawl must not hammer it, and it listens when it is told.
- **Writes in batches**: blocks, then pages, then the crawl state and the book
  row, every twenty pages or five seconds, and always at a pause, at the end,
  and when something fails. The stored pages are still the progress record, so
  a reload loses at most one batch, fetched again on resume. A pause lets the
  requests already out finish and writes them, so resuming fetches no page
  twice (check V, "Crawl: two stages…").
- **One crawl at a time**, claimed before the first await (FOUND_ISSUES 143);
  `start` returns `'busy'` when another book is crawling, and a catalog batch
  waits for the crawler instead of reporting the book done (142).
- **The screen is kept on** during a crawl (`platform/device/wakeLock.ts`): the lock
  is asked for when a crawl starts, given back at a pause, the end or a
  failure, and asked for again whenever the page becomes visible, since the
  browser drops it whenever the app is hidden. The import screen says the app
  must stay open: a crawl runs only in the page.

### Fast import from turath.io, for a book not in the library yet

turath.io serves each book as one JSON file (`files.turath.io/books-v3/<id>.json`,
6.8 MB for 9260), with Shamela's own book and page ids, and the file host is open
to any origin, so the app fetches it directly — no Worker route. When Add book
finds that turath has the book (a HEAD request), **Fast import from turath.io**
is the default button and the Shamela crawl the second; measured on the owner's
PC, 9260 imports in 4.9 s and 11244 in 2.3 s.

- **One text per book.** `Block.text` is turath's exactly: its honorific
  ligatures (﵀ ﷺ …), «…» for ((…)), its tanwīn order. So a turath book's
  selections and translation cache keys differ from a Shamela copy's, and the
  fast import is **refused, with the reason, for a book already in the
  library**: its cards and marks are anchored to its Shamela text. The book
  records where its text came from (`Book.source`, shown on its Library card;
  absent on older books, which are Shamela's), and Resume continues a turath
  book from turath, never by crawling its gaps from Shamela. A whole-tablet or
  per-book transfer carries the field with the book row.
- **The ligatures are written out where text is shown, searched, or compared
  with a ḥadīth dataset; `Block.text` keeps them.** In
  the reader each sign stays in the page, drawn at no size, and its words are
  CSS generated content (`.honorific` in `index.css`, `withHonorifics` in
  `HonorificText.tsx`, which the biography sheet and the sharḥ card draw
  through too), so the text content still equals `Block.text` character for
  character and selection offsets are untouched; Android's fonts lack most of
  these Unicode 14 signs anyway. The search index (`Block.normalized`) is built
  with them expanded (`blockSearchText`), contents titles are expanded at
  import, and search snippets expand them. Where a book's matn is compared
  with a dataset's spelled text, the signs are written out before folding
  (`matnFold`, so `agreement` and the commentary lookup `findSharh`, and the
  short-quote checks), so a turath page compares as the crawled copy does;
  the text search deletes every honorific phrase on both sides
  (`HONORIFICS`, derived from the ligature table). Before FOUND_ISSUES 186
  neither did, and turath's 9260 confirmed 1,295 of its numbered matns
  against Riyāḍ's dataset where the crawled copy confirms 1,600; it now
  confirms 1,602 (`npm run measure:turath-import`).
- **Conversion** (`ingest/turathBook.ts`): keys decoded (single diacritics
  from U+064B standing for turath's field names by position — but only
  `meta` and its id, name and info, because files built by 2026-08-28 insert
  a key after `version` and move every later one up a code point; the
  headings are found by their shape, the one array of `{title, level, page}`
  objects, in either layout, and a file with none, or two or more, is imported with
  no contents and a line in the retrieval log, FOUND_ISSUES 220), headings → contents, each
  line → a paragraph, a title `<span>` covering a line → a heading, verses in
  ﴿﴾, or in parentheses followed by a sūra citation or densely vowelled (the
  Shamela parser's test, applied here to every parenthesis) → verse runs, «…» → quoted
  speech, and the lines after the `_________` rule → `footnote` blocks (a new
  block type, small and ruled off under the text). Structure detection reads
  the ligature forms of «رضي الله عنه» and the ṣalāh, as do the narrator
  finder and the isnād closer that cuts a matn's chain before it is
  compared (`ISNAD_CLOSER`, since FOUND_ISSUES 186). Block ids, order and
  contents nodes are formed exactly as the crawl
  forms them.
- **Nothing is written until the whole file is converted.** When turath has no
  file, cannot be reached, or sends something unreadable, the book is crawled
  from Shamela instead and the panel says why.
- **What it loses against the crawl**, measured over all of 9260
  (`local-data/results/turath-import.md`, `npm run measure:turath-import`):
  Shamela's bold lead-ins and paragraph anchors, and about 1% of block types
  (98.8% agree); the same pages, contents and text otherwise, and nearly the
  same verses and ḥadīth found.
- **Both tablets on this version before moving a turath book.** No index
  reads `Book.source` and `footnote` is a value, so neither needed a schema
  change — and so the whole-tablet transfer's same-schema guard does not stop
  an older app from taking a turath book, whose footnote blocks it cannot lay
  out.

### Re-reading a book's contents

A book stored with too few contents lines keeps them: a biography crawled
while the importer opened only one level of Shamela's contents (Siyar: 106
lines of 6,162, FOUND_ISSUES 221), or any book fast-imported from a turath
file whose headings could not be found (none at all, 220). **Re-read
contents** (reference-works plan, step 3) fetches the contents alone and
writes them over the stored ones; pages, blocks and everything anchored to
them are not touched. It is on the Library's book menu for any book, and on
each row of Settings → Library → Reference works; from either, the index
built from the contents is rebuilt straight after (a biographical work's
name index, a dictionary's root index), and a book removed while its
contents were being read gets nothing written. It reads from the book's own
source (`Book.source`): Shamela's landing page and every collapsed branch,
at the crawl's pace with progress and Cancel, or turath's file. A Shamela
book on the Reference works row has a second button, **From turath.io
instead (faster)**: one download rather than a request per branch
(al-Iṣāba's 1,376), and turath's headings matched Shamela's line for line on
Usd; refused if turath's copy has a different number of pages, since its
headings would then point at the wrong ones.

**A block keeps its section.** Each block names its section by contents id
(`Block.tocNodeId`), and the card panel's Section scope, a shared chapter
and translate-ahead go through it, so the re-read maps ids rather than
numbering afresh (`ingest/contentsMapping.ts`). A new line matches an old
one with the same titles from the root down, compared on their letters and
digits alone (vowels, punctuation, and honorific signs against the words
turath writes out, all folded away: Shamela's «-صلى الله عليه وسلم-» and
colon are not in turath's heading), on the same page, and keeps its id;
siblings with one title on one page match by position only when both sides
have as many. Order cannot carry ids over: a
book crawled while Shamela listed its whole tree inline was numbered
depth-first (the owner's Usd export), a re-read breadth-first. A line with
no match gets a new id above every id the book has used, its blocks'
included, and `order` is given again to every line in reading order, so a
line nested into the middle of the book sorts there. **If a section some
block points to has no match, nothing is written** and the row says how
many and names up to three: blocks are not written again to point
elsewhere (the owner's Q13, FOUND_ISSUES 233). The contents are swapped in
one transaction (`StorageAdapter.replaceTocNodes`; `putTocNodes` only adds
and overwrites, so a dropped line would survive).

On the PC, 2026-12-07, against Shamela through the dev proxy: a Siyar
seeded with no contents re-read 0 → 6,162 lines and got a 5,889-entry name
index; read again with two of its blocks pointed at a fourth-level and the
last line, all 6,162 kept their ids and the rows came back identical; with
a block pointed at a section Shamela does not list, it refused and wrote
nothing. Mapped onto the owner's own exports (`local-data/`, crawled
2026-09): Siyar's 106 lines, 46 of them named by its 79,465 blocks, kept
all 106 and gained 6,056, from live Shamela and from turath's file alike;
Usd al-Ghāba's 8,148 lines (3,290 named by blocks), numbered depth-first,
kept all 8,148 and their order from both. Neither would have refused.

## The book catalog

First run offers a **Suggested library**: a short list of recommended works with
their Shamela IDs already looked up, grouped by purpose — *Texts to study*,
*Dictionaries*, *Reference for Sources*, *Biographies*, *Tester books*. Recommended entries are pre-selected,
everything is optional, it is skippable, and it is reachable afterwards from
Settings → Add from catalog.

**The app ships the list, never the books.** Most of the works involved are
modern and under copyright — Ibn ʿUthaymīn died in 2001 — so putting their text
inside a distributed application is redistribution, while shipping a list of
book IDs is a bibliography. The whole catalog is 4.2 KB for seven works, about
600 bytes each.

That is checked rather than asserted: `npm run verify` scans the built output
for commentary phrasing. Two hits survive and both are meant to be there — the
takhrīj lookup table in the JS bundle, and author names in catalog entries.

### The IDs are read off Shamela, not typed in

`npm run catalog` rebuilds `public/catalog.json` by fetching each book page and
running it through the same parsers the importer uses, so a wrong ID fails when
the catalog is built instead of on someone's first run. It needs the dev server
running, for the `/shamela` proxy.

This caught real drift in the amendment's own estimates: **21812 is 403 pages,
not ~270**, and **12145 is 3,532, not ~2,400**. The editorial fields — role, the
one-line reason, whether it is recommended — are judgements and live in the
script; everything factual comes from the source.

Confirmed IDs, with authors verified:

| ID | Work | Role | Pages |
|---|---|---|---|
| 9260 | شرح رياض الصالحين — Ibn ʿUthaymīn | reading | 3,784 |
| 21812 | شرح الأربعين النووية — Ibn ʿUthaymīn | reading | 403 |
| 147927 | الأربعون النووية مع زيادات ابن رجب | reading | 67 |
| 11244 | شرح الأربعين النووية — Ibn Daqīq al-ʿĪd | reading | 129 |
| 12145 | المصباح المنير — al-Fayyūmī | dictionary | 3,532 |
| 1673 | فتح الباري — Ibn Ḥajar | reference | 7,996 |
| 1711 | المنهاج شرح صحيح مسلم — an-Nawawī | reference | 4,086 |
| 239 | ثلاثة الأصول وأدلتها - وشروط الصلاة - والقواعد الأربع — Ibn ʿAbd al-Wahhāb | reading | 46 |
| 11257 | شرح ثلاثة الأصول — Ibn ʿUthaymīn | reading | 236 |
| 11252 | شرح القواعد الأربع — al-Fawzān | reading | 30 |
| 12836 | الأربعون النووية — an-Nawawī | reading | 81 |

**Tester books** (docs/plans/tester-bundle.md): short books in which verses
and ḥadīth are tappable, for friends testing a live tag. The last four rows
above, and 9260, 21812 and 12145, which keep their own group and are listed
again here through `alsoIn`, so the file names each book once. The screen
keys a row by group and ID, its selection is a set of IDs, so ticking a book in
one group ticks it in the other and the batch imports it once. "Select the
tester books" ticks the whole group; the `recommended` flags are unchanged. A
build older than `alsoIn` reads the catalog from main and shows those three
in their own group only. Every ID was checked on shamela.ws and on turath's
book files on 2026-12-03. Ibn ʿUthaymīn has no sharḥ of al-Qawāʿid al-Arbaʿ on
Shamela, so al-Fawzān's is listed (the owner's choice).

`CATALOG_ONLY=239,11257 npm run catalog` re-reads only the IDs named and keeps
every other entry's facts as last recorded. It was added when, on 2026-12-03,
Shamela's book pages stopped listing collapsed contents inline (FOUND_ISSUES
193), so the biographies' contents fingerprints failed and a full run wrote
nothing; the tester books were added that way, with every other non-biography
ID re-read too. Since the reference-works plan's step 2 the fingerprint opens
every collapsed branch as the import does and prints the count; on
2026-12-06 the four biographies matched exactly (Usd al-Ghāba 8,148 lines
from 379 branch requests in about 90 s, Taqrīb 249 from 16, Siyar 6,162 from
109 in about 25 s, al-Iṣāba 13,854 from 1,376 in about 6 minutes), so a full
run passes again and takes about 8 minutes longer.

The catalog is refreshed from `raw.githubusercontent.com` when online and falls
back to the bundled copy otherwise, so the recommended set can be corrected by
editing one file rather than shipping a build. That URL is derived from
`GITHUB_REPOSITORY` at build time, like the Pages base path — and unlike
shamela.ws, raw.githubusercontent.com sends CORS headers, so it works from the
deployed PWA.

### Importing is sequential, and a failure does not end the batch

One book at a time: these are long crawls against someone else's server, and
running them concurrently would multiply the request rate by the number of books
selected, which is the opposite of the courtesy delay the crawler already keeps.
**Smallest first**, whatever order they were selected in, so there is something
readable while the 3,784-page sharḥ is still going. Each row carries its own
progress, its own error and its own retry; a book that fails is stepped over,
and the ones that succeeded stay imported.

The catalog decides the role, so a dictionary lands in Settings → Reference
works with a root index rather than in the reading grid.

**turath.io first, when it has the book.** Each book's Shamela landing page is
still read first, for the preview the book row is built from. Then the batch
asks turath.io whether it has the file, as Add book does. A book turath.io has,
and that is not in the library yet, comes from that one file in seconds. The
catalog's role goes with it, so a dictionary still gets its root index. Every
other book is crawled from Shamela as before:

- one already in the library (it continues from the source it was first
  imported from);
- one turath.io lacks;
- one whose file could not be fetched or read (the row says why, in plain
  text);
- one where turath.io could not be asked, for instance offline.

The progress row names turath.io's stages instead of a page count. The
footer's minutes are therefore a ceiling: they are the crawl's estimate. A
fast import stopped while the file is still downloading has written nothing,
so its row says the book is not in the library, and "Resume unfinished"
imports it again. This applies to every group, not only the tester books
(the tester-bundle plan's Q6). Until it did, ARCHITECTURE flow 3 drew the batch
through turath and the code did not (FOUND_ISSUES 195).

Stop now pressed while a book is still in its preview reads stops it there.
During Shamela's reads it aborts them (as it has done since the contents
expander came, which can read for minutes); after them, during turath's HEAD (up to 15 s), `importOne`
looks at a flag only Stop now sets, since `stopNow` pauses only a book whose
import has started. "Finish this book, then stop" pressed there lets
the book finish, as it says. A book that Add book is already crawling is
waited for, then continued from the source it came by, not refused.

Checked by `npm run verify:catalog-batch`. It runs a synthetic batch in a
proxy build, on both tablet sizes, with every Shamela and turath.io request
answered by the script. It checks:

- the book that comes from turath, with its role and root index;
- the book crawled after a 404;
- the book crawled after its file fails;
- Stop now during a download and during the preview, and "Finish this book,
  then stop" during the preview;
- the wait behind Add book's crawl of another book, and of the same book.

### Where importing cannot run, the catalog still appears

| Build | Catalog import |
|---|---|
| Dev server | works — proxy available |
| Deployed PWA | **does not work** — no proxy, and Shamela sends no CORS headers |
| Capacitor APK | will work — native HTTP is not subject to CORS |

In the PWA the screen still shows, with the button disabled and the reason
given. The IDs and the recommendations are most of the value there; the import
happens on a desktop and the books travel by Library transfer. There is no
button that cannot succeed.

## Deploying to GitHub Pages

The point of a stable HTTPS origin is that IndexedDB survives: a LAN dev-server
address changes, and every change is a new origin with a new, empty database.
It also lets the PWA install properly, since service workers do not register
over plain HTTP.

`.github/workflows/deploy.yml` builds on push to `main` and publishes `dist/`
via `upload-pages-artifact` / `deploy-pages`. Enable it once in the repository:
**Settings → Pages → Build and deployment → Source: GitHub Actions**.

### The base path is derived, not hard-coded

A project site is served from `https://<owner>.github.io/<repo>/`, so every
asset URL needs that prefix or the page loads and immediately 404s on its own
JavaScript. `vite.config.ts` reads the repo name from `GITHUB_REPOSITORY` —
which Actions always sets — so renaming the repository does not break the
deploy, and `npm run dev` is unaffected because the variable is absent locally.
`BASE_PATH` overrides it for a custom domain.

The same value is threaded through `VitePWA`'s `base` and `scope`, the
manifest's `id`/`scope`/`start_url`, and Workbox's `navigateFallback`. **A
mismatched scope is the quiet failure here**: the service worker registers
successfully and then controls nothing, so the app appears installed and simply
never works offline, with no error to find.

`public/404.html` is a safety net rather than a router. The app uses a hash
router, so deep links already work on Pages with no rewrite rules; the 404 page
only catches a mistyped path under the app's base, and derives that base from
its own location.

### Importing needs a proxy, and there are two of them

shamela.ws sends no CORS headers, so a browser can only reach it through
something that will add them. `npm run dev` runs a server, so Vite forwards
`/shamela/...` from Node where the same-origin policy does not apply. GitHub
Pages is a file host: there is no process there to forward anything, and those
paths do not exist. Worse, the service worker answers navigations with
`index.html`, so a request to a missing proxy path can come back **200 with a
page of HTML**, and the parser then reports that Shamela returned no content.

Hence two supported deployments, and `WebHttpClient` picks between them:

| `PROXY_URL` set? | Where requests go | Importing |
| --- | --- | --- |
| dev server | `/shamela/...`, same origin | works |
| yes | `https://…workers.dev/shamela/...` | works |
| no | refused up front | desktop + Library transfer |

`proxy/worker.js` is the deployed half — a Cloudflare Worker doing exactly what
Vite's proxy does, with the same path prefixes so one client table serves both.
Deploy it (`npm run proxy:deploy`; a staging copy with `npm run proxy:stage`,
which `npm run stage` builds against) and set the `PROXY_URL` repository
variable, and importing works on the tablet; see [proxy/README.md](proxy/README.md). It forwards GET only, to an
allowlist of hosts, and never logs — with one exception: `/shamela-mcp`, for
Sources (see "Sources and Explain"), forwards POST and nothing else to
`mcp.shamela.ws`, a JSON-RPC body of at most 64 KB, three MCP headers, and
never the page's `Origin`, which that server refuses outright. In development
the Vite proxy does the same, and lists `/shamela-mcp` before `/shamela`
because it matches by prefix.

The `/sunnah` route is **commented out on purpose**: `api.sunnah.com`
authenticates with a header, and the standing rule is that a key goes nowhere
but its own provider's endpoint. Nothing breaks while it is off — an
untranslated hadith renders as Arabic with an explicit note, never a
machine translation. The Anthropic key never touches the Worker at all;
`api.anthropic.com` sends CORS headers and is called directly.

Without a proxy, `WebHttpClient` refuses a proxy-only host with
`ProxyUnavailableError` naming the reason, and the import screen says so before
you type an ID rather than after the crawl fails. Books then reach the phone
through **Library transfer**, which is what that feature was built for.
Everything else — reading, marks, cards, the dictionary, QUL resources,
on-device translation — is local and unaffected either way.

### What is not in this repository

**Pointers, not content.** The catalog names books rather than containing them,
and `public/qul/` names resources rather than carrying them. Redistributing
someone else's licensed text through a public repository is not a permission
this project holds, and the terms differ per resource rather than being one
blanket grant — QUL's exported JSON carries no licence metadata at all, so it
has to be checked per resource, by a person, on their own page.

Gitignored: `fixtures/` (real Shamela pages), `qul/` and `public/qul/` (QUL
resources), `glossary-sources/`.

Nothing breaks when they are absent. A QUL resource that is not present means
its tab is not rendered, which is the same behaviour as never having imported
it. [docs/RESOURCES.md](docs/RESOURCES.md) says what to download and where each
file goes.

That is also why CI runs `npm run build` rather than `npm run verify` —
verification reads those files and stays a local gate. Run it before pushing.

## What is deliberately not built

Per the spec's non-goals: highlights, notes, PDF, OCR, external scholarly lookup
beyond a profile's external lookup and Sources and Explain, multi-user support,
document export, and full-book batch translation. A saved masʾala is not a note:
it holds the book's words and never the reader's (the owner's decision,
2026-12-27). (This named the per-card "dig
deeper" toggle until fix batch 4; Explain replaced it: FOUND_ISSUES 56.)

`TranslationCard` extends a shared `CardBase` carrying the anchor fields, and the
card panel sorts and renders against those rather than against translation
specifics — so v2's `HighlightCard` and `NoteCard` drop into the same list.
