import type { ContentBlock } from '../../ai/client';
import { blobToBase64, compressImage } from '../../services/images';

/**
 * Images for the API, base64 JPEG. The limit is the number of pixels (about 1.1 MP), not the
 * longest side: a tall photo of a composition table keeps its small print readable (squeezed to
 * 768 px it came back «не читается»), while a big food photo is still made smaller.
 */
export const AI_IMAGE_MAX_SIDE = 1600;
export const AI_IMAGE_MAX_PIXELS = 1_100_000;
export async function toImageBlocks(files: File[]): Promise<ContentBlock[]> {
  const out: ContentBlock[] = [];
  for (const f of files) {
    const blob = await compressImage(f, AI_IMAGE_MAX_SIDE, 0.8, AI_IMAGE_MAX_PIXELS);
    out.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: await blobToBase64(blob) },
    });
  }
  return out;
}
