import assert from 'node:assert/strict';
import test from 'node:test';
import { selectPlayerLabelMatches } from '../src/lib/findPlayerLabels.ts';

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
