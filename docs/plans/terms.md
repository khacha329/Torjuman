# The glossary of terms: what a word means as a technical term

Status: **approved by the owner on 2027-01-01.** PRs 1 and 2 are merged (#130,
#131); PR 3, the last, is on `claude/terms-list`.
Base commit: 42b3ee0. Second of four parts: attributes (done), **terms**, scholar cards, colours.

While reading, the owner selects a word such as «المنطوق» or «القوانين الوضعية» and presses
**Term**. A card says what the word means literally and as a technical term, with a scholar's
definition and its source. No model and no network are used.

The content is Yunus Blum's (ilmpath.xyz), who the owner says approves reuse: 114 terms, each with
an explanation, an Arabic definition with its English and source, and related terms.

**Done when**, on the tablet with the network off: in al-Uṣūl min ʿIlm al-Uṣūl (9942) a selected
term opens its card, in Study and in Reading mode; an everyday word opens the dictionary first;
and removing the file in Settings takes every trace out of the reader.

## What the glossary is, and is not

It was written for **one debate**, ruling by other than what Allah revealed, and is not a general
dictionary of Islamic terms: 41 terms of creed, 33 of uṣūl al-fiqh, 13 legal and political, 12 of
debate, 9 of fiqh, 6 of tafsīr. So:

- 98 of the 114 cards have a passage on what the term does in that debate. It is about the debate,
  not about the page being read, so version 1 leaves it out, with the author's working notes.
- In the eight books below 103 terms occur at least once; 11 never do, such as «التقنين» and
  «الدستور».
- It serves uṣūl best: in 9942 a listed word stands in 42% of the paragraphs, in the sharḥ of
  Thalāthat al-Uṣūl (11257) in 19%.

## The starting idea, challenged

| Starting idea | Changed to | Why |
| --- | --- | --- |
| Mark terms in the text | No mark | The page carries enough marks, and listed words are in 11 to 42% of a book's paragraphs |
| Name a paragraph's terms under it in Reading mode | Not built | **It failed its test**, below |
| Look up any spelling the same way | Two levels: clear words open the card, everyday words are folded under the dictionary | **Everyday words failed their test**, below |
| Find terms by Yunus's aliases | A hand-made list of Arabic spellings | His aliases are in Latin letters |
| Join it to the translation glossary | Kept apart | That one steers the model's English; these are explanations to read |

## The trial

The rule was built on four books: 11250 (creed), 9942 (uṣūl), 832 (fiqh), 1711 (ḥadīth). It and the
marks were then committed (e771f72), before the four test books were opened: 11257 (creed), 10649
(fiqh), 282 (uṣūl), 9260 (ḥadīth). One run, random cases, at most three of one term in a book. A
case fits when the word, where it stands, has a meaning the card explains. Words inside a verse,
headings and footnotes are left out. Traps the four building books showed: «النسخ» is often
"the copies", «المحكم» a dictionary, «المطلق» the man who divorces, «بيعه» "selling it".

| What | Mark | Result | |
| --- | --- | --- | --- |
| Under a paragraph: the meaning fits | 95%, no book under 90% | 70 of 75 (93%); fiqh 16 of 20 | **fail** |
| Under a paragraph: how often | at most 15% of paragraphs, 1.5 names each | 1.9 to 11.5%, at most 1.14 | pass |
| Everyday words, when asked: the meaning fits | 30 of 40 | 28 of 40 | **fail** |

- The mark was written as 76 of 80. 11257 had only 15 cases to give, so it is read as 95%.
- *The five under a paragraph:* «المجتهد» twice for someone who works hard, «ظني» "I think",
  «التأويل» of an oath, «انتفاء الموانع» of an endowment, where the card speaks of takfīr.
- *Everyday words:* «ثابت» was a narrator's name, «الخاص» and «العام» plain "special" and
  "general", «التحريم» the sūra, «قضاء الحاجة» relieving oneself.
- **Claude made the rule and also judged the cases**; the owner has not checked them. Two everyday
  cases are arguable, and would just reach the mark; the cautious reading costs the reader one tap.
- No rule was changed afterwards. The four test books are spent for this question.

What follows, as fixed beforehand: no line under a paragraph, and the card does not open first for
an everyday word. Asking about a clear word remains: of the same 75 cases 70 fit, and there the
reader chose the word. That use had no mark of its own. Nor were the 19 words every student knows
(«الإيمان», «الشرك», «الإجماع») tested; they count as clear.

## What the owner sees

**A clear word or phrase**, one to five words: a **Term** button on the selection rail, only when
there is a card. Selecting one word of a phrase is enough: «الوضعية» finds «القوانين الوضعية».
Long-press selects in Reading mode too, so it works the same there.

**An everyday word:** Dictionary, as today, and under the entry a closed line "Also a term:
ʿilla". It is there even when no dictionary is in the Library, and under Meaning as well.

**The card:**

1. The term in Arabic and transliterated, and its literal meaning.
2. "As a term": the explanation. Where it has several senses, all are shown; none is picked.
3. The definition in Arabic, then English, with its source and link.
4. "More quotes", folded, on the 21 cards that have them.
5. Related terms and the opposite, as buttons that open in place, with Back.
6. "Yunus Blum, ilmpath.xyz".

## The file

- `npm run terms` makes `terms.json` from the site's data and the spelling list, and stops if a
  term has no source or a related term does not exist. About 150 KB.
- Both inputs and the result stay in `/local-data/` and the project's private files, **never in
  the repository**; checks use invented terms.
- Imported in Settings → Library beside Attributes, with a preview, credit and Remove. It is a new
  kind in the store the attributes use: no new database version.
- It goes with a whole-tablet transfer, not with a work backup. Shared links do not carry it.

## PRs, one at a time

1. **The file and the matcher.** Build script, quote check, `src/qul/terms.ts`, `verify:terms`.
   Nothing in the app calls it yet.
2. **Import, the Term button, the card, the line under the dictionary.** Usable from here. The
   owner sees screenshots at both tablet sizes before it merges.
3. **All terms.** A list with search, by field, opened from a card and from Settings: for studying
   the uṣūl terms without a book. Small, and can be dropped.

Marks for these, set now:

| What | Mark |
| --- | --- |
| The 105 definitions and 13 further quotes that link to Shamela are on the page they cite | all; one that fails is corrected or left out |
| The app's matcher agrees with the trial on the eight books | the same words, or each difference explained |
| Looking a selection up | at most 50 ms on the PC |

**PR 1's marks, 2027-01-01: all three met.** The file has 113 terms (Ṭāwūs is left out) and 324
spellings. All 117 definitions and quotes that link to Shamela are on their page (Ṭāwūs had the
118th). Two needed another link: the words of `tabdil` and `tahkim` are in the book they name, on
another page than the link's (corrected in `links`, in the private spelling list). The matcher
gives 26,671 words in the eight books. It differs from the trial in 18: 15 times a longer phrase
takes the word («كفر» in «كفر أكبر»), and 3 times «المقيد» is also found after «حمل المطلق». The
slowest look-up took 1 ms.

The 9 other definitions are shown with the source Yunus gives, and not claimed as checked.

Checks: `typecheck`, `build`, `layers`, `verify:terms`, `verify:selection`, `verify:attributes`,
`verify:storage`, `verify:contrast`; `verify:markup` if a shared piece changes.

**PR 2, as built.** Two small things the plan did not say. A phrase that is only an everyday term
(two words, as «حبر قديم» would be) also gets the Dictionary button, and the sheet says that the
dictionary looks up one word; without that the term could not be reached. And Meaning with no
dictionary in the Library used to say that no entry was found; it now says that there is none.
A term selected inside a quoted verse is not treated apart, and was not tested.

**PR 3, as built.** "All terms" stands at the foot of a card, and beside Remove in Settings. The
list has a search box (a name without its dots, a word of the literal meaning, or Arabic), a button
for each of the file's six fields, and the cards open in place with Back. The explanation is not
searched: its common words would find most of the list. A card folded under the dictionary has no
"All terms", since the list needs the whole sheet.

**Only the tablet can show:** whether the keyboard leaves enough of the list in landscape; whether a two-word term is easily selected by finger; whether the
rail with one more button fits at 600 px; the import in DuckDuckGo; the card with the network off.
By adb over USB, with a synthetic book.

## Left out of version 1

The debate passages; any mark or line in the text; terms on the students' page; a term chosen by
Gemini from the sentence; adding or editing terms; terms in headings and footnotes offered by
themselves (selecting one still works). A line under a paragraph could be tried again only with a
new rule and new test books.

## Risks

- **Doctrine.** The wording is Yunus's, and nine explanations mention the debate. Nothing is
  reworded; each definition carries its source.
- **A spelling not on the list** gives no button, and looks like a missing term. The list grows by
  making the file again.

## Decided and assumed

**The owner, 2026-12-30:** a private file, never in the repository; Yunus credited on every card;
this order of work.

**Assumed by Claude,** easy to change: the debate passages are left out; the button is called
"Term"; the 19 well-known words open their card like any clear word; Ṭāwūs, a person among the
terms, is left for the scholar cards; students do not get it.
