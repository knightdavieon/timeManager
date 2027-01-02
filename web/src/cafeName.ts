/**
 * The cafe's legal name in the privacy text. The API has no route for it, so it is set when the app is
 * built: VITE_CAFE_LEGAL_NAME in web/.env. Without a name, or with one still in [brackets], the text
 * says "This cafe".
 */
export function cafeName(name: unknown = import.meta.env.VITE_CAFE_LEGAL_NAME): string {
  const text = typeof name === 'string' ? name.trim() : '';
  return text && !/[[\]]/.test(text) ? text : 'This cafe';
}
