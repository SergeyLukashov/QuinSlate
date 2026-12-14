// Reordering list items by drag (Docs/Specs/20-LISTS.md § Reordering), on mouse and touch alike. A
// long press on any task, bullet or numbered item lifts it with its children: a ghost
// copy follows the pointer, and the rest of the list slides apart to open a space where it would
// land (listDropTarget.js, listDragState.js). Moving sideways picks the depth, one marker column per
// level, within what that gap allows (listBlock.js); the ghost snaps to it. Releasing drops it — one
// transaction, so one undo step, leaving a caret at the end of the moved item's line and nothing
// selected (as does a drag that ends back where it began) — and releasing without moving just
// selects the block in place. The block is not selected while it is up: a selection reveals the
// markdown markers of the lines it covers, which would re-wrap them taller under the drag. Escape, or
// the platform cancelling the pointer, puts it back.
//
// The press has to stay put until the long press fires; moving first is an ordinary selection drag
// or scroll, which the controller then leaves alone.
//
// Android: the platform's own long press (about 500 ms) follows the lift and takes the touch over —
// as a word selection, a context menu, or a native drag — cancelling the pointer stream either way.
// Rather than fight it, a touch lift focuses the editor (keyboard held back) and marks the content
// draggable — on an unfocused or undraggable editor that long press selects a word instead — so it
// always becomes a native drag, and the drag hands over: from that dragstart on, the native drag's dragover and
// drop events steer the same ghost and land the same move, with the browser's drag image hidden. A
// finger that moves before the long press keeps the pointer path, as on desktop.

import { ViewPlugin } from "@codemirror/view";
import { blockAtLine, dropDepthRange, moveBlockSpec } from "./listBlock.js";
import { liftedField, setLifted, listDragState } from "./listDragState.js";
import { createGhost, placeGhost, createSlot, placeSlot, setShiftDistance } from "./listDragVisuals.js";
import { blockExtent, findGap, slotTop } from "./listDropTarget.js";
import { holdMarkerReveal, isRevealHeld, revealedLines } from "./markerRevealHold.js";
import { logDebug } from "./pageLog.js";

const LONG_PRESS_MS = 350;
const MOUSE_SLOP_PX = 4;
const TOUCH_SLOP_PX = 10;
// One nesting level: the 23px marker column in editor.css.
const DEPTH_STEP_PX = 23;
const EDGE_SCROLL_ZONE_PX = 40;
const EDGE_SCROLL_MAX_PX = 16;
const POINTER_MOUSE = "mouse";
const PRIMARY_BUTTON = 0;
const CHECKBOX_SELECTOR = ".cm-task-checkbox";
const ESCAPE_KEY = "Escape";
const INPUT_MODE_ATTRIBUTE = "inputmode";
const INPUT_MODE_NONE = "none";
const TEXT_FORMAT = "text/plain";
const MOVE_EFFECT = "move";
// A transparent 1×1 GIF: the native drag's own image is replaced by the ghost.
const BLANK_IMAGE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const CAPTURE = { capture: true };
const ACTIVE = { passive: false };

// The depth the pointer asks for: the block's own depth plus one level per marker column moved
// sideways, within the range the gap accepts.
export function targetDepth(blockDepth, range, deltaX) {
  const wanted = blockDepth + Math.round(deltaX / DEPTH_STEP_PX);
  return Math.min(range.max, Math.max(range.min, wanted));
}

function slopFor(pointerType) {
  return pointerType === POINTER_MOUSE ? MOUSE_SLOP_PX : TOUCH_SLOP_PX;
}

function edgeScrollSpeed(y, rect) {
  if (y < rect.top + EDGE_SCROLL_ZONE_PX) {
    return -EDGE_SCROLL_MAX_PX * Math.min(1, (rect.top + EDGE_SCROLL_ZONE_PX - y) / EDGE_SCROLL_ZONE_PX);
  }
  if (y > rect.bottom - EDGE_SCROLL_ZONE_PX) {
    return EDGE_SCROLL_MAX_PX * Math.min(1, (y - rect.bottom + EDGE_SCROLL_ZONE_PX) / EDGE_SCROLL_ZONE_PX);
  }
  return 0;
}

class ListDragController {
  constructor(view) {
    this.view = view;
    this.press = null;
    this.drag = null;
    // Set from a touch lift until its touchend has gone by: that touchend must not become a tap.
    this.swallowTouchEnd = false;
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onPointerCancel = this.onPointerCancel.bind(this);
    this.onTouchMove = this.onTouchMove.bind(this);
    this.onTouchEnd = this.onTouchEnd.bind(this);
    this.onSuppressible = this.onSuppressible.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onScroll = this.onScroll.bind(this);
    this.onFrame = this.onFrame.bind(this);
    this.onDragStart = this.onDragStart.bind(this);
    this.onDragOver = this.onDragOver.bind(this);
    this.onDrop = this.onDrop.bind(this);
    this.onDragEnd = this.onDragEnd.bind(this);
    this.blankImage = new Image();
    this.blankImage.src = BLANK_IMAGE;
    const content = view.contentDOM;
    content.addEventListener("pointerdown", this.onPointerDown);
    // Registered active up front: Chromium decides whether a touch sequence may scroll before the
    // page sees it, so only a listener that was already there can stop the scroll after a lift.
    content.addEventListener("touchmove", this.onTouchMove, ACTIVE);
    content.addEventListener("touchend", this.onTouchEnd, CAPTURE);
    content.addEventListener("contextmenu", this.onSuppressible, CAPTURE);
    content.addEventListener("selectstart", this.onSuppressible, CAPTURE);
    content.addEventListener("dragstart", this.onDragStart, CAPTURE);
  }

  update(update) {
    if (this.drag != null && update.state.field(liftedField) == null) {
      this.endDrag();
    }
  }

  destroy() {
    this.cancelPress();
    this.endDrag();
    const content = this.view.contentDOM;
    content.removeEventListener("pointerdown", this.onPointerDown);
    content.removeEventListener("touchmove", this.onTouchMove, ACTIVE);
    content.removeEventListener("touchend", this.onTouchEnd, CAPTURE);
    content.removeEventListener("contextmenu", this.onSuppressible, CAPTURE);
    content.removeEventListener("selectstart", this.onSuppressible, CAPTURE);
    content.removeEventListener("dragstart", this.onDragStart, CAPTURE);
  }

  onPointerDown(event) {
    if (this.press != null || this.drag != null || !event.isPrimary) {
      return;
    }
    if (event.pointerType === POINTER_MOUSE && event.button !== PRIMARY_BUTTON) {
      return;
    }
    if (event.target instanceof Element && event.target.closest(CHECKBOX_SELECTOR) != null) {
      return;
    }
    const pos = this.view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos == null) {
      return;
    }
    const lineNumber = this.view.state.doc.lineAt(pos).number;
    if (blockAtLine(this.view.state.doc, lineNumber) == null) {
      return;
    }
    this.press = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      lineNumber,
      timer: setTimeout(() => this.lift(), LONG_PRESS_MS),
    };
    this.listenToPointer(true);
    this.view.dispatch({ effects: holdMarkerReveal.of(revealedLines(this.view.state)) });
  }

  onPointerMove(event) {
    if (this.press != null && event.pointerId === this.press.pointerId) {
      const moved = Math.max(Math.abs(event.clientX - this.press.x), Math.abs(event.clientY - this.press.y));
      if (moved > slopFor(this.press.pointerType)) {
        this.cancelPress();
      }
      return;
    }
    if (this.drag != null && event.pointerId === this.drag.pointerId) {
      this.drag.x = event.clientX;
      this.drag.y = event.clientY;
      this.follow();
    }
  }

  onPointerUp(event) {
    if (this.press != null && event.pointerId === this.press.pointerId) {
      this.cancelPress();
      return;
    }
    if (this.drag != null && event.pointerId === this.drag.pointerId) {
      this.drop();
    }
  }

  onPointerCancel(event) {
    if (this.press != null && event.pointerId === this.press.pointerId) {
      this.cancelPress();
      return;
    }
    if (this.drag != null && event.pointerId === this.drag.pointerId && !this.drag.native) {
      this.putBack();
      this.restoreInputMode();
    }
  }

  onTouchMove(event) {
    if (this.drag != null) {
      event.preventDefault();
    }
  }

  // The touch that lifted ends here, not as a tap: a tap would put the caret at the release point,
  // toggle a task box under the finger, and — on Android — raise the keyboard (inputmode="none" is
  // held until Chromium has read it right after this handler).
  onTouchEnd(event) {
    if (!this.swallowTouchEnd) {
      return;
    }
    this.swallowTouchEnd = false;
    event.preventDefault();
    event.stopPropagation();
    setTimeout(() => this.restoreInputMode(), 0);
  }

  // While a block is up, the press is the drag's: no context menu or word selection for the long
  // press that lifted it.
  onSuppressible(event) {
    if (this.drag != null || this.swallowTouchEnd) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  // A native drag of the lifted block. With a mouse it is refused — the pointer already drives the
  // drag. With touch it is the platform's long press taking over the gesture, so the drag rides it.
  // Either way CM6 never sees it: its own drag handling would move the text as a plain selection.
  onDragStart(event) {
    if (this.drag == null) {
      return;
    }
    event.stopPropagation();
    if (this.drag.pointerType === POINTER_MOUSE || event.dataTransfer == null) {
      event.preventDefault();
      return;
    }
    const state = this.view.state;
    const doc = state.doc;
    event.dataTransfer.setData(TEXT_FORMAT, state.sliceDoc(doc.line(this.drag.block.first).from, doc.line(this.drag.block.last).to));
    event.dataTransfer.effectAllowed = MOVE_EFFECT;
    event.dataTransfer.setDragImage(this.blankImage, 0, 0);
    this.drag.native = true;
    this.listenToNativeDrag(true);
  }

  onDragOver(event) {
    if (this.drag == null || !this.drag.native) {
      return;
    }
    // Chromium on Android opens the drag with a dragover at (0, 0); it is not where the finger is.
    if (event.clientX === 0 && event.clientY === 0) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer != null) {
      event.dataTransfer.dropEffect = MOVE_EFFECT;
    }
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    this.follow();
  }

  // Android sends dragover only now and then, so the drop re-aims at its own point first.
  onDrop(event) {
    if (this.drag == null || !this.drag.native) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    this.aim();
    this.drop();
    this.restoreInputMode();
  }

  // Ends a native drag that did not drop on the page.
  onDragEnd() {
    if (this.drag != null && this.drag.native) {
      this.putBack();
    }
    this.restoreInputMode();
  }

  listenToNativeDrag(listen) {
    const method = listen ? "addEventListener" : "removeEventListener";
    window[method]("dragenter", this.onDragOver, CAPTURE);
    window[method]("dragover", this.onDragOver, CAPTURE);
    window[method]("drop", this.onDrop, CAPTURE);
    window[method]("dragend", this.onDragEnd, CAPTURE);
  }

  onKeyDown(event) {
    if (this.drag != null && event.key === ESCAPE_KEY) {
      event.preventDefault();
      event.stopPropagation();
      this.putBack();
    }
  }

  onScroll() {
    if (this.drag != null) {
      this.aim();
    }
  }

  listenToPointer(listen) {
    const method = listen ? "addEventListener" : "removeEventListener";
    window[method]("pointermove", this.onPointerMove);
    window[method]("pointerup", this.onPointerUp);
    window[method]("pointercancel", this.onPointerCancel);
  }

  cancelPress() {
    if (this.press == null) {
      return;
    }
    clearTimeout(this.press.timer);
    this.press = null;
    if (this.drag == null) {
      this.listenToPointer(false);
    }
    this.releaseMarkerReveal();
  }

  // The press is decided: a click or a selection drag reveals the caret's line as usual. Dropping
  // or putting a block back releases it in its own transaction.
  releaseMarkerReveal() {
    if (isRevealHeld(this.view.state)) {
      this.view.dispatch({ effects: holdMarkerReveal.of(null) });
    }
  }

  // CM6 began a mouse selection on the press; it would keep extending it as the block is dragged and
  // re-select at the press point on release. An up ends it now, before the block is selected.
  endMouseSelection(press) {
    const up = new MouseEvent("mouseup", { bubbles: true, clientX: press.x, clientY: press.y, button: PRIMARY_BUTTON });
    this.view.contentDOM.ownerDocument.dispatchEvent(up);
  }

  lift() {
    const press = this.press;
    this.press = null;
    const view = this.view;
    const doc = view.state.doc;
    const block = press.lineNumber <= doc.lines ? blockAtLine(doc, press.lineNumber) : null;
    if (block == null) {
      this.listenToPointer(false);
      this.releaseMarkerReveal();
      return;
    }
    if (press.pointerType === POINTER_MOUSE) {
      this.endMouseSelection(press);
    } else {
      this.swallowTouchEnd = true;
      view.contentDOM.setAttribute(INPUT_MODE_ATTRIBUTE, INPUT_MODE_NONE);
      if (!view.hasFocus) {
        view.focus();
      }
    }
    const extent = blockExtent(view, block);
    const ghostTop = extent.top + view.documentTop;
    const ghost = createGhost(view, block, ghostTop, block.depth, extent.height);
    const slot = createSlot(view, extent.top, block.depth, extent.height);
    setShiftDistance(view, extent.height);
    const touch = press.pointerType !== POINTER_MOUSE;
    const lifted = { first: block.first, last: block.last, gap: block.first, touch };
    view.dispatch({ effects: setLifted.of(lifted) });
    try {
      view.contentDOM.setPointerCapture(press.pointerId);
    } catch {
      // The pointer is already gone; its pointerup or pointercancel ends the drag.
    }
    this.drag = {
      pointerId: press.pointerId,
      pointerType: press.pointerType,
      native: false,
      block,
      extent,
      startX: press.x,
      startY: press.y,
      x: press.x,
      y: press.y,
      ghost,
      ghostTop,
      slot,
      target: { gap: block.first, depth: block.depth },
      // Whether the slot ever left the block's own place: a drop back there is still a drop.
      travelled: false,
      frame: 0,
    };
    view.scrollDOM.addEventListener("scroll", this.onScroll);
    window.addEventListener("keydown", this.onKeyDown, CAPTURE);
    this.follow();
  }

  follow() {
    const drag = this.drag;
    this.aim();
    if (drag.frame === 0 && edgeScrollSpeed(drag.y, this.view.scrollDOM.getBoundingClientRect()) !== 0) {
      drag.frame = requestAnimationFrame(this.onFrame);
    }
  }

  onFrame() {
    const drag = this.drag;
    if (drag == null) {
      return;
    }
    drag.frame = 0;
    const speed = edgeScrollSpeed(drag.y, this.view.scrollDOM.getBoundingClientRect());
    if (speed === 0) {
      return;
    }
    this.view.scrollDOM.scrollTop += speed;
    drag.frame = requestAnimationFrame(this.onFrame);
  }

  // The gap the ghost is over, the depth the pointer's sideways travel asks for, and the list
  // opening up for it. The ghost keeps the grab point under the pointer, so its top is where the
  // block's top would be.
  aim() {
    const drag = this.drag;
    const view = this.view;
    const ghostClientTop = drag.ghostTop + drag.y - drag.startY;
    // Measured afresh each time: lines can re-wrap under the drag (the viewport width, a theme
    // change), and the space opened must match the block's real height.
    const extent = blockExtent(view, drag.block);
    if (extent.height !== drag.extent.height) {
      setShiftDistance(view, extent.height);
    }
    drag.extent = extent;
    const gap = findGap(view, drag.block, extent, ghostClientTop - view.documentTop);
    const range = dropDepthRange(view.state.doc, drag.block, gap);
    const depth = targetDepth(drag.block.depth, range, drag.x - drag.startX);
    placeGhost(drag.ghost, ghostClientTop, depth, depth - drag.block.depth, extent.height);
    placeSlot(view, drag.slot, slotTop(view, drag.block, extent, gap), depth, extent.height);
    const moved = gap !== drag.target.gap;
    drag.travelled = drag.travelled || moved || depth !== drag.target.depth;
    drag.target = { gap, depth };
    if (moved) {
      const touch = drag.pointerType !== POINTER_MOUSE;
      view.dispatch({ effects: setLifted.of({ first: drag.block.first, last: drag.block.last, gap, touch }) });
    }
  }

  drop() {
    const drag = this.drag;
    this.endDrag();
    const view = this.view;
    if (view.state.field(liftedField) == null) {
      return;
    }
    const spec = moveBlockSpec(view.state, drag.block, drag.target.gap, drag.target.depth);
    const putDown = [setLifted.of(null), holdMarkerReveal.of(null)];
    if (spec == null) {
      const doc = view.state.doc;
      const selection = drag.travelled
        ? { anchor: doc.line(drag.block.first).to }
        : { anchor: doc.line(drag.block.first).from, head: doc.line(drag.block.last).to };
      view.dispatch({ effects: putDown, selection });
    } else {
      view.dispatch({ ...spec, effects: putDown });
      logDebug("List block of " + (drag.block.last - drag.block.first + 1) + " line(s) moved by drag.");
    }
    if (drag.pointerType === POINTER_MOUSE) {
      view.focus();
    }
  }

  putBack() {
    this.endDrag();
    if (this.view.state.field(liftedField) != null || isRevealHeld(this.view.state)) {
      this.view.dispatch({ effects: [setLifted.of(null), holdMarkerReveal.of(null)] });
    }
  }

  endDrag() {
    const drag = this.drag;
    if (drag == null) {
      return;
    }
    this.drag = null;
    if (drag.frame !== 0) {
      cancelAnimationFrame(drag.frame);
    }
    drag.ghost.remove();
    drag.slot.remove();
    setShiftDistance(this.view, null);
    if (drag.native) {
      this.listenToNativeDrag(false);
    }
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    window.removeEventListener("keydown", this.onKeyDown, CAPTURE);
    this.listenToPointer(false);
    if (this.view.contentDOM.hasPointerCapture(drag.pointerId)) {
      this.view.contentDOM.releasePointerCapture(drag.pointerId);
    }
  }

  restoreInputMode() {
    this.swallowTouchEnd = false;
    this.view.contentDOM.removeAttribute(INPUT_MODE_ATTRIBUTE);
  }
}

export const listDrag = [listDragState, ViewPlugin.fromClass(ListDragController)];
