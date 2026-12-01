// The cooldown badges sit at the top-left of the four portraits.
// Match the red annulus and its light rim, not the digits inside it.
const BADGE_LEFT = 38;
const BADGE_SPACING = 133;
const BADGE_COUNT = 4;
const ALIGNED_SPREAD = 5;
const RAISED_GAP = 8;

const SCAN_WIDTH = 709;
const rings = [21, 22, 23].map((radius) => Array.from({ length: 32 }, (_, i) => {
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
}));

export function detectTurnBadge({ width, height, data }: ImageData): number | null {
  if (width !== SCAN_WIDTH || height < 125) return null;
  const scanTop = 96;
  const scanBottom = Math.min(226, height - 25);
  const red = new Uint8Array(width * height);
  const light = new Uint8Array(width * height);
  const cyan = new Uint8Array(width * height);
  for (let y = scanTop - 25; y < scanBottom + 25; y++) {
    for (let x = BADGE_LEFT - 29; x < BADGE_LEFT + BADGE_SPACING * (BADGE_COUNT - 1) + 32; x++) {
      const p = width * y + x;
      const i = p * 4;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      red[p] = Number(r >= 105 && r - g >= 48 && r - b >= 34 && g < 119);
      light[p] = Number(r >= 165 && g >= 153 && b >= 145 && r - b < 65 && g - b < 55);
      cyan[p] = Number(r <= 160 && g >= 135 && b >= 130 && g - r >= 28 && b - r >= 24);
    }
  }
  const badges = Array.from({ length: BADGE_COUNT }, (_, slot) => {
    let best = { slot, y: -1, score: 0 };
    const nominal = BADGE_LEFT + BADGE_SPACING * slot;
    for (let y = scanTop; y < scanBottom; y++) {
      for (let x = nominal - 4; x <= nominal + 4; x++) {
        const center = y * width + x;
        for (const ring of rings) {
          let redScore = 0;
          let rimScore = 0;
          for (const { red: inner, rim, weight } of ring) {
            redScore += weight * red[center + inner];
            if (light[center + rim[0]] || light[center + rim[1]] || light[center + rim[2]]) rimScore += weight;
          }
          if (redScore < 30 || rimScore < 33) continue;
          const score = redScore + rimScore;
          if (score > best.score) best = { slot, y, score };
        }
      }
    }
    return best;
  });
  const found = badges.filter(({ y }) => y >= 0).sort((a, b) => a.y - b.y);
  const aligned = (group: typeof found) => group[group.length - 1].y - group[0].y <= ALIGNED_SPREAD;
  if (found.length === BADGE_COUNT) {
    const [highest, ...others] = found;
    return others[0].y - highest.y >= RAISED_GAP && aligned(others) ? highest.slot : null;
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
