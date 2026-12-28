import type { MasalaAnswer, MasalaCard, MasalaGrade } from '../types';

// When a masʾala card is asked again (docs/plans/masala-cards.md, "When a card
// returns"). Pure: the date is worked out from the card's answers every time
// and stored nowhere.
//
// Days are numbers, one for each calendar day on this device's clock, so a day
// is a day whether the clocks changed in it or not.

/** Days until the next asking, by how far the card has come. The last one repeats. */
const STEPS = [1, 3, 7, 16, 35, 90, 180];

/** A review just after midnight belongs to the evening before. */
const DAY_STARTS_AT_HOUR = 4;

/** Cards asked in one day. The rest wait. */
export const DAILY_LIMIT = 20;

/** The study day a moment falls in: the number of its calendar day, turning at 4:00 local time. */
export function studyDay(at: number): number {
  const local = new Date(at);
  const day = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()) / 86_400_000;
  return local.getHours() < DAY_STARTS_AT_HOUR ? day - 1 : day;
}

/**
 * The study day a card is next asked on: the day after it was saved, and from
 * then on so many days after it was really answered, late or not.
 *
 * One answer a day counts, the first. The second asking of a forgotten card is
 * marked `again`; the day is looked at as well because two tablets may both
 * have asked the card that day, and joined, that is still one review.
 */
export function dueDay({ createdAt, answers }: Pick<MasalaCard, 'createdAt' | 'answers'>): number {
  let step = 0;
  let from = studyDay(createdAt);
  let answeredOn: number | null = null;
  for (const answer of [...answers].sort((a, b) => a.at - b.at)) {
    const day = studyDay(answer.at);
    if (answer.again || day === answeredOn) continue;
    if (answer.grade === 'forgot') step = 0;
    else if (answer.grade === 'knew') step = Math.min(step + 1, STEPS.length - 1);
    from = day;
    answeredOn = day;
  }
  return from + STEPS[step];
}

/**
 * The cards to ask now, most overdue first, and how many more are due but wait
 * for another day. The limit is the day's, so cards already answered today use
 * it up.
 */
export function cardsToReview(cards: readonly MasalaCard[], now: number): { ask: MasalaCard[]; waiting: number } {
  const today = studyDay(now);
  const answeredToday = (answer: MasalaAnswer) => !answer.again && studyDay(answer.at) === today;
  const left = Math.max(0, DAILY_LIMIT - cards.filter((card) => card.answers.some(answeredToday)).length);
  const due = cards
    .filter((card) => !card.setAside)
    .map((card) => ({ card, day: dueDay(card) }))
    .filter(({ day }) => day <= today)
    // Of cards due the same day, the one saved first.
    .sort((a, b) => a.day - b.day || a.card.createdAt - b.card.createdAt)
    .map(({ card }) => card);
  return { ask: due.slice(0, left), waiting: Math.max(0, due.length - left) };
}

/** One asking of a card. `again`: the second, of a card forgotten earlier in the same day. */
export interface Asking {
  card: MasalaCard;
  again: boolean;
}

/**
 * What a review opened now asks, in order: the day's cards, and after them each
 * card forgotten today that has not been asked its second time. Read from the
 * answers alone, so a review left half-way goes on from where it was.
 */
export function reviewQueue(cards: readonly MasalaCard[], now: number): { ask: Asking[]; waiting: number } {
  const today = studyDay(now);
  const { ask, waiting } = cardsToReview(cards, now);
  const forgotten = cards.flatMap((card) => {
    if (card.setAside) return [];
    const given = card.answers.filter((answer) => studyDay(answer.at) === today).sort((a, b) => a.at - b.at);
    // The first is the one that counted (`dueDay`): another tablet may have asked it later.
    const counted = given.find((answer) => !answer.again);
    return counted?.grade === 'forgot' && !given.some((answer) => answer.again) ? [{ card, at: counted.at }] : [];
  });
  forgotten.sort((a, b) => a.at - b.at);
  return {
    ask: [...ask.map((card) => ({ card, again: false })), ...forgotten.map(({ card }) => ({ card, again: true }))],
    waiting,
  };
}

/** Days until a card is asked again, if it is answered so now. */
export function daysAfter(card: Pick<MasalaCard, 'createdAt' | 'answers'>, grade: MasalaGrade, now: number): number {
  return dueDay({ createdAt: card.createdAt, answers: [...card.answers, { at: now, grade }] }) - studyDay(now);
}
