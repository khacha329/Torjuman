# Architecture

What the app is made of and how its main flows run, drawn so a reader can jump
from a box to the code. The **layer map** at the end is written by
`npm run docs:map` from the imports and checked at every deploy; the **flows**
are written by hand, and a PR that changes a flow updates its diagram
(CLAUDE.md, Working pattern). The design reasons are in `README.md`; where
each feature stands is in [STATUS.md](STATUS.md).

> **Rules every change keeps**
>
> - **Scripture is never model-written.** A verse or ḥadīth on a card is the
>   verified text from its source, or "translation unavailable". The model's
>   wording of scripture left inside prose is marked as the model's
>   (`retrieval/enrich.ts`, `retrieval/modelWording.ts`).
> - **`Block.text` is never changed** after import. Cards, marks, entities and
>   vowelling point into it by offsets; Reading mode shows a vowelled copy
>   only when its letters are the block's own (`translation/tashkil.ts`,
>   `checkTashkil`).
> - **A key goes only to its own provider.** Keys live behind
>   `services/secrets.ts`, never in settings, backups, logs or URLs (the one
>   exception: whole-tablet transfer with "Include my API keys" ticked).
> - **Layers import only downward**: ui → app → domain → platform, services
>   → types, lib; shared `components` are imported by the UI alone.
>   `npm run layers -- --check` fails otherwise (docs/refactor/layers.json),
>   and the deploy workflow runs it.

## Outside services

Every request to a site without CORS goes through the Cloudflare Worker
(`proxy/worker.js`, its `ROUTES`); the three lists of proxied routes must agree
(CLAUDE.md, trap 11). Model APIs are called directly with the user's key.
The `/sunnah` route is commented out in the Worker on purpose (README,
proxy/README.md): sunnah.com answers through the Vite dev proxy only, unless
the owner turns the route on.

```mermaid
flowchart LR
  subgraph app["The app (browser, IndexedDB)"]
    http["platform/http: WebHttpClient"]
    llm["translation: anthropic.ts, gemini.ts"]
    relay["library/relayTransfer.ts"]
    shareLoad["share/loadShare.ts"]
  end
  subgraph worker["proxy/worker.js (hashiya-proxy, staging copy hashiya-proxy-staging)"]
    r1["/shamela"]
    r2["/shamela-mcp"]
    r3["/turath-api"]
    r4["/dorar"]
    r5["/quran-api"]
    r6["/transfer/ (KV, one hour)"]
    r7["/sunnah (off by default)"]
    r8["/shares/ (KV, kept until withdrawn)"]
  end
  http --> r1 --> s1["shamela.ws"]
  http --> r2 --> s2["mcp.shamela.ws"]
  http --> r3 --> s3["turath.io API"]
  http --> r4 --> s4["dorar.net"]
  http --> r5 --> s5["quran.com API"]
  http -.-> r7 -.-> s6["api.sunnah.com (key)"]
  llm --> s7["Anthropic API (key)"]
  llm --> s8["Gemini API (key)"]
  relay --> r6
  shareLoad --> r8
  shareLoad --> s9["published share files"]
```

## Flows

### 1. Translate a selection (a cloud card)

The rail's Translate, through the same pipeline a Reading-mode tap uses. A
cache hit returns the stored card; otherwise the provider answers, and the app
replaces every verse and ḥadīth with its verified text before the card is kept.

```mermaid
flowchart TD
  sel["Selection, settled; the action runs in acting: useSelectionController<br/>readSelection, pinned endpoints: ui/reader/selection.ts, selectionPins.ts"]
  key["cacheKeyFor (selection, profile, glossary hash, provider, model)<br/>translation/prompt.ts"]
  hit{"storage.getCardByCacheKey<br/>ui/reader/useTranslator.ts"}
  load["loadingCard, translationRequestFor<br/>ui/reader/translationSteps.ts"]
  cloud["translateOnCloud<br/>ui/reader/cloudTranslation.ts"]
  prov["translateWithFallback: fallbackChain<br/>translation/providers/fallback.ts<br/>AnthropicProvider, GeminiProvider"]
  enrich["enrichSegments: verses from quran.com or the bundled muṣḥaf,<br/>ḥadīth from hadith-json, sunnah.com, dorar<br/>retrieval/enrich.ts"]
  excerpt["withHadithExcerpts: the part of a ḥadīth quoted<br/>translation/hadithExcerpt.ts"]
  gloss["withGlossaryPass: applyGlossary<br/>translationSteps.ts, translation/glossaryPass.ts"]
  store["storage.putCard: cards store"]
  sel --> key --> hit
  hit -- "hit" --> show["Card shown"]
  hit -- "miss" --> load --> cloud --> prov --> enrich --> excerpt --> gloss --> store --> show
  cloud -. "a provider, enrichment or the store failed" .-> failed["failedCard, keeping any paid reply<br/>translationSteps.ts, useTranslator.ts"]
```

### 2. Reading mode: tap a paragraph

A tap in Reading mode, anywhere on a paragraph (a verse, ḥadīth or name in it
included), asks the cheaper Gemini default (Flash-Lite) for a quick
translation, stores it apart from cards, and translates ahead; the
paragraph's verses, ḥadīth and names open from chips under it. A long press
selects instead, as in Study, and goes to flow 1 through the rail. Machine
vowelling is shown only when its letters are the paragraph's own.

```mermaid
flowchart TD
  press["Press on a paragraph: tapAllowed<br/>ui/reader/useSelectionController.ts, BlockList.tsx"]
  long["Long press: native selection, the rail<br/>(flow 1)"]
  tap["Tap a paragraph: useSingleTap<br/>ui/reader/readingTap.ts, readingMode.ts"]
  cached{"getQuickTranslationByCacheKey,<br/>then getCardByCacheKey<br/>ui/reader/useQuickTranslations.ts"}
  cloud["translateOnCloud on QUICK_TRANSLATION_MODEL<br/>(= GEMINI_DEFAULT_MODEL, translation/models.ts)<br/>same steps as flow 1"]
  quick["storage.putQuickTranslation: quickTranslations store"]
  view["QuickTranslationView, Quick tab: QuickList"]
  chips["In this paragraph: chips<br/>EntitySheet, BiographySheet"]
  ahead["translateAheadOf (useQuickTranslations.ts)<br/>aheadBlocks, aheadCount: ui/reader/translateAhead.ts"]
  keep["Keep as card: cardFromQuick + vowelsFromQuick<br/>translationSteps.ts, translation/cardVowelling.ts"]
  cards["storage.putCard: cards store"]
  press -- "held, moved or made a selection" --> long
  press -- "text was selected" --> clear["Only clears the selection"]
  press -- "a tap" --> tap
  tap --> cached
  view --> chips
  cached -- "found" --> view
  view -- "complete" --> ahead
  cached -- "not found" --> cloud --> quick --> view
  ahead --> cloud
  view --> keep --> cards
  masala["Save masʾala: useMasala, MasalaSheet (ui/reader/)<br/>the book's words, nothing typed: masala/draft.ts"]
  masalaStore["storage.putMasalaCard: masalaCards store"]
  tap -- "a paragraph, with or without a key" --> masala --> masalaStore
  review["Library: Review · n, ReviewScreen (ui/review/)<br/>which cards, in what order: reviewQueue, dueDay (masala/review.ts)"]
  answered["storage.addMasalaAnswer: masalaCards store"]
  inBook["Open in the book: openFromReview (ui/reader/returnPlace.ts),<br/>Back to review, or Back"]
  masalaStore -- "the day after" --> review -- "Forgot, Partly, Knew it" --> answered --> review
  review --> inBook --> review
  question["Gemini's question: MasalaQuestions (app/masalaQuestions.ts),<br/>prose only, checked: masala/question.ts"]
  masalaStore -- "still the heading, online, with a key" --> question -- "storage.replaceMasalaQuestion" --> masalaStore
  review -- "Another question" --> question
  subgraph vowels["Machine vowelling (Experimental features, Machine vowelling, Show vowelling)"]
    pieces["tashkilEligible, tashkilPieces: scripture left as printed<br/>translation/tashkil.ts"]
    req["requestTashkil (Gemini)"]
    check{"checkTashkil: same letters?<br/>scriptureKept"}
    shown["Vowelled paragraph shown and stored on the row"]
    plain["Left plain"]
    pieces --> req --> check
    check -- "yes" --> shown
    check -- "no" --> plain
  end
  view --> pieces
```

### 3. Import a book

From a Shamela id to stored blocks, by one of two roads. The preview first
reads the book's whole table of contents: Shamela's landing page lists only
its top, and every collapsed line is fetched from `/ajax/titlechilds`, level
by level, at the crawl's pace (al-Iṣāba: about 1,400 requests). When turath.io has
the book and it is not in the library yet, its whole file is fetched and
converted at once; otherwise, or when turath cannot supply it, the book is
crawled from Shamela: one stage downloads (up to three pages in flight, four
a second, slowing when Shamela pushes back), the other parses while the next
pages are on the wire, and writes go in batches. The crawl is resumable and
stops when the app closes (the screen is kept on meanwhile); once every page
is stored, a dictionary gets a root index and any other book gets its verse
and ḥadīth entities. A book records which road it came by (`Book.source`) and
is only ever continued by the same one. **Re-read contents** (the Library's
book menu, Settings → Reference works) is a second road into the contents
alone, for a book already stored: from the book's own source, ids mapped onto
the stored ones by title path and page, written in one swap, or refused,
writing nothing, when a section a block points to would go.

```mermaid
flowchart TD
  pick["Add book or catalog batch<br/>ui/ImportScreen.tsx, ui/useCatalogImport.ts, catalog/"]
  preview["fetchBookPreview: parseBookPage, parsePage<br/>ingest/importer.ts, shamela/parseBook.ts"]
  contents["expandContents: every collapsed contents branch from /ajax/titlechilds,<br/>a level at a time, through RateLimiter (cancellable)<br/>ingest/expandContents.ts, shamela/parseBook.ts"]
  has{"turath has it (HEAD),<br/>book not in the library?"}
  tfile["downloadTurathBook: files.turath.io, direct<br/>ingest/turathImport.ts"]
  tconv["convertTurathBook, turathPage: pages, blocks, contents, footnotes<br/>ingest/turathBook.ts"]
  create["createBookFromPreview: book row, table of contents, source"]
  crawl["Crawler.start, stage 1: download through /shamela,<br/>RateLimiter, crawlStates for resuming<br/>ingest/crawler.ts, ingest/rateLimiter.ts"]
  parse["stage 2: parseDownloadedPage (parsePage, parseBlocks)<br/>ingest/importer.ts, shamela/parsePage.ts"]
  store["batched writes: putBlocks, putPages, crawl state, book row<br/>ingest/crawler.ts"]
  done{"Every page stored.<br/>book.role?"}
  roots["buildRootIndex<br/>dictionary/dictionaryService.ts"]
  ents["regenerateEntities: detectEntities, then ḥadīth quoted mid-text<br/>over the imported collections (stamped on the book)<br/>quran/entityService.ts, quran/detectEntities.ts, quran/inlineHadith.ts"]
  reread["Re-read contents: ui/useRereadContents.ts, ingest/rereadContents.ts<br/>Shamela through expandContents, or downloadTurathBook + turathToc"]
  map{"mapContents: ids by title path and page;<br/>every section a block names matched?<br/>ingest/contentsMapping.ts"}
  swap["replaceTocNodes: the book's contents swapped in one transaction<br/>platform/storage/idbLibrary.ts; then rebuildBiographyIndex"]
  refuse["refused: nothing written"]
  pick --> preview --> contents --> has
  reread --> map
  map -- "yes" --> swap
  map -- "no" --> refuse
  has -- "yes: Fast import" --> tfile --> tconv --> create
  has -- "no, or Crawl from Shamela" --> create
  tfile -. "no file, unreachable, unreadable" .-> create
  create -- "source shamela" --> crawl --> parse --> store --> crawl
  create -- "source turath" --> store
  store --> done
  done -- "dictionary" --> roots
  done -- "any other" --> ents
```

### 4. Sources, then Explain

The rail's Sources is free: it searches your own books, then turath and
Shamela through the Worker, and cuts quotes the app checks word for word.
Explain is one paid Claude request over those quotes, labelled unverified.

```mermaid
flowchart TD
  sel["Selection: queryFromSelection, termsFromQuery<br/>retrieval/library/sourceQuotes.ts<br/>(optional Suggest terms: suggestTerms on Flash-Lite, translation/sources.ts)"]
  run["useSources: the active research profile's order<br/>ui/reader/useSources.ts, retrieval/library/researchProfiles.ts"]
  gather["gatherSources<br/>retrieval/library/research.ts"]
  own["OwnBooksSource: your books<br/>retrieval/library/ownBooks.ts"]
  tur["TurathSource via /turath-api<br/>retrieval/library/turath.ts"]
  sha["ShamelaMcpSource via /shamela-mcp<br/>retrieval/library/shamelaMcp.ts"]
  cut["quotesFromPages: pages opened, quotes cut,<br/>checkQuote word for word<br/>sourceQuotes.ts, quoteCheck.ts"]
  card["Sources card: storage.putExplanationCard<br/>SourcesCardView.tsx"]
  tr["Translate a quote: translateQuote on Flash-Lite<br/>translation/sources.ts"]
  explain["Explain (paid): explainQuotes, one Claude request,<br/>cites [n], limitCitations<br/>translation/explain.ts"]
  sel --> run --> gather
  gather --> own
  gather -- "online" --> tur
  gather -- "online" --> sha
  own --> cut
  tur --> cut
  sha --> cut
  cut --> card
  card --> tr
  card --> explain
```

### 5. Ḥadīth lookup

A tapped ḥadīth or a card's ḥadīth segment. The local dataset answers by
number or by text; sunnah.com's English is used only when its Arabic agrees
with the book's matn; dorar adds gradings and narrators.

```mermaid
flowchart TD
  ref["Reference and matn from the entity<br/>quran/detectEntities.ts (hadithCollectionFor),<br/>parseHadithReference: retrieval/sunnah.ts"]
  look["lookupHadith<br/>retrieval/HadithSource.ts"]
  cache{"storage.getHadith (hadiths store)"}
  local["findLocalHadith: an imported file (hadith-json's,<br/>or sunnah.com's dump by its numbers) by number,<br/>agreement with the matn<br/>retrieval/hadithJson.ts"]
  short["findShortByReference: a short quotation<br/>near its cited number"]
  text["lookupByText: findHadithByText over the text index<br/>retrieval/hadithText.ts, hadithTextIndex.ts"]
  sunnah["fetchHadith (sunnah.com, key, rate caps,<br/>monthly refresh), sunnahRecordAgrees;<br/>not asked for Mālik or Aḥmad, nor, unless chosen<br/>as the preferred source, for a collection<br/>imported from sunnah.com's dump<br/>retrieval/sunnah.ts, sunnahLimits.ts"]
  dorar["searchDorar via /dorar: gradings, narrators<br/>retrieval/dorar.ts"]
  put["storage.putHadith"]
  sheet["HadithSheet, or the card's segment<br/>ui/reader/HadithSheet.tsx, retrieval/enrich.ts"]
  inline["A mark found mid-text (matchedBy 'text'):<br/>the imported entry it names, or (uncertain)<br/>a text search in the book's own collection only;<br/>no cache, no sunnah.com, no dorar"]
  ref --> look
  look -- "found mid-text" --> inline --> sheet
  look -- "any other" --> cache
  cache -- "stored, graded (or offline)" --> agree
  cache -- "not yet" --> local
  local -- "not found" --> short -- "not found" --> text
  local -- "found" --> sunnah
  short -- "found" --> sunnah
  text --> sunnah
  sunnah --> dorar --> put --> agree
  agree{"sunnahRecordAgrees with the book's matn?"}
  agree -- "yes" --> sheet
  agree -- "no" --> refused["sunnah.com English refused, noted"]
```

### 6. Data and devices

IndexedDB is the only store. Work, a book, or the whole tablet can leave as a
file or through the Worker's relay; a chapter can be shared read-only.

```mermaid
flowchart LR
  subgraph idb["IndexedDB, DB_VERSION 17 (platform/storage/idbSchema.ts, STORES)"]
    book["books, and per book (BOOK_STORES): tocNodes, pages, blocks,<br/>entities, marks, cards, quickTranslations, …"]
    work["Work (WORK_STORES): cards, explanationCards, sharhCards,<br/>marks, glossary, profiles, positions, matnSharhLinks, masalaCards, …"]
    visits["shareVisits: a visitor's places and translations in a shared<br/>matn and sharḥ; in no backup or transfer"]
    ref["Caches: quranVerses, hadiths, qulEntries, …"]
  end
  adapter["StorageAdapter, IdbStorageAdapter<br/>platform/storage/"]
  backup["Work backup: exportWork, importWork<br/>idbBackup.ts, library/workBackup.ts"]
  bookx["Book transfer: exportBook, importBookFile (.hashiya.gz)<br/>library/transfer.ts"]
  device["Whole-tablet transfer: exportDevice, restoreDevice<br/>(same schema version on both)<br/>library/deviceTransfer.ts, idbTransfer.ts"]
  relay["Send through the proxy: sendViaRelay, receiveViaRelay<br/>library/relayTransfer.ts → /transfer/"]
  file["File: lib/saveFile.ts, share target<br/>library/incomingTransfer.ts"]
  share["Shared chapter: buildBundle, sealBundle → link<br/>share/, ui/reader/ShareChapter.tsx;<br/>the range by chapter, or by āyāt (rubʿ, ḥizb, sūrah,<br/>within one ḥizb: quran/ayahUnits.ts, ui/reader/ShareByAyat.tsx)<br/>and narrowed by paragraph;<br/>an update reseals under the same id and key:<br/>share/updateShare.ts (Settings → Update, Publish as);<br/>published from the tablet by share/proxyShares.ts → /shares/;<br/>opened read-only by loadShare (the proxy first, then git),<br/>ShareStorageAdapter;<br/>a matn and its sharḥ in one file, from the matn's Sharh page<br/>(ui/SharePair.tsx, publishPair, by the proxy only):<br/>buildPair, sealPair, openShared, PairStorageAdapter;<br/>read in Reading mode on the sealed key (app/sharedPair.ts),<br/>the visit kept in shareVisits"]
  idb --- adapter
  adapter --> backup
  adapter --> bookx
  adapter --> device
  adapter --> share
  backup --> file
  bookx --> file
  device --> file
  backup --> relay
  device --> relay
```

### 7. Link a matn to its sharḥ

By hand, on the Library's Sharh page. No network and no key.

```mermaid
flowchart TD
  menu["A book's ⋯ menu: Sharh<br/>ui/SharhScreen.tsx"]
  suggest["suggestSharhs: like titles first<br/>retrieval/matnMatches.ts"]
  link["linkSharh<br/>retrieval/matnLinking.ts"]
  open["The page opened on a linked matn: refreshLink<br/>retrieval/matnLinking.ts"]
  worker["In a worker: rebuildMatches<br/>retrieval/matnMatches.worker.ts"]
  same{"same two texts,<br/>same MATCHER_VERSION?"}
  match["matchBooks: numbered notes (matnSharh.ts), or else<br/>a sharḥ that quotes its matn (matnQuotes.ts); then carryChoices<br/>retrieval/matnMatches.ts, matnChoices.ts"]
  samples["A sharḥ that quotes: 10 matches called right or wrong<br/>samplesOf, judgeSharh; ui/SharhSamples.tsx"]
  store["matnSharhLinks: putMatnSharhLink"]
  say["summarise: the count, the warning, the paragraphs not found"]
  refused["too long, or a layout not supported: said, nothing written"]
  menu --> suggest --> link --> worker
  menu --> open --> worker
  worker --> same
  same -- "yes" --> say
  same -- "yes, but linked anew" --> store
  same -- "no" --> match
  match --> store --> say
  match -. "a new link" .-> refused
  say -.-> samples -. "the owner's word" .-> store
```

In the reader, in Reading mode (PR 6). The same check first, then:

```mermaid
flowchart TD
  open["The matn opened in Reading mode: refreshLink<br/>ui/reader/useMatnSharh.ts"]
  notes["notesByParagraph, notePreviews<br/>retrieval/matnNotes.ts"]
  tap["A paragraph tapped: its translation, and under it<br/>the sharḥ's notes (MatnSharhView.tsx), or one of the two<br/>as chosen (tapShows.ts)"]
  leave["A note tapped: openNote, the way back in the history entries<br/>ui/reader/returnPlace.ts"]
  sharh["The sharḥ, at the note's block"]
  back["Back to matn, or Back: the paragraph, its translation and list open"]
  settle["A note not sure: noteQuestions, up to 3 places<br/>retrieval/matnPlaces.ts, ui/NotePlaces.tsx"]
  answer["answerNote: the choice, in matnSharhLinks<br/>retrieval/matnLinking.ts"]
  judged["A sharḥ that quotes its matn: approvalOf, asJudged<br/>not checked yet, right, or wrong (every note not sure)<br/>retrieval/matnChoices.ts"]
  word["Its passages: the one of the word tapped first<br/>wordAtPoint (selection.ts), tappedFirst (matnNotes.ts)"]
  phrases["One tap more: the phrases explained in a passage"]
  open --> notes --> tap --> leave --> sharh --> back
  open -.-> judged -.-> notes
  tap -.-> word -.-> phrases -.-> leave
  tap --> settle --> answer --> notes
```

Dotted: only for a sharḥ that quotes its matn (`docs/plans/sharh-layouts.md`,
PR 3). Its word tapped and open phrases go into the history entry with the way
back.

## Layer map

Written by `npm run docs:map` from the same import graph `npm run layers`
checks; `npm run docs:map -- --check` fails when it is out of date, and the
deploy workflow runs that check. Do not edit between the markers.

<!-- docs:map:start (written by `npm run docs:map`; do not edit by hand) -->

30 directories under `src/`, 174 directory-to-directory imports. Solid arrows import code; dotted arrows import only types.

### Layers

```mermaid
flowchart TB
  L4["4 · ui"]
  L3["3 · app"]
  L2["2 · domain"]
  L1["1 · platform, services, components (UI only)"]
  L0["0 · types, lib"]
  L1 --> L0
  L2 --> L0
  L2 --> L1
  L3 --> L0
  L3 --> L1
  L3 --> L2
  L4 --> L0
  L4 --> L1
  L4 --> L2
  L4 --> L3
```

### Directories

Arrows into `types` and `lib` are left out of the drawing (nearly every directory has one); the table below lists every import.

```mermaid
flowchart TB
  subgraph L4["4 · ui"]
    root["(root): main.tsx, App.tsx"]
    ui["ui"]
    ui_kit["ui/kit"]
    ui_reader["ui/reader"]
    ui_review["ui/review"]
    ui_settings["ui/settings"]
    ui_share["ui/share"]
  end
  subgraph L3["3 · app"]
    app["app"]
  end
  subgraph L2["2 · domain"]
    biography["biography"]
    catalog["catalog"]
    dictionary["dictionary"]
    ingest["ingest"]
    library["library"]
    madhhab["madhhab"]
    masala["masala"]
    qul["qul"]
    quran["quran"]
    retrieval["retrieval"]
    shamela["shamela"]
    share["share"]
    translation["translation"]
    translation_offline["translation/offline"]
    translation_providers["translation/providers"]
  end
  subgraph L1["1 · platform, services, components (UI only)"]
    components["components"]
    platform_device["platform/device"]
    platform_http["platform/http"]
    platform_storage["platform/storage"]
    services["services"]
  end
  subgraph L0["0 · types, lib"]
    lib["lib"]
    types["types"]
  end
  root --> app
  root --> services
  root --> ui
  root --> ui_reader
  root --> ui_review
  root --> ui_settings
  root --> ui_share
  app --> catalog
  app --> ingest
  app --> masala
  app --> platform_device
  app --> platform_http
  app --> platform_storage
  app --> qul
  app --> quran
  app --> retrieval
  app --> services
  app --> translation
  app --> translation_providers
  biography -.-> platform_storage
  biography --> retrieval
  biography --> services
  catalog --> ingest
  catalog -.-> platform_http
  catalog -.-> platform_storage
  catalog --> services
  dictionary -.-> platform_storage
  ingest --> dictionary
  ingest --> platform_device
  ingest --> platform_http
  ingest -.-> platform_storage
  ingest --> quran
  ingest --> retrieval
  ingest --> services
  ingest --> shamela
  library --> dictionary
  library --> platform_http
  library --> platform_storage
  library --> quran
  library --> services
  library --> share
  masala --> translation
  qul -.-> platform_storage
  qul -.-> quran
  qul --> retrieval
  qul --> services
  qul --> shamela
  qul --> translation
  quran --> biography
  quran -.-> platform_storage
  quran --> retrieval
  quran --> services
  quran --> shamela
  retrieval --> platform_http
  retrieval -.-> platform_storage
  retrieval --> services
  share --> platform_http
  share -.-> platform_storage
  share --> quran
  share --> retrieval
  translation -.-> platform_storage
  translation -.-> quran
  translation --> retrieval
  translation --> services
  translation_offline --> quran
  translation_offline --> retrieval
  translation_offline --> translation
  translation_providers --> translation
  ui --> app
  ui --> biography
  ui --> catalog
  ui --> dictionary
  ui --> ingest
  ui --> library
  ui --> madhhab
  ui --> masala
  ui --> platform_http
  ui -.-> platform_storage
  ui --> retrieval
  ui --> services
  ui --> shamela
  ui --> share
  ui --> translation_providers
  ui --> ui_kit
  ui_kit --> app
  ui_reader --> app
  ui_reader --> biography
  ui_reader --> components
  ui_reader --> dictionary
  ui_reader --> madhhab
  ui_reader --> masala
  ui_reader -.-> platform_http
  ui_reader -.-> platform_storage
  ui_reader --> qul
  ui_reader --> quran
  ui_reader --> retrieval
  ui_reader --> services
  ui_reader --> shamela
  ui_reader --> share
  ui_reader --> translation
  ui_reader --> translation_offline
  ui_reader --> translation_providers
  ui_reader --> ui
  ui_reader --> ui_kit
  ui_review --> app
  ui_review --> masala
  ui_review --> translation
  ui_review --> ui_kit
  ui_review --> ui_reader
  ui_settings --> app
  ui_settings --> biography
  ui_settings --> components
  ui_settings --> dictionary
  ui_settings --> ingest
  ui_settings --> library
  ui_settings --> platform_http
  ui_settings -.-> platform_storage
  ui_settings --> qul
  ui_settings --> quran
  ui_settings --> retrieval
  ui_settings --> services
  ui_settings --> share
  ui_settings --> translation
  ui_settings --> translation_offline
  ui_settings --> translation_providers
  ui_settings --> ui
  ui_settings --> ui_kit
  ui_settings --> ui_reader
  ui_share --> app
  ui_share --> share
  ui_share --> ui_kit
  ui_share --> ui_reader
```

| Directory | Layer | Imports (_t_: types only) |
| --- | --- | --- |
| `(root)` | 4 | app, services, ui, ui/reader, ui/review, ui/settings, ui/share |
| `app` | 3 | catalog, ingest, lib, masala, platform/device, platform/http, platform/storage, qul, quran, retrieval, services, translation, translation/providers, types _t_ |
| `biography` | 2 | platform/storage _t_, retrieval, services, types _t_ |
| `catalog` | 2 | ingest, platform/http _t_, platform/storage _t_, services, types _t_ |
| `components` | 1 | nothing |
| `dictionary` | 2 | lib, platform/storage _t_, types _t_ |
| `ingest` | 2 | dictionary, lib, platform/device, platform/http, platform/storage _t_, quran, retrieval, services, shamela, types _t_ |
| `lib` | 0 | types _t_ |
| `library` | 2 | dictionary, lib, platform/http, platform/storage, quran, services, share, types _t_ |
| `madhhab` | 2 | lib, types _t_ |
| `masala` | 2 | lib, translation, types _t_ |
| `platform/device` | 1 | nothing |
| `platform/http` | 1 | nothing |
| `platform/storage` | 1 | lib, types _t_ |
| `qul` | 2 | lib, platform/storage _t_, quran _t_, retrieval, services, shamela, translation, types _t_ |
| `quran` | 2 | biography, lib, platform/storage _t_, retrieval, services, shamela, types _t_ |
| `retrieval` | 2 | lib, platform/http, platform/storage _t_, services, types _t_ |
| `services` | 1 | lib, types _t_ |
| `shamela` | 2 | lib, types _t_ |
| `share` | 2 | lib, platform/http, platform/storage _t_, quran, retrieval, types _t_ |
| `translation` | 2 | lib, platform/storage _t_, quran _t_, retrieval, services, types _t_ |
| `translation/offline` | 2 | lib, quran, retrieval, translation, types _t_ |
| `translation/providers` | 2 | lib, translation, types _t_ |
| `types` | 0 | nothing |
| `ui` | 4 | app, biography, catalog, dictionary, ingest, lib, library, madhhab, masala, platform/http, platform/storage _t_, retrieval, services, shamela, share, translation/providers, types _t_, ui/kit |
| `ui/kit` | 4 | app |
| `ui/reader` | 4 | app, biography, components, dictionary, lib, madhhab, masala, platform/http _t_, platform/storage _t_, qul, quran, retrieval, services, shamela, share, translation, translation/offline, translation/providers, types _t_, ui, ui/kit |
| `ui/review` | 4 | app, masala, translation, types _t_, ui/kit, ui/reader |
| `ui/settings` | 4 | app, biography, components, dictionary, ingest, lib, library, platform/http, platform/storage _t_, qul, quran, retrieval, services, share, translation, translation/offline, translation/providers, types _t_, ui, ui/kit, ui/reader |
| `ui/share` | 4 | app, share, ui/kit, ui/reader |

<!-- docs:map:end -->
