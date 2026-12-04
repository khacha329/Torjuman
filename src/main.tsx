import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { initPwaUpdates } from './app/pwaUpdate';

// Registered before React mounts, so a first visit starts precaching while the
// library screen is still loading. It never reloads on its own — see pwaUpdate.
initPwaUpdates();

// The device harness's hooks, on the dev server only (app/devHooks.ts says
// what they do). A build replaces import.meta.env.DEV with false, so the
// branch and the module are dropped; scripts/check-dev-only.mjs, run by
// `npm run build`, fails if they are not.
if (import.meta.env.DEV) void import('./app/devHooks');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
