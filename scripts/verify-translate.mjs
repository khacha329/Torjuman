// Check P: the translate pipeline, through the real reader, recorded.
//
//   npm run verify:translate                 compare with docs/refactor/phase5/translate.json
//   npm run verify:translate -- --write      write the record (Phase 5 step 5c, on the old code)
//   npm run verify:translate -- --out <file> write this run's record elsewhere, compare nothing
//   (or VERIFY_URL=… node scripts/verify-translate.mjs, against a running build)
//
// Why it exists. Phase 5 (docs/refactor/plans/phase5-big-ui-files.md, Design
// §1.4 and §7) moves the reader's parts out of ReaderScreen and the pure steps
// of `translate` out of useTranslator.ts. Check Q pins what each provider
// sends for a request built by hand; it never runs the hook, so nothing else
// sees how the reader builds that request, which cards it stores, what it
// says on screen, or in what order it does each step. This records all of
// that, on the old code first, and every later step must reproduce it.
//
// How. The production build, served by `vite preview`, in Chromium at
// 960×600 touch (the tablet's landscape, where the card panel sits beside the
// text). Every scenario is reached through the reader's own controls: a
// selection made the way the native handles make one (setBaseAndExtent, as
// check S does) and the rail's Translate; the card's Retranslate menu; the
// verse sheet's "Translate the surrounding passage"; a long press on the
// matn's margin, "Translate all…" and the proposal's Start. The book is
// synthetic: twelve blocks — a verse (Ibrāhīm 2, read from the committed
// muṣḥaf, as check U does), a numbered matn, two sharḥ blocks and the next
// numbered matn, the rest test sentences — with a Qurʾān and a ḥadīth entity
// written beside them (the book row's nameIndexSize 0 keeps them, as in U).
//
//   * generativelanguage.googleapis.com and api.anthropic.com are answered
//     from canned responses copied from Q's (Gemini: an SSE stream of `data:`
//     lines, an HTTP error with Gemini's error JSON, a connection drop;
//     Anthropic: a Messages event stream — the strict emit_translation tool,
//     and a research turn with a web search, with non-zero cache-read and
//     cache-write usage). A Claude group is needed beside the Gemini ones:
//     GeminiProvider never reads allowExternalLookup and its cost is always
//     null, so only Claude's requests and session line show the request's
//     flag, the cost sum and the per-provider count. Each request is HELD until the
//     scenario answers it, so the in-flight state (the loading card, the
//     rail's busy button, the batch's "Translating 2 of 3…") is recorded at a
//     fixed point rather than raced. A request with no answer by the end of
//     its scenario, or one that arrives where none is expected, is a failure.
//   * Every other off-origin request is aborted, so retrieval (quran.com,
//     sunnah.com, dorar) fails the same way on every run; the proxy's
//     same-origin paths are aborted too, as in U. No real network.
//   * Fake keys only, each under services/secrets.ts' localStorage name: a
//     Gemini key (`AIza-p-check-…`) and a sunnah.com key (`p-check-sunnah-…`,
//     which `translate` hands to enrichSegments) in the main group, an
//     Anthropic key (`sk-ant-p-check-…`) in the Claude group, none in the
//     no-key and on-device groups.
//
// A seventh group, "how a Gemini reply ends", was added with the change that
// names every finishReason, stops asking Gemini to echo the Arabic and keeps
// the whole segments of a reply that stops part-way: RECITATION and the retry
// in two halves, a stream cut mid-segment with no finish reason (the partial
// card and its "Translate the rest"), "[ {" with no finish reason (the
// interrupted card and its Retry), and a named stop (OTHER). Its replies use
// the new shape, piece numbers read from the request they answer
// (`piecesSent`). The other groups' canned answers still echo `arabic`, which
// the parser still reads, so their cards are the cards they were.
//
// A group for each cloud provider, "the glossary pass", was added with
// FOUND_ISSUES 118: three glossary entries written for this check, and a
// canned reply that leaves one kept term bare in Latin script and one in
// Arabic script and renders the third otherwise than the glossary. The stored
// card has the two glosses added and one flag, the screen says so under the
// segment, and the added glosses are asserted to be the marked ones.
//
// Six groups for Reading mode (docs/plans/lecture-mode.md, step 5) come next
// to last, before Card vowelling (docs/plans/reading-vowels.md):
// the book opened in Reading mode (its localStorage entry), translate ahead 0, and
// a paragraph tapped as a finger would (`tapParagraph`, off its entities). A
// tap's quick translation, closed and reopened with no request, a matn whose
// reply gives the verse and the ḥadīth model English (never shown,
// as on a card), an HTTP 400 and a truncated reply under the paragraph with
// Retry, the Retry, a busy Flash Lite answered by Flash 3.8, and no Gemini
// key. Their scenarios alone also record the quickTranslations rows
// (`quick`) and what each open paragraph says (`inline`), so every other
// group's record is unchanged. A third group (step 6) translates ahead with the
// setting at 2: each request in turn and the block it is for, the rows
// already there passed over, the book's end, nothing ahead after a failure
// until a success, and nothing while offline. A fourth (step 7) lists quick
// translations in the card panel's Quick tab, keeps one as a card (the row's
// copy), finds that card served from the cache to a Study selection, and
// deletes a row. A fifth (step 8) turns on machine vowelling: one vowelling
// request after a tapped paragraph's translation, accepted (shown, stored) or
// discarded (a letter changed: the reason, nothing stored); none for a matn;
// only the prose around a marked verse sent, the verse kept as printed; and
// none once its own switch is off.
// A sixth asks for finished translations again (Retranslate): the old one
// stays through a failure, a reload and a reply cut short, a double tap sends
// one request, and a card shown in place is never changed.
// Every other group runs with Experimental features off and records no
// vowelling request. VERIFY_ONLY=<text> runs the groups whose name holds it
// and compares nothing.
//
// Recorded per scenario: every request to the model host (method, URL, every
// header Chromium sends (allHeaders), and the body, parsed only when re-serializing it
// gives back the same text, otherwise the text itself); the `cards` store's
// rows afterwards, in key order, exactly as IndexedDB holds them; and what the
// screen says — the bars above the text (the no-key banner, the translator's
// notice, the batch proposal and progress), the panel's session line
// (CardPanel's stats), each card's text in the panel, and the rail's
// Translate button when it is up. Some scenarios also record a state while a
// request is held.
//
// Pinned, so two runs are the same: Date.now (page.clock, fixed: newId's
// time part and every createdAt; one instant per page load, a minute after
// the previous load's, so ids made after a reload cannot repeat older ones),
// Math.random (a seeded generator installed before the app's scripts, as D
// does: newId's suffix), the browser's time zone (UTC) and locale (en-US),
// service workers (blocked), the viewport.
//
// Masked, each keeping its header's name so a header that disappears still
// shows: x-goog-api-key's and x-api-key's values, replaced by a placeholder
// once each is asserted to be its host's fake key, so the record itself can be
// asserted to hold no key; the SDK's four platform headers (x-stainless-os,
// -arch, -runtime, -runtime-version), exactly as Q masks them; the three
// headers Chromium fills from the machine (user-agent, sec-ch-ua,
// sec-ch-ua-platform: the OS and the browser build), which would differ on
// the owner's PC; and the
// preview server's origin in origin and referer (its port is the first free
// one). Nothing else: no id, no timestamp, no card field. (The plan allowed
// newId ids and timestamps to be masked if two runs differed; they did not.)
//
// Asserted on every run (a failure exits 1 even with --write): each model key
// is in its own header (x-goog-api-key, x-api-key) of every request to its own
// host and nowhere else; the sunnah.com key only in a request to sunnah.com;
// no key in any request's URL or body or another header (allHeaders), in any
// IndexedDB store, sessionStorage, a cookie, Cache Storage's names, the DOM,
// the page's URL, history.state, window.name, the console or page errors, or
// this record; in localStorage only as the value of its own entry; no request
// carries an Authorization header. A model request that arrives after its
// scenario's end check fails that scenario, not the next.
//
// Not covered, said here as the plan asks: Claude's error paths and retries
// in the browser (the Claude group translates twice, both succeeding; Q pins
// what AnthropicProvider sends and maps for every error); the on-device
// model's real translation (`runOffline` needs a downloaded model — the
// `offline` scenarios record only its failures: the model's download refused,
// which OfflineProvider maps itself, and the bundled English refused, a plain
// Error, the one route found to `translate`'s non-TranslationError mapping);
// `addGlossaryTerm` (a window.prompt); the portrait sheet (S and R cover how
// the reader opens it after a translation). And four things in the three
// updaters Phase 5 step 5i3 moved, which no scenario can show, so 5i3's reviewer checked them
// by reading: the offline branch's stats updater (`withOfflineRequest` in
// useTranslator.ts — both offline scenarios fail before it, and
// translateProse always loads the model); the streaming entry's removal in
// `finally` (`withoutStream` in translationSteps.ts — the streaming text
// renders only while a card is loading, and a fulfilled response arrives at
// once); `SessionStats.cacheWriteTokens` (declared with `SessionStats` and
// summed in `withCloudRequest`, both in useTranslator.ts, and read nowhere in
// src/ui); and the cost sum's accumulation in the cloud stats updater
// (`previous.costUsd +`, `withCloudRequest` in useTranslator.ts — every
// Claude session line comes from one translation after a fresh load, so a
// sum that dropped the previous total would show the same figure). They are
// named, not given by line, because the lines move (FOUND_ISSUES 154); they
// were lines 263-270, 356-360, 330 and 322-331 of useTranslator.ts when this
// check was written (Phase 5 step 5c).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const started = Date.now();
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RECORD_PATH = join(ROOT, 'docs/refactor/phase5/translate.json');
const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const ONLY = process.env.VERIFY_ONLY ?? '';
const outFlag = args.indexOf('--out');
const OUT = outFlag >= 0 ? resolve(args[outFlag + 1] ?? '') : null;
if (outFlag >= 0 && !args[outFlag + 1]) {
  console.log('--out needs a file name');
  process.exit(2);
}

// The same watchdog and limits as check R (Phase 5 plan, the amendment to
// Q2): every setup and teardown wait has a limit of its own, and a watchdog
// bounds everything else and names the step a stall was in. A stall is a
// failure, never a pass.
let currentStep = 'starting';
const step = (label) => { currentStep = label; };
const STALL_MS = 10 * 60_000;
const watchdog = setTimeout(() => {
  console.log(`\nFAIL — stalled for ${STALL_MS / 60_000} min at: ${currentStep}\n`);
  process.exit(2);
}, STALL_MS);
watchdog.unref();
/** A wait that had no limit of its own, given one, and named if it runs out. */
function within(ms, label, promise) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms: ${label}`)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const harnessFailures = [];
const harnessFail = (where, what) => harnessFailures.push(`${where}: ${what}`);

// ------------------------------------------------------------------ fixed inputs

const FIXED_NOW = Date.UTC(2026, 10, 17, 9, 0, 0);
const RANDOM_SEED = 0x5eed_7a11;
const VIEWPORT = { width: 960, height: 600 };
/**
 * The fake keys, each under services/secrets.ts' localStorage name. A model
 * key may appear in its own header of a request to its own host and nowhere
 * else; the sunnah.com key only in a request to sunnah.com (directly or
 * through the proxy's /sunnah/ route), never in a model request or a card.
 */
const KEYS = {
  gemini: { entry: 'shamela-reader.gemini-api-key', value: 'AIza-p-check-not-a-real-key', header: 'x-goog-api-key', host: 'generativelanguage.googleapis.com' },
  anthropic: { entry: 'shamela-reader.anthropic-api-key', value: 'sk-ant-p-check-not-a-real-key', header: 'x-api-key', host: 'api.anthropic.com' },
  sunnah: { entry: 'shamela-reader.sunnah-api-key', value: 'p-check-sunnah-not-a-real-key', header: null, host: null },
};
const FAKE_VALUES = Object.values(KEYS).map((key) => key.value);
const KEY_ENTRIES = new Set(Object.values(KEYS).map((key) => key.entry));
const KEY_HEADERS = new Map([[KEYS.gemini.header, KEYS.gemini], [KEYS.anthropic.header, KEYS.anthropic]]);
const isSunnahUrl = (url) => /^https:\/\/api\.sunnah\.com\//.test(url) || /\/sunnah\//.test(new URL(url).pathname);
const KEY_MASK = '(the fake key: asserted here, and nowhere else)';
const MACHINE_MASK = '(the machine and browser build, masked)';
const MACHINE_HEADERS = new Set(['user-agent', 'sec-ch-ua', 'sec-ch-ua-platform']);
// The SDK's platform headers, masked exactly as check Q masks them
// (scripts/verify-requests.ts, MASKED_HEADERS and MASK).
const PLATFORM_MASK = '(platform, masked)';
const PLATFORM_HEADERS = new Set(['x-stainless-os', 'x-stainless-arch', 'x-stainless-runtime', 'x-stainless-runtime-version']);
const ORIGIN_MASK = '(the preview server)';
const MODEL_HOSTS = new Set([KEYS.gemini.host, KEYS.anthropic.host]);
/** Copied from src/translation/models.ts (an .mjs cannot import TypeScript), never written by hand. */
const CLAUDE_MODEL = /export const CLAUDE_SONNET_5_6 = '([^']+)';/.exec(
  readFileSync(join(ROOT, 'src/translation/models.ts'), 'utf8'),
)[1];
/** The Explain group's profile model: a Claude model Explain must not follow. */
const HAIKU_MODEL = /export const CLAUDE_HAIKU_5_5 = '([^']+)';/.exec(
  readFileSync(join(ROOT, 'src/translation/models.ts'), 'utf8'),
)[1];
const DB_VERSION = Number(/export const DB_VERSION = (\d+);/.exec(
  readFileSync(join(ROOT, 'src/platform/storage/idbSchema.ts'), 'utf8'),
)[1]);

const BOOK = 'shamela-616161';
const PER_PAGE = 4;
/** A verse of the committed muṣḥaf by «sūrah:āyah», or null. */
const mushafVerse = (() => {
  const { counts, ayat } = JSON.parse(readFileSync(join(ROOT, 'public/quran/uthmani.json'), 'utf8'));
  return (key) => {
    const [surah, ayah] = key.split(':').map(Number);
    if (!(surah >= 1 && surah <= counts.length && ayah >= 1 && ayah <= counts[surah - 1])) return null;
    return ayat[counts.slice(0, surah - 1).reduce((sum, count) => sum + count, 0) + ayah - 1];
  };
})();
/** Ibrāhīm 2 from the committed muṣḥaf: U's verse (its sheet has tabs to show). */
const VERSE = (() => {
  const { counts, ayat } = JSON.parse(readFileSync(join(ROOT, 'public/quran/uthmani.json'), 'utf8'));
  return ayat[counts.slice(0, 13).reduce((sum, count) => sum + count, 0) + 1];
})();
const HADITH_QUOTE = '«هذا متن حديث تجريبي لفحص الترجمة، وليس من كتاب حقيقي»';
/** Synthetic, written for this check: the repository is public. */
const TEXTS = [
  'الفقرة الأولى: هذا نص تجريبي لفحص الترجمة، وليس من كتاب حقيقي.',
  VERSE,
  'الفقرة الثالثة: وفيه بيان لما سبق من القول، وليس من كتاب حقيقي.',
  'الفقرة الرابعة: نص آخر للتجربة يرد عليه خطأ مصطنع من الخادم.',
  `عن أبي هريرة رضي الله عنه قال: ${HADITH_QUOTE}.`,
  'شرح تجريبي أول: هذا شرح لفحص الترجمة، وليس من كتاب حقيقي.',
  'شرح تجريبي ثان: وفيه بيان لما سبق، وليس من كتاب حقيقي.',
  'هذا متن ثان تجريبي، وليس من كتاب حقيقي.',
  'الفقرة التاسعة: نص للتجربة يرفضه الخادم لأن المفتاح لا يصلح.',
  'الفقرة العاشرة: نص للتجربة يقطع جوابه قبل تمامه.',
  'الفقرة الحادية عشرة: نص للتجربة لا يصل طلبه إلى الخادم.',
  'الفقرة الثانية عشرة: آخر نص في هذا الكتاب التجريبي.',
];
const TYPES = ['body', 'body', 'body', 'body', 'hadith_matn', 'sharh', 'sharh', 'hadith_matn', 'body', 'body', 'body', 'body'];
const HADITH_NUMBERS = { 4: '1', 7: '2' };
const blockId = (index) => `${BOOK}:p${Math.floor(index / PER_PAGE) + 1}:${index}`;

// The sharḥ groups (step 4b of docs/plans/hadith-text-matching.md): the same
// book, titled and categorised as a sharḥ of Bukhārī, with a synthetic
// hadith-json collection under the slug `bukhari` beside it. Every matn is
// written for this check — invented sentences, not ḥadīth — and so is the
// English. No index is seeded: the first translation builds it from the rows
// (the self-heal path a tablet with an older import takes).
const SHARH_TITLE = 'شرح تجريبي على صحيح البخاري';
const SHARH_CATEGORY = 'شروح الحديث';
const SYNTHETIC_MATN = 'كان الرجل التجريبي يمشي في السوق الكبير فيلقى أصحابه ويسلم عليهم ثم يعود إلى بيته قبل المغرب بقليل';
const SYNTHETIC_SHARED = 'من حفظ هذه الكلمات التجريبية في صدره وعمل بها في يومه وليلته';
const SYNTHETIC_COLLECTION = [
  'هذه جملة تجريبية أولى لا علاقة لها بما بعدها في هذا الملف المصنوع للفحص',
  SYNTHETIC_MATN,
  `قال الراوي التجريبي الأول إن ${SYNTHETIC_SHARED} فقد أصاب خيرا كثيرا في دنياه وآخرته عند الناس`,
  'وهذه جملة أخرى للتجربة تتحدث عن الماء والزرع والمطر في أرض بعيدة عن المدينة',
  `وفي خبر آخر مختلف عن الأول تماما ${SYNTHETIC_SHARED} كان له نور يوم يلقى ربه بين الخلائق`,
  'وآخر جملة في هذه المجموعة التجريبية عن السفر والطريق والرفقة الصالحة في الليل',
  // The book's own matn (block 5's quotation), so a tap on it finds this
  // entry by text (step T1).
  HADITH_QUOTE.replace(/[«»]/g, ''),
];
// Short quotations (docs/plans/hadith-short-quote.md, step 3), taken from the
// entries above so the rows, and every earlier scenario, stay as they were:
// three words only the fourth entry has, and three both shared-wording entries
// have.
const SHORT_QUOTE = 'الماء والزرع والمطر';
const SHORT_SHARED = 'الكلمات التجريبية في';
// FOUND_ISSUES 115: the first nine of the second entry's eighteen words, a
// quotation long enough for the text search and half of that entry's matn.
const SYNTHETIC_PART = SYNTHETIC_MATN.split(' ').slice(0, 9).join(' ');
// The note under part of a ḥadīth of a collection whose numbers are not
// citable, as retrieval/enrich.ts words it (`hadithPartNote`).
const PART_OF_BUKHARI = 'Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of the whole ḥadīth is not shown under part of it.';
// FOUND_ISSUES 128: what "Show the full ḥadīth" shows under that part. The
// heading names the ḥadīth as the part note does (no number: the dataset's
// position in Bukhārī is not citable), the sentence is enrich.ts's
// WHOLE_HADITH_FOUND_IN, and the English is the second invented entry's,
// narrator line and text, as `composeEnglish` joins them.
const WHOLE_HADITH_HEADING = 'The whole of a ḥadīth of Ṣaḥīḥ al-Bukhārī';
const WHOLE_HADITH_SENTENCE = 'This is the ḥadīth the quoted words were found in, in its published English. It is not a translation of the quoted words alone.';
const WHOLE_HADITH_ENGLISH = 'Narrated (synthetic): Synthetic English 2, written for check P; not a ḥadīth.';
const HADITH_JSON_CHIP = 'sunnah.com (via hadith-json)';
// FOUND_ISSUES 125: a part the search cannot stand behind. The shared wording
// and the two words after it in the third entry: the third holds all
// fourteen, the fifth twelve, within two words, so the part offers both.
// The texts are retrieval/hadithChoices.ts's and enrich.ts's, word for word.
const CHOICES_QUOTE = `${SYNTHETIC_SHARED} فقد أصاب`;
const UNCERTAIN_NOTE = 'Part of a ḥadīth the search could not identify with confidence; the closest is a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of a whole ḥadīth is not shown under part of it.';
const CHOICES_PROMPT = 'The search could not tell which ḥadīth these words are from. Pick one to read its published English.';
const PICKED_HEADING = 'The whole of a ḥadīth of Ṣaḥīḥ al-Bukhārī: your choice';
const PICKED_SENTENCE = 'Picked by hand from the candidates the search found; the search did not identify it. This is that ḥadīth’s published English, not a translation of the quoted words alone.';
const CHOICE_ENGLISH = (n) => `Narrated (synthetic): Synthetic English ${n}, written for check P; not a ḥadīth.`;
// Step 4: a matn written for this check that no entry above holds.
const UNMATCHED_MATN = 'جملة تجريبية مخترعة لا توجد في المجموعة أبدا ولا يشبهها شيء من نصوصها المصنوعة';
const SHARH_RESOURCE_ID = 'qul-p-bukhari';
function sharhRows(english = {}) {
  const at = FIXED_NOW - 86_400_000;
  const id = SHARH_RESOURCE_ID;
  return {
    qulResources: [{
      id, kind: 'hadith-json', name: 'Synthetic Bukhārī (check P)', fileName: 'bukhari.json', byteSize: 4096,
      entryCount: SYNTHETIC_COLLECTION.length, format: 'json', importedAt: at, collection: 'bukhari',
    }],
    qulEntries: SYNTHETIC_COLLECTION.map((arabic, i) => ({
      id: `${id}|bukhari:${i + 1}`, resourceId: id, key: `bukhari:${i + 1}`,
      value: {
        t: 'hadith-json', number: i + 1, idInBook: i + 1, chapterId: 0, chapterEnglish: '',
        narrator: 'Narrated (synthetic):', text: english[i + 1] ?? `Synthetic English ${i + 1}, written for check P; not a ḥadīth.`, arabic,
      },
    })),
  };
}

function bookRows({ profiles = [], settings = {}, sharh = false, english = {} } = {}) {
  const at = FIXED_NOW - 86_400_000;
  const pages = Math.ceil(TEXTS.length / PER_PAGE);
  const hadithAt = TEXTS[4].indexOf(HADITH_QUOTE);
  const entity = (key, type, index, start, end, extra) => ({
    id: `entity-${key}`, bookId: BOOK, startBlockId: blockId(index), startOffset: start,
    endBlockId: blockId(index), endOffset: end, type, matchQuality: 'exact', detectedAt: at, ...extra,
  });
  return {
    rows: {
      books: [{
        id: BOOK, shamelaId: 616161, title: sharh ? SHARH_TITLE : 'كتاب فحص الترجمة', author: 'مؤلف تجريبي', publisher: '', edition: '',
        volumeCount: 1, category: sharh ? SHARH_CATEGORY : '', structureProfile: 'generic', importedAt: at, importStatus: 'complete',
        totalPages: pages, fetchedPages: pages, volumeStarts: [1], hadithCollection: null, role: 'reading',
        nameIndexSize: 0,
        // With the synthetic Bukhārī seeded, the stamp of the collections the
        // book was detected against, as regenerateEntities writes it
        // (`hadithIndexStamp`, step 3c): without it ensureEntities reads the
        // seeded entities as stale and replaces them, as it would with
        // nameIndexSize missing.
        ...(sharh ? { hadithIndexStamp: `${SHARH_RESOURCE_ID}@${at}` } : {}),
      }],
      pages: Array.from({ length: pages }, (_, i) => ({
        id: `${BOOK}:p${i + 1}`, bookId: BOOK, pageIndex: i + 1, volume: 1, printPage: i + 1, rawHtml: '', fetchedAt: at,
      })),
      tocNodes: [{ id: `${BOOK}:toc0`, bookId: BOOK, parentId: null, title: 'الباب الأول', pageIndex: 1, order: 0, depth: 0 }],
      blocks: TEXTS.map((text, i) => ({
        id: blockId(i), bookId: BOOK, pageId: `${BOOK}:p${Math.floor(i / PER_PAGE) + 1}`, order: i, type: TYPES[i],
        text, normalized: text, contentHash: `h${i}`, hadithNumber: HADITH_NUMBERS[i] ?? null, tocNodeId: null,
        spans: [], anchor: null,
      })),
      entities: [
        entity('quran', 'quran', 1, 0, VERSE.length, { reference: '14:2', label: 'إبراهيم 2', textUthmani: VERSE }),
        // In a sharḥ of a non-citable collection the matn's reference is
        // book-scoped (detectEntities' `<bookId>#n`), its number the book's own.
        entity('hadith', 'hadith', 4, hadithAt, hadithAt + HADITH_QUOTE.length, {
          reference: sharh ? `${BOOK}#1` : 'riyadussalihin:1',
        }),
      ],
      profiles,
      ...(sharh ? sharhRows(english) : {}),
    },
    // panelScope 'all' so the panel shows every card in book order, whatever
    // is scrolled into view: the record must not depend on where the page sits.
    settings: { panelScope: 'all', ...settings },
  };
}

// ------------------------------------------------------------------ canned responses

/** Q's Gemini stream: one `data:` line per chunk, the usage cumulative. */
function geminiStream(chunks) {
  const body = chunks
    .map((chunk) => {
      const candidate = { content: { parts: chunk.text === undefined ? [] : [{ text: chunk.text }], role: 'model' } };
      if (chunk.finishReason) candidate.finishReason = chunk.finishReason;
      const payload = { candidates: [candidate] };
      if (chunk.usage) {
        payload.usageMetadata = {
          promptTokenCount: chunk.usage.prompt,
          candidatesTokenCount: chunk.usage.candidates,
          ...(chunk.usage.cached !== undefined ? { cachedContentTokenCount: chunk.usage.cached } : {}),
          totalTokenCount: chunk.usage.prompt + chunk.usage.candidates,
        };
      }
      return `data: ${JSON.stringify(payload)}\r\n\r\n`;
    })
    .join('');
  return { status: 200, headers: { 'content-type': 'text/event-stream' }, body };
}
/** A complete answer: the segments' JSON in two chunks, then STOP. */
function answer(segments, { prompt = 640, candidates = 120, cached } = {}) {
  const text = JSON.stringify(segments);
  const cut = Math.floor(text.length / 2);
  return geminiStream([
    { text: text.slice(0, cut), usage: { prompt, candidates: Math.floor(candidates / 2) } },
    { text: text.slice(cut), finishReason: 'STOP', usage: { prompt, candidates, ...(cached !== undefined ? { cached } : {}) } },
  ]);
}
function geminiError(status, message, apiStatus) {
  return {
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ error: { code: status, message, status: apiStatus } }),
  };
}
const prose = (arabic, english) => ({ type: 'prose', arabic, english });

// Q's Anthropic Messages stream, copied (scripts/verify-requests.ts:
// startBlock, anthropicStream, pieces), the message ids p-prefixed.
let messageCounter = 0;
const messageId = () => `msg_p${String(++messageCounter).padStart(3, '0')}`;
function pieces(text, size) {
  const out = [];
  for (let at = 0; at < text.length; at += size) out.push(text.slice(at, at + size));
  return out;
}
function startBlock(block) {
  switch (block.type) {
    case 'text':
      return { type: 'text', text: '', citations: null };
    case 'tool_use':
    case 'server_tool_use':
      return { type: block.type, id: block.id, name: block.name, input: {} };
    case 'web_search_tool_result':
      return block.block ?? {};
    case 'thinking':
      return { type: 'thinking', thinking: '', signature: '' };
  }
  throw new Error(`startBlock: ${block.type}`);
}
function anthropicStream({ model, blocks, stop, usage }) {
  const events = [{
    type: 'message_start',
    message: {
      id: messageId(), type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null,
      usage: { input_tokens: usage.input, output_tokens: 1, cache_read_input_tokens: usage.cacheRead, cache_creation_input_tokens: usage.cacheWrite },
    },
  }];
  blocks.forEach((block, index) => {
    events.push({ type: 'content_block_start', index, content_block: startBlock(block) });
    for (const delta of block.deltas ?? []) {
      events.push({
        type: 'content_block_delta',
        index,
        delta: block.type === 'text'
          ? { type: 'text_delta', text: delta }
          // A thinking block's deltas are its signature: its text is empty
          // when the request sets no thinking.display, as Q's are.
          : block.type === 'thinking'
            ? { type: 'signature_delta', signature: delta }
            : { type: 'input_json_delta', partial_json: delta },
      });
    }
    events.push({ type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output } });
  events.push({ type: 'message_stop' });
  return {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'request-id': 'req_p_stream' },
    body: events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
  };
}
/** The structure pass's answer: emit_translation's input, streamed as input_json deltas. */
const emitTool = (segments, usage) => anthropicStream({
  model: CLAUDE_MODEL,
  blocks: [{ type: 'tool_use', id: 'toolu_p_emit', name: 'emit_translation', deltas: pieces(JSON.stringify({ segments }), 40) }],
  stop: 'tool_use',
  usage,
});
/** One research turn with a search call and its result (Q's researchTurn). */
const researchTurn = (usage) => anthropicStream({
  model: CLAUDE_MODEL,
  blocks: [
    { type: 'text', deltas: ['Research: ', 'the passage is a test sentence.'] },
    { type: 'server_tool_use', id: 'srvtoolu_p1', name: 'web_search', deltas: ['{"query":', '"test"}'] },
    {
      type: 'web_search_tool_result',
      block: {
        type: 'web_search_tool_result',
        tool_use_id: 'srvtoolu_p1',
        content: [{ type: 'web_search_result', url: 'https://example.org/p', title: 'Example', encrypted_content: 'ep', page_age: null }],
      },
    },
  ],
  stop: 'end_turn',
  usage,
});
const DROP = 'drop the connection';

// ------------------------------------------------------------------ the browser

/** A seeded generator in place of Math.random, before any app script (D's mulberry32). */
function installRandom(seed) {
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every store's rows, by raw IndexedDB (never through the storage code under check). */
async function dumpDatabase(page, only = null) {
  return within(30_000, 'reading IndexedDB', page.evaluate(async (only) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
      request.onblocked = () => fail(new Error('reading the database was blocked'));
    });
    try {
      const out = {};
      for (const name of only ?? Array.from(db.objectStoreNames)) {
        out[name] = await new Promise((ok, fail) => {
          const request = db.transaction(name).objectStore(name).getAll();
          request.onsuccess = () => ok(request.result);
          request.onerror = () => fail(request.error);
        });
      }
      return out;
    } finally {
      db.close();
    }
  }, only));
}
async function writeRows(page, rows) {
  await within(30_000, 'writing rows', page.evaluate(async (rows) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
      request.onblocked = () => fail(new Error('writing: opening the database was blocked'));
    });
    try {
      for (const [store, list] of Object.entries(rows)) {
        if (list.length === 0) continue;
        await new Promise((ok, fail) => {
          const tx = db.transaction(store, 'readwrite');
          for (const row of list) tx.objectStore(store).put(row);
          tx.oncomplete = ok;
          tx.onerror = () => fail(tx.error);
          tx.onabort = () => fail(tx.error ?? new Error(`the ${store} transaction was aborted`));
        });
      }
    } finally {
      db.close();
    }
  }, rows));
}
async function patchSettings(page, patch) {
  await within(30_000, 'patching settings', page.evaluate(async (patch) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      await new Promise((ok, fail) => {
        const tx = db.transaction('settings', 'readwrite');
        const store = tx.objectStore('settings');
        const request = store.get('app');
        request.onsuccess = () => store.put({ ...(request.result ?? {}), ...patch, key: 'app' });
        tx.oncomplete = ok;
        tx.onerror = () => fail(tx.error);
      });
    } finally {
      db.close();
    }
  }, patch));
}

const cardsOf = async (page) => {
  const { cards } = await dumpDatabase(page, ['cards']);
  return cards.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
};
async function untilCards(page, label, predicate) {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const cards = await cardsOf(page);
    if (predicate(cards)) return cards;
    if (Date.now() > deadline) throw new Error(`timed out waiting for the cards: ${label}`);
    await sleep(100);
  }
}

/**
 * A measured height at Chromium's layout precision, 1/64 px. A box's height
 * is read from its top and bottom, each a float, and a 44 px toggle came out
 * 43.99993896484375 px when the header's Study / Reading switch moved the card
 * panel to another fractional place (lecture mode, step 5): below the layout
 * unit, so not a toggle shorter than 44 px. One really 0.02 px short still
 * reads under 44 here.
 */
const layoutPx = (px) => Math.round(px * 64) / 64;
/** Reading mode's quick rows, in id order, as IndexedDB holds them. */
const quickRowsOf = async (page) => {
  const { quickTranslations } = await dumpDatabase(page, ['quickTranslations']);
  return quickTranslations.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
};
/** Each open quick translation under its paragraph: the block and what it says. */
async function inlineOf(page) {
  return within(15_000, 'reading the quick translations', page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-quick-translation]')).map((element) => ({
      block: element.getAttribute('data-quick-translation'),
      text: element.innerText.trim(),
    }))));
}
async function untilQuick(page, label, predicate) {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const rows = await quickRowsOf(page);
    if (predicate(rows)) return rows;
    if (Date.now() > deadline) throw new Error(`timed out waiting for the quick rows: ${label}`);
    await sleep(100);
  }
}
/**
 * A tap on a paragraph, as a finger would make it, at a point of the
 * paragraph's own box that is not on a verse or ḥadīth (a tap there opens its
 * sheet instead). Then the tap's wait (READING_TAP_DELAY_MS, 300 ms) and a
 * little more, so a request it starts has arrived and a toggle has rendered.
 */
async function tapParagraph(page, index) {
  const element = page.locator(`[data-block-id="${blockId(index)}"]`);
  await centre(page, element);
  const point = await within(15_000, 'finding a point off the entities', element.evaluate((paragraph) => {
    const box = paragraph.getBoundingClientRect();
    for (let y = box.top + 4; y < box.bottom - 2; y += 6) {
      for (let x = box.left + 4; x < box.right - 2; x += 10) {
        const hit = document.elementFromPoint(x, y);
        if (hit === paragraph || (paragraph.contains(hit) && !hit.closest('[data-entity-id]'))) return { x, y };
      }
    }
    return null;
  }));
  if (!point) throw new Error(`no point of block ${index} is off its entities`);
  await page.touchscreen.tap(point.x, point.y);
  await sleep(600);
}

/** What the screen says: the bars above the text, the panel, the session line, the rail. */
async function screen(page) {
  return within(15_000, 'reading the screen', page.evaluate(() => {
    const header = document.querySelector('header');
    const root = header?.parentElement;
    const bars = [];
    for (const child of root?.children ?? []) {
      if (child === header) continue;
      // The columns (text, panel), the bottom sheet, and the floating parts.
      if (child.querySelector('[data-block-id]')) continue;
      if (child.matches('[role="toolbar"], [role="dialog"], [role="menu"]')) continue;
      if (child.querySelector('[role="toolbar"], [role="dialog"], [role="menu"]')) continue;
      const text = child.innerText.trim();
      if (text) bars.push(text);
    }
    const panel = Array.from(document.querySelectorAll('[data-card-id]')).map((element) => ({
      id: element.getAttribute('data-card-id'),
      text: element.innerText.trim(),
    }));
    const sessionLabel = Array.from(document.querySelectorAll('span')).find((span) => span.textContent === 'This session');
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Actions for the selected text"]');
    const translate = toolbar && toolbar.style.visibility === 'visible'
      ? Array.from(toolbar.querySelectorAll('button')).find((button) => /^Translat/.test(button.getAttribute('aria-label') ?? ''))
      : null;
    return {
      bars,
      session: sessionLabel ? sessionLabel.parentElement.parentElement.innerText.trim() : null,
      panel,
      rail: translate ? { label: translate.getAttribute('aria-label'), disabled: translate.disabled } : null,
    };
  }));
}
/** The screen once it has stopped changing (cards animate in and out). */
async function settledScreen(page) {
  let last = JSON.stringify(await screen(page));
  const deadline = Date.now() + 15_000;
  for (;;) {
    await sleep(400);
    const now = await screen(page);
    const text = JSON.stringify(now);
    if (text === last) return now;
    if (Date.now() > deadline) throw new Error('the screen did not settle within 15 s');
    last = text;
  }
}

/** Select [from, to) across blocks, as the native handles would (check S's way). */
async function select(page, [fromIndex, fromOffset], [toIndex, toOffset]) {
  await within(15_000, 'selecting', page.evaluate(({ from, fromOffset, to, toOffset }) => {
    const position = (id, offset) => {
      const element = document.querySelector(`[data-block-id="${id}"]`);
      if (!element) throw new Error(`block ${id} is not mounted`);
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let seen = 0;
      while (walker.nextNode()) {
        const length = walker.currentNode.textContent.length;
        if (seen + length >= offset) return [walker.currentNode, offset - seen];
        seen += length;
      }
      throw new Error(`offset ${offset} is past the end of ${id}`);
    };
    const [startNode, startOffset] = position(from, fromOffset);
    const [endNode, endOffset] = position(to, toOffset);
    window.getSelection().setBaseAndExtent(startNode, startOffset, endNode, endOffset);
  }, { from: blockId(fromIndex), fromOffset, to: blockId(toIndex), toOffset }));
  await within(10_000, 'the rail appearing', page.waitForFunction(() =>
    document.querySelector('[role="toolbar"][aria-label="Actions for the selected text"]')?.style.visibility === 'visible'));
}
const wholeBlock = (index) => [[index, 0], [index, TEXTS[index].length]];
const railTranslate = (page) =>
  page.getByRole('toolbar', { name: 'Actions for the selected text' }).getByRole('button', { name: 'Translate', exact: true });

async function centre(page, target) {
  await target.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await sleep(400);
  await target.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await sleep(300);
}

/**
 * One group of scenarios in a fresh context: the app booted, the book seeded,
 * the key written (or not), the book opened. The model host's requests are
 * held in `pending` until a scenario answers them.
 */
async function group(browser, base, name, { keys = ['gemini'], profile = null, settings = {}, sharh = false, quranCom = false, english = {}, local = [], quick = false } = {}, run) {
  // VERIFY_ONLY=<text> runs just the groups whose name contains it, for
  // trying one group while working on it. Such a run compares nothing and
  // writes nothing (see the end of this file), so it cannot pass the gate.
  if (ONLY && !name.includes(ONLY)) return null;
  console.log(`\n=== ${name} ===`);
  step(`${name}: opening a context`);
  const context = await within(60_000, `${name}: opening a context`, browser.newContext({
    viewport: VIEWPORT, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
    locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block',
  }));
  const origin = new URL(base).origin;
  const allRequests = [];
  const pending = [];
  let received = 0;
  const logs = [];
  context.on('request', (request) => allRequests.push(request));
  const network = { refuseBundledEnglish: false };
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (/^\/(shamela|sunnah|quran-api|dorar)(\/|$)/.test(url.pathname)) return route.abort();
      if (network.refuseBundledEnglish && url.pathname.endsWith('/quran/english.json')) {
        return route.fulfill({ status: 404, body: 'Not found' });
      }
      return route.continue();
    }
    // quran.com, answered from the committed muṣḥaf, for the group that
    // checks which verse a verse segment is given (FOUND_ISSUES 119); every
    // other group's retrieval fails, as before.
    if (quranCom && url.hostname === 'api.quran.com') {
      const key = /verses\/by_key\/(\d+:\d+)/.exec(url.pathname)?.[1];
      const text = key ? mushafVerse(key) : null;
      return text
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ verse: { text_uthmani: text, translations: [{ text: `P-check English of ${key}` }] } }) })
        : route.fulfill({ status: 404, body: '' });
    }
    if (MODEL_HOSTS.has(url.hostname)) {
      received++;
      // Tagged with the scenario it arrived in, so a late request fails there
      // rather than being taken by the next scenario as its own.
      pending.push({ route, scenario: activeScenario });
      return undefined; // held until a scenario answers it
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => { logs.push(`pageerror: ${error.message}`); console.log(`  pageerror: ${error.message}`); });
  page.on('console', (message) => logs.push(`${message.type()}: ${message.text()}`));
  // Each page load gets its own fixed instant, a minute after the last. With
  // one instant for every load, newId gave the same ids again after a reload
  // (its counter restarts with the page and Math.random's seed is installed
  // afresh), and a card written after the reload overwrote an older one —
  // found while building this check. On the tablet the clock moves on.
  let loads = 0;
  const nextLoad = () => page.clock.setFixedTime(FIXED_NOW + 60_000 * loads++);
  await nextLoad();
  await page.addInitScript(installRandom, RANDOM_SEED);

  const entries = [];
  let consumed = 0;
  let activeScenario = '(setup)';
  /** The next held request, described; answered with `respond(canned)`. */
  const nextRequest = async (label) => {
    const deadline = Date.now() + 20_000;
    while (pending.length === 0) {
      if (Date.now() > deadline) throw new Error(`no model request arrived: ${label}`);
      await sleep(50);
    }
    consumed++;
    const { route, scenario: arrivedIn } = pending.shift();
    if (arrivedIn !== activeScenario) harnessFail(`${name}: ${arrivedIn}`, `a model request that arrived here (unexpected, or after the end check) was taken by ${activeScenario}`);
    const described = await describeRequest(route.request(), `${name}: ${label}`);
    return {
      described,
      respond: (canned) => (canned === DROP
        ? route.abort('failed')
        : route.fulfill({ status: canned.status, headers: canned.headers, body: canned.body })),
    };
  };
  /** Wait a little and check that no request came that was not asked for. */
  const noRequest = async (label) => {
    await sleep(800);
    if (pending.length > 0) harnessFail(`${name}: ${label}`, `${pending.length} unexpected model request(s)`);

  };
  const scenario = async (id, through, body) => {
    step(`${name}: ${id}`);
    activeScenario = id;
    console.log(`  -- ${id}`);
    const entry = { id, through, requests: [], states: [] };
    const ctx = {
      page,
      request: async (label) => {
        const held = await nextRequest(`${id}: ${label}`);
        entry.requests.push(held.described);
        return held;
      },
      state: async (at) => { entry.states.push({ at, ...(await settledScreen(page)) }); },
      inline: (at, shown) => { (entry.inlineStates ??= []).push({ at, shown }); },
      noRequest: (label) => noRequest(`${id}: ${label}`),
    };
    try {
      await body(ctx);
      await noRequest(`${id}: at its end`);
      entry.cards = await cardsOf(page);
      // Reading mode's groups only, so every other group's record is as it was.
      if (quick) entry.quick = await quickRowsOf(page);
      entry.screen = await settledScreen(page);
      if (quick) entry.inline = await inlineOf(page);
    } catch (error) {
      harnessFail(`${name}: ${id}`, `did not run to its end: ${String(error?.message ?? error).split('\n')[0]}`);
      entry.error = 'did not run to its end';
    }
    entries.push(entry);
    activeScenario = `(after ${id})`;
  };

  let defaultProfile = null;
  try {
    step(`${name}: loading the app`);
    await page.goto(base);
    await within(30_000, `${name}: writing localStorage`, page.evaluate((entries) => {
      localStorage.setItem('shamela-reader.onboarded', '1');
      localStorage.setItem('shamela-reader.catalogOffered', '1');
      for (const [entry, value] of entries) localStorage.setItem(entry, value);
    }, [...keys.map((id) => [KEYS[id].entry, KEYS[id].value]), ...local]));
    // The first boot creates the database and seeds the bundled QUL
    // resources; both are waited for (as in U), so the reload below never cuts
    // a first-boot write short.
    step(`${name}: waiting for the first boot`);
    const deadline = Date.now() + 30_000;
    for (;;) {
      const done = await within(15_000, 'polling the first boot', page.evaluate(async (version) => {
        const known = await indexedDB.databases();
        if (!known.some((db) => db.name === 'shamela-reader' && db.version === version)) return false;
        const db = await new Promise((ok, fail) => {
          const request = indexedDB.open('shamela-reader');
          request.onsuccess = () => ok(request.result);
          request.onerror = () => fail(request.error);
        });
        try {
          const row = await new Promise((ok, fail) => {
            const request = db.transaction('qulResources').objectStore('qulResources').get('qul-seed-matching-ayah');
            request.onsuccess = () => ok(request.result);
            request.onerror = () => fail(request.error);
          });
          const profiles = await new Promise((ok, fail) => {
            const request = db.transaction('profiles').objectStore('profiles').getAll();
            request.onsuccess = () => ok(request.result);
            request.onerror = () => fail(request.error);
          });
          return row !== undefined && profiles.length > 0;
        } finally {
          db.close();
        }
      }, DB_VERSION));
      if (done) break;
      if (Date.now() > deadline) throw new Error('the first boot did not finish within 30 s');
      await sleep(200);
    }
    step(`${name}: seeding`);
    ({ profiles: [defaultProfile] } = await dumpDatabase(page, ['profiles']));
    const profiles = profile ? [{ ...defaultProfile, ...profile }] : [];
    const seed = bookRows({ profiles, settings: { ...(profile ? { activeProfileId: profile.id } : {}), ...settings }, sharh, english });
    await writeRows(page, seed.rows);
    await patchSettings(page, seed.settings);
    step(`${name}: opening the book`);
    await page.goto(`${base}#/read/${encodeURIComponent(BOOK)}`);
    await nextLoad();
    await page.reload();
    await within(30_000, `${name}: the book's blocks`, page.locator(`[data-block-id="${blockId(0)}"]`).waitFor());
    await within(30_000, `${name}: the entities`, page.locator('[data-entity-id="entity-hadith"]').waitFor());
    await sleep(500);
    await run(scenario, { page, context, nextLoad, network, defaultProfile });
  } catch (error) {
    harnessFail(name, `the group did not run to its end: ${String(error?.message ?? error).split('\n')[0]}`);
  }

  // ---- where the key may be, and where it must not -------------------------
  step(`${name}: the key assertions`);
  try {
    if (received !== consumed) harnessFail(name, `${received - consumed} model request(s) never answered by a scenario`);
    const present = keys.map((id) => KEYS[id]);
    for (const request of allRequests) {
      const url = request.url();
      const host = new URL(url).hostname;
      // allHeaders, not headers: it includes what Chromium adds itself.
      const headers = await within(15_000, 'reading a request\'s headers', request.allHeaders());
      const body = request.postData() ?? '';
      if ('authorization' in headers) harnessFail(name, `an Authorization header (${url})`);
      for (const key of Object.values(KEYS)) {
        if (url.includes(key.value)) harnessFail(name, `a key is in a URL: ${url}`);
        if (body.includes(key.value)) harnessFail(name, `a key is in a request body (${url})`);
        for (const [header, value] of Object.entries(headers)) {
          if (!value.includes(key.value)) continue;
          const own = key.header ? header === key.header && host === key.host : isSunnahUrl(url);
          if (!own) harnessFail(name, `a key is in the ${header} header (${url})`);
        }
      }
      for (const key of present) {
        if (key.host === host && headers[key.header] !== key.value) harnessFail(name, `a request to ${host} without its fake key in ${key.header}`);
      }
    }
    const database = JSON.stringify(await dumpDatabase(page));
    const elsewhere = await within(15_000, 'reading the other stores', page.evaluate(async (entries) => {
      const local = {};
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i);
        if (!entries.includes(name)) local[name] = localStorage.getItem(name);
      }
      const session = {};
      for (let i = 0; i < sessionStorage.length; i++) session[sessionStorage.key(i)] = sessionStorage.getItem(sessionStorage.key(i));
      const cacheNames = 'caches' in window ? await caches.keys() : [];
      return {
        local, session, cookie: document.cookie, cacheNames, dom: document.documentElement.outerHTML,
        url: location.href, historyState: history.state ?? null, windowName: window.name,
      };
    }, [...KEY_ENTRIES]));
    const ownEntries = await within(15_000, 'reading the key entries', page.evaluate((entries) =>
      entries.map((entry) => [entry, localStorage.getItem(entry)]), [...KEY_ENTRIES]));
    for (const key of Object.values(KEYS)) {
      if (database.includes(key.value)) harnessFail(name, `a key is in IndexedDB (${key.entry})`);
      for (const [where, text] of Object.entries(elsewhere)) {
        if (JSON.stringify(text).includes(key.value)) harnessFail(name, `a key (${key.entry}) is in ${where === 'local' ? 'another localStorage entry' : where}`);
      }
      for (const [entry, value] of ownEntries) {
        if (entry !== key.entry && (value ?? '').includes(key.value)) harnessFail(name, `${key.entry}'s key is under ${entry}`);
      }
      if (logs.some((line) => line.includes(key.value))) harnessFail(name, `a key (${key.entry}) is in the page's console or errors`);
    }
  } catch (error) {
    harnessFail(name, `the key assertions did not run: ${String(error?.message ?? error).split('\n')[0]}`);
  }
  step(`${name}: closing the context`);
  await within(60_000, `${name}: closing the context`, context.close());
  return { id: name, scenarios: entries };
}

/** Method, URL, headers (the key's value masked once asserted) and body of one model request. */
async function describeRequest(request, where) {
  const headers = await within(15_000, 'reading a request\'s headers', request.allHeaders());
  const host = new URL(request.url()).hostname;
  const out = {};
  for (const name of Object.keys(headers).sort()) {
    if (KEY_HEADERS.has(name)) {
      const key = KEY_HEADERS.get(name);
      if (host !== key.host || headers[name] !== key.value) harnessFail(where, `${name} is not ${host}'s fake key`);
      out[name] = KEY_MASK;
    } else if (PLATFORM_HEADERS.has(name)) {
      out[name] = PLATFORM_MASK;
    } else if (MACHINE_HEADERS.has(name)) {
      out[name] = MACHINE_MASK;
    } else if (name === 'origin' || name === 'referer') {
      out[name] = headers[name].replace(appOrigin, ORIGIN_MASK);
    } else {
      out[name] = headers[name];
    }
  }
  const raw = request.postData() ?? '';
  let body = raw;
  try {
    const parsed = JSON.parse(raw);
    if (JSON.stringify(parsed) === raw) body = parsed;
  } catch {
    // Not JSON: kept as text.
  }
  return { method: request.method(), url: request.url(), headers: out, body };
}

// ------------------------------------------------------------------ the scenarios

const card = (page, id) => page.locator(`[data-card-id="${id}"]`);
const retranslateMenu = async (page, id) => {
  await card(page, id).getByRole('button', { name: 'Retranslate ▾' }).click();
  return card(page, id).locator('div.absolute.bottom-full');
};
const newCards = (before, after) => after.filter((row) => !before.some((old) => old.id === row.id));

/** The matn's margin pressed for 600 ms (MarginTarget's hold is 480), then Translate all…. */
async function proposeBatch(page) {
  const margin = page.locator('[data-index="4"] [role="button"]').first();
  await centre(page, margin);
  const box = await margin.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(600);
  await page.mouse.up();
  const menu = page.getByRole('menu');
  await within(10_000, 'the margin menu', menu.waitFor());
  await menu.getByRole('button', { name: 'Translate all…' }).click();
  await within(10_000, 'the batch proposal', page.getByText("Translate this ḥadīth's commentary?").waitFor());
}

const THREE_BLOCKS = [[0, 'الفقرة '.length], [2, TEXTS[2].indexOf('،')]];
const threeBlockAnswer = (english) => answer([
  prose(TEXTS[0].slice('الفقرة '.length), `${english}: the first test sentence, not from a real book.`),
  { type: 'quran', arabic: VERSE, english: '', reference: '14:2' },
  prose(TEXTS[2].slice(0, TEXTS[2].indexOf('،')), 'The third: an explanation of what came before'),
], { cached: 0 });
const blockAnswer = (index, english, usage) => answer([prose(TEXTS[index], english)], usage);

// ------------------------------------------------------------------ Reading mode

/**
 * Reading mode's quick translation (docs/plans/lecture-mode.md, step 5): the
 * reader opened in Reading mode (its localStorage entry), translate ahead 0 so
 * each tap is one request. Recorded beside the usual fields: the
 * quickTranslations rows and what each open paragraph shows under it.
 */
async function readingGroup(scenario, { page, nextLoad }) {
  const quickReply = (index, english) => answer([prose(TEXTS[index], english)], { prompt: 610, candidates: 80 });

  await scenario('reading-tap', 'Reading mode: block 1 tapped → one Flash-Lite request held, the paragraph showing "Translating…"; answered: the quick translation under the paragraph, a quickTranslations row, no card', async (p) => {
    await tapParagraph(page, 0);
    const held = await p.request('the quick translation');
    await p.state('while the request is held');
    p.inline('while the request is held', await inlineOf(page));
    await held.respond(quickReply(0, 'Reading mode: the first paragraph, quickly'));
    await untilQuick(page, 'the complete row', (rows) => rows.some((row) => row.status === 'complete'));
  });

  await scenario('reading-collapse', 'block 1 tapped again: its quick translation closes, no request', async (p) => {
    await tapParagraph(page, 0);
    await p.noRequest('a tap that closes');
  });

  await scenario('reading-reopen', 'block 1 tapped a third time: open again from the stored row, no request', async (p) => {
    await tapParagraph(page, 0);
    await p.noRequest('a stored row');
  });

  await scenario('reading-scripture', 'block 5 (a matn quoting a ḥadīth) tapped, the reply giving the ḥadīth model English: the ḥadīth segment shows no model English — enrichment\'s verified text or "translation unavailable", as on a card', async (p) => {
    await tapParagraph(page, 4);
    const held = await p.request('the matn');
    const at = TEXTS[4].indexOf(HADITH_QUOTE);
    await held.respond(answer([
      prose(TEXTS[4].slice(0, at), 'From Abū Hurayra, who said:'),
      { type: 'hadith', arabic: HADITH_QUOTE, english: 'MODEL WORDING OF THE HADITH, never shown', reference: 'riyadussalihin:1' },
    ], { prompt: 700, candidates: 90 }));
    await untilQuick(page, 'the matn row', (rows) => rows.some((row) => row.startBlockId === blockId(4) && row.status === 'complete'));
    const shown = (await inlineOf(page)).find((entry) => entry.block === blockId(4))?.text ?? '';
    if (shown.includes('MODEL WORDING')) throw new Error('the model\'s English of the ḥadīth is shown');
  });

  // A paragraph that is all verse is tapped for its sheet (the verse's own
  // English is there), so the verse case is a paragraph of prose with the
  // verse after it: block 13, written for this scenario (synthetic prose; the
  // verse is the committed muṣḥaf's, as in every group), with no entity, as
  // a verse the detector missed would be. The reader reloads to read it, which
  // closes the open paragraphs (they are kept in memory only).
  await scenario('reading-scripture-verse', 'block 13 (prose, then Ibrāhīm 2, written for this scenario) tapped, the reply giving the verse model English: the verse segment shows no model English — the verse’s own English or "translation unavailable", as on a card', async (p) => {
    const at = FIXED_NOW - 86_400_000;
    const prefix = 'فقرة تجريبية فيها آية بعد هذا الكلام: ';
    await writeRows(page, {
      pages: [{ id: `${BOOK}:p4`, bookId: BOOK, pageIndex: 4, volume: 1, printPage: 4, rawHtml: '', fetchedAt: at }],
      blocks: [{
        id: blockId(12), bookId: BOOK, pageId: `${BOOK}:p4`, order: 12, type: 'sharh', text: prefix + VERSE, normalized: prefix + VERSE,
        contentHash: 'h12', hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
      }],
    });
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator(`[data-block-id="${blockId(12)}"]`).waitFor({ state: 'attached' }));
    await sleep(500);
    await tapParagraph(page, 12);
    const held = await p.request('the paragraph with the verse');
    await held.respond(answer([
      prose(prefix, 'A synthetic sentence before a verse:'),
      { type: 'quran', arabic: VERSE, english: 'MODEL WORDING OF THE VERSE, never shown', reference: '14:2' },
    ], { prompt: 700, candidates: 90 }));
    await untilQuick(page, 'the verse row', (rows) => rows.some((row) => row.startBlockId === blockId(12) && row.status === 'complete'));
    const shown = (await inlineOf(page)).find((entry) => entry.block === blockId(12))?.text ?? '';
    if (shown.includes('MODEL WORDING')) throw new Error('the model’s English of the verse is shown');
    if (!shown.includes('Qurʾān')) throw new Error('the verse segment is not shown as a verse');
  });

  await scenario('reading-error-400', 'block 4 tapped, answered HTTP 400: the failure under the paragraph with its reason and Retry; the failed row stored', async (p) => {
    await tapParagraph(page, 3);
    const held = await p.request('the quick translation');
    await held.respond(geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT'));
    await untilQuick(page, 'the failed row', (rows) => rows.some((row) => row.startBlockId === blockId(3) && row.status === 'error'));
  });

  const partial = JSON.stringify([prose(TEXTS[9], 'The tenth: a sentence whose answer is cut')]).slice(0, 40);
  await scenario('reading-truncated', 'block 10 tapped, answered MAX_TOKENS twice: what came back shown, the reason, Retry; the raw reply stored (a paid response is never discarded)', async (p) => {
    await tapParagraph(page, 9);
    for (const [i, candidates] of [2048, 4096].entries()) {
      const held = await p.request(`request ${i + 1}`);
      await held.respond(geminiStream([{ text: partial, finishReason: 'MAX_TOKENS', usage: { prompt: 600, candidates } }]));
    }
    await untilQuick(page, 'the truncated row', (rows) => rows.some((row) => row.startBlockId === blockId(9) && row.status === 'error'));
  });

  await scenario('reading-retry', 'block 4\'s Retry: asked again, answered; the complete row replaces the failed one, which held nothing paid for', async (p) => {
    const under = page.locator(`[data-quick-translation="${blockId(3)}"]`);
    await centre(page, under);
    await under.getByRole('button', { name: 'Retry' }).click();
    const held = await p.request('the retry');
    await held.respond(quickReply(3, 'Reading mode: the fourth paragraph, on a retry'));
    await untilQuick(page, 'the retried row', (rows) => rows.filter((row) => row.startBlockId === blockId(3)).every((row) => row.status === 'complete'));
  });

  await scenario('reading-busy', 'block 3 tapped, Flash Lite 3.5 answering 503 three times (its two retries): Flash 3.8 answers, and the paragraph says so', async (p) => {
    await tapParagraph(page, 2);
    for (let i = 1; i <= 3; i++) {
      const held = await p.request(`Flash Lite 3.5, try ${i}`);
      await held.respond(geminiError(503, 'The model is overloaded. Please try again later.', 'UNAVAILABLE'));
    }
    const held = await p.request('Flash 3.8');
    await held.respond(quickReply(2, 'Reading mode: the third paragraph, from the next model'));
    await untilQuick(page, 'the fallback row', (rows) => rows.some((row) => row.startBlockId === blockId(2) && row.status === 'complete'));
  });
}

/**
 * Retranslate under a paragraph: a finished translation asked for again, with
 * the old one there until the new one is stored, whatever happens to it.
 */
async function readingRetranslateGroup(scenario, { page, nextLoad }) {
  const reply = (index, english) => answer([prose(TEXTS[index], english)], { prompt: 610, candidates: 80 });
  const under = (index) => page.locator(`[data-quick-translation="${blockId(index)}"]`);
  const rowsOf = async (index) => (await quickRowsOf(page)).filter((row) => row.startBlockId === blockId(index));
  const saying = (index, text) => (rows) => rows.some((row) => row.startBlockId === blockId(index) && JSON.stringify(row.segments).includes(text));
  const shows = async (index, text) => {
    if (!(await under(index).innerText()).includes(text)) throw new Error(`block ${index + 1} does not show «${text}»`);
  };
  /** Two clicks in one task, before the screen can change: the second must send nothing. */
  const askTwice = async (index) => {
    await centre(page, under(index));
    await under(index).getByRole('button', { name: 'Retranslate' }).evaluate((button) => { button.click(); button.click(); });
  };
  /** With P_SCREENSHOTS set: the paragraph and what is under it, at both tablet sizes. */
  const photo = async (name) => {
    const dir = process.env.P_SCREENSHOTS;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    for (const size of [VIEWPORT, { width: 600, height: 960 }]) {
      await page.setViewportSize(size);
      await sleep(600);
      await centre(page, under(2));
      await page.screenshot({ path: join(dir, `${name}-${size.width}x${size.height}.png`) });
    }
    await page.setViewportSize(VIEWPORT);
    await sleep(600);
  };
  const reload = async () => {
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator(`[data-block-id="${blockId(0)}"]`).waitFor({ state: 'attached' }));
    await sleep(500);
  };

  await scenario('retranslate-short', 'block 3 tapped, answered with its first words only: the notice that it is incomplete, with Retranslate in it; tapped twice at once: one request, the old translation still shown', async (p) => {
    await tapParagraph(page, 2);
    const first = await p.request('the quick translation');
    const start = TEXTS[2].split(' ').slice(0, 4).join(' ');
    await first.respond(answer([prose(start, 'The short one')], { prompt: 610, candidates: 20 }));
    await untilQuick(page, 'the short row', saying(2, 'The short one'));
    await under(2).getByText('This translation is incomplete.').waitFor();
    await photo('retranslate-short');
    await nextLoad();
    await askTwice(2);
    const held = await p.request('the retranslation');
    await p.noRequest('a second tap at once');
    await shows(2, 'The short one');
    await shows(2, 'Retranslating…');
    p.inline('while the request is held', await inlineOf(page));
    await held.respond(geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT'));
    await untilQuick(page, 'the failed row', (rows) => rows.some((row) => row.status === 'error'));
    await shows(2, 'The short one');
    await shows(2, 'Translating again failed');
    await photo('retranslate-failed');
  });

  await scenario('retranslate-failed-reload', 'reloaded, block 3 tapped: the old translation and the failure, no request; Retry answered whole: one row, the new one', async (p) => {
    await reload();
    await tapParagraph(page, 2);
    await p.noRequest('a stored translation');
    await shows(2, 'The short one');
    await under(2).getByRole('button', { name: 'Retry' }).click();
    const held = await p.request('the retry');
    await held.respond(reply(2, 'The whole one'));
    await untilQuick(page, 'one row', (rows) => saying(2, 'The whole one')(rows) && rows.length === 1);
    await shows(2, 'The whole one');
    await photo('retranslate-whole');
  });

  await scenario('retranslate-stops', 'the whole one asked for again, answered with one part and then cut: the whole one stays, and says so; both rows stored', async (p) => {
    await nextLoad();
    await askTwice(2);
    const held = await p.request('the retranslation');
    const whole = JSON.stringify([piece(1, 1, 'Only a part')]);
    await held.respond(endsWithout(`${whole.slice(0, -1)},{"type":"prose","from":2,"to":2,"english":"`));
    await untilQuick(page, 'the part', saying(2, 'Only a part'));
    await under(2).getByText('stopped part-way, so this one was kept').waitFor();
    await shows(2, 'The whole one');
    if ((await rowsOf(2)).length !== 2) throw new Error('a paid translation was dropped');
  });

  await scenario('retranslate-whole', 'asked for once more, answered whole: the new one alone, the part gone too', async (p) => {
    await nextLoad();
    await askTwice(2);
    const held = await p.request('the retranslation');
    await held.respond(reply(2, 'The newest one'));
    await untilQuick(page, 'one row', (rows) => saying(2, 'The newest one')(rows) && rows.length === 1);
    await shows(2, 'The newest one');
  });

  await scenario('retranslate-card', 'the row kept as a card and deleted, block 3 tapped: "Your card", no request; Retranslate fails, and after a reload the card is still what is shown; Retry answered: the new translation, the card untouched', async (p) => {
    await page.locator('aside').getByRole('button', { name: 'Quick', exact: true }).click();
    const listed = page.locator('[data-quick-row]').first();
    await listed.getByRole('button', { name: 'Keep as card' }).click();
    await untilCards(page, 'the kept card', (rows) => rows.length === 1);
    await listed.getByRole('button', { name: 'Delete' }).click();
    await untilQuick(page, 'the row deleted', (rows) => rows.length === 0);
    await tapParagraph(page, 2);
    await under(2).getByText('Your card').waitFor();
    await p.noRequest('a card');
    await nextLoad();
    await askTwice(2);
    const failing = await p.request('the retranslation');
    await failing.respond(geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT'));
    await under(2).getByText('Translating again failed').waitFor();
    await shows(2, 'The newest one');
    await reload();
    await tapParagraph(page, 2);
    await under(2).getByText('Your card').waitFor();
    await under(2).getByText('Translating again failed').waitFor();
    await under(2).getByRole('button', { name: 'Retry' }).click();
    const held = await p.request('the retry');
    await held.respond(reply(2, 'Newer than the card'));
    await untilQuick(page, 'one row', (rows) => saying(2, 'Newer than the card')(rows) && rows.length === 1);
    await shows(2, 'Newer than the card');
    if (!JSON.stringify(await cardsOf(page)).includes('The newest one')) throw new Error('the card changed');
    // Newer than the card under its key, so it is not "kept" already.
    await page.locator('aside').getByRole('button', { name: 'Quick', exact: true }).click();
    await page.locator('[data-quick-row]').first().getByRole('button', { name: 'Keep as card' }).click();
    await untilCards(page, 'both cards', (rows) => rows.length === 2);
    await page.locator('[data-quick-row]').first().getByText('Kept as card').waitFor();
  });
}

/**
 * Translate ahead (docs/plans/lecture-mode.md, step 6), with the setting at
 * 2. The book's blocks have no toc node and no heading, so the chapter is the
 * rest of the book; V pins the chapter's end. Each answer is a quick reply to
 * the block the request names, read from the request's own text.
 */
async function readingAheadGroup(scenario, { page, context }) {
  const reply = (index) => answer([prose(TEXTS[index], `Read ahead: paragraph ${index + 1}`)], { prompt: 610, candidates: 80 });
  /** Answer the next request, which must be for block `index`. */
  const expect = async (p, index, label) => {
    const held = await p.request(label);
    // The block the request is for is its <target>, sent as numbered pieces
    // (the paragraphs around it are context): its first clause must be there.
    const text = held.described.body?.contents?.[0]?.parts?.[0]?.text ?? '';
    const target = /<target>([\s\S]*?)<\/target>/.exec(text)?.[1] ?? '';
    const clause = TEXTS[index].split(/[:،]/)[0];
    if (!target.includes(clause)) throw new Error(`${label}: the request is not for block ${index + 1}`);
    await held.respond(reply(index));
  };
  const rowFor = (index) => (rows) => rows.some((row) => row.startBlockId === blockId(index) && row.status === 'complete');

  await scenario('ahead-tap', 'translate ahead 2: block 6 tapped → its request, then block 7\'s and block 8\'s in order, one at a time, stored and not opened; nothing more', async (p) => {
    await tapParagraph(page, 5);
    await expect(p, 5, 'the tapped paragraph');
    await expect(p, 6, 'ahead 1');
    await expect(p, 7, 'ahead 2');
    await untilQuick(page, 'the rows ahead', rowFor(7));
  });

  await scenario('ahead-cached', 'block 5 tapped: its request; the two after it (blocks 6 and 7) already have rows, so nothing ahead', async (p) => {
    await tapParagraph(page, 4);
    await expect(p, 4, 'the tapped paragraph');
    await untilQuick(page, 'block 5', rowFor(4));
  });

  await scenario('ahead-end', 'block 12, the book\'s last, tapped: its request; nothing after it to translate', async (p) => {
    await tapParagraph(page, 11);
    await expect(p, 11, 'the tapped paragraph');
    await untilQuick(page, 'block 12', rowFor(11));
  });

  await scenario('ahead-failing', 'block 1 tapped, answered HTTP 400: the failure shown; nothing ahead', async (p) => {
    await tapParagraph(page, 0);
    const held = await p.request('the tapped paragraph');
    await held.respond(geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT'));
    await untilQuick(page, 'the failed row', (rows) => rows.some((row) => row.startBlockId === blockId(0) && row.status === 'error'));
  });

  await scenario('ahead-while-failing', 'block 7 tapped while the last request failed: shown from its row, and nothing ahead (block 9 would be asked otherwise)', async (p) => {
    await tapParagraph(page, 6);
    await p.noRequest('nothing ahead while failing');
  });

  await scenario('ahead-recovers', 'block 3 tapped: its request succeeds, which ends the failing state, so block 4 is asked ahead (block 5 has its row)', async (p) => {
    await tapParagraph(page, 2);
    await expect(p, 2, 'the tapped paragraph');
    await expect(p, 3, 'ahead 1');
    await untilQuick(page, 'block 4', rowFor(3));
  });

  await scenario('ahead-offline', 'offline (the browser\'s network off): block 8 tapped, shown from its row; nothing ahead (blocks 9 and 10 would be asked otherwise); back online after', async (p) => {
    await context.setOffline(true);
    try {
      await tapParagraph(page, 7);
      await p.noRequest('nothing ahead while offline');
    } finally {
      await context.setOffline(false);
    }
  });

  // From the step 6 review: what stops a run ahead that a tap would start
  // once its own request is answered, and a paragraph tapped while it waits
  // ahead.
  await scenario('ahead-study-stops', 'block 9 tapped, its request held; Study tapped meanwhile; then answered: nothing ahead (blocks 10 and 11 would be asked otherwise); back to Reading after', async (p) => {
    await tapParagraph(page, 8);
    const held = await p.request('the tapped paragraph');
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await held.respond(reply(8));
    await untilQuick(page, 'block 9', rowFor(8));
    await p.noRequest('nothing ahead from Study');
    await page.getByRole('button', { name: 'Reading', exact: true }).click();
    await sleep(300);
  });

  await scenario('ahead-no-duplicate', 'block 9 tapped closed and open again: block 10 is asked ahead and held; block 11 tapped meanwhile is asked once, by the tap, whose run id stops the run that would have asked it next; after block 11 nothing (block 12 has its row). (fab04a1 asked block 11 twice.)', async (p) => {
    await tapParagraph(page, 8);
    await tapParagraph(page, 8);
    const ahead = await p.request('ahead 1');
    const aheadTarget = /<target>([\s\S]*?)<\/target>/.exec(ahead.described.body?.contents?.[0]?.parts?.[0]?.text ?? '')?.[1] ?? '';
    if (!aheadTarget.includes(TEXTS[9].split(/[:،]/)[0])) throw new Error('ahead 1 is not for block 10');
    await tapParagraph(page, 10);
    await expect(p, 10, 'the tapped paragraph, asked once');
    await ahead.respond(reply(9));
    await untilQuick(page, 'blocks 10 and 11', (rows) => rowFor(9)(rows) && rowFor(10)(rows));
  });
}

/** The card panel's Quick tab: each row's text, as the panel shows it. */
async function quickTabOf(page) {
  return within(15_000, 'reading the Quick tab', page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-quick-row]')).map((element) => element.innerText.trim())));
}

/**
 * The card panel's Quick tab and Keep as card (docs/plans/lecture-mode.md,
 * step 7), translate ahead 0: two paragraphs translated quickly, listed in
 * the Quick tab; one kept as a card, equal to its row but for a new id, open,
 * and without vowelling; the same paragraph selected in Study is then served
 * from the cache, no request (the default profile is on Flash Lite 3.5, the
 * quick model, so the keys are one); a row deleted.
 */
async function readingQuickTabGroup(scenario, { page }) {
  const quickReply = (index, english) => answer([prose(TEXTS[index], english)], { prompt: 610, candidates: 80 });
  const tab = () => page.locator('aside').getByRole('button', { name: 'Quick', exact: true });

  await scenario('quick-tab', 'blocks 1 and 3 tapped and answered; the panel\'s Quick tab tapped: both listed in book order, each with Keep as card and Delete', async (p) => {
    for (const [index, english] of [[0, 'Reading mode: the first paragraph, for the Quick tab'], [2, 'Reading mode: the third paragraph, for the Quick tab']]) {
      await tapParagraph(page, index);
      const held = await p.request(`block ${index + 1}`);
      await held.respond(quickReply(index, english));
      await untilQuick(page, `block ${index + 1}`, (rows) => rows.some((row) => row.startBlockId === blockId(index) && row.status === 'complete'));
    }
    await tab().click();
    await sleep(400);
    p.inline('the Quick tab', await quickTabOf(page));
  });

  await scenario('quick-keep', 'block 1\'s Keep as card, tapped twice in quick succession: one card, the row\'s copy (a new id, open, no vowelling); the row says "Kept as card"; the quick row stays', async (p) => {
    const row = page.locator('[data-quick-row]').filter({ hasText: 'the first paragraph, for the Quick tab' });
    // Twice, before the first is stored (the plan's R8): still one card.
    await row.getByRole('button', { name: 'Keep as card' }).dblclick();
    await sleep(800);
    const cards = await untilCards(page, 'the kept card', (rows) => rows.length === 1);
    const quick = (await quickRowsOf(page)).find((entry) => entry.startBlockId === blockId(0));
    const { id: _a, collapsed: _b, vowelling: _c, ...fromRow } = quick;
    const { id, collapsed, ...fromCard } = cards[0];
    if (id === quick.id || collapsed !== false || JSON.stringify(fromCard) !== JSON.stringify(fromRow)) throw new Error('the card is not the row\'s copy');
    await row.getByText('Kept as card').waitFor();
    p.inline('after Keep as card', await quickTabOf(page));
  });

  await scenario('quick-study-cache', 'Study tapped; block 1 selected whole → the rail\'s Translate: served from the kept card, no request', async (p) => {
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await sleep(300);
    await select(page, ...wholeBlock(0));
    await railTranslate(page).click();
    await p.noRequest('the kept card is the cache');
    // And the panel, which was on the Quick tab, shows the cards, the served
    // one among them (the step 7 review).
    const shown = await page.locator(`aside [data-card-id]`).count();
    if (shown === 0) throw new Error('the panel did not leave the Quick tab for the served card');
  });

  await scenario('quick-delete', 'Reading tapped; the Quick tab; block 3\'s Delete: its row gone from the store and the list; block 1\'s stays', async (p) => {
    await page.getByRole('button', { name: 'Reading', exact: true }).click();
    await tab().click();
    const row = page.locator('[data-quick-row]').filter({ hasText: 'the third paragraph, for the Quick tab' });
    await row.getByRole('button', { name: 'Delete' }).click();
    await untilQuick(page, 'the row deleted', (rows) => !rows.some((entry) => entry.startBlockId === blockId(2)));
    await sleep(300);
    p.inline('after Delete', await quickTabOf(page));
  });
}

/**
 * Machine vowelling (docs/plans/lecture-mode.md, step 8), with Experimental
 * features and Machine vowelling on, translate ahead 0. After a tapped
 * paragraph's quick translation, one vowelling request (generateContent, not
 * the translation's stream) with the prose pieces as a JSON list. Its canned
 * answer is built from the request itself: each piece with a fatḥa after
 * every letter (accepted), or with a letter changed (discarded).
 */
async function readingVowellingGroup(scenario, { page, nextLoad }) {
  const quickReply = (index, english) => answer([prose(TEXTS[index], english)], { prompt: 610, candidates: 80 });
  const piecesOf = (held) => JSON.parse(held.described.body?.contents?.[0]?.parts?.[0]?.text ?? '[]');
  const isVowelling = (held) => /:generateContent$/.test(new URL(held.described.url).pathname);
  const fatha = (text) => text.replace(/([\u0621-\u064A])/g, '$1\u064E');
  const vowelReply = (texts) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(texts) }], role: 'model' }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 60, totalTokenCount: 260 },
    }),
  });
  const vowelled = (index) => (rows) => rows.some((row) => row.startBlockId === blockId(index) && row.vowelling);

  await scenario('vowel-accept', 'block 1 tapped: its quick translation, then one vowelling request with the paragraph as one piece; answered with harakāt added: shown under the label "Machine vowelling", stored on the quick row', async (p) => {
    await tapParagraph(page, 0);
    const translation = await p.request('the quick translation');
    await translation.respond(quickReply(0, 'Reading mode: the first paragraph, vowelled'));
    const held = await p.request('the vowelling');
    if (!isVowelling(held)) throw new Error('the second request is not the vowelling');
    const pieces = piecesOf(held);
    if (JSON.stringify(pieces) !== JSON.stringify([TEXTS[0]])) throw new Error(`the vowelling was sent ${JSON.stringify(pieces)}`);
    await held.respond(vowelReply(pieces.map(fatha)));
    await untilQuick(page, 'the vowelling stored', vowelled(0));
    await page.locator('[data-machine-vowelling]').first().waitFor();
  });

  await scenario('vowel-retranslate', 'block 1\'s Retranslate, answered: one request, and the new row has the harakāt of the old one', async (p) => {
    const under = page.locator(`[data-quick-translation="${blockId(0)}"]`);
    await centre(page, under);
    await under.getByRole('button', { name: 'Retranslate' }).click();
    const held = await p.request('the retranslation');
    await held.respond(quickReply(0, 'Reading mode: the first paragraph, again'));
    await untilQuick(page, 'the new row, vowelled', (rows) => rows.length === 1 && vowelled(0)(rows) && JSON.stringify(rows).includes('the first paragraph, again'));
    await p.noRequest('no second vowelling');
  });

  await scenario('vowel-reject', 'block 3 tapped: its quick translation; the vowelling answered with a letter changed: discarded with the reason, nothing stored, the paragraph as printed', async (p) => {
    await tapParagraph(page, 2);
    const translation = await p.request('the quick translation');
    await translation.respond(quickReply(2, 'Reading mode: the third paragraph'));
    const held = await p.request('the vowelling');
    const pieces = piecesOf(held);
    await held.respond(vowelReply(pieces.map((text) => fatha(text).replace('ل', 'ر'))));
    await page.getByText('Machine vowelling discarded').waitFor();
    if (vowelled(2)(await quickRowsOf(page))) throw new Error('a discarded vowelling was stored');
  });

  await scenario('vowel-matn-block', 'block 5, a ḥadīth matn, tapped: its quick translation, and no vowelling request (a matn is never vowelled)', async (p) => {
    await tapParagraph(page, 4);
    const translation = await p.request('the quick translation');
    const at = TEXTS[4].indexOf(HADITH_QUOTE);
    await translation.respond(answer([
      prose(TEXTS[4].slice(0, at), 'From Abū Hurayra, who said:'),
      { type: 'hadith', arabic: HADITH_QUOTE, english: '', reference: 'riyadussalihin:1' },
    ], { prompt: 700, candidates: 90 }));
    await untilQuick(page, 'block 5', (rows) => rows.some((row) => row.startBlockId === blockId(4) && row.status === 'complete'));
    await p.noRequest('no vowelling of a matn');
  });

  // Block 13, written here: commentary with a marked verse in it. Only the
  // prose around the verse is sent; the verse comes back as printed.
  await scenario('vowel-verse-cut', 'block 13 (commentary, then Ibrāhīm 2 marked as a verse; written for this scenario) tapped: the vowelling request holds only the prose before the verse; the vowelling shown keeps the verse exactly as printed', async (p) => {
    const at = FIXED_NOW - 86_400_000;
    const prefix = 'فقرة تجريبية فيها آية بعد هذا الكلام: ';
    await writeRows(page, {
      pages: [{ id: `${BOOK}:p4`, bookId: BOOK, pageIndex: 4, volume: 1, printPage: 4, rawHtml: '', fetchedAt: at }],
      blocks: [{
        id: blockId(12), bookId: BOOK, pageId: `${BOOK}:p4`, order: 12, type: 'sharh', text: prefix + VERSE, normalized: prefix + VERSE,
        contentHash: 'h12', hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
      }],
      entities: [{
        id: 'entity-quran-13', bookId: BOOK, startBlockId: blockId(12), startOffset: prefix.length, endBlockId: blockId(12),
        endOffset: prefix.length + VERSE.length, type: 'quran', matchQuality: 'exact', detectedAt: at,
        reference: '14:2', label: 'إبراهيم 2', textUthmani: VERSE,
      }],
    });
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator(`[data-block-id="${blockId(12)}"]`).waitFor({ state: 'attached' }));
    await sleep(500);
    await tapParagraph(page, 12);
    const translation = await p.request('the quick translation');
    await translation.respond(answer([
      prose(prefix, 'A synthetic sentence before a verse:'),
      { type: 'quran', arabic: VERSE, english: '', reference: '14:2' },
    ], { prompt: 700, candidates: 90 }));
    const held = await p.request('the vowelling');
    const pieces = piecesOf(held);
    if (JSON.stringify(pieces) !== JSON.stringify([prefix.trim()])) throw new Error(`the vowelling was sent ${JSON.stringify(pieces)}`);
    await held.respond(vowelReply(pieces.map(fatha)));
    await untilQuick(page, 'block 13 vowelled', vowelled(12));
    const row = (await quickRowsOf(page)).find((entry) => entry.startBlockId === blockId(12));
    if (!row.vowelling.text.endsWith(VERSE)) throw new Error('the verse is not as printed in the vowelling');
  });

  await scenario('vowel-switch-off', 'Machine vowelling switched off (Experimental features still on) and the reader reloaded: block 8 tapped asks for its quick translation and nothing more', async (p) => {
    await patchSettings(page, { machineVowelling: false });
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
    await sleep(500);
    await tapParagraph(page, 7);
    const translation = await p.request('the quick translation');
    await translation.respond(quickReply(7, 'Reading mode: the eighth paragraph, not vowelled'));
    await untilQuick(page, 'block 8', (rows) => rows.some((row) => row.startBlockId === blockId(7) && row.status === 'complete'));
    await p.noRequest('no vowelling with the switch off');
  });
}

// ------------------------------------------------------------------ Card vowelling

/**
 * Vowelling on cards (docs/plans/reading-vowels.md), Experimental features and
 * Machine vowelling on. A card is made from THREE_BLOCKS (a verse between two
 * prose segments); its Vowels asks Gemini once, for the prose only — the verse
 * comes from the muṣḥaf and is never sent; pressed again it hides the layer
 * with no request; Show vowelling off hides it and the button, and on again
 * brings the stored vowelling back with no request. Each scenario records the
 * cards (`untilCards`), so the stored `vowels` are in the record.
 */
async function cardVowelsGroup(scenario, { page, nextLoad }) {
  const piecesOf = (held) => JSON.parse(held.described.body?.contents?.[0]?.parts?.[0]?.text ?? '[]');
  const isVowelling = (held) => /:generateContent$/.test(new URL(held.described.url).pathname);
  const fatha = (text) => text.replace(/([ء-ي])/g, '$1َ');
  const vowelReply = (texts) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(texts) }], role: 'model' }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 60, totalTokenCount: 260 },
    }),
  });
  const vowelsButton = (id) => card(page, id).getByRole('button', { name: 'Vowels', exact: true });
  const storedVowels = async (id) => ((await cardsOf(page)).find((row) => row.id === id)?.vowels ?? []).map((entry) => [entry.segment, entry.source]);
  let cardId = null;

  await scenario('card-vowels-make', 'three blocks selected (the middle one a verse) → Translate, answered: a card of prose, the verse, prose', async (p) => {
    await select(page, ...THREE_BLOCKS);
    await railTranslate(page).click();
    const held = await p.request('the translation');
    await held.respond(threeBlockAnswer('A placeholder translation'));
    const cards = await untilCards(page, 'the complete card', (rows) => rows.some((row) => row.status === 'complete'));
    cardId = cards[0].id;
    await vowelsButton(cardId).waitFor();
  });

  await scenario('card-vowels', 'the card\'s Vowels: one vowelling request holding the two prose segments only; answered with harakāt added: the verse from the muṣḥaf, both prose segments vowelled, each labelled, all stored on the card', async (p) => {
    await vowelsButton(cardId).click();
    const held = await p.request('the vowelling');
    if (!isVowelling(held)) throw new Error('the request is not the vowelling');
    const pieces = piecesOf(held);
    const expected = [TEXTS[0].slice('الفقرة '.length).trim(), TEXTS[2].slice(0, TEXTS[2].indexOf('،')).trim()];
    if (JSON.stringify(pieces) !== JSON.stringify(expected)) throw new Error(`the vowelling was sent ${JSON.stringify(pieces)}`);
    await held.respond(vowelReply(pieces.map(fatha)));
    await untilCards(page, 'the vowelling stored', (rows) => (rows.find((row) => row.id === cardId)?.vowels ?? []).length === 3);
    await card(page, cardId).locator('[data-vowelled="mushaf"]').waitFor();
    if ((await card(page, cardId).locator('[data-vowelled="machine"]').count()) !== 2) throw new Error('the two prose segments are not shown vowelled');
    if (JSON.stringify(await storedVowels(cardId)) !== JSON.stringify([[0, 'machine'], [1, 'mushaf'], [2, 'machine']])) throw new Error(`stored ${JSON.stringify(await storedVowels(cardId))}`);
  });

  await scenario('card-vowels-hide', 'Vowels pressed again: the layer hidden, the Arabic as printed; no request, the vowelling still stored', async (p) => {
    await vowelsButton(cardId).click();
    await p.noRequest('hiding asks nothing');
    if ((await card(page, cardId).locator('[data-vowelled]').count()) !== 0) throw new Error('the layer is still shown');
    if ((await storedVowels(cardId)).length !== 3) throw new Error('hiding lost the stored vowelling');
  });

  await scenario('card-vowels-display-off', 'Show vowelling switched off and the reader reloaded: the card\'s Arabic as printed and no Vowels button; nothing asked, the vowelling still stored', async (p) => {
    await patchSettings(page, { showVowelling: false });
    await nextLoad();
    await page.reload();
    await within(30_000, 'the card after the reload', card(page, cardId).waitFor());
    await sleep(500);
    await p.noRequest('nothing is asked with Show vowelling off');
    if ((await vowelsButton(cardId).count()) !== 0) throw new Error('the Vowels button is offered with Show vowelling off');
    if ((await card(page, cardId).locator('[data-vowelled]').count()) !== 0) throw new Error('the layer is shown with Show vowelling off');
    if ((await storedVowels(cardId)).length !== 3) throw new Error('the switch lost the stored vowelling');
  });

  await scenario('card-vowels-display-on', 'Show vowelling on again and the reader reloaded: the stored vowelling shown at once, the Vowels button pressed; no request', async (p) => {
    await patchSettings(page, { showVowelling: true });
    await nextLoad();
    await page.reload();
    await within(30_000, 'the card after the reload', card(page, cardId).locator('[data-vowelled="mushaf"]').waitFor());
    await p.noRequest('the stored vowelling needs no request');
    if ((await vowelsButton(cardId).getAttribute('aria-pressed')) !== 'true') throw new Error('the Vowels button is not pressed');
  });
}

/** Reading mode with no Gemini key: a notice, and nothing asked (D15). */
async function readingNoKeyGroup(scenario, { page }) {
  await scenario('reading-no-key', 'Reading mode, no Gemini key: block 1 tapped → the notice says Reading mode translates on Gemini; no request', async (p) => {
    await tapParagraph(page, 0);
    await p.noRequest('no key');
  });
}

async function mainGroup(scenario, { page, nextLoad }) {
  let first = null;

  await scenario('translate', 'three blocks selected (the middle one a verse) → the rail\'s Translate; the request held, then answered', async (p) => {
    await select(page, ...THREE_BLOCKS);
    await railTranslate(page).click();
    const held = await p.request('the translation');
    await p.state('while the request is held');
    // Translate clears the selection (withSelection), so the rail goes; a
    // second selection while the request is held brings it back, busy.
    await select(page, ...wholeBlock(3));
    await p.state('while the request is held, another block selected');
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await held.respond(threeBlockAnswer('A placeholder translation'));
    const cards = await untilCards(page, 'the complete card', (rows) => rows.some((row) => row.status === 'complete'));
    first = cards[0].id;
  });

  await scenario('cache-hit', 'the same selection again → Translate: served from the cache, no request', async (p) => {
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await sleep(300);
    await select(page, ...THREE_BLOCKS);
    await railTranslate(page).click();
    await p.noRequest('a cached card');
  });

  let retranslated = null;
  await scenario('retranslate', 'the card\'s Retranslate ▾ → Same provider and model: a forced request; the old card kept until the new one is stored, then deleted (FOUND_ISSUES 42)', async (p) => {
    const before = await cardsOf(page);
    const menu = await retranslateMenu(page, first);
    await menu.getByRole('button', { name: 'Same provider and model' }).click();
    const held = await p.request('the forced retranslation');
    await held.respond(threeBlockAnswer('A second placeholder translation'));
    const after = await untilCards(page, 'the retranslated card', (rows) => !rows.some((row) => row.id === first) && rows.some((row) => row.status === 'complete'));
    retranslated = newCards(before, after)[0]?.id ?? null;
  });

  // Flash Lite 3.5 until lane B2 made it the default: the override is now
  // Flash 3.8, so it is still another model than the profile's.
  await scenario('retranslate-with', 'Retranslate ▾ → Gemini Flash 3.8: the override\'s model in the URL and on the card; the old card deleted once the new one is stored', async (p) => {
    const before = await cardsOf(page);
    const menu = await retranslateMenu(page, retranslated);
    await menu.getByRole('button', { name: /^Flash 3\.8/ }).click();
    const held = await p.request('the retranslation on another model');
    await held.respond(threeBlockAnswer('A third placeholder translation'));
    await untilCards(page, 'the card on the other model', (rows) => !rows.some((row) => row.id === retranslated) && newCards(before, rows).some((row) => row.status === 'complete'));
  });

  await scenario('stale', 'a glossary entry added (written to IndexedDB) and the reader reloaded: the card is stale (isStale\'s cacheKeyFor); the same selection then misses the cache', async (p) => {
    await writeRows(page, { glossary: [{ id: 'p-gloss-1', arabic: 'تجريبي', english: 'for testing', note: null, addedAt: FIXED_NOW }] });
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
    await sleep(500);
    await p.state('after the reload');
    const before = await cardsOf(page);
    await select(page, ...THREE_BLOCKS);
    await railTranslate(page).click();
    const held = await p.request('the translation with the new glossary');
    await held.respond(threeBlockAnswer('A fourth placeholder translation'));
    await untilCards(page, 'the new card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
  });

  let blockCard = null;
  await scenario('block', 'the verse tapped → its sheet\'s "Translate the surrounding passage" (runTranslateBlock): the whole verse block', async (p) => {
    const before = await cardsOf(page);
    const verse = page.locator('[data-entity-id="entity-quran"]');
    await centre(page, verse);
    await verse.click();
    const button = page.getByRole('button', { name: 'Translate the surrounding passage' });
    await within(10_000, 'the verse sheet', button.waitFor());
    await button.click();
    const held = await p.request('the block');
    await held.respond(answer([{ type: 'quran', arabic: VERSE, english: '', reference: '14:2' }], { prompt: 700, candidates: 90, cached: 512 }));
    const after = await untilCards(page, 'the block card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
    blockCard = newCards(before, after)[0].id;
  });

  const failing = (id, through, index, responses) =>
    scenario(id, through, async (p) => {
      const before = await cardsOf(page);
      await select(page, ...wholeBlock(index));
      await railTranslate(page).click();
      for (const [i, response] of responses.entries()) {
        const held = await p.request(`request ${i + 1}`);
        await held.respond(response);
      }
      await untilCards(page, 'the failed card', (rows) => newCards(before, rows).some((row) => row.status === 'error'));
    });
  await failing('error-400', 'block 4 selected → Translate, answered HTTP 400: the failed card (status, error, errorKind)', 3,
    [geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT')]);
  await failing('error-auth', 'block 9 → Translate, answered HTTP 403 PERMISSION_DENIED: errorKind auth', 8,
    [geminiError(403, 'Permission denied.', 'PERMISSION_DENIED')]);
  const partial = JSON.stringify([prose(TEXTS[9], 'The tenth: a sentence whose answer is cut')]).slice(0, 40);
  await failing('error-truncated', 'block 10 → Translate, answered MAX_TOKENS twice: the retry with a doubled budget, then errorKind truncated with rawResponse', 9,
    [geminiStream([{ text: partial, finishReason: 'MAX_TOKENS', usage: { prompt: 600, candidates: 2048 } }]),
      geminiStream([{ text: partial, finishReason: 'MAX_TOKENS', usage: { prompt: 600, candidates: 4096 } }])]);
  await failing('error-network', 'block 11 → Translate, the connection dropped: errorKind network', 10, [DROP]);

  // Until FOUND_ISSUES 41 a failed card was a cache hit, so selecting its
  // passage again showed the failure and sent nothing. Only a complete card is
  // a hit now: the selection is requested again. Until lane B2 the failed card
  // stayed beside the new one; since FOUND_ISSUES 57.1 a success removes the
  // passage's failed cards that hold nothing paid for, as this one does not.
  await scenario('error-cached', 'block 4 (the HTTP 400 one) selected again → Translate: a failed card is not a cache hit (FOUND_ISSUES 41), so a request, answered: a complete card, and the failed card, which held nothing paid for, removed (FOUND_ISSUES 57.1)', async (p) => {
    const before = await cardsOf(page);
    await select(page, ...wholeBlock(3));
    await railTranslate(page).click();
    const held = await p.request('the translation again');
    await held.respond(blockAnswer(3, 'The fourth: translated after the failure', { prompt: 640, candidates: 60 }));
    await untilCards(page, 'the complete card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
  });

  // Until FOUND_ISSUES 42 the card was deleted before the request; with no
  // Claude key no request goes, so the card is kept and only the notice shows.
  await scenario('retranslate-no-key', 'the verse block\'s card → Retranslate ▾ → a Claude model, with no Claude key: the notice, and the card is kept (FOUND_ISSUES 42)', async (p) => {
    const menu = await retranslateMenu(page, blockCard);
    const claude = menu.locator('div.mt-1', { has: page.locator('p', { hasText: /^Claude/ }) }).getByRole('button').first();
    await claude.click();
    await within(10_000, 'the notice', page.getByText('Add one in Settings before translating.').waitFor());
    await p.noRequest('no Claude key');
  });

  // The third block fails. It was answered HTTP 500 until lane B2, which
  // retries a 500 and then falls back to the other models (busy-fallback,
  // below): a failure that does neither, HTTP 400, keeps what this scenario
  // and batch-again are about, one failed block in a batch.
  await scenario('batch', 'the matn\'s margin held → Translate all… (the proposal) → Translate all: one held request per block of the range, in order; the third answered HTTP 400', async (p) => {
    await proposeBatch(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await p.state('the proposal');
    await page.getByRole('button', { name: 'Translate all', exact: true }).click();
    const answers = [
      answer([{ type: 'hadith', arabic: HADITH_QUOTE, english: '', reference: 'Riyad as-Salihin 1' }], { prompt: 610, candidates: 70 }),
      answer([prose(TEXTS[5], 'The first commentary: a test sentence, not from a real book.')], { prompt: 620, candidates: 80, cached: 0 }),
      geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT'),
    ];
    for (const [i, canned] of answers.entries()) {
      const held = await p.request(`block ${i + 1} of 3`);
      await p.state(`block ${i + 1} of 3 held`);
      await held.respond(canned);
    }
    await within(20_000, 'the batch finishing', page.getByText(/^Finished — /).waitFor());
  });

  // Until FOUND_ISSUES 41 the failed card was served from the cache here too,
  // so the batch sent nothing. Now the two complete blocks come from the cache
  // and only the failed block (block 7) is requested again; since lane B2 its
  // success removes the failed card (FOUND_ISSUES 57.1).
  await scenario('batch-again', 'Translate all… → Translate all again: the two complete blocks from the cache; the HTTP 400 block requested again (FOUND_ISSUES 41) and answered, its failed card removed (FOUND_ISSUES 57.1)', async (p) => {
    await page.getByRole('button', { name: 'Dismiss' }).last().click().catch(() => {});
    await proposeBatch(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Translate all', exact: true }).click();
    const held = await p.request('block 7, the failed one');
    await held.respond(answer([prose(TEXTS[6], 'The second commentary: translated after the failure.')], { prompt: 630, candidates: 80, cached: 0 }));
    await within(20_000, 'the batch finishing', page.getByText(/^Finished — /).waitFor());
  });

  // Lane B2: a busy model, through the real reader. The default profile's
  // model, Flash Lite 3.5, answers 503 "high demand" three times (the first
  // try and its two retries, after waits of about 1 s and 2 s), and the
  // fallback asks Flash 3.8, which answers. The card names Flash 3.8 and says
  // why; it is stored under Flash Lite 3.5's cache key. The 503 body is
  // Gemini's documented UNAVAILABLE error with the message the owner saw.
  await scenario('busy-fallback', 'block 12 → Translate, answered HTTP 503 "high demand" three times on Flash Lite 3.5, then the fallback\'s request to Flash 3.8 answered: the card names Flash 3.8, with the note why', async (p) => {
    const before = await cardsOf(page);
    await select(page, ...wholeBlock(11));
    await railTranslate(page).click();
    const busy = geminiError(
      503,
      'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
      'UNAVAILABLE',
    );
    for (let attempt = 1; attempt <= 3; attempt++) {
      const held = await p.request(`Flash Lite 3.5, try ${attempt} of 3`);
      await held.respond(busy);
    }
    const held = await p.request('Flash 3.8, the fallback');
    await held.respond(blockAnswer(11, 'The twelfth: answered by the fallback model.', { prompt: 640, candidates: 40 }));
    await untilCards(page, 'the fallback card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
    await within(10_000, 'the note', page.getByText('Flash Lite 3.5 was busy, so Flash 3.8 answered.').first().waitFor());
  });
}

async function noKeyGroup(scenario, { page }) {
  await scenario('no-key', 'no key: the banner; block 1 selected → Translate: the notice, no request, no card', async (p) => {
    await select(page, ...wholeBlock(0));
    await railTranslate(page).click();
    await within(10_000, 'the notice', page.getByText('Add one in Settings before translating.').waitFor());
    await p.noRequest('no key');
  });
  await scenario('no-key-dismiss', 'the notice\'s Dismiss', async () => {
    const notice = page.locator('p', { hasText: 'Add one in Settings before translating.' });
    await notice.getByRole('button', { name: 'Dismiss' }).click();
    await within(10_000, 'the notice gone', notice.waitFor({ state: 'detached' }));
  });
  await scenario('no-key-batch', 'no key: the matn\'s margin → Translate all… → Translate all: every block refused, the notice again', async (p) => {
    await proposeBatch(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Translate all', exact: true }).click();
    await within(20_000, 'the batch finishing', page.getByText(/^Finished — /).waitFor());
    await p.noRequest('no key');
  });
}

const singleBlockGroup = (id, through, english) => async (scenario, { page }) => {
  await scenario(id, through, async (p) => {
    await select(page, ...wholeBlock(2));
    await railTranslate(page).click();
    const held = await p.request('the translation');
    await held.respond(blockAnswer(2, english, { prompt: 650, candidates: 60 }));
    await untilCards(page, 'the card', (rows) => rows.some((row) => row.status !== 'loading'));
  });
};

async function versesGroup(scenario, { page, nextLoad }) {
  await scenario('verse-by-place', 'blocks 1–3 → Translate, answered with the verse segment given another verse’s reference (14:3) and the third block’s words typed as a verse (14:2); quran.com answered from the committed muṣḥaf: the card shows 14:2, verified, under the verse’s words, and the third segment its Arabic with no English and the note that its words do not match 14:2 (FOUND_ISSUES 119); its coverage is measured after enrichment (122)', async (p) => {
    await select(page, ...THREE_BLOCKS);
    await railTranslate(page).click();
    const held = await p.request('the translation');
    await held.respond(answer([
      prose(TEXTS[0].slice('الفقرة '.length), 'The first test sentence, not from a real book.'),
      { type: 'quran', arabic: VERSE, english: '', reference: '14:3' },
      { type: 'quran', arabic: TEXTS[2].slice(0, TEXTS[2].indexOf('،')), english: '', reference: '14:2' },
    ], { cached: 0 }));
    await untilCards(page, 'the complete card', (rows) => rows.some((row) => row.status === 'complete'));
  });

  // FOUND_ISSUES 132: part of a verse. The opening of 14:2 (its words up to
  // «ٱلۡأَرۡضِۗ», nine of fifteen) selected and answered as a verse segment.
  // Asserted on every run, not only recorded: the stored segment has no
  // English and keeps the verse's text and quran.com's English in
  // `wholeVerse`; closed (the default) the card shows the part note and none
  // of that English; opened, the heading, the sentence, the verse's muṣḥaf
  // text and its English; closed again, as before; the taps store nothing.
  const partOfVerse = VERSE.slice(0, VERSE.indexOf('وَوَيۡلࣱ')).trim();
  const verseEnglish = 'P-check English of 14:2';
  await scenario('verse-part', 'the first nine words of 14:2 selected → Translate, answered as a verse segment for 14:2: the card shows those words, "Part of 14:2. The English of the whole verse is not shown under part of it." and a "Show the full verse" button, none of the verse\'s English; tapped: "The whole of Qurʾān 14:2", the sentence that it is the whole verse the words are part of and not a translation of them, the muṣḥaf\'s text and quran.com\'s English, the button now "Hide the full verse"; tapped again: as before. The stored card is the same row before and after the taps', async (p) => {
    const where = 'verse-part';
    await select(page, [1, 0], [1, partOfVerse.length]);
    await railTranslate(page).click();
    const held = await p.request('the translation');
    await held.respond(answer([{ type: 'quran', arabic: partOfVerse, english: '', reference: '14:2' }], { cached: 0 }));
    const rows = await untilCards(page, 'the card for part of 14:2', (all) => all.some((row) => row.status === 'complete' && row.segments?.some((s) => s.partOf === '14:2')));
    const made = rows.find((row) => row.segments?.some((s) => s.partOf === '14:2'));
    const segment = made.segments.find((s) => s.partOf === '14:2');
    if (segment.english !== '' || segment.source !== undefined) harnessFail(where, `the part's own English or source is set: ${segment.english} / ${segment.source}`);
    if (segment.wholeVerse?.english !== verseEnglish || segment.wholeVerse?.arabic !== VERSE) harnessFail(where, `the part does not keep the whole verse: ${JSON.stringify(segment.wholeVerse)}`);
    const note = 'Part of 14:2. The English of the whole verse is not shown under part of it.';
    const heading = 'The whole of Qurʾān 14:2';
    const sentence = 'This is the whole verse the quoted words are part of, in its published English.';
    const shown = card(page, made.id);
    const show = shown.getByRole('button', { name: 'Show the full verse', exact: true });
    const hide = shown.getByRole('button', { name: 'Hide the full verse', exact: true });
    const closedOn = async (when) => {
      const text = await shown.innerText();
      for (const hidden of [verseEnglish, heading, sentence]) if (text.includes(hidden)) harnessFail(where, `${when}, the card shows «${hidden}»`);
      if (!text.includes(note)) harnessFail(where, `${when}, the part note is not on the card`);
      if (text.includes('Translation unavailable')) harnessFail(where, `${when}, the card says "Translation unavailable"`);
      if ((await show.getAttribute('aria-expanded')) !== 'false') harnessFail(where, `${when}, the button does not say it is closed`);
    };
    await within(10_000, 'the toggle on the card', show.waitFor());
    const box = await show.boundingBox();
    if (!box || layoutPx(box.height) < 44) harnessFail(where, `the toggle is ${box?.height} px high: under a finger's 44`);
    await closedOn('before any tap');
    const before = await cardsOf(page);
    await p.state('closed, as the card is made');

    await show.click();
    await within(10_000, 'the whole verse', hide.waitFor());
    const open = await shown.innerText();
    for (const expected of [heading, sentence, verseEnglish, note, 'quran.com']) if (!open.includes(expected)) harnessFail(where, `opened, the card does not show «${expected}»`);
    if ((await shown.locator('[data-whole-verse] [lang="ar"]').innerText()).trim() !== VERSE.trim()) harnessFail(where, 'opened, the muṣḥaf\'s text of 14:2 is not shown');
    if ((await hide.getAttribute('aria-expanded')) !== 'true') harnessFail(where, 'opened, the button does not say so');
    await p.state('opened');

    await hide.click();
    await within(10_000, 'the toggle closed again', show.waitFor());
    await closedOn('closed again');
    if (JSON.stringify(await cardsOf(page)) !== JSON.stringify(before)) harnessFail(where, 'opening and closing the whole verse changed a stored card');

    const opened = async (target) => {
      const again = target.getByRole('button', { name: 'Show the full verse', exact: true });
      if (await again.count()) await again.click();
      await target.getByText(verseEnglish).waitFor();
      return target.locator('[data-whole-verse]');
    };
    await photograph(page, made.id, 'whole-verse-closed');
    await photograph(page, made.id, 'whole-verse-open', opened);
    await photographOtherLayouts(page, nextLoad, made.id, 'whole-verse-closed');
    await photographOtherLayouts(page, nextLoad, made.id, 'whole-verse-open', opened);
  });

  // FOUND_ISSUES 133: a verse left in the model's prose. Blocks 1–2 answered
  // as one prose segment whose English renders 14:2 within the sentence. The
  // verse is vocalised (a marked quotation) and the prose has more than four
  // other words, so the prose stays, 14:2's verified segment follows it, and
  // since the book does not bracket the verse no span can be found: the whole
  // English is marked as the model's, with the label. Asserted on every run.
  await scenario('model-wording', 'blocks 1–2 → Translate, answered as one prose segment rendering 14:2 inside its sentence: the card keeps the model\'s English, marked as the model\'s (a dashed line beside it, in italics) with "Dashed line: this English is the model\'s and may hold its own wording of 14:2; verified translation below.", and 14:2\'s verified English after it', async (p) => {
    const where = 'model-wording';
    await select(page, [0, 'الفقرة '.length], [1, VERSE.length]);
    await railTranslate(page).click();
    const held = await p.request('the translation');
    const modelEnglish = 'The first test sentence, not from a real book, then: To Allah belongs whatever is in the heavens and the earth.';
    await held.respond(answer([prose(`${TEXTS[0].slice('الفقرة '.length)}\n\n${VERSE}`, modelEnglish)], { cached: 0 }));
    const rows = await untilCards(page, 'the card with the woven verse', (all) => all.some((row) => row.status === 'complete' && row.segments?.some((s) => s.modelWording)));
    const made = rows.find((row) => row.segments?.some((s) => s.modelWording));
    const segment = made.segments.find((s) => s.modelWording);
    if (segment.type !== 'prose' || segment.english !== modelEnglish) harnessFail(where, `the marked segment is not the model's prose as it came: ${segment.type} / ${segment.english}`);
    if (JSON.stringify(segment.modelWording) !== JSON.stringify([{ kind: 'quran', name: '14:2', where: 'below' }])) harnessFail(where, `the marks are ${JSON.stringify(segment.modelWording)}`);
    const label = "Dashed line: this English is the model's and may hold its own wording of 14:2; verified translation below.";
    const shown = card(page, made.id);
    await within(10_000, 'the label', shown.getByText(label).waitFor());
    const marked = shown.locator('[data-model-wording="whole"]');
    if ((await marked.count()) !== 1 || !(await marked.innerText()).includes(modelEnglish)) harnessFail(where, 'the model\'s English is not marked as a whole');
    const style = await marked.evaluate((el) => ({ italic: getComputedStyle(el).fontStyle, border: getComputedStyle(el).borderLeftStyle, described: el.getAttribute('aria-describedby') }));
    if (style.italic !== 'italic' || style.border !== 'dashed') harnessFail(where, `the mark is not italic with a dashed line: ${JSON.stringify(style)}`);
    if (!style.described || (await page.locator(`[id="${style.described}"]`).innerText()).trim() !== label) harnessFail(where, 'the mark is not described by its label');
    if (!(await shown.innerText()).includes('P-check English of 14:2')) harnessFail(where, 'the verse\'s verified English is not on the card');
    await p.state('the card');
    await photograph(page, made.id, 'model-wording');
  });
}

async function claudeGroup(scenario, { page, nextLoad, defaultProfile }) {
  const usage = { input: 1200, output: 300, cacheRead: 2048, cacheWrite: 400 };
  await scenario('claude-translate', 'a Claude profile, block 3 → Translate: one request (the strict emit_translation tool); the card\'s cost and usage; the session line "Claude: 1 · $…" and the cached tokens (withCloudRequest\'s cost sum and the provider\'s count)', async (p) => {
    await select(page, ...wholeBlock(2));
    await railTranslate(page).click();
    const held = await p.request('the translation');
    await held.respond(emitTool([prose(TEXTS[2], 'The third: a test sentence, translated by Claude.')], usage));
    await untilCards(page, 'the card', (rows) => rows.some((row) => row.status === 'complete'));
  });
  await scenario('claude-external-lookup', 'a Claude profile with allowExternalLookup (written, made active, the reader reloaded), block 4 → Translate: the research pass carries the web-search tool, then the structure pass with the research notes', async (p) => {
    await writeRows(page, { profiles: [{ ...defaultProfile, id: 'profile-p-check-claude-lookup', name: 'P: Claude, external lookup', providerId: 'anthropic', model: CLAUDE_MODEL, allowExternalLookup: true }] });
    await patchSettings(page, { activeProfileId: 'profile-p-check-claude-lookup' });
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
    await sleep(500);
    const before = await cardsOf(page);
    await select(page, ...wholeBlock(3));
    await railTranslate(page).click();
    const research = await p.request('the research pass');
    await research.respond(researchTurn({ input: 900, output: 120, cacheRead: 0, cacheWrite: 900 }));
    const structure = await p.request('the structure pass');
    await structure.respond(emitTool([prose(TEXTS[3], 'The fourth: researched, then translated.')], usage));
    await untilCards(page, 'the card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
  });
}

/** The book's explanation cards, by raw IndexedDB, in id order. */
const explanationsOf = async (page) => {
  const { explanationCards } = await dumpDatabase(page, ['explanationCards']);
  return explanationCards.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
};

// FOUND_ISSUES 114: Explain's reply cut off at its limit, as the reproduction
// harness measured on Sonnet 5.5 (2026-11-29): thinking, a tool call begun,
// none of its arguments, `stop_reason: max_tokens` at exactly the limit. Until
// then the card failed as "No structured explanation was returned"; now the
// request is retried once at the model's ceiling, and the second reply
// completes the explanation. Its own group, last, so the canned message ids of
// every group before it are as they were.
//
// Since the owner's order of 2026-12-02 ("Split Explain into a free Sources
// and a paid Explain") the run is: the rail's Sources makes a card with the
// search box prefilled from the selection, and nothing is asked of anyone;
// Search runs the free search (this build has no Worker, so turath.io and
// Shamela are out of reach and the card says so; the synthetic book itself is
// searched, and its other block with the phrase is quoted); then the card's
// Explain sends its one request, here cut off and retried.
//
// The profile is on Haiku since 2026-12-22, when the owner fixed Explain on
// Sonnet 5.6: both requests and the stored explanation must name Sonnet.
async function explainGroup(scenario, { page }) {
  const phrase = 'بيان لما سبق';
  const from = TEXTS[2].indexOf(phrase);
  await scenario('claude-explain-cut-off', `a Claude profile on Haiku, "${phrase}" in block 3 selected → the rail's Sources: a card with the search box prefilled, nothing sent; Search: turath.io and Shamela unreachable in this build, the book's other block with the phrase quoted, no request; the card's Explain: its one request answered with thinking and a tool call cut off at max_tokens (its limit 18,048: room for thinking), then the one retry at the ceiling (128,000) answered with the explanation: the card's explanation complete, citing its quote, its cost the two replies'`, async (p) => {
    await select(page, [2, from], [2, from + phrase.length]);
    await page.getByRole('toolbar', { name: 'Actions for the selected text' })
      .getByRole('button', { name: 'Sources — what the books say about this phrase' }).click();
    const box = page.getByLabel(/Search for \(one phrase per line/);
    await box.waitFor();
    const prefilled = await box.inputValue();
    if (prefilled.replace(/[ً-ٰٟ]/g, '') !== phrase) harnessFail('claude-explain-cut-off', `the search box holds «${prefilled}», the selection «${phrase}» expected`);
    // The card's own Search: the reader's header has one too.
    const cardOf = page.locator('[data-card-id]').filter({ has: box });
    await cardOf.getByRole('button', { name: 'Search', exact: true }).click();

    const deadline = Date.now() + 20_000;
    const sourcesCard = async () => (await explanationsOf(page)).find((row) => row.kind === 'sources');
    let card = await sourcesCard();
    while (!card || card.status !== 'complete') {
      if (Date.now() > deadline) throw new Error(`timed out waiting for the search: ${card?.status}`);
      await sleep(100);
      card = await sourcesCard();
    }
    const quote = card.quotes?.[0];
    if (!quote || !quote.arabic.includes(phrase) || quote.ref.sourceId !== 'own-books' || quote.ref.bookId !== 616161) {
      harnessFail('claude-explain-cut-off', `the quote is not the own book's sentence: ${JSON.stringify(quote?.ref ?? null)}`);
    }
    if (!(card.sourceNotes ?? []).some((note) => note.startsWith('Shamela failed'))) {
      harnessFail('claude-explain-cut-off', `the card does not say Shamela was out of reach: ${JSON.stringify(card.sourceNotes)}`);
    }

    await page.getByRole('button', { name: 'Explain (Claude, paid)' }).click();
    const limitOf = (held) => held.described.body?.max_tokens;
    const first = await p.request('the explanation');
    const modelOf = (held) => held.described.body?.model;
    if (modelOf(first) !== CLAUDE_MODEL) harnessFail('claude-explain-cut-off', `the explanation was asked of ${modelOf(first)}, ${CLAUDE_MODEL} expected whatever the profile's model`);
    if (limitOf(first) !== 18_048) harnessFail('claude-explain-cut-off', `the explanation's limit is ${limitOf(first)}, 18,048 expected`);
    const asked = String(first.described.body?.messages?.[0]?.content ?? '');
    if (!asked.includes(`<quote n="1"`) || !asked.includes(quote?.arabic ?? '\u0000')) harnessFail('claude-explain-cut-off', 'the request does not carry the card\'s quote, numbered');
    await first.respond(anthropicStream({
      model: CLAUDE_MODEL,
      blocks: [
        { type: 'thinking', deltas: ['sig_p_thinking'] },
        { type: 'tool_use', id: 'toolu_p_explain', name: 'emit_explanation', deltas: [''] },
      ],
      stop: 'max_tokens',
      usage: { input: 1000, output: 18_048, cacheRead: 0, cacheWrite: 0 },
    }));
    const retry = await p.request('the retry at the ceiling');
    if (modelOf(retry) !== CLAUDE_MODEL) harnessFail('claude-explain-cut-off', `the retry was asked of ${modelOf(retry)}, ${CLAUDE_MODEL} expected`);
    if (limitOf(retry) !== 128_000) harnessFail('claude-explain-cut-off', `the retry's limit is ${limitOf(retry)}, 128,000 expected`);
    await retry.respond(anthropicStream({
      model: CLAUDE_MODEL,
      blocks: [
        { type: 'thinking', deltas: ['sig_p_thinking'] },
        {
          type: 'tool_use',
          id: 'toolu_p_explain',
          name: 'emit_explanation',
          deltas: pieces(JSON.stringify({ explanation: 'A synthetic explanation for check P, after the retry [1].' }), 40),
        },
      ],
      stop: 'tool_use',
      usage: { input: 1000, output: 19_000, cacheRead: 0, cacheWrite: 0 },
    }));
    let explanation = (await sourcesCard())?.explanations?.[0];
    while (!explanation || explanation.status === 'loading') {
      if (Date.now() > deadline + 20_000) throw new Error('timed out waiting for the explanation');
      await sleep(100);
      explanation = (await sourcesCard())?.explanations?.[0];
    }
    if (explanation.status !== 'complete') harnessFail('claude-explain-cut-off', `the explanation is ${explanation.status}: ${explanation.errorKind}: ${explanation.error}`);
    if (explanation.usage?.outputTokens !== 18_048 + 19_000) harnessFail('claude-explain-cut-off', `output tokens ${explanation.usage?.outputTokens}, the two replies' expected`);
    if (explanation.text !== 'A synthetic explanation for check P, after the retry [1].' || explanation.removedCitations !== 0) {
      harnessFail('claude-explain-cut-off', `the explanation is not the reply's, its [1] kept: ${JSON.stringify(explanation.text)}`);
    }
    await p.state('the Sources card with its explanation');
  });
}

// The on-device profile with Experimental features off (2026-11-30). Recorded,
// and asserted on every run: the stored profile still says on-device, so the
// switch turned on again brings it back as it was.
async function parkedGroup(scenario, { page }) {
  await scenario('offline-parked', 'block 3 → Translate on a profile set to the on-device model with Experimental features off: the request goes to Gemini’s default model and the card is a Gemini card (runnableProvider); the stored profile keeps its on-device setting', async (p) => {
    await select(page, ...wholeBlock(2));
    await railTranslate(page).click();
    const held = await p.request('the translation');
    await held.respond(blockAnswer(2, 'The third: parked on-device profile', { prompt: 650, candidates: 60 }));
    await untilCards(page, 'the card', (rows) => rows.some((row) => row.status !== 'loading'));
    const { profiles } = await dumpDatabase(page, ['profiles']);
    const stored = profiles.find((row) => row.id === 'profile-p-check-offline');
    if (stored?.providerId !== 'offline' || stored?.model !== 'opus-mt-ar-en') {
      harnessFail('offline-parked', `the stored profile is ${stored?.providerId} / ${stored?.model}, not offline / opus-mt-ar-en`);
    }
  });
}

async function offlineGroup(scenario, { page, nextLoad, network }) {
  await scenario('offline-no-bundle', 'a profile on the on-device model, the bundled English refused (HTTP 404): no key asked for, no model request, a plain Error mapped by translate itself to errorKind api', async (p) => {
    network.refuseBundledEnglish = true;
    await select(page, ...wholeBlock(2));
    await railTranslate(page).click();
    await untilCards(page, 'the failed card', (rows) => rows.some((row) => row.status === 'error'));
    await p.noRequest('on device');
  });
  await scenario('offline', 'the bundled English served again and the reader reloaded (loadQuranEnglish keeps its first answer for the page); block 4 → Translate: the model\'s download refused, OfflineProvider\'s own error', async (p) => {
    network.refuseBundledEnglish = false;
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
    await sleep(500);
    const before = await cardsOf(page);
    await select(page, ...wholeBlock(3));
    await railTranslate(page).click();
    await untilCards(page, 'the failed card', (rows) => newCards(before, rows).some((row) => row.status === 'error'));
    await p.noRequest('on device');
  });
}

/**
 * A sharḥ of Bukhārī with a synthetic collection imported, translated three
 * times; once with canned Gemini answers and once with canned Claude ones,
 * the same segments, so the two records side by side are the proof that the
 * card path cannot tell the providers apart (plan, R16). Each answer has one
 * `hadith` segment: (a) a matn with no reference; (b) the same matn cited as
 * «Ṣaḥīḥ al-Bukhārī 9999», far from where the dataset has it; (b2) cited as
 * «Ṣaḥīḥ al-Bukhārī 5», within ten of it; (b3) cited from a collection not
 * imported («Ṣaḥīḥ Muslim 9999»); (c) a wording two invented ḥadīth share,
 * no reference; (c2) the same wording citing «Ṣaḥīḥ Muslim 5», which was not
 * searched, so the old reference path runs (owner's answers of 2026-11-22).
 * The sunnah.com key is set throughout, and none of (a)–(c) may reach it.
 * (c2) may: its fallback is checked on the card instead, as the sunnah.com note
 * the reference path writes when a key is set. In the plain build no request is
 * sent at all (WebHttpClient refuses the proxy-only host before fetching,
 * ProxyUnavailableError, and fetchHadith returns null); a shell with
 * VITE_PROXY_URL or PROXY_URL set would send one, which the route aborts. The
 * `hadiths` store stays empty.
 */
function sharhGroup(provider) {
  const respond = (segments) => (provider === 'anthropic'
    ? emitTool(segments, { input: 1100, output: 260, cacheRead: 1024, cacheWrite: 0 })
    : answer(segments, { prompt: 620, candidates: 110 }));
  const hadith = (arabic, reference) => ({ type: 'hadith', arabic, english: '', reference });
  return async (scenario, { page, context, nextLoad }) => {
    const sunnahRequests = [];
    context.on('request', (request) => { if (isSunnahUrl(request.url())) sunnahRequests.push(request.url()); });
    // `part`: the ḥadīth segment holds part of a verified ḥadīth (FOUND_ISSUES
    // 115). Asserted on every run, not only recorded: it carries no English,
    // its note ends with the part note, and the card shows that note with no
    // "Translation unavailable" box, which would read as a lookup that failed.
    const once = async (id, through, blockIndex, segments, { note = null, part = null, sunnahAllowed = false } = {}) => {
      const sunnahBefore = sunnahRequests.length;
      await scenario(`sharh-${provider}-${id}`, through, async (p) => {
        const before = await cardsOf(page);
        await select(page, ...wholeBlock(blockIndex));
        await railTranslate(page).click();
        const held = await p.request('the translation');
        await held.respond(respond([prose(TEXTS[blockIndex], 'A test sentence (check P, sharḥ group).'), ...segments]));
        await untilCards(page, 'the card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
        const made = newCards(before, await cardsOf(page)).find((row) => row.status === 'complete');
        const segment = made?.segments?.find((s) => s.type === 'hadith');
        if (note && !segment?.note?.startsWith(note)) harnessFail(`sharh-${provider}-${id}`, `the ḥadīth's note is not the reference path's: ${segment?.note}`);
        if (part) {
          const where = `sharh-${provider}-${id}`;
          if (segment?.english !== '') harnessFail(where, `part of a ḥadīth carries English: ${segment?.english}`);
          if (segment?.source !== undefined) harnessFail(where, `part of a ḥadīth names a source for English it does not show: ${segment?.source}`);
          if (!segment?.note?.endsWith(part)) harnessFail(where, `the ḥadīth's note does not end with the part note: ${segment?.note}`);
          if (segment?.arabic !== segments[0].arabic) harnessFail(where, `the ḥadīth's Arabic is not the quoted words: ${segment?.arabic}`);
          const shown = card(page, made.id);
          await within(10_000, 'the part note on the card', shown.getByText(part, { exact: false }).first().waitFor());
          if (await shown.getByText('Translation unavailable').count()) harnessFail(where, 'the card words part of a ḥadīth as "Translation unavailable"');
          await photograph(page, made.id, `part-of-hadith-${provider}-${id}`);
        }
      });
      const asked = sunnahRequests.length - sunnahBefore;
      if (asked !== 0 && !sunnahAllowed) harnessFail(`sharh-${provider}-${id}`, `${asked} request(s) reached sunnah.com`);
    };
    await once('no-reference', 'block 3 → Translate: a ḥadīth segment with no reference, found by its text in the synthetic Bukhārī (self-healing its index): its English, "Ṣaḥīḥ al-Bukhārī" with no number and the by-text note', 2, [hadith(SYNTHETIC_MATN, null)]);
    await once('wrong-number', 'block 1 → Translate: the same matn cited «Ṣaḥīḥ al-Bukhārī 9999», far from its place in the dataset: the English by text, "Ṣaḥīḥ al-Bukhārī" with no number, and "The model cited …"', 0, [hadith(SYNTHETIC_MATN, 'Ṣaḥīḥ al-Bukhārī 9999')]);
    await once('near-number', 'block 10 → Translate: the same matn cited «Ṣaḥīḥ al-Bukhārī 5», within ten of its place: the English by text under the model\'s citation, no by-text note', 9, [hadith(SYNTHETIC_MATN, 'Ṣaḥīḥ al-Bukhārī 5')]);
    await once('other-collection', 'block 4 → Translate: the same matn, the model citing «Ṣaḥīḥ Muslim 9999» (not imported): found by text in Bukhārī all the same, the collection name, and "The model cited …"', 3, [hadith(SYNTHETIC_MATN, 'Ṣaḥīḥ Muslim 9999')]);
    await once('ambiguous', 'block 9 → Translate: a wording two invented ḥadīth share: no English, the ambiguity note naming the collection (no number: not citable)', 8, [hadith(SYNTHETIC_SHARED, null)]);
    await once('ambiguous-cited-elsewhere', 'block 11 → Translate: the same wording citing «Ṣaḥīḥ Muslim 5», not searched: the ambiguity does not end it, the old reference path runs and gives the sunnah.com note (a key is set; the plain build refuses the proxy-only host, and with a proxy set the request is aborted)', 10, [hadith(SYNTHETIC_SHARED, 'Ṣaḥīḥ Muslim 5')], { note: 'No verified English translation was retrieved from sunnah.com', sunnahAllowed: true });
    // docs/plans/hadith-short-quote.md, step 3: three words, too few for the
    // text search, found from the citation. Blocks 6 and 12 have no other
    // scenario, so no card here is a cache hit of another.
    await once('short-quote', 'block 6 → Translate: three words of the fourth invented entry, cited «Ṣaḥīḥ al-Bukhārī 200», far past it: found as a short quotation in the whole synthetic collection; the three words with NO English (FOUND_ISSUES 115: they are part of that ḥadīth; until then its whole English stood under them), "Ṣaḥīḥ al-Bukhārī" with no number, the short-quotation note, "The model cited …" and the part note; no "Translation unavailable"; no sunnah.com request', 5, [hadith(SHORT_QUOTE, 'Ṣaḥīḥ al-Bukhārī 200')], { note: 'Identified by a short quotation', part: PART_OF_BUKHARI });
    await once('short-quote-ambiguous', 'block 12 → Translate: three words the third and fifth invented entries share, cited «Ṣaḥīḥ al-Bukhārī 4»: two ḥadīth hold them, which does not end the card (the owner\'s answer, 2026-11-23): sunnah.com gets its turn (refused by the plain build, as above) and the old exact-number rule finds the words not at 4, so no English and the short-quotation ambiguity note', 11, [hadith(SHORT_SHARED, 'Ṣaḥīḥ al-Bukhārī 4')], { note: 'These few words occur in more than one ḥadīth', sunnahAllowed: true });
    // Step 4: a long matn the collection does not have, cited at a number it
    // does: the note says what the import found there, not "a key is
    // needed" (a key is set in this group, so no key sentence either).
    await once('imported-miss', 'block 7 → Translate: an invented matn found nowhere in the synthetic Bukhārī, cited «Ṣaḥīḥ al-Bukhārī 3»: no English, and the note that the imported collection matched nothing and the ḥadīth at and around 3 (up to ten either side) are different ones', 6, [hadith(UNMATCHED_MATN, 'Ṣaḥīḥ al-Bukhārī 3')], { note: 'No ḥadīth in the imported Ṣaḥīḥ al-Bukhārī matched this text, and the ḥadīth at and around number 3 (up to 10 either side) are different ones.', sunnahAllowed: true });
    // FOUND_ISSUES 115, the text search's side of it: nine of a ḥadīth's
    // eighteen words. Block 8 has no other scenario in this group. It is the
    // last of the translations, so no earlier scenario's record holds its card.
    await once('part-by-text', 'block 8 → Translate: the first nine of the second invented entry\'s eighteen words, cited «Ṣaḥīḥ al-Bukhārī 5», within ten of it: found by its text, half of the matn, so the nine words with NO English under the model\'s citation and the part note alone; no "Translation unavailable"; no sunnah.com request', 7, [hadith(SYNTHETIC_PART, 'Ṣaḥīḥ al-Bukhārī 5')], { note: PART_OF_BUKHARI, part: PART_OF_BUKHARI });
    const { hadiths } = await dumpDatabase(page, ['hadiths']);
    if ((hadiths ?? []).length > 0) harnessFail(`sharh-${provider}`, `${hadiths.length} row(s) in the hadiths store: the imported English must never be cached there`);

    // FOUND_ISSUES 128 (the owner's request, 2026-11-28): the whole ḥadīth's
    // verified English one tap away, on the part-by-text card just made.
    // Asserted on every run, not only recorded: the part's segment keeps the
    // invented entry's English in `wholeHadith` and none in `english`; closed
    // (the default) the card shows none of it; opened it shows the heading
    // naming the ḥadīth with no number, the found-in sentence, the dataset's
    // attribution and that English; closed again it is gone; and the taps
    // store nothing and send nothing.
    await scenario(`sharh-${provider}-whole-hadith`, 'the part-by-text card\'s "Show the full ḥadīth": closed by default (the nine words, the part note, the button, none of the entry\'s English); tapped: "The whole of a ḥadīth of Ṣaḥīḥ al-Bukhārī" (no number), the sentence that it is the ḥadīth the words were found in and not a translation of them, "sunnah.com (via hadith-json)", the second invented entry\'s Arabic (read from the imported collection when opened, never stored) and its English, the button now "Hide the full ḥadīth"; tapped again: as before. No request, and the stored cards are the same rows before and after', async (p) => {
      const where = `sharh-${provider}-whole-hadith`;
      const before = await cardsOf(page);
      const made = before.find((row) => row.segments?.some((s) => s.type === 'hadith' && s.arabic === SYNTHETIC_PART && s.partOf));
      const segment = made?.segments.find((s) => s.arabic === SYNTHETIC_PART);
      if (!made) throw new Error('no card holds the nine words as part of a ḥadīth');
      if (segment.english !== '' || segment.source !== undefined) harnessFail(where, `the part's own English or source is set: ${segment.english} / ${segment.source}`);
      if (segment.wholeHadith?.english !== WHOLE_HADITH_ENGLISH || segment.wholeHadith?.source !== 'hadith-json') {
        harnessFail(where, `the part does not keep the whole ḥadīth's imported English: ${JSON.stringify(segment.wholeHadith)}`);
      }
      const shown = card(page, made.id);
      const show = shown.getByRole('button', { name: 'Show the full ḥadīth', exact: true });
      const hide = shown.getByRole('button', { name: 'Hide the full ḥadīth', exact: true });
      const closedOn = async (when) => {
        const text = await shown.innerText();
        for (const hidden of [WHOLE_HADITH_ENGLISH, WHOLE_HADITH_HEADING, WHOLE_HADITH_SENTENCE]) {
          if (text.includes(hidden)) harnessFail(where, `${when}, the card shows «${hidden}»`);
        }
        if ((await shown.locator('[data-whole-hadith] p[lang="ar"]').count()) !== 0) harnessFail(where, `${when}, the whole ḥadīth's Arabic is on the card`);
        if (!text.includes(PART_OF_BUKHARI)) harnessFail(where, `${when}, the part note is not on the card`);
        if (text.includes('Translation unavailable')) harnessFail(where, `${when}, the card says "Translation unavailable"`);
        if ((await show.getAttribute('aria-expanded')) !== 'false') harnessFail(where, `${when}, the button does not say it is closed`);
      };
      await within(10_000, 'the toggle on the card', show.waitFor());
      const box = await show.boundingBox();
      if (!box || layoutPx(box.height) < 44) harnessFail(where, `the toggle is ${box?.height} px high: under a finger's 44`);
      await closedOn('before any tap');
      await p.state('closed, as the card is made');

      await show.click();
      await within(10_000, 'the whole ḥadīth', hide.waitFor());
      // The owner's answer 1c of 2026-12-03 (DECISIONS, "Fix batch 3", 128):
      // the whole ḥadīth's Arabic, read from the imported collection when the
      // toggle opens (the second invented entry is `SYNTHETIC_MATN`), never
      // stored. Waited for, since it is read after the tap.
      await within(10_000, 'the whole ḥadīth\'s Arabic', shown.locator('[data-whole-hadith] p[lang="ar"]').getByText(SYNTHETIC_MATN, { exact: true }).waitFor());
      const open = await shown.innerText();
      for (const expected of [WHOLE_HADITH_HEADING, WHOLE_HADITH_SENTENCE, HADITH_JSON_CHIP, SYNTHETIC_MATN, WHOLE_HADITH_ENGLISH, PART_OF_BUKHARI]) {
        if (!open.includes(expected)) harnessFail(where, `opened, the card does not show «${expected}»`);
      }
      // The dataset's position (2) is not a citable number: the heading is
      // the collection's name alone.
      if ((await shown.getByText(WHOLE_HADITH_HEADING, { exact: true }).count()) !== 1) harnessFail(where, 'the heading is not the collection\'s name alone');
      if ((await hide.getAttribute('aria-expanded')) !== 'true') harnessFail(where, 'opened, the button does not say so');
      await p.state('opened');

      await hide.click();
      await within(10_000, 'the toggle closed again', show.waitFor());
      await closedOn('closed again');
      if (JSON.stringify(await cardsOf(page)) !== JSON.stringify(before)) harnessFail(where, 'opening and closing the whole ḥadīth changed a stored card');

      // P_SCREENSHOTS only (see `photograph`): closed and open, at both
      // sizes, in each size's own layout and then in the other one.
      const opened = async (target) => {
        const again = target.getByRole('button', { name: 'Show the full ḥadīth', exact: true });
        if (await again.count()) await again.click();
        await target.getByText(WHOLE_HADITH_ENGLISH).waitFor();
        await target.locator('[data-whole-hadith] p[lang="ar"]').waitFor();
        return target.locator('[data-whole-hadith]');
      };
      await photograph(page, made.id, `whole-hadith-closed-${provider}`);
      await photograph(page, made.id, `whole-hadith-open-${provider}`, opened);
      await photographOtherLayouts(page, nextLoad, made.id, `whole-hadith-closed-${provider}`);
      await photographOtherLayouts(page, nextLoad, made.id, `whole-hadith-open-${provider}`, opened);
    });

    // Step T1: the matn tapped. Its book-scoped reference finds nothing by
    // number, so the sheet looks for it by text in the book's collection and
    // shows that English. dorar's lookup (aborted) still writes its row, and
    // that row must carry no English: the import is never cached.
    await scenario(`sharh-${provider}-tap`, 'the matn tapped: the sheet finds it by text in the synthetic Bukhārī and shows its English, "identified by its text"; the hadiths row dorar\'s lookup writes carries no English', async () => {
      const matn = page.locator('[data-entity-id="entity-hadith"]');
      await centre(page, matn);
      await matn.click();
      const sheet = page.getByRole('dialog').last();
      await within(20_000, 'the sheet\'s English', sheet.getByText('identified by its text').waitFor());
      const shown = await sheet.innerText();
      if (!shown.includes(`Synthetic English ${SYNTHETIC_COLLECTION.length}`)) harnessFail(`sharh-${provider}-tap`, 'the sheet does not show the matched entry\'s English');
      const { hadiths: rows } = await dumpDatabase(page, ['hadiths']);
      if ((rows ?? []).some((row) => row.english)) harnessFail(`sharh-${provider}-tap`, 'a hadiths row carries English: the import was cached');
      await sheet.getByRole('button', { name: /close/i }).first().click();
      await within(10_000, 'the sheet closed', sheet.waitFor({ state: 'detached' }));
    });

    // FOUND_ISSUES 125 (the owner's order, 2026-11-29): a part the search
    // cannot stand behind offers the candidates to pick from instead of
    // "Show the full ḥadīth". The shared wording and the two words the third
    // entry adds after it: the third holds fourteen, the fifth twelve, so the
    // search chooses the third (not an ambiguity: over a tenth apart) but the
    // fifth is within two words. Block 5 (the matn, index 4) has no other
    // translation, and this is the group's last scenario, so no earlier
    // record holds this card. Asserted on every run: the stored part keeps no
    // whole ḥadīth and both candidates with their dataset English; closed, the
    // card shows neither English; a tap on the second shows its English as
    // "your choice" and stores the pick on this card alone; a reload shows it
    // still; a second tap clears it and the card is the row it was. No request.
    await scenario(`sharh-${provider}-hadith-choices`, 'block 5 → Translate: the shared wording and two words more of the third invented entry: chosen as the third, but the fifth matches within two words, so the part shows the candidates (two buttons, each "a ḥadīth of Ṣaḥīḥ al-Bukhārī", "position N in the file" and six of its own words) and no "Show the full ḥadīth"; the second tapped: its English under "…: your choice" and the picked-by-hand sentence, stored on the card; after a reload, still open; since 137 the pick is also the passage’s confirmation (one row, the book, the block, the words), so the card stored again as made, with no pick, as a retranslation over the same words stores it, shows it picked after a reload; tapped again: cleared, the confirmation gone, the stored card as it was made', async (p) => {
      const where = `sharh-${provider}-hadith-choices`;
      const before = await cardsOf(page);
      await select(page, ...wholeBlock(4));
      await railTranslate(page).click();
      const held = await p.request('the translation');
      await held.respond(respond([prose(TEXTS[4], 'A test sentence (check P, sharḥ group).'), hadith(CHOICES_QUOTE, null)]));
      await untilCards(page, 'the card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
      const made = newCards(before, await cardsOf(page)).find((row) => row.status === 'complete');
      const segment = made?.segments?.find((s) => s.type === 'hadith');
      if (!segment) throw new Error('the card has no ḥadīth segment');
      if (segment.english !== '' || segment.source !== undefined) harnessFail(where, `the part's own English or source is set: ${segment.english} / ${segment.source}`);
      if (segment.wholeHadith !== undefined) harnessFail(where, `an uncertain part keeps a whole ḥadīth behind the toggle: ${JSON.stringify(segment.wholeHadith)}`);
      if (segment.note !== UNCERTAIN_NOTE) harnessFail(where, `the note is not the uncertain part's: ${segment.note}`);
      const got = (segment.hadithChoices ?? []).map((choice) => `${choice.name}@${choice.position}: ${choice.english}`).join(' | ');
      const want = [3, 5].map((n) => `a ḥadīth of Ṣaḥīḥ al-Bukhārī@${n}: Narrated (synthetic): Synthetic English ${n}, written for check P; not a ḥadīth.`).join(' | ');
      if (got !== want) harnessFail(where, `the candidates are not the third and fifth entries: ${got}`);
      if (segment.hadithPicked !== undefined) harnessFail(where, `a new card has a pick: ${segment.hadithPicked}`);

      const shown = card(page, made.id);
      const buttons = shown.locator('[data-hadith-choice]');
      await within(10_000, 'the candidates on the card', buttons.first().waitFor());
      const closedOn = async (when) => {
        const text = await shown.innerText();
        for (const hidden of [CHOICE_ENGLISH(3), CHOICE_ENGLISH(5), PICKED_SENTENCE]) {
          if (text.includes(hidden)) harnessFail(where, `${when}, the card shows «${hidden}»`);
        }
        for (const expected of [UNCERTAIN_NOTE, CHOICES_PROMPT, 'position 3 in the file', 'position 5 in the file']) {
          if (!text.includes(expected)) harnessFail(where, `${when}, the card does not show «${expected}»`);
        }
        if (text.includes('Show the full ḥadīth')) harnessFail(where, `${when}, the card offers "Show the full ḥadīth"`);
        if (text.includes('Translation unavailable')) harnessFail(where, `${when}, the card says "Translation unavailable"`);
      };
      if ((await buttons.count()) !== 2) harnessFail(where, `${await buttons.count()} candidate buttons, not 2`);
      for (let i = 0; i < 2; i++) {
        const box = await buttons.nth(i).boundingBox();
        if (!box || box.height < 44) harnessFail(where, `candidate ${i + 1} is ${box?.height} px high: under a finger's 44`);
        if ((await buttons.nth(i).getAttribute('aria-pressed')) !== 'false') harnessFail(where, `candidate ${i + 1} says it is picked before any tap`);
      }
      await closedOn('before any tap');
      await p.state('the candidates, none picked');

      // FOUND_ISSUES 137: a confirmation is kept by the block that holds the
      // quoted words, and the invented reply's words are not block 5's. So
      // for this scenario block 5 is given them too, and put back at its end.
      const blockRow = (await dumpDatabase(page, ['blocks'])).blocks.find((b) => b.id === made.startBlockId);
      if (!blockRow) throw new Error('the card\'s block is not stored');
      await writeRows(page, { blocks: [{ ...blockRow, text: `${blockRow.text} ${CHOICES_QUOTE}` }] });
      await nextLoad();
      await page.reload();
      await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
      await within(10_000, 'the candidates after the reload', buttons.first().waitFor());

      await buttons.nth(1).click();
      await within(10_000, 'the picked ḥadīth', shown.getByText(CHOICE_ENGLISH(5)).waitFor());
      const open = await shown.innerText();
      for (const expected of [PICKED_HEADING, PICKED_SENTENCE, HADITH_JSON_CHIP, CHOICE_ENGLISH(5)]) {
        if (!open.includes(expected)) harnessFail(where, `picked, the card does not show «${expected}»`);
      }
      if (open.includes(CHOICE_ENGLISH(3))) harnessFail(where, 'picked, the card shows the other candidate\'s English as well');
      if ((await buttons.nth(1).getAttribute('aria-pressed')) !== 'true') harnessFail(where, 'the picked candidate does not say so');
      await untilCards(page, 'the pick stored', (rows) => rows.find((row) => row.id === made.id)?.segments?.find((s) => s.type === 'hadith')?.hadithPicked === 1);
      const others = (rows) => JSON.stringify(rows.filter((row) => row.id !== made.id));
      if (others(await cardsOf(page)) !== others(before)) harnessFail(where, 'picking changed another stored card');
      // FOUND_ISSUES 137: the pick is the passage's confirmation too.
      const confirmationsOf = async () => (await dumpDatabase(page, ['hadithConfirmations'])).hadithConfirmations;
      const until = Date.now() + 10_000;
      let confirmed = await confirmationsOf();
      while (confirmed.length === 0 && Date.now() < until) { await sleep(100); confirmed = await confirmationsOf(); }
      const row = confirmed[0];
      if (confirmed.length !== 1 || row.name !== 'a ḥadīth of Ṣaḥīḥ al-Bukhārī' || row.position !== 5 || row.bookId !== made.bookId ||
        row.key !== `${row.bookId}|${row.blockId}|${row.quote}` || !made.startBlockId || row.blockId !== made.startBlockId) {
        harnessFail(where, `the confirmation is not one row for the fifth entry, keyed by the book, the card's block and the words: ${JSON.stringify(confirmed.map(({ confirmedAt: _at, ...rest }) => rest))}`);
      }
      await p.state('the fifth entry picked');

      await nextLoad();
      await page.reload();
      await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
      await within(10_000, 'the pick after the reload', card(page, made.id).getByText(CHOICE_ENGLISH(5)).waitFor());
      await p.state('after a reload: still picked');

      // The card stored as it was made, with no pick on it, as a
      // retranslation over the same words stores its card: the passage's
      // confirmation shows it picked all the same.
      await writeRows(page, { cards: [made] });
      await nextLoad();
      await page.reload();
      await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
      await within(10_000, 'the confirmation on a card with no pick of its own', card(page, made.id).getByText(CHOICE_ENGLISH(5)).waitFor());
      if ((await card(page, made.id).locator('[data-hadith-choice="1"]').getAttribute('aria-pressed')) !== 'true') harnessFail(where, 'the confirmed candidate does not say it is picked');
      if ((await cardsOf(page)).find((r) => r.id === made.id)?.segments?.some((s) => s.hadithPicked !== undefined)) harnessFail(where, 'showing the confirmation wrote a pick onto the card');
      await p.state('a card over the same words with no pick: the confirmation shows');

      const again = card(page, made.id).locator('[data-hadith-choice]');
      await again.nth(1).click();
      await untilCards(page, 'the pick cleared', (rows) => {
        const row = rows.find((r) => r.id === made.id);
        return row !== undefined && row.segments.every((s) => !('hadithPicked' in s));
      });
      const cleared = (await cardsOf(page)).find((row) => row.id === made.id);
      if (JSON.stringify(cleared) !== JSON.stringify(made)) harnessFail(where, 'cleared, the stored card is not the row it was made as');
      const gone = Date.now() + 10_000;
      while ((await confirmationsOf()).length > 0 && Date.now() < gone) await sleep(100);
      if ((await confirmationsOf()).length !== 0) harnessFail(where, 'cleared, the passage\'s confirmation is still stored');
      await closedOn('cleared');
      await writeRows(page, { blocks: [blockRow] });
      await nextLoad();
      await page.reload();
      await within(30_000, 'the book after the block is put back', page.locator('[data-entity-id="entity-hadith"]').waitFor());

      // P_SCREENSHOTS only (see `photograph`).
      const picked = async (target) => {
        const button = target.locator('[data-hadith-choice="1"]');
        if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
        await target.getByText(CHOICE_ENGLISH(5)).waitFor();
        return target.locator('[data-hadith-choices]');
      };
      await photograph(page, made.id, `hadith-choices-${provider}`);
      await photograph(page, made.id, `hadith-choices-picked-${provider}`, picked);
      if (process.env.P_SCREENSHOTS) {
        const button = card(page, made.id).locator('[data-hadith-choice="1"]');
        if ((await button.getAttribute('aria-pressed')) === 'true') await button.click();
        await untilCards(page, 'the pick cleared after the screenshots', (rows) =>
          rows.find((r) => r.id === made.id)?.segments.every((s) => !('hadithPicked' in s)) ?? false);
      }
    });
  };
}

// FOUND_ISSUES 138, the verified excerpt: after the translation, one more
// request asks which numbered sentences of a part's ḥadīth's published
// English render the quoted words, and the card shows the app's own slice of
// that English inline, «Excerpt from …», with the toggle unchanged. A group
// for each provider (Claude's excerpt goes to Haiku 5.5; with only a Gemini
// key, to the card's Gemini model), on the sharḥ book, its invented entries
// 2, 3 and 5 given an English of several sentences in B's shape (the
// narrator's line, then sentences, the quoted words in one of them): that is
// what makes a request at all, and every other group keeps the one-sentence
// English, so nothing it records changes. Invented, like every text here.
const EXCERPT_ENGLISH = {
  2: 'The test man walked in the big market and met his friends. He greeted them all. Then he went back to his house a little before sunset. He ate his supper with his family. He read from a test book. He slept early that night.',
  3: 'Synthetic English 3, written for this check. Whoever keeps these words has gained much good in this world and the next.',
  5: 'Synthetic English 5, written for this check. Whoever keeps these words will have a light on the day he meets his Lord.',
};
// What the excerpt of the nine quoted words (`SYNTHETIC_PART`) is, the
// sentence numbered 2 (the narrator's line is 1), and what stays hidden.
const EXCERPT_SENTENCE = 'The test man walked in the big market and met his friends.';
const EXCERPT_HIDDEN = 'He greeted them all.';
const EXCERPT_LABEL = 'Excerpt from a ḥadīth of Ṣaḥīḥ al-Bukhārī';
const EXCERPT_PICKED_SENTENCE = 'Whoever keeps these words will have a light on the day he meets his Lord.';
const EXCERPT_MODEL = /export const CLAUDE_HAIKU_5_5 = '([^']+)';/.exec(readFileSync(join(ROOT, 'src/translation/models.ts'), 'utf8'))[1];

/** The excerpt's answer, as each provider sends it: two numbers, counted from 1, or found false; or a refusal. */
function excerptAnswer(provider, answer) {
  if (provider === 'anthropic') {
    return {
      status: 200,
      headers: { 'content-type': 'application/json', 'request-id': 'req_p_excerpt' },
      body: JSON.stringify({
        id: messageId(), type: 'message', role: 'assistant', model: EXCERPT_MODEL,
        content: answer === 'refusal' ? [] : [{ type: 'tool_use', id: 'toolu_p_excerpt', name: 'choose_sentences', input: answer }],
        stop_reason: answer === 'refusal' ? 'refusal' : 'tool_use', stop_sequence: null,
        usage: { input_tokens: 690, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      }),
    };
  }
  return {
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      candidates: [answer === 'refusal'
        ? { content: { parts: [], role: 'model' }, finishReason: 'SAFETY' }
        : { content: { parts: [{ text: JSON.stringify(answer) }], role: 'model' }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 690, candidatesTokenCount: 18, totalTokenCount: 708 },
    }),
  };
}

function excerptGroup(provider) {
  const respond = (segments) => (provider === 'anthropic'
    ? emitTool(segments, { input: 1100, output: 260, cacheRead: 1024, cacheWrite: 0 })
    : answer(segments, { prompt: 620, candidates: 110 }));
  const hadith = (arabic, reference) => ({ type: 'hadith', arabic, english: '', reference });
  return async (scenario, { page }) => {
    // One translation of the nine quoted words, then the excerpt request and
    // its answer; the card as stored and shown.
    const translateWith = async (p, blockIndex, answerWith) => {
      const before = await cardsOf(page);
      await select(page, ...wholeBlock(blockIndex));
      await railTranslate(page).click();
      const held = await p.request('the translation');
      await held.respond(respond([prose(TEXTS[blockIndex], 'A test sentence (check P, excerpt group).'), hadith(SYNTHETIC_PART, 'Ṣaḥīḥ al-Bukhārī 5')]));
      const asked = await p.request('the excerpt');
      const question = provider === 'anthropic' ? asked.described.body.messages?.[0]?.content : asked.described.body.contents?.[0]?.parts?.[0]?.text;
      if (typeof question !== 'string' || !question.includes(`[2] ${EXCERPT_SENTENCE}`) || !question.includes(SYNTHETIC_PART)) {
        harnessFail(`excerpt-${provider}`, `the excerpt request does not number the English's sentences beside the quotation: ${String(question).slice(0, 200)}`);
      }
      await asked.respond(excerptAnswer(provider, answerWith));
      await untilCards(page, 'the card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
      const made = newCards(before, await cardsOf(page)).find((row) => row.status === 'complete');
      return { made, segment: made?.segments?.find((s) => s.type === 'hadith') };
    };
    // What a part with no excerpt is, as before 138: no English, the part
    // note, the toggle, nothing inline.
    const asBefore = async (where, made, segment) => {
      if (segment?.hadithExcerpt !== undefined) harnessFail(where, `an excerpt was kept: ${JSON.stringify(segment.hadithExcerpt)}`);
      const shown = card(page, made.id);
      await within(10_000, 'the part note', shown.getByText(PART_OF_BUKHARI, { exact: false }).first().waitFor());
      if (await shown.locator('[data-hadith-excerpt]').count()) harnessFail(where, 'the card shows an excerpt');
      if (!(await shown.getByRole('button', { name: 'Show the full ḥadīth', exact: true }).count())) harnessFail(where, 'the toggle is gone');
      if ((await shown.innerText()).includes(EXCERPT_SENTENCE)) harnessFail(where, 'the card shows the whole ḥadīth’s English without the toggle');
    };

    await scenario(`excerpt-${provider}-chosen`, 'block 8 → Translate: nine of the second invented entry\'s words, a confident part; the excerpt request numbers its English\'s sentences (the narrator\'s line 1) and is answered "2 to 2": the card shows that sentence, the app\'s own slice of the published English, under «Excerpt from a ḥadīth of Ṣaḥīḥ al-Bukhārī», with the dataset\'s chip and the line saying the model chose it and wrote none of it; the rest of the English stays behind "Show the full ḥadīth", unchanged; the card\'s cost holds the excerpt\'s', async (p) => {
      const where = `excerpt-${provider}-chosen`;
      const { made, segment } = await translateWith(p, 7, { found: true, first: 2, last: 2 });
      if (!segment) throw new Error('the card has no ḥadīth segment');
      if (segment.english !== '' || !segment.partOf || !segment.wholeHadith) harnessFail(where, `not a confident part: ${JSON.stringify(segment)}`);
      const kept = segment.hadithExcerpt;
      if (kept?.english !== EXCERPT_SENTENCE || kept.first !== 1 || kept.last !== 1 || kept.units !== 7 || kept.model !== (provider === 'anthropic' ? EXCERPT_MODEL : made.model)) {
        harnessFail(where, `the stored excerpt is not the second sentence: ${JSON.stringify(kept)}`);
      }
      if (!segment.wholeHadith.english.includes(kept?.english ?? '\u0000')) harnessFail(where, 'the excerpt is not a verbatim part of the whole ḥadīth’s English');
      const shown = card(page, made.id);
      const inline = shown.locator('[data-hadith-excerpt]');
      await within(10_000, 'the excerpt on the card', inline.waitFor());
      const text = await inline.innerText();
      for (const expected of [EXCERPT_LABEL, EXCERPT_SENTENCE, HADITH_JSON_CHIP, 'wrote none of them']) {
        if (!text.includes(expected)) harnessFail(where, `the excerpt does not show «${expected}»`);
      }
      const whole = await shown.innerText();
      if (whole.includes(EXCERPT_HIDDEN)) harnessFail(where, 'the rest of the whole ḥadīth is shown without the toggle');
      if (!whole.includes(PART_OF_BUKHARI)) harnessFail(where, 'the part note is gone');
      await shown.getByRole('button', { name: 'Show the full ḥadīth', exact: true }).click();
      await within(10_000, 'the whole ḥadīth behind its toggle', shown.getByText(EXCERPT_HIDDEN, { exact: false }).first().waitFor());
      await shown.getByRole('button', { name: 'Hide the full ḥadīth', exact: true }).click();
      if (provider === 'anthropic' && !(made.costUsd > 0)) harnessFail(where, `the card has no cost: ${made.costUsd}`);
      await photograph(page, made.id, `excerpt-${provider}`);
    });

    await scenario(`excerpt-${provider}-elsewhere`, 'block 10 → Translate: the same part, the excerpt answered "6 to 6", a sentence far from where the quoted words lie in the Arabic: nothing inline, the part as before 138 (the note and the toggle)', async (p) => {
      const { made, segment } = await translateWith(p, 9, { found: true, first: 6, last: 6 });
      await asBefore(`excerpt-${provider}-elsewhere`, made, segment);
    });
    await scenario(`excerpt-${provider}-out-of-range`, 'block 11 → Translate: the same part, the excerpt answered "7 to 9", numbers that are not sentences of the English (the nearest the model can come to text that is not a verbatim part of it: it writes none): nothing inline', async (p) => {
      const { made, segment } = await translateWith(p, 10, { found: true, first: 7, last: 9 });
      await asBefore(`excerpt-${provider}-out-of-range`, made, segment);
    });
    await scenario(`excerpt-${provider}-refusal`, 'block 12 → Translate: the same part, the excerpt request refused: nothing inline, and the card is made all the same', async (p) => {
      const { made, segment } = await translateWith(p, 11, 'refusal');
      await asBefore(`excerpt-${provider}-refusal`, made, segment);
    });

    // An uncertain part (FOUND_ISSUES 125): no excerpt at translation, and
    // none asked for; picking a candidate asks for that candidate's.
    await scenario(`excerpt-${provider}-picked`, 'block 5 → Translate: the shared wording and two words more, an uncertain part offering the third and fifth entries: no excerpt request; the fifth picked: its excerpt asked for, answered "3 to 3", and shown inline under «Excerpt from a ḥadīth of Ṣaḥīḥ al-Bukhārī: your choice», stored on that candidate; picked again after clearing: nothing asked', async (p) => {
      const where = `excerpt-${provider}-picked`;
      const before = await cardsOf(page);
      await select(page, ...wholeBlock(4));
      await railTranslate(page).click();
      const held = await p.request('the translation');
      await held.respond(respond([prose(TEXTS[4], 'A test sentence (check P, excerpt group).'), hadith(CHOICES_QUOTE, null)]));
      await untilCards(page, 'the card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
      await p.noRequest('no excerpt for an uncertain part');
      const made = newCards(before, await cardsOf(page)).find((row) => row.status === 'complete');
      const shown = card(page, made.id);
      const buttons = shown.locator('[data-hadith-choice]');
      await within(10_000, 'the candidates', buttons.first().waitFor());
      await buttons.nth(1).click();
      const asked = await p.request('the picked candidate\'s excerpt');
      await asked.respond(excerptAnswer(provider, { found: true, first: 3, last: 3 }));
      const inline = shown.locator('[data-hadith-excerpt]');
      await within(10_000, 'the excerpt of the pick', inline.waitFor());
      const text = await inline.innerText();
      for (const expected of [`${EXCERPT_LABEL}: your choice`, EXCERPT_PICKED_SENTENCE]) {
        if (!text.includes(expected)) harnessFail(where, `the excerpt does not show «${expected}»`);
      }
      await untilCards(page, 'the excerpt stored on the candidate', (rows) =>
        rows.find((row) => row.id === made.id)?.segments?.find((s) => s.type === 'hadith')?.hadithChoices?.[1]?.excerpt?.english === EXCERPT_PICKED_SENTENCE);
      await buttons.nth(1).click();
      await untilCards(page, 'the pick cleared', (rows) => rows.find((row) => row.id === made.id)?.segments?.every((s) => s.hadithPicked === undefined) ?? false);
      if (await inline.count()) harnessFail(where, 'cleared, the excerpt is still shown');
      await buttons.nth(1).click();
      await within(10_000, 'the excerpt again', inline.waitFor());
      await p.noRequest('picked again: the stored excerpt, nothing asked');
      await photograph(page, made.id, `excerpt-picked-${provider}`);
    });
  };
}

// How a Gemini reply ends, through the reader: added with the change that
// names every finishReason, stops asking Gemini to echo the Arabic (each
// segment names the numbered pieces of the passage it covers, and the app
// fills the Arabic in), and keeps the whole segments of a reply that stops
// part-way. The replies are in that new shape; their piece numbers are read
// from the request each answers, so they follow the app's own cutting
// (translation/sourceUnits.ts) rather than a copy of it. "[ {" is the raw text
// the owner saw on the RECITATION failures; the segment cut mid-string with no
// finish reason is the tablet's report.

/** The numbered pieces a Gemini request sent as its target ("[1] …"), in order. */
const piecesSent = (held) => {
  const user = held.described.body.contents[0].parts[0].text;
  const target = user.slice(user.indexOf('<target>'), user.indexOf('</target>'));
  return [...target.matchAll(/^\[(\d+)\] (.*)$/gm)].map((match) => match[2]);
};
const piece = (from, to, english, extra = {}) => {
  // A canned answer built from a piece that was not found would be a card
  // nobody meant; fail the scenario instead.
  if (!(from >= 1 && to >= from)) throw new Error(`a canned piece range ${from}..${to} is not a real range`);
  return { type: 'prose', from, to, english, ...extra };
};
/** A reply that ends with no finish reason after `text`: the stream just closes. */
const endsWithout = (text) => geminiStream([{ text, usage: { prompt: 640, candidates: 30 } }]);
const stopsWith = (text, finishReason) => geminiStream([{ text, finishReason, usage: { prompt: 640, candidates: 2 } }]);

/**
 * P_SCREENSHOTS=<dir>: the cards this group makes, photographed at the
 * tablet's two sizes for a PR (CLAUDE.md: a UI change carries screenshots).
 * Off by default and never part of the record; a run that takes them resizes
 * the page and puts it back, so compare nothing from it. `prepare`, if given,
 * is run on the card at each size before its picture (the layouts are
 * different trees, so a card's own state, an open "Show the full ḥadīth"
 * say, does not survive the resize and is set again at each); it may return
 * the part of the card to put at the middle of the picture.
 */
async function photograph(page, cardId, name, prepare = null) {
  const dir = process.env.P_SCREENSHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const size of [VIEWPORT, { width: 600, height: 960 }]) {
    await page.setViewportSize(size);
    await sleep(600);
    // In portrait the cards are in the bottom sheet: open it.
    const sheet = page.getByRole('button', { name: /Cards \(\d+\)/ });
    if (size.width < size.height && (await sheet.count())) {
      await sheet.first().click();
      await sleep(800);
    }
    const target = page.locator(`[data-card-id="${cardId}"]`);
    // What `prepare` returns, if anything, is the part of the card to centre.
    const focus = (prepare && (await target.count()) ? await prepare(target) : null) ?? target;
    if (await focus.count()) await focus.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await sleep(400);
    await page.screenshot({ path: join(dir, `${name}-${size.width}x${size.height}.png`) });
  }
  await page.setViewportSize(VIEWPORT);
  await sleep(600);
}

/**
 * P_SCREENSHOTS only: the same card in the layout a size does not choose by
 * itself, the bottom sheet at 960×600 and the panel beside the text at
 * 600×960 (Settings' panel position, `AppSettings.panelPosition`), so a card
 * part is seen in both layouts at both sizes. Each needs a reload, with its
 * own instant as every load here has; the setting, the size and the page are
 * put back at the end. Like `photograph`, never part of a compared run.
 */
async function photographOtherLayouts(page, nextLoad, cardId, name, prepare = null) {
  const dir = process.env.P_SCREENSHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const load = async (position, size) => {
    await patchSettings(page, { panelPosition: position });
    await page.setViewportSize(size);
    await nextLoad();
    await page.reload();
    await within(30_000, 'the book after the reload', page.locator(`[data-block-id="${blockId(0)}"]`).waitFor());
    await sleep(800);
  };
  for (const [position, size] of [['sheet', VIEWPORT], ['beside', { width: 600, height: 960 }]]) {
    await load(position, size);
    const sheet = page.getByRole('button', { name: /Cards \(\d+\)/ });
    if (position === 'sheet' && (await sheet.count())) {
      await sheet.first().click();
      await sleep(800);
    }
    // Every card, not only those of the blocks on screen after the reload.
    const all = page.getByRole('button', { name: 'All', exact: true });
    if (await all.count()) await all.first().click();
    await sleep(400);
    const target = page.locator(`[data-card-id="${cardId}"]`);
    const focus = (prepare && (await target.count()) ? await prepare(target) : null) ?? target;
    if (await focus.count()) await focus.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await sleep(400);
    await page.screenshot({ path: join(dir, `${name}-${position}-${size.width}x${size.height}.png`) });
  }
  await load('auto', VIEWPORT);
}

// FOUND_ISSUES 118, the glossary pass (translation/glossaryPass.ts). Three
// entries over words of block 3, synthetic like the block: one whose English
// keeps the term with a gloss, one kept in Arabic script, one plain rendering.
const GLOSSARY_ROWS = [
  { id: 'p-gloss-bayan', arabic: 'بيان', english: 'bayān (clarification)', note: null, addedAt: FIXED_NOW },
  { id: 'p-gloss-kitab', arabic: 'كتاب', english: 'book', note: 'Keep Arabic + gloss', addedAt: FIXED_NOW },
  { id: 'p-gloss-qawl', arabic: 'قول', english: 'statement', note: null, addedAt: FIXED_NOW },
];
// The reply: «bayān» with no gloss, «كتاب» kept with none, and «القول» as
// "saying" where the glossary has "statement".
const GLOSSARY_REPLY = 'The third: in it is a bayān of the earlier saying, and it is not from a real كتاب.';
const GLOSSARY_STORED = 'The third: in it is a bayān (clarification) of the earlier saying, and it is not from a real كتاب (book).';
function glossaryGroup(provider) {
  return async (scenario, { page, nextLoad }) => {
    const id = `glossary-${provider}`;
    await scenario(id, 'three glossary entries written and the reader reloaded; block 3 → Translate, answered with one kept term bare in Latin script, one bare in Arabic script, and a third term rendered otherwise: the stored card has both glosses added (glossesAdded) and one flag (glossaryFlags), and the card says so under the segment', async (p) => {
      await writeRows(page, { glossary: GLOSSARY_ROWS });
      await nextLoad();
      await page.reload();
      await within(30_000, 'the book after the reload', page.locator('[data-entity-id="entity-hadith"]').waitFor());
      await sleep(500);
      await select(page, ...wholeBlock(2));
      await railTranslate(page).click();
      const held = await p.request('the translation');
      const segments = [prose(TEXTS[2], GLOSSARY_REPLY)];
      await held.respond(provider === 'anthropic'
        ? emitTool(segments, { input: 1300, output: 280, cacheRead: 0, cacheWrite: 1100 })
        : answer(segments, { prompt: 700, candidates: 64 }));
      const cards = await untilCards(page, 'the card', (rows) => rows.some((row) => row.status === 'complete'));
      const made = cards.find((row) => row.status === 'complete');
      // Asserted on every run, not only recorded: the model's wording is
      // otherwise untouched, the two glosses are where the record says, the
      // one flag is the term rendered otherwise, and the card marks exactly
      // the added words.
      if (made.segments[0].english !== GLOSSARY_STORED) harnessFail(id, `the stored English is not the reply with its two glosses: ${made.segments[0].english}`);
      const added = (made.glossesAdded ?? []).map((gloss) => `${gloss.arabic}${gloss.text}@${gloss.at}`);
      const expected = [`بيان (clarification)@${GLOSSARY_STORED.indexOf(' (clarification)')}`, `كتاب (book)@${GLOSSARY_STORED.indexOf(' (book)')}`];
      if (JSON.stringify(added) !== JSON.stringify(expected)) harnessFail(id, `glossesAdded is ${JSON.stringify(added)}`);
      const flags = (made.glossaryFlags ?? []).map((flag) => `${flag.segment}: ${flag.arabic} = ${flag.english}`);
      if (JSON.stringify(flags) !== JSON.stringify(['0: قول = statement'])) harnessFail(id, `glossaryFlags is ${JSON.stringify(flags)}`);
      // The card row is written before the panel has drawn it: wait for the
      // drawn card (its flag line), then read what it marks.
      await within(10_000, 'the card drawn with its flag line', card(page, made.id).getByText('Not in this English').waitFor());
      const marked = await card(page, made.id).locator('[data-gloss-added]').allInnerTexts();
      if (JSON.stringify(marked) !== JSON.stringify(['(clarification)', '(book)'])) harnessFail(id, `the card marks ${JSON.stringify(marked)} as added`);
      await photograph(page, made.id, id);
    });
  };
}

async function stopsGroup(scenario, { page }) {
  await scenario('recitation-halves', 'block 10 → Translate, answered "[ {" with finishReason RECITATION: the passage is sent again in two halves, one request each, and the card is the two halves\' segments', async (p) => {
    await select(page, ...wholeBlock(9));
    await railTranslate(page).click();
    const first = await p.request('the whole passage');
    await first.respond(stopsWith('[ {', 'RECITATION'));
    const one = await p.request('the first half');
    await one.respond(answer([piece(1, piecesSent(one).length, 'The tenth, its first half.')], { prompt: 600, candidates: 20 }));
    const two = await p.request('the second half');
    await two.respond(answer([piece(1, piecesSent(two).length, 'The tenth, its second half.')], { prompt: 610, candidates: 20 }));
    await untilCards(page, 'the complete card', (rows) => rows.some((row) => row.status === 'complete'));
  });

  let partialCard = null;
  await scenario('cut-mid-segment', 'blocks 1–3 → Translate, answered with the first block\'s segments whole and the next one cut mid-string, no finish reason: a partial card — those segments, the notice, "Finish reason: none", Translate the rest', async (p) => {
    const before = await cardsOf(page);
    await select(page, [0, 0], [2, TEXTS[2].length]);
    await railTranslate(page).click();
    const held = await p.request('the passage');
    const sent = piecesSent(held);
    const verseAt = sent.findIndex((text) => VERSE.startsWith(text));
    const whole = JSON.stringify([
      piece(1, 1, 'The first: a heading.'),
      piece(2, verseAt, 'A test sentence, not from a real book.'),
    ]);
    await held.respond(endsWithout(`${whole.slice(0, -1)},{"type":"quran","from":${verseAt + 1},"to":${verseAt + 1},"english":"`));
    const after = await untilCards(page, 'the partial card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
    partialCard = newCards(before, after)[0].id;
    await photograph(page, partialCard, 'partial-card');
  });

  await scenario('translate-the-rest', 'the partial card\'s Translate the rest: one request for the passage from the verse to the end of block 3, answered: a second card beside the partial one, which is kept', async (p) => {
    const before = await cardsOf(page);
    await card(page, partialCard).getByRole('button', { name: 'Translate the rest' }).click();
    const held = await p.request('the rest');
    const sent = piecesSent(held);
    const proseAt = sent.findIndex((text) => TEXTS[2].startsWith(text));
    await held.respond(answer([
      piece(1, proseAt, '', { type: 'quran', reference: '14:2' }),
      piece(proseAt + 1, sent.length, 'The third: the rest, translated.'),
    ], { prompt: 620, candidates: 40 }));
    await untilCards(page, 'the card for the rest', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
  });

  await scenario('partial-not-cached', 'blocks 1–3 selected again → Translate: the partial card is not a cache hit (getCardByCacheKey skips it), so a request, answered whole: a complete card beside the partial one', async (p) => {
    const before = await cardsOf(page);
    await select(page, [0, 0], [2, TEXTS[2].length]);
    await railTranslate(page).click();
    const held = await p.request('the passage again');
    const sent = piecesSent(held);
    // Whole pieces, and the third block's searched for after the verse: the
    // first eight letters of block 1 and block 3 are the same (الفقرة ا).
    const verseAt = sent.findIndex((text) => VERSE.startsWith(text));
    const proseAt = sent.findIndex((text, index) => index > verseAt && TEXTS[2].startsWith(text));
    await held.respond(answer([
      piece(1, verseAt, 'The first: translated whole this time.'),
      piece(verseAt + 1, proseAt, '', { type: 'quran', reference: '14:2' }),
      piece(proseAt + 1, sent.length, 'The third: translated whole this time.'),
    ], { prompt: 700, candidates: 60 }));
    await untilCards(page, 'the whole card', (rows) => newCards(before, rows).some((row) => row.status === 'complete'));
  });

  let interrupted = null;
  await scenario('interrupted', 'block 11 → Translate, answered "[ {" and the stream closed with no finish reason: errorKind interrupted, "Connection interrupted", "Finish reason: none", Retry', async (p) => {
    const before = await cardsOf(page);
    await select(page, ...wholeBlock(10));
    await railTranslate(page).click();
    const held = await p.request('the passage');
    await held.respond(endsWithout('[ {'));
    const after = await untilCards(page, 'the failed card', (rows) => newCards(before, rows).some((row) => row.status === 'error'));
    interrupted = newCards(before, after)[0].id;
    await photograph(page, interrupted, 'interrupted-card');
  });

  await scenario('interrupted-retry', 'the interrupted card\'s Retry: the passage requested again and answered; the failed card replaced', async (p) => {
    const before = await cardsOf(page);
    await card(page, interrupted).getByRole('button', { name: 'Retry' }).click();
    const held = await p.request('the retry');
    await held.respond(answer([piece(1, piecesSent(held).length, 'The eleventh: translated on the retry.')], { prompt: 640, candidates: 30 }));
    await untilCards(page, 'the retried card', (rows) => !rows.some((row) => row.id === interrupted) && newCards(before, rows).some((row) => row.status === 'complete'));
  });

  await scenario('finish-other', 'block 12 → Translate, answered "[ {" with finishReason OTHER: errorKind stopped, its own message and "Finish reason: OTHER", never a parse failure', async (p) => {
    const before = await cardsOf(page);
    await select(page, ...wholeBlock(11));
    await railTranslate(page).click();
    const held = await p.request('the passage');
    await held.respond(stopsWith('[ {', 'OTHER'));
    const after = await untilCards(page, 'the failed card', (rows) => newCards(before, rows).some((row) => row.status === 'error'));
    await photograph(page, newCards(before, after)[0].id, 'stopped-card');
  });
}

// ------------------------------------------------------------------ run

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4177, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];
const appOrigin = new URL(base).origin;

const groups = [];
const browser = await chromium.launch();
try {
  groups.push(await group(browser, base, 'with a key, the default profile', { keys: ['gemini', 'sunnah'] }, mainGroup));
  groups.push(await group(browser, base, 'without a key', { keys: [] }, noKeyGroup));
  groups.push(await group(browser, base, 'a profile with external lookup', {
    profile: { id: 'profile-p-check-external', name: 'P: external lookup', allowExternalLookup: true },
  }, singleBlockGroup('external-lookup', 'block 3 → Translate on a Gemini profile with allowExternalLookup: GeminiProvider sends no flag (its request is the plain one), so what this pins is the card: no search ran, so usedExternalLookup is false and it shows no "web search" label (FOUND_ISSUES 43; until then both came from the profile); the request\'s flag and a card that did search are seen in the Claude group', 'The third: with external lookup allowed')));
  groups.push(await group(browser, base, 'a profile with transliteration', {
    profile: { id: 'profile-p-check-translit', name: 'P: transliteration', useTransliteration: true },
  }, singleBlockGroup('transliteration', 'block 3 → Translate on a profile with useTransliteration: TRANSLITERATION_INSTRUCTION in the system prompt', 'The third: with transliteration')));
  groups.push(await group(browser, base, 'a Claude profile', {
    keys: ['anthropic'],
    profile: { id: 'profile-p-check-claude', name: 'P: Claude', providerId: 'anthropic', model: CLAUDE_MODEL },
  }, claudeGroup));
  groups.push(await group(browser, base, 'a sharḥ of Bukhārī, Gemini', { keys: ['gemini', 'sunnah'], sharh: true }, sharhGroup('gemini')));
  groups.push(await group(browser, base, 'a sharḥ of Bukhārī, Claude', {
    keys: ['anthropic', 'sunnah'],
    // The Claude group's own profile id, so the first card's cacheKey can be
    // compared with claude-translate's: the same block, profile, glossary,
    // provider and model, and a collection now imported.
    profile: { id: 'profile-p-check-claude', name: 'P: Claude', providerId: 'anthropic', model: CLAUDE_MODEL },
    sharh: true,
  }, sharhGroup('anthropic')));
  // With Experimental features on: the on-device translator is parked behind
  // it (2026-11-30), and these two scenarios are the translator's own.
  groups.push(await group(browser, base, 'a profile on the device', {
    keys: [],
    profile: { id: 'profile-p-check-offline', name: 'P: on device', providerId: 'offline', model: 'opus-mt-ar-en' },
    settings: { experimentalFeatures: true },
  }, offlineGroup));
  // The same profile with the switch off, as every tablet has it until the
  // owner turns it on: the run goes to the default cloud provider's default
  // model, the card is a Gemini card, and the profile is left as it was.
  groups.push(await group(browser, base, 'a profile on the device, parked', {
    keys: ['gemini'],
    profile: { id: 'profile-p-check-offline', name: 'P: on device', providerId: 'offline', model: 'opus-mt-ar-en' },
  }, parkedGroup));
  groups.push(await group(browser, base, 'how a Gemini reply ends', { keys: ['gemini'] }, stopsGroup));
  groups.push(await group(browser, base, 'the glossary pass, Gemini', { keys: ['gemini'] }, glossaryGroup('gemini')));
  groups.push(await group(browser, base, 'the glossary pass, Claude', {
    keys: ['anthropic'],
    profile: { id: 'profile-p-check-claude', name: 'P: Claude', providerId: 'anthropic', model: CLAUDE_MODEL },
  }, glossaryGroup('anthropic')));
  groups.push(await group(browser, base, 'verse segments by place', { keys: ['gemini'], quranCom: true }, versesGroup));
  groups.push(await group(browser, base, 'Explain on a Claude profile', {
    keys: ['anthropic'],
    profile: { id: 'profile-p-check-claude', name: 'P: Claude', providerId: 'anthropic', model: HAIKU_MODEL },
  }, explainGroup));
  // FOUND_ISSUES 138. Last, so every group above records what it did.
  groups.push(await group(browser, base, 'the verified excerpt, Claude', {
    keys: ['anthropic'],
    profile: { id: 'profile-p-check-claude', name: 'P: Claude', providerId: 'anthropic', model: CLAUDE_MODEL },
    sharh: true,
    english: EXCERPT_ENGLISH,
  }, excerptGroup('anthropic')));
  groups.push(await group(browser, base, 'the verified excerpt, Gemini', { keys: ['gemini'], sharh: true, english: EXCERPT_ENGLISH }, excerptGroup('gemini')));
  // Reading mode (docs/plans/lecture-mode.md): last, so every group above
  // records what it did before.
  // The book's entry is written as it was before the rename, "lecture"
  // (docs/plans/reading-vowels.md D1): every Reading mode group then also
  // shows, through the real reader, that a book saved in Lecture mode opens
  // in Reading mode. Check V covers the value written today.
  const LECTURE = [[`shamela-reader.reading-mode.${BOOK}`, 'lecture']];
  groups.push(await group(browser, base, 'Reading mode, quick translations', { keys: ['gemini', 'sunnah'], local: LECTURE, quick: true, settings: { translateAhead: 0 } }, readingGroup));
  groups.push(await group(browser, base, 'Reading mode, Retranslate', { keys: ['gemini', 'sunnah'], local: LECTURE, quick: true, settings: { translateAhead: 0 } }, readingRetranslateGroup));
  groups.push(await group(browser, base, 'Reading mode, no Gemini key', { keys: [], local: LECTURE, quick: true, settings: { translateAhead: 0 } }, readingNoKeyGroup));
  groups.push(await group(browser, base, 'Reading mode, translate ahead 2', { keys: ['gemini', 'sunnah'], local: LECTURE, quick: true, settings: { translateAhead: 2 } }, readingAheadGroup));
  groups.push(await group(browser, base, 'Reading mode, the Quick tab', { keys: ['gemini', 'sunnah'], local: LECTURE, quick: true, settings: { translateAhead: 0 } }, readingQuickTabGroup));
  groups.push(await group(browser, base, 'Reading mode, machine vowelling', { keys: ['gemini', 'sunnah'], local: LECTURE, quick: true, settings: { translateAhead: 0, experimentalFeatures: true, machineVowelling: true } }, readingVowellingGroup));
  // Vowelling on cards (docs/plans/reading-vowels.md): after Reading mode's,
  // so every group above records what it did before.
  groups.push(await group(browser, base, 'Card vowelling', { keys: ['gemini', 'sunnah'], settings: { experimentalFeatures: true, machineVowelling: true } }, cardVowelsGroup));
} finally {
  step('closing the browser');
  await within(60_000, 'closing the browser', browser.close());
  step('closing the preview server');
  await within(60_000, 'closing the preview server', own ? own.close() : Promise.resolve());
}

if (ONLY) {
  // A filtered run: the groups that ran, their harness failures, and no
  // record compared or written (the groups that ran go to --out, if given).
  const ran = groups.filter(Boolean);
  if (OUT) {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, `${JSON.stringify(ran, null, 2)}
`);
  }
  console.log(`\nVERIFY_ONLY=${JSON.stringify(ONLY)}: ${ran.length} group(s) ran; nothing compared or written.`);
  for (const failure of harnessFailures) console.log(`  FAIL ${failure}`);
  process.exit(harnessFailures.length > 0 || ran.length === 0 ? 1 : 0);
}

const scenarios = groups.flatMap((entry) => entry.scenarios);

// Importing a collection must not change a card's cacheKey (trap 5): the
// same block on the same Claude profile, without and with the collection.
{
  const keyOf = (id) => scenarios.find((entry) => entry.id === id)?.cards?.find((row) => row.status === 'complete')?.cacheKey;
  const without = keyOf('claude-translate');
  const withImport = keyOf('sharh-anthropic-no-reference');
  if (!without || without !== withImport) harnessFail('cacheKey', `block 3 on the Claude profile: ${without} without the collection, ${withImport} with it`);
}
const requestCount = scenarios.reduce((sum, entry) => sum + entry.requests.length, 0);
const recordFile = {
  check: 'P — the translate pipeline through the reader, recorded (scripts/verify-translate.mjs)',
  pinned: {
    dateNow: `${new Date(FIXED_NOW).toISOString()} at the first page load, a minute later at each load after it`,
    mathRandom: `mulberry32, seed 0x${RANDOM_SEED.toString(16)}`,
    timezone: 'UTC',
    locale: 'en-US',
    viewport: `${VIEWPORT.width}×${VIEWPORT.height}, touch`,
    serviceWorkers: 'blocked',
  },
  masked: [
    ...[...KEY_HEADERS.keys()].map((name) => `${name}: ${KEY_MASK}`),
    ...[...MACHINE_HEADERS].map((name) => `${name}: ${MACHINE_MASK}`),
    ...[...PLATFORM_HEADERS].map((name) => `${name}: ${PLATFORM_MASK}`),
    `origin, referer: the app's origin written as ${ORIGIN_MASK}`,
  ],
  network: `${[...MODEL_HOSTS].join(' and ')} answered from canned responses; every other off-origin request, and the proxy's same-origin paths, aborted`,
  groups,
};
const text = `${JSON.stringify(recordFile, null, 2)}\n`;
for (const value of FAKE_VALUES) if (text.includes(value)) harnessFail('record', `a key is in the record (${value.slice(0, 12)}…)`);
const elapsed = ((Date.now() - started) / 1000).toFixed(0);
console.log(`\nCheck P: ${groups.length} groups, ${scenarios.length} scenarios, ${requestCount} requests; ${Buffer.byteLength(text).toLocaleString('en-US')} bytes; ${elapsed} s.`);

if (harnessFailures.length > 0) {
  console.log(`\nFAIL: ${harnessFailures.length} harness assertion(s)`);
  for (const failure of harnessFailures) console.log(`  ${failure}`);
  if (OUT) {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, text);
    console.log(`  (this run's record written to ${OUT})`);
  }
  process.exit(1);
}

if (OUT) {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`  written to ${OUT}`);
  process.exit(0);
}
if (WRITE) {
  mkdirSync(dirname(RECORD_PATH), { recursive: true });
  writeFileSync(RECORD_PATH, text);
  console.log(`  written to ${relative(ROOT, RECORD_PATH)}`);
  process.exit(0);
}

let expectedText;
try {
  expectedText = readFileSync(RECORD_PATH, 'utf8');
} catch {
  console.log(`FAIL: no record at ${relative(ROOT, RECORD_PATH)} (run with --write on the old code first)`);
  process.exit(1);
}
if (expectedText === text) {
  console.log(`PASS: identical to ${relative(ROOT, RECORD_PATH)}`);
  process.exit(0);
}

// Each differing scenario with its first differing lines.
const expected = JSON.parse(expectedText);
const byId = (file) => new Map(file.groups.flatMap((entry) => entry.scenarios).map((entry) => [entry.id, entry]));
const before = byId(expected);
const after = byId(recordFile);
const differing = [];
for (const id of new Set([...before.keys(), ...after.keys()])) {
  const was = before.get(id);
  const now = after.get(id);
  if (!was || !now) {
    differing.push(`${id}: ${was ? 'missing from this run' : 'not in the record'}`);
    continue;
  }
  const wasLines = JSON.stringify(was, null, 2).split('\n');
  const nowLines = JSON.stringify(now, null, 2).split('\n');
  const first = wasLines.findIndex((line, index) => line !== nowLines[index]);
  if (first === -1 && wasLines.length === nowLines.length) continue;
  const at = first === -1 ? wasLines.length : first;
  const wasLine = wasLines[at] ?? '';
  const nowLine = nowLines[at] ?? '';
  let column = 0;
  while (column < wasLine.length && wasLine[column] === nowLine[column]) column++;
  const from = column > 120 ? column - 60 : 0;
  const excerpt = (lines) => lines.slice(at, at + 3)
    .map((line, index) => `      ${index === 0 && from > 0 ? `…${line.slice(from, from + 200)}` : line.slice(0, 200)}`)
    .join('\n');
  differing.push(`${id}: first difference at line ${at + 1} of the scenario, column ${column + 1}\n    record:\n${excerpt(wasLines)}\n    this run:\n${excerpt(nowLines)}`);
}
if (differing.length === 0) differing.push('(every scenario is equal; the header or the formatting differs)');
console.log(`\nFAIL: ${differing.length} scenario${differing.length === 1 ? ' differs' : 's differ'} from ${relative(ROOT, RECORD_PATH)}`);
for (const line of differing) console.log(`  ${line}`);
process.exit(1);
