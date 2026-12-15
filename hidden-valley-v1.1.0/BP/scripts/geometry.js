// Pure helpers shared by the placement code (no @minecraft imports).

/** Snap a Bedrock yaw (0 = south/+z, 90 = west/-x) to a unit forward vector on x/z. */
export function forwardFromYaw(yaw) {
  const quadrant = ((Math.round(yaw / 90) % 4) + 4) % 4;
  return [
    { x: 0, z: 1 }, // south
    { x: -1, z: 0 }, // west
    { x: 0, z: -1 }, // north
    { x: 1, z: 0 }, // east
  ][quadrant];
}

/** Player's right-hand side when facing `f`. */
export function rightOf(f) {
  return { x: -f.z, z: f.x };
}

export function cardinalName(d) {
  if (d.x === 1) return "east";
  if (d.x === -1) return "west";
  if (d.z === 1) return "south";
  return "north";
}

export function formatCoords(v) {
  return `${Math.floor(v.x)} ${Math.floor(v.y)} ${Math.floor(v.z)}`;
}
