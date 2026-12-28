import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';

const open = (override?: (req: ApiRequest) => unknown, path = 'documents') => renderAs('u-owner', `/owner/${path}`, override);
const editor = async (name = 'Non-Disclosure Agreement') => within(await screen.findByRole('region', { name }));

type Editor = Awaited<ReturnType<typeof editor>>;
const type = (nda: Editor, text: string) => fireEvent.change(nda.getByLabelText('Text'), { target: { value: text } });
const askPublish = (nda: Editor) => fireEvent.click(nda.getByRole('button', { name: 'Publish Non-Disclosure Agreement' }));
const yes = (nda: Editor) => fireEvent.click(nda.getByRole('button', { name: 'Yes, publish' }));

const copy = {
  id: 'sig-1',
  staffId: 'u-inactive',
  staffName: 'Ian Inactive',
  type: 'nda',
  version: 1,
  title: 'NDA',
  text: 'Secret <i>x</i>',
  fullName: 'Ian Reyes',
  address: 'Cebu City',
  signature: 'iVBORw0KGgo=',
  signedAt: '2027-01-10T01:00:00Z',
};

describe('publishing', () => {
  it('shows unfilled brackets and unknown fill-ins, and sends nothing until they are gone', async () => {
    const { calls } = open();
    const nda = await editor();
    expect(nda.getByText('Not published')).toBeInTheDocument();
    expect(nda.getByRole('listitem')).toHaveTextContent('[Café legal name]');
    askPublish(nda);
    expect(nda.getByRole('alert')).toHaveTextContent('[Café legal name]');
    type(nda, 'Pay {{salary}} to {{name}}');
    expect(nda.queryByRole('listitem')).not.toBeInTheDocument();
    askPublish(nda);
    expect(nda.getByRole('alert')).toHaveTextContent('{{salary}}');
    expect(nda.queryByRole('button', { name: 'Yes, publish' })).not.toBeInTheDocument();
    expect(calls('PUT', '/documents')).toHaveLength(0);
  });

  it('warns about clocking in, publishes, and offers the sign-again tick from then on', async () => {
    const { calls } = open();
    const nda = await editor();
    type(nda, 'Between us and {{name}}');
    expect(nda.queryByRole('checkbox')).not.toBeInTheDocument();
    askPublish(nda);
    expect(nda.getByText(/staff who have not signed cannot clock in/)).toBeInTheDocument();
    expect(calls('PUT', '/documents')).toHaveLength(0);
    yes(nda);
    expect(await nda.findByRole('status')).toHaveTextContent('published as version 1');
    expect(await nda.findByText(/^Version 1, published/)).toBeInTheDocument();

    fireEvent.click(await nda.findByRole('checkbox', { name: /sign again/ }));
    askPublish(nda);
    expect(nda.getByText(/Everyone must sign this new version/)).toBeInTheDocument();
    yes(nda);
    expect(await nda.findByText(/^Version 2, published/)).toBeInTheDocument();
    expect(nda.getByRole('checkbox')).not.toBeChecked();
    expect(calls('PUT', '/documents/nda').map((r) => (r.body as { requireResign: boolean }).requireResign)).toEqual([false, true]);
    const list = within(screen.getByRole('table', { name: 'Who has signed' }));
    expect(list.getAllByText('Needs to sign')).toHaveLength(2);
  });

  it('keeps the typed text when the answer is lost, and claims nothing', async () => {
    open((req) => {
      if (req.method === 'PUT') throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    const nda = await editor();
    type(nda, 'My own text');
    askPublish(nda);
    yes(nda);
    expect(await nda.findByRole('alert')).toHaveTextContent(/may or may not be published. Your text is still here/);
    expect(nda.getByLabelText('Text')).toHaveValue('My own text');
    expect(nda.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows what the server refused', async () => {
    open((req) => {
      if (req.method === 'PUT') throw new ApiError(400, 'VALIDATION_ERROR', 'Unknown fill-in {{x}}');
    });
    const nda = await editor();
    type(nda, 'Text');
    askPublish(nda);
    yes(nda);
    expect(await nda.findByRole('alert')).toHaveTextContent('Not published. Unknown fill-in {{x}}');
  });
});

describe('who has signed', () => {
  it('shows signed and needs to sign, with version and Manila time', async () => {
    const row = { staffId: 'a', staffName: 'Ana', type: 'contract', status: 'signed', version: 1, signedAt: '2027-01-10T01:00:00Z' };
    open((req) =>
      req.path === '/signatures/status'
        ? [
            row,
            { ...row, type: 'nda', status: 'needs_to_sign' },
            { ...row, staffId: 'b', staffName: 'Ben', status: 'needs_to_sign', version: null, signedAt: null },
          ]
        : undefined,
    );
    const table = within(await screen.findByRole('table', { name: 'Who has signed' }));
    const [, signed, again, never] = table.getAllByRole('row');
    expect(signed).toHaveTextContent(/Ana.*Employment Agreement.*Signed.*Version 1, Jan 10, 2027.*9:00/);
    expect(again).toHaveTextContent(/Non-Disclosure Agreement.*Needs to sign.*Signed before: Version 1/);
    expect(never).toHaveTextContent(/Ben.*Needs to sign$/);
  });

  it('shows an error with a retry, never an empty list', async () => {
    let fail = true;
    open((req) => {
      if (req.path === '/signatures/status' && fail) throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    const section = within(await screen.findByRole('region', { name: 'Who has signed' }));
    expect(await section.findByRole('alert')).toHaveTextContent(/Cannot reach the server/);
    expect(section.queryByText(/Nobody to show/)).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(section.getByRole('button', { name: 'Try again' }));
    expect(await section.findByText(/Nobody to show yet/)).toBeInTheDocument();
  });
});

describe('signed copies', () => {
  it('opens and prints the copy of someone inactive, with a blank line for the cafe', async () => {
    window.print = vi.fn();
    const user = userEvent.setup();
    const { calls } = open((req) => (req.path.startsWith('/signatures?') ? [copy] : undefined));
    const section = within(await screen.findByRole('region', { name: 'Signed copies' }));
    await section.findByRole('option', { name: 'Ian Inactive (inactive)' });
    await user.selectOptions(section.getByLabelText('Staff member'), 'u-inactive');
    await user.click(await section.findByRole('link', { name: 'NDA, version 1' }));
    const paper = await screen.findByRole('article', { name: 'NDA, signed copy' });
    expect(paper).toHaveTextContent(/Version 1.*Secret <i>x<\/i>.*Ian Reyes.*Cebu City.*Jan 10, 2027.*9:00.*For the cafe/);
    expect(paper.querySelector('i')).toBeNull();
    expect(paper.querySelector('button, a')).toBeNull();
    expect(calls('GET', '/signatures?')[0].path).toBe('/signatures?staffId=u-inactive');
    await user.click(screen.getByRole('button', { name: 'Print or save as PDF' }));
    expect(window.print).toHaveBeenCalledOnce();
  });
});

describe('job details', () => {
  const manage = async (override?: (req: ApiRequest) => unknown) => {
    const view = open(override, 'staff');
    fireEvent.click(await screen.findByRole('button', { name: 'Manage Sam Staff' }));
    return view;
  };

  it('starts empty, saves, and is still there after opening it again', async () => {
    const { calls } = await manage();
    expect(await screen.findByLabelText('Position')).toHaveValue('');
    expect(screen.getByLabelText('Employment type')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Position'), { target: { value: ' Barista ' } });
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-01-16' } });
    fireEvent.change(screen.getByLabelText('Employment type'), { target: { value: 'part-time' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save job details' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Job details saved for Sam Staff.');
    expect(calls('PUT', '/staff/u-staff/employment')[0].body).toEqual({
      position: 'Barista',
      startDate: '2027-01-16',
      employmentType: 'part-time',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Manage Sam Staff' }));
    expect(await screen.findByLabelText('Position')).toHaveValue('Barista');
    expect(screen.getByLabelText('Start date')).toHaveValue('2027-01-16');
    expect(screen.getByLabelText('Employment type')).toHaveValue('part-time');
  });

  it('hides the form when the details cannot be loaded, so nothing is wiped', async () => {
    await manage((req) => {
      if (req.path.endsWith('/employment')) throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    expect(await screen.findByRole('button', { name: 'Load job details again' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Position')).not.toBeInTheDocument();
  });
});

describe('punches held for a missing signature', () => {
  it('explains both punches in plain words', async () => {
    const held = {
      id: '1',
      staffId: 'a',
      staffName: 'Ben',
      action: 'in',
      punchedAt: '2027-01-10T00:00:00Z',
      receivedAt: '2027-01-10T00:00:00Z',
      deviceId: 'd',
      reason: 'NOT_SIGNED',
      flags: [],
      status: 'open',
      decidedBy: null,
      decidedAt: null,
    };
    open(
      (req) => (req.path === '/punch-issues' ? [held, { ...held, id: '2', action: 'out', punchedAt: '2027-01-10T09:00:00Z' }] : undefined),
      'punch-issues',
    );
    expect(await screen.findByRole('row', { name: /Clock in/ })).toHaveTextContent(
      'This person had not signed, or an earlier punch of theirs was still waiting for review. You can approve it even if they have not signed.',
    );
    await waitFor(() =>
      expect(screen.getByRole('row', { name: /Clock out/ })).toHaveTextContent(
        'An earlier punch of theirs was still waiting for review, so this one was saved for review too. Check the earlier one first.',
      ),
    );
  });
});
