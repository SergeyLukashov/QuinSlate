// Keeps a hidden markdown marker on the same visual line as the characters it touches.
//
// CM6 draws every inline replace decoration with a zero-width <img class="cm-widgetBuffer"> on
// each side, and Chromium treats an image as a line-break opportunity. So "*italic*," could wrap
// with the comma alone at the start of the next line, and "(**bold**" could leave the "(" behind.
// A `white-space: pre` mark over the marker and its touching non-space neighbours removes those
// opportunities, and nothing else: a space next to the marker is left outside the mark, so the
// ordinary break after it still applies.
//
// The marks go through EditorView.outerDecorations. Whether a break is allowed is decided by the
// nearest common ancestor of the two sides, so the glue has to wrap the italic, link and search
// marks around it rather than be split by them. Regular decorations nest by size, and the italic
// mark would win whenever it is the longer one.

import { Decoration } from "@codemirror/view";

const GLUE_CLASS = "cm-md-glue";
const glueMark = Decoration.mark({ class: GLUE_CLASS });
const WHITESPACE_PATTERN = /\s/;
const SURROGATE_PAIR_LENGTH = 2;
const HIGH_SURROGATE_FIRST = 0xd800;
const HIGH_SURROGATE_LAST = 0xdbff;
const LOW_SURROGATE_FIRST = 0xdc00;
const LOW_SURROGATE_LAST = 0xdfff;

function isLowSurrogate(code) {
  return code >= LOW_SURROGATE_FIRST && code <= LOW_SURROGATE_LAST;
}

function isHighSurrogate(code) {
  return code >= HIGH_SURROGATE_FIRST && code <= HIGH_SURROGATE_LAST;
}

// The document offset where the character just before `pos` starts, or -1 when there is no
// non-space character there on this line. Steps over a whole surrogate pair, so the glue never
// splits an emoji into two text nodes.
function glueStart(line, pos) {
  const index = pos - line.from;
  if (index <= 0) {
    return -1;
  }
  const step =
    index >= SURROGATE_PAIR_LENGTH && isLowSurrogate(line.text.charCodeAt(index - 1))
      ? SURROGATE_PAIR_LENGTH
      : 1;
  return WHITESPACE_PATTERN.test(line.text[index - step]) ? -1 : pos - step;
}

// The document offset where the character starting at `pos` ends, or -1 when there is no
// non-space character there on this line.
function glueEnd(line, pos) {
  const index = pos - line.from;
  if (index >= line.text.length || WHITESPACE_PATTERN.test(line.text[index])) {
    return -1;
  }
  const step = isHighSurrogate(line.text.charCodeAt(index)) ? SURROGATE_PAIR_LENGTH : 1;
  return pos + step;
}

// The glue ranges for the hidden markers in one decoration set (`isHidden` picks them out),
// merged where they overlap or touch: two glue marks side by side would put the boundary between
// them back at the line level, which is the break this module exists to remove.
export function glueRanges(doc, decorations, isHidden) {
  const candidates = [];
  const cursor = decorations.iter();
  while (cursor.value != null) {
    if (cursor.from < cursor.to && isHidden(cursor.value)) {
      const line = doc.lineAt(cursor.from);
      const start = glueStart(line, cursor.from);
      const end = glueEnd(line, cursor.to);
      if (start >= 0 || end >= 0) {
        candidates.push({ from: start >= 0 ? start : cursor.from, to: end >= 0 ? end : cursor.to });
      }
    }
    cursor.next();
  }
  candidates.sort((a, b) => a.from - b.from);

  const merged = [];
  for (const range of candidates) {
    const last = merged[merged.length - 1];
    if (last != null && range.from <= last.to) {
      last.to = Math.max(last.to, range.to);
    } else {
      merged.push(range);
    }
  }
  return merged;
}

export function buildGlue(doc, decorations, isHidden) {
  return Decoration.set(
    glueRanges(doc, decorations, isHidden).map((range) => glueMark.range(range.from, range.to))
  );
}
