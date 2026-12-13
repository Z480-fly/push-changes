// Pure helpers for placing tiled structure builds (unit-tested, no @minecraft imports).

/** World boxes for each tile of a build whose min corner is `corner` (no rotation). */
export function tileBoxes(build, corner) {
  return build.tiles.map((t) => ({
    id: t.id,
    min: { x: corner.x + t.dx, y: corner.y, z: corner.z + t.dz },
    max: { x: corner.x + t.dx + t.sx - 1, y: corner.y + build.size.y - 1, z: corner.z + t.dz + t.sz - 1 },
  }));
}

/** Split any box into columns of at most `tile` x tile (for clearing big areas chunk-by-chunk). */
export function splitBox(box, tile = 64) {
  const out = [];
  for (let x = box.min.x; x <= box.max.x; x += tile) {
    for (let z = box.min.z; z <= box.max.z; z += tile) {
      out.push({
        min: { x, y: box.min.y, z },
        max: { x: Math.min(box.max.x, x + tile - 1), y: box.max.y, z: Math.min(box.max.z, z + tile - 1) },
      });
    }
  }
  return out;
}

/** Horizontal distance from a point to a box (0 if inside its footprint). */
export function distanceToBox(p, box) {
  const dx = Math.max(box.min.x - p.x, 0, p.x - box.max.x);
  const dz = Math.max(box.min.z - p.z, 0, p.z - box.max.z);
  return Math.hypot(dx, dz);
}
