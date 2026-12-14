// The lifted block of a list drag (listDrag.js), held in the editor state so the lines can be styled
// by decorations while it hovers: the block's own lines turn invisible, and the lines between its
// old place and the gap it is aimed at slide over by its height (a CSS transform, so CM6's layout —
// and every coordinate the drag reads — stays where it was). The result reads as the list making
// room. Any edit that is not the drop itself clears it: a drag never survives a change to the text
// under it.

import { EditorView, Decoration } from "@codemirror/view";
import { StateField, StateEffect } from "@codemirror/state";
import { markerRevealHoldField } from "./markerRevealHold.js";

const LIFTED_CLASS = "cm-list-lifted";
const DRAGGING_CLASS = "cm-list-dragging";
const NO_ATTRIBUTES = {};
const DRAGGING_ATTRIBUTES = { class: DRAGGING_CLASS };
// See listDrag.js: a touch lift makes the content draggable so Android's long press becomes a drag.
const TOUCH_LIFT_CONTENT_ATTRIBUTES = { draggable: "true" };
const SHIFT_DOWN_CLASS = "cm-list-shift-down";
const SHIFT_UP_CLASS = "cm-list-shift-up";

const liftedLine = Decoration.line({ class: LIFTED_CLASS });
const shiftDownLine = Decoration.line({ class: SHIFT_DOWN_CLASS });
const shiftUpLine = Decoration.line({ class: SHIFT_UP_CLASS });

// Value: { first, last, gap, touch } — the block's line numbers, the line it would be inserted in
// front of (doc.lines + 1 for the end), and whether a touch lifted it — or null to put it down.
export const setLifted = StateEffect.define();

export const liftedField = StateField.define({
  create() {
    return null;
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setLifted)) {
        return effect.value;
      }
    }
    return tr.docChanged ? null : value;
  },
});

// Which way a line slides for a block lifted from [first, last] and aimed at `gap`: the lines from
// the gap down to the block move down into the block's old place; the lines from after the block up
// to the gap move up into it. Exported for the tests.
export function lineShift(lifted, lineNumber) {
  if (lineNumber >= lifted.first && lineNumber <= lifted.last) {
    return LIFTED_CLASS;
  }
  if (lineNumber >= lifted.gap && lineNumber < lifted.first) {
    return SHIFT_DOWN_CLASS;
  }
  if (lineNumber > lifted.last && lineNumber < lifted.gap) {
    return SHIFT_UP_CLASS;
  }
  return null;
}

const decorationFor = {
  [LIFTED_CLASS]: liftedLine,
  [SHIFT_DOWN_CLASS]: shiftDownLine,
  [SHIFT_UP_CLASS]: shiftUpLine,
};

function liftedDecorations(state) {
  const lifted = state.field(liftedField);
  if (lifted == null) {
    return Decoration.none;
  }
  const doc = state.doc;
  const from = Math.max(1, Math.min(lifted.first, lifted.gap));
  const to = Math.min(doc.lines, Math.max(lifted.last, lifted.gap - 1));
  const lines = [];
  for (let n = from; n <= to; n++) {
    const shift = lineShift(lifted, n);
    if (shift != null) {
      lines.push(decorationFor[shift].range(doc.line(n).from));
    }
  }
  return Decoration.set(lines);
}

// Through CM6's attribute facets rather than classList: CM6 rewrites its own elements' attributes
// whenever they change (focus toggles cm-focused), which would wipe a hand-set class mid-drag.
export const listDragState = [
  liftedField,
  markerRevealHoldField,
  EditorView.decorations.compute([liftedField], liftedDecorations),
  EditorView.editorAttributes.compute([liftedField], (state) =>
    state.field(liftedField) == null ? NO_ATTRIBUTES : DRAGGING_ATTRIBUTES
  ),
  EditorView.contentAttributes.compute([liftedField], (state) => {
    const lifted = state.field(liftedField);
    return lifted != null && lifted.touch ? TOUCH_LIFT_CONTENT_ATTRIBUTES : NO_ATTRIBUTES;
  }),
];
