import type { Recommendation, RecommendationCheck } from '@humantwin/api-client';

export const CHECK: Record<string, string> = {
  foods_known: 'Foods known',
  allergies: 'Allergies',
  medicines: 'Medicines',
  nutrients_known: 'Nutrients known',
  clinical_limits: 'Daily limits',
  twin_version: 'Twin version',
};
export const RESULT: Record<string, string> = {
  PASSED: 'Passed',
  FAILED: 'Failed',
  UNRESOLVED: 'Unresolved',
  NOT_APPLICABLE: 'Not applicable',
  ERROR: 'Could not run',
};
const tone = (r: string) => (r === 'PASSED' ? 'ok' : r === 'NOT_APPLICABLE' ? '' : 'warn');

/** Every check with its result, rule and sources. There is no overall verdict. */
export function Checks({ checks, version }: { checks: RecommendationCheck[]; version: number | null }) {
  return (
    <div className="stack">
      <p className="small">Checked on version {version ?? 'unknown'} of their twin</p>
      <table>
        <tbody>
          {checks.map((c) => (
            <tr key={c.check_type + c.text}>
              <td style={{ width: 150 }}>{CHECK[c.check_type] ?? c.check_type}</td>
              <td style={{ width: 120 }}>
                <span className={`pill ${tone(c.result)}`}>{RESULT[c.result]}</span>
              </td>
              <td>
                {c.text}
                {c.rule ? <span className="small"> · rule {c.rule}</span> : null}
                {c.sources.map((s) => (
                  <div key={s.url} className="small">
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.name}
                    </a>
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const DECISION: Record<string, string> = { approve: 'Approved', revise: 'Changed', reject: 'Rejected' };

export function Decision({ rec }: { rec: Recommendation }) {
  const r = rec.review;
  if (!r) return null;
  return (
    <div className={`notice ${r.decision === 'approve' ? '' : 'warn'}`} data-testid="decision">
      <strong>
        {DECISION[r.decision]} by {r.reviewer_name}
      </strong>{' '}
      <span className="small">
        (licence {r.reviewer_license ?? 'not given'}) · {new Date(r.reviewed_at).toLocaleString()}
      </span>
      <p>“{r.reason}”</p>
    </div>
  );
}
