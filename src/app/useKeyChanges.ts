import { useSyncExternalStore } from 'react';
import { secrets } from '../services/secrets';

// Re-render when an API key is saved or cleared.
//
// For a component that reads `secrets` while it renders — a "no key yet"
// badge — and so has no state of its own that a save in API keys would change
// (FOUND_ISSUES 105). The value is only a change count; read the keys
// themselves from `secrets` as before.
export function useKeyChanges(): number {
  return useSyncExternalStore(secrets.subscribe, secrets.version, secrets.version);
}
