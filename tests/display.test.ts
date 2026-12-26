import Color from 'colorjs.io';
import { describe, expect, it } from 'vitest';
import {
  clipToDisplay,
  cssColor,
  displayChannels,
  fromDisplay,
  inDisplay,
  toDisplay,
} from '../src/display';
import type { Vec3 } from '../src/model';

const samples: Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0.2, 0.5, 0.9],
  [0.5, 0.5, 0.5],
  [-0.2, 1.05, 0.3], // outside sRGB
  [1.09, -0.23, -0.15], // Display P3 red
];

describe('display conversion', () => {
  it('matches colorjs.io for sRGB → Display P3, including out-of-range values', () => {
    for (const rgb of samples) {
      const expected = new Color('srgb', rgb).to('p3').coords;
      toDisplay(rgb, 'p3').forEach((v, i) =>
        expect(v).toBeCloseTo(expected[i] ?? 0, 5),
      );
    }
  });
  it('round-trips and leaves sRGB untouched', () => {
    for (const rgb of samples) {
      fromDisplay(toDisplay(rgb, 'p3'), 'p3').forEach((v, i) =>
        expect(v).toBeCloseTo(rgb[i], 6),
      );
      expect(toDisplay(rgb, 'srgb')).toEqual(rgb);
    }
  });
  it('tells the two display gamuts apart', () => {
    const p3Red = new Color('p3', [1, 0, 0]).to('srgb').coords as Vec3;
    expect(inDisplay(p3Red, 'srgb')).toBe(false);
    expect(inDisplay(p3Red, 'p3')).toBe(true);
    const rec2020Green = new Color('rec2020', [0, 1, 0]).to('srgb')
      .coords as Vec3;
    expect(inDisplay(rec2020Green, 'p3')).toBe(false);
    // Clipping lands on the P3 boundary, not on the sRGB one.
    expect(inDisplay(clipToDisplay(rec2020Green, 'p3'), 'p3')).toBe(true);
    expect(inDisplay(clipToDisplay(rec2020Green, 'p3'), 'srgb')).toBe(false);
  });
  it('formats CSS colours in the display space', () => {
    expect(cssColor([1, 0.5, 0], 'srgb')).toBe('rgb(255,128,0)');
    expect(cssColor([1.2, 0.5, -0.1], 'srgb')).toBe('rgb(255,128,0)');
    const p3Red = new Color('p3', [1, 0, 0]).to('srgb').coords as Vec3;
    expect(cssColor(p3Red, 'p3')).toBe('color(display-p3 1 0 0)');
    expect(cssColor([1, 1, 1], 'p3')).toBe('color(display-p3 1 1 1)');
  });
  it('rounds exact and round-tripped half codes upward without modifying raw values', () => {
    const near: Vec3 = [0.5 - 3e-13, 0.5, 0.5 + 3e-13];
    expect(displayChannels(near, 'srgb')).toEqual([128, 128, 128]);
    expect(toDisplay(near, 'srgb')[0]).toBeLessThan(0.5);
    expect(displayChannels([0.5 - 1e-10, 0.5 + 1e-10, 0.1], 'srgb')).toEqual([
      127, 128, 26,
    ]);
    for (const gamut of ['srgb', 'p3'] as const) {
      for (const space of ['oklab', 'oklch', 'jzazbz']) {
        for (const rgb of [
          [0, 0.5, 0],
          [0.5, 1, 0.5],
          [1, 0.5, 0.5],
        ] as Vec3[]) {
          const roundTrip = new Color(gamut, rgb).to(space).to('srgb')
            .coords as Vec3;
          expect(displayChannels(roundTrip, gamut)).toEqual(
            rgb.map((v) => Math.round(v * 255)),
          );
        }
      }
    }
  });
  it('puts alpha inside the colour syntax of either display space', () => {
    expect(cssColor([1, 0.5, 0], 'srgb', 0.55)).toBe('rgb(255 128 0 / 0.55)');
    const p3Red = new Color('p3', [1, 0, 0]).to('srgb').coords as Vec3;
    expect(cssColor(p3Red, 'p3', 0.55)).toBe('color(display-p3 1 0 0 / 0.55)');
    // Opaque colours keep the compact form.
    expect(cssColor([1, 0.5, 0], 'srgb', 1)).toBe('rgb(255,128,0)');
  });
});
