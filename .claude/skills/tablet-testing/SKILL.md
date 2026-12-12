---
name: tablet-testing
description: Try Torjuman on the owner's Android tablet — staging build, the adb harness in DuckDuckGo, adb reverse, ports. Use when something must be checked on the tablet, or a bug appears only there.
---

# Testing on the tablet

The tablet: Android, touch, S Pen, Chrome or DuckDuckGo, 960×600 and 600×960.
These run on the owner's PC.

## Which way

| To see | Use |
| --- | --- |
| a branch as the released app would be | `npm run stage` (staging site and staging proxy), then open `https://hashiya-staging.khacha329.workers.dev` on the tablet |
| real touches in DuckDuckGo, asserted | check W, below |
| a quick look at the dev server over USB | `npm run dev -- --port 5173 --strictPort`, then `adb reverse tcp:5173 tcp:5173` and open `http://localhost:5173` |

Over `adb reverse` the page is `localhost`, a secure context. Over a LAN
address it is plain HTTP, with no `crypto.subtle` (trap 9).

## Ports

| Port | What |
| --- | --- |
| 5173 | `npm run dev` |
| 4173 | `npm run preview` |
| 5181 | check W; an origin of its own, so the owner's library is never touched |

The deployed Workers accept localhost only on 5173 and 4173, and only
production's; the dev server proxies by itself.

## Check W (adb, DuckDuckGo)

1. Once: Developer options → USB debugging; accept the prompt. `adb devices`
   must say `device`.
2. Left running: `npm run dev -- --port 5181 --strictPort`
3. `npm run verify:device` — it runs `adb reverse` itself. `--only W1,W12`,
   `--orientation landscape`, `--dry`, `--bar bottom` (DuckDuckGo's address
   bar moved to the bottom).

Exit 2 means it could not start (adb, device, dev server, or DuckDuckGo showing
something over the page: dismiss it and rerun). Screenshots go to
`.verify/device/`; only the synthetic fixture's may go into a PR. What it
asserts and how: README, "Testing on the tablet", and the header of
`scripts/verify-device.mjs`.

## DuckDuckGo

- Its WebView cannot be inspected: assert on what the app records (the
  selection log), not on a debugger.
- Downloads and Web Share break there (trap 8).
- Only a finger shows the S Pen's side button, a real double-tap, and how
  long-press and the system action bar feel. Ask the owner.
