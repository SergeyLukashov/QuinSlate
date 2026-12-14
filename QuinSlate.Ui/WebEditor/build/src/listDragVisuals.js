// What a list drag (listDrag.js) draws besides the sliding lines (listDragState.js): the ghost — a
// copy of the lifted lines that follows the pointer up and down and snaps sideways to the depth it
// would land at — and the slot, a faint outline of the space opened for it. The ghost's card always
// has the slot's shape and size, so the block visibly fits the space it is aimed at. Both live in the
// scroller so they inherit the editor font; the pixel arithmetic is in editor.css.

const GHOST_CLASS = "cm-list-drag-ghost";
const SLOT_CLASS = "cm-list-drop-slot";
const LINE_SELECTOR = ".cm-line";
const DEPTH_PROPERTY = "--list-depth";
const DEPTH_SHIFT_PROPERTY = "--drag-depth-shift";
const BLOCK_HEIGHT_PROPERTY = "--list-shift";
const PX = "px";
// How .cm-content lays text out (CM6's line wrapping and tab size). The ghost sits outside it, so
// copied lines would otherwise wrap and space by the browser defaults and re-flow on lift.
const TEXT_LAYOUT_PROPERTIES = ["white-space", "word-break", "overflow-wrap", "line-break", "-webkit-line-break", "tab-size"];

function lineElement(view, pos) {
  if (pos < view.viewport.from || pos > view.viewport.to) {
    return null;
  }
  let node = view.domAtPos(pos).node;
  if (node.nodeType !== Node.ELEMENT_NODE) {
    node = node.parentElement;
  }
  return node == null ? null : node.closest(LINE_SELECTOR);
}

// Copies the block's rendered lines. A block taller than the rendered viewport copies only what is
// rendered: the ghost is a cue, not the payload. Ghost and slot are placed before they enter the
// page: their edges transition, and a first placement made after insertion would animate in from
// the defaults (a full-width card shrinking to the item, a slot sliding down from the top).
export function createGhost(view, block, top, depth, height) {
  const ghost = document.createElement("div");
  ghost.className = GHOST_CLASS;
  ghost.setAttribute("aria-hidden", "true");
  const doc = view.state.doc;
  for (let i = block.first; i <= block.last; i++) {
    const element = lineElement(view, doc.line(i).from);
    if (element != null) {
      ghost.appendChild(element.cloneNode(true));
    }
  }
  const contentStyle = getComputedStyle(view.contentDOM);
  for (const property of TEXT_LAYOUT_PROPERTIES) {
    ghost.style.setProperty(property, contentStyle.getPropertyValue(property));
  }
  const content = view.contentDOM.getBoundingClientRect();
  ghost.style.left = content.left + PX;
  ghost.style.width = content.width + PX;
  placeGhost(ghost, top, depth, 0, height);
  view.scrollDOM.appendChild(ghost);
  return ghost;
}

// `top` in client coordinates. The ghost's card is drawn to the slot's exact shape — the same depth,
// so the same left edge, and the block's measured height — while its copied lines shift sideways by
// `depthShift` levels; editor.css keeps the two in step.
export function placeGhost(ghost, top, depth, depthShift, height) {
  ghost.style.top = top + PX;
  ghost.style.height = height + PX;
  ghost.style.setProperty(DEPTH_PROPERTY, String(depth));
  ghost.style.setProperty(DEPTH_SHIFT_PROPERTY, String(depthShift));
}

export function createSlot(view, documentY, depth, height) {
  const slot = document.createElement("div");
  slot.className = SLOT_CLASS;
  slot.setAttribute("aria-hidden", "true");
  placeSlot(view, slot, documentY, depth, height);
  view.scrollDOM.appendChild(slot);
  return slot;
}

// `documentY` is the space's top in document coordinates, converted here to the scroller's own,
// where the slot is absolutely positioned; `height` is the block's.
export function placeSlot(view, slot, documentY, depth, height) {
  slot.style.height = height + PX;
  const scroller = view.scrollDOM;
  const top = documentY + view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop;
  slot.style.top = top + PX;
  slot.style.setProperty(DEPTH_PROPERTY, String(depth));
}

// The distance the lines between the block and the gap slide: the block's own height.
export function setShiftDistance(view, height) {
  if (height == null) {
    view.dom.style.removeProperty(BLOCK_HEIGHT_PROPERTY);
  } else {
    view.dom.style.setProperty(BLOCK_HEIGHT_PROPERTY, height + PX);
  }
}
