// markerRevealHold.js: a held reveal outlasts selection changes but not edits, and while it holds,
// the markdown markers stay revealed where they were instead of following the caret.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { holdMarkerReveal, markerRevealHoldField, revealedLines, isRevealHeld } from "../src/markerRevealHold.js";
import { buildDecorations } from "../src/markdownFormat.js";
import { makeView } from "./editorHarness.mjs";

const TEXT = "**intro**\n- alpha **bold**\n- beta";
const HELD = { first: 1, last: 1 };

function heldView() {
  const view = makeView(TEXT, [markerRevealHoldField]);
  view.dispatch({ effects: holdMarkerReveal.of(HELD) });
  return view;
}

// The 1-based numbers of the lines whose bold markers are shown, not hidden.
function revealedMarkerLines(view) {
  const doc = view.state.doc;
  const lines = new Set();
  const cursor = buildDecorations({ state: view.state, visibleRanges: [{ from: 0, to: doc.length }] }).iter();
  while (cursor.value != null) {
    if (cursor.value.spec.class === "cm-md-marker") {
      lines.add(doc.lineAt(cursor.from).number);
    }
    cursor.next();
  }
  return [...lines];
}

describe("revealedLines", () => {
  it("follows the selection when nothing is held", () => {
    const view = makeView(TEXT, [markerRevealHoldField]);
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from + 3 } });
    assert.deepEqual(revealedLines(view.state), { first: 2, last: 2 });
    assert.equal(isRevealHeld(view.state), false);
  });

  it("keeps the held lines when the caret moves", () => {
    const view = heldView();
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from + 3 } });
    assert.deepEqual(revealedLines(view.state), HELD);
    assert.deepEqual(revealedMarkerLines(view), [1]);
  });

  it("is released by an explicit null", () => {
    const view = heldView();
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from + 3 } });
    view.dispatch({ effects: holdMarkerReveal.of(null) });
    assert.equal(isRevealHeld(view.state), false);
    assert.deepEqual(revealedMarkerLines(view), [2]);
  });

  it("is released by any edit", () => {
    const view = heldView();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "!" } });
    assert.equal(isRevealHeld(view.state), false);
  });
});
