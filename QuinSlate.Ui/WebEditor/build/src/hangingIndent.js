// Hanging indents for tasks, bullets and numbered items: a wrapped item continues under its own
// text, not under its checkbox or marker. On a phone nearly every item wraps, so this is what keeps
// a list from looking ragged.
//
// Each item line gets a line decoration that carries its depth and, for a numbered item, the
// width of its number. The pixel arithmetic lives in editor.css next to the marker widths it has
// to match: the line's left padding grows by the marker column, and an equal negative text-indent
// pulls the first visual line back, so the marker still starts where it always did.

import { Decoration, ViewPlugin } from "@codemirror/view";
import { parseItem, renderDepth, ITEM_KIND_NUMBER } from "./listItems.js";

const HANG_CLASS = "cm-hang";
const DEPTH_PROPERTY = "--list-depth";
const MARKER_CHARS_PROPERTY = "--marker-chars";
// The "." after a number's digits.
const NUMBER_SUFFIX_CHARS = 1;
const NO_MARKER_CHARS = 0;

// The rendered characters of a numbered item's marker ("12." is 3), 0 for a task or bullet, whose
// widgets are a fixed width.
function markerChars(item) {
  return item.kind === ITEM_KIND_NUMBER ? item.number.length + NUMBER_SUFFIX_CHARS : NO_MARKER_CHARS;
}

function hangDecoration(item) {
  const style =
    DEPTH_PROPERTY + ": " + renderDepth(item.depth) + "; " + MARKER_CHARS_PROPERTY + ": " + markerChars(item);
  return Decoration.line({ class: HANG_CLASS, attributes: { style } });
}

// Exported for the tests: needs only `state` and `visibleRanges` off the view.
export function buildHangDecorations(view) {
  const lines = [];
  for (const range of view.visibleRanges) {
    let pos = range.from;
    while (pos <= range.to) {
      const line = view.state.doc.lineAt(pos);
      const item = parseItem(line.text);
      if (item != null) {
        lines.push(hangDecoration(item).range(line.from));
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(lines);
}

export const hangingIndentPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildHangDecorations(view);
    }

    update(update) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildHangDecorations(update.view);
      }
    }
  },
  {
    decorations: (value) => value.decorations,
  }
);
