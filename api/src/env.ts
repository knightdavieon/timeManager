import 'dotenv/config';

// Must match the JWT_SECRET value in .env.example.
const PLACEHOLDER_JWT_SECRET = 'change-me-to-a-long-random-string';
const MIN_JWT_SECRET_LENGTH = 32;

/** Returns the secret, or throws if it is unsafe. Errors must never include the value. */
export function checkJwtSecret(secret: string | undefined, nodeEnv: string | undefined): string {
  const trimmed = secret?.trim();
  if (!secret || !trimmed) throw new Error('JWT_SECRET is missing. Set it in .env (see .env.example).');
  if (nodeEnv === 'test') return secret;
  if (trimmed === PLACEHOLDER_JWT_SECRET) {
    throw new Error('JWT_SECRET is still the example placeholder. Set it to a long random string.');
  }
  if (trimmed.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET is too short. Use at least ${MIN_JWT_SECRET_LENGTH} characters.`);
  }
  return secret;
}

/** Telegram settings for clock-out alerts, or null (alerts off) if either one is unset. */
export function parseTelegram(token: string | undefined, chatIds: string | undefined) {
  const ids = [...new Set((chatIds ?? '').split(',').map((id) => id.trim()).filter(Boolean))];
  return token?.trim() && ids.length ? { token: token.trim(), chatIds: ids } : null;
}

export const env = {
  jwtSecret: checkJwtSecret(process.env.JWT_SECRET, process.env.NODE_ENV),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  host: process.env.HOST?.trim() || '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
  telegram: parseTelegram(process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_CHAT_IDS),
};
