// Pure helper for the off-hand gesture (no @minecraft imports, unit-tested).
//
// Bedrock only lets you "use" an off-hand item with the Off-hand Parity
// experiment, and Realms can't turn experiments on. So the remote opens when
// the player double-taps Sneak (the crouch button). On touch screens every tap of the Sneak
// button is one short press, so a double tap is two presses close together.

/** Ticks allowed between the two taps (20 ticks = 1 second). */
export const DOUBLE_TAP_TICKS = 12;

/**
 * Make a tracker that answers "was this press the second tap of a double tap?"
 * @param {number} windowTicks most ticks allowed between the two presses
 */
export function createDoubleTap(windowTicks = DOUBLE_TAP_TICKS) {
  /** @type {Map<string, number>} */
  const last = new Map();
  /**
   * @param {string} key one key per player
   * @param {number} tick the current game tick
   * @returns {boolean} true on the second press of a double tap
   */
  const press = (key, tick) => {
    const prev = last.get(key);
    const gap = prev === undefined ? -1 : tick - prev;
    if (gap >= 1 && gap <= windowTicks) {
      last.delete(key); // a third quick tap starts a new double tap
      return true;
    }
    last.set(key, tick);
    return false;
  };
  /** Forget a player (when they leave). */
  press.forget = (/** @type {string} */ key) => {
    last.delete(key);
  };
  /** How many players are being tracked (for tests). */
  press.size = () => last.size;
  return press;
}
