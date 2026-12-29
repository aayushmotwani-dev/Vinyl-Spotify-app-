// The turntable in numbers. One unit is 10 cm, seen from above with x to the right and y away from you.
// The Blender models use the same positions, so the needle lands on the right groove.

export const SPINDLE = { x: -0.55, y: 0 };
export const PIVOT = { x: 1.2, y: 1.249 };
export const PIVOT_HEIGHT = 0.46;
/** Pivot to needle, 230 mm */
export const ARM = 2.3;
export const RECORD = { height: 0.208, radius: 1.5, first: 1.45, last: 0.62 };

const DEG = 180 / Math.PI;
const REACH = Math.hypot(SPINDLE.x - PIVOT.x, SPINDLE.y - PIVOT.y);
const TO_SPINDLE = Math.atan2(SPINDLE.y - PIVOT.y, SPINDLE.x - PIVOT.x) * DEG + 360;

/** Turn of the arm in degrees that puts the needle at this distance from the spindle. The model points straight to the front at 0. */
export function armAngle(radius: number) {
  const between = Math.acos((REACH ** 2 + ARM ** 2 - radius ** 2) / (2 * REACH * ARM)) * DEG;
  return TO_SPINDLE + between - 270;
}

/** Where the arm is parked, beside the record */
export const PARKED = -4.5;
export const START = armAngle(RECORD.first);
export const END = armAngle(RECORD.last);

/** 0 is the first groove, 1 the last one. The needle moves evenly across the record. */
export function angleAt(progress: number) {
  const p = Math.min(1, Math.max(0, progress));
  return armAngle(RECORD.first + (RECORD.last - RECORD.first) * p);
}

/** The opposite of angleAt. Null means the needle is beside the record. */
export function progressAt(angle: number): number | null {
  const between = ((angle + 270 - TO_SPINDLE) * Math.PI) / 180;
  const radius = Math.sqrt(REACH ** 2 + ARM ** 2 - 2 * REACH * ARM * Math.cos(between));
  if (radius > RECORD.radius + 0.04) return null;
  return Math.min(1, Math.max(0, (RECORD.first - radius) / (RECORD.first - RECORD.last)));
}

/** Direction from the pivot to a point on the table, as a turn of the arm */
export function angleTo(x: number, y: number) {
  const a = Math.atan2(y - PIVOT.y, x - PIVOT.x) * DEG;
  return ((((a + 90 + 180) % 360) + 360) % 360) - 180;
}

/** 33 1/3 turns a minute */
export const DEG_PER_MS = 0.2;
