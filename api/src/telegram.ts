const TIMEOUT_MS = 30_000; // longer than fetch's own 10 second limit for connecting

/**
 * failed: certainly not delivered, so it can be sent again. unsure: it may have been delivered,
 * for example when the connection broke while waiting for the answer.
 */
export type SendResult = 'sent' | 'failed' | 'unsure';
export type Sender = (chatId: string, text: string) => Promise<SendResult>;

/** True if the error came from looking up or connecting to the server, before anything was sent. */
function neverConnected(err: unknown): boolean {
  const cause = err instanceof Error ? (err.cause as { code?: string; syscall?: string } | undefined) : undefined;
  return (
    cause instanceof AggregateError || // every address of the server was tried
    cause?.syscall === 'connect' ||
    cause?.syscall === 'getaddrinfo' ||
    cause?.code === 'UND_ERR_CONNECT_TIMEOUT'
  );
}

/** The URL contains the token, and fetch errors can contain the URL: never log either. */
export function telegramSender(token: string): Sender {
  return async (chatId, text) => {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const { ok } = (await res.json()) as { ok?: unknown };
      if (ok === true) return 'sent';
      if (ok !== false) return 'unsure';
      console.error(`Telegram refused an alert (HTTP ${res.status}), will retry. See "Clock-out alerts" in README.md`);
      return 'failed';
    } catch (err) {
      const result = neverConnected(err) ? 'failed' : 'unsure';
      console.error(
        result === 'failed'
          ? 'Telegram could not be reached, will retry the alert'
          : 'No clear answer from Telegram. The alert may have been delivered, so it is not sent again',
      );
      return result;
    }
  };
}
