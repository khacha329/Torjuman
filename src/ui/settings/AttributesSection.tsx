import { commitAttributes, inspectAttributes } from '../../qul/attributes';
import { loadQuranIndex } from '../../quran/quranIndex';
import { PrivateFileSection } from './PrivateFileSection';

// Settings → Allah's attributes: the private file of Yunus Blum's cards
// (docs/plans/attributes.md).

export function AttributesSection() {
  return (
    <PrivateFileSection
      kind="attributes"
      title="Allah’s attributes"
      importLabel="Import attributes file"
      noun="attributes"
      inspect={async (text, fileName, byteSize) => inspectAttributes(text, fileName, byteSize, await loadQuranIndex())}
      commit={commitAttributes}
      count={({ file }) => file.attributes.length}
      preview={({ file, verses, quotes }) => (
        <>
          <ul className="mt-2 list-disc pl-4 text-xs text-muted">
            <li>{verses} verses, with the words that prove the attribute</li>
            <li>{quotes} quotes from scholars</li>
          </ul>
          <p dir="ltr" className="mt-3 rounded border border-rule bg-surface p-2 text-[13px] leading-relaxed">
            <strong>{file.attributes[0].name}.</strong> {file.attributes[0].meaning}
          </p>
        </>
      )}
    >
      When a book quotes a verse for one of Allah’s attributes, tapping the verse shows which one, what it means, and
      what the Salaf said about it, each quote with its book and page. The content is the author’s, named on every
      card. It is a private file: a shared book never carries it.
    </PrivateFileSection>
  );
}
