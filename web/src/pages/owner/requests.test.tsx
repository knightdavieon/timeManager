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
  reason: 'Why',
  status: 'open',
  createdAt: '2026-12-18T20:00:00.000Z',
  decidedBy: null,
  decidedAt: null,
  ...over,
});

describe('owner corrections', () => {
  it('shows original and requested times in Manila time', async () => {
    open((req) =>
      req.path === '/corrections'
        ? [
            correction({ originalClockIn: '2026-12-18T14:10:00.000Z' }),
            correction({ id: 'c2', staffName: 'Ben' }),
            correction({
              id: 'c3',
              staffName: 'Cy',
              originalClockIn: '2026-12-17T14:00:00.000Z',
              originalClockOut: '2026-12-17T15:00:00.000Z',
            }),
          ]
        : undefined,
    );
    const list = await section('Corrections');
    const ann = list.getByRole('row', { name: /Ann/ });
    expect(ann).toHaveTextContent(/Dec 18.*10:10.*, no clock out.*10:00.* – 2:00.*Dec 19/);
    expect(ann).toHaveTextContent(/Sent Dec 19, 2026/);
    expect(list.getByRole('row', { name: /Ben/ })).toHaveTextContent('Nothing recorded');
    expect(list.getByRole('row', { name: /Cy/ })).toHaveTextContent(/Dec 17, 10:00.* – 11:00/);
  });

  it('approves one and changes the timesheet entry', async () => {
    const { calls } = open();
    const list = await section('Corrections');
    await decide(list.getByRole('row', { name: /I forgot to clock out/ }), 'Approve');
    expect(await list.findByRole('status')).toHaveTextContent('The correction for Sam Staff was approved.');
    await waitFor(() => expect(list.getByText('Already decided (1)')).toBeInTheDocument());
    expect(list.getByRole('row', { name: /I forgot to clock out/ })).toHaveTextContent('Approved by Olivia Owner');
    expect(calls('POST', '/corrections')).toHaveLength(1);
  });

  it('explains a conflict plainly and keeps the request open', async () => {
    open();
    const list = await section('Corrections');
    await decide(list.getByRole('row', { name: /Bea Barista/ }), 'Approve');
    expect(await list.findByRole('alert')).toHaveTextContent(
      /overlap other hours already recorded.*Nothing was changed.*still waiting/,
    );
    const bea = list.getByRole('row', { name: /Bea Barista/ });
    await decide(bea, 'Reject');
    expect(await list.findByText('Rejected by Olivia Owner', { exact: false })).toBeInTheDocument();
    expect(list.queryByRole('alert')).not.toBeInTheDocument();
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
