import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';

const open = (override?: (req: ApiRequest) => unknown) => renderAs('u-owner', '/owner/requests', override);

async function section(name: string) {
  const region = within(await screen.findByRole('region', { name }));
  await waitFor(() => expect(region.queryByText('Loading…')).not.toBeInTheDocument());
  return region;
}

async function decide(row: HTMLElement, action: 'Approve' | 'Reject') {
  const user = userEvent.setup();
  await user.click(within(row).getByRole('button', { name: action }));
  await user.click(within(row).getByRole('button', { name: `Yes, ${action.toLowerCase()}` }));
}

const correction = (over: object) => ({
  id: 'c1',
  staffId: 'a',
  staffName: 'Ann',
  date: '2026-12-18',
  clockIn: '2026-12-18T14:00:00.000Z',
  clockOut: '2026-12-18T18:00:00.000Z',
  originalClockIn: null,
  originalClockOut: null,
  dayEntries: [],
  replacedEntries: [],
  reason: 'Why',
  status: 'open',
  createdAt: '2026-12-18T20:00:00.000Z',
  decidedBy: null,
  decidedAt: null,
  ...over,
});

describe('owner corrections', () => {
  const early = { id: 'e1', clockIn: '2026-12-18T00:00:00.000Z', clockOut: '2026-12-18T04:00:00.000Z', autoClosed: false };
  const late = { id: 'e2', clockIn: '2026-12-18T14:10:00.000Z', clockOut: null, autoClosed: false };
  const before = { id: 'e3', clockIn: '2026-12-17T14:00:00.000Z', clockOut: '2026-12-17T15:00:00.000Z', autoClosed: true };

  it('shows the records and requested times in Manila time, with nothing ticked', async () => {
    open((req) =>
      req.path === '/corrections'
        ? [
            correction({ dayEntries: [late] }),
            correction({ id: 'c2', staffName: 'Ben' }),
            correction({ id: 'c3', staffName: 'Cy', dayEntries: [before] }),
          ]
        : undefined,
    );
    const list = await section('Corrections');
    const ann = list.getByRole('row', { name: /Ann/ });
    expect(ann).toHaveTextContent(/Dec 18.*10:10.*, no clock out.*10:00.* – 2:00.*Dec 19/);
    expect(ann).toHaveTextContent(/Sent Dec 19, 2026/);
    expect(list.getByRole('row', { name: /Ben/ })).toHaveTextContent('Nothing recorded');
    expect(list.getByRole('row', { name: /Cy/ })).toHaveTextContent(/Dec 17, 10:00.* – 11:00.*Clocked out automatically/);
    for (const box of list.getAllByRole('checkbox')) expect(box).not.toBeChecked();
  });

  it('says what will be removed and added, and sends only the ticked records', async () => {
    const user = userEvent.setup();
    const { calls } = open((req) => {
      if (req.path === '/corrections') return [correction({ dayEntries: [early, late] })];
      return req.method === 'POST' ? {} : undefined;
    });
    const list = await section('Corrections');
    await user.click(list.getByRole('button', { name: 'Approve' }));
    const confirm = list.getByRole('group', { name: 'Approve' });
    expect(confirm).toHaveTextContent(/Nothing will be removed\. This will be added as a new record: 10:00/);

    const box = list.getByRole('checkbox', { name: /10:10/ });
    await user.click(box);
    expect(confirm).toHaveTextContent(/will be removed: 10:10.*no clock out\. This will be added in its place: 10:00/);
    expect(confirm).not.toHaveTextContent('8:00');
    await user.click(list.getByRole('checkbox', { name: /8:00/ }));
    expect(confirm).toHaveTextContent(/removed: 8:00.*; and 10:10/);
    await user.click(box);

    await user.click(within(confirm).getByRole('button', { name: 'Yes, approve' }));
    await list.findByRole('status');
    expect(calls('POST', '/corrections').map((r) => r.body)).toEqual([{ replaceEntryIds: ['e1'] }]);
  });

  it('shows every replaced record on decided requests', async () => {
    open((req) =>
      req.path === '/corrections'
        ? [
            correction({ status: 'approved', dayEntries: [late], replacedEntries: [before, early] }),
            correction({ id: 'c2', staffName: 'Ben', status: 'rejected', dayEntries: [late] }),
          ]
        : undefined,
    );
    const list = await section('Corrections');
    expect(list.getByRole('row', { name: /Ann/ })).toHaveTextContent(/Dec 17, 10:00.* – 11:00.*8:00.* – 12:00/);
    expect(list.getByRole('row', { name: /Ben/ })).toHaveTextContent('Nothing replaced');
    expect(list.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('approves one and shows what it replaced', async () => {
    const { calls } = open();
    const list = await section('Corrections');
    const row = list.getByRole('row', { name: /I forgot to clock out/ });
    await userEvent.click(within(row).getByRole('checkbox', { name: /7:58/ }));
    await decide(row, 'Approve');
    expect(await list.findByRole('status')).toHaveTextContent('The correction for Sam Staff was approved.');
    await waitFor(() => expect(list.getByText('Already decided (1)')).toBeInTheDocument());
    const decided = list.getByRole('row', { name: /I forgot to clock out/ });
    expect(decided).toHaveTextContent('Approved by Olivia Owner');
    expect(decided).toHaveTextContent(/7:58.* – 12:00/);
    expect(calls('POST', '/corrections')).toHaveLength(1);
  });

  it('explains a conflict plainly, and approves once the record is ticked', async () => {
    const { calls } = open();
    const list = await section('Corrections');
    const bea = () => list.getByRole('row', { name: /Bea Barista/ });
    await decide(bea(), 'Approve');
    expect(await list.findByRole('alert')).toHaveTextContent(
      /overlap a record you did not tick.*Nothing was changed.*still waiting/,
    );
    await waitFor(() => expect(calls('GET', '/corrections')).toHaveLength(2));
    await userEvent.click(within(bea()).getByRole('checkbox', { name: /3:57/ }));
    await decide(bea(), 'Approve');
    expect(await list.findByText('Approved by Olivia Owner', { exact: false })).toBeInTheDocument();
    expect(list.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('can reject a correction', async () => {
    const { calls } = open();
    const list = await section('Corrections');
    await decide(list.getByRole('row', { name: /Bea Barista/ }), 'Reject');
    expect(await list.findByText('Rejected by Olivia Owner', { exact: false })).toBeInTheDocument();
    expect(calls('POST', '/corrections')[0].path).toMatch(/\/reject$/);
  });

  it('reloads the list when someone else already decided', async () => {
    const { calls } = open((req) => {
      if (req.method === 'POST') throw new ApiError(409, 'ALREADY_DECIDED', 'x');
    });
    const list = await section('Corrections');
    await decide(list.getByRole('row', { name: /Bea Barista/ }), 'Reject');
    expect(await list.findByRole('alert')).toHaveTextContent('This request was already approved or rejected');
    await waitFor(() => expect(calls('GET', '/corrections')).toHaveLength(2));
  });
});

describe('owner leave', () => {
  it.each(['Approve', 'Reject'] as const)('can %s a leave request', async (action) => {
    const { calls } = open();
    const list = await section('Leave');
    await decide(list.getByRole('row', { name: /Family event/ }), action);
    const word = action === 'Approve' ? 'approved' : 'rejected';
    expect(await list.findByRole('status')).toHaveTextContent(`The leave request for Bea Barista was ${word}.`);
    expect(calls('POST', '/leave').map((r) => r.path.split('/').at(-1))).toEqual([action.toLowerCase()]);
    expect(await list.findByText('Nothing waiting for you.')).toBeInTheDocument();
  });

  it('shows leave even when corrections cannot be loaded', async () => {
    open((req) => {
      if (req.path === '/corrections') throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    expect((await section('Leave')).getByText('Family event.')).toBeInTheDocument();
    expect(await (await section('Corrections')).findByRole('alert')).toHaveTextContent(/Cannot reach the server/);
  });
});
