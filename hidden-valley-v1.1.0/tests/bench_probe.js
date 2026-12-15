// Bench probe for Hidden Valley (not part of the add-on; the .mcaddon does not include it).
// The bedrock-toolkit bench runner copies it into the INSTALLED copy of the behavior pack
// and imports it from scripts/main.js, so it can drive the pack's real code (placeBuild,
// removeValley, remoteHand) with a stand-in player on a server that has no players:
//   python3 bench/run_probe.py --server <unpacked server> --addon <this .mcaddon> \
//     --probe <this file> --fresh-world --properties level-seed=20261215 --wait-for "BENCH DONE"
// It checks every block of the 64x36x64 area after placing and after removing.
import { EquipmentSlot, ItemStack, ItemTypes, system, world } from "@minecraft/server";
import { placeBuild, planBuild } from "./builds/place.js";
import { REMOTE_ID, isRemote, remoteHand, removeValley } from "./remote.js";
import { getCannons } from "./store.js";

const log = (m) => console.warn(`BENCH ${m}`);
let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " | " + detail : ""}`);
};
const sleep = (ticks) => new Promise((r) => system.runTimeout(r, ticks));
const until = async (fn, maxTicks, what) => {
  for (let t = 0; t < maxTicks; t += 5) {
    if (fn()) return true;
    await sleep(5);
  }
  log(`timeout waiting for ${what}`);
  return false;
};

const ow = () => world.getDimension("overworld");
const corners = (box) => [box.min, box.max, { x: box.min.x, y: box.min.y, z: box.max.z }, { x: box.max.x, y: box.min.y, z: box.min.z }];
const isLoaded = (box) => corners(box).every((p) => { try { return ow().getBlock(p) !== undefined; } catch { return false; } });
const permKey = (p) => (p ? p.type.id + JSON.stringify(p.getAllStates()) : "unloaded");
// Block states are interned to small numbers so a full 147,456-block sample stays small.
const names = ["unloaded", "void"];
const ids = new Map([["unloaded", 0], ["void", 1]]);
const intern = (k) => { let i = ids.get(k); if (i === undefined) { i = names.length; names.push(k); ids.set(k, i); } return i; };
const VOID = 1, UNLOADED = 0;

function boxDims(box) { return { sx: box.max.x - box.min.x + 1, sy: box.max.y - box.min.y + 1, sz: box.max.z - box.min.z + 1 }; }
function sampleJob(box, read) {
  return new Promise((resolve) => {
    const { sx, sy, sz } = boxDims(box);
    const out = new Int32Array(sx * sy * sz);
    system.runJob((function* () {
      let i = 0;
      for (let x = 0; x < sx; x++) {
        for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) out[i++] = read(x, y, z);
        yield;
      }
      resolve(out);
    })());
  });
}
/** Every block of a box in the world. */
function sampleWorld(box) {
  return sampleJob(box, (x, y, z) => {
    let b;
    try { b = ow().getBlock({ x: box.min.x + x, y: box.min.y + y, z: box.min.z + z }); } catch { b = undefined; }
    return b ? intern(permKey(b.permutation)) : UNLOADED;
  });
}
/** Every block of a structure laid over the same box (structure void = VOID, skipped in checks). */
function sampleStructure(structure, box) {
  return sampleJob(box, (x, y, z) => {
    const p = structure.getBlockPermutation({ x, y, z });
    return p ? intern(permKey(p)) : VOID;
  });
}
const FALLING = /^minecraft:(gravel|sand|red_sand|suspicious_gravel|suspicious_sand|[a-z_]+_concrete_powder|anvil|pointed_dripstone|scaffolding)\b/;
const LIQUID = /^minecraft:(water|flowing_water|lava|flowing_lava|bubble_column)\b/;
const typeOf = (k) => k.split("{")[0];
/** Differences Minecraft makes on its own once blocks get updates (not the pack's doing). */
function physics(want, got) {
  if (FALLING.test(want) && (got.startsWith("minecraft:air") || LIQUID.test(got))) return "falling block fell";
  if (FALLING.test(got) && (want.startsWith("minecraft:air") || LIQUID.test(want))) return "falling block landed";
  if (LIQUID.test(want) && LIQUID.test(got)) return "liquid update";
  if (want.startsWith("minecraft:air") && LIQUID.test(got) && !/"liquid_depth":0\b/.test(got)) return "liquid flowed in";
  if (LIQUID.test(want) && got.startsWith("minecraft:air")) return "liquid drained";
  if (typeOf(want) === "minecraft:grass_block" && typeOf(got) === "minecraft:dirt") return "grass turned to dirt";
  if (typeOf(want) === typeOf(got) && /"(age|growth|age_bit)"/.test(want)) return "plant grew";
  return undefined;
}
function compare(expected, actual, box) {
  const { sy, sz } = boxDims(box);
  let same = 0, diff = 0, unloaded = 0, skipped = 0;
  const phys = {}, kinds = {};
  const examples = [];
  for (let i = 0; i < expected.length; i++) {
    const e = expected[i], a = actual[i];
    if (e === VOID) { skipped++; continue; }
    if (a === UNLOADED) { unloaded++; continue; }
    if (a === e) { same++; continue; }
    const want = names[e], got = names[a];
    const why = physics(want, got);
    if (why) { phys[why] = (phys[why] ?? 0) + 1; continue; }
    diff++;
    const kind = `${typeOf(want).replace("minecraft:", "")}->${typeOf(got).replace("minecraft:", "")}`;
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    if (examples.length < 3) {
      const x = Math.floor(i / (sy * sz)), y = Math.floor(i / sz) % sy, z = i % sz;
      examples.push(`${x},${y},${z}: want ${want} got ${got}`);
    }
  }
  const physText = Object.entries(phys).map(([k, n]) => `${k}=${n}`).join(" ") || "none";
  const kindText = Object.entries(kinds).map(([k, n]) => `${k}=${n}`).join(" ");
  return { same, diff, unloaded, skipped, examples, physText, kindText };
}
function topTypes(sample, n = 6) {
  const c = new Map();
  for (const i of sample) { const id = typeOf(names[i]); c.set(id, (c.get(id) ?? 0) + 1); }
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k.replace("minecraft:", "")}=${v}`).join(" ");
}

const messages = [];
function fakePlayer(x, z) {
  return {
    dimension: ow(),
    location: { x: x + 0.5, y: 0, z: z + 0.5 },
    getRotation: () => ({ x: 0, y: 0 }), // facing south (+z)
    onScreenDisplay: { setActionBar() {} },
    sendMessage: (m) => { messages.push(m); log(`MSG ${m.replace(/§./g, "")}`); },
  };
}
const report = (m) => { messages.push(m); log(`REPORT ${m.replace(/§./g, "")}`); };

function placeAndWait(player) {
  return new Promise((resolve) => {
    let finished = false;
    placeBuild(player, "valley", report, (info) => { finished = true; resolve(info); });
    system.runTimeout(() => { if (!finished) resolve(undefined); }, 20 * 60);
  });
}
function removeAndWait(player, build) {
  return new Promise((resolve) => {
    const before = messages.length;
    removeValley(player, build);
    const id = system.runInterval(() => {
      if (messages.slice(before).some((m) => m.includes("Removed"))) { system.clearRun(id); resolve(true); }
    }, 5);
    system.runTimeout(() => { system.clearRun(id); resolve(false); }, 20 * 60);
  });
}

async function placementTest(label, x, z, preload) {
  const player = fakePlayer(x, z);
  const plan = planBuild(player, "valley");
  const box = plan.box;
  const area = `bench_${label}`;
  log(`${label}: box ${JSON.stringify(box.min)} -> ${JSON.stringify(box.max)} preload=${preload}`);
  let before;
  if (preload) {
    ow().runCommand(`tickingarea add ${box.min.x} ${box.min.y} ${box.min.z} ${box.max.x} ${box.max.y} ${box.max.z} ${area} true`);
    check(`${label}: area loads`, await until(() => isLoaded(box), 600, "area load"));
    before = await sampleWorld(box);
    log(`${label}: before ${topTypes(before)}`);
  }
  const t0 = Date.now();
  const info = await placeAndWait(player);
  check(`${label}: placeBuild finished`, !!info, `${Date.now() - t0} ms`);
  if (!info) return;
  if (!preload) {
    await sleep(60);
    const r = ow().runCommand(`tickingarea add ${box.min.x} ${box.min.y} ${box.min.z} ${box.max.x} ${box.max.y} ${box.max.z} ${area} true`);
    log(`${label}: bench ticking area added (successCount=${r.successCount})`);
    check(`${label}: area loads for checking`, await until(() => isLoaded(box), 1200, "area load after place"));
  }
  const valley = world.structureManager.get("hvalley:valley");
  const placed = await sampleWorld(box);
  const want = await sampleStructure(valley, box);
  const cmp = compare(want, placed, box);
  check(`${label}: placed blocks match the valley structure`, cmp.diff === 0 && cmp.unloaded === 0 && cmp.same + cmp.skipped > 100000,
    `same=${cmp.same} diff=${cmp.diff} unloaded=${cmp.unloaded} skipped(void)=${cmp.skipped} world-physics: ${cmp.physText} ${cmp.kindText} ${cmp.examples.join("; ")}`);
  log(`${label}: placed ${topTypes(placed)}`);

  const build = getCannons().find((c) => c.box && c.box.min.x === box.min.x && c.box.min.z === box.min.z);
  check(`${label}: build saved in the world (dynamic property)`, !!build && typeof world.getDynamicProperty("hvalley:builds") === "string");
  const undo = build?.undo ? world.structureManager.get(build.undo) : undefined;
  check(`${label}: undo copy saved before placing`, !!undo, build?.undo ?? "no undo id");
  const undoSample = undo ? await sampleStructure(undo, box) : undefined;
  if (before && undoSample) {
    const c2 = compare(before, undoSample, box);
    check(`${label}: undo copy equals the area before`, c2.diff === 0, `same=${c2.same} diff=${c2.diff} world-physics: ${c2.physText} ${c2.kindText} ${c2.examples.join("; ")}`);
  }

  const ok = await removeAndWait(player, build);
  check(`${label}: removeValley finished`, ok);
  await until(() => isLoaded(box), 600, "area load after remove");
  const after = await sampleWorld(box);
  const c3 = compare(undoSample ?? before, after, box);
  check(`${label}: remove puts back the saved copy`, c3.diff === 0 && c3.unloaded === 0 && c3.same > 100000,
    `same=${c3.same} diff=${c3.diff} unloaded=${c3.unloaded} world-physics: ${c3.physText} ${c3.kindText} ${c3.examples.join("; ")}`);
  if (before) {
    const c4 = compare(before, after, box);
    log(`${label}: before vs after remove: same=${c4.same} diff=${c4.diff} world-physics: ${c4.physText} ${c4.kindText}`);
  }
  check(`${label}: build forgotten after remove`, !getCannons().some((c) => c.id === build?.id));
  check(`${label}: undo copy deleted after remove`, !world.structureManager.get(build.undo));
  try { ow().runCommand(`tickingarea remove ${area}`); } catch {}
}

async function run() {
  // 1. The item.
  check("item type hvalley:remote registered", !!ItemTypes.get(REMOTE_ID));
  const stack = new ItemStack(REMOTE_ID, 1);
  check("ItemStack is a VALLEY REMOTE", isRemote(stack));
  check("max stack size is 1", stack.maxAmount === 1, `maxAmount=${stack.maxAmount}`);

  // 2. Off-hand detection with a stand-in equippable component.
  const holder = (off, main) => ({ getComponent: () => ({ getEquipment: (s) => (s === EquipmentSlot.Offhand ? off : s === EquipmentSlot.Mainhand ? main : undefined) }) });
  check("remoteHand: off hand", remoteHand(holder(stack, undefined)) === "off");
  check("remoteHand: main hand", remoteHand(holder(undefined, stack)) === "main");
  check("remoteHand: neither hand", remoteHand(holder(undefined, new ItemStack("minecraft:stick", 1))) === undefined);
  check("remoteHand: broken player does not throw", remoteHand({ getComponent() { throw new Error("gone"); } }) === undefined);

  // 3. The structure file.
  const s = world.structureManager.get("hvalley:valley");
  check("structure hvalley:valley loads", !!s && s.size.x === 64 && s.size.y === 36 && s.size.z === 64, s ? JSON.stringify(s.size) : "missing");

  // 4. The custom command exists (run from the server it must refuse: not a player).
  try {
    const r = ow().runCommand("hvalley:valleyremote");
    check("custom command /hvalley:valleyremote registered", true, `successCount=${r.successCount}`);
  } catch (e) {
    const msg = String(e?.message ?? e);
    check("custom command /hvalley:valleyremote registered", /player/i.test(msg) && !/unknown|syntax/i.test(msg), msg);
  }

  // 5. Place and remove a valley: once in a loaded area, once in an unloaded one
  //    (that path uses the pack's own ticking area).
  await placementTest("loaded", 2000, 2000, true);
  await placementTest("unloaded", 6000, 6000, false);

  log(`DONE failures=${failures}`);
}

world.afterEvents.worldLoad.subscribe(() => {
  system.runTimeout(() => {
    run().catch((e) => { failures++; log(`FAIL probe crashed | ${e} ${e?.stack ?? ""}`); log(`DONE failures=${failures}`); });
  }, 40);
});
