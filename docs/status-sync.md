# Status sync: the job

The scheduled task **"Torjuman status sync"** (Claude desktop app → Scheduled,
on the owner's PC) starts a fresh session that reads this file from
`origin/main` and does what it says. It runs at 07:00, 14:00 and 19:00 local
time, and whenever the owner asks a session for a sync. The schedule lives in
the app, not here: if the two disagree, the app's is what runs. Change the job
by changing this file in a PR. The task's own prompt only points here.

Runs share one PR: a run that finds a "docs: status sync" PR still open,
whatever its date, adds to it (Setup, step 2) and retitles it with today's
date.

You keep `docs/STATUS.md` and the layer map in `docs/ARCHITECTURE.md` true.
Sessions are meant to move their own rows in their PRs (CLAUDE.md, Working
pattern); you catch what they missed. You never change code.

## Setup

1. Read `CLAUDE.md`, then this file, `docs/STATUS.md` and `docs/ARCHITECTURE.md`.
2. `git fetch --all --tags --prune`. Work in a new worktree beside the
   checkout, on a branch `claude/status-sync-<YYYY-MM-DD>` made from
   `origin/main`. If an open PR titled "docs: status sync" already exists
   (`gh pr list --search "docs: status sync in:title" --state open`), build on
   its branch instead of opening a second one: merge `origin/main` into it.

## Compare

For each source, note what `docs/STATUS.md` says and what is true now.

- **Tags.** `git tag -l 'v*' --sort=-creatordate --format='%(refname:short) %(creatordate:short) %(contents:subject)'`.
  A tag newer than the header's "Live" moves every row it contains to Live
  with that tag, and gets a line in Releases (its date, one line from its
  message and the PRs it contains: `git log --merges --first-parent <prev>..<tag>`).
- **Merged PRs.** `gh pr list --state merged --limit 30 --json number,title,mergedAt,headRefName`
  and `git log --merges --first-parent origin/main`. A PR merged after the
  live tag belongs in "Merged, next release" with its link; one that finished
  a planned row moves that row.
- **Branches with recent work.** `git for-each-ref --sort=-committerdate refs/remotes/origin --format='%(refname:short) %(committerdate:iso) %(subject)'`
  and `git worktree list` with `git -C <worktree> log -1 --format='%ci %s'`
  for each local worktree (some branches are never pushed). Unmerged work of
  the last two weeks is "In progress"; say when it was last touched. Plans in
  `docs/plans/` (on the branch) give the next step.
- **Open PRs.** `gh pr list --state open`. Each is In progress or Waiting on
  the owner (a PR waiting for the merge word is the owner's).
- **FOUND_ISSUES.** `npm run docs:map -- --issues` prints the open count and
  list. Update the header count; new entries since the last sync that block a
  feature go in that feature's Next step.
- **DECISIONS.** `docs/refactor/DECISIONS.md`: every "Open for the owner",
  "awaiting the owner's word", "Say if …", "confirm" not yet answered belongs
  in "Waiting on the owner" with its section name. An item a later section or
  PR answered leaves the table.
- **The map.** `npm run docs:map`. If it changed the file, that is part of the
  sync.

## Write

- Edit `docs/STATUS.md` only where something changed; keep its order of
  sections and its columns, short rows, links to PRs
  (`https://github.com/khacha329/Torjuman/pull/<n>`) or files. Update the
  header date.
- Never add book text, fixtures, share links or screenshots: the repository is
  public.
- If a flow in `docs/ARCHITECTURE.md` names a file or function that no longer
  exists (`git grep`), do not redraw it: list it in the PR as stale for the
  next session that touches that flow.

## Finish

- If nothing changed, stop: no branch, no PR. Say "no changes" in the run's
  summary.
- Otherwise run `npm run docs:map -- --check` and `npm run layers -- --check`,
  commit ("docs: status sync <YYYY-MM-DD>"), push the branch, and open (or
  update) the PR titled **"docs: status sync <YYYY-MM-DD>"**, today's date
  (an older open sync PR you built on is retitled, `gh pr edit --title`). Its body lists
  each change and why, with the evidence (tag, PR, commit, section), and
  anything you were unsure of.
- **Never merge the PR. Never push a tag. Never touch `main` directly.**
  Never edit anything but `docs/STATUS.md` and `docs/ARCHITECTURE.md`
  (the map section, and nothing else in it).
