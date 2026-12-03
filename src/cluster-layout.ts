import type { Position, ScreenBox } from './types.js';

const spacing = 32;
const distance = (a: Position, b: Position) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Find the smallest vertical or horizontal screen shift that uncovers every marker beside an open detail card. */
export function detailShift(points: Position[], viewport: ScreenBox, card: ScreenBox) {
  const horizontal = points.filter(p => p.y > card.top && p.y < card.bottom);
  const vertical = points.filter(p => p.x > card.left && p.x < card.right);
  if (!vertical.some(p => p.y > card.top && p.y < card.bottom)) return {x: 0, y: 0};
  const candidates = [
    {x: 0, y: Math.floor(card.top - Math.max(...vertical.map(p => p.y)))},
    {x: Math.ceil(card.right - Math.min(...horizontal.map(p => p.x))), y: 0},
    {x: 0, y: Math.ceil(card.bottom - Math.min(...vertical.map(p => p.y)))},
    {x: Math.floor(card.left - Math.max(...horizontal.map(p => p.x))), y: 0}
  ];
  return candidates.sort((a: Position, b: Position) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)).find(d =>
    points.every(p => p.x + d.x >= viewport.left && p.x + d.x <= viewport.right &&
      p.y + d.y >= viewport.top && p.y + d.y <= viewport.bottom));
}

/** Keep clear marker anchors and move overlapping members to the nearest free screen positions. */
export function expandedPositions(anchors: Position[], {left, right, top, bottom}: ScreenBox) {
  const columns = Math.floor((right - left) / spacing) + 1;
  const rows = Math.floor((bottom - top) / spacing) + 1;
  if (columns < 1 || rows < 1 || anchors.length > columns * rows) return null;

  const placed: Position[] = [];
  const positions = anchors.map(anchor => {
    if (anchor.x < left || anchor.x > right || anchor.y < top || anchor.y > bottom ||
        placed.some(other => distance(anchor, other) < spacing ** 2)) return null;
    placed.push(anchor);
    return anchor;
  });
  if (placed.length === anchors.length) return anchors;

  const slots = [];
  const startX = (left + right - (columns - 1) * spacing) / 2;
  const startY = (top + bottom - (rows - 1) * spacing) / 2;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      slots.push({x: startX + column * spacing, y: startY + row * spacing});
    }
  }
  let free = slots.filter(slot => placed.every(anchor => distance(slot, anchor) >= spacing ** 2));
  if (free.length < anchors.length - placed.length) {
    positions.fill(null);
    free = slots;
  }
  return positions.map((position, i) => {
    if (position) return position;
    let closest = 0;
    for (let j = 1; j < free.length; j++) {
      if (distance(free[j], anchors[i]) < distance(free[closest], anchors[i])) closest = j;
    }
    return free.splice(closest, 1)[0];
  });
}
