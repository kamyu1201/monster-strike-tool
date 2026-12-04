// The cooldown badges sit at the top-left of the four portraits.
// Match the red annulus and its light rim without reading the number.
// A spiked SS-ready badge instead has a gold rim and yellow OK lettering.
const BADGE_LEFT = 38;
const BADGE_SPACING = 133;
const BADGE_COUNT = 4;
const ALIGNED_SPREAD = 5;
const RAISED_GAP = 8;
// Overlapping counters can pull the white-rim match several pixels down.
// Allow that spread when mixing styles, but insist on a clearer lead.
const MIXED_SPREAD = 9;
const MIXED_RAISED_GAP = 10;

const SCAN_WIDTH = 709;
// Points inside the O and along the K, measured relative to a 22px ring.
// A ring alone can be confused with gold portrait trim or a small turn counter.
const OK_STROKES = [
  [-12, -9], [-8, -9], [-16, 0], [-4, 0], [-12, 9], [-8, 9],
  [3, -7], [3, 7], [7, 0], [11, -8], [12, 7],
] as const;
const rings = [21, 22, 23].map((radius) => ({
  samples: Array.from({ length: 32 }, (_, i) => {
    const angle = i * Math.PI / 16;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const offset = (scale: number) =>
      Math.round(radius * scale * sin) * SCAN_WIDTH + Math.round(radius * scale * cos);
    return {
      red: offset(0.78),
      rim: [0.94, 1, 1.07].map(offset),
      // A smaller cooldown badge can overlap the upper-right part of an OK badge.
      weight: sin > 0.05 ? 2 : 1,
    };
  }),
  glyph: [OK_STROKES.slice(0, 6), OK_STROKES.slice(6)].map((points) =>
    points.map(([x, y]) =>
      Math.round(y * radius / 22) * SCAN_WIDTH + Math.round(x * radius / 22))),
  hole: -Math.round(10 * radius / 22),
}));

export function detectTurnBadge({ width, height, data }: ImageData): number | null {
  if (width !== SCAN_WIDTH || height < 125) return null;
  const scanTop = 96;
  const scanBottom = Math.min(226, height - 25);
  const red = new Uint8Array(width * height);
  const light = new Uint8Array(width * height);
  const gold = new Uint8Array(width * height);
  const cyan = new Uint8Array(width * height);
  for (let y = scanTop - 25; y < scanBottom + 25; y++) {
    for (let x = BADGE_LEFT - 29; x < BADGE_LEFT + BADGE_SPACING * (BADGE_COUNT - 1) + 32; x++) {
      const p = width * y + x;
      const i = p * 4;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      red[p] = Number(r >= 105 && r - g >= 48 && r - b >= 34 && g < 119);
      light[p] = Number(r >= 165 && g >= 153 && b >= 145 && r - b < 65 && g - b < 55);
      gold[p] = Number(r >= 190 && g >= 170 && r - b >= 75 && g - b >= 65);
      cyan[p] = Number(r <= 160 && g >= 135 && b >= 130 && g - r >= 28 && b - r >= 24);
    }
  }
  const nearGold = (p: number) =>
    gold[p] || gold[p - 1] || gold[p + 1] || gold[p - width] || gold[p + width];
  const badges = Array.from({ length: BADGE_COUNT }, (_, slot) => {
    let best = { slot, y: -1, score: 0, isGold: false };
    let bestGold = best;
    const nominal = BADGE_LEFT + BADGE_SPACING * slot;
    for (let y = scanTop; y < scanBottom; y++) {
      for (let x = nominal - 4; x <= nominal + 4; x++) {
        const center = y * width + x;
        for (const { samples, glyph, hole } of rings) {
          let redScore = 0;
          let rimScore = 0;
          let goldRimScore = 0;
          for (const { red: inner, rim, weight } of samples) {
            redScore += weight * red[center + inner];
            if (light[center + rim[0]] || light[center + rim[1]] || light[center + rim[2]]) rimScore += weight;
            if (gold[center + rim[0]] || gold[center + rim[1]] || gold[center + rim[2]]) goldRimScore += weight;
          }
          if (redScore >= 30 && rimScore >= 33) {
            const score = redScore + rimScore;
            if (score > best.score) best = { slot, y, score, isGold: false };
          }
          if (redScore >= 27 && goldRimScore >= 32 && red[center + hole] &&
              !gold[center + hole]) {
            const [first, second] = glyph.map((points) =>
              points.reduce((sum, p) => sum + Number(nearGold(center + p)), 0));
            if (first >= 5 && second >= 4) {
              const score = redScore + goldRimScore + 3 * (first + second);
              if (score > bestGold.score) bestGold = { slot, y, score, isGold: true };
            }
          }
        }
      }
    }
    return best.y >= 0 ? best : bestGold;
  });
  const found = badges.filter(({ y }) => y >= 0).sort((a, b) => a.y - b.y);
  const hasMixedStyles = (group: typeof found) =>
    group.some((badge) => badge.isGold) && group.some((badge) => !badge.isGold);
  const aligned = (group: typeof found) => group[group.length - 1].y - group[0].y <=
    (hasMixedStyles(group) ? MIXED_SPREAD : ALIGNED_SPREAD);
  if (found.length === BADGE_COUNT) {
    const [highest, ...others] = found;
    const gap = hasMixedStyles(found) ? MIXED_RAISED_GAP : RAISED_GAP;
    return others[0].y - highest.y >= gap && aligned(others) ? highest.slot : null;
  }
  if (found.length !== BADGE_COUNT - 1 || !aligned(found)) return null;

  // A missing circle can also be glare or an alternate OK style. Require
  // the turquoise GO badge and red lettering before using the missing slot.
  const missing = badges.find(({ y }) => y < 0);
  if (!missing) return null;
  const { slot } = missing;
  const x = BADGE_LEFT + BADGE_SPACING * slot;
  const y = found[1].y - 11;
  if (y - 23 < scanTop - 25) return null;
  let cyanCount = 0;
  let redCount = 0;
  for (let by = y - 23; by < y + 21; by++) {
    for (let bx = x - 25; bx < x + 32; bx++) {
      cyanCount += cyan[by * width + bx];
      redCount += red[by * width + bx];
    }
  }
  return cyanCount >= 520 && redCount >= 325 ? slot : null;
}
