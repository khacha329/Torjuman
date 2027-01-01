import { BidiText } from '../../components/BidiText';
import { commitTerms, inspectTerms } from '../../qul/termsFile';
import { PrivateFileSection } from './PrivateFileSection';

// Settings → Technical terms: the private file of Yunus Blum's glossary
// (docs/plans/terms.md).

export function TermsSection() {
  return (
    <PrivateFileSection
      kind="terms"
      title="Technical terms"
      importLabel="Import terms file"
      noun="terms"
      inspect={async (text, fileName, byteSize) => inspectTerms(text, fileName, byteSize)}
      commit={commitTerms}
      count={({ file }) => file.terms.length}
      preview={({ file }) => (
        <p dir="ltr" className="ltr-isolate mt-3 rounded border border-rule bg-surface p-2 text-[13px] leading-relaxed">
          <strong>{file.terms[0].translit}.</strong> <BidiText>{file.terms[0].meaning}</BidiText>
        </p>
      )}
    >
      Select a word or a phrase while reading, and Term says what it means as a technical term of creed, fiqh or uṣūl,
      with a scholar’s definition and its source. A word with an everyday meaning too shows it under the dictionary
      instead. The content is the author’s, named on every card. It is a private file: a shared book never carries it.
    </PrivateFileSection>
  );
}
