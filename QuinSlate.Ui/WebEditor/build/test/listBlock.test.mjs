// listBlock.js: the document side of dragging a list item — the block that moves, the depths a gap
// accepts, and the single transaction that moves it, numbered runs included.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blockAtLine, dropDepthRange, moveBlockSpec } from "../src/listBlock.js";
import { listRenumber } from "../src/lists.js";
import { MAX_DEPTH } from "../src/listItems.js";
import { makeView } from "./editorHarness.mjs";

// listRenumber runs in the real editor, and the move relies on it to number everything after a
// run's head, so the tests carry it: what they assert is what the user would see.
function drop(text, line, gap, depth) {
  const v = makeView(text, [listRenumber]);
  const block = blockAtLine(v.state.doc, line);
  const spec = moveBlockSpec(v.state, block, gap, depth);
  if (spec != null) {
    v.dispatch(spec);
  }
  return { view: v, spec };
}

// The text of the caret's line up to the caret, or null when something is selected.
function textBeforeCaret(v) {
  const range = v.selection();
  if (range.from !== range.to) {
    return null;
  }
  const line = v.state.doc.lineAt(range.to);
  return v.state.sliceDoc(line.from, range.to);
}

describe("blockAtLine", () => {
  it("is null for a plain line", () => {
    const v = makeView("plain\n- a");
    assert.equal(blockAtLine(v.state.doc, 1), null);
  });

  it("takes the item and every deeper item after it", () => {
    const v = makeView("- a\n  - b\n    - c\n- d");
    assert.deepEqual(blockAtLine(v.state.doc, 1), { first: 1, last: 3, depth: 0, deepest: 2 });
  });

  it("stops at a plain line", () => {
    const v = makeView("- a\n  - b\ntext\n  - c");
    assert.equal(blockAtLine(v.state.doc, 1).last, 2);
  });

  it("covers all three item kinds", () => {
    const v = makeView("1. a\n  - [ ] b\n  - c");
    assert.equal(blockAtLine(v.state.doc, 1).last, 3);
  });
});

describe("dropDepthRange", () => {
  const range = (text, line, gap) => {
    const doc = makeView(text).state.doc;
    return dropDepthRange(doc, blockAtLine(doc, line), gap);
  };

  it("allows one level under the item above, down to the item below", () => {
    assert.deepEqual(range("- a\n  - b\n- c\n- x", 4, 3), { min: 0, max: 2 });
  });

  it("forces a drop between a parent and its first child to be that child's sibling", () => {
    assert.deepEqual(range("- a\n  - b\n- x", 3, 2), { min: 1, max: 1 });
  });

  it("only allows the top level at the very start", () => {
    assert.deepEqual(range("- a\n- b", 2, 1), { min: 0, max: 0 });
  });

  it("only allows the top level after a plain line", () => {
    assert.deepEqual(range("text\n- a\n- b", 3, 2), { min: 0, max: 0 });
  });

  it("reads the neighbours around the block's own place for an in-place drop", () => {
    assert.deepEqual(range("- a\n- b\n- c", 2, 3), { min: 0, max: 1 });
  });

  it("keeps a block's subtree within the depth cap", () => {
    let text = "";
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      text += "  ".repeat(depth) + "- d" + depth + "\n";
    }
    text += "- x\n  - y";
    const doc = makeView(text).state.doc;
    const block = blockAtLine(doc, MAX_DEPTH + 1);
    assert.deepEqual(dropDepthRange(doc, block, MAX_DEPTH + 1), { min: 0, max: MAX_DEPTH - 1 });
  });
});

describe("moveBlockSpec: reordering", () => {
  it("moves an item up", () => {
    assert.equal(drop("- a\n- b\n- c", 3, 1, 0).view.text(), "- c\n- a\n- b");
  });

  it("moves an item down", () => {
    assert.equal(drop("- a\n- b\n- c", 1, 4, 0).view.text(), "- b\n- c\n- a");
  });

  it("carries the item's children along", () => {
    const { view } = drop("- a\n  - a1\n  - a2\n- b", 1, 5, 0);
    assert.equal(view.text(), "- b\n- a\n  - a1\n  - a2");
  });

  it("re-indents the block and its children to the target depth", () => {
    const { view } = drop("- a\n- b\n  - b1", 2, 2, 1);
    assert.equal(view.text(), "- a\n  - b\n    - b1");
  });

  it("moves an item out of a nesting", () => {
    const { view } = drop("- a\n  - b\n- c", 2, 4, 0);
    assert.equal(view.text(), "- a\n- c\n- b");
  });

  it("moves across a plain line into another list", () => {
    const { view } = drop("- a\n- b\ntext\n- c", 1, 5, 0);
    assert.equal(view.text(), "- b\ntext\n- c\n- a");
  });

  it("moves the last line of the document to the top", () => {
    assert.equal(drop("- a\n- b", 2, 1, 0).view.text(), "- b\n- a");
  });

  it("returns null when nothing changes", () => {
    assert.equal(drop("- a\n- b\n- c", 2, 3, 0).spec, null);
    assert.equal(drop("- a\n- b\n- c", 2, 2, 0).spec, null);
  });

  it("leaves no selection, just the caret at the end of the moved item's own line", () => {
    const { view } = drop("- a\n- b\n  - b1\n- c", 2, 5, 0);
    assert.equal(textBeforeCaret(view), "- b");
  });

  it("is a single undo step", () => {
    const { spec } = drop("- a\n- b\n- c", 3, 1, 0);
    assert.equal(typeof spec.changes.insert, "string");
  });

  it("moves tasks with their state", () => {
    assert.equal(drop("- [ ] a\n- [x] b", 2, 1, 0).view.text(), "- [x] b\n- [ ] a");
  });
});

describe("moveBlockSpec: numbered runs", () => {
  it("keeps a run's start when its last item moves to the head", () => {
    assert.equal(drop("1. a\n2. b\n3. c", 3, 1, 0).view.text(), "1. c\n2. a\n3. b");
  });

  it("keeps a run's start when its head moves to the end", () => {
    assert.equal(drop("1. a\n2. b\n3. c", 1, 4, 0).view.text(), "1. b\n2. c\n3. a");
  });

  it("keeps a run's start when its head moves to the middle", () => {
    assert.equal(drop("1. a\n2. b\n3. c", 1, 3, 0).view.text(), "1. b\n2. a\n3. c");
  });

  it("keeps a run that starts past 1", () => {
    assert.equal(drop("5. a\n6. b\n7. c", 3, 1, 0).view.text(), "5. c\n6. a\n7. b");
  });

  it("renumbers both runs when an item moves between them", () => {
    const { view } = drop("1. a\n2. b\ntext\n1. c\n2. d", 1, 6, 0);
    assert.equal(view.text(), "1. b\ntext\n1. c\n2. d\n3. a");
  });

  it("numbers a block's nested run independently of its parent run", () => {
    const { view } = drop("1. a\n2. b\n  1. b1\n  2. b2\n3. c", 2, 1, 0);
    assert.equal(view.text(), "1. b\n  1. b1\n  2. b2\n2. a\n3. c");
  });

  it("leaves bullets alone when a numbered item moves among them", () => {
    assert.equal(drop("- a\n- b\n1. x", 3, 1, 0).view.text(), "1. x\n- a\n- b");
  });

  it("starts a new sub-list at 1 when an item is dropped nested", () => {
    assert.equal(drop("1. a\n2. b\n3. c", 3, 2, 1).view.text(), "1. a\n  1. c\n2. b");
  });

  it("starts a new list at 1 when an item is dropped among bullets", () => {
    assert.equal(drop("- a\n- b\ntext\n4. x", 4, 2, 0).view.text(), "- a\n1. x\n- b\ntext");
  });

  it("keeps the caret at the line end even when renumbering widens a number", () => {
    const lines = [];
    for (let n = 1; n <= 10; n++) {
      lines.push(n + ". i" + n);
    }
    const { view } = drop(lines.join("\n"), 1, 11, 0);
    assert.equal(textBeforeCaret(view), "10. i1");
  });
});
