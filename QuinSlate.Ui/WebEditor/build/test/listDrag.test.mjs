// listDrag.js: the depth a drag's sideways travel asks for. The pointer handling itself needs a real
// page (layout, pointer capture, long-press timing) and is verified in the app.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { targetDepth } from "../src/listDrag.js";

const WIDE = { min: 0, max: 5 };

describe("targetDepth", () => {
  it("keeps the block's depth while the pointer stays in its column", () => {
    assert.equal(targetDepth(1, WIDE, 0), 1);
    assert.equal(targetDepth(1, WIDE, 11), 1);
    assert.equal(targetDepth(1, WIDE, -11), 1);
  });

  it("nests one level per marker column moved right", () => {
    assert.equal(targetDepth(1, WIDE, 23), 2);
    assert.equal(targetDepth(1, WIDE, 46), 3);
  });

  it("un-nests one level per marker column moved left", () => {
    assert.equal(targetDepth(2, WIDE, -23), 1);
  });

  it("stays within what the gap accepts", () => {
    assert.equal(targetDepth(0, { min: 0, max: 1 }, 200), 1);
    assert.equal(targetDepth(3, { min: 2, max: 2 }, -200), 2);
  });
});
