// Numbered-run heads under structural moves (Docs/Specs/20-LISTS.md § Renumbering). listRenumber
// counts every run on from the number its first item carries, which is right for typing ("3. "
// starts a list at 3) but wrong when an item only changes place: nesting "3. x" would start its new
// sub-list at 3. A move — Tab, Shift+Tab, or a drag — therefore fixes up the heads it touches before
// listRenumber runs:
//   - an item that leaves the head of a run hands the run's start to the item that becomes its head;
//   - an item that becomes a head takes the start of the run it joins, or 1 when it opens a new run.
//
// Lines are read through a getter (index → text, or null past either end) so the same rules serve
// the document (indent.js) and a rewritten line array (listBlock.js).

import { parseItem, ITEM_KIND_NUMBER } from "./listItems.js";

export const NEW_RUN_START = "1";
const NO_SIBLING = -1;
export const UP = -1;
export const DOWN = 1;

// The nearest line at `depth` from `start` in `direction`, past any deeper lines (children), within
// the same run of items: a plain line or a shallower item ends the search.
export function siblingIndex(lineAt, start, direction, depth) {
  for (let i = start; ; i += direction) {
    const text = lineAt(i);
    if (text == null) {
      return NO_SIBLING;
    }
    const item = parseItem(text);
    if (item == null || item.depth < depth) {
      return NO_SIBLING;
    }
    if (item.depth === depth) {
      return i;
    }
  }
}

export function numberOf(text) {
  const item = parseItem(text);
  return item != null && item.kind === ITEM_KIND_NUMBER ? item.number : null;
}

export function withNumber(text, number) {
  const item = parseItem(text);
  return text.slice(0, item.indentLength) + number + text.slice(item.indentLength + item.number.length);
}

function numberedSibling(lineAt, start, direction, depth) {
  const index = siblingIndex(lineAt, start, direction, depth);
  return index === NO_SIBLING || numberOf(lineAt(index)) == null ? NO_SIBLING : index;
}

// For an item that left the place before `belowStart` at `depth`, carrying `startNumber`: the index
// of the line that becomes the run's head and should take that number, or -1 when the item was not
// a head or no numbered item follows it.
export function inheritingHead(lineAt, aboveStart, belowStart, depth) {
  if (numberedSibling(lineAt, aboveStart, UP, depth) !== NO_SIBLING) {
    return NO_SIBLING;
  }
  return numberedSibling(lineAt, belowStart, DOWN, depth);
}

// The number an item arriving between `aboveStart` and `belowStart` at `depth` must carry, or null
// when it lands after a numbered sibling and listRenumber will number it.
export function arrivingHeadNumber(lineAt, aboveStart, belowStart, depth) {
  if (numberedSibling(lineAt, aboveStart, UP, depth) !== NO_SIBLING) {
    return null;
  }
  const below = numberedSibling(lineAt, belowStart, DOWN, depth);
  return below === NO_SIBLING ? NEW_RUN_START : numberOf(lineAt(below));
}

export function isSibling(index) {
  return index !== NO_SIBLING;
}
