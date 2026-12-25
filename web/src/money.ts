/** Money is stored and sent as whole centavos. */
export function formatPesos(centavos: number): string {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(centavos / 100);
}

/**
 * Centavos from typed pesos, such as "650", "650.5" or "1,250.50". Null when it is not a clear amount:
 * "1,50" is refused, not read as 150. Up to 7 digits before the point.
 */
export function parsePesos(text: string): number | null {
  const match = /^(\d{1,7}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/^₱\s*/, ''));
  if (!match) return null;
  const pesos = Number(match[1].replaceAll(',', ''));
  if (pesos > 9_999_999) return null;
  return pesos * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** Pesos for a text box, without the sign or commas. */
export function pesosInput(centavos: number): string {
  return centavos % 100 === 0 ? String(centavos / 100) : (centavos / 100).toFixed(2);
}
