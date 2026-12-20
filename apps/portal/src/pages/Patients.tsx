import { useState, type FormEvent } from 'react';

import { api, newKey, unwrap } from '../api';
import { SCOPE_LABEL, useLoad, when } from '../data';

export function Patients() {
  const list = useLoad(async () => unwrap(await api.GET('/api/v1/dietitian/patients')), []);
  const [code, setCode] = useState('');
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const accept = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      unwrap(
        await api.POST('/api/v1/dietitian/invites/accept', {
          body: { code: code.trim() },
          params: { header: { 'Idempotency-Key': key } },
        }),
      );
      setCode('');
      setKey(newKey());
      list.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1>People who share with you</h1>
      <form className="card" onSubmit={(e) => void accept(e)}>
        <h2>Add a person</h2>
        <p className="muted">
          The person makes this code in their HumanTwin app (Me, then Share with a dietitian) for your email address,
          and gives it to you. It works once, for 7 days.
        </p>
        <div className="row">
          <label style={{ flex: 1 }}>
            Code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="10 letters and digits"
              required
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button type="submit" disabled={busy || !code.trim()} style={{ alignSelf: 'end' }}>
            Use code
          </button>
        </div>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
      {list.error ? <p className="error">{list.error}</p> : null}
      {list.data && !list.data.length ? <p className="muted">Nobody shares their record with you yet.</p> : null}
      <div className="grid">
        {list.data?.map((p) => (
          <a
            key={p.patient_id}
            href={`#/patient/${p.patient_id}`}
            className="card"
            style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="row spread">
              <h2>{p.name}</h2>
              {p.waiting ? <span className="pill warn">{p.waiting} to review</span> : null}
            </div>
            <div className="row">
              {p.scopes.map((s) => (
                <span key={s} className="pill ok">
                  {SCOPE_LABEL[s]}
                </span>
              ))}
            </div>
            <p className="small">Shared since {when(p.shared_since)}</p>
          </a>
        ))}
      </div>
    </>
  );
}
