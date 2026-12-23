/** Sharing with a dietitian (INC-07): invite by email address, choose what is shared, change it or end it. */
import type { SharingScope } from '@humantwin/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from './api';

export const SCOPES: { value: SharingScope; label: string; detail: string }[] = [
  { value: 'profile', label: 'Profile', detail: 'Age, sex, height, weight, allergies, conditions, goals, food rules' },
  { value: 'meals', label: 'Meals', detail: 'What you logged, with nutrients. Photos are never shared.' },
  { value: 'daily_records', label: 'Daily records', detail: 'Weight, sleep, activity, water, mood and stress' },
  { value: 'medications', label: 'Medicines', detail: 'Names, products and how you take them' },
  {
    value: 'recommendations',
    label: 'Suggestions',
    detail:
      'Suggested meals, and requests where no meal passed, with their check results. These can mention allergies, medicines and conditions',
  },
];

export const scopeLabel = (s: SharingScope) => SCOPES.find((x) => x.value === s)?.label ?? s;

const key = ['sharing'] as const;

export function useSharing() {
  return useQuery({ queryKey: key, queryFn: async () => unwrap(await api.GET('/api/v1/sharing')) });
}

function useChange<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useInvite() {
  return useChange(async ({ email, scopes, idem }: { email: string; scopes: SharingScope[]; idem: string }) =>
    unwrap(
      await api.POST('/api/v1/sharing/invites', {
        body: { email, scopes },
        params: { header: { 'Idempotency-Key': idem } },
      }),
    ),
  );
}

export function useCancelInvite() {
  return useChange(async (id: string) =>
    unwrap(await api.DELETE('/api/v1/sharing/invites/{invite_id}', { params: { path: { invite_id: id } } })),
  );
}

export function useChangeScopes() {
  return useChange(async ({ id, scopes }: { id: string; scopes: SharingScope[] }) =>
    unwrap(
      await api.PUT('/api/v1/sharing/{permission_id}', { params: { path: { permission_id: id } }, body: { scopes } }),
    ),
  );
}

export function useEndSharing() {
  return useChange(async (id: string) =>
    unwrap(await api.POST('/api/v1/sharing/{permission_id}/revoke', { params: { path: { permission_id: id } } })),
  );
}
