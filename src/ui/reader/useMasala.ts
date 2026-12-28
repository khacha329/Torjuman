import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { onQuestion, wantQuestions } from '../../app/masalaQuestions';
import { newId } from '../../lib/id';
import { canSave, chapterOf, headingQuestion, neighbour, placesOf, startingRole } from '../../masala/draft';
import type { PageMeta } from '../../platform/storage/StorageAdapter';
import type { Block, Book, Entity, MasalaCard, MasalaParagraph, TocNode } from '../../types';

// Reading mode: "Save masʾala" under an open paragraph, and what is saved of it
// (docs/plans/masala-cards.md, PR 2). From the book on the tablet alone: no
// network, no key, and nothing to type. Gemini's wording of the question comes
// afterwards, if it comes (app/masalaQuestions.ts).
//
// Never in a shared view (`offered`): the cards are the owner's.

export type MasalaSheetState =
  | { kind: 'new'; block: Block; anchor: HTMLElement }
  | { kind: 'saved'; id: string; anchor: HTMLElement };

const NONE: readonly MasalaCard[] = [];

export function useMasala({
  book,
  blocks,
  entities,
  tocNodes,
  pageMeta,
  offered,
}: {
  book: Book | null;
  blocks: Block[];
  entities: Entity[];
  tocNodes: TocNode[];
  pageMeta: ReadonlyMap<number, PageMeta>;
  offered: boolean;
}) {
  const { storage } = useApp();
  const [cards, setCards] = useState<readonly MasalaCard[]>(NONE);
  const [sheet, setSheet] = useState<MasalaSheetState | null>(null);

  useEffect(() => {
    if (!offered || !book) return;
    let live = true;
    storage.listMasalaCardsOfBook(book.shamelaId).then(
      // One saved while they were being read is here already.
      (stored) => live && setCards((here) => [...stored.filter((card) => !here.some((own) => own.id === card.id)), ...here]),
      (cause: unknown) => console.warn('The saved masāʾil could not be read', cause),
    );
    return () => {
      live = false;
    };
  }, [storage, book, offered]);

  useEffect(
    () => onQuestion((id, question) => setCards((here) => here.map((card) => (card.id === id ? { ...card, question } : card)))),
    [],
  );

  const places = useMemo(() => placesOf(cards, blocks), [cards, blocks]);
  const byBlock = useMemo(() => {
    const map = new Map<string, MasalaCard[]>();
    for (const card of cards) {
      const under = new Set(card.paragraphs.flatMap((paragraph) => places.get(paragraph)?.blockId ?? []));
      for (const id of under) map.set(id, [...(map.get(id) ?? []), card]);
    }
    return map;
  }, [cards, places]);

  const offers = useCallback((block: Block) => offered && canSave(block), [offered]);
  /** The open paragraphs that can be saved, each with the cards it is already in. */
  const linesFor = useCallback(
    (open: ReadonlySet<string>) => {
      const lines = new Map<string, readonly MasalaCard[]>();
      if (open.size === 0) return lines;
      for (const block of blocks) if (open.has(block.id) && offers(block)) lines.set(block.id, byBlock.get(block.id) ?? NONE);
      return lines;
    },
    [blocks, byBlock, offers],
  );

  const paragraphOf = useCallback(
    (block: Block): MasalaParagraph => ({
      blockId: block.id,
      text: block.text,
      role: startingRole(block, new Map(blocks.map((entry) => [entry.id, entry.order])), entities),
    }),
    [blocks, entities],
  );

  const save = async (paragraphs: MasalaParagraph[]) => {
    const first = blocks.find((block) => block.id === paragraphs[0]?.blockId);
    if (!book || !first) throw new Error('the book is not open');
    const chapter = chapterOf(blocks, first.id, tocNodes);
    const page = pageMeta.get(Number(first.pageId.split(':p')[1] ?? 0));
    const now = Date.now();
    const card: MasalaCard = {
      id: newId('masala'),
      question: headingQuestion(chapter, paragraphs),
      shamelaId: book.shamelaId,
      bookTitle: book.title,
      chapter,
      volume: page?.volume ?? null,
      printPage: page?.printPage ?? null,
      paragraphs,
      answers: [],
      setAside: false,
      createdAt: now,
      updatedAt: now,
    };
    await storage.putMasalaCard(card);
    setCards((here) => [...here, card]);
    wantQuestions();
  };

  const remove = async (id: string) => {
    await storage.deleteMasalaCard(id);
    setCards((here) => here.filter((card) => card.id !== id));
  };

  return {
    offers,
    linesFor,
    sheet,
    /** The card the sheet shows, or undefined when it is saving one. */
    shown: sheet?.kind === 'saved' ? cards.find((card) => card.id === sheet.id) : undefined,
    placeOf: (paragraph: MasalaParagraph) => places.get(paragraph) ?? null,
    open: (block: Block, card: MasalaCard | null, anchor: HTMLElement) =>
      setSheet(card ? { kind: 'saved', id: card.id, anchor } : { kind: 'new', block, anchor }),
    close: () => setSheet(null),
    paragraphOf,
    neighbour: (blockId: string, step: 1 | -1) => neighbour(blocks, blockId, step),
    save,
    remove,
  };
}

export type Masala = ReturnType<typeof useMasala>;
