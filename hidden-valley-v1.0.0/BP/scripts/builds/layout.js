// Pure placement math for structure builds (no @minecraft imports, unit-tested).
//
// Bedrock structure rotations turn clockwise seen from above
// (north -> east -> south -> west). A rotatable build is turned so its
// front (its north side as saved) faces the builder.

/** Builder's facing -> rotation that turns the panel toward them. */
const ROTATION_FOR_FACING = {
  south: "None", // builder north of it, looking south: panel (north side) faces them
  west: "Rotate90", // builder east of it: panel must face east (north -> east)
  north: "Rotate180", // builder south of it: panel faces south
  east: "Rotate270", // builder west of it: panel faces west
};

export function rotationFor(facingName) {
  return ROTATION_FOR_FACING[facingName];
}

export function rotatedSize(size, rotation) {
  return rotation === "Rotate90" || rotation === "Rotate270" ? { x: size.z, y: size.y, z: size.x } : { ...size };
}

/**
 * Where to put the structure's min corner so it sits `gap` blocks in front of
 * the builder, centred on their line of sight, with its basement below ground.
 * @param {{x:number,y:number,z:number}} feet block position of the builder's feet
 * @param {{x:number,z:number}} forward unit facing vector
 * @param {{x:number,y:number,z:number}} size rotated size
 * @param {number} baseOffsetY schematic min y relative to its ground level (e.g. -5)
 */
export function placementCorner(feet, forward, size, baseOffsetY, gap = 4) {
  const y = feet.y + baseOffsetY;
  let x;
  let z;
  if (forward.x === 0) {
    x = feet.x - Math.floor(size.x / 2);
    z = forward.z > 0 ? feet.z + gap : feet.z - gap - size.z + 1;
  } else {
    z = feet.z - Math.floor(size.z / 2);
    x = forward.x > 0 ? feet.x + gap : feet.x - gap - size.x + 1;
  }
  return { x, y, z };
}

export function boxOf(corner, size) {
  return {
    min: { ...corner },
    max: { x: corner.x + size.x - 1, y: corner.y + size.y - 1, z: corner.z + size.z - 1 },
  };
}

export function inBox(box, p) {
  return (
    p.x >= box.min.x && p.x <= box.max.x &&
    p.y >= box.min.y && p.y <= box.max.y &&
    p.z >= box.min.z && p.z <= box.max.z
  );
}

export function boxesOverlap(a, b) {
  return (
    a.min.x <= b.max.x && a.max.x >= b.min.x &&
    a.min.y <= b.max.y && a.max.y >= b.min.y &&
    a.min.z <= b.max.z && a.max.z >= b.min.z
  );
}
