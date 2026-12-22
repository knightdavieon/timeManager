/** The kiosk's device token. Kept apart from the staff/owner login token and never rendered or logged. */
const KEY = 'tm.deviceToken';

export const deviceTokenStore = {
  get: (): string | null => localStorage.getItem(KEY),
  set: (token: string) => localStorage.setItem(KEY, token),
  clear: () => localStorage.removeItem(KEY),
};
