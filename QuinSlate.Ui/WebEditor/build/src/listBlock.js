// The document side of dragging a list item (Docs/Specs/20-LISTS.md § Reordering): what moves, where
// it may land, and the one transaction that moves it. listDrag.js owns the pointer; everything here
// is pure state → spec, so it is tested without a DOM.
//
// A block is an item plus its subtree — every following item deeper than it — the same unit
// indent.js shifts, so a parent never leaves its children behind. A drop target is a gap between
// lines, given as the line the block is inserted in front of (doc.lines + 1 for the end), and a
// depth. The depths a gap accepts follow Tab's nesting rules: at most one level deeper than the item
// above, and never shallower than the item below, which would otherwise be adopted by the block.

import { parseItem, indentText, MAX_DEPTH } from "./listItems.js";
import { numberOf, withNumber, inheritingHead, arrivingHeadNumber, isSibling } from "./runHeads.js";

const MIN_DEPTH = 0;
const LINE_BREAK = "\n";

// The block an item line heads, or null when the line is not a list item. `deepest` is the deepest
// depth inside the block, which caps how far the whole block may nest.
export function blockAtLine(doc, lineNumber) {
  const head = parseItem(doc.line(lineNumber).text);
  if (head == null) {
    return null;
  }
  let last = lineNumber;
  let deepest = head.depth;
  for (let i = lineNumber + 1; i <= doc.lines; i++) {
    const item = parseItem(doc.line(i).text);
    if (item == null || item.depth <= head.depth) {
      break;
    }
    last = i;
    deepest = Math.max(deepest, item.depth);
  }
  return { first: lineNumber, last, depth: head.depth, deepest };
}

// Dropping right above or right below the block — or onto its own lines — leaves it where it is,
// free only to change depth.
function isInPlace(block, gap) {
  return gap >= block.first && gap <= block.last + 1;
}

function itemAt(doc, lineNumber) {
  if (lineNumber < 1 || lineNumber > doc.lines) {
    return null;
  }
  return parseItem(doc.line(lineNumber).text);
}

// The depths a gap accepts for this block, as { min, max }. The neighbours are read as they will be
// once the block has left its old place.
export function dropDepthRange(doc, block, gap) {
  const inPlace = isInPlace(block, gap);
  const above = itemAt(doc, inPlace ? block.first - 1 : gap - 1);
  const below = itemAt(doc, inPlace ? block.last + 1 : gap);
  const subtreeHeight = block.deepest - block.depth;
  let max = above == null ? MIN_DEPTH : above.depth + 1;
  max = Math.max(MIN_DEPTH, Math.min(max, MAX_DEPTH - subtreeHeight));
  const min = below == null ? MIN_DEPTH : Math.min(below.depth, max);
  return { min, max };
}

const arrayLine = (lines) => (index) => (index >= 0 && index < lines.length ? lines[index] : null);

// listRenumber counts every numbered run on from its first item's number, so a move fixes up the
// heads it touches first (runHeads.js): the run the block leaves keeps its start, and the block
// takes the start of the run it joins, or 1 when it opens a new one.
function fixRunHeads(lines, movedLines, sourceIndex, targetIndex, block, depth) {
  const lineAt = arrayLine(lines);
  const startNumber = numberOf(movedLines[0]);
  const heir = inheritingHead(lineAt, sourceIndex - 1, sourceIndex, block.depth);
  if (isSibling(heir)) {
    lines[heir] = withNumber(lines[heir], startNumber);
  }
  const arriving = arrivingHeadNumber(lineAt, targetIndex - 1, targetIndex, depth);
  if (arriving != null) {
    movedLines[0] = withNumber(movedLines[0], arriving);
  }
}

function reindent(text, depthDelta) {
  const item = parseItem(text);
  return indentText(item.depth + depthDelta) + text.slice(item.indentLength);
}

function lineStart(lines, index) {
  let offset = 0;
  for (let i = 0; i < index; i++) {
    offset += lines[i].length + LINE_BREAK.length;
  }
  return offset;
}

// The rewritten lines differ from the old ones only between the gap and the block's old place, so
// the change covers just that span: one change, one undo step.
function changedSpan(doc, oldLines, newLines) {
  let start = 0;
  while (start < oldLines.length && oldLines[start] === newLines[start]) {
    start++;
  }
  if (start === oldLines.length) {
    return null;
  }
  let end = oldLines.length;
  while (end > start && oldLines[end - 1] === newLines[end - 1]) {
    end--;
  }
  return {
    from: doc.line(start + 1).from,
    to: doc.line(end).to,
    insert: newLines.slice(start, end).join(LINE_BREAK),
  };
}

// The transaction spec that moves `block` to the gap at `depth`, leaving the caret at the end of
// the moved item's own line and nothing selected, or null when the drop changes nothing. `depth` is taken as given: clamp it with dropDepthRange first.
export function moveBlockSpec(state, block, gap, depth) {
  const oldLines = state.doc.toString().split(LINE_BREAK);
  const blockLines = oldLines.slice(block.first - 1, block.last);
  const lines = oldLines.slice(0, block.first - 1).concat(oldLines.slice(block.last));
  const sourceIndex = block.first - 1;
  let targetIndex = sourceIndex;
  if (!isInPlace(block, gap)) {
    targetIndex = gap <= block.first ? gap - 1 : gap - 1 - blockLines.length;
  }
  const movedLines = blockLines.map((text) => reindent(text, depth - block.depth));
  if (numberOf(movedLines[0]) != null) {
    fixRunHeads(lines, movedLines, sourceIndex, targetIndex, block, depth);
  }
  const newLines = lines.slice(0, targetIndex).concat(movedLines, lines.slice(targetIndex));
  const change = changedSpan(state.doc, oldLines, newLines);
  if (change == null) {
    return null;
  }
  const caret = lineStart(newLines, targetIndex) + movedLines[0].length;
  return { changes: change, selection: { anchor: caret }, userEvent: "move.drop" };
}
