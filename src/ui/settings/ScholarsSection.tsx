import { commitScholars, inspectScholars, whoText } from '../../qul/scholarsFile';
import { PrivateFileSection } from './PrivateFileSection';

// Settings → Scholars: the private file of Yunus Blum's scholars
// (docs/plans/scholars.md).

export function ScholarsSection() {
  return (
    <PrivateFileSection
      kind="scholars"
      title="Scholars"
      importLabel="Import scholars file"
      noun="scholars"
      inspect={async (text, fileName, byteSize) => inspectScholars(text, fileName, byteSize)}
      commit={commitScholars}
      count={({ file }) => file.scholars.length}
      preview={({ file }) => (
        <p dir="ltr" className="ltr-isolate mt-3 rounded border border-rule bg-surface p-2 text-[13px] leading-relaxed">
          <strong>{file.scholars[0].name}.</strong> {whoText(file.scholars[0])}
        </p>
      )}
    >
      Select a scholar’s name while reading, and Biography says who he is before anything else: his school, his death,
      his works, his teachers and students. A name that several men share gives a list. The content is the author’s, named
      on every card. It is a private file: a shared book never carries it.
    </PrivateFileSection>
  );
}
