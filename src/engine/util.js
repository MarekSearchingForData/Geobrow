// Small shared helpers. Everything in src/engine is DOM-free and deterministic for a given seed.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// mulberry32: state is one integer, kept on the world so saves resume the same stream.
export function rand(world) {
  let t = (world.rng += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const chance = (world, p) => rand(world) < p;
export const randRange = (world, lo, hi) => lo + (hi - lo) * rand(world);
// Approximately normal, mean 0, sd 1.
export const randNorm = (world) => (rand(world) + rand(world) + rand(world) + rand(world) - 2) * 1.73;
export const pick = (world, arr) => arr[Math.floor(rand(world) * arr.length)];

export function weightedPick(world, items, weightOf) {
  let total = 0;
  for (const it of items) total += Math.max(0, weightOf(it));
  if (total <= 0) return null;
  let r = rand(world) * total;
  for (const it of items) {
    r -= Math.max(0, weightOf(it));
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

export function haversineKm([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export const dateLabel = (d) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.m - 1]} ${d.y}`;

export function fmtMoney(usd) {
  const a = Math.abs(usd);
  if (a >= 1e12) return `$${(usd / 1e12).toFixed(a >= 1e13 ? 1 : 2)}tn`;
  if (a >= 1e9) return `$${(usd / 1e9).toFixed(a >= 1e11 ? 0 : 1)}bn`;
  if (a >= 1e6) return `$${(usd / 1e6).toFixed(0)}m`;
  if (a >= 1e3) return `$${(usd / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `$${Math.round(usd)}`;
}
