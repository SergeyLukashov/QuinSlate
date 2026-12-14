// runHeads.js: the numbered-run head rules a move applies before listRenumber runs.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrivingHeadNumber, inheritingHead, isSibling, siblingIndex, DOWN } from "../src/runHeads.js";

const reader = (lines) => (index) => (index >= 0 && index < lines.length ? lines[index] : null);

describe("arrivingHeadNumber", () => {
  it("is null after a numbered sibling — listRenumber numbers it", () => {
    assert.equal(arrivingHeadNumber(reader(["1. a", "2. b"]), 1, 2, 0), null);
  });

  it("takes the start of the run it heads", () => {
    assert.equal(arrivingHeadNumber(reader(["text", "4. a", "5. b"]), 0, 1, 0), "4");
  });

  it("is 1 for a new run", () => {
    assert.equal(arrivingHeadNumber(reader(["1. a", "2. b"]), 1, 2, 1), "1");
  });

  it("looks past deeper children for its siblings", () => {
    assert.equal(arrivingHeadNumber(reader(["1. a", "  - x", "  - y"]), 2, 3, 0), null);
  });
});

describe("inheritingHead", () => {
  it("names the next numbered sibling when the head leaves", () => {
    assert.equal(inheritingHead(reader(["text", "2. b", "3. c"]), 0, 1, 0), 1);
  });

  it("names nobody when the leaver was not the head", () => {
    assert.equal(isSibling(inheritingHead(reader(["1. a", "3. c"]), 0, 1, 0)), false);
  });

  it("stops at a shallower item", () => {
    assert.equal(isSibling(siblingIndex(reader(["  1. a", "2. b", "  1. c"]), 1, DOWN, 1)), false);
  });
});
