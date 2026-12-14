// Which lines show their markdown markers (markdownFormat.js). Normally the lines the selection
// covers; but a press on a list item may become a drag (listDrag.js), and the caret CM6 puts down
// on the press would reveal that item's markers — re-wrapping its text under the finger, and into
// the lifted copy. While the press is undecided the reveal holds on the lines it showed before it.

import { StateField, StateEffect } from "@codemirror/state";

// Value: { first, last } line numbers to keep revealed, or null to follow the selection again.
export const holdMarkerReveal = StateEffect.define();

export const markerRevealHoldField = StateField.define({
  create() {
    return null;
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(holdMarkerReveal)) {
        return effect.value;
      }
    }
    return tr.docChanged ? null : value;
  },
});

export function revealedLines(state) {
  const held = state.field(markerRevealHoldField, false);
  if (held != null) {
    return held;
  }
  const selection = state.selection.main;
  return { first: state.doc.lineAt(selection.from).number, last: state.doc.lineAt(selection.to).number };
}

export function isRevealHeld(state) {
  return state.field(markerRevealHoldField, false) != null;
}
