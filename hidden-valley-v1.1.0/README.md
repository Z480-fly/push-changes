# Hidden Valley 1.1.0

An underground world that looks like the surface: hills, trees, a pond and a
painted sky, 64 x 36 x 64 blocks. One item, the **VALLEY REMOTE**, places a
valley in front of you or removes one and puts back what was there.

![VALLEY REMOTE icon, 16x16, shown 16 times bigger](docs/remote_icon_x16.png)
![Pack icon](docs/pack_icon_x4.png)

These are the real texture files from the pack, enlarged. They are not game
screenshots.

## Install on iPhone

1. Save `Hidden_Valley_v1.1.0.mcaddon` to Files and tap it. Minecraft opens and
   imports both packs.
2. World: Edit World, open Behavior Packs (called Add-Ons in newer menus) and
   activate **Hidden Valley**. The resource pack turns on with it.
3. Realm: edit the Realm, open Behavior Packs (or Add-Ons) and activate
   **Hidden Valley**.

No experiments are needed, so it works on a Realm.

**Updating from 1.0.0:** the packs keep the same IDs and only the version went
up, so your placed valleys stay. If the world still lists 1.0.0, remove it and
activate 1.1.0.

## Use it

Get the remote from the creative inventory (Equipment tab). Operators in
survival can type `/hvalley:valleyremote`.

| Where the remote is | How to open it |
| --- | --- |
| Main hand | Tap Use, as before. |
| Off hand | Double-tap **Sneak** (the crouch button). |
| Either hand | Double-tap Sneak works in both. |

To put it in your off hand, open your inventory and drag it into the off-hand
slot. When it lands there, a hint shows: "double-tap Sneak to open it".

Why Sneak? Bedrock only lets you use an off-hand item when the Off-hand Parity
experiment is on, and Realms can't turn experiments on.

Only creative-mode players and operators can use the remote, because it
rewrites a big area.

## Test it in under a minute

1. Open a creative world with the pack on and go underground (y 0 or lower).
2. Put the remote in your off hand and double-tap Sneak. The menu opens.
3. Tap **Place: HIDDEN VALLEY**. Green sparkles outline the area. Tap **Place it**.
4. Double-tap Sneak again > **Remove a valley** > pick it > **Remove**.

## What changed in 1.1.0

- Made for Bedrock 1.26.60 and newer: `min_engine_version` 1.26.60, Script API
  `@minecraft/server` 2.11.0 and `@minecraft/server-ui` 2.3.0 (both stable).
- The remote can go in the off hand (`minecraft:allow_off_hand`), and
  double-tap Sneak opens it from either hand.
- New 16x16 remote icon and a Hidden Valley pack icon. Before, the remote
  borrowed the carrot-on-a-stick picture.
- New lore and menu text say how to use it in each hand.

## How it was tested

On the Bedrock Dedicated Server 1.26.70.3 in `Z480-fly/bedrock-toolkit`:

- The pack loads with 0 errors and 0 warnings in the verbose content log.
- A probe ran the pack's own place and remove code on all 147,456 blocks of the
  area, once in a loaded area and once in an unloaded one. Placed blocks match
  the saved valley, and Remove puts back the saved copy of the area.
- Test Pilot from the bedrock-toolkit passes it with strict rules (off hand
  and Realm-safe).
- Type check against the official 2.11.0 typings, and 6 unit tests.

Not tested: how it looks on a real iPhone, and pressing Sneak on a touch screen.
The server has no screen, and the test bot could not connect.

## Known limits

- Remove puts back every block inside the area. Loose gravel or sand can then
  fall, and water next to the area can flow in, as after any block change.
- The valley is 64 x 36 x 64. Stand at y 0 or lower so its sky stays under the
  ground; the menu warns you when it would break through.

## Files

| Path | What |
| --- | --- |
| `BP/`, `RP/` | The behavior and resource packs. |
| `Hidden_Valley_v1.1.0.mcaddon` | Both packs, ready to import. |
| `tools/build_mcaddon.py` | Checks both packs, then builds the .mcaddon. |
| `tools/draw_remote.py`, `tools/draw_pack_icon.py` | Draw the icons pixel by pixel. |
| `tests/pure.test.mjs` | Unit tests: `node --test hidden-valley-v1.1.0/tests/pure.test.mjs` |
| `tests/bench_probe.js` | Server probe, run with `bench/run_probe.py` in bedrock-toolkit. |
