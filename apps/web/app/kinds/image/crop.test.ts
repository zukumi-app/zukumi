import { expect, it } from 'vitest';
import { cropped, cutOf, withSide } from './crop';

const whole = { x: 0, y: 0, width: 1, height: 1 };
const image = { x: 100, y: 100, width: 200, height: 100, rotation: 0, crop: whole };
const nothing = { left: 0, top: 0, right: 0, bottom: 0 };

it('OBJ-07 AK2: with a quarter cut off on the left should keep the rest where it is', () => {
  const result = cropped(image, { ...nothing, left: 25 });

  expect(result).toEqual({
    x: 150,
    y: 100,
    width: 150,
    height: 100,
    crop: { x: 0.25, y: 0, width: 0.75, height: 1 },
  });
});

it('OBJ-07 AK2: with the cut taken back should be the same picture again', () => {
  const cut = cropped(image, { left: 10, top: 20, right: 30, bottom: 40 });

  const { crop, ...place } = cropped({ ...image, ...cut }, nothing);

  expect(crop).toEqual(whole);
  expect(place.x).toBeCloseTo(100);
  expect(place.y).toBeCloseTo(100);
  expect(place.width).toBeCloseTo(200);
  expect(place.height).toBeCloseTo(100);
});

it('OBJ-07 AK2: with a turned picture should keep the rest in place as well', () => {
  const { x, y, width, height } = cropped({ ...image, rotation: 90 }, { ...nothing, left: 50 });

  // The left half was at the top, so the rest lies in the lower half.
  expect(x + width / 2).toBeCloseTo(200);
  expect(y + height / 2).toBeCloseTo(200);
});

it('OBJ-07 AK2: with a crop saved should say what is cut off at each side', () => {
  expect(cutOf({ x: 0.1, y: 0.2, width: 0.6, height: 0.7 })).toEqual({
    left: 10,
    top: 20,
    right: 30,
    bottom: 10,
  });
});

it.each([
  [90, 59],
  [-5, 0],
  [33.333, 33.3],
])('OBJ-07 AK2: with %d percent wanted should allow %d', (wanted, allowed) => {
  expect(withSide({ ...nothing, right: 40 }, 'left', wanted).left).toBe(allowed);
});
