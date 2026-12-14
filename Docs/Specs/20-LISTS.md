# Bullet and numbered lists

> _Last updated: 2026-12-14_

The second formatting feature of the CodeMirror editor, alongside
[checkable tasks](19-CHECKABLE-TASKS.md): a line can be a **bullet item** or a
**numbered item**, created and managed the way Notion does it, with no toolbar
or UI chrome. Everything lives page-side in the web editor bundle
(`QuinSlate.Ui/WebEditor/build/src/lists.js` + `editor.css`); no host/bridge
changes.

Nesting is shared with tasks: `build/src/listItems.js` recognises all three item
kinds and their depth, and `build/src/indent.js` owns the Tab/Shift+Tab
commands, so a bullet nests under a task (or vice versa) with no special cases.
The rules are specified once, in
[19-CHECKABLE-TASKS.md § Nesting](19-CHECKABLE-TASKS.md#nesting); only what is
particular to bullets and numbers is repeated here.

## Text representation

- A bullet item is a line starting with `- ` (a dash and a space). A `- [ ] ` /
  `- [x] ` line is a **task**, not a bullet — tasks own that prefix.
- A numbered item is a line starting with `<n>. ` — one or more digits, a dot,
  and a space (e.g. `1. `, `2. `).
- **Nesting depth is the line's leading spaces — two per level**, in front of
  the marker (`  - child`, `  1. child`).
- The marker text **is** the persisted format: it is what lands in the buffer
  `.txt` file, what copy/paste produces, and what reloads recognise. There is
  no list state — depth included — outside the document text.
- Recognition applies anywhere a marker appears — typed, loaded from disk,
  pasted, or restored by undo.

## Behaviour

| Action | Result |
|---|---|
| Type `- ` at the start of a line | Line converts to a bullet item; any text after the caret becomes the item's content. Typed behind an indent, it converts at that depth |
| Type `<n>. ` at the start of a line | Line converts to a numbered item; the run starts at the number typed (`3. ` gives 3, 4, 5…) |
| Enter on a list item (caret in the content) | New line continues the same kind of list **at the same depth** — a fresh bullet, or the next number; splitting mid-content carries the remainder into the new item |
| Enter on an empty item | Marker and indent are both removed — the line becomes plain and empty at column 0 (exits the list), at any depth |
| Enter at the very start of a list line | Default newline: the item is pushed down unchanged |
| Backspace at the start of the item content | Deletes the whole prefix — indent and marker together; the line reverts to plain text at column 0. For a numbered item this is a dedicated Backspace binding (`handleListBackspace`), since only its indent and trailing space are atomic |
| Click or arrow into a numbered item's number | The caret moves through the digits and the dot like ordinary text: change the number, or delete the dot to turn the line back into plain text |
| **Tab** / **Shift+Tab** with the caret on an item | Nests / un-nests it one level — see [19-CHECKABLE-TASKS.md § Nesting](19-CHECKABLE-TASKS.md#nesting) |
| Insert / delete / exit anywhere in a numbered run | Every contiguous numbered run stays sequential from its first number, per depth (auto-renumber) |

## Rendering

- A bullet's marker **and the indent spaces in front of it** are replaced by one
  atomic widget; the caret can never sit inside that prefix.
- A bullet renders as a drawn dot (`.cm-list-bullet`, filled with the theme
  text colour — no font glyph).
- A numbered item's digits and dot **stay editable text**, styled by a
  `.cm-list-number` mark: right-aligned in a fixed column so single- and
  double-digit items share the same content indent. Only the indent in front
  (hidden; the column's padding draws it) and the space after the dot (drawn as
  the 6px `.cm-list-number-gap` widget) are replaced and atomic. The gap is a
  widget rather than padding so a caret just after the dot has its own spot —
  CM6 resolves a caret beside an empty replace to its far side. The gap box has no height,
  so it reports the digits' vertical extent as its caret coordinates (`coordsAt`); otherwise the
  caret on an empty numbered item — right after `1. ` or a fresh `2. ` — drew zero pixels tall. The
  gap box is also given a text-high box (`height: 1em`), because CM6 maps a click to a position by
  scanning the line's pieces for the one level with the pointer, and a zero-height gap sent every
  click on the item's text to just after the number. Changed
  2026-12-14: the whole number used to be one atomic widget, so the digits and
  dot could not be edited.
- Both reserve the same 23px indent as the task checkbox, so bullets, tasks,
  and numbered items line up — and one depth level is one more such column, so a
  child's marker lands under where its parent's text starts.
- **The marker does not change with depth**: a dot is a dot at every level, and
  numbers stay `1.`, `2.`, `3.` rather than rotating to `a.` / `i.` as Notion
  does. Chosen so the rendered list matches the `.txt` on disk exactly.
- **Wrapped items hang** (`hangingIndent.js`): every task, bullet and numbered
  line gets a `.cm-hang` line decoration, and its continuation lines start under
  the item's text, not under the marker. The line's left padding grows by the
  marker column (depth × 23px, plus the marker's own width) and an equal negative
  `text-indent` pulls the first visual line back. Added 2026-11-11, first for the
  Android port, where nearly every item wraps.
- **A long first word stays beside its marker** (`markerGlue.js`, `itemGlueRanges`).
  The marker widget is an inline-block between CM6's widget-buffer images, and
  Chromium may break the line on either side of it. A first word too long for the
  line (a URL, usually) used to wrap to the next line and leave the marker alone on
  its own. Each item's prefix is glued (`white-space: pre`) to its content's first
  character, so the word starts beside the marker and breaks at the edge. Added
  2026-12-14.

## Renumbering

- A `transactionFilter` (`listRenumber`) keeps every contiguous run of numbered
  items sequential, **counting on from the number its first item carries** —
  `2. ` / `1. ` / `7. ` becomes 2, 3, 4. (Until 2026-12-14 every run was forced
  to start at 1.) The flip side, as in Markdown: deleting a run's first item
  leaves the rest starting at the next item's number. Any digits that disagree with an item's position in
  its run are rewritten and appended to the **same** transaction, so the fix is
  one undo step and the caret maps through it.
- **Counters are stacked by depth**, so nesting never disturbs the run it hangs
  off: a parent run resumes its count after its children, and a re-entered
  nested run starts a new count from its own first number.
- A bullet or task breaks the numbered run **at its own depth only**. A plain or
  blank line breaks every run; the next numbered line starts a new run at its
  own number.
- Host-origin transactions (loads, host inserts) are left untouched: loaded
  text renders with its stored digits and is only renumbered once the user
  edits it.
- **Moves fix up run heads** (`build/src/runHeads.js`; added 2026-12-14). Counting on
  from a run's first number is right for typing, but a move only changes an item's
  place, so Tab, Shift+Tab and a drag adjust the heads they touch before the filter
  runs: an item that **opens a new run starts it at 1** (Tab on `3. c` under `2. b`
  gives a nested `1. c`, not `3. c`); an item that **joins a run at its head takes
  that run's start**; and when an item **leaves a run's head, the next item inherits
  the start**, so a run typed from 3 keeps starting at 3. Only a number typed with the
  `<n>. ` shorthand sets a custom start.

## Reordering

Added 2026-12-14. Any list item — task, bullet or numbered — can be dragged to a new place, on
desktop (mouse or touch) and Android alike. There is no drag handle: the item itself is the handle.
Page-side only: `build/src/listBlock.js` (the move itself), `listDrag.js` (pointer and native-drag
handling), `listDropTarget.js` (which gap the drag is over), `listDragState.js` /
`listDragVisuals.js` (what is drawn).

| Action | Result |
|---|---|
| Press and hold an item for 350 ms without moving | The item **and its nested children** lift: a frosted copy appears under the pointer and their own lines turn invisible |
| Move before the hold completes (more than 4 px with a mouse, 10 px with a finger) | No lift — an ordinary selection drag or scroll |
| Move while lifted | The copy follows the pointer and **the rest of the list makes room**: the lines between the block's old place and the gap slide over by the block's height, and a faint slot marks the opened space. A line swaps once the copy covers half of it. Moving sideways picks the depth, one 23px marker column per level; the copy and the slot snap to it |
| Release | The block moves there, re-indented to the chosen depth — **one undo step**. Nothing is left selected: the caret sits at the end of the moved item's own line, as it does when a drag ends back where it began |
| Release without moving | Nothing moves; the block is selected (copy, cut, delete) |
| Escape, or the platform cancelling the pointer | The block is put back |
| Pointer near the top or bottom edge | The editor scrolls |

- **Depth rules** are Tab's: a block lands at most one level deeper than the item above the gap,
  and never shallower than the item below it (which would otherwise be adopted as the block's
  child). A gap after a plain line, or at the very top, takes only depth 0. The subtree's deepest
  line must stay within the depth cap.
- A block can be dropped anywhere, plain text included — dropped after a paragraph it starts a new
  list there.
- **Numbering** follows the run-head rules in Renumbering above: a reorder never turns into a
  renumber, and a block dropped into a new sub-list starts it at 1.
- The slides are CSS transforms, so CM6's layout — and every position the drag reads — stays put;
  the gap is computed against that layout with the block taken out. The block's height is measured
  on every move, not cached.
- **The block is not selected while it is up.** A selection reveals the markdown markers on the
  lines it covers, which re-wraps them taller mid-drag. A drop leaves only a caret; a release
  without moving selects it.
- **A press doesn't reveal markers either.** The caret CM6 puts down on a mouse press would reveal
  the item's markers and re-wrap it under the pointer while the long press runs, and into the
  lifted copy. While the press is undecided the reveal holds on the lines it showed before
  (`markerRevealHold.js`); a click or selection drag releases it, as does the drop.
- **The copy wraps as the original.** It sits outside `.cm-content`, so it takes the content's
  text-layout properties (white-space, word-break, overflow-wrap, line-break, tab-size).
- A press on a task's checkbox never lifts (it toggles), and a plain line never lifts.
- The touch that lifted never ends as a tap: no caret jump, no task toggle, and (Android) no
  keyboard popping up. The long-press context menu and word selection are suppressed while a
  block is up.

### Android: riding the native drag

Android's own long press (about 500 ms) follows the 350 ms lift and takes the touch over — as a
word selection, a context menu or a native drag — and cancels the pointer stream whichever it is.
A touch lift therefore focuses the editor (with `inputmode="none"`, so no keyboard) and marks the
content `draggable` through CM6's `contentAttributes`. On a focused, draggable editor that long press
always becomes a native drag, and the drag hands over to it: its `dragover` and `drop` events steer
the same copy and land the same move, with the browser's drag image replaced by a blank one. Two
quirks: Chromium opens the drag with a `dragover` at (0, 0), which is ignored, and sends `dragover`
only now and then, so the drop re-aims at its own point. A finger that moves between the lift and
the long press stays on the pointer path, as on desktop.

## Non-goals (for now)

- No `* ` / `+ ` bullet aliases — only `- `.
- No depth-varying markers (see Rendering) and no collapsing/folding of a
  nested item's subtree.
