// Bullet and numbered lists (Docs/Specs/20-LISTS.md). A line starting with the
// marker "- " is a bullet item; a line starting with "<n>. " is a numbered
// item. The marker text stays in the document (and so in the buffer file) and
// renders wherever it appears — typed, loaded, or pasted. A bullet's marker is a
// "•" widget, atomic together with the indent that carries its depth. A numbered
// item's digits and dot stay editable text in a styled column; only its indent
// and the space after the dot are hidden and atomic. Typing "- " at the start of
// a line converts it to a bullet; "<n>. " starts a numbered list at n; Enter
// continues the list; Enter on an empty item removes the marker; an item nests
// with Tab (indent.js); Backspace at the start of the content deletes the whole
// prefix, turning the line back into plain text at column 0. A transaction filter
// keeps every contiguous numbered run at a given depth sequential from the run's
// first number.

import { EditorView, keymap, Decoration, ViewPlugin, WidgetType } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { HostOrigin } from "./hostBridge.js";
import {
  parseItem,
  indentText,
  renderDepth,
  splitShorthand,
  ITEM_KIND_BULLET,
  ITEM_KIND_NUMBER,
  BULLET_MARKER,
} from "./listItems.js";

const NUMBER_MARKER_SUFFIX = ". ";
const BULLET_SHORTHAND = "-";
const NUMBER_SHORTHAND_PATTERN = /^(\d+)\.$/;
const NUMBER_CLASS = "cm-list-number";
const NUMBER_GAP_CLASS = "cm-list-number-gap";
const SPACE_LENGTH = 1;
const DEPTH_PROPERTY = "--list-depth";

// Returns the item descriptor for a bullet or numbered line, null otherwise (a task line belongs
// to tasks.js, which owns the "- [ ] " prefix).
function listOfLine(line) {
  const item = parseItem(line.text);
  if (item == null || (item.kind !== ITEM_KIND_BULLET && item.kind !== ITEM_KIND_NUMBER)) {
    return null;
  }
  return item;
}

function numberMarker(value) {
  return String(value) + NUMBER_MARKER_SUFFIX;
}

class BulletWidget extends WidgetType {
  constructor(depth) {
    super();
    this.depth = depth;
  }

  eq(other) {
    return other.depth === this.depth;
  }

  toDOM() {
    const dot = document.createElement("span");
    dot.className = "cm-list-bullet";
    dot.style.setProperty(DEPTH_PROPERTY, String(this.depth));
    dot.setAttribute("aria-hidden", "true");
    return dot;
  }

  ignoreEvent() {
    return false;
  }
}

// The space after a numbered item's dot, drawn as the fixed gap between the number and the content.
// A widget rather than an empty replace: CM6 resolves a caret beside an empty replace to its far
// side, so a caret just after the dot would draw at the content start; beside a widget it keeps
// its own spot.
class NumberGapWidget extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const gap = document.createElement("span");
    gap.className = NUMBER_GAP_CLASS;
    gap.setAttribute("aria-hidden", "true");
    return gap;
  }

  ignoreEvent() {
    return false;
  }

  // The gap is an empty box with no height of its own, and a caret beside it — on an empty item, the
  // only place the caret can be — would take that zero height and vanish. It borrows the vertical
  // extent of the digits it follows instead, which is exactly a text caret's.
  coordsAt(dom, pos, side) {
    const box = dom.getBoundingClientRect();
    const x = pos > 0 || side > 0 ? box.right : box.left;
    // The number mark either wraps the gap or, split around the widget, sits just before it (past
    // CM6's buffer images).
    let digits = dom.closest("." + NUMBER_CLASS);
    for (let sibling = dom.previousElementSibling; digits == null && sibling != null; sibling = sibling.previousElementSibling) {
      if (sibling.classList.contains(NUMBER_CLASS)) {
        digits = sibling;
      }
    }
    if (digits == null) {
      return null;
    }
    const range = document.createRange();
    range.selectNodeContents(digits.firstChild == null ? digits : digits.firstChild);
    const text = range.getBoundingClientRect();
    return { left: x, right: x, top: text.top, bottom: text.bottom };
  }
}

const hiddenText = Decoration.replace({});
const numberGap = Decoration.replace({ widget: new NumberGapWidget() });

function numberMark(depth) {
  return Decoration.mark({ class: NUMBER_CLASS, attributes: { style: DEPTH_PROPERTY + ": " + depth } });
}

function addBullet(lists, line, item) {
  const marker = Decoration.replace({ widget: new BulletWidget(renderDepth(item.depth)) });
  const range = marker.range(line.from, line.from + item.prefixLength);
  lists.decorations.push(range);
  lists.atomic.push(range);
}

// The digits and dot stay in the document as editable text, styled as the number column; only the
// indent in front (drawn by the column's padding) and the space behind (drawn as the gap widget)
// are replaced, and only those are atomic.
function addNumber(lists, line, item) {
  if (item.indentLength > 0) {
    const indent = hiddenText.range(line.from, line.from + item.indentLength);
    lists.decorations.push(indent);
    lists.atomic.push(indent);
  }
  const numberFrom = line.from + item.indentLength;
  const spaceFrom = line.from + item.prefixLength - SPACE_LENGTH;
  // The mark spans the gap too, so the gap sits inside the column's min-width and the digits
  // right-align against it.
  lists.decorations.push(numberMark(renderDepth(item.depth)).range(numberFrom, spaceFrom + SPACE_LENGTH));
  const space = numberGap.range(spaceFrom, spaceFrom + SPACE_LENGTH);
  lists.decorations.push(space);
  lists.atomic.push(space);
}

// One pass per viewport: what to draw, and the subset of it the caret must skip over whole.
// Exported for the tests: needs only `state` and `visibleRanges` off the view.
export function buildListDecorations(view) {
  const lists = { decorations: [], atomic: [] };
  for (const range of view.visibleRanges) {
    let pos = range.from;
    while (pos <= range.to) {
      const line = view.state.doc.lineAt(pos);
      const item = listOfLine(line);
      if (item != null && item.kind === ITEM_KIND_NUMBER) {
        addNumber(lists, line, item);
      } else if (item != null) {
        addBullet(lists, line, item);
      }
      pos = line.to + 1;
    }
  }
  return { decorations: Decoration.set(lists.decorations, true), atomic: Decoration.set(lists.atomic, true) };
}

export const listPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.lists = buildListDecorations(view);
    }

    update(update) {
      if (update.docChanged || update.viewportChanged) {
        this.lists = buildListDecorations(update.view);
      }
    }
  },
  {
    decorations: (value) => value.lists.decorations,
    provide: (plugin) => [
      EditorView.atomicRanges.of((view) => {
        const value = view.plugin(plugin);
        return value == null ? Decoration.none : value.lists.atomic;
      }),
    ],
  }
);

// Space keymap: converting the shorthand. Runs only when everything from the
// line start to the caret is exactly "-" (bullet) or "<n>." (numbered), optionally
// behind an indent — the item then converts at the depth it was typed at. Any
// text after the caret becomes the item's content. Otherwise the space inserts
// as usual. The number typed is where the run starts; the renumber filter keeps
// later items sequential from it.
export function convertListShorthand(view) {
  const selection = view.state.selection.main;
  if (!selection.empty) {
    return false;
  }
  const line = view.state.doc.lineAt(selection.head);
  const typed = splitShorthand(view.state.doc.sliceString(line.from, selection.head));
  const number = NUMBER_SHORTHAND_PATTERN.exec(typed.shorthand);
  let marker = null;
  if (typed.shorthand === BULLET_SHORTHAND) {
    marker = BULLET_MARKER;
  } else if (number != null) {
    marker = numberMarker(number[1]);
  }
  if (marker == null) {
    return false;
  }
  const prefix = indentText(typed.depth) + marker;
  view.dispatch({
    changes: { from: line.from, to: selection.head, insert: prefix },
    selection: { anchor: line.from + prefix.length },
    userEvent: "input.type",
    scrollIntoView: true,
  });
  return true;
}

// Enter on a list line: an empty item exits the list at any depth (marker and
// indent both go, leaving a plain empty line), any other position continues it
// at the same depth. Enter at the very start of the line (before the marker)
// falls through to the default newline, which pushes the item down. Numbered
// continuations insert the next number; the renumber filter corrects it if the
// caret was mid-list.
export function handleListEnter(view) {
  const selection = view.state.selection.main;
  if (!selection.empty) {
    return false;
  }
  const line = view.state.doc.lineAt(selection.head);
  const item = listOfLine(line);
  if (item == null) {
    return false;
  }
  if (line.text.length === item.prefixLength) {
    view.dispatch({
      changes: { from: line.from, to: line.to },
      userEvent: "delete",
    });
    return true;
  }
  if (selection.head < line.from + item.prefixLength) {
    return false;
  }
  const nextMarker =
    item.kind === ITEM_KIND_NUMBER ? numberMarker(Number(item.number) + 1) : BULLET_MARKER;
  view.dispatch(view.state.replaceSelection("\n" + indentText(item.depth) + nextMarker), {
    userEvent: "input.type",
    scrollIntoView: true,
  });
  return true;
}

// Backspace at the start of a numbered item's content. The bullet widget is atomic as a whole, so
// CM6's own Backspace already takes its prefix in one go; a numbered item's atomic range is only
// the hidden space, so without this Backspace would drop just that and leave "2.text" behind.
export function handleListBackspace(view) {
  const selection = view.state.selection.main;
  if (!selection.empty) {
    return false;
  }
  const line = view.state.doc.lineAt(selection.head);
  const item = listOfLine(line);
  if (item == null || item.kind !== ITEM_KIND_NUMBER || selection.head !== line.from + item.prefixLength) {
    return false;
  }
  view.dispatch({
    changes: { from: line.from, to: selection.head },
    userEvent: "delete.backward",
  });
  return true;
}

export const listKeymap = keymap.of([
  { key: "Enter", run: handleListEnter },
  { key: "Space", run: convertListShorthand },
  { key: "Backspace", run: handleListBackspace },
]);

// Keeps every contiguous run of numbered items sequential, per depth, counting on
// from the number its first item carries (so a run typed as "3. " stays 3, 4, 5):
// any digits that disagree with the item's position in its run are rewritten,
// appended to the same transaction so it stays one undo step and the caret maps
// through. Counters are stacked by depth, so nested items never disturb the run
// they hang off — a parent run resumes its count after its children, while a
// re-entered nested run starts a new count. A bullet or task breaks the numbered run
// at its own depth only; a plain or blank line breaks every run. Host-origin
// transactions (loads, inserts) are left untouched — they render as their stored
// digits.
export const listRenumber = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(HostOrigin) != null) {
    return tr;
  }
  const doc = tr.newDoc;
  const changes = [];
  // The last number counted at each depth; undefined where no run is open.
  const counters = [];
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const item = parseItem(line.text);
    if (item == null) {
      counters.length = 0;
      continue;
    }
    // Anything deeper than this item is a run that just ended: dropping the counters is what makes
    // the next visit to that depth start a new run.
    if (counters.length > item.depth + 1) {
      counters.length = item.depth + 1;
    }
    if (item.kind !== ITEM_KIND_NUMBER) {
      counters[item.depth] = undefined;
      continue;
    }
    const previous = counters[item.depth];
    if (previous === undefined) {
      counters[item.depth] = Number(item.number);
      continue;
    }
    const expected = previous + 1;
    counters[item.depth] = expected;
    if (item.number !== String(expected)) {
      const from = line.from + item.indentLength;
      changes.push({ from, to: from + item.number.length, insert: String(expected) });
    }
  }
  if (changes.length === 0) {
    return tr;
  }
  return [tr, { changes, sequential: true }];
});
