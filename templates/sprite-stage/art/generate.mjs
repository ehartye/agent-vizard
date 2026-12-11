// SPDX-License-Identifier: MPL-2.0
// agent-sprites generator for the sprite-stage template: a stone study whose arched window is left
// transparent so vizard can paint through it, and a small wizard with idle and cast tags.
// Rebuild with the agent-sprites CLI: `sprite build sprite-project.json --json`.
const W = 96, H = 54;
const ops = [{ command: 'new', name: 'window-wizard', size: `${W}x${H}`, rows: 1, cols: 6, palette: 'db-32' }];
let n = 0;
const draw = (cell, type, name, color, params, surface) =>
  ops.push({ command: 'draw', cell, type, name: `${name}_${n++}`, color, ...params, ...(surface ? { surface } : {}) });
const rect = (cell, name, x, y, w, h, color, surface) => draw(cell, 'rect', name, color, { x, y, w, h, filled: true }, surface);
const px = (cell, name, x, y, color) => rect(cell, name, x, y, 1, 1, color);

// Room: wall, window frame with a transparent arched opening, sill, desk and candle.
const room = '0,0';
ops.push({ command: 'clear', cell: room });
rect(room, 'wall', 0, 0, W, 44, '#3f3f74');
for (let y = 2; y < 44; y += 6) {
  const off = (y / 6) % 2 ? 0 : 6;
  for (let x = -off; x < W; x += 12) rect(room, 'mortar', x, y, 11, 1, '#323264');
}
draw(room, 'polygon', 'window_cut', undefined, { points: [[18, 38], [18, 16], [22, 10], [30, 7], [38, 10], [42, 16], [42, 38]], filled: true, erase: true });
draw(room, 'polyline', 'window_frame', '#8a6f30', { points: [[17, 39], [17, 16], [21, 9], [30, 6], [39, 9], [43, 16], [43, 39]], width: 2 });
rect(room, 'window_mullion', 29, 7, 2, 32, '#8a6f30');
rect(room, 'sill', 14, 38, 32, 3, '#9badb7');
rect(room, 'sill_light', 14, 38, 32, 1, '#cbdbfc');
rect(room, 'floor', 0, 44, W, 10, '#45283c');
for (let x = 0; x < W; x += 9) rect(room, 'floor_seam', x, 44, 1, 10, '#2f1d2b');
rect(room, 'desk_top', 52, 34, 26, 3, '#8f563b');
rect(room, 'desk_leg', 54, 37, 2, 9, '#663931');
rect(room, 'desk_leg', 74, 37, 2, 9, '#663931');
rect(room, 'book', 56, 31, 8, 3, '#ac3232');
rect(room, 'book_pages', 57, 31, 6, 1, '#eec39a');
rect(room, 'candle', 69, 29, 2, 5, '#eec39a');
px(room, 'flame', 69, 27, '#fbf236');
px(room, 'flame', 69, 28, '#df7126');
ops.push({ command: 'name', cell: room, as: 'room' });

// Wizard frames: robe and hat carry dome normals so vizard's audio lamp can light them.
function wizard(cell, { lift = 0, staffUp = false, orb = 1 }) {
  ops.push({ command: 'clear', cell });
  const x = 82, y = 25 - lift;
  draw(cell, 'polygon', 'robe', '#5b6ee1', { points: [[x - 5, y + 20], [x - 3, y + 7], [x + 3, y + 7], [x + 5, y + 20]], filled: true }, { normal: { mode: 'dome', depth: 3 } });
  rect(cell, 'robe_trim', x - 5, y + 19, 11, 1, '#cbdbfc');
  rect(cell, 'face', x - 2, y + 4, 4, 3, '#d9a066');
  px(cell, 'eye', x + 1, y + 5, '#222034');
  rect(cell, 'beard', x - 2, y + 6, 4, 3, '#cbdbfc');
  draw(cell, 'polygon', 'hat', '#3f3f74', { points: [[x - 5, y + 4], [x, y - 6], [x + 5, y + 4]], filled: true }, { normal: { mode: 'dome', depth: 2 } });
  rect(cell, 'hat_band', x - 4, y + 3, 9, 1, '#fbf236');
  const sx = x - 7;
  const sy = staffUp ? y - 4 : y + 2;
  rect(cell, 'staff', sx, sy, 1, y + 20 - sy, '#8f563b');
  draw(cell, 'circle', 'orb', '#99e550', { cx: sx, cy: sy - 1, r: orb, filled: true });
  if (orb > 1) px(cell, 'orb_hot', sx, sy - 1, '#ffffff');
}
const frames = [
  ['0,1', 'idle_0', { lift: 0 }],
  ['0,2', 'idle_1', { lift: 1 }],
  ['0,3', 'cast_0', { lift: 0, staffUp: true, orb: 1 }],
  ['0,4', 'cast_1', { lift: 1, staffUp: true, orb: 2 }],
  ['0,5', 'cast_2', { lift: 1, staffUp: true, orb: 3 }],
];
for (const [cell, name, pose] of frames) {
  wizard(cell, pose);
  ops.push({ command: 'name', cell, as: name });
}
ops.push({ command: 'group', sub: 'create', name: 'room', cells: ['0,0'], fps: 1 });
ops.push({ command: 'group', sub: 'create', name: 'idle', cells: ['0,1', '0,2'], fps: 3 });
ops.push({ command: 'group', sub: 'create', name: 'cast', cells: ['0,3', '0,4', '0,5', '0,4'], fps: 10 });
process.stdout.write(JSON.stringify(ops, null, 2) + '\n');
