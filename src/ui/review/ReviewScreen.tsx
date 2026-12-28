import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { anotherQuestion, onQuestion, useCanAsk } from '../../app/masalaQuestions';
import { hrefFor } from '../../app/router';
import { placesOf } from '../../masala/draft';
import { daysAfter, reviewQueue, studyDay, type Asking } from '../../masala/review';
import type { Block, Book, MasalaCard, MasalaGrade, MasalaParagraph, MasalaQuestion, TranslationCard } from '../../types';
import { Button, LinkButton, TopBar } from '../kit';
import { inDays } from '../reader/MasalaLine';
import { MasalaQuestionText, MasalaWords, printedPlace, promptForQuestion, SavedWordsNotice } from '../reader/MasalaWords';
import { openFromReview } from '../reader/returnPlace';
import { StoredTranslation } from './StoredTranslation';

// Review (docs/plans/masala-cards.md, PR 3): the masāʾil due today, one at a
// time. The question; the book's own words, when asked for; then how it went.
// Nothing has to be typed, and it works with no key and no network: only
// "Another question", when pressed, sends anything.
//
// Each answer is stored as it is given, and what is still to ask is read from
// the answers (`reviewQueue`), so leaving half-way loses nothing. The card on
// screen, and how much of it is open, is kept in the history entry's own state,
// as the reader's return place is (reader/returnPlace.ts): Back from the book
// finds the card as it was left, and Review opened from the Library starts with
// a question.

type Step = 'question' | 'answer' | 'evidence';

interface Shown extends Asking {
  step: Step;
}

const KEY = 'masalaReview';

function keep(shown: Shown | null): void {
  // Review was left while an answer was being stored: the entry is another screen's now.
  if (window.location.hash !== hrefFor({ name: 'review' })) return;
  const kept = shown && { id: shown.card.id, again: shown.again, step: shown.step, day: studyDay(Date.now()) };
  window.history.replaceState({ ...window.history.state, [KEY]: kept }, '');
}

/**
 * The first card to ask, or the one this history entry was left on, if it is
 * still to be asked. Only on the same day: later the answer must not be the
 * first thing seen.
 */
function opening(ask: readonly Asking[]): Shown | null {
  const kept = (window.history.state as Record<string, unknown> | null)?.[KEY] as { id: string; again: boolean; step: Step; day: number } | null | undefined;
  const left = kept?.day === studyDay(Date.now()) && ask.find(({ card, again }) => card.id === kept.id && again === kept.again);
  if (kept && left) return { ...left, step: kept.step };
  return ask.length > 0 ? { ...ask[0], step: 'question' } : null;
}

const GRADES: readonly [MasalaGrade, string][] = [['forgot', 'Forgot'], ['partly', 'Partly'], ['knew', 'Knew it']];

/**
 * How long a new set of buttons takes no tap, in ms. They stand where the last
 * ones did, so a double tap on "Show answer" would grade the card, and one on a
 * grade would open the next answer.
 */
const SETTLE_MS = 400;

export function ReviewScreen() {
  const { storage } = useApp();
  const [cards, setCards] = useState<readonly MasalaCard[] | null>(null);
  const [books, setBooks] = useState<readonly Book[]>([]);
  // The card is held, not read from the queue at each drawing: at 4:00 a new
  // day's queue may begin with another, under the owner's finger.
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const settled = useRef(false);

  useEffect(() => {
    let live = true;
    let day = NaN;
    // Read again when the app comes back to the front on a later day: a tablet
    // left on Review overnight has a new day's cards.
    const read = () => {
      const today = studyDay(Date.now());
      if (document.visibilityState !== 'visible' || today === day) return;
      day = today;
      Promise.all([storage.listMasalaCards(), storage.listBooks()]).then(
        ([stored, library]) => {
          if (!live) return;
          setBooks(library);
          setCards(stored);
          setShown(opening(reviewQueue(stored, Date.now()).ask));
        },
        (cause: unknown) => live && setFailed(problem('Could not read the saved masāʾil', cause)),
      );
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', read);
    };
  }, [storage]);

  // A question that comes from Gemini meanwhile is for the card's next asking:
  // the one on screen changes only when the owner has asked for it.
  useEffect(
    () => onQuestion((id, question) => setCards((was) => was && was.map((card) => (card.id === id ? { ...card, question } : card)))),
    [],
  );

  const step = shown?.step;
  useLayoutEffect(() => {
    settled.current = false;
    const timer = setTimeout(() => {
      settled.current = true;
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [shown?.card.id, shown?.again, step]);

  const show = (next: Shown | null) => {
    keep(next);
    setShown(next);
  };

  const answer = async (grade: MasalaGrade) => {
    if (!shown || !cards || busy || !settled.current) return;
    setBusy(true);
    setFailed(null);
    const given = { at: Date.now(), grade, ...(shown.again && { again: true as const }) };
    try {
      await storage.addMasalaAnswer(shown.card.id, given);
      const answered = (list: readonly MasalaCard[]) =>
        list.map((card) => (card.id === shown.card.id ? { ...card, answers: [...card.answers, given] } : card));
      const [first] = reviewQueue(answered(cards), given.at).ask;
      // Not over a question that came while the answer was being stored.
      setCards((was) => was && answered(was));
      show(first ? { ...first, step: 'question' } : null);
      box.current?.scrollTo(0, 0);
    } catch (cause) {
      setFailed(problem('Could not store the answer', cause));
    } finally {
      setBusy(false);
    }
  };

  const book = books.find(({ shamelaId }) => shamelaId === shown?.card.shamelaId) ?? null;
  const read = useBook(book);

  const queue = cards && reviewQueue(cards, Date.now());
  const waiting = queue && queue.waiting > 0 && `${queue.waiting} more ${queue.waiting === 1 ? 'waits' : 'wait'} for another day`;

  return (
    <div dir="ltr" className="ltr-isolate flex h-full flex-col">
      <TopBar
        title="Review"
        subtitle={shown && queue ? [`${queue.ask.length} to ask today`, waiting].filter(Boolean).join(' · ') : undefined}
      >
        <LinkButton to={{ name: 'library' }} variant="ghost">
          Library
        </LinkButton>
      </TopBar>

      <div ref={box} className="flex-1 overflow-auto p-6">
        <div className="mx-auto max-w-2xl">
          {failed && (
            <p role="alert" className="mb-4 rounded-md border border-danger-edge bg-danger px-3 py-2 text-sm text-danger-text">
              {failed}
            </p>
          )}
          {!queue && !failed && <p className="text-sm text-muted">Loading…</p>}
          {queue && !shown && (
            <div className="mt-16 text-center">
              <p className="mb-1 text-sm font-medium">{cards.length > 0 ? 'Nothing left to ask today' : 'No saved masāʾil yet'}</p>
              <p className="mb-5 text-sm text-muted">
                {cards.length > 0
                  ? waiting && `${waiting}.`
                  : 'In a book’s Reading mode, tap a paragraph, then “Save masʾala”. It is asked here the next day.'}
              </p>
              <LinkButton to={{ name: 'library' }} variant="primary">
                Library
              </LinkButton>
            </div>
          )}
          {shown && (
            <Card
              key={`${shown.card.id} ${shown.again}`}
              shown={shown}
              book={book}
              read={read}
              onQuestion={(question) =>
                setShown((now) => (now?.card.id === shown.card.id ? { ...now, card: { ...now.card, question } } : now))
              }
              onEvidence={() => settled.current && show({ ...shown, step: 'evidence' })}
            />
          )}
        </div>
      </div>

      {shown && (
        <footer className="shrink-0 border-t border-rule bg-surface px-4 py-3">
          <div className="mx-auto max-w-2xl">
            {shown.step === 'question' ? (
              <button
                type="button"
                onClick={() => settled.current && show({ ...shown, step: 'answer' })}
                className="min-h-14 w-full rounded-md border border-accent bg-accent px-4 text-sm font-medium text-on-solid hover:opacity-90"
              >
                Show answer
              </button>
            ) : (
              <div role="group" aria-label="How did it go?" className="grid grid-cols-3 gap-2">
                {GRADES.map(([grade, label]) => (
                  <button
                    key={grade}
                    type="button"
                    disabled={busy}
                    onClick={() => void answer(grade)}
                    className="min-h-14 rounded-md border border-rule bg-surface px-2 py-1.5 text-sm hover:bg-parchment disabled:opacity-40"
                  >
                    <span className="block font-medium">{label}</span>
                    {/* The second asking moves no date, so there is none to choose by. */}
                    {!shown.again && <span className="block text-xs text-muted">{inDays(daysAfter(shown.card, grade, Date.now()))}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}

function Card({
  shown: { card, again, step },
  book,
  read,
  onQuestion,
  onEvidence,
}: {
  shown: Shown;
  /** Null when the book is no longer in the library. */
  book: Book | null;
  read: ReadBook | null;
  onQuestion: (question: MasalaQuestion) => void;
  onEvidence: () => void;
}) {
  const { settings } = useApp();
  const places = useMemo(() => read && placesOf([card], read.blocks), [read, card]);
  const ruling = card.paragraphs.filter((paragraph) => paragraph.role === 'ruling');
  const evidence = card.paragraphs.filter((paragraph) => paragraph.role === 'evidence');
  const place = printedPlace(card);
  /** Where the masʾala begins in the book now. */
  const target = places && card.paragraphs.map((paragraph) => places.get(paragraph)).find((found) => found);

  // The evidence just asked for comes onto the screen: on a wide one it stands below the buttons' edge.
  const evidenceBox = useRef<HTMLElement>(null);
  const was = useRef(step);
  useEffect(() => {
    if (step === 'evidence' && was.current !== 'evidence') evidenceBox.current?.scrollIntoView({ block: 'nearest' });
    was.current = step;
  }, [step]);

  const passage = (paragraph: MasalaParagraph) => {
    const found = places?.get(paragraph);
    const translation = read?.translations.get(paragraph.text);
    return (
      <li key={paragraph.blockId} data-review-paragraph={paragraph.blockId} className="rounded-md border border-rule bg-surface pt-2">
        {places && (!found || found.changed) && <SavedWordsNotice changed={Boolean(found)} />}
        <MasalaWords text={paragraph.text} fontSize={settings.fontSize} />
        {translation && <StoredTranslation card={translation} />}
      </li>
    );
  };

  return (
    <article data-review-card={card.id}>
      {again && <p className="mb-3 text-sm text-muted">Asked once more, because you forgot it. Its date stays tomorrow.</p>}
      <MasalaQuestionText question={card.question} fontSize={settings.fontSize} />
      <p dir="rtl" className="arabic px-3 text-right text-sm text-muted">
        {/* The book's own heading already begins the question it stands in. */}
        {[card.bookTitle, card.question.from !== 'heading' && card.chapter].filter(Boolean).join(' · ')}
      </p>

      {step !== 'question' && (
        <>
          <section aria-label="Answer" className="mt-5">
            <ul className="flex flex-col gap-2">{ruling.map(passage)}</ul>
          </section>
          {evidence.length > 0 &&
            (step === 'evidence' ? (
              <section ref={evidenceBox} aria-label="Evidence" className="mt-5">
                <h2 className="mb-2 text-xs font-medium text-muted">Evidence</h2>
                <ul className="flex flex-col gap-2">{evidence.map(passage)}</ul>
              </section>
            ) : (
              <button
                type="button"
                onClick={onEvidence}
                className="mt-3 min-h-11 w-full rounded-md border border-dashed border-rule px-3 text-sm text-accent hover:bg-surface"
              >
                Show evidence
              </button>
            ))}
          <div className="mt-4 flex min-h-11 flex-wrap items-center justify-between gap-3">
            {book === null ? (
              <p className="text-sm text-muted">The book is not in the library. These are the words saved.</p>
            ) : (
              target && <Button onClick={() => openFromReview(book.id, target.blockId)}>Open in the book</Button>
            )}
            {place && (
              <p dir="rtl" className="ml-auto text-sm text-muted">
                {place}
              </p>
            )}
          </div>
          <QuestionTools card={card} onQuestion={onQuestion} />
        </>
      )}
    </article>
  );
}

/** For a question that is poor or gives the answer away. Under the answer, where that shows. */
function QuestionTools({ card, onQuestion }: { card: MasalaCard; onQuestion: (question: MasalaQuestion) => void }) {
  const { storage } = useApp();
  const canAsk = useCanAsk();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const change = async (get: () => Promise<MasalaQuestion | null>, what: string) => {
    setAsking(true);
    setFailed(null);
    try {
      const question = await get();
      if (question) onQuestion(question);
    } catch (cause) {
      setFailed(problem(what, cause));
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="mt-3 border-t border-rule pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {canAsk && (
          <Button disabled={asking} onClick={() => void change(() => anotherQuestion(storage, card.id), 'No other question')}>
            {asking ? 'Asking Gemini…' : 'Another question'}
          </Button>
        )}
        <Button variant="ghost" disabled={asking} onClick={() => void change(() => promptForQuestion(storage, card), 'Could not change the question')}>
          Edit question
        </Button>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {failed}
        </p>
      )}
    </div>
  );
}

interface ReadBook {
  blocks: Block[];
  /** The translations stored for the book, by the Arabic they translate; the newest of each. */
  translations: ReadonlyMap<string, TranslationCard>;
}

/**
 * The book of the card on screen, null until it is read: from the question on,
 * so that it is there when the answer is asked for. Read once for all the cards
 * in a row that are from it, for a book can have 50,000 paragraphs.
 */
function useBook(book: Book | null): ReadBook | null {
  const { storage } = useApp();
  const bookId = book?.id;
  const [read, setRead] = useState<{ bookId: string; found: ReadBook } | null>(null);

  useEffect(() => {
    if (bookId === undefined) return;
    let live = true;
    Promise.all([storage.listBlocks(bookId), storage.listQuickTranslations(bookId), storage.listCards(bookId)]).then(
      ([blocks, quick, kept]) => {
        if (!live) return;
        const translations = new Map<string, TranslationCard>();
        for (const row of [...kept, ...quick].sort((a, b) => a.createdAt - b.createdAt)) {
          if (row.status === 'complete' && !row.partial) translations.set(row.sourceText, row);
        }
        setRead({ bookId, found: { blocks, translations } });
      },
      // The card has its own copy of the words, and can be answered from it.
      (cause: unknown) => console.warn('The book of a saved masʾala could not be read', cause),
    );
    return () => {
      live = false;
    };
  }, [storage, bookId]);

  return read && read.bookId === bookId ? read.found : null;
}

const problem = (what: string, cause: unknown) => `${what}: ${cause instanceof Error ? cause.message : String(cause)}`;
