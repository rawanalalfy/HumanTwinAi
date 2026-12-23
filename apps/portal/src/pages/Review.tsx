import type { Recommendation } from '@humantwin/api-client';
import { useState, type FormEvent } from 'react';

import { api, newKey, unwrap, type Failure } from '../api';
import { amount, pick, useLoad, when } from '../data';
import { Checks, Decision } from './Checks';

type Item = { food_id: string; grams: string };
const params = (patient: string, rec: string) => ({
  params: { path: { patient_id: patient, recommendation_id: rec } },
});

function Meal({ rec }: { rec: Recommendation }) {
  const m = rec.meal;
  if (!m) return <p className="muted">{rec.message ?? 'No meal was released.'}</p>;
  const n = m.totals.nutrients;
  return (
    <div className="stack">
      <h2>{m.name}</h2>
      {m.name_ar ? <p className="muted">{m.name_ar}</p> : null}
      <ul>
        {m.items.map((i) => (
          <li key={i.food_id + i.name}>
            {i.name} · {i.grams} g
          </li>
        ))}
      </ul>
      <p>
        {['energy_kcal', 'protein', 'carbohydrate', 'fat', 'sodium'].map((k) => (
          <span key={k} style={{ marginRight: 16 }}>
            {pick(n, k)?.label ?? k}: <strong>{amount(pick(n, k))}</strong>
          </span>
        ))}
      </p>
    </div>
  );
}

function ReviewForm({ patient, rec, onDone }: { patient: string; rec: Recommendation; onDone: () => void }) {
  const foods = useLoad(async () => unwrap(await api.GET('/api/v1/dietitian/ingredients')), []);
  const [decision, setDecision] = useState<'approve' | 'revise' | 'reject'>(rec.meal ? 'approve' : 'revise');
  const [reason, setReason] = useState('');
  const [name, setName] = useState(rec.meal ? `${rec.meal.name}, changed` : '');
  const [items, setItems] = useState<Item[]>(
    rec.meal?.items.map((i) => ({ food_id: i.food_id, grams: String(i.grams) })) ?? [],
  );
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const known = new Set(foods.data?.map((f) => f.food_id));

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const meal =
      decision === 'revise'
        ? { name: name.trim(), items: items.map((i) => ({ food_id: i.food_id, grams: Number(i.grams) })) }
        : null;
    try {
      unwrap(
        await api.POST('/api/v1/dietitian/patients/{patient_id}/recommendations/{recommendation_id}/review', {
          ...params(patient, rec.recommendation_id),
          params: {
            ...params(patient, rec.recommendation_id).params,
            header: { 'Idempotency-Key': key },
          },
          body: { decision, reason: reason.trim(), meal },
        }),
      );
      onDone();
    } catch (err) {
      const f = err as Failure;
      setError(f.message);
      if (f.code === 'revision_blocked') setKey(newKey()); // a changed meal is a new request
    } finally {
      setBusy(false);
    }
  };
  const bad = decision === 'revise' && (!items.length || items.some((i) => !(Number(i.grams) > 0) || !i.food_id));

  return (
    <form className="card" onSubmit={(e) => void send(e)} aria-label="Review">
      <h2>{rec.meal ? 'Your review' : 'Propose a meal'}</h2>
      {rec.meal ? (
        <div className="choices" role="radiogroup" aria-label="Decision">
          {(['approve', 'revise', 'reject'] as const).map((d) => (
            <label key={d}>
              <input type="radio" name="decision" checked={decision === d} onChange={() => setDecision(d)} />
              {d === 'approve' ? 'Approve' : d === 'revise' ? 'Change the meal' : 'Reject'}
            </label>
          ))}
        </div>
      ) : null}
      {decision === 'revise' ? (
        <div className="stack">
          <p className="small">
            {rec.meal ? 'The changed meal' : 'Your meal'} goes through every check again on the person&apos;s current
            record. If one fails or cannot be settled, it is not sent and you see why.
          </p>
          <label>
            {rec.meal ? 'Name of the changed meal' : 'Name of the meal'}
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
          </label>
          {items.map((it, n) => (
            <div className="row" key={n}>
              <label style={{ flex: 3 }}>
                Food
                <select
                  value={known.has(it.food_id) ? it.food_id : ''}
                  onChange={(e) => setItems(items.map((x, i) => (i === n ? { ...x, food_id: e.target.value } : x)))}>
                  <option value="">Choose a food</option>
                  {foods.data?.map((f) => (
                    <option key={f.food_id} value={f.food_id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ flex: 1 }}>
                Grams
                <input
                  inputMode="decimal"
                  value={it.grams}
                  onChange={(e) => setItems(items.map((x, i) => (i === n ? { ...x, grams: e.target.value } : x)))}
                />
              </label>
              <button
                type="button"
                className="quiet"
                style={{ alignSelf: 'end' }}
                onClick={() => setItems(items.filter((_, i) => i !== n))}>
                Remove
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="secondary"
              onClick={() => setItems([...items, { food_id: '', grams: '100' }])}>
              Add a food
            </button>
          </div>
        </div>
      ) : null}
      <label>
        Reason (the person sees it)
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={2000} />
      </label>
      {error ? (
        <p className="error notice warn" role="alert">
          {error}
        </p>
      ) : null}
      <div>
        <button type="submit" disabled={busy || !reason.trim() || bad}>
          Save review
        </button>
      </div>
      <p className="small">One review per suggestion. It cannot be changed afterwards.</p>
    </form>
  );
}

export function Review({ patient, rec: id }: { patient: string; rec: string }) {
  const r = useLoad(
    async () =>
      unwrap(
        await api.GET(
          '/api/v1/dietitian/patients/{patient_id}/recommendations/{recommendation_id}',
          params(patient, id),
        ),
      ),
    [patient, id],
  );
  const rec = r.data;
  if (r.error) return <p className="card error">{r.error}</p>;
  if (!rec) return null;
  const none = rec.status === 'WITHHELD' && !rec.alternative_to; // no meal passed: one can be proposed
  const open = !rec.review && !rec.revision_of && ((rec.status === 'RELEASED' && rec.meal) || none);
  return (
    <>
      <a href={`#/patient/${patient}`}>← Back to the person</a>
      <div className="card">
        <div className="row spread">
          <span className="pill">{rec.status}</span>
          <span className="small">
            {rec.meal_type ?? 'meal'} for {rec.local_date} · suggested {when(rec.created_at)}
          </span>
        </div>
        {rec.revision_of ? <p className="notice">This is a changed meal from a review.</p> : null}
        <Meal rec={rec} />
        <Decision rec={rec} />
        <Checks checks={rec.checks} version={rec.twin_version} />
        {rec.limitations.length ? (
          <div className="stack">
            <h3>What to know</h3>
            {rec.limitations.map((l) => (
              <p key={l.text} className="muted">
                • {l.text}
              </p>
            ))}
          </div>
        ) : null}
      </div>
      {open ? <ReviewForm patient={patient} rec={rec} onDone={r.reload} /> : null}
      {rec.review?.revised_recommendation_id ? (
        <a href={`#/patient/${patient}/suggestion/${rec.review.revised_recommendation_id}`}>See the changed meal</a>
      ) : null}
    </>
  );
}
