# Published share bundles

One `.bin` per shared chapter. Each is an encrypted, gzipped `ShareBundle` —
the format is in [`src/share/bundle.ts`](../../src/share/bundle.ts) and the file
layout in [`src/share/crypto.ts`](../../src/share/crypto.ts).

## Publishing one

The app cannot write into a git repository, so export produces a file and you
commit it:

1. In the reader, open the chapter and use **Share this chapter**. It downloads
   `<id>.bin` and shows you the link.
2. Move that file into this directory, or run
   `npm run share:add -- <the file>`, which reads the id from the file's
   header and files it as `<id>.bin` whatever the browser called it.
3. Commit and push to `main`.

The link works as soon as GitHub has the file. It does **not** wait for a
tagged release: bundles are fetched from the branch, exactly as `catalog.json`
is, so publishing a share is one commit rather than a deploy.

## Updating one

An update keeps the link: the same id and key, a new body (your cards, marks
and notes since, or a re-picked range). Make it in the app, either way:

- **Settings → Data → Published chapters → Update** rebuilds the same
  paragraphs with the work added since.
- In the reader, **Share** a range and pick the published link under
  **Publish as**, to widen or narrow it, re-pick it, or give a link published
  before updates existed its range.

Either downloads `<id>.bin` again, under the same name. Then:

1. `npm run share:add -- --replace <the file>` replaces the copy here. Without
   `--replace` the script refuses a file that differs from the one already
   here, prints both sizes and modification times, and exits 1: it cannot tell
   which file is newer, since the revision is inside the encrypted body and
   the script has no key. An identical file is skipped either way.
2. Commit and push to `main`.

Visitors get the new version on their next load, once GitHub's cache lets go
of the old file: usually within a few minutes, a guess until it is measured.
A page already open keeps the version it loaded until it is reloaded.
If raw.githubusercontent cannot be reached, a visitor gets the copy shipped
with the last release instead, which after an update is an older version.
It stays that way until the next release.

Git keeps every version pushed, all under the one key, so anyone holding the
link can read every earlier version too, notes later deleted included. A
version that must not reach them is a new link, not an update.

Two tablets that both hold the record (after a transfer) can each update the
same share. The last one pushed wins, and the revision numbers they show can
collide: the revision is a display, not a lock.

## Why these are committed when `fixtures/` is not

`.gitignore` keeps book text out of this public repository. These files are the
exception, and only because of what they are: AES-GCM ciphertext. The key never
touches the repository or any server — it lives in the fragment of the link,
which browsers do not send in an HTTP request. What is committed here is opaque
bytes, readable only by someone holding the link you sent them.

That is a deliberate posture, not a loophole. Sharing one bāb with a study
circle is a different act from publishing a work, and the encryption is what
makes the difference real in the repository rather than merely asserted.

## Withdrawing one

Delete the file and push. raw.githubusercontent.com stops serving it within
minutes (its cache, as for an update). But the app falls back to its own
deployed copy, `shares/<id>.bin` on GitHub Pages: if the file was in the last
release, that copy keeps answering the link until the next release is
deployed without it. Then, in **Settings → Data → Published chapters →
Withdraw**, forget the local record. A page already open keeps what it
loaded.

Note what this does **not** do: git keeps history, so the ciphertext remains in
earlier commits. It stays unreadable without the key, but if a key has leaked,
removing the file is not enough — rewrite the history or treat the chapter as
published.
