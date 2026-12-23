import { api, unwrap } from '../api';
import { useLoad, when } from '../data';

export function Queue() {
  const q = useLoad(async () => unwrap(await api.GET('/api/v1/dietitian/queue')), []);
  return (
    <>
      <h1>Review queue</h1>
      <p className="muted">
        Suggestions people shared that nobody has reviewed. Each was shown to the person as soon as its checks were
        done; your review does not delay it. Where no meal passed the checks, you can propose one.
      </p>
      {q.error ? <p className="error">{q.error}</p> : null}
      {q.data && !q.data.length ? <p className="card muted">Nothing is waiting.</p> : null}
      {q.data?.length ? (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th>Person</th>
                <th>Meal</th>
                <th>For</th>
                <th>Suggested</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data.map((r) => (
                <tr key={r.recommendation_id}>
                  <td>{r.patient_name}</td>
                  <td>
                    {r.meal ?? <span className="pill warn">No meal passed</span>}
                    {r.meal ? null : <div className="small">{r.message}</div>}
                  </td>
                  <td>
                    {r.meal_type ?? 'meal'}, {r.local_date}
                  </td>
                  <td>{when(r.created_at)}</td>
                  <td>
                    <a href={`#/patient/${r.patient_id}/suggestion/${r.recommendation_id}`}>
                      {r.meal ? 'Review' : 'Propose a meal'}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
