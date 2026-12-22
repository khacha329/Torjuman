# Resources this app does not ship

This repository is public, and most of what the reader displays belongs to
somebody else. So the app ships **pointers, not content**: the catalog names
books rather than containing them, and `public/qul/` names resources rather
than carrying them.

Nothing here is required to build or run the app. Every one of these is
optional, and the app is explicit about what is missing rather than failing
oddly: a QUL resource that is absent means its tab is not rendered, and a book
that is not imported simply is not in the library.

Put the files where this page says and everything installs itself on the next
launch.

---

## 1. QUL resources → `public/qul/`

Downloaded by hand from the [Qurʾān Universal
Library](https://qul.tarteel.ai/resources). `public/qul/` is gitignored; drop
the files in and reload the app, and the seeder in
[`src/qul/seed.ts`](../src/qul/seed.ts) imports them into IndexedDB on first
boot. Filenames must match, because the manifest keys on them.

| File | What it is | Powers |
| --- | --- | --- |
| `ar-tafsir-muyassar.json` | at-Tafsīr al-Muyassar | the **Tafsīr** tab |
| `matching-ayah.json` | āyah-to-āyah correspondences | the **Similar** tab |
| `surah-info-en.json` | per-sūrah background, English | the **Surah** tab |

`topics.db` (the **Topics** tab) is deliberately not in the manifest: it is
SQLite, and seeding it would make every cold start load sql.js's ~1.2 MB wasm
runtime to store 0.4 MB of topics. Import it by hand in **Settings → QUL
resources** — that path reads SQLite and normalises it away, and is the same
path used for any resource not on the list above.

### Check the licence per resource, not once

**The exported JSON carries no licence metadata** — the files are bare
`key → value` maps with no header — and QUL's site is a JavaScript
application, so nothing states terms in a form that can be read
programmatically. That means the licence has to be checked on the resource's
own page, by a person, for each resource separately.

Do not assume they are uniform. In particular **at-Tafsīr al-Muyassar is a
modern King Fahd Complex production, not a classical text**, and the general
framing of tafsīr as old and free does not apply to it. Its terms are its own.

This matters most if you deploy your own copy publicly. Locally, for personal
study, you are reading files you downloaded yourself, which is a different
question from redistributing them.

---

## 2. Books → imported, not stored

Books come from [shamela.ws](https://shamela.ws) through **Settings → Add from
catalog**, or by ID on the Import screen. `public/catalog.json` holds Shamela
IDs and titles — a bibliography, not a library.

Importing needs the proxy: either `npm run dev` on a desktop, or a deployed
`proxy/worker.js` with `PROXY_URL` set. See [proxy/README.md](../proxy/README.md).
Books already imported move between devices through **Settings → Library
transfer**, which needs no network at all.

---

## 3. The bundled Qurʾān

These *are* committed, because each is unencumbered or its terms allow it:

| File | What | Why it can ship |
| --- | --- | --- |
| `public/quran/uthmani.json` | Tanzil Uthmānī (Ḥafṣ) | the text itself |
| `public/quran/english.json` | Pickthall, 1930 | Pickthall d. 1936 — out of copyright |
| `src/quran/divisions.ts` | where each of the 240 rubʿ al-ḥizb begins, as `[surah, ayah]` (no text); ḥizb and juzʾ are every 4th and 8th rubʿ. Generated from Tanzil's Qurʾān metadata (`QuranData.HizbQaurter` in https://tanzil.net/res/text/metadata/quran-data.js) and cross-checked when built against the quran.com API v4 (each verse's `rub_el_hizb_number`). Tanzil names no muṣḥaf for these divisions (only the Medina Mushaf, for its page numbers). The two agree on 239 of the 240; rubʿ 106 follows quran.com (15:49, not Tanzil's 15:50) by the owner's ruling of 2026-12-12 from the printed Madani muṣḥaf, recorded in the script's `RULINGS` and the file's header | Tanzil licenses the file under Creative Commons Attribution 3.0; the owner read and accepted those terms on 2026-12-12. Attribution, carried in the generated file's header: Quran Metadata (ver 1.0), Copyright (C) 2008-2009 Tanzil.info, CC BY 3.0 |

Rebuild the two muṣḥaf files with `node scripts/build-quran-asset.mjs`, and the
rubʿ table with `node scripts/build-quran-divisions.mjs` (it fails, and writes
nothing, unless Tanzil and quran.com agree on every start or the owner has
ruled on that exact difference).

### Why not Khattab

Dr. Mustafa Khattab's *The Clear Qurʾān* is **exclusively licensed**. Bundling
it into a public repository is redistribution, and that permission is not this
project's to grant, so it was removed.

Pickthall's English is archaic — "overtaketh", "thou" — which is hardest on
exactly the readers a translation is for. That cost is accepted deliberately,
and it is a floor rather than a ceiling: the bundled translation is only used
when nothing better is available. **Settings → Qurʾān translation** points the
online lookup at any translation quran.com carries, and whatever is selected
there wins on every verse sheet. Choosing Khattab on your own device fetches
it for you; it does not redistribute it to anyone else.

---

## 4. Verification fixtures → `fixtures/`, `qul/`

`npm run verify` reads real fetched Shamela pages from `fixtures/` and real QUL
resources from `qul/`. Both are gitignored — they are copyrighted book text and
third-party data — so verification is a **local gate**, run before pushing. CI
runs `npm run build`, which is the typecheck and bundle.

If you have a clean checkout, `npm run verify` will fail on the missing
fixtures. That is expected, and is not a broken build.

## hadith-json (local ḥadīth English)

From github.com/AhmedBaset/hadith-json, text scraped from sunnah.com: `riyad_assalihin.json` and `nawawi40.json` (`db/by_book/other_books`, `forties`), and from `db/by_book/the_9_books` every file except `darimi.json`, which has no English: `bukhari`, `muslim`, `abudawud`, `tirmidhi`, `nasai`, `ibnmajah`, `malik`, `ahmed` (only the 1,374 translated ḥadīth of the Musnad). The list, with each file's measured count, is `HADITH_JSON_COLLECTIONS`; `npm run measure:hadith-corpus` measures the files present. Personal use: kept in the gitignored `/hadith-json/`, imported in Settings, stored on the device (QUL resource store, kind `hadith-json`), never committed or bundled. A legitimate distribution method is a later decision. Numbering and matching rules: header of `src/retrieval/hadithJson.ts`; measurement: `npm run report:hadith-json`.
