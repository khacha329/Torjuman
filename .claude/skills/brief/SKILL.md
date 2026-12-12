---
name: brief
description: Turn a feature request into a short plan cheaply — one round of questions, then a plan file, then stop. Use when the owner says "brief", or asks for a plan without asking for the full planner.
---

# Brief

The request is in the arguments, or in the message that asked for this.

1. **Look, narrowly.** Grep for the area; read only what the questions depend
   on (README sections by heading). No subagents.
2. **One round of questions**, at most 5, numbered, in one chat message, each
   with your recommended answer, so "yes to all" is a complete reply. Ask only
   what changes the plan. Then end the turn. No second round: what stays open
   becomes a stated assumption in the plan.
3. **Write `docs/plans/<topic>.md`**, at most 150 lines:
   goal and "done when"; not doing; current state (`file:line`); design; steps
   (files, what changes, checks); risks; the owner's answers and your
   assumptions.
4. **Stop for approval.** Give the path and a five-line summary. Change no code
   until the owner approves.
