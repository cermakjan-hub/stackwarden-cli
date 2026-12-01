// @ts-check
// How a name or a note from Vercel or Stackwarden reaches the model: cut short, stripped of
// punctuation that could start an instruction, and quoted, so it never reads as the plugin's own
// words. Anyone in a team can choose a name, and any member can write a token's note.

/**
 * At most `max` letters, digits, spaces and plain punctuation: 48 for a name, 100 for a note.
 * @param {unknown} text @param {number} [max]
 */
export const plain = (text, max = 48) => {
  const kept = String(text ?? '')
    .replace(/[^\p{L}\p{N} ._&'()+@/-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return kept.length > max ? `${kept.slice(0, max - 1)}…` : kept || '?';
};

/** A name or a note in quotes, for `say`. @param {unknown} text @param {number} [max] */
export const shown = (text, max) => `“${plain(text, max)}”`;

/** Up to five, then how many more. @param {string[]} names */
export const list = (names) =>
  names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${String(names.length - 5)} more` : names.join(', ');
