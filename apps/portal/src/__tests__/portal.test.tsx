import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App, parseRoute } from '../App';
import { authFetch, tokens } from '../api';
import { AuthProvider } from '../auth';
import { amount } from '../data';
import { Patient } from '../pages/Patient';
import { Review } from '../pages/Review';

type Handler = (req: Request) => unknown;
let routes: Record<string, Handler> = {};
const sent: Request[] = [];

function reply(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  sessionStorage.clear();
  routes = {};
  sent.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      sent.push(req.clone());
      const path = new URL(req.url).pathname;
      const key = `${req.method} ${path}`;
      const h = routes[key];
      if (!h) return reply({ code: 'not_found', message: `no mock for ${key}` }, 404);
      const out = await h(req);
      return out instanceof Response ? out : reply(out);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const user = (role: string) => ({
  user_id: 'u',
  name: 'Dr. Mona',
  email: 'mona@clinic.example',
  role,
  date_of_birth: null,
  created_at: '2026-12-20T10:00:00Z',
});
const signedIn = (role: string) => ({
  access_token: 'a',
  refresh_token: 'r',
  token_type: 'bearer',
  expires_in: 900,
  user: user(role),
});

describe('basics', () => {
  it('reads the address', () => {
    expect(parseRoute('#/queue')).toEqual({ page: 'queue' });
    expect(parseRoute('#/patient/p1')).toEqual({ page: 'patient', patient: 'p1' });
    expect(parseRoute('#/patient/p1/suggestion/r1')).toEqual({ page: 'review', patient: 'p1', rec: 'r1' });
    expect(parseRoute('')).toEqual({ page: 'patients' });
  });

  it('keeps unknown as unknown', () => {
    expect(amount({ key: 'x', label: 'Sodium', unit: 'mg', value: null, complete: false })).toBe('unknown');
    expect(amount({ key: 'x', label: 'Sodium', unit: 'mg', value: 412.4, complete: false })).toBe('at least 412 mg');
  });

  it('refreshes the sign-in once after a 401 and retries', async () => {
    tokens.set({ access: 'old', refresh: 'r1' });
    let calls = 0;
    routes['GET /api/v1/dietitian/me'] = (req) =>
      req.headers.get('Authorization') === 'Bearer new' ? { name: 'x' } : reply({ code: 'unauthorized' }, 401);
    routes['POST /api/v1/auth/refresh'] = () => {
      calls += 1;
      return { access_token: 'new', refresh_token: 'r2' };
    };
    const r = await authFetch()('http://localhost:8000/api/v1/dietitian/me');
    expect(r.status).toBe(200);
    expect(calls).toBe(1);
    expect(tokens.get()).toEqual({ access: 'new', refresh: 'r2' });
  });
});

describe('sign in', () => {
  it('turns away a personal account and closes its session', async () => {
    routes['POST /api/v1/auth/login'] = () => signedIn('user');
    routes['POST /api/v1/auth/logout'] = () => reply(null, 204);
    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );
    await userEvent.type(screen.getByLabelText('Email address'), 'person@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'long-password-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringMatching(/for dietitians/));
    expect(sent.some((r) => r.url.endsWith('/auth/logout'))).toBe(true);
    expect(tokens.get()).toBeNull();
  });

  it('says the licence is not verified when creating an account', async () => {
    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Create a dietitian account/ }));
    expect(screen.getByText(/does not verify it/)).toBeTruthy();
  });
});

const patient = {
  patient_id: 'p1',
  name: 'Rawan',
  scopes: ['meals', 'recommendations'],
  shared_since: '2026-12-20T10:00:00Z',
  waiting: 1,
};

describe('a person', () => {
  it('shows only the parts that are shared, read-only', async () => {
    routes['GET /api/v1/dietitian/patients'] = () => [patient];
    routes['GET /api/v1/dietitian/patients/p1/meals'] = () => [];
    render(<Patient id="p1" />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Meals', 'Suggestions']);
    expect(await screen.findByText('No meals in the last 30 days.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /edit|delete|save/i })).toBeNull();
  });

  it('says so when the sharing has ended', async () => {
    routes['GET /api/v1/dietitian/patients'] = () => [];
    render(<Patient id="p1" />);
    expect(await screen.findByText(/does not share anything with you/)).toBeTruthy();
  });
});

const rec = {
  recommendation_id: 'r1',
  status: 'RELEASED',
  created_at: '2026-12-20T10:00:00Z',
  local_date: '2026-12-20',
  meal_type: 'lunch',
  twin_version: 4,
  message: null,
  fix: null,
  outdated_reason: null,
  alternative_to: null,
  revision_of: null,
  review: null,
  checked_meal: 'Koshari',
  meal: {
    catalogue_meal_id: 'm1',
    name: 'Koshari',
    name_ar: 'كشري',
    items: [{ food_id: 'rice', name: 'White rice', grams: 100, fdc_id: '1', food_name: 'Rice' }],
    totals: {
      complete: true,
      nutrients: [{ key: 'energy_kcal', label: 'Energy', unit: 'kcal', value: 640, complete: true }],
    },
  },
  checks: [
    {
      check_type: 'allergies',
      result: 'PASSED',
      text: 'No recorded allergen.',
      rule: null,
      rule_text: null,
      sources: [],
      queries_run: 1,
    },
  ],
  limitations: [],
};

describe('review', () => {
  beforeEach(() => {
    routes['GET /api/v1/dietitian/patients/p1/recommendations/r1'] = () => rec;
    routes['GET /api/v1/dietitian/ingredients'] = () => [
      { food_id: 'rice', name: 'White rice', category: null, usual_grams: 100 },
      { food_id: 'tahini', name: 'Tahini', category: null, usual_grams: 15 },
    ];
  });

  it('shows the checks and their twin version, and no verdict', async () => {
    render(<Review patient="p1" rec="r1" />);
    expect(await screen.findByText('Checked on version 4 of their twin')).toBeTruthy();
    expect(screen.getByText('Passed')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\bsafe\b/i);
  });

  it('sends an approval with its reason and a retry key', async () => {
    let body: unknown;
    let key: string | null = null;
    routes['POST /api/v1/dietitian/patients/p1/recommendations/r1/review'] = async (req) => {
      body = await req.json();
      key = req.headers.get('Idempotency-Key');
      return { ...rec, review: { decision: 'approve', reason: 'Good', reviewer_name: 'Dr. Mona' } };
    };
    render(<Review patient="p1" rec="r1" />);
    await userEvent.type(await screen.findByLabelText(/Reason/), 'Good balance');
    await userEvent.click(screen.getByRole('button', { name: 'Save review' }));
    await waitFor(() => expect(body).toEqual({ decision: 'approve', reason: 'Good balance', meal: null }));
    expect(key).toMatch(/^[0-9a-f]{32}$/);
  });

  it('offers only a proposal when no meal passed the checks', async () => {
    routes['GET /api/v1/dietitian/patients/p1/recommendations/r1'] = () => ({
      ...rec,
      status: 'WITHHELD',
      meal: null,
      message: 'Every meal goes over your sodium level today.',
    });
    render(<Review patient="p1" rec="r1" />);
    expect(await screen.findByRole('heading', { name: 'Propose a meal' })).toBeTruthy();
    expect(screen.getByText('Every meal goes over your sodium level today.')).toBeTruthy();
    expect(screen.queryByLabelText('Approve')).toBeNull();
    expect(screen.getByLabelText('Name of the meal')).toBeTruthy();
  });

  it('shows why a changed meal was blocked, and sends nothing to the person', async () => {
    routes['POST /api/v1/dietitian/patients/p1/recommendations/r1/review'] = async (req) => {
      const b = (await req.json()) as { meal: { items: { food_id: string; grams: number }[] } };
      expect(b.meal.items).toEqual([
        { food_id: 'rice', grams: 100 },
        { food_id: 'tahini', grams: 100 },
      ]);
      return reply(
        {
          code: 'revision_blocked',
          message: 'The changed meal did not pass: Tahini is linked to your recorded Sesame allergy.',
        },
        409,
      );
    };
    render(<Review patient="p1" rec="r1" />);
    await userEvent.click(await screen.findByLabelText('Change the meal'));
    await userEvent.click(screen.getByRole('button', { name: 'Add a food' }));
    const selects = screen.getAllByRole('combobox');
    await waitFor(() => expect(selects[1].querySelectorAll('option').length).toBe(3));
    await userEvent.selectOptions(selects[1], 'tahini');
    await userEvent.type(screen.getByLabelText(/Reason/), 'More protein');
    await userEvent.click(screen.getByRole('button', { name: 'Save review' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Sesame/);
  });
});
