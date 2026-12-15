// The VALLEY REMOTE: tap to place a Hidden Valley (with an outline preview first)
// or remove one (which puts back exactly what was there).
// It works in either hand: tap Use in the main hand, or double-tap Crouch (see main.js).
import { CommandPermissionLevel, EquipmentSlot, GameMode, ItemStack } from "@minecraft/server";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { clearBox, placeBuild, planBuild, restoreBuild, roofCover, showOutline } from "./builds/place.js";
import { distanceToBox } from "./builds/tiles.js";
import { getCannons, setCannons } from "./store.js";

export const PREFIX = "§2[§aVALLEY§2]§r ";
const AREA = "64 x 36 x 64, starting 2 blocks in front of you (6 below your feet)";
const say = (player) => (msg) => player.sendMessage(PREFIX + msg);

export const REMOTE_ID = "hvalley:remote";
const HOW_TO = "Tap Use with it, or hold it in your off hand and double-tap Crouch.";

export function isRemote(item) {
  return item?.typeId === REMOTE_ID;
}

/**
 * Which hand holds a VALLEY REMOTE: "off", "main", or undefined.
 * @param {import("@minecraft/server").Player} player
 */
export function remoteHand(player) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return undefined;
    if (isRemote(eq.getEquipment(EquipmentSlot.Offhand))) return "off";
    if (isRemote(eq.getEquipment(EquipmentSlot.Mainhand))) return "main";
  } catch {
    // player left or isn't loaded yet
  }
  return undefined;
}

export function giveRemote(player) {
  const item = new ItemStack(REMOTE_ID, 1);
  item.setLore(["§7Place or remove a Hidden Valley", "§7Main hand: tap Use", "§7Off hand: double-tap Crouch"]);
  const inv = player.getComponent("minecraft:inventory")?.container;
  const left = inv ? inv.addItem(item) : item;
  if (left) player.dimension.spawnItem(left, player.location);
  say(player)(`§aVALLEY REMOTE§r issued. §7${HOW_TO}`);
}

/** Creative-mode players and operators only (it rewrites a big area). */
function allowed(player) {
  try {
    if (player.getGameMode() === GameMode.Creative) return true;
  } catch {
    // fall through
  }
  try {
    return player.commandPermissionLevel >= CommandPermissionLevel.GameDirectors;
  } catch {
    return false;
  }
}

function valleysNear(player) {
  return getCannons()
    .filter((c) => c.dim === player.dimension.id && c.box)
    .map((c) => ({ build: c, distance: Math.round(distanceToBox(player.location, c.box)) }))
    .sort((a, b) => a.distance - b.distance);
}

export async function openRemote(player) {
  if (!allowed(player)) {
    say(player)("§cOnly creative-mode players or operators can use the VALLEY REMOTE.");
    return;
  }
  const near = valleysNear(player);
  const form = new ActionFormData()
    .title("VALLEY REMOTE")
    .body(
      (near.length ? `Nearest valley: ${near[0].distance} blocks away.` : "No valleys nearby.") +
        `\n\n§7Works in either hand. ${HOW_TO}§r`
    );
  const actions = [];
  form.button(`Place: HIDDEN VALLEY\n§8${AREA}`);
  actions.push(() => previewPlace(player));
  form.button(`§cRemove a valley\n§8puts back what was there`);
  actions.push(() => removeMenu(player));
  const r = await form.show(player);
  if (r.canceled || r.selection === undefined) return;
  await actions[r.selection]();
}

/** Show the outline of where it would go, warn about the surface, then ask. */
async function previewPlace(player) {
  const plan = planBuild(player, "valley");
  const stop = showOutline(player.dimension, plan.box, 60);
  const cover = roofCover(player.dimension, plan.box);
  const roof =
    cover === undefined
      ? ""
      : cover <= 0
        ? `§cWARNING: its sky would break through the surface above you (by ${1 - cover} blocks). Go deeper first.§r\n\n`
        : cover < 4
          ? `§eOnly ${cover} blocks of ground would be left above its sky.§r\n\n`
          : `§7${cover} blocks of ground stay above it.§r\n\n`;
  const r = await new MessageFormData()
    .title("Place HIDDEN VALLEY?")
    .body(
      `The §agreen sparkles§r outline exactly what gets replaced: §e${AREA}§r. Everything behind you is untouched.\n\n` +
        roof +
        "Before it builds, the pack saves a copy of the area. §aRemove a valley§r puts it all back.\n\n" +
        "Close this to look around the outline first, then use the remote again."
    )
    .button1("§cCancel")
    .button2("§aPlace it")
    .show(player);
  // On cancel the outline stays up for a minute so they can walk around it.
  if (r.canceled || r.selection !== 1) return;
  stop();
  try {
    placeBuild(player, "valley", say(player), () =>
      say(player)(
        "§aHIDDEN VALLEY is ready.§r Mine the block in front of you to reach the tunnel. " +
          "§7Don't like it? Remote > Remove a valley puts back exactly what was there."
      )
    );
  } catch (e) {
    say(player)(`§cFailed: ${e}`);
  }
}

async function removeMenu(player) {
  const near = valleysNear(player).filter((n) => n.distance <= 256);
  if (!near.length) {
    say(player)("§cNo valleys within 256 blocks.");
    return;
  }
  const form = new ActionFormData().title("Remove a valley").body("Pick one. What was there before comes back.");
  for (const n of near) form.button(`HIDDEN VALLEY\n§8${n.distance} blocks away`);
  const r = await form.show(player);
  if (r.canceled || r.selection === undefined) return;
  const target = near[r.selection];
  const ok = await new MessageFormData()
    .title("Remove HIDDEN VALLEY?")
    .body(`The valley ${target.distance} blocks away goes, and the ground that was there before comes back. Anything you built inside it goes too.`)
    .button1("§aKeep it")
    .button2("§cRemove")
    .show(player);
  if (ok.canceled || ok.selection !== 1) return;
  removeValley(player, target.build);
}

export function removeValley(player, build) {
  setCannons(getCannons().filter((c) => c.id !== build.id));
  say(player)("Removing HIDDEN VALLEY...");
  if (build.undo && restoreBuild(player.dimension, build, () => say(player)("Removed. Everything that was there before is back."))) return;
  clearBox(player.dimension, build.box, () => say(player)("Removed."));
}
