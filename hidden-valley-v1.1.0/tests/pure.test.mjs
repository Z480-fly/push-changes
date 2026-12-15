// Unit tests for the pack's pure helpers (the files with no @minecraft imports).
// Run from the repository root: node --test hidden-valley-v1.1.0/tests/pure.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { DOUBLE_TAP_TICKS, createDoubleTap } from "../BP/scripts/input.js";
import { cardinalName, forwardFromYaw, rightOf } from "../BP/scripts/geometry.js";
import { boxOf, boxesOverlap, inBox, placementCorner, rotatedSize, rotationFor } from "../BP/scripts/builds/layout.js";
import { distanceToBox, splitBox, tileBoxes } from "../BP/scripts/builds/tiles.js";
import { BUILDS } from "../BP/scripts/builds/catalog.js";

test("double tap: two presses inside the window count once", () => {
  const tap = createDoubleTap(12);
  assert.equal(tap("a", 100), false);
  assert.equal(tap("a", 106), true);
  // A third quick press starts over instead of firing again.
  assert.equal(tap("a", 108), false);
  assert.equal(tap("a", 115), true);
});

test("double tap: presses too far apart, or in the same tick, do not count", () => {
  const tap = createDoubleTap(12);
  assert.equal(tap("a", 0), false);
  assert.equal(tap("a", 13), false); // 13 ticks > 12
  assert.equal(tap("a", 13), false); // same tick: not a real second tap
  assert.equal(tap("a", 25), true); // 12 ticks after the press at 13
});

test("double tap: players are tracked separately and can be forgotten", () => {
  const tap = createDoubleTap();
  assert.equal(DOUBLE_TAP_TICKS, 12);
  assert.equal(tap("a", 1), false);
  assert.equal(tap("b", 2), false);
  assert.equal(tap("b", 4), true);
  assert.equal(tap.size(), 1);
  tap.forget("a");
  assert.equal(tap.size(), 0);
  assert.equal(tap("a", 5), false);
});

test("geometry: yaw snaps to the four directions", () => {
  assert.deepEqual(forwardFromYaw(0), { x: 0, z: 1 });
  assert.deepEqual(forwardFromYaw(90), { x: -1, z: 0 });
  assert.deepEqual(forwardFromYaw(180), { x: 0, z: -1 });
  assert.deepEqual(forwardFromYaw(-180), { x: 0, z: -1 });
  assert.deepEqual(forwardFromYaw(-90), { x: 1, z: 0 });
  assert.deepEqual(forwardFromYaw(44), { x: 0, z: 1 });
  assert.equal(cardinalName(forwardFromYaw(-90)), "east");
  assert.deepEqual(rightOf({ x: 0, z: 1 }), { x: -1, z: 0 });
});

test("layout: the valley sits 2 blocks in front, centred, 6 below the feet", () => {
  const v = BUILDS.valley;
  for (const yaw of [0, 90, 180, -90]) {
    const f = forwardFromYaw(yaw);
    const rot = rotationFor(cardinalName(f));
    const size = rotatedSize(v.size, rot);
    const feet = { x: 10, y: 0, z: 20 };
    const corner = placementCorner(feet, f, size, v.baseY, v.gap);
    const box = boxOf(corner, size);
    assert.equal(box.min.y, -6);
    assert.equal(box.max.y - box.min.y + 1, 36);
    assert.equal(inBox(box, feet), false, `feet must stay outside the box (yaw ${yaw})`);
    // The block 2 ahead of the feet (at gap) is the first block of the box.
    const ahead = { x: feet.x + f.x * v.gap, y: 0, z: feet.z + f.z * v.gap };
    assert.equal(inBox(box, ahead), true, `block ${v.gap} ahead is inside (yaw ${yaw})`);
    const ahead1 = { x: feet.x + f.x * (v.gap - 1), y: 0, z: feet.z + f.z * (v.gap - 1) };
    assert.equal(inBox(box, ahead1), false, `block ${v.gap - 1} ahead is outside (yaw ${yaw})`);
  }
});

test("tiles: boxes, splitting and distance", () => {
  const v = BUILDS.valley;
  const [t] = tileBoxes(v, { x: 0, y: 0, z: 0 });
  assert.deepEqual(t.max, { x: 63, y: 35, z: 63 });
  const parts = splitBox({ min: { x: 0, y: 0, z: 0 }, max: { x: 99, y: 5, z: 64 } }, 64);
  assert.equal(parts.length, 4);
  const blocks = parts.reduce((n, p) => n + (p.max.x - p.min.x + 1) * (p.max.z - p.min.z + 1), 0);
  assert.equal(blocks, 100 * 65);
  assert.equal(distanceToBox({ x: 5, z: 5 }, t), 0);
  assert.equal(distanceToBox({ x: 66, z: 67 }, t), 5);
  assert.equal(boxesOverlap(t, boxOf({ x: 63, y: 35, z: 63 }, { x: 2, y: 2, z: 2 })), true);
  assert.equal(boxesOverlap(t, boxOf({ x: 64, y: 0, z: 0 }, { x: 2, y: 2, z: 2 })), false);
});
