/** From API_CONTRACT.md. */
export const MIN_PASSWORD = 8;
/** Personal details, as the contract limits them. */
export const MAX_NAME = 100;
export const MAX_ADDRESS = 300;
/** Longest date range for bulk shift changes, counting both ends. */
export const MAX_BULK_DAYS = 184;
export const MAX_LOGO_BYTES = 1024 * 1024;
/** The contract says 200 KB. Counted as 200,000 bytes, which is under the limit either way. */
export const MAX_SIGNATURE_BYTES = 200_000;
