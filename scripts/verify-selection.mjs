// A selection that outlives scrolling, checked in a real browser.
//
//   npm run verify:selection
//
// Separate from `npm run verify` on purpose. That script runs in jsdom, which
// has no layout: the virtualizer never mounts or unmounts anything there, so
// the failure this guards against cannot happen in it. This needs Chromium,
// through Playwright (a devDependency; `npx playwright install chromium` once
// on a machine that has no browser for it yet).
//
// The bug: the reader is virtualized, so once the block a selection STARTED in
// scrolls more than the overscan away it unmounts, the selection's start
// boundary moves to its parent, and the selection re-anchors somewhere else.
// The page itself scrolls (BlockList), so scrolling here is the window's; the
// distances are past the 200-block overscan, so the pins are what is tested.
// A finger drag on the native handles cannot be simulated, so the same thing
// is done programmatically: select, scroll the start block far out of the
// mounted range, scroll back (or extend the selection the way a dragged handle
// does), then tap Translate on the rail — the real action — and read what it
// resolved from the card it stored. The provider's network is blocked, so the
// card is stored as a failed translation, carrying the anchors and the
// sourceText that readSelection produced. No API key is spent and no test hook
// exists in the app.
//
// A second synthetic book then checks what a paragraph renders against what is
// stored ("rendered text", below): every annotation layer, turath's honorific
// ligatures and a run of spaces in one place, the text content of every
// paragraph against Block.text, and a dozen selections over the seams between
// them read back through the same Translate.
//
// Last, the selection log (services/selectionLog.ts, selection plan P2):
// with Experimental features off nothing is recorded and its section is
// hidden; turned on, a tap and a selection translated are recorded, and
// "Copy selection report" copies the anchor the action resolved, as its
// length and two ends, with no key and never the whole selection.
//
// Runs every case on a desktop profile and on touch-tablet profiles in
// landscape and portrait (hasTouch + isMobile).
// Against a running build:  VERIFY_URL=http://localhost:4173/ node scripts/verify-selection.mjs
// Otherwise it builds nothing itself; `npm run verify:selection` builds first.

import { chromium } from 'playwright';
import { preview } from 'vite';

const BOOK = 'shamela-424242';
const BLOCKS = 1200;

let failures = 0;
let checks = 0;
function check(label, actual, expected) {
  checks++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    ok
      ? `  ok    ${label}`
      : `  FAIL  ${label}\n        expected ${JSON.stringify(expected)?.slice(0, 160)}\n        actual   ${JSON.stringify(actual)?.slice(0, 160)}`,
  );
}

// One block names a person with the honorific after the name, as this kind of
// book does and as a touch selection usually takes it: three words of name,
// three of honorific. The rail offers Biography for up to five words
// (NAME_MAX_WORDS) and counted the honorific among them, so the commonest way
// a name is written was a word too long to look up (FOUND_ISSUES 108).
const NAME_BLOCK = 11;
const NAME = 'عمر بن الخطاب';
const HONORIFIC = 'رضي الله عنه';

/** Distinct Arabic per block, long enough that each one wraps over lines. */
function textOf(index) {
  const text =
    `الفقرة ${index}: إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى، ` +
    `فمن كانت هجرته إلى الله ورسوله فهجرته إلى الله ورسوله — نهاية ${index}.`;
  return index === NAME_BLOCK ? `${text} رواه ${NAME} ${HONORIFIC} في خطبته.` : text;
}
const blockId = (index) => `${BOOK}:p1:${index}`;

// One block carries marked text: an entity, as a detected verse, ḥadīth or
// name is. BlockText renders an entity in a span of its own with
// role="button", and index.css made every [role='button'] unselectable, so
// the browser left those words out of Selection.toString() — which was where a
// selection inside one block took its text (readSelection), and is still what
// the rail reads to decide what to offer (peekSelection). Found on the
// owner's book by the reproduction harness (FOUND_ISSUES 107): a marked name
// selected for Biography gave the rail nothing to show, and a name selected
// with «رضي الله عنه» after it was looked up as «رضي الله عنه» alone. Since
// FOUND_ISSUES 187's fix readSelection takes one block's text from storage, so
// what the browser itself gives back is checked here too, or the stored card
// would no longer show a return of 107.
const MARKED_BLOCK = 9;
const MARKED_WORDS = 'الأعمال بالنيات';
const MARKED_START = textOf(MARKED_BLOCK).indexOf(MARKED_WORDS);
const MARKED_END = MARKED_START + MARKED_WORDS.length;

/** What a selection from (start, offset) to (end, offset) must yield. */
function expectedText(start, startOffset, end, endOffset) {
  if (start === end) return textOf(start).slice(startOffset, endOffset);
  const parts = [textOf(start).slice(startOffset)];
  for (let i = start + 1; i < end; i++) parts.push(textOf(i));
  parts.push(textOf(end).slice(0, endOffset));
  return parts.join('\n\n');
}

async function seed(page) {
  await page.evaluate(
    async ({ book, count, texts, marked }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('shamela-reader');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const put = (store, rows) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(store, 'readwrite');
          for (const row of rows) tx.objectStore(store).put(row);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      await put('books', [{
        id: book, shamelaId: 424242, title: 'كتاب الاختبار', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 1,
        importStatus: 'complete', totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null,
        // The size of the name index the entities were built against: none is
        // imported here, so 0 says they are current and the reader keeps the
        // one written below instead of detecting afresh (as checks U and P do).
        nameIndexSize: 0,
      }]);
      await put('entities', [marked]);
      await put('pages', [{ id: `${book}:p1`, bookId: book, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 }]);
      await put('blocks', Array.from({ length: count }, (_, i) => ({
        id: `${book}:p1:${i}`, bookId: book, pageId: `${book}:p1`, order: i, type: 'body',
        text: texts[i], normalized: texts[i], contentHash: `h${i}`, hadithNumber: null,
        tocNodeId: null, spans: [], anchor: null,
      })));
      db.close();
    },
    {
      book: BOOK, count: BLOCKS, texts: Array.from({ length: BLOCKS }, (_, i) => textOf(i)),
      marked: {
        id: 'entity-marked', bookId: BOOK, startBlockId: blockId(MARKED_BLOCK), startOffset: MARKED_START,
        endBlockId: blockId(MARKED_BLOCK), endOffset: MARKED_END, type: 'person', reference: MARKED_WORDS,
        label: MARKED_WORDS, matchQuality: 'exact', detectedAt: 1,
      },
    },
  );
}

/** Select from a character offset in one block to one in another, as the handles would. */
async function select(page, from, fromOffset, to, toOffset) {
  await page.evaluate(
    ({ from, fromOffset, to, toOffset }) => {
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
    },
    { from, fromOffset, to, toOffset },
  );
}

/** Move the selection's focus, the way dragging the far handle does. */
async function extendTo(page, to, toOffset) {
  await page.evaluate(
    ({ to, toOffset }) => {
      const element = document.querySelector(`[data-block-id="${to}"]`);
      if (!element) throw new Error(`block ${to} is not mounted`);
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let seen = 0;
      while (walker.nextNode()) {
        const length = walker.currentNode.textContent.length;
        if (seen + length >= toOffset) {
          window.getSelection().extend(walker.currentNode, toOffset - seen);
          return;
        }
        seen += length;
      }
    },
    { to, toOffset },
  );
}

/** Scroll the page until `index` is on screen, in steps, as a reader would. */
async function scrollUntilMounted(page, index) {
  for (let step = 0; step < 600; step++) {
    const there = await page.evaluate((id) => {
      const element = document.querySelector(`[data-block-id="${id}"]`);
      if (!element) return false;
      element.scrollIntoView({ block: 'center' });
      return true;
    }, blockId(index));
    if (there) {
      await page.waitForTimeout(250);
      return;
    }
    await page.evaluate(() => window.scrollBy(0, 1200));
    await page.waitForTimeout(30);
  }
  throw new Error(`could not scroll to block ${index}`);
}

async function scrollToTop(page) {
  for (let step = 0; step < 600; step++) {
    const top = await page.evaluate(() => {
      window.scrollBy(0, -1500);
      return window.scrollY;
    });
    await page.waitForTimeout(30);
    if (top === 0) break;
  }
  await page.waitForTimeout(250);
}

/** The lowest-numbered block in the DOM — how far the start has been left behind. */
async function lowestMounted(page) {
  return page.evaluate(() =>
    Math.min(...Array.from(document.querySelectorAll('[data-block-id]'), (el) =>
      Number(el.getAttribute('data-block-id').split(':').pop()))),
  );
}

/** Where the browser's selection actually sits, for the log. */
async function describeSelection(page) {
  return page.evaluate(() => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return 'no selection';
    const owner = (node) => {
      for (let n = node; n; n = n.parentNode) {
        if (n instanceof HTMLElement && n.hasAttribute('data-block-id')) {
          return `block ${n.getAttribute('data-block-id').split(':').pop()}`;
        }
      }
      return node instanceof HTMLElement ? `<${node.tagName.toLowerCase()} class="${node.className}">` : 'outside any block';
    };
    const range = selection.getRangeAt(0);
    return `starts in ${owner(range.startContainer)}, ends in ${owner(range.endContainer)}`;
  });
}

/** Tap Translate on the rail and read back the card it stored. */
async function translateAndRead(page) {
  await page.waitForTimeout(300); // the rail appears on a debounced selectionchange
  console.log(`  (selection ${await describeSelection(page)})`);
  const rail = page.getByRole('button', { name: 'Translate', exact: true });
  if ((await rail.count()) === 0) return null;
  await rail.click();
  for (let attempt = 0; attempt < 50; attempt++) {
    const card = await page.evaluate(async () => {
      const db = await new Promise((resolve) => {
        const request = indexedDB.open('shamela-reader');
        request.onsuccess = () => resolve(request.result);
      });
      const cards = await new Promise((resolve) => {
        const request = db.transaction('cards').objectStore('cards').getAll();
        request.onsuccess = () => resolve(request.result);
      });
      db.close();
      return cards.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
    });
    if (card) return card;
    await page.waitForTimeout(100);
  }
  return null;
}

async function clearCards(page) {
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => resolve(request.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction('cards', 'readwrite');
      tx.objectStore('cards').clear();
      tx.oncomplete = resolve;
    });
    db.close();
  });
}

function anchorsOf(card) {
  return card && {
    startBlockId: card.startBlockId,
    startOffset: card.startOffset,
    endBlockId: card.endBlockId,
    endOffset: card.endOffset,
  };
}

// ---- rendered text ------------------------------------------------------------
//
// Selection offsets count the characters of a paragraph's text nodes
// (selection.ts, offsetWithin), so they mean Block.text only while the page
// shows Block.text verbatim, under every layer BlockText draws (BlockText's
// own comment says why). This book puts every layer in a few paragraphs: the
// parser's four inline span kinds; a verse entity and a name entity under one
// span mark that starts inside the one and ends inside the other; a ḥadīth
// entity across two paragraphs with a narrator just before it; a block mark;
// digits, Latin and tatweel; turath's honorific ligatures, one glued to a name
// inside a name entity and ﷺ opening a segment right where a span mark ends,
// with their words drawn by CSS (index.css, `.honorific`); a turath-style
// paragraph with runs of two and three spaces, which turath does not collapse
// (ingest/turathBook.ts); vowelled paragraphs with tanwīn; and a search
// match. Every sentence was written for this check and is from no book,
// except the few words of Qurʾān (20:114) the verse entity covers.
// Measured first on c509596 and e97fb41 (docs/plans/selection.md, M1–M5).

const RENDERED_BOOK = 'shamela-434343';
const renderedId = (index) => `${RENDERED_BOOK}:p1:${index}`;
const RADI = '﵁'; // ﵁ رضي الله عنه
const RAHIMA = '﵀'; // ﵀ رحمه الله
const SALLA = 'ﷺ'; // ﷺ صلى الله عليه وسلم
const JALLA = 'ﷻ'; // ﷻ جل جلاله
const RENDERED_TEXTS = [
  'تنبيه: قال الشيخ في درسه إن قوله تعالى ﴿وقل رب زدني علما﴾ [طه: ١١٤] أصل في طلب المزيد، وذكر خالد بن سعيد قول بعضهم ((من صبر على الدرس فهم)) ثم مضى.',
  'حدثنا يوسف بن حماد قال: كان شيخنا يقول للطلاب: «اجلسوا للعلم بسكينة،',
  'واسألوا عما لا تعلمون» ثم يبدأ الدرس بعد ذلك.',
  'باب في آداب المجلس وفي العمل بالعلم، وفيه مسائل يذكرها المعلم لطلابه أول كل درس.',
  'سنة ١٤٤٥ هـ (2024 م) قرأنا الجـــزء 3 من كتاب Notes على الشيـخ، وعدد صفحاته ٢٥ صفحة.',
  `وذكر الشيخ أبا هريرة${RADI} في درسه، وكان يصلي على النبي ${SALLA} في أوله، وذكر مالكا${RAHIMA} ثم قال: الله ${JALLA} أعلم.`,
  'قال  المعلم   لطلابه:  اقرؤوا   الدرس  قبل   المجلس.',
  `قَالَ شَيْخٌ${RAHIMA}: طَالِبٌ صَادِقٌ يَجِدُ عِلْمًا نَافِعًا، وَذَكَرَ أَنَسًا${RADI} فِي دَرْسِهِ.`,
  'كَتَبَ طَالِبٌ دَرْسًا جَدِيدًا فِي دَفْتَرٍ صَغِيرٍ.',
  'وفي آخر المجلس قدم المضيف سفرجلا للحاضرين ثم انصرفوا.',
  ...Array.from({ length: 14 }, (_, i) => `فقرة ${i + 10} من الكتاب الثاني، كتبت للتحقق من النص المعروض وليست من كتاب حقيقي.`),
];
/** Where `phrase` starts in a paragraph of the rendered-text book (the first occurrence). */
function at(index, phrase) {
  const offset = RENDERED_TEXTS[index].indexOf(phrase);
  if (offset === -1) throw new Error(`"${phrase}" is not in paragraph ${index}`);
  return offset;
}
/** Where `phrase` ends in a paragraph of the rendered-text book. */
const after = (index, phrase) => at(index, phrase) + phrase.length;
const SEARCH_WORD = 'سفرجل';
const SEARCH_BLOCK = 9;
/** A word whose root is the dictionary's one entry, for the double-tap control. */
const WORD = 'العمل';
const WORD_BLOCK = 3;
const RENDERED_DICTIONARY = 'shamela-535353';
/** The paragraph Reading mode's quick translation opens under: plain text under a block mark. */
const QUICK_BLOCK = 3;
/** A plain paragraph (one text node, no layer) for FOUND_ISSUES 191's element ends. */
const ELEMENT_BLOCK = 12;

function renderedRows() {
  const range = (index, phrase) => ({ startBlockId: renderedId(index), startOffset: at(index, phrase), endBlockId: renderedId(index), endOffset: after(index, phrase) });
  const entity = (id, type, reference, anchors) => ({
    id, bookId: RENDERED_BOOK, ...anchors, type, reference, label: reference, matchQuality: 'exact', detectedAt: 1,
  });
  const mark = (id, kind, scope, anchors) => ({
    id, bookId: RENDERED_BOOK, ...anchors, kind, scope, note: null, createdAt: 1, collapsed: false,
  });
  const spans = [
    { start: at(0, 'تنبيه:'), end: after(0, 'تنبيه:'), kind: 'emphasis' },
    { start: at(0, 'وقل رب زدني علما'), end: after(0, 'وقل رب زدني علما'), kind: 'quran' },
    { start: at(0, '[طه: ١١٤]'), end: after(0, '[طه: ١١٤]'), kind: 'quran_ref', reference: '20:114' },
    { start: at(0, '((من صبر'), end: after(0, 'فهم))'), kind: 'quote' },
  ];
  const blank = (index) => ({
    id: renderedId(index), bookId: RENDERED_BOOK, pageId: `${RENDERED_BOOK}:p1`, order: index, type: 'body',
    text: RENDERED_TEXTS[index], normalized: RENDERED_TEXTS[index], contentHash: `r${index}`, hadithNumber: null,
    tocNodeId: null, spans: index === 0 ? spans : [], anchor: null,
  });
  // The dictionary: one page, one root entry (ع م ل), as check R seeds it. Synthetic.
  const entryText = '(ع م ل) : مدخل تجريبي للتحقق من المعجم، وليس من كتاب حقيقي.';
  return {
    books: [
      {
        id: RENDERED_BOOK, shamelaId: 434343, title: 'كتاب النص المعروض', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 2, importStatus: 'complete',
        totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null, nameIndexSize: 0,
      },
      {
        id: RENDERED_DICTIONARY, shamelaId: 535353, title: 'معجم تجريبي', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 3, importStatus: 'complete',
        totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null, role: 'dictionary',
      },
    ],
    pages: [
      { id: `${RENDERED_BOOK}:p1`, bookId: RENDERED_BOOK, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 },
      { id: `${RENDERED_DICTIONARY}:p1`, bookId: RENDERED_DICTIONARY, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 },
    ],
    blocks: [
      ...RENDERED_TEXTS.map((_, index) => blank(index)),
      {
        id: `${RENDERED_DICTIONARY}:p1:0`, bookId: RENDERED_DICTIONARY, pageId: `${RENDERED_DICTIONARY}:p1`, order: 0, type: 'body',
        text: entryText, normalized: entryText, contentHash: 'd0', hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
      },
    ],
    dictionaryEntries: [{ id: 'dict-r', bookId: RENDERED_DICTIONARY, root: 'عمل', rootDisplay: 'ع م ل', pageIndex: 1, volume: 1, printPage: 1 }],
    entities: [
      entity('r-verse', 'quran', '20:114', range(0, 'وقل رب زدني علما')),
      entity('r-name', 'person', 'خالد بن سعيد', range(0, 'خالد بن سعيد')),
      entity('r-hadith', 'hadith', 'synthetic:1', {
        startBlockId: renderedId(1), startOffset: at(1, '«'), endBlockId: renderedId(2), endOffset: after(2, '»'),
      }),
      entity('r-narrator', 'narrator', 'يوسف بن حماد', range(1, 'يوسف بن حماد')),
      entity('r-glued', 'person', 'أبا هريرة', range(5, `أبا هريرة${RADI}`)),
    ],
    marks: [
      // Starts inside the verse and ends inside the name.
      mark('r-read-across', 'read', 'span', {
        startBlockId: renderedId(0), startOffset: at(0, 'زدني'), endBlockId: renderedId(0), endOffset: after(0, 'خالد بن'),
      }),
      mark('r-skip-block', 'skip', 'block', {
        startBlockId: renderedId(3), startOffset: 0, endBlockId: renderedId(3), endOffset: RENDERED_TEXTS[3].length,
      }),
      // Ends exactly where ﷺ starts, so the sign opens the next segment.
      mark('r-read-before-sign', 'read', 'span', {
        startBlockId: renderedId(5), startOffset: at(5, 'يصلي'), endBlockId: renderedId(5), endOffset: at(5, SALLA),
      }),
    ],
  };
}

/** Write synthetic rows ({ store: [row, …] }) straight into the app's database. */
async function putRows(page, rows) {
  await page.evaluate(async (rows) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    for (const [store, list] of Object.entries(rows)) {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        for (const row of list) tx.objectStore(store).put(row);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    }
    db.close();
  }, rows);
}

/** Every mounted paragraph of the rendered-text book whose text content is not its Block.text. */
async function renderedMismatches(page) {
  return page.evaluate(({ book, texts }) => {
    const mismatched = [];
    let mounted = 0;
    for (const element of document.querySelectorAll(`[data-block-id^="${book}:"]`)) {
      const index = Number(element.getAttribute('data-block-id').split(':').pop());
      mounted++;
      if (element.textContent !== texts[index]) mismatched.push({ index, shown: element.textContent });
    }
    return { mounted, mismatched };
  }, { book: RENDERED_BOOK, texts: RENDERED_TEXTS });
}

/**
 * The point at the middle of `phrase` in a paragraph, or, given `sign`, of
 * the drawn words of the honorific holding that sign.
 */
async function pointOn(page, index, phrase, sign = null) {
  return page.evaluate(({ id, phrase, sign }) => {
    const element = document.querySelector(`[data-block-id="${id}"]`);
    element.scrollIntoView({ block: 'center' });
    let rect;
    if (sign !== null) {
      // The widest of its line boxes: the words can wrap, and the middle of
      // the box round both lines is someone else's text.
      const honorific = Array.from(element.querySelectorAll('.honorific')).find((candidate) => candidate.textContent === sign);
      rect = Array.from(honorific?.getClientRects() ?? []).sort((a, b) => b.width - a.width)[0];
    } else {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const found = walker.currentNode.textContent.indexOf(phrase);
        if (found === -1) continue;
        const range = document.createRange();
        range.setStart(walker.currentNode, found);
        range.setEnd(walker.currentNode, found + phrase.length);
        rect = range.getBoundingClientRect();
        break;
      }
    }
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: rect.width } : null;
  }, { id: renderedId(index), phrase, sign });
}

/**
 * Double-tap a word, then the drawn words of ﷺ in paragraph 5 (outside any
 * entity, so a tap there opens no sheet of its own): whether each opened the
 * dictionary sheet, and what the browser had selected when the double-tap
 * arrived (trimmed: Chromium on Windows takes the space after a word too).
 */
async function doubleTaps(page) {
  const sheet = page.locator('[role="dialog"]', { hasText: 'Dictionary' });
  const opens = async (point) => {
    await page.evaluate(() => {
      window.__selectedAtDoubleTap = null;
      window.addEventListener('dblclick', () => {
        window.__selectedAtDoubleTap = window.getSelection()?.toString().trim() ?? '';
      }, { capture: true, once: true });
    });
    await page.mouse.dblclick(point.x, point.y);
    const opened = await sheet.waitFor({ timeout: 3000 }).then(() => true, () => false);
    const selected = await page.evaluate(() => window.__selectedAtDoubleTap);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await page.waitForTimeout(300);
    return { opened, selected };
  };
  const word = await opens(await pointOn(page, WORD_BLOCK, WORD));
  const drawn = await pointOn(page, 5, null, SALLA);
  const sign = await opens(drawn);
  return { word, sign, drawnWidth: Math.round(drawn.width) };
}

/** Select inside the rendered-text book, tap Translate, and read back what the card stored. */
async function translateRendered(page, from, to) {
  return (await translateRenderedBeside(page, from, to)).card;
}

/** The same, with the browser's own text of the selection beside the card. */
async function translateRenderedBeside(page, [from, fromOffset], [to, toOffset]) {
  await clearCards(page);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await select(page, renderedId(from), fromOffset, renderedId(to), toOffset);
  const browser = await page.evaluate(() => window.getSelection().toString());
  const card = await translateAndRead(page);
  return { card: card && { ...anchorsOf(card), sourceText: card.sourceText }, browser };
}

/** What a selection from (from, offset) to (to, offset) must store, in reading order. */
function expectedRendered([from, fromOffset], [to, toOffset], sourceText) {
  const [start, end] = from < to || (from === to && fromOffset <= toOffset)
    ? [[from, fromOffset], [to, toOffset]]
    : [[to, toOffset], [from, fromOffset]];
  return {
    startBlockId: renderedId(start[0]), startOffset: start[1], endBlockId: renderedId(end[0]), endOffset: end[1],
    sourceText: sourceText ?? (start[0] === end[0]
      ? RENDERED_TEXTS[start[0]].slice(start[1], end[1])
      : [RENDERED_TEXTS[start[0]].slice(start[1]), ...RENDERED_TEXTS.slice(start[0] + 1, end[0]), RENDERED_TEXTS[end[0]].slice(0, end[1])].join('\n\n')),
  };
}

async function renderedText(page, base, touch) {
  console.log('  -- rendered text --');
  await putRows(page, renderedRows());
  await page.goto(`${base}#/read/${encodeURIComponent(RENDERED_BOOK)}`);
  await page.reload();
  await page.locator(`[data-block-id="${renderedId(0)}"]`).waitFor();
  await page.waitForTimeout(500);

  // ---- every layer is drawn, and the text is still Block.text -------------
  const layers = await page.evaluate((book) => {
    const inBlock = (index, selector) =>
      document.querySelector(`[data-block-id="${book}:p1:${index}"]`)?.querySelectorAll(selector).length ?? 0;
    const entitiesIn = (index) =>
      [...new Set(Array.from(
        document.querySelector(`[data-block-id="${book}:p1:${index}"]`)?.querySelectorAll('[data-entity-id]') ?? [],
        (element) => element.getAttribute('data-entity-id'),
      ))].sort();
    return {
      // emphasis, quran, quran_ref, quote: SPAN_CLASS in annotations.ts.
      spanKinds: ['.font-bold', '.text-verse.font-medium', '[class*="text-[0.8em]"]', '[class*="text-ink/90"]']
        .map((selector) => inBlock(0, selector) > 0),
      entities: [0, 1, 2, 5].map(entitiesIn),
      read: [inBlock(0, '.mark-read') > 0, inBlock(5, '.mark-read') > 0],
      skip: inBlock(3, '.mark-skip') > 0,
      honorifics: document.querySelectorAll(`[data-block-id^="${book}:"] .honorific`).length,
    };
  }, RENDERED_BOOK);
  check(
    'rendered text: every layer is drawn (four span kinds, five entities, two span marks and a block mark, six honorifics)',
    layers,
    {
      spanKinds: [true, true, true, true],
      entities: [['r-name', 'r-verse'], ['r-hadith', 'r-narrator'], ['r-hadith'], ['r-glued']],
      read: [true, true],
      skip: true,
      honorifics: 6,
    },
  );
  const study = await renderedMismatches(page);
  check('  every mounted paragraph\'s text content is its Block.text, in Study', study, { mounted: RENDERED_TEXTS.length, mismatched: [] });
  const signs = await page.evaluate((book) =>
    Array.from(document.querySelectorAll(`[data-block-id^="${book}:"] .honorific`), (element) => element.textContent),
  RENDERED_BOOK);
  check('  each honorific holds exactly its one sign, its words drawn by CSS', signs, [RADI, SALLA, RAHIMA, JALLA, RAHIMA, RADI]);

  // ---- FOUND_ISSUES 190, pinned as today's behaviour -----------------------
  // The drawn words are generated content, with no text of their own to hit.
  // In Study the browser's double-click word selection takes the zero-size
  // sign beside them, so the dictionary is asked for «ﷺ»; in Reading mode
  // (below) wordAtPoint finds no character under them and nothing opens. A
  // double-tap on a word opens the sheet in both, so the dictionary is there.
  // To change only on the owner's answer to the plan's Q20.
  const studyTaps = await doubleTaps(page);
  check(
    '  190 today: in Study a double-tap on the drawn words of ﷺ selects the sign itself, and the dictionary is asked for it',
    { word: studyTaps.word.opened, sign: studyTaps.sign, drawn: studyTaps.drawnWidth > 20 },
    { word: true, sign: { opened: true, selected: SALLA }, drawn: true },
  );
  const signOnly = await page.evaluate(({ id, offset }) => {
    const element = document.querySelector(`[data-block-id="${id}"]`);
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let seen = 0;
    while (walker.nextNode()) {
      const length = walker.currentNode.textContent.length;
      if (seen + length > offset) {
        const range = document.createRange();
        range.setStart(walker.currentNode, offset - seen);
        range.setEnd(walker.currentNode, offset - seen + 1);
        return { text: range.toString(), widths: Array.from(range.getClientRects(), (rect) => rect.width) };
      }
      seen += length;
    }
    return null;
  }, { id: renderedId(5), offset: at(5, SALLA) });
  check(
    '  190 today: a range over exactly ﷺ is the sign, and is drawn 0 px wide (nothing to highlight)',
    { text: signOnly?.text, wide: signOnly?.widths.some((width) => width > 0.5) },
    { text: SALLA, wide: false },
  );

  // ---- a search match ------------------------------------------------------
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByPlaceholder('بحث في هذا الكتاب…').fill(SEARCH_WORD);
  await page.getByText('1 result').waitFor({ timeout: 10_000 });
  await page.locator('button', { hasText: SEARCH_WORD }).first().click();
  await page.waitForTimeout(600);
  const highlighted = await page.evaluate((id) => document.querySelector(`[data-block-id="${id}"] mark`)?.textContent ?? null, renderedId(SEARCH_BLOCK));
  const searched = await renderedMismatches(page);
  check(
    '  with a search match opened through the search panel, the match is marked and every paragraph is still its Block.text',
    { highlighted, ...searched },
    { highlighted: SEARCH_WORD, mounted: RENDERED_TEXTS.length, mismatched: [] },
  );
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();

  // ---- selections over the seams store exactly the offsets selected --------
  const cases = [
    ['from the emphasis into the verse', [0, 2], [0, at(0, 'رب')]],
    ['from inside the verse to inside the name, across the mark\'s start, the citation and the quotation', [0, at(0, 'زدني') - 2], [0, after(0, 'خالد') - 1]],
    ['exactly the span mark', [0, at(0, 'زدني')], [0, after(0, 'خالد بن')]],
    ['backwards, from the quotation back into the citation', [0, after(0, 'الدرس')], [0, at(0, '١١٤')]],
    ['across two paragraphs, through the ḥadīth', [1, at(1, 'حماد')], [2, after(2, 'تعلمون»')]],
    ['from the narrator into the ḥadīth', [1, at(1, 'بن حماد')], [1, after(1, 'للعلم')]],
    ['inside the block mark', [3, at(3, 'آداب')], [3, after(3, 'المعلم')]],
    ['from inside the tatweel to inside the Latin', [4, at(4, 'ـــ') + 1], [4, at(4, 'Notes') + 3]],
    ['from inside the glued name to just after its sign', [5, at(5, 'هريرة') + 2], [5, after(5, RADI)]],
    ['from the sign that opens a segment where the mark ends', [5, at(5, SALLA)], [5, after(5, 'أوله')]],
    ['from just after ﵀ to just after ﷻ', [5, after(5, RAHIMA)], [5, after(5, JALLA)]],
    ['across the vowelled paragraph\'s signs, word to word', [7, at(7, 'شَيْخٌ')], [7, after(7, 'طَالِبٌ')]],
  ];
  for (const [label, from, to] of cases) {
    check(`  a selection ${label} stores exactly its offsets and text`, await translateRendered(page, from, to), expectedRendered(from, to));
  }

  // ---- FOUND_ISSUES 187: a one-paragraph selection's text -------------------
  // Selection.toString() is not Block.text sliced at the same offsets where an
  // end splits a letter from its harakah, or across a run of spaces the
  // browser draws as one. readSelection took one paragraph's text from it
  // until 187 was fixed, and takes it from Block.text now. Each case checks
  // both: the card has the stored text, and the browser's own text is still
  // the different one, so the case still exercises what 187 was.
  const fault = async (label, from, to, browser) => {
    const found = await translateRenderedBeside(page, from, to);
    check(label, found, { card: expectedRendered(from, to), browser });
  };
  const tanwin = [[8, 0], [8, at(8, 'طَالِبٌ') + 'طَالِب'.length]];
  await fault(
    "  187: a selection ending between a letter and its tanwīn has Block.text's text (the browser's runs on to the tanwīn)",
    ...tanwin,
    // One character more than the offsets hold.
    'كَتَبَ طَالِبٌ',
  );
  const spaces = [[6, 0], [6, after(6, 'لطلابه:')]];
  await fault(
    "  187: a selection across runs of spaces has Block.text's text (the browser's collapses each run to one)",
    ...spaces,
    'قال المعلم لطلابه:',
  );
  const inRuns = [[6, at(6, '   لطلابه') + 1], [6, at(6, '   الدرس') + 2]];
  await fault(
    "  187: a selection from inside one run of spaces to inside another has Block.text's text, offsets and all",
    ...inRuns,
    // The spaces before the start dropped, the run between collapsed, one
    // kept at the end, where Block.text has two, two and two.
    'لطلابه: اقرؤوا ',
  );
  const sign = [[5, at(5, 'أبا')], [5, after(5, RADI)]];
  await fault(
    "  187: a selection over a name and its glued sign has Block.text's text (the sign, not its words), as the browser's",
    ...sign,
    RENDERED_TEXTS[5].slice(sign[0][1], sign[1][1]),
  );

  // ---- FOUND_ISSUES 191: an end on the paragraph element, not a text node --
  // offsetWithin counts such an end as the block's end, so the offsets come
  // out empty or inverted. 187's fix must not leave the actions with nothing
  // there: readSelection falls back to the browser's text, as before the fix,
  // and the card is still made with it. The anchors are as wrong as before
  // (pinned so a change to them is seen); 191 is left for its own fix.
  const elementEnds = async (setEnds) => {
    await clearCards(page);
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await page.evaluate(({ id, setEnds }) => {
      const paragraph = document.querySelector(`[data-block-id="${id}"]`);
      const range = document.createRange();
      if (setEnds === 'whole') range.selectNodeContents(paragraph);
      else {
        range.setStart(paragraph, 0);
        range.setEnd(paragraph.firstChild, 10);
      }
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    }, { id: renderedId(ELEMENT_BLOCK), setEnds });
    const card = await translateAndRead(page);
    return card && { ...anchorsOf(card), sourceText: card.sourceText };
  };
  const plain = RENDERED_TEXTS[ELEMENT_BLOCK];
  check(
    '  191: a range set on the paragraph element still makes a card with the browser\'s text (its anchors as before, end to end)',
    await elementEnds('whole'),
    { startBlockId: renderedId(ELEMENT_BLOCK), startOffset: plain.length, endBlockId: renderedId(ELEMENT_BLOCK), endOffset: plain.length, sourceText: plain },
  );
  check(
    '  191: a start on the paragraph element still makes a card with the browser\'s text (its start after its end, as before)',
    await elementEnds('start'),
    { startBlockId: renderedId(ELEMENT_BLOCK), startOffset: plain.length, endBlockId: renderedId(ELEMENT_BLOCK), endOffset: 10, sourceText: plain.slice(0, 10) },
  );
  // An end on an element inside the paragraph, the start on text before it:
  // the end counts as the text's end, so the offsets make a range, but one
  // that runs on to the end of the paragraph. The browser's text is the
  // words selected, and that is what the card must have.
  const midElementEnd = async (startOffset, endSelector, childOffset, endText = null) => {
    await clearCards(page);
    await page.evaluate(({ id, startOffset, endSelector, childOffset, endText }) => {
      const paragraph = document.querySelector(`[data-block-id="${id}"]`);
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      let seen = 0;
      let start = null;
      while (walker.nextNode()) {
        const length = walker.currentNode.textContent.length;
        if (seen + length > startOffset) {
          start = [walker.currentNode, startOffset - seen];
          break;
        }
        seen += length;
      }
      const range = document.createRange();
      range.setStart(...start);
      const end = Array.from(paragraph.querySelectorAll(endSelector))
        .find((element) => endText === null || element.textContent === endText);
      range.setEnd(end, childOffset);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    }, { id: renderedId(5), startOffset, endSelector, childOffset, endText });
    const card = await translateAndRead(page);
    return card && { ...anchorsOf(card), sourceText: card.sourceText };
  };
  const fifth = RENDERED_TEXTS[5];
  check(
    '  191: an end after a marked name\'s text, on its span, keeps the browser\'s words, not the rest of the paragraph',
    await midElementEnd(at(5, 'الشيخ'), '[data-entity-id="r-glued"]', 1),
    { startBlockId: renderedId(5), startOffset: at(5, 'الشيخ'), endBlockId: renderedId(5), endOffset: fifth.length, sourceText: fifth.slice(at(5, 'الشيخ'), at(5, RADI)) },
  );
  check(
    '  191: an end on an honorific\'s span, after its sign, keeps the browser\'s words, not the rest of the paragraph',
    await midElementEnd(at(5, 'يصلي'), '.honorific-sign', 1, SALLA),
    { startBlockId: renderedId(5), startOffset: at(5, 'يصلي'), endBlockId: renderedId(5), endOffset: fifth.length, sourceText: fifth.slice(at(5, 'يصلي'), after(5, SALLA)) },
  );

  // ---- Reading mode, a quick translation open --------------------------------
  // The network is cut, so the quick translation shows its error panel, in
  // the paragraph's row and outside the paragraph.
  await clearCards(page);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await page.evaluate((book) => localStorage.setItem(`shamela-reader.reading-mode.${book}`, 'reading'), RENDERED_BOOK);
  await page.reload();
  await page.locator(`[data-block-id="${renderedId(0)}"]`).waitFor();
  await page.waitForTimeout(500);
  const tap = await pointOn(page, QUICK_BLOCK, 'مسائل');
  if (touch) await page.touchscreen.tap(tap.x, tap.y);
  else await page.mouse.click(tap.x, tap.y);
  const quick = page.locator(`[data-quick-translation="${renderedId(QUICK_BLOCK)}"]`);
  const failed = await quick.getByRole('button', { name: /Retry/ }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
  const reading = await renderedMismatches(page);
  check(
    '  in Reading mode with a quick translation open (its error panel), every paragraph is still its Block.text',
    { failed, ...reading },
    { failed: true, mounted: RENDERED_TEXTS.length, mismatched: [] },
  );
  const readingTaps = await doubleTaps(page);
  check(
    '  190 today: in Reading mode too, a double-tap on a word opens the dictionary, on the drawn words nothing (wordAtPoint)',
    { word: readingTaps.word.opened, sign: readingTaps.sign.opened },
    { word: true, sign: false },
  );
  await page.evaluate((book) => localStorage.removeItem(`shamela-reader.reading-mode.${book}`), RENDERED_BOOK);
}

/**
 * The selection log, end to end: off by default and recording nothing, then
 * on, a tap and a translated selection in the reader, and the report copied
 * from Settings → About through the real clipboard.
 */
async function selectionReport(page, base, touch) {
  console.log('  -- selection log --');
  const toHash = (hash) => page.evaluate((next) => { window.location.hash = next; }, hash);
  const heading = page.getByRole('heading', { name: 'Selection log', exact: true });
  const count = page.getByText(/^\d+ records? kept/);

  await toHash('#/settings/about');
  const experimental = page.getByRole('checkbox', { name: /Show experimental features/ });
  await experimental.waitFor();
  check('selection log: its section is hidden while Experimental features is off', await heading.count(), 0);
  await experimental.check();
  await heading.waitFor();
  // Every case above ran with the switch off, double-taps and Reading-mode
  // taps included (the page was last reloaded by "rendered text").
  check('  nothing was recorded while it was off', await count.textContent(), '0 records kept (the last 500).');

  await toHash(`#/read/${encodeURIComponent(BOOK)}`);
  await page.locator(`[data-block-id="${blockId(5)}"]`).waitFor();
  await page.waitForTimeout(300);
  // A tap on plain text first (Study: it opens nothing), then a selection
  // from block 5 to block 8 translated from the rail.
  const tapped = page.locator(`[data-block-id="${blockId(9)}"]`);
  if (touch) await tapped.tap();
  else await tapped.click();
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await select(page, blockId(5), 4, blockId(8), 6);
  const card = await translateAndRead(page);
  check('  the selection was translated', anchorsOf(card),
    { startBlockId: blockId(5), startOffset: 4, endBlockId: blockId(8), endOffset: 6 });

  await toHash('#/settings/about');
  await heading.waitFor();
  let prompted = null;
  const onDialog = (dialog) => {
    prompted = dialog.message();
    void dialog.dismiss();
  };
  page.on('dialog', onDialog);
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.getByRole('button', { name: 'Copy selection report', exact: true }).click();
  await page.getByText('Copied to the clipboard.').waitFor({ timeout: 3000 }).catch(() => {});
  page.off('dialog', onDialog);
  // The system clipboard's line endings are the platform's: Windows hands the
  // text back with CRLF.
  const report = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  if (prompted) console.log(`  (the clipboard was refused; the prompt said: ${prompted})`);
  console.log(`  (report: ${report.split('\n').length} lines)`);

  const text = expectedText(5, 4, 8, 6);
  const characters = Array.from(text);
  const action =
    `action  action="translate" start="${blockId(5)}@4" end="${blockId(8)}@6" ` +
    `length=${characters.length} first=${JSON.stringify(characters.slice(0, 12).join(''))} ` +
    `last=${JSON.stringify(characters.slice(-12).join(''))}`;
  check('  the report opens with the version', /^Ḥāshiya selection report\nversion   \S+/.test(report), true);
  check('  and names the browser once per session', report.match(/  session  agent="/g)?.length ?? 0, 1);
  check(`  it has the tap, as a ${touch ? 'touch' : 'mouse'} pointer on block 9, down and up`,
    [`pointerdown  type="${touch ? 'touch' : 'mouse'}"`, `pointerup  type="${touch ? 'touch' : 'mouse'}"`]
      .map((start) => report.split('\n').some((line) => line.includes(start) && line.includes(`block="${blockId(9)}"`))),
    [true, true]);
  check('  and the debounced peek of the selection, with its raw events counted',
    report.split('\n').some((line) => /  selectionchange  raw=[1-9]\d* active=true /.test(line)),
    true);
  check('  and the anchor Translate resolved, as its length and its first and last 12 characters',
    report.split('\n').some((line) => line.endsWith(action)), true);
  const keys = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => /key/i.test(key)).map((key) => localStorage.getItem(key)));
  check('  no API key in it (the fake test-key-never-sent included)',
    { keysSaved: keys.length > 0, inReport: keys.filter((value) => value && report.includes(value)).length, testKey: report.includes('test-key') },
    { keysSaved: true, inReport: 0, testKey: false });
  check('  and never the whole selection', report.includes(text), false);

  // Its own Clear: Retrieval, above it, has one too.
  await page.locator('section', { has: heading }).getByRole('button', { name: 'Clear', exact: true }).click();
  check('  Clear empties it', await count.textContent(), '0 records kept (the last 500).');
}

async function runProfile(browser, base, name, contextOptions, screenshot) {
  console.log(`\n=== ${name} ===`);
  const context = await browser.newContext(contextOptions);
  // For "Copy selection report", read back through the real clipboard.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log(`  pageerror: ${error.message}`));
  // No translation leaves the machine: the provider's network is cut, so the
  // card is stored as a failed translation with what the selection resolved to.
  await page.route(/generativelanguage\.googleapis\.com|api\.anthropic\.com/, (route) => route.abort());

  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem('shamela-reader.gemini-api-key', 'test-key-never-sent');
  });
  await page.waitForFunction(() => document.body.innerText.length > 0);
  await seed(page);
  await page.goto(`${base}#/read/${encodeURIComponent(BOOK)}`);
  await page.reload();
  await page.locator(`[data-block-id="${blockId(5)}"]`).waitFor();

  // ---- block 5 → block 8, then scroll 5 far out of range and back --------
  // 500 is more than OVERSCAN past 5: without its pin, 5 would unmount.
  await select(page, blockId(5), 4, blockId(8), 6);
  await scrollUntilMounted(page, 500);
  const left = await lowestMounted(page);
  console.log(`  (scrolled away: lowest block in the DOM ${left === 5 ? 'is the pinned 5' : `is ${left}`})`);
  // A pinned block is mounted, not in view: the saved reading position must
  // follow what is on screen, not jump back to the selection's start.
  await page.waitForTimeout(1200); // the position is saved after 900ms still
  const position = await page.evaluate(async (book) => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => resolve(request.result);
    });
    const row = await new Promise((resolve) => {
      const request = db.transaction('positions').objectStore('positions').get(book);
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    return row?.blockOrder ?? null;
  }, BOOK);
  check('  meanwhile the reading position follows the screen, not the pinned block', position !== null && position > 50, true);
  await scrollToTop(page);
  if (screenshot) {
    // Blocks 5–8 in view, so the picture shows the selection itself (or its
    // absence) rather than the paragraphs above it.
    await page.evaluate((id) => {
      document.querySelector(`[data-block-id="${id}"]`)?.scrollIntoView({ block: 'start' });
    }, blockId(4));
    await page.waitForTimeout(400);
    await page.screenshot({ path: screenshot });
  }
  const short = await translateAndRead(page);
  check(
    'after scrolling 5 far away and back, the selection still starts in block 5 at offset 4',
    anchorsOf(short),
    { startBlockId: blockId(5), startOffset: 4, endBlockId: blockId(8), endOffset: 6 },
  );
  check('  and its text is the whole stored range', short?.sourceText ?? null, expectedText(5, 4, 8, 6));

  // ---- block 5 → block 65 selected, 5 scrolled off screen and back ---------
  await clearCards(page);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await scrollToTop(page);
  await select(page, blockId(5), 4, blockId(65), 6);
  await scrollUntilMounted(page, 500);
  await scrollToTop(page);
  const sixty = await translateAndRead(page);
  check(
    'a selection from block 5 to block 65, scrolled away and back, is unchanged',
    anchorsOf(sixty),
    { startBlockId: blockId(5), startOffset: 4, endBlockId: blockId(65), endOffset: 6 },
  );
  check(
    '  and complete, every block in between included',
    Array.from({ length: 59 }, (_, i) => textOf(6 + i)).every(
      (text) => sixty?.sourceText?.includes(text) ?? false,
    ),
    true,
  );
  check('  exactly', sixty?.sourceText ?? null, expectedText(5, 4, 65, 6));

  // ---- block 5 → block 185: the far handle dragged ~180 blocks down -------
  // Within OVERSCAN, so every block it spans stays mounted and the native
  // selection itself (not only the stored-text rebuild) holds the whole range.
  await clearCards(page);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await scrollToTop(page);
  await select(page, blockId(5), 4, blockId(5), 10);
  await scrollUntilMounted(page, 185);
  await extendTo(page, blockId(185), 6);
  const domComplete = await page.evaluate(
    (texts) => {
      const text = window.getSelection().toString();
      return texts.every((t) => text.includes(t));
    },
    Array.from({ length: 179 }, (_, i) => textOf(6 + i)),
  );
  check('a selection dragged across ~180 blocks spans only mounted blocks', domComplete, true);
  const long = await translateAndRead(page);
  check(
    '  and keeps both ends',
    anchorsOf(long),
    { startBlockId: blockId(5), startOffset: 4, endBlockId: blockId(185), endOffset: 6 },
  );
  check('  with the whole text', long?.sourceText ?? null, expectedText(5, 4, 185, 6));

  // ---- a selection inside one block is unchanged --------------------------
  await clearCards(page);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await scrollToTop(page);
  await select(page, blockId(7), 3, blockId(7), 20);
  const single = await translateAndRead(page);
  check('a selection inside one block reads as before', single?.sourceText ?? null, expectedText(7, 3, 7, 20));

  // ---- marked text is part of a selection ---------------------------------
  check('the marked words are rendered as marked text',
    await page.locator(`[data-block-id="${blockId(MARKED_BLOCK)}"] [data-entity-id="entity-marked"]`).textContent().catch(() => null),
    MARKED_WORDS);
  await clearCards(page);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await select(page, blockId(MARKED_BLOCK), MARKED_START - 6, blockId(MARKED_BLOCK), MARKED_END + 8);
  check("the browser's own text of a selection across marked text keeps its words",
    await page.evaluate(() => window.getSelection().toString()),
    expectedText(MARKED_BLOCK, MARKED_START - 6, MARKED_BLOCK, MARKED_END + 8));
  const across = await translateAndRead(page);
  check('a selection across marked text keeps its words', across?.sourceText ?? null,
    expectedText(MARKED_BLOCK, MARKED_START - 6, MARKED_BLOCK, MARKED_END + 8));

  await clearCards(page);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await select(page, blockId(MARKED_BLOCK), MARKED_START, blockId(MARKED_BLOCK), MARKED_END);
  const only = await translateAndRead(page);
  check('a selection of marked text alone brings the rail up, with those words', only?.sourceText ?? null, MARKED_WORDS);

  // ---- a name is offered Biography with its honorific attached -------------
  const offersBiography = async (phrase) => {
    const at = textOf(NAME_BLOCK).indexOf(phrase);
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await select(page, blockId(NAME_BLOCK), at, blockId(NAME_BLOCK), at + phrase.length);
    await page.waitForTimeout(300); // the rail follows a debounced selectionchange
    return (await page.getByRole('button', { name: /^Biography/ }).count()) === 1;
  };
  check('the rail offers Biography for a name', await offersBiography(NAME), true);
  check('  and for the name with its honorific, six words in all', await offersBiography(`${NAME} ${HONORIFIC}`), true);
  check('  but not for the honorific alone', await offersBiography(HONORIFIC), false);
  check('  nor for six words that are not a name', await offersBiography('وإنما لكل امرئ ما نوى، فمن'), false);
  await page.evaluate(() => window.getSelection().removeAllRanges());

  await renderedText(page, base, contextOptions.hasTouch === true);
  await selectionReport(page, base, contextOptions.hasTouch === true);

  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4174, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];

const browser = await chromium.launch();
try {
  await runProfile(browser, base, 'Desktop', { viewport: { width: 1280, height: 800 } });
  await runProfile(browser, base, 'Touch tablet, landscape 960×600', {
    viewport: { width: 960, height: 600 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  }, process.env.SELECTION_SCREENSHOT);
  await runProfile(browser, base, 'Touch tablet, portrait 600×960', {
    viewport: { width: 600, height: 960 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
} finally {
  await browser.close();
  await own?.close();
}

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
