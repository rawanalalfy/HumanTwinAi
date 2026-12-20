import { useEffect, useState } from 'react';

import { useAuth } from './auth';
import { Patient } from './pages/Patient';
import { Patients } from './pages/Patients';
import { Queue } from './pages/Queue';
import { Review } from './pages/Review';
import { SignIn } from './pages/SignIn';

/** Routes in the address hash: #/, #/queue, #/patient/<id>, #/patient/<id>/suggestion/<id>. */
export function parseRoute(hash: string) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'queue') return { page: 'queue' as const };
  if (parts[0] === 'patient' && parts[1] && parts[2] === 'suggestion' && parts[3])
    return { page: 'review' as const, patient: parts[1], rec: parts[3] };
  if (parts[0] === 'patient' && parts[1]) return { page: 'patient' as const, patient: parts[1] };
  return { page: 'patients' as const };
}

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const { user, ready, signOut } = useAuth();
  const route = parseRoute(useHash());
  if (!ready) return null;
  if (!user) return <SignIn />;
  return (
    <>
      <header className="top">
        <a className="brand" href="#/">
          Human<span>Twin</span> for dietitians
        </a>
        <nav aria-label="Main">
          <a href="#/" aria-current={route.page === 'patients' || route.page === 'patient' ? 'page' : undefined}>
            People
          </a>
          <a href="#/queue" aria-current={route.page === 'queue' || route.page === 'review' ? 'page' : undefined}>
            Review queue
          </a>
        </nav>
        <div className="who">
          <span title={user.name}>{user.name}</span>
          <button className="quiet" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>
      <main>
        {route.page === 'queue' ? <Queue /> : null}
        {route.page === 'patients' ? <Patients /> : null}
        {route.page === 'patient' ? <Patient id={route.patient} /> : null}
        {route.page === 'review' ? <Review patient={route.patient} rec={route.rec} /> : null}
      </main>
    </>
  );
}
