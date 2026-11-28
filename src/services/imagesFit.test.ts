import { describe, expect, it } from 'vitest';
import { fitSize } from './images';
import { AI_IMAGE_MAX_PIXELS, AI_IMAGE_MAX_SIDE } from '../features/ai/images';

describe('photo size for the AI', () => {
  it('a tall photo of a composition table keeps its full size (small print stays readable)', () => {
    expect(fitSize(576, 1280, AI_IMAGE_MAX_SIDE, AI_IMAGE_MAX_PIXELS)).toEqual({ w: 576, h: 1280 });
  });
  it('a big phone photo is made smaller, to about a megapixel', () => {
    const { w, h } = fitSize(4032, 3024, AI_IMAGE_MAX_SIDE, AI_IMAGE_MAX_PIXELS);
    expect(w * h).toBeLessThanOrEqual(AI_IMAGE_MAX_PIXELS + 5000);
    expect(w).toBeGreaterThan(1100);
  });
  it('without a pixel limit only the longest side counts (photos of progress, recipes)', () => {
    expect(fitSize(4000, 3000, 1280)).toEqual({ w: 1280, h: 960 });
  });
});
