import { detectTurnBadge } from './detectTurnBadge.ts';

// Normalize to the width used to measure the portrait strip. The horizontal
// geometry is relative to image width; the vertical position is found from the UI.
const SCAN_WIDTH = 709;
const HUD_TOP = 0.63;
const HUD_BOTTOM = 0.81;
const SLOT_LEFT = 12;
const SLOT_WIDTH = 134;
const SLOT_INSET = 18;
const SLOT_COUNT = 4;

function isGold(r: number, g: number, b: number) {
  return r >= 160 && g >= 90 && r - b >= 80 && g - b >= 60 && r >= g - 10;
}

/** Inspect the normalized HUD crop, where the four portraits sit below the HP bar. */
export function detectTurnCardInHud(hud: ImageData): number | null {
  const { width, height, data } = hud;
  if (width !== SCAN_WIDTH) return null;
  const badgeTurn = detectTurnBadge(hud);
  if (badgeTurn !== null) return badgeTurn;
  const goldAt = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return isGold(data[i], data[i + 1], data[i + 2]);
  };
  const goldByRow = Array.from({ length: height }, (_, y) =>
    Array.from({ length: SLOT_COUNT }, (_, slot) => {
      const left = SLOT_LEFT + slot * SLOT_WIDTH + SLOT_INSET;
      const sampleWidth = SLOT_WIDTH - 2 * SLOT_INSET;
      let gold = 0;
      for (let x = left; x < left + sampleWidth; x += 2) gold += Number(goldAt(x, y));
      return gold / (sampleWidth / 2);
    }),
  );
  const marginIsGold = (center: number, row: number) => {
    let gold = 0;
    for (let x = center - 4; x <= center + 4; x++) gold += Number(goldAt(x, row));
    return gold >= 5;
  };
  const candidates = new Set<number>();
  const fallbackCandidates = new Set<number>();
  const multiOrnamentCandidates = new Set<number>();
  const alignedCandidates = new Set<number>();
  for (let y = 7; y < height - 3; y++) {
    // The normal portrait edge is a shared transition from the gold HUD
    // background to a dark frame. Both outside margins remain gold.
    const marginRows = [y - 4, y + 2];
    const centerMargins = marginRows.every((row) => goldAt(6, row) && goldAt(555, row));
    // Sample small bands so a glow washing out one pixel does not hide the HUD.
    if (!centerMargins && !marginRows.every((row) => marginIsGold(6, row) && marginIsGold(556, row))) continue;
    const scores = goldByRow[y].map((_, slot) =>
      (goldByRow[y - 6][slot] + goldByRow[y - 5][slot] + goldByRow[y - 4][slot]) / 3,
    );
    const [lowest, next] = [...scores].sort((a, b) => a - b);
    if (lowest > 0.6 || next - lowest < 0.28) continue;
    const raised = scores.indexOf(lowest);
    let normalEdges = 0;
    let ornamentEdges = 0;
    let clearDrops = 0;
    let alignedDrops = 0;
    let darkEdges = 0;
    for (const [slot, above] of scores.entries()) {
      if (slot === raised || above < 0.78) continue;
      const [first, second] = [goldByRow[y + 1][slot], goldByRow[y + 2][slot]];
      const below = Math.max(first, second);
      const averageBelow = (first + second) / 2;
      if (above >= 0.92 && averageBelow <= 0.40 && below <= 0.45 && above - averageBelow >= 0.54) {
        alignedDrops++;
        if (averageBelow <= 0.24) darkEdges++;
      }
      if (above >= 0.86 && below <= 0.35 && averageBelow <= 0.30 && above - averageBelow >= 0.56) {
        clearDrops++;
      }
      if (below <= 0.22) {
        normalEdges++;
      } else if (below <= 0.40 && averageBelow <= 0.34 && above - averageBelow >= 0.5) {
        // A gold crest can cover more of one row than the next.
        // Accept one such edge only when the other two match cleanly.
        ornamentEdges++;
      }
    }
    if (normalEdges === 3) {
      (centerMargins ? candidates : fallbackCandidates).add(raised);
    } else if (centerMargins && normalEdges === 2 && ornamentEdges === 1) {
      fallbackCandidates.add(raised);
    } else if (centerMargins && normalEdges >= 1 && clearDrops === 3 && lowest <= 0.12 &&
        Math.max(goldByRow[y + 1][raised], goldByRow[y + 2][raised]) <= 0.15) {
      // With several gold frames, require strong aligned drops from every
      // non-active portrait and a clearly raised card before using this fallback.
      multiOrnamentCandidates.add(raised);
    } else if (centerMargins && darkEdges >= 2 && alignedDrops === 3 && lowest <= 0.28 &&
        Math.max(goldByRow[y + 1][raised], goldByRow[y + 2][raised]) <= 0.24) {
      // Resampling can spread gold from an ornament into an adjacent row.
      // Use this only if all three edges align and two stay mostly dark.
      alignedCandidates.add(raised);
    }
  }
  const matches = candidates.size > 0 ? candidates
    : fallbackCandidates.size > 0 ? fallbackCandidates
    : multiOrnamentCandidates.size > 0 ? multiOrnamentCandidates : alignedCandidates;
  return matches.size === 1 ? [...matches][0] : null;
}

export function detectTurnCard(image: HTMLImageElement): number | null {
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth || naturalHeight < naturalWidth) return null;
  const top = Math.floor(naturalHeight * HUD_TOP);
  const sourceHeight = Math.ceil(naturalHeight * HUD_BOTTOM) - top;
  const height = Math.round(sourceHeight * SCAN_WIDTH / naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = SCAN_WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, top, naturalWidth, sourceHeight, 0, 0, SCAN_WIDTH, height);
  return detectTurnCardInHud(ctx.getImageData(0, 0, SCAN_WIDTH, height));
}
