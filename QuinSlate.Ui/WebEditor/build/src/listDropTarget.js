// Where a list drag (listDrag.js) is aimed, in document coordinates (view.lineBlockAt's). While a
// block is up, its own lines are invisible and the lines between it and the gap are slid over by its
// height (listDragState.js), so the list the user sees is the "virtual" one: the block removed and
// an equal space opened at the gap. The gap is read off that virtual list — a line sits above the
// space once the ghost's top has passed the line's middle — so a line swaps as soon as the ghost
// covers half of it, in either direction, and never flickers back and forth at a boundary.
//
// The slides are CSS transforms, which leave CM6's layout alone: every height read here is the
// unshifted one, and the virtual position of a line below the block is its layout top less the
// block's height.

const HALF = 2;

function blockOf(view, lineNumber) {
  return view.lineBlockAt(view.state.doc.line(lineNumber).from);
}

// The block's layout extent: the top of its first line and its full height, children included.
export function blockExtent(view, block) {
  const top = blockOf(view, block.first).top;
  return { top, height: blockOf(view, block.last).bottom - top };
}

function virtualMiddle(view, block, extent, lineNumber) {
  const lineBlock = blockOf(view, lineNumber);
  const top = lineNumber > block.last ? lineBlock.top - extent.height : lineBlock.top;
  return top + lineBlock.height / HALF;
}

// Steps over the block's own lines, and over folded lines, which share one line block.
function nextLine(view, block, lineNumber) {
  const next = view.state.doc.lineAt(blockOf(view, lineNumber).to).number + 1;
  return next === block.first ? block.last + 1 : next;
}

function previousLine(view, block, lineNumber) {
  let previous = lineNumber - 1;
  if (previous === block.last) {
    previous = block.first - 1;
  }
  if (previous < 1) {
    return 0;
  }
  return view.state.doc.lineAt(blockOf(view, previous).from).number;
}

// The gap — the line the block would be inserted in front of, doc.lines + 1 for the end — for a
// ghost whose top is at `ghostTop`. A gap right above or right below the block is its own place,
// reported as block.first.
export function findGap(view, block, extent, ghostTop) {
  const doc = view.state.doc;
  const isAbove = (lineNumber) => ghostTop > virtualMiddle(view, block, extent, lineNumber);
  const layoutY = ghostTop >= extent.top ? ghostTop + extent.height : ghostTop;
  let gap = doc.lineAt(view.lineBlockAtHeight(Math.max(0, layoutY)).from).number;
  if (gap >= block.first && gap <= block.last) {
    gap = block.last + 1;
  }
  for (let previous = previousLine(view, block, gap); previous >= 1 && !isAbove(previous); ) {
    gap = previous;
    previous = previousLine(view, block, gap);
  }
  while (gap <= doc.lines && isAbove(gap)) {
    gap = nextLine(view, block, gap);
  }
  return gap === block.last + 1 ? block.first : gap;
}

// The top of the space opened for the block at `gap`, in document coordinates.
export function slotTop(view, block, extent, gap) {
  const doc = view.state.doc;
  if (gap <= block.first) {
    return blockOf(view, gap).top;
  }
  const below = gap <= doc.lines ? blockOf(view, gap).top : view.lineBlockAt(doc.length).bottom;
  return below - extent.height;
}
