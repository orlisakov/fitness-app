import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DashboardCoach from './pages/DashboardCoach';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
const originalFetch = global.fetch;
const trainee = { _id: 'trainee-1', fullName: 'מתאמנת לדוגמה', phone: '0500000000' };
const oldMeasurement = { _id: 'measurement-1', traineeId: trainee._id, date: '2026-12-01', BodyWeight: 0, AbdominalCircumference: 90, RMR: 1400, imagePaths: ['uploads/measurements/example.jpg'] };
let records;
beforeEach(() => {
  records = [{ ...oldMeasurement }];
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'PATCH') {
      records[0] = { ...records[0], ...JSON.parse(options.body) };
      return { ok: true, json: async () => records[0] };
    }
    if (options.method === 'POST') return { ok: true, json: async () => ({ _id: 'new-measurement', ...Object.fromEntries(options.body.entries()) }) };
    return { ok: true, json: async () => url.includes('/api/measurements') ? records : [trainee] };
  });
});
afterEach(() => { global.fetch = originalFetch; });

test('edit a history row, save text and below-navel values without uploading photos', async () => {
  render(<DashboardCoach />);
  await screen.findByText(trainee.fullName);
  fireEvent.click(screen.getByRole('button', { name: 'ראה' }));
  await screen.findByRole('heading', { name: /היסטוריית מדידות/ });
  fireEvent.click(screen.getAllByRole('button', { name: 'עריכה' }).at(-1));
  expect(screen.getByRole('heading', { name: /עריכת מדידה/ })).toBeInTheDocument();
  expect(screen.getByLabelText('משקל גוף')).toHaveValue('0');
  expect(screen.getByLabelText('מתחת לטבור')).toHaveValue('');
  expect(screen.queryByText('בחרי קובץ')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('משקל גוף'), { target: { value: 'לא נשקלה' } });
  fireEvent.change(screen.getByLabelText('מתחת לטבור'), { target: { value: '95.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'שמירת שינויים' }));
  await screen.findByRole('heading', { name: /היסטוריית מדידות/ });
  expect(screen.getByText('לא נשקלה')).toBeInTheDocument();
  expect(screen.getByText('95.5')).toBeInTheDocument();
  expect(screen.getByAltText('מדידה')).toHaveAttribute('src', expect.stringContaining('example.jpg'));
  const patch = global.fetch.mock.calls.find(([, options]) => options?.method === 'PATCH');
  expect(patch[0]).toMatch(/\/api\/measurements\/measurement-1$/);
  expect(JSON.parse(patch[1].body)).toMatchObject({ BodyWeight: 'לא נשקלה', BelowNavelCircumference: '95.5', RMR: 1400 });
});

test('a new measurement accepts text and sends the new field in multipart form', async () => {
  render(<DashboardCoach />);
  await screen.findByText(trainee.fullName);
  fireEvent.click(screen.getByRole('button', { name: 'מדידה' }));
  await screen.findByRole('heading', { name: /הוספת מדידות/ });
  fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-12-14' } });
  fireEvent.change(screen.getByLabelText('מתחת לטבור'), { target: { value: 'לא נמדד' } });
  fireEvent.click(screen.getByRole('button', { name: 'שמור מדידה' }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(true));
  const post = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
  expect(post[1].body.get('BelowNavelCircumference')).toBe('לא נמדד');
  expect(post[1].body.get('traineeId')).toBe(trainee._id);
});
