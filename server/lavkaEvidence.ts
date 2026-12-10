import type { Nutrients, NutritionEvidence } from '../src/domain/types.js';

type LavkaTrait = { id?: string; measures?: Record<string, unknown> };
type LavkaProduct = {
  id?: string;
  deepLink?: string;
  descriptionBlocks?: Array<{ value?: unknown; attributes?: string[] }>;
  options?: {
    ingredients?: {
      pfcTraits?: LavkaTrait[];
      pfcSettings?: { per100gTitle?: string; perPortionTitle?: string };
    };
  };
};

const nutrientIds = {
  kcal: 'calories',
  protein: 'protein',
  fat: 'fat',
  carbs: 'carbohydrate',
} as const;

function readNutrients(
  traits: LavkaTrait[],
  unit: 'per100g' | 'perPortion',
): Nutrients | undefined {
  const read = (key: keyof typeof nutrientIds) => {
    const matches = traits.filter((trait) => trait?.id === nutrientIds[key]);
    const value = matches.length === 1 ? matches[0]?.measures?.[unit] : undefined;
    return typeof value === 'string' && /^\d+(?:[,.]\d+)?$/.test(value.trim())
      ? Number(value.replace(',', '.'))
      : NaN;
  };
  const nutrients = {
    kcal: read('kcal'),
    protein: read('protein'),
    fat: read('fat'),
    carbs: read('carbs'),
  };
  return Object.values(nutrients).every(Number.isFinite) ? nutrients : undefined;
}

/** The state is part of the public product HTML. Match it to both the canonical slug and JSON-LD ID. */
export function readLavkaNutrition(
  html: string,
  url: URL,
  productId: unknown,
):
  Pick<NutritionEvidence, 'basis' | 'nutrients' | 'manufacturer' | 'packageNutrients'> | undefined {
  if (url.hostname !== 'lavka.yandex.ru' || typeof productId !== 'string') return;
  const slug = /^\/good\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (!slug) return;
  const raw =
    /<script\b[^>]*\bid=["']storedehydratedstate-data["'][^>]*>([\s\S]*?)<\/script>/i.exec(
      html,
    )?.[1];
  if (!raw) return;
  let state: { products?: { regular?: LavkaProduct[] } };
  try {
    state = JSON.parse(raw);
  } catch {
    return;
  }
  const list = state?.products?.regular;
  if (!Array.isArray(list)) return;
  const matching = list.filter((product) => product?.id === productId && product.deepLink === slug);
  if (matching.length !== 1) return;
  const selected = matching[0];
  const ingredients = selected?.options?.ingredients;
  const traits = ingredients?.pfcTraits;
  if (!Array.isArray(traits) || traits.length > 16) return;
  const unit = ingredients?.pfcSettings?.per100gTitle?.replaceAll('\u00a0', ' ').trim();
  const basis = unit === 'На 100 г' ? '100g' : unit === 'На 100 мл' ? '100ml' : undefined;
  if (!basis) return;
  const nutrients = readNutrients(traits, 'per100g');
  if (
    !nutrients ||
    nutrients.kcal > 1000 ||
    nutrients.protein + nutrients.fat + nutrients.carbs > 103
  )
    return;
  const packageNutrients =
    ingredients?.pfcSettings?.perPortionTitle === 'На упаковку'
      ? readNutrients(traits, 'perPortion')
      : undefined;
  const manufacturer = Array.isArray(selected?.descriptionBlocks)
    ? selected.descriptionBlocks.find((block) => block?.attributes?.includes('manufacturer'))?.value
    : undefined;
  return {
    basis,
    nutrients,
    ...(packageNutrients ? { packageNutrients } : {}),
    ...(typeof manufacturer === 'string' && manufacturer.trim()
      ? { manufacturer: manufacturer.trim().slice(0, 180) }
      : {}),
  };
}
