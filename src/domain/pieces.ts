/** What a serving is called when the product is counted in pieces: tablets, capsules and the like. */
export const COUNTED_IN_PIECES = /таблет|капсул|драже|пастил|саше|стик|пакетик|ампул/i;

/**
 * Internal mass of one counted piece. A tablet is entered and shown in pieces, never in grams, so its
 * real mass does not matter: it is fixed here, which also keeps the per-100 g numbers reasonable
 * (kcal and macros stay under the limits of the product form) whatever the model guessed.
 */
export const NOMINAL_PIECE_GRAMS = 10;

export const packageAmount = (query: string) =>
  /(?<!\p{L})(?:упаковк\p{L}*|пачк\p{L}*|коробк\p{L}*|набор\p{L}*|пакет\p{L}*)(?!\p{L})/iu.test(
    query,
  );

/** Count a candy named in the singular, or with an explicitly stated count. */
export function candyCount(query: string, count: number | null) {
  if (packageAmount(query) || /(?<!\p{L})половин\p{L}*/iu.test(query)) return;
  if (!/(?<!\p{L})конфет[ауы]?(?!\p{L})/iu.test(query)) return;
  if (count !== null) return count > 0 && count <= 100 ? count : undefined;
  return /(?<!\p{L})конфет[ау](?!\p{L})/iu.test(query) ? 1 : undefined;
}
