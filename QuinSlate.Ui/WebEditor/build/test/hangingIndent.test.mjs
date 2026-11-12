// hangingIndent.js: which lines hang and what they tell editor.css. The pixel arithmetic is CSS
// and needs a real layout; the depth and marker width it reads are checked here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildHangDecorations } from "../src/hangingIndent.js";
import { MAX_DEPTH } from "../src/listItems.js";
import { makeView } from "./editorHarness.mjs";

// "<line number> <class> <style>" for every hanging line.
function hangs(text) {
  const inner = makeView(text);
  const view = {
    state: inner.state,
    visibleRanges: [{ from: 0, to: inner.state.doc.length }],
  };
  const doc = inner.state.doc;
  const out = [];
  const cursor = buildHangDecorations(view).iter();
  while (cursor.value != null) {
    const spec = cursor.value.spec;
    out.push(doc.lineAt(cursor.from).number + " " + spec.class + " " + spec.attributes.style);
    cursor.next();
  }
  return out;
}

describe("hanging indent", () => {
  it("hangs every item kind and leaves plain lines alone", () => {
    assert.deepEqual(hangs("plain\n- [ ] task\n- bullet\n1. one\n# heading"), [
      "2 cm-hang --list-depth: 0; --marker-chars: 0",
      "3 cm-hang --list-depth: 0; --marker-chars: 0",
      "4 cm-hang --list-depth: 0; --marker-chars: 2",
    ]);
  });

  it("carries the depth", () => {
    assert.deepEqual(hangs("    - [x] nested"), ["1 cm-hang --list-depth: 2; --marker-chars: 0"]);
  });

  it("counts every digit of a long number", () => {
    assert.deepEqual(hangs("12. twelve"), ["1 cm-hang --list-depth: 0; --marker-chars: 3"]);
  });

  it("caps the depth where the marker widget caps it", () => {
    const indent = "  ".repeat(MAX_DEPTH + 3);
    assert.deepEqual(hangs(indent + "- deep"), [
      "1 cm-hang --list-depth: " + MAX_DEPTH + "; --marker-chars: 0",
    ]);
  });
});
