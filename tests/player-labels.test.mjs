import assert from 'node:assert/strict';
import test from 'node:test';
import { recoverPartialLabels, selectPlayerLabelMatches, selectSmallGoldSet } from '../src/lib/findPlayerLabels.ts';

const template = { width: 40, height: 20, red: [], white: [] };
const match = (index, x, y, score) => ({ index, x, y, score, template });

test('a blue field cannot select red enemy art in place of the blue 3rd', () => {
  const redFalsePositive = match(2, 500, 520, .94);
  const blueLabels = [match(0, 150, 190, .92), match(1, 200, 240, .89),
    match(3, 260, 280, .85), match(2, 530, 140, .77)];
  assert.deepEqual(selectPlayerLabelMatches([redFalsePositive], blueLabels), blueLabels);
  assert.deepEqual(selectPlayerLabelMatches([redFalsePositive], blueLabels.slice(0, 3)), blueLabels.slice(0, 3));
});

test('multiple candidates over the same glyph do not count as separate blue labels', () => {
  const red = [match(2, 500, 140, .87)];
  const blue = [match(0, 150, 190, .9), match(1, 152, 192, .89), match(3, 151, 191, .88)];
  assert.deepEqual(selectPlayerLabelMatches(red, blue), [red[0], blue[0]]);
});

test('red and mixed fields retain red priority without a dominant blue pattern', () => {
  const red = [match(2, 500, 140, .79), match(0, 150, 190, .75)];
  const blue = [match(2, 530, 520, .93), match(1, 260, 280, .88)];
  assert.deepEqual(selectPlayerLabelMatches(red, blue), [...red, blue[1]]);
});

test('distinct gold labels beat one stray red hit and allow a weaker fourth gold glyph', () => {
  const red = [match(1, 420, 100, .94)];
  const gold = [match(0, 455, 390, .94), match(1, 245, 445, .93),
    match(2, 390, 415, .89), match(3, 525, 420, .82)];
  assert.deepEqual(selectPlayerLabelMatches(red, [], gold), gold);
});

test('several weak or overlapping gold guesses cannot replace red or blue labels', () => {
  const red = [match(2, 420, 100, .87)];
  const gold = [match(0, 150, 190, .92), match(1, 152, 192, .91),
    match(2, 310, 385, .75), match(3, 405, 450, .74)];
  assert.deepEqual(selectPlayerLabelMatches(red, [], gold), red);
  assert.deepEqual(selectPlayerLabelMatches([], [], gold), [gold[0]]);
  const blue = [match(1, 240, 320, .91)];
  assert.deepEqual(selectPlayerLabelMatches(red, blue, gold), [...red, ...blue]);
});

test('resampled gold glyphs need a complete, spatially distinct set', () => {
  const gold = [match(1, 245, 445, .82), match(3, 525, 420, .81),
    match(0, 455, 390, .79), match(2, 390, 415, .73)];
  assert.deepEqual(selectPlayerLabelMatches([], [], gold), gold);
  assert.deepEqual(selectPlayerLabelMatches([], [], gold.slice(0, 3)), []);
  assert.deepEqual(selectPlayerLabelMatches([], [], [...gold.slice(0, 3), match(2, 456, 391, .73)]), []);
});

test('distinct green labels override stray legacy glyphs without mixing in enemy art', () => {
  const red = [match(2, 500, 100, .92), match(3, 160, 170, .85)];
  const green = [match(0, 130, 310, .95), match(1, 205, 320, .92),
    match(2, 280, 380, .89), match(3, 360, 320, .80)];
  assert.deepEqual(selectPlayerLabelMatches(red, [], [], green), green);
  assert.deepEqual(selectPlayerLabelMatches(red, [], [], green.slice(0, 3)), green.slice(0, 3));
});

test('weak green shapes do not override previous colors without four distinct labels', () => {
  const red = [match(0, 130, 310, .92)];
  const green = [match(0, 390, 310, .83), match(1, 205, 320, .82),
    match(2, 280, 380, .79), match(3, 360, 320, .73)];
  assert.deepEqual(selectPlayerLabelMatches(red, [], [], green), green);
  assert.deepEqual(selectPlayerLabelMatches(red, [], [], green.slice(0, 3)), red);
  assert.deepEqual(selectPlayerLabelMatches(red, [], [], [...green.slice(0, 3), match(3, 391, 311, .73)]), red);
});

test('four confident gold labels beat two stray enemy matches, but three do not', () => {
  const red = [match(0, 3, 435, .75), match(1, 189, 687, .74)];
  const gold = [match(1, 225, 575, .96), match(3, 388, 530, .94),
    match(0, 176, 126, .91), match(2, 358, 639, .89)];
  assert.deepEqual(selectPlayerLabelMatches(red, [], gold), gold);
  assert.deepEqual(selectPlayerLabelMatches(red, [], gold.slice(0, 3)), red);
});

test('a compressed gold set needs all four separate glyphs and an unambiguous match', () => {
  const gold = [match(1, 229, 576, .82), match(2, 360, 641, .76), match(0, 225, 578, .75),
    match(0, 179, 127, .73), match(3, 388, 529, .72)];
  assert.deepEqual(selectSmallGoldSet(gold), [gold[0], gold[1], gold[3], gold[4]]);
  assert.deepEqual(selectSmallGoldSet(gold.slice(0, 4)), []);
  assert.deepEqual(selectSmallGoldSet([...gold.slice(0, 4), match(3, 470, 230, .73), gold[4]]), []);
  assert.deepEqual(selectSmallGoldSet(gold.map((p) => ({ ...p, score: Math.min(.79, p.score) }))), []);
});

test('a compressed 4th survives a higher-scoring 1st lookalike in the same spot', () => {
  const gold = [match(0, 404, 544, .807), match(0, 192, 178, .789),
    match(3, 403, 551, .777), match(1, 120, 324, .771), match(2, 110, 322, .735)];
  assert.deepEqual(selectSmallGoldSet(gold), gold.slice(1, 3));
  assert.deepEqual(selectSmallGoldSet(gold.slice(0, 4)), gold.slice(1, 4));
  assert.deepEqual(selectSmallGoldSet(gold.filter((p) => p.index !== 3)), []);
  const ambiguous = [...gold, match(2, 110, 322, .765)];
  assert.deepEqual(selectSmallGoldSet(ambiguous), gold.slice(1, 3));
});

const fragment = (index, x, y, score, kind) => ({ ...match(index, x, y, score), fragment: kind });

test('a surviving d only identifies its missing sibling when the other d label is a full match', () => {
  const third = match(2, 130, 220, .91);
  const secondD = fragment(1, 360, 500, .91, 'd');
  assert.deepEqual(recoverPartialLabels([third], [secondD]), [third, secondD]);
  const first = match(0, 130, 220, .91);
  assert.deepEqual(recoverPartialLabels([first], [secondD]), [first]);
  const weakThird = match(2, 130, 220, .77);
  assert.deepEqual(recoverPartialLabels([weakThird], [secondD]), [weakThird]);
});

test('two eligible d fragments are resolved by the stronger match', () => {
  const third = match(2, 130, 220, .91);
  const preferred = fragment(1, 360, 500, .96, 'd');
  assert.deepEqual(recoverPartialLabels([third], [
    fragment(1, 210, 420, .89, 'd'), preferred,
  ]), [third, preferred]);
});

test('distinct halves can fill missing labels without replacing established positions', () => {
  const first = match(0, 130, 220, .91);
  const second = fragment(1, 360, 500, .9, 'lower');
  const fourth = fragment(3, 250, 370, .87, 'upper');
  assert.deepEqual(recoverPartialLabels([first], [
    fragment(0, 400, 660, .99, 'lower'), fragment(2, 133, 219, .97, 'lower'),
    second, fourth,
  ]), [first, second, fourth]);
});

test('a shared position goes to the stronger partial match, not to both labels', () => {
  const first = match(0, 130, 220, .91);
  const preferred = fragment(1, 360, 500, .91, 'lower');
  const other = fragment(2, 362, 499, .89, 'lower');
  const fallback = fragment(2, 450, 710, .84, 'lower');
  assert.deepEqual(recoverPartialLabels([first], [other, preferred]), [first, preferred]);
  assert.deepEqual(recoverPartialLabels([first], [fallback, other, preferred]), [first, preferred, fallback]);
});

test('s, n, r and h recover their distinct labels with a reliable full match', () => {
  for (const [index, glyph] of ['s', 'n', 'r', 'h'].entries()) {
    const full = match((index + 1) % 4, 130, 220, .92);
    const onlyGlyph = fragment(index, 360, 500, .93, glyph);
    assert.deepEqual(recoverPartialLabels([full], [onlyGlyph]), [full, onlyGlyph]);
    assert.deepEqual(recoverPartialLabels([], [onlyGlyph]), []);
  }
});

test('a glyph inside a known label cannot create another character even with a shifted center', () => {
  const third = match(2, 130, 220, .95);
  const falseH = fragment(3, 108, 220, .95, 'h');
  const realH = fragment(3, 360, 500, .92, 'h');
  assert.deepEqual(recoverPartialLabels([third], [falseH, realH]), [third, realH]);
});

test('equal h shape scores pick the same position regardless of candidate order', () => {
  const first = match(0, 130, 220, .95);
  const a = fragment(3, 360, 500, .92, 'h');
  const b = fragment(3, 270, 430, .92, 'h');
  assert.deepEqual(recoverPartialLabels([first], [a, b]), [first, b]);
  assert.deepEqual(recoverPartialLabels([first], [b, a]), [first, b]);
});
