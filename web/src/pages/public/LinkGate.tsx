import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ApiError, createApi, type Api } from '../../api';
import type { Transport } from '../../api/transport';
import { Brand } from '../../branding/Logo';
import { ErrorText } from '../../components/ErrorText';

export type LinkProblem = 'LINK_INVALID' | 'LINK_EXPIRED' | 'LINK_USED' | 'LINK_CANCELLED';

const PROBLEMS: readonly string[] = ['LINK_INVALID', 'LINK_EXPIRED', 'LINK_USED', 'LINK_CANCELLED'] satisfies LinkProblem[];

export const linkProblem = (err: unknown): LinkProblem | null =>
  err instanceof ApiError && PROBLEMS.includes(err.code) ? (err.code as LinkProblem) : null;

interface Props {
  transport: Transport;
  title: string;
  messages: Record<LinkProblem, string>;
  /** The form. It calls `onEnded` when the link stopped working in the meantime. */
  children: (link: { api: Api; token: string; onEnded: (problem: LinkProblem) => void }) => ReactNode;
}

function Checked({ token, api, messages, children }: Omit<Props, 'transport' | 'title'> & { api: Api; token: string }) {
  const [state, setState] = useState<'checking' | 'works' | 'unclear' | 'limited' | LinkProblem>(
    token ? 'checking' : 'LINK_INVALID',
  );
  /** The link ended while the form was open, so what was typed is lost. */
  const [typed, setTyped] = useState(false);

  // Opening a link never uses it up, so checking again is safe.
  useEffect(() => {
    if (state !== 'checking') return;
    let current = true;
    api.checkLink(token).then(
      () => current && setState('works'),
      (err: unknown) => {
        if (!current) return;
        const limited = err instanceof ApiError && err.code === 'TOO_MANY_ATTEMPTS';
        setState(linkProblem(err) ?? (limited ? 'limited' : 'unclear'));
      },
    );
    return () => {
      current = false;
    };
  }, [api, token, state]);

  if (state === 'checking') return <p className="muted">Checking your link…</p>;
  if (state === 'works') {
    return children({
      api,
      token,
      onEnded: (problem) => {
        setTyped(true);
        setState(problem);
      },
    });
  }
  if (state === 'unclear' || state === 'limited') {
    return (
      <>
        <ErrorText>
          {state === 'limited'
            ? 'Too many links that do not work were opened from here. Wait 15 minutes, then try again.'
            : 'Your link could not be checked. Check your connection and try again. Your link is not used up.'}
        </ErrorText>
        <button type="button" onClick={() => setState('checking')}>
          Try again
        </button>
      </>
    );
  }
  return (
    <>
      <ErrorText>{messages[state]}</ErrorText>
      {typed && <p>What you typed just now was not saved.</p>}
    </>
  );
}

/**
 * A page opened from a link, without a login. The secret stays after the "#", which browsers do not
 * send. It goes to the server only in the body of a request, and is never stored or logged here.
 */
export function LinkGate({ transport, title, messages, children }: Props) {
  const token = useLocation().hash.slice(1);
  const api = useMemo(() => createApi(transport), [transport]);
  return (
    <main className="login-wrap">
      <div className="card login join">
        <Brand />
        <h1>{title}</h1>
        {/* Another link opened in the same tab starts from the beginning. */}
        <Checked key={token} token={token} api={api} messages={messages}>
          {children}
        </Checked>
      </div>
    </main>
  );
}
