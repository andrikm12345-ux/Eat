/** What a serving is called when the product is counted in pieces: tablets, capsules and the like. */
export const COUNTED_IN_PIECES = /таблет|капсул|драже|пастил|саше|стик|пакетик|ампул/i;

/**
 * Internal mass of one counted piece. A tablet is entered and shown in pieces, never in grams, so its
 * real mass does not matter: it is fixed here, which also keeps the per-100 g numbers reasonable
 * (kcal and macros stay under the limits of the product form) whatever the model guessed.
 */
export const NOMINAL_PIECE_GRAMS = 10;
