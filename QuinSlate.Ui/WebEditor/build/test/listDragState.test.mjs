// listDragState.js: the lifted block survives selection changes but not edits, the drop's own edit
// puts it down explicitly, and the lines between the block and its gap slide the right way.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { listDragState, liftedField, setLifted, lineShift } from "../src/listDragState.js";
import { makeView } from "./editorHarness.mjs";

const LIFTED = { first: 2, last: 2, gap: 2, touch: false };

describe("liftedField", () => {
  it("holds the block set by the lift", () => {
    const v = makeView("- a\n- b", [listDragState]);
    v.dispatch({ effects: setLifted.of(LIFTED) });
    assert.deepEqual(v.state.field(liftedField), LIFTED);
  });

  it("survives a selection change", () => {
    const v = makeView("- a\n- b", [listDragState]);
    v.dispatch({ effects: setLifted.of(LIFTED) });
    v.dispatch({ selection: { anchor: 0 } });
    assert.deepEqual(v.state.field(liftedField), LIFTED);
  });

  it("is dropped by any edit", () => {
    const v = makeView("- a\n- b", [listDragState]);
    v.dispatch({ effects: setLifted.of(LIFTED) });
    v.dispatch({ changes: { from: 0, insert: "x" } });
    assert.equal(v.state.field(liftedField), null);
  });

  it("is put down by the drop's own effect", () => {
    const v = makeView("- a\n- b", [listDragState]);
    v.dispatch({ effects: setLifted.of(LIFTED) });
    v.dispatch({ changes: { from: 0, insert: "x" }, effects: setLifted.of(null) });
    assert.equal(v.state.field(liftedField), null);
  });
});

describe("lineShift", () => {
  const shifts = (lifted, lines) => Array.from({ length: lines }, (_, i) => lineShift(lifted, i + 1));

  it("hides the block and moves nothing while it is aimed at its own place", () => {
    assert.deepEqual(shifts({ first: 2, last: 3, gap: 2 }, 5), [null, "cm-list-lifted", "cm-list-lifted", null, null]);
  });

  it("slides the lines between the gap and the block down when aimed above it", () => {
    assert.deepEqual(shifts({ first: 4, last: 4, gap: 2 }, 5), [null, "cm-list-shift-down", "cm-list-shift-down", "cm-list-lifted", null]);
  });

  it("slides the lines between the block and the gap up when aimed below it", () => {
    assert.deepEqual(shifts({ first: 1, last: 1, gap: 4 }, 5), ["cm-list-lifted", "cm-list-shift-up", "cm-list-shift-up", null, null]);
  });

  it("slides everything after the block up when aimed at the end", () => {
    assert.deepEqual(shifts({ first: 2, last: 2, gap: 6 }, 5), [null, "cm-list-lifted", "cm-list-shift-up", "cm-list-shift-up", "cm-list-shift-up"]);
  });
});
