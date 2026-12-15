// HIDDEN VALLEY: one item, the VALLEY REMOTE. Use it to place or remove a valley.
// Main hand: tap Use. Either hand (this is how the off hand works): double-tap Crouch.
import {
  ButtonState,
  CommandPermissionLevel,
  CustomCommandStatus,
  InputButton,
  Player,
  system,
  world,
} from "@minecraft/server";
import { createDoubleTap } from "./input.js";
import { giveRemote, isRemote, openRemote, remoteHand } from "./remote.js";

const open = (player) => openRemote(player).catch((e) => console.warn("[hvalley] remote: " + e));

// Main hand: tap Use.
world.afterEvents.itemUse.subscribe(({ itemStack, source }) => {
  if (isRemote(itemStack)) open(source);
});

// Either hand: double-tap Crouch. Bedrock can't "use" an off-hand item unless the
// Off-hand Parity experiment is on, and Realms can't turn experiments on.
const doubleTap = createDoubleTap();
world.afterEvents.playerButtonInput.subscribe(
  ({ player }) => {
    if (doubleTap(player.id, system.currentTick) && remoteHand(player)) open(player);
  },
  { buttons: [InputButton.Sneak], state: ButtonState.Pressed }
);

// One action-bar hint when the remote goes into someone's off hand (checked once a second).
const inOffHand = new Set();
system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    if (remoteHand(player) !== "off") {
      inOffHand.delete(player.id);
      continue;
    }
    if (inOffHand.has(player.id)) continue;
    inOffHand.add(player.id);
    try {
      player.onScreenDisplay.setActionBar("§aVALLEY REMOTE§r in your off hand: §edouble-tap Crouch§r to open it");
    } catch {
      // not ready for UI yet; the hint is only a nicety
    }
  }
}, 20);

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  doubleTap.forget(playerId);
  inOffHand.delete(playerId);
});

// /hvalley:valleyremote, for survival players who are operators (creative players find it in the inventory).
system.beforeEvents.startup.subscribe(({ customCommandRegistry: reg }) => {
  reg.registerCommand(
    { name: "hvalley:valleyremote", description: "Get the VALLEY REMOTE (place or remove a Hidden Valley).", permissionLevel: CommandPermissionLevel.GameDirectors, cheatsRequired: false },
    (origin) => {
      const p = origin.sourceEntity ?? origin.initiator;
      if (!(p instanceof Player)) return { status: CustomCommandStatus.Failure, message: "Run this as a player." };
      system.run(() => giveRemote(p));
      return { status: CustomCommandStatus.Success };
    }
  );
});
