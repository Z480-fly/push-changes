import { world } from "@minecraft/server";

// Every placed valley, saved in the world file so Remove still works after a restart.
const KEY = "hvalley:builds";
let cache;

/** @typedef {{x:number,y:number,z:number}} Vec */
/** @returns {{id:string, kind?:string, dim:string, box?:{min:Vec,max:Vec}, beacon?:Vec, undo?:string}[]} */
export function getCannons() {
  if (!cache) {
    try {
      const raw = world.getDynamicProperty(KEY);
      cache = typeof raw === "string" ? JSON.parse(raw) : [];
    } catch {
      cache = [];
    }
  }
  return cache;
}

export function setCannons(list) {
  cache = list;
  world.setDynamicProperty(KEY, JSON.stringify(list));
}
