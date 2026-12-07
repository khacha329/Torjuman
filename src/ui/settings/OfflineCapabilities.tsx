import { useApp } from '../../app/AppContext';
import { useOnline } from '../../app/useOnline';
import { SettingsSection } from '../kit';

// What works without a network, stated plainly so expectations are correct.
//
// Every row here is a real behaviour of the app, not a promise: features that
// need the network are disabled with a specific reason wherever they appear,
// never silently failed.

interface Capability {
  label: string;
  offline: 'yes' | 'no' | 'conditional';
  detail?: string;
}

// The one row that depends on a setting: the on-device translator is parked
// behind Experimental features (AppSettings.experimentalFeatures), and with it
// off nothing translates without a network.
const TRANSLATING_ROW: Capability = {
  label: 'Translating new passages',
  offline: 'conditional',
  detail: 'With the on-device model downloaded. Otherwise needs a cloud provider.',
};
const TRANSLATING_ROW_PARKED: Capability = {
  label: 'Translating new passages',
  offline: 'no',
  detail:
    'Needs a cloud provider. On-device translation is an experimental feature, switched off (Settings → About).',
};

const CAPABILITIES: Capability[] = [
  { label: 'Reading, navigation, contents, search', offline: 'yes' },
  {
    label: 'Qurʾānic verses, Arabic and English',
    offline: 'yes',
    detail: 'The muṣḥaf and Khattab’s translation ship with the app.',
  },
  {
    label: 'Ḥadīth text',
    offline: 'conditional',
    detail:
      'Arabic always. English only where a verified translation was retrieved and cached earlier — never machine-translated.',
  },
  {
    label: 'Tafsīr, similar āyāt and sūrah background',
    offline: 'conditional',
    detail:
      'These ship with the app but install themselves on the first launch with a network, so a brand-new install that has never been online does not have them yet.',
  },
  { label: 'Dictionary lookup', offline: 'yes', detail: 'Once a dictionary is imported.' },
  { label: 'Cached translations, glosses and explanations', offline: 'yes' },
  { label: 'Marks, notes, glossary', offline: 'yes' },
  TRANSLATING_ROW,
  {
    label: 'Sources for a phrase',
    offline: 'conditional',
    detail:
      'Your own books are searched offline and the sentences found are quoted with their ج/ص. turath.io, Shamela, Suggest terms, a quote’s translation and Explain need a connection.',
  },
  { label: 'Downloading books from Shamela', offline: 'no' },
  { label: 'Cloud translation and word meanings', offline: 'no' },
];

export function OfflineCapabilities() {
  const online = useOnline();
  const { settings } = useApp();
  const capabilities = settings.experimentalFeatures
    ? CAPABILITIES
    : CAPABILITIES.map((row) => (row === TRANSLATING_ROW ? TRANSLATING_ROW_PARKED : row));

  return (
    <SettingsSection>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">What works offline</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
            online
              ? 'bg-ok-strong text-ok-ink'
              : 'bg-neutral-strong text-neutral-ink-strong'
          }`}
        >
          {online ? 'online now' : 'offline now'}
        </span>
      </div>

      <ul className="space-y-1.5">
        {capabilities.map((capability) => (
          <li
            key={capability.label}
            className="flex items-start gap-3 border-b border-rule/50 pb-1.5 text-sm last:border-0"
          >
            <span
              className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                capability.offline === 'yes'
                  ? 'bg-ok-strong text-ok-ink'
                  : capability.offline === 'no'
                    ? 'bg-danger-strong text-danger-ink'
                    : 'bg-notice-strong text-notice-ink'
              }`}
            >
              {capability.offline === 'yes'
                ? 'yes'
                : capability.offline === 'no'
                  ? 'needs network'
                  : 'partly'}
            </span>
            <span className="min-w-0">
              {capability.label}
              {capability.detail && (
                <span className="block text-xs text-muted">{capability.detail}</span>
              )}
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-4 text-xs text-muted">
        Offline operation needs the installed app, served over HTTPS. The development
        server on your local network cannot register a service worker over plain HTTP, so
        it will not run offline there.
      </p>
    </SettingsSection>
  );
}
