import type { Point, Rect } from '../types';

export const PLAYER_LABELS = ['1st', '2nd', '3rd', '4th'] as const;
type PlayerLabel = typeof PLAYER_LABELS[number];
// Extra position corrections in the original screenshot's pixels.
const LABEL_ADJUSTMENT: Partial<Record<PlayerLabel, Point>> = {
  '1st': { x: -2, y: 6 },
  '2nd': { x: 0, y: 12 },
  '3rd': { x: -4, y: 6 },
};
type Probe = { x: number; y: number };
type Template = {
  width: number;
  height: number;
  red: Probe[];
  white: Probe[];
};
type Match = Point & { score: number; template: Template };

const SCAN_WIDTH = 640;
const TEMPLATE_REFERENCE_WIDTH = 1290;
const SIZE_VARIANTS = [0.9, 1, 1.1];

function isRed(r: number, g: number, b: number) {
  return r >= 112 && r - g >= 47 && r - b >= 38 && g < 145;
}

function isBlue(r: number, g: number, b: number) {
  return r <= 100 && b >= 64 && g - r >= 12 && b - g >= 27;
}

function isBlueOutline(r: number, g: number, b: number) {
  return r >= 155 && g >= 170 && b >= 195 && b - r <= 82 && g - b <= 18 && r - g <= 12;
}

// Yellow labels have a gold-to-brown fill and a warm ivory outline.
function isGold(r: number, g: number, b: number) {
  return r >= 100 && g >= 59 && r - g >= 11 && g - b >= 32 && r - b >= 61 && b <= 127;
}

// Chroma is blended with the surrounding pixels in small, recompressed images.
function isSoftGold(r: number, g: number, b: number) {
  return r >= 100 && g >= 59 && r - g >= 9 && g - b >= 24 && r - b >= 51 && b <= 132;
}

function isGoldOutline(r: number, g: number, b: number) {
  return r >= 171 && g >= 155 && b >= 124 && r >= b && g >= b - 5 && r - b <= 86;
}

// Multiplayer green labels shade from bright green to near-black, with a mint rim.
function isGreen(r: number, g: number, b: number) {
  return g >= 56 && g - r >= 37 && g - b >= 30 && r <= 108 && b <= 122;
}

function isGreenOutline(r: number, g: number, b: number) {
  return r >= 134 && g >= 172 && b >= 139 && g - r >= 2 && g - r <= 92 &&
    g - b >= -8 && g - b <= 85;
}

function isWhite(r: number, g: number, b: number) {
  return Math.min(r, g, b) >= 160 && Math.max(r, g, b) - Math.min(r, g, b) <= 58;
}

function paint(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
}

async function loadTemplate(label: PlayerLabel) {
  const image = new Image();
  image.src = `${import.meta.env.BASE_URL}templates/${label}.png`;
  await image.decode();
  return SIZE_VARIANTS.flatMap((size) => {
    const ratio = SCAN_WIDTH / TEMPLATE_REFERENCE_WIDTH * size;
    const width = Math.round(image.naturalWidth * ratio);
    const height = Math.round(image.naturalHeight * ratio);
    const ctx = paint(width, height);
    if (!ctx) return [];
    ctx.drawImage(image, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    const red: Probe[] = [];
    const white: Probe[] = [];
    const hasNearbyRed = (x: number, y: number) => {
      for (let yy = Math.max(0, y - 2); yy <= Math.min(height - 1, y + 2); yy++) {
        for (let xx = Math.max(0, x - 2); xx <= Math.min(width - 1, x + 2); xx++) {
          const i = (yy * width + xx) * 4;
          if (isRed(data[i], data[i + 1], data[i + 2])) return true;
        }
      }
      return false;
    };
    for (let y = Math.floor(height * 0.30); y < height; y += 2) {
      for (let x = 3; x < width - 3; x += 2) {
        const i = (y * width + x) * 4;
        if (isRed(data[i], data[i + 1], data[i + 2])) red.push({ x, y });
        else if (isWhite(data[i], data[i + 1], data[i + 2]) && hasNearbyRed(x, y)) white.push({ x, y });
      }
    }
    return red.length >= 16 && white.length >= 8 ? [{ width, height, red, white }] : [];
  });
}

let templatesPromise: Promise<Template[][]> | undefined;

function scan(
  width: number, height: number, fills: Uint8Array, whites: Uint8Array, template: Template,
  kind?: Fragment,
): Match[] {
  const partial = kind !== undefined;
  const { red, white } = template;
  const fillOffsets = red.map(({ x, y }) => y * width + x);
  const whiteOffsets = white.map(({ x, y }) => y * width + x);
  const anchors = [0.2, 0.5, 0.78].map((q) => fillOffsets[Math.floor(fillOffsets.length * q)]);
  const nearby = (mask: Uint8Array, i: number) =>
    mask[i] || mask[i - 1] || mask[i + 1] || mask[i - width] || mask[i + width] || 0;
  const scoreAt = (x: number, y: number) => {
    const i = y * width + x;
    let fillMatches = 0;
    for (const p of fillOffsets) {
      if (fills[i + p]) fillMatches++;
      else if (nearby(fills, i + p)) fillMatches += 0.45;
    }
    const fillScore = fillMatches / red.length;
    if (fillScore < (partial ? 0.76 : 0.62)) return 0;
    let whiteMatches = 0;
    for (const p of whiteOffsets) {
      if (whites[i + p]) whiteMatches++;
      else if (nearby(whites, i + p)) whiteMatches += 0.45;
    }
    const whiteScore = whiteMatches / white.length;
    return whiteScore >= (partial ? 0.60 : 0.40) ? fillScore * 0.72 + whiteScore * 0.28 : 0;
  };
  const best: Match[] = [];
  const keep = (x: number, y: number, score: number) => {
    if (score < (partial ? 0.79 : 0.61)) return;
    const overlap = best.findIndex((p) => Math.abs(x - p.x) < template.width / 2 &&
      Math.abs(y - p.y) < template.height / 2);
    if (overlap >= 0) {
      if (best[overlap].score >= score) return;
      best.splice(overlap, 1);
    }
    best.push({ x, y, score, template });
    best.sort((a, b) => b.score - a.score);
    if (best.length > 6) best.pop();
  };
  const maxX = width - template.width;
  const maxY = height - template.height;
  // At this scale a one-letter fragment can miss the coarse grid entirely.
  const step = kind && isSingleGlyph(kind) ? 1 : 2;
  for (let y = 0; y <= maxY; y += step) {
    for (let x = 0; x <= maxX; x += step) {
      const i = y * width + x;
      if (nearby(fills, i + anchors[0]) + nearby(fills, i + anchors[1]) +
        nearby(fills, i + anchors[2]) < 2) continue;
      keep(x, y, scoreAt(x, y));
    }
  }
  for (const p of [...best]) {
    for (let y = Math.max(0, p.y - 2); y <= Math.min(maxY, p.y + 2); y++) {
      for (let x = Math.max(0, p.x - 2); x <= Math.min(maxX, p.x + 2); x++) {
        keep(x, y, scoreAt(x, y));
      }
    }
  }
  return best;
}

type LabelMatch = Match & { index: number };

function labelsOverlap(a: Match, b: Match) {
  return Math.abs(a.x + a.template.width / 2 - b.x - b.template.width / 2) < 20 &&
    Math.abs(a.y + a.template.height / 2 - b.y - b.template.height / 2) < 14;
}

type Glyph = 's' | 'n' | 'r' | 'd' | 'h';
type Fragment = 'lower' | 'upper' | 'left' | 'right' | Glyph;

function isSingleGlyph(fragment: Fragment): fragment is Glyph {
  return fragment !== 'lower' && fragment !== 'upper' && fragment !== 'left' && fragment !== 'right';
}

// Bounds in the reference crops, not equal-width character cells. The
// nearby letters can touch in the outline, so stay inside the useful strokes.
const UNIQUE_GLYPHS: [Glyph, number, number, number][] = [
  ['s', 0.33, 0.62, 0.51],
  ['n', 0.35, 0.65, 0.54],
  ['r', 0.33, 0.55, 0.55],
  ['h', 0.66, 0.89, 0.40],
];

function glyphBounds(glyph: Glyph, index: number): [number, number, number] {
  if (glyph === 'd') return index === 1 ? [0.71, 0.95, 0.30] : [0.56, 0.83, 0.30];
  const [, left, right, top] = UNIQUE_GLYPHS[index];
  return [left, right, top];
}

function glyphHitsKnownLabel(p: PartialLabelMatch, other: LabelMatch) {
  if (!isSingleGlyph(p.fragment)) return false;
  const [left, right, top] = glyphBounds(p.fragment, p.index);
  const x = p.x + p.template.width * (left + right) / 2;
  const y = p.y + p.template.height * (top + 1) / 2;
  // A fragment can be correctly found inside a full label but project far
  // enough away to appear to be a different character. Check the actual ink.
  return x >= other.x - 2 && x <= other.x + other.template.width + 2 &&
    y >= other.y - 2 && y <= other.y + other.template.height + 2;
}
type PartialLabelMatch = LabelMatch & { fragment: Fragment };

function labelFragments(template: Template, index: number) {
  const { width, height, red, white } = template;
  const regions: [Fragment, (p: Probe) => boolean][] = [
    ['lower', ({ y }) => y >= height * 0.53],
    ['lower', ({ y }) => y >= height * 0.60],
    ['upper', ({ y }) => y <= height * 0.68],
    ['left', ({ x }) => x <= width * 0.53],
    ['right', ({ x }) => x >= width * 0.43],
  ];
  const includeGlyph = (glyph: Glyph) => {
    const [left, right, top] = glyphBounds(glyph, index);
    regions.push([glyph, ({ x, y }) => x >= width * left && x <= width * right && y >= height * top]);
  };
  includeGlyph(UNIQUE_GLYPHS[index][0]);
  // The reference crops don't have equal left/right padding. Keep the full
  // template frame for the projected center, even for one surviving glyph.
  if (index === 1 || index === 2) includeGlyph('d');
  return regions.flatMap(([fragment, visible]) => {
    const color = red.filter(visible);
    const outline = white.filter(visible);
    if (color.length < 12 || outline.length < 8) return [];
    return [{ fragment, probes: { width, height, red: color, white: outline } }];
  });
}

export function recoverPartialLabels(matches: LabelMatch[], candidates: PartialLabelMatch[]): LabelMatch[] {
  const occupied = new Set(matches.map((p) => p.index));
  const available = candidates.filter((p) => {
    if (occupied.has(p.index) || matches.some((other) => labelsOverlap(other, p) || glyphHitsKnownLabel(p, other))) return false;
    if (p.fragment === 'd') {
      const sibling = p.index === 1 ? 2 : 1;
      return p.score >= 0.85 && matches.some((other) => other.index === sibling && other.score >= 0.78);
    }
    if (isSingleGlyph(p.fragment)) {
      return p.score >= 0.87 && matches.some((other) => other.score >= 0.78);
    }
    return p.score >= (p.fragment === 'right' || p.fragment === 'left' ? 0.85 : 0.82);
  });
  // Use the best eligible candidate even when there are several: the
  // marker can be moved manually. Reserve full matches before ranking and
  // don't assign the same spot to two different labels.
  const rank = (p: PartialLabelMatch) => p.score - (isSingleGlyph(p.fragment) ? 0.055 : 0);
  available.sort((a, b) => rank(b) - rank(a) || b.score - a.score ||
    a.y - b.y || a.x - b.x || a.index - b.index);
  return collect([...matches], available, 0);
}

function collect(used: LabelMatch[], candidates: LabelMatch[], minScore: number) {
  for (const p of candidates) {
    if (p.score < minScore || used.some((other) => other.index === p.index || labelsOverlap(other, p))) continue;
    used.push(p);
  }
  return used;
}

export function selectSmallGoldSet(candidates: LabelMatch[]): LabelMatch[] {
  const choices = PLAYER_LABELS.map((_, index) =>
    candidates.filter((p) => p.index === index && p.score >= 0.72));
  const options: { matches: LabelMatch[]; score: number; convincing: boolean }[] = [];
  const search = (index: number, matches: LabelMatch[], score: number) => {
    if (matches.length + PLAYER_LABELS.length - index < 3) return;
    if (index === PLAYER_LABELS.length) {
      const strong = matches.filter((p) => p.score >= 0.77).length;
      const convincing = matches.length === 4
        ? matches.some((p) => p.score >= 0.80) || strong >= 2 && score >= 4 * 0.76
        : strong >= 2 && score >= 3 * 0.77;
      options.push({ matches, score, convincing });
      return;
    }
    for (const p of choices[index]) {
      if (!matches.some((other) => labelsOverlap(p, other))) {
        search(index + 1, [...matches, p], score + p.score);
      }
    }
    search(index + 1, matches, score);
  };
  search(0, [], 0);
  options.sort((a, b) => b.matches.length - a.matches.length || b.score - a.score);
  const best = options.find((option) => option.convincing);
  if (!best) return [];
  // Match the labels jointly: a 4th glyph can also resemble 1st, and two
  // characters may be too close for both labels to be readable. Keep only
  // the positions that agree in similarly plausible assignments.
  const alternatives = options.filter((option) => option.matches.length === best.matches.length &&
    best.score - option.score <= (best.matches.length === 4 ? 0.025 : 0.04));
  const stable = best.matches.filter((p) => alternatives.every((option) =>
    option.matches.some((other) => p.index === other.index && labelsOverlap(p, other))));
  if (stable.length < (best.matches.length === 4 ? 4 : 2)) return [];
  return stable.sort((a, b) => b.score - a.score);
}

export function selectPlayerLabelMatches(
  red: LabelMatch[], blue: LabelMatch[], gold: LabelMatch[] = [], green: LabelMatch[] = [],
): LabelMatch[] {
  const redMatches = collect([], red, 0.73);
  const blueMatches = collect([], blue, 0.78);
  // Three distinct blue labels, with at most one red match, indicate a blue
  // field. Don't let red enemy art take a slot or act as a fallback there.
  if (blueMatches.length >= 3 && redMatches.length <= 1) return collect([], blue, 0.76);
  const legacy = collect(redMatches, blue, 0.78);
  const greenStrong = collect([], green, 0.84);
  const greenSet = collect([...greenStrong], green, 0.76);
  const greenSoft = collect([], green, 0.78);
  const greenFull = greenSoft.length >= 3
    ? collect(greenSoft, green, 0.72) : greenSoft;
  // A consistent green field can defeat stray matches from enemy art. A weak
  // or isolated green candidate must not displace an established label.
  if (legacy.length <= 2 && (greenStrong.length >= 3 || greenFull.length === PLAYER_LABELS.length)) {
    return greenStrong.length >= 3 ? greenSet : greenFull;
  }
  // A complete, high-confidence gold set is stronger than one or two red/
  // blue shapes from enemy artwork, even when both happen to clear the cutoff.
  if (legacy.length <= 2) {
    const completeGold = collect([], gold, 0.86);
    if (completeGold.length === PLAYER_LABELS.length) return completeGold;
  }
  if (legacy.length >= 2) return legacy;
  // Require several distinct gold glyphs before overriding a stray red/blue
  // match, and more evidence for a set with weaker individual scores.
  const goldMatches = collect([], gold, 0.86);
  if (goldMatches.length >= 3) return collect(goldMatches, gold, 0.80);
  if (legacy.length) return legacy;
  // Heavy resampling can weaken all four. Accept the lower thresholds only
  // when three strong-enough candidates can be completed by a distinct fourth.
  const softened = collect([], gold, 0.78);
  if (softened.length >= 3 && collect(softened, gold, 0.72).length === PLAYER_LABELS.length) return softened;
  return collect(collect([], gold, 0.89), green, 0.89);
}

/** Finds the numbered labels in the screenshot, using only the app's own templates. */
export async function findPlayerLabels(image: HTMLImageElement, stage: Rect) {
  const allTemplates = await (templatesPromise ??= Promise.all(PLAYER_LABELS.map(loadTemplate))
    .catch((error: unknown) => {
      templatesPromise = undefined;
      throw error;
    }));
  const ratio = SCAN_WIDTH / image.naturalWidth;
  // Include labels hanging above the playfield, or at the very left/right edge.
  const top = Math.max(0, Math.floor(stage.y - stage.height * 0.07));
  const bottom = Math.min(image.naturalHeight, Math.ceil(stage.y + stage.height * 1.03));
  const height = Math.round((bottom - top) * ratio);
  if (height <= 0 || height > SCAN_WIDTH * 3) return [];
  const ctx = paint(SCAN_WIDTH, height);
  if (!ctx) return [];
  ctx.drawImage(image, 0, top, image.naturalWidth, bottom - top, 0, 0, SCAN_WIDTH, height);
  const { data } = ctx.getImageData(0, 0, SCAN_WIDTH, height);
  const reds = new Uint8Array(SCAN_WIDTH * height);
  const whites = new Uint8Array(reds.length);
  const blues = new Uint8Array(reds.length);
  const blueOutlines = new Uint8Array(reds.length);
  const golds = new Uint8Array(reds.length);
  const goldOutlines = new Uint8Array(reds.length);
  const greens = new Uint8Array(reds.length);
  const greenOutlines = new Uint8Array(reds.length);
  for (let i = 0; i < reds.length; i++) {
    const p = i * 4;
    reds[i] = Number(isRed(data[p], data[p + 1], data[p + 2]));
    whites[i] = Number(isWhite(data[p], data[p + 1], data[p + 2]));
    blues[i] = Number(isBlue(data[p], data[p + 1], data[p + 2]));
    blueOutlines[i] = Number(isBlueOutline(data[p], data[p + 1], data[p + 2]));
    golds[i] = Number(isGold(data[p], data[p + 1], data[p + 2]));
    goldOutlines[i] = Number(isGoldOutline(data[p], data[p + 1], data[p + 2]));
    greens[i] = Number(isGreen(data[p], data[p + 1], data[p + 2]));
    greenOutlines[i] = Number(isGreenOutline(data[p], data[p + 1], data[p + 2]));
  }
  const candidatesFor = (fill: Uint8Array, outline: Uint8Array) =>
    allTemplates.flatMap((templates, index) => templates.flatMap((template) =>
      scan(SCAN_WIDTH, height, fill, outline, template).map((p) => ({ ...p, index }))))
      .sort((a, b) => b.score - a.score);
  const redsFound = candidatesFor(reds, whites);
  const bluesFound = candidatesFor(blues, blueOutlines);
  let goldFound = candidatesFor(golds, goldOutlines);
  const greenFound = candidatesFor(greens, greenOutlines);
  let matches = selectPlayerLabelMatches(redsFound, bluesFound, goldFound, greenFound);
  if (image.naturalWidth <= 400 && matches.length < PLAYER_LABELS.length &&
      !redsFound.some((p) => p.score >= 0.73) && !bluesFound.some((p) => p.score >= 0.78)) {
    for (let i = 0; i < golds.length; i++) {
      const p = i * 4;
      golds[i] = Number(isSoftGold(data[p], data[p + 1], data[p + 2]));
    }
    goldFound = candidatesFor(golds, goldOutlines);
    const smallGoldSet = selectSmallGoldSet(goldFound);
    if (smallGoldSet.length && matches.every((p) =>
      smallGoldSet.some((other) => p.index === other.index && labelsOverlap(p, other)))) {
      matches = smallGoldSet;
    }
  }
  if (matches.length && matches.length < PLAYER_LABELS.length) {
    const families = [
      { fills: reds, outlines: whites, full: redsFound },
      { fills: blues, outlines: blueOutlines, full: bluesFound },
      { fills: golds, outlines: goldOutlines, full: goldFound },
      { fills: greens, outlines: greenOutlines, full: greenFound },
    ];
    const occupied = new Set(matches.map((p) => p.index));
    const partial = families.flatMap(({ fills, outlines, full }) => {
      if (!matches.some((p) => p.score >= 0.77 &&
        full.some((hit) => hit.index === p.index && labelsOverlap(hit, p) && hit.score >= 0.77))) return [];
      return allTemplates.flatMap((templates, index) => occupied.has(index) ? [] :
        templates.flatMap((template) => labelFragments(template, index)
          .flatMap(({ fragment, probes }) =>
            scan(SCAN_WIDTH, height, fills, outlines, probes, fragment)
              .map((p) => ({ ...p, index, fragment })))));
    });
    matches = recoverPartialLabels(matches, partial);
  }
  const result: Array<Point | undefined> = [];
  for (const { x, y, template, index } of matches) {
    const adjustment = LABEL_ADJUSTMENT[PLAYER_LABELS[index]];
    const centerX = (x + template.width / 2) / ratio + (adjustment?.x ?? 0);
    const centerY = top + (y + template.height / 2) / ratio + image.naturalWidth * 0.06 + (adjustment?.y ?? 0);
    result[index] = {
      x: Math.round(Math.max(stage.x, Math.min(stage.x + stage.width, centerX))),
      y: Math.round(Math.max(stage.y, Math.min(stage.y + stage.height, centerY))),
    };
  }
  return result;
}
