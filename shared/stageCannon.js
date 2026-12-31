export const CANNON_KEY = 'trap_196_cnnon';

const FORWARD = {
  UP: [1, 0], RIGHT: [0, 1], DOWN: [-1, 0], LEFT: [0, -1],
};

export function isStageCannon(device) {
  return device.role === 'cannon' || device.key === CANNON_KEY;
}

export function cannonDirection(device) {
  const value = device.dir ?? device.raw?.dir;
  if (typeof value === 'number' && Number.isFinite(value) && value !== 0) return value < 0 ? 'LEFT' : 'RIGHT';
  const dir = String(value ?? '').trim().toUpperCase();
  return Object.hasOwn(FORWARD, dir) ? dir : 'DOWN';
}

/** The fixed landing point in stage coordinates, shared by damage and the ground marker. */
export function cannonTarget(device) {
  const raw = device.raw ?? device;
  const [row, col] = device.pos ?? [device.row, device.col];
  const [dr, dc] = FORWARD[cannonDirection(device)];
  const offset = Number(raw.shellOffset ?? 4);
  const radius = Number(raw.splashRadius ?? 1.5);
  const distance = Number.isFinite(offset) ? offset : 4;
  return { r: row + dr * distance, c: col + dc * distance, radius: Number.isFinite(radius) ? Math.max(0, radius) : 1.5 };
}
