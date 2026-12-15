import { BlockVolume, StructureRotation, StructureSaveMode, system, world } from "@minecraft/server";
import { cardinalName, forwardFromYaw } from "../geometry.js";
import { boxesOverlap, boxOf, placementCorner, rotatedSize, rotationFor } from "./layout.js";
import { getCannons, setCannons } from "../store.js";
import { BUILDS } from "./catalog.js";
import { splitBox, tileBoxes } from "./tiles.js";

const AREA = "hvalley_build";
const LOAD_TIMEOUT_TICKS = 20 * 20;

function loaded(dimension, box) {
  try {
    return [box.min, box.max, { x: box.min.x, y: box.min.y, z: box.max.z }, { x: box.max.x, y: box.min.y, z: box.min.z }]
      .every((p) => dimension.getBlock(p) !== undefined);
  } catch {
    return false;
  }
}

/**
 * Generator: make `box` loaded with a temporary ticking area, run `fn`, clean up.
 * Yields while waiting so it can run inside system.runJob. `fn` may itself be
 * a generator function, to spread heavy work over several ticks.
 */
function* withLoaded(dimension, box, fn) {
  const already = loaded(dimension, box);
  if (!already) {
    try {
      dimension.runCommand(`tickingarea remove ${AREA}`);
    } catch {
      // none yet
    }
    dimension.runCommand(
      `tickingarea add ${box.min.x} ${box.min.y} ${box.min.z} ${box.max.x} ${box.max.y} ${box.max.z} ${AREA} true`
    );
    const start = system.currentTick;
    while (!loaded(dimension, box)) {
      if (system.currentTick - start > LOAD_TIMEOUT_TICKS) {
        try {
          dimension.runCommand(`tickingarea remove ${AREA}`);
        } catch {
          // ignore
        }
        throw new Error(`area at ${box.min.x} ${box.min.z} did not load`);
      }
      yield;
    }
  }
  try {
    const r = fn();
    if (r && typeof r.next === "function") yield* r;
  } finally {
    if (!already) {
      try {
        dimension.runCommand(`tickingarea remove ${AREA}`);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Re-spawn a tiled build's animals and armor stands inside one placed tile.
 * Only used for unrotated builds (tiled builds are never rotated).
 * @returns {number} how many were spawned
 */
function spawnMobs(dimension, build, corner, tileBox) {
  let n = 0;
  for (const m of build.mobs ?? []) {
    const loc = { x: corner.x + m.x, y: corner.y + m.y, z: corner.z + m.z };
    if (loc.x < tileBox.min.x || loc.x >= tileBox.max.x + 1 || loc.z < tileBox.min.z || loc.z >= tileBox.max.z + 1) continue;
    try {
      const e = dimension.spawnEntity(/** @type {any} */ (m.type), loc);
      e.setRotation({ x: 0, y: m.yaw });
      if (m.color !== undefined) {
        const c = e.getComponent("minecraft:color");
        if (c) c.value = m.color;
      }
      n++;
    } catch {
      // a mob that can't spawn here is not worth failing the build over
    }
  }
  return n;
}

/**
 * Where a build would go if placed now: in front of the player, turned to face
 * them when it's rotatable. Used for the preview outline and for placing.
 * @param {import("@minecraft/server").Player} player
 * @param {string} key BUILDS key
 */
export function planBuild(player, key) {
  const build = BUILDS[key];
  const forward = forwardFromYaw(player.getRotation().y);
  // Tiled builds stay unrotated so tiles keep lining up with each other.
  const rotation = build.rotatable ? rotationFor(cardinalName(forward)) : "None";
  const size = rotatedSize(build.size, rotation);
  const feet = { x: Math.floor(player.location.x), y: Math.floor(player.location.y), z: Math.floor(player.location.z) };
  const corner = placementCorner(feet, forward, size, build.baseY ?? 0, build.gap ?? 4);
  return { build, rotation, size, corner, box: boxOf(corner, size) };
}

/**
 * Outline a box with particles until the returned function is called
 * (or after `seconds`), so the player can see exactly what would be replaced.
 * @param {import("@minecraft/server").Dimension} dimension
 */
export function showOutline(dimension, box, seconds = 30) {
  const a = box.min;
  const b = { x: box.max.x + 1, y: box.max.y + 1, z: box.max.z + 1 };
  const corners = [];
  for (const x of [a.x, b.x]) for (const y of [a.y, b.y]) for (const z of [a.z, b.z]) corners.push({ x, y, z });
  const edges = [];
  for (let i = 0; i < 8; i++)
    for (let j = i + 1; j < 8; j++) {
      const p = corners[i];
      const q = corners[j];
      const diff = (p.x !== q.x ? 1 : 0) + (p.y !== q.y ? 1 : 0) + (p.z !== q.z ? 1 : 0);
      if (diff === 1) edges.push([p, q]);
    }
  let n = 0;
  const run = system.runInterval(() => {
    for (const [p, q] of edges) {
      const len = Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y), Math.abs(q.z - p.z));
      for (let k = 0; k <= len; k += 2) {
        const t = k / len;
        try {
          dimension.spawnParticle("minecraft:villager_happy", { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
        } catch {
          // unloaded part of the outline
        }
      }
    }
    if (++n >= seconds * 2) system.clearRun(run);
  }, 10);
  return () => system.clearRun(run);
}

/**
 * How many blocks of ground would be left above the build, at its lowest
 * point (undefined if the area isn't loaded). Negative or zero means the
 * build would break through to the surface.
 * @param {import("@minecraft/server").Dimension} dimension
 */
export function roofCover(dimension, box) {
  let least;
  // Every 8 blocks across the box, plus its far edges.
  const grid = (lo, hi) => {
    const v = [];
    for (let k = lo; k < hi; k += 8) v.push(k);
    return [...v, hi];
  };
  const xs = grid(box.min.x, box.max.x);
  const zs = grid(box.min.z, box.max.z);
  for (const x of xs)
    for (const z of zs) {
      let top;
      try {
        top = dimension.getTopmostBlock({ x, z });
      } catch {
        top = undefined;
      }
      if (!top) continue;
      const cover = top.location.y - box.max.y;
      if (!Number.isFinite(cover)) continue;
      if (least === undefined || cover < least) least = cover;
    }
  return least;
}

/** Structure id for a build's undo copy (lowercase, no minus signs). */
function undoId(corner, dimension) {
  const n = (v) => (v < 0 ? `m${-v}` : `${v}`);
  return `hvalley:undo_${dimension.id.replace("minecraft:", "")}_${n(corner.x)}_${n(corner.y)}_${n(corner.z)}`;
}

/**
 * Place a catalogued structure build in front of the player.
 * @param {import("@minecraft/server").Player} player
 * @param {string} key BUILDS key
 * @param {(msg: string) => void} report
 */
export function placeBuild(player, key, report, onDone) {
  const dimension = player.dimension;
  const { build, rotation, size, corner, box } = planBuild(player, key);

  const { min, max } = dimension.heightRange;
  if (box.min.y < min || box.max.y >= max) {
    report(`§cNot enough height here: needs y ${box.min.y} to ${box.max.y}.`);
    return;
  }
  const clash = getCannons().find((c) => c.dim === dimension.id && c.box && boxesOverlap(c.box, box));
  if (clash) {
    report("§cThat would overlap an existing build. Remove it with the VALLEY REMOTE first.");
    return;
  }

  const tiles = build.tiles.length === 1 ? [{ id: build.tiles[0].id, min: box.min, max: box.max }] : tileBoxes(build, corner);
  report(`Placing ${build.name} (${size.x}×${size.y}×${size.z}, ${tiles.length} part${tiles.length > 1 ? "s" : ""})...`);
  // Reserve the area now, so a second command during placement can't overlap it.
  // (It stays registered even if placement stops, so Remove can clean up.)
  const id = `${key}:${dimension.id}@${corner.x},${corner.y},${corner.z}`;
  const undo = build.undo ? undoId(corner, dimension) : undefined;
  setCannons([...getCannons(), { id, kind: key, dim: dimension.id, box, beacon: box.max, ...(undo ? { undo } : {}) }]);

  system.runJob(
    (function* () {
      let done = 0;
      let spawned = 0;
      try {
        for (const t of tiles) {
          yield* withLoaded(dimension, t, () => {
            if (undo) {
              // Save everything that's there first, so the build can be undone exactly.
              try {
                world.structureManager.delete(undo);
              } catch {
                // no old copy
              }
              world.structureManager.createFromWorld(undo, dimension, box.min, box.max, {
                includeEntities: false,
                saveMode: StructureSaveMode.World,
              });
            }
            world.structureManager.place(t.id, dimension, t.min, { rotation: /** @type {StructureRotation} */ (rotation) });
            spawned += spawnMobs(dimension, build, corner, t);
          });
          done++;
          if (tiles.length > 1) player.onScreenDisplay.setActionBar(`${build.name}: ${done}/${tiles.length}`);
          yield;
        }
      } catch (e) {
        if (undo && done === 0) {
          // Nothing was changed: forget the reservation instead of leaving a phantom build.
          setCannons(getCannons().filter((c) => c.id !== id));
          report(`§cNot placed (couldn't save a backup of the area first): ${e}. Nothing was changed.`);
          return;
        }
        report(`§cStopped after ${done}/${tiles.length} parts: ${e}. Use the VALLEY REMOTE > Remove to clean up.`);
      }
      if (done === tiles.length) {
        report(`${build.name} placed${spawned ? ` with ${spawned} mobs` : ""}. §7(${build.credit})`);
        onDone?.({ box, corner, dimension });
      }
    })()
  );
}

/**
 * Clear a box to air, loading each 64x64 column first. Runs as a job.
 * @param {import("@minecraft/server").Dimension} dimension
 */
export function clearBox(dimension, box, onDone) {
  system.runJob(
    (function* () {
      for (const part of splitBox(box)) {
        yield* withLoaded(dimension, part, function* () {
          const area = (part.max.x - part.min.x + 1) * (part.max.z - part.min.z + 1);
          const layers = Math.max(1, Math.floor(32768 / area));
          for (let y = part.min.y; y <= part.max.y; y += layers) {
            dimension.fillBlocks(
              new BlockVolume({ ...part.min, y }, { ...part.max, y: Math.min(part.max.y, y + layers - 1) }),
              "minecraft:air"
            );
            yield; // one 32k-block fill per slice keeps the game responsive
          }
        });
        yield;
      }
      onDone();
    })()
  );
}

/**
 * Undo a build: put back the copy of the area saved before it was placed.
 * @param {import("@minecraft/server").Dimension} dimension
 * @returns {boolean} false if there's no saved copy (the caller then clears to air)
 */
export function restoreBuild(dimension, build, onDone) {
  let saved;
  try {
    saved = world.structureManager.get(build.undo);
  } catch {
    saved = undefined;
  }
  if (!saved) return false;
  system.runJob(
    (function* () {
      yield* withLoaded(dimension, build.box, () => {
        world.structureManager.place(build.undo, dimension, build.box.min);
      });
      try {
        world.structureManager.delete(build.undo);
      } catch {
        // already gone
      }
      onDone();
    })()
  );
  return true;
}
