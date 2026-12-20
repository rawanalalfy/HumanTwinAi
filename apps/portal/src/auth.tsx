import type { User } from '@humantwin/api-client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { api, tokens, unwrap } from './api';

type Auth = {
  user: User | null;
  ready: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  register: (body: { name: string; email: string; password: string; license_number: string }) => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(() => !tokens.get()); // with no tokens there is nothing to look up

  useEffect(() => {
    tokens.onSignedOut(() => setUser(null));
    if (!tokens.get()) return;
    api
      .GET('/api/v1/auth/me')
      .then((r) => setUser(r.data && r.data.role === 'dietitian' ? r.data : null))
      .finally(() => setReady(true));
  }, []);

  const accept = async (t: { access_token: string; refresh_token: string; user: User }) => {
    if (t.user.role !== 'dietitian') {
      tokens.set({ access: t.access_token, refresh: t.refresh_token });
      await api.POST('/api/v1/auth/logout').catch(() => undefined);
      tokens.set(null);
      throw new Error('This website is for dietitians. A personal account signs in on the HumanTwin app.');
    }
    tokens.set({ access: t.access_token, refresh: t.refresh_token });
    setUser(t.user);
  };

  const value: Auth = {
    user,
    ready,
    signIn: async (email, password) =>
      accept(unwrap(await api.POST('/api/v1/auth/login', { body: { email, password } }))),
    register: async (body) => accept(unwrap(await api.POST('/api/v1/auth/register-dietitian', { body }))),
    signOut: async () => {
      await api.POST('/api/v1/auth/logout').catch(() => undefined);
      tokens.set(null);
      setUser(null);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
