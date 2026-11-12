// markerGlue.js: which characters each hidden marker is glued to. The glue itself is CSS
// (white-space: pre), and whether Chromium then breaks the line is not testable headless; what is
// testable is that the ranges hold the marker and its touching non-space neighbours, nothing
// more, and that ranges which would sit side by side are merged into one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDecorations, isHiddenMarker } from "../src/markdownFormat.js";
import { glueRanges } from "../src/markerGlue.js";
import { makeView } from "./editorHarness.mjs";

// The caret sits on a first line of its own, so every line after it renders with hidden markers.
function glued(text) {
  const inner = makeView("x\n" + text);
  const view = {
    get state() {
      return inner.state;
    },
    get visibleRanges() {
      return [{ from: 0, to: inner.state.doc.length }];
    },
  };
  const doc = view.state.doc;
  return glueRanges(doc, buildDecorations(view), isHiddenMarker).map((range) =>
    doc.sliceString(range.from, range.to)
  );
}

describe("marker glue", () => {
  it("glues a closing marker to the punctuation after it", () => {
    assert.deepEqual(glued("*italic*, then"), ["*i", "c*,"]);
  });

  it("glues an opening marker to the bracket before it", () => {
    assert.deepEqual(glued("(**bold** x)"), ["(**b", "d**"]);
  });

  it("leaves the spaces either side outside the glue", () => {
    assert.deepEqual(glued("a ~~struck~~ b"), ["~~s", "k~~"]);
  });

  it("merges the two sides of a one-character span into one range", () => {
    assert.deepEqual(glued("a *b*."), ["*b*."]);
  });

  it("keeps an emoji neighbour whole", () => {
    assert.deepEqual(glued("\u{1F600}*x*"), ["\u{1F600}*x*"]);
  });

  it("glues a hidden heading marker to the first word", () => {
    assert.deepEqual(glued("# Title"), ["# T"]);
  });

  it("adds nothing for a rule, which has no neighbours", () => {
    assert.deepEqual(glued("---"), []);
  });

  it("adds nothing on the caret's line, where the markers are not hidden", () => {
    const inner = makeView("|*x*,");
    const view = {
      state: inner.state,
      visibleRanges: [{ from: 0, to: inner.state.doc.length }],
    };
    assert.deepEqual(glueRanges(inner.state.doc, buildDecorations(view), isHiddenMarker), []);
  });
});
