import type { NutritionEvidence } from '../src/domain/types.js';

const weightPattern = /упаковки\s+(\d+(?:[.,]\d+)?)\s+грамм(?:ов)?(?!\p{L})/iu;
const plain = (s: string) => s.replace(/&nbsp;|\u00a0/g, ' ').trim();
const number = (s: string) => (/^\d+(?:[.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN);

export function readChudoExtract(markdown: string, url: URL, now: number): NutritionEvidence[] {
  const lines = markdown.split(/\r?\n/).map(plain).filter(Boolean);
  const identity = lines
    .map((line) =>
      /^(Молочный коктейль Чудо со вкусом .{1,65}?\d+(?:[.,]\d+)?%)(?=\s|$)/iu.exec(line),
    )
    .find((match) => match)?.[1];
  const index = lines.findIndex((line) => line === 'На 100 грамм');
  const grams = weightPattern.exec(plain(markdown))?.[1];
  if (!identity || index < 0 || !grams) return [];
  const nutrientLines = lines.slice(index + 1, index + 9);
  const labels = ['ккал', 'белки', 'жиры', 'углеводы'];
  if (!labels.every((label, i) => nutrientLines[i * 2 + 1]?.toLowerCase() === label)) return [];
  const [kcal, protein, fat, carbs] = nutrientLines.filter((_, i) => i % 2 === 0).map(number);
  if (
    kcal === undefined ||
    protein === undefined ||
    fat === undefined ||
    carbs === undefined ||
    ![kcal, protein, fat, carbs].every(Number.isFinite) ||
    kcal > 1000 ||
    protein + fat + carbs > 103
  )
    return [];
  return [
    {
      name: identity + ' ' + grams + ' г',
      kind: 'manufacturer',
      ...(/АО\s+«ВБД»/u.test(plain(markdown)) ? { manufacturer: 'АО «ВБД»' } : {}),
      basis: '100g',
      nutrients: { kcal, protein, fat, carbs },
      packageGrams: number(grams),
      retrieval: 'tavily',
      url: url.href,
      fetchedAt: new Date(now).toISOString(),
    },
  ];
}

export function readChudoNutrition(html: string, url: URL, now: number): NutritionEvidence[] {
  const title = /<title>\s*([^<]+)<\/title>/i.exec(html)?.[1];
  if (!title) return [];
  const nutrition =
    /<p class="product-page__subtitle">\s*На 100 грамм\s*<\/p>\s*<div class="product-page__cpfc">([\s\S]{1,2400}?)<\/div>\s*<\/div>/i.exec(
      html,
    )?.[1];
  if (!nutrition) return [];
  const fields = new Map<string, number>();
  for (const [, raw, name] of nutrition.matchAll(
    /<p class="product-page__cpfc__item__value">([^<]+)<\/p>\s*<p class="product-page__cpfc__item__label">([^<]+)<\/p>/gi,
  )) {
    const label = plain(name ?? '').toLowerCase();
    if (fields.has(label)) return [];
    fields.set(label, number(plain(raw ?? '')));
  }
  const kcal = fields.get('ккал');
  const protein = fields.get('белки');
  const fat = fields.get('жиры');
  const carbs = fields.get('углеводы');
  if (
    kcal === undefined ||
    protein === undefined ||
    fat === undefined ||
    carbs === undefined ||
    ![kcal, protein, fat, carbs].every(Number.isFinite) ||
    kcal > 1000 ||
    protein + fat + carbs > 103
  )
    return [];
  const grams = weightPattern.exec(plain(html))?.[1];
  return [
    {
      name: plain(title)
        .replace(/^Купить\s+/i, '')
        .slice(0, 180),
      kind: 'manufacturer',
      ...(/АО\s+«ВБД»/u.test(plain(html)) ? { manufacturer: 'АО «ВБД»' } : {}),
      basis: '100g',
      nutrients: { kcal, protein, fat, carbs },
      ...(grams ? { packageGrams: number(grams) } : {}),
      retrieval: 'direct',
      url: url.href,
      fetchedAt: new Date(now).toISOString(),
    },
  ];
}
