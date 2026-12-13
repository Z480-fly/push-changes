// HIDDEN VALLEY: one item, the VALLEY REMOTE. Tap it to place or remove a valley.
import { CommandPermissionLevel, CustomCommandStatus, Player, system, world } from "@minecraft/server";
import { giveRemote, isRemote, openRemote } from "./remote.js";

world.afterEvents.itemUse.subscribe(({ itemStack, source }) => {
  if (isRemote(itemStack)) openRemote(source).catch((e) => console.warn("[hvalley] remote: " + e));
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
