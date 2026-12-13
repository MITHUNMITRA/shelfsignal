# Training notes

Every story is tagged with a **Training impact** when it's written. Stories tagged Minor or Major need a training note before they count as done. Notes are written once per release, grouped by role, with screenshots from the release build.

## Deciding the training impact

**Major:** people have to learn something new. Write a full section with screenshots.
- A new page or flow (for example, Waste or Transfers)
- A new role, or a change to who can do what
- A change to a step people do every shift (for example, counting inside a time window)

**Minor:** people need to know, but not be taught. Write one or two lines in "Also changed".
- A new rule, warning or block on an existing screen
- A number calculated differently (for example, item cost from the last invoice)
- A moved or renamed button or menu item

**None:** no note.
- Visual polish, spacing, colors
- A bug fix that restores the intended behavior
- Speed, back-end, test or documentation work

When in doubt, ask: *would a crew member or manager do something differently, or be surprised, after this ships?* If yes, it's at least Minor.

## Writing a release note

1. Copy the last release note and rename it `YYYY-MM-release.md`.
2. Start with the role table: which sections each audience needs.
3. For each Major story: who, what changed, a screenshot, what to teach, and one common mistake.
4. Take screenshots after QA passes, from the build that ships, using the demo accounts. Save them in `img/`.
5. Link the note from the release's pull request.

## Notes

- [December 2026](2026-12-release.md): count windows, waste, transfers, ordering, inventory balances, market and region roles, item cost
