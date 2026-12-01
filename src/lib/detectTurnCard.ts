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
export function detectTurnCardInHud({ width, height, data }: ImageData): number | null {
  if (width !== SCAN_WIDTH) return null;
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
  const candidates = new Set<number>();
  const ornamentCandidates = new Set<number>();
  for (let y = 7; y < height - 3; y++) {
    // The normal portrait edge is a shared transition from the gold HUD
    // background to a dark frame. Both outside margins remain gold.
    if (![y - 4, y + 2].every((row) => goldAt(6, row) && goldAt(555, row))) continue;
    const scores = goldByRow[y].map((_, slot) =>
      (goldByRow[y - 6][slot] + goldByRow[y - 5][slot] + goldByRow[y - 4][slot]) / 3,
    );
    const [lowest, next] = [...scores].sort((a, b) => a - b);
    if (lowest > 0.6 || next - lowest < 0.28) continue;
    const raised = scores.indexOf(lowest);
    let normalEdges = 0;
    let ornamentEdges = 0;
    for (const [slot, above] of scores.entries()) {
      if (slot === raised || above < 0.78) continue;
      const below = Math.max(goldByRow[y + 1][slot], goldByRow[y + 2][slot]);
      if (below <= 0.22) {
        normalEdges++;
      } else if (below <= 0.34 && above - below >= 0.5) {
        // A gold crest can cover part of a non-active portrait's top edge.
        // Accept one such edge only when the other two match cleanly.
        ornamentEdges++;
      }
    }
    if (normalEdges === 3) candidates.add(raised);
    else if (normalEdges === 2 && ornamentEdges === 1) ornamentCandidates.add(raised);
  }
  const matches = candidates.size > 0 ? candidates : ornamentCandidates;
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
