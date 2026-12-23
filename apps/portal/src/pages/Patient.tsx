import { useState } from 'react';

import { api, unwrap } from '../api';
import { SCOPE_LABEL, amount, pick, useLoad, when } from '../data';

type Scope = 'profile' | 'meals' | 'daily_records' | 'medications' | 'recommendations';
const p = (id: string) => ({ params: { path: { patient_id: id } } });
const STATUS: Record<string, string> = {
  RELEASED: 'Released',
  WITHHELD: 'Withheld',
  NEEDS_INFORMATION: 'Needs information',
  INCOMPLETE: 'Incomplete',
  OUTDATED: 'Outdated',
  REQUESTED: 'Requested',
  CANDIDATE: 'Candidate',
};

function Profile({ id }: { id: string }) {
  const r = useLoad(async () => unwrap(await api.GET('/api/v1/dietitian/patients/{patient_id}/profile', p(id))), [id]);
  const x = r.data?.profile;
  if (r.error) return <p className="error">{r.error}</p>;
  if (!x) return null;
  const listed = (declared: string, items: string[]) =>
    declared === 'unknown' ? 'Unknown: not answered' : declared === 'none' ? 'None' : items.join(', ');
  const rows: [string, string][] = [
    ['Born', x.date_of_birth ?? 'unknown'],
    ['Sex', x.sex ?? 'unknown'],
    ['Height', x.height_cm != null ? `${x.height_cm} cm` : 'unknown'],
    ['Weight', x.weight ? `${x.weight.value_kg} kg` : 'unknown'],
    ['Pregnancy', x.pregnancy ?? 'unknown'],
    [
      'Allergies',
      listed(
        x.allergies_declared,
        x.allergies.map((a) => a.allergen),
      ),
    ],
    [
      'Conditions',
      listed(
        x.conditions_declared,
        x.conditions.map((c) => c.name),
      ),
    ],
    ['Goals', x.goals.map((g) => g.goal_type.replace(/_/g, ' ')).join(', ') || 'none'],
    ['Food rules', (x.preferences.dietary_rule ?? []).join(', ') || 'none'],
    ['Twin version', String(x.twin.current_version ?? 'none')],
  ];
  return (
    <table>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th style={{ width: 180 }}>{k}</th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Meals({ id }: { id: string }) {
  const r = useLoad(async () => unwrap(await api.GET('/api/v1/dietitian/patients/{patient_id}/meals', p(id))), [id]);
  if (r.error) return <p className="error">{r.error}</p>;
  if (r.data && !r.data.length) return <p className="muted">No meals in the last 30 days.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>When</th>
          <th>Foods</th>
          <th>Energy</th>
          <th>Sodium</th>
        </tr>
      </thead>
      <tbody>
        {r.data?.map((m) => (
          <tr key={m.meal_id}>
            <td>
              {when(m.meal_time)}
              <div className="small">{m.meal_type ?? 'meal'}</div>
            </td>
            <td>{m.items.map((i) => `${i.name.split(',').slice(0, 2).join(',')} (${i.grams} g)`).join('; ')}</td>
            <td>{amount(pick(m.totals.nutrients, 'energy_kcal'))}</td>
            <td>{amount(pick(m.totals.nutrients, 'sodium'))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Records({ id }: { id: string }) {
  const r = useLoad(
    async () => unwrap(await api.GET('/api/v1/dietitian/patients/{patient_id}/daily-records', p(id))),
    [id],
  );
  if (r.error) return <p className="error">{r.error}</p>;
  if (r.data && !r.data.length) return <p className="muted">No daily records in the last 30 days.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Record</th>
          <th>Value</th>
        </tr>
      </thead>
      <tbody>
        {r.data?.map((x) => (
          <tr key={x.record_id}>
            <td>{x.local_date}</td>
            <td>{x.label ?? x.record_type.replace(/_/g, ' ')}</td>
            <td>
              {x.value ?? 'unknown'} {x.unit ?? ''}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Medications({ id }: { id: string }) {
  const r = useLoad(
    async () => unwrap(await api.GET('/api/v1/dietitian/patients/{patient_id}/medications', p(id))),
    [id],
  );
  if (r.error) return <p className="error">{r.error}</p>;
  if (r.data && !r.data.length) return <p className="muted">No medicines recorded.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Medicine</th>
          <th>Product</th>
          <th>Food check</th>
        </tr>
      </thead>
      <tbody>
        {r.data?.map((m) => (
          <tr key={m.medication_id}>
            <td>
              {m.name} {m.strength ?? ''}
              {m.active ? null : <div className="small">ended</div>}
            </td>
            <td>{m.product?.title ?? 'not chosen'}</td>
            <td>{m.interaction_check}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Suggestions({ id }: { id: string }) {
  const r = useLoad(
    async () => unwrap(await api.GET('/api/v1/dietitian/patients/{patient_id}/recommendations', p(id))),
    [id],
  );
  if (r.error) return <p className="error">{r.error}</p>;
  if (r.data && !r.data.length) return <p className="muted">No suggestions yet.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>When</th>
          <th>Meal</th>
          <th>Status</th>
          <th>Review</th>
        </tr>
      </thead>
      <tbody>
        {r.data?.map((x) => (
          <tr key={x.recommendation_id}>
            <td>{when(x.created_at)}</td>
            <td>
              <a href={`#/patient/${id}/suggestion/${x.recommendation_id}`}>
                {x.meal?.name ?? 'No meal passed the checks'}
              </a>
              {x.revision_of ? <div className="small">your changed meal</div> : null}
            </td>
            <td>{STATUS[x.status] ?? x.status}</td>
            <td>
              {x.review
                ? x.review.decision
                : ['RELEASED', 'WITHHELD'].includes(x.status) && !x.revision_of
                  ? 'waiting'
                  : '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const VIEW: Record<Scope, (props: { id: string }) => React.ReactNode> = {
  profile: Profile,
  meals: Meals,
  daily_records: Records,
  medications: Medications,
  recommendations: Suggestions,
};

export function Patient({ id }: { id: string }) {
  const list = useLoad(async () => unwrap(await api.GET('/api/v1/dietitian/patients')), []);
  const person = list.data?.find((x) => x.patient_id === id);
  const [tab, setTab] = useState<Scope | null>(null);
  if (list.data && !person)
    return <p className="card muted">This person does not share anything with you (any more).</p>;
  if (!person) return null;
  const shown = tab && person.scopes.includes(tab) ? tab : person.scopes[0];
  const View = VIEW[shown];
  return (
    <>
      <div className="row spread">
        <h1>{person.name}</h1>
        <span className="small">Read-only · shared since {when(person.shared_since)}</span>
      </div>
      <div className="card">
        <div className="tabs" role="tablist">
          {person.scopes.map((s) => (
            <button key={s} role="tab" aria-selected={s === shown} onClick={() => setTab(s)}>
              {SCOPE_LABEL[s]}
            </button>
          ))}
        </div>
        <View id={id} />
      </div>
      <p className="small">Only what {person.name} chose to share is shown. Photos are never shared.</p>
    </>
  );
}
