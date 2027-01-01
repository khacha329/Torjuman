# Scholar cards: pass marks, set before the test

Base commit: 2c5c187. This file becomes the plan; only the marks are here so far.

The rule (list of short names and matcher) was built on 11250, 10649, 1711 and 282. It is frozen:
SHA-256 of the list 01d64d938ed6c791…, of the matcher 1a90f8636eba0258…. The four test books were not read before this
commit: 11257 (creed), 21739 (fiqh of all schools; its file was downloaded, not opened), 12010
(uṣūl), 1673 (ḥadīth). Main text only. One run, seed 1.

| | What | Mark |
| --- | --- | --- |
| A | The app names one man: 25 random cases a book, at most 2 of one man. He is the man meant | 95 of 100, no book under 22 of 25 |
| B | 21739: 50 random mentions that it takes for one of the four imams | 49 of 50 |
| C | 15 random paragraphs a book that cite somebody, read and labelled before the rule's answer is seen. Of the mentions of men who are in the file: named rightly, or offered in a list that holds him | 85% |
| D | The name is called unclear: 10 cases a book, everyday words left out. The man meant is in the list, or the card says it may be a man who is not in the file | 36 of 40 |

If A fails, no card opens by itself: the reader always chooses from a list. If B fails, the colours
need another rule. If C fails, the button is not offered as a way to know who is meant without a
warning. Claude judges the cases; a case that cannot be settled from the text counts as wrong.
