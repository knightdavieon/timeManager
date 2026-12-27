import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, type MyDocument, type SignedDocument } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { drawSignature, FAKE_PNG, fakeCanvas, signatureBox } from '../../test/drawSignature';
import { renderAs } from '../../test/renderApp';

beforeEach(() => {
  fakeCanvas();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const doc = (over: Partial<MyDocument> = {}): MyDocument => ({
  type: 'contract',
  title: 'Employment Agreement',
  text: 'Rate 650.00\n<b>Pay</b>',
  version: 1,
  revision: 'r1',
  missing: [],
  status: 'to_sign',
  signedAt: null,
  ...over,
});
const nda = (over: Partial<MyDocument> = {}) =>
  doc({ type: 'nda', title: 'Non-Disclosure Agreement', text: 'Keep recipes secret', revision: 'n1', ...over });
const copy: SignedDocument = {
  id: 'sig-1',
  staffId: 'u-staff',
  staffName: 'Sam Staff',
  type: 'contract',
  version: 1,
  title: 'Employment Agreement',
  text: 'Rate 650.00\n<b>Pay</b>',
  fullName: 'Samuel Santos',
  address: 'Cebu City',
  signature: FAKE_PNG,
  signedAt: '2027-01-10T01:00:00Z',
};

/** `state` is what the server holds, and `onSign` answers each try. */
function open(docs: MyDocument[], onSign: (state: { docs: MyDocument[]; copies: SignedDocument[] }) => unknown = () => undefined, path = '/staff/documents') {
  const state = { docs, copies: [] as SignedDocument[] };
  const view = renderAs('u-staff', path, async (req: ApiRequest) => {
    if (req.path === '/me/documents') return structuredClone(state.docs);
    if (req.path === '/me/signatures') return structuredClone(state.copies);
    if (req.path.endsWith('/sign')) return (await onSign(state)) ?? 'ok';
  });
  return { ...view, state, sent: () => view.calls('POST', '/me/documents') };
}

const confirm = () => fireEvent.click(screen.getByRole('button', { name: 'Confirm and sign' }));

async function fill() {
  fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: ' Samuel Santos ' } });
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Cebu City' } });
  fireEvent.click(screen.getByLabelText('I agree'));
  drawSignature();
}

describe('where staff land', () => {
  it('opens the documents while there is something to sign, with shifts and hours in the menu', async () => {
    open([doc({ status: 'signed' }), nda()], undefined, '/');
    expect(await screen.findByRole('heading', { name: 'My documents' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('link', { name: 'My shifts' }));
    expect(await screen.findByRole('heading', { name: 'My shifts' })).toBeInTheDocument();
  });

  it('opens the shifts when everything is signed, or when the check fails', async () => {
    const { unmount } = open([doc({ status: 'signed' })], undefined, '/');
    expect(await screen.findByRole('heading', { name: 'My shifts' })).toBeInTheDocument();
    unmount();
    renderAs('u-staff', '/', (req) => {
      if (req.path === '/me/documents') throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    expect(await screen.findByRole('heading', { name: 'My shifts' })).toBeInTheDocument();
  });

  it('never asks an owner', async () => {
    const { calls } = renderAs('u-owner', '/');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(calls('GET', '/me/documents')).toHaveLength(0);
  });
});

describe('signing', () => {
  it('shows the text as typed, says what is missing, and sends nothing until complete', async () => {
    const { container, sent } = open([doc()]);
    expect(await screen.findByText(/<b>Pay<\/b>/)).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
    confirm();
    expect(screen.getByRole('alert')).toHaveTextContent(/full name.*address.*I agree.*draw your signature/);
    await fill();
    fireEvent.click(screen.getByLabelText('I agree'));
    confirm();
    expect(screen.getByRole('alert')).toHaveTextContent('Not sent yet. Please tick “I agree”.');
    expect(sent()).toHaveLength(0);
  });

  it('clears the signature, ignores a stray dot, and accepts a new drawing', async () => {
    const { sent } = open([doc()]);
    await fill();
    const before = signatureBox();
    fireEvent.click(screen.getByRole('button', { name: 'Clear signature' }));
    expect(signatureBox()).not.toBe(before);
    drawSignature({ clientX: 11, clientY: 10 });
    confirm();
    expect(screen.getByRole('alert')).toHaveTextContent('Not sent yet. Please draw your signature.');
    drawSignature();
    confirm();
    await waitFor(() => expect(sent()).toHaveLength(1));
  });

  it('refuses a picture over the limit before sending it', async () => {
    fakeCanvas(FAKE_PNG + 'A'.repeat(300_000));
    const { sent } = open([doc()]);
    await fill();
    confirm();
    expect(screen.getByRole('alert')).toHaveTextContent(/too large/);
    expect(sent()).toHaveLength(0);
  });

  it('sends once on a double tap, claims nothing while waiting, then moves to the next document', async () => {
    let answer!: () => void;
    const { sent } = open([doc(), nda()], (state) =>
      new Promise<void>((resolve) => {
        answer = () => {
          state.docs = [doc({ status: 'signed', signedAt: copy.signedAt }), nda()];
          state.copies = [copy];
          resolve();
        };
      }),
    );
    await fill();
    const button = screen.getByRole('button', { name: 'Confirm and sign' });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(screen.getByRole('form', { name: 'Sign Employment Agreement' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled());
    // Leaving this document now would hide what happened to the signature.
    expect(screen.getByRole('button', { name: 'Read Non-Disclosure Agreement' })).toBeDisabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      path: '/me/documents/contract/sign',
      body: { version: 1, revision: 'r1', fullName: 'Samuel Santos', address: 'Cebu City', signature: FAKE_PNG },
    });
    answer();
    expect(await screen.findByRole('status')).toHaveTextContent('Employment Agreement: signed.');
    expect(screen.getByRole('status')).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Documents' })).toHaveTextContent(/Signed Jan 10, 2027.*9:00/);
    expect(screen.getByText('Keep recipes secret')).toBeInTheDocument();
    expect(screen.getByLabelText('Full name')).toHaveValue(' Samuel Santos ');
    expect(screen.getByLabelText('I agree')).not.toBeChecked();
  });

  it('keeps everything after a lost answer, and shows it as signed when the retry finds it saved', async () => {
    let tries = 0;
    const { sent } = open([doc()], (state) => {
      if (++tries === 1) throw new ApiError(0, 'NETWORK_ERROR', 'x');
      state.docs = [doc({ status: 'signed', signedAt: copy.signedAt })];
      throw new ApiError(409, 'ALREADY_SIGNED', 'x');
    });
    await fill();
    confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not confirm your signature/);
    expect(screen.getByLabelText('I agree')).toBeChecked();
    confirm();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('you already signed this'));
    expect(sent()[1].body).toEqual(sent()[0].body);
    expect(screen.queryByRole('button', { name: 'Confirm and sign' })).not.toBeInTheDocument();
  });

  it('shows the new text when it changed, and asks for a new tick and signature', async () => {
    let tries = 0;
    const { sent } = open([doc(), nda()], (state) => {
      if (++tries > 1) return;
      state.docs = [doc({ text: 'Rate 600.00', revision: 'r2' }), nda()];
      throw new ApiError(409, 'VERSION_CHANGED', 'x');
    });
    await fill();
    confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent(/text changed.*signature was not saved/);
    expect(screen.getByText('Rate 600.00')).toBeInTheDocument();
    expect(screen.queryByText(/650\.00/)).not.toBeInTheDocument();
    confirm();
    expect(screen.getAllByRole('alert')[1]).toHaveTextContent(/tick “I agree”, draw your signature/);
    expect(sent()).toHaveLength(1);
    await fill();
    confirm();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1].body).toMatchObject({ revision: 'r2' });
  });

  it('does not offer the old text when the new one cannot be loaded', async () => {
    let fail = false;
    renderAs('u-staff', '/staff/documents', (req) => {
      if (req.path.endsWith('/sign')) {
        fail = true;
        throw new ApiError(409, 'VERSION_CHANGED', 'x');
      }
      if (req.path !== '/me/documents') return;
      if (fail) throw new ApiError(0, 'NETWORK_ERROR', 'x');
      return [doc()];
    });
    await fill();
    confirm();
    expect(await screen.findByText(/Cannot reach the server/)).toBeInTheDocument();
    expect(screen.queryByText(/Rate 650/)).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Rate 650/)).toBeInTheDocument();
  });

  it('opens a document with a missing detail but does not let it be signed', async () => {
    open([doc({ text: 'Start: not set yet', missing: ['startDate'] }), nda()]);
    expect(await screen.findByText('Keep recipes secret')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Read Employment Agreement' }));
    expect(screen.getByText('Start: not set yet')).toBeInTheDocument();
    expect(screen.getByText(/Not set yet: start date\. Ask the owner/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm and sign' })).not.toBeInTheDocument();
  });
});

describe('my signed copies', () => {
  it('opens the exact signed copy, without a line for the cafe', async () => {
    const view = open([doc({ status: 'signed', signedAt: copy.signedAt, text: 'New text' })]);
    view.state.copies = [copy];
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Employment Agreement, version 1' }));
    const paper = within(await screen.findByRole('article'));
    expect(paper.getByText(/Rate 650\.00/)).toHaveTextContent('<b>Pay</b>');
    expect(paper.getByText('Samuel Santos')).toBeInTheDocument();
    expect(paper.getByText('Cebu City')).toBeInTheDocument();
    expect(paper.getByText(/Jan 10, 2027.*9:00/)).toBeInTheDocument();
    expect(paper.getByRole('img', { name: 'Signature of Samuel Santos' })).toHaveAttribute('src', `data:image/png;base64,${FAKE_PNG}`);
    expect(screen.queryByText(/For the cafe/)).not.toBeInTheDocument();
  });
});
