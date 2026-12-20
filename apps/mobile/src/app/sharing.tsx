import type { SharingPermission, SharingScope } from '@humantwin/api-client';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Field, FormError, Notice, Pill } from '@/components/form';
import { Section } from '@/components/recommendation';
import { Card, Page, Txt } from '@/components/ui';
import { useIdempotencyKey } from '@/lib/queries';
import {
  SCOPES,
  scopeLabel,
  useCancelInvite,
  useChangeScopes,
  useEndSharing,
  useInvite,
  useSharing,
} from '@/lib/sharing';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Ticks for the parts that are shared. Nothing is ticked at first: the person chooses. */
function ScopePicker({ value, onChange }: { value: SharingScope[]; onChange: (v: SharingScope[]) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      {SCOPES.map((s) => {
        const on = value.includes(s.value);
        return (
          <Pressable
            key={s.value}
            testID={`scope-${s.value}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(on ? value.filter((v) => v !== s.value) : [...value, s.value])}
            style={[styles.scope, on && styles.scopeOn]}>
            <View style={[styles.box, on && styles.boxOn]}>{on ? <Txt style={styles.tick}>✓</Txt> : null}</View>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="body">{s.label}</Txt>
              <Txt variant="caption">{s.detail}</Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Active({ p }: { p: SharingPermission }) {
  const change = useChangeScopes();
  const end = useEndSharing();
  const [editing, setEditing] = useState<SharingScope[] | null>(null);
  const [sure, setSure] = useState(false);
  return (
    <Card testID="permission">
      <Txt variant="heading">{p.dietitian_name}</Txt>
      <Txt variant="caption">
        {p.dietitian_email} · licence {p.license_number ?? 'not given'} (the app does not verify it)
      </Txt>
      <Txt variant="caption">Since {when(p.granted_at)}</Txt>
      {editing ? (
        <>
          <ScopePicker value={editing} onChange={setEditing} />
          <Button
            testID="save-scopes"
            title="Save what is shared"
            disabled={!editing.length}
            busy={change.isPending}
            onPress={() =>
              change.mutate({ id: p.permission_id, scopes: editing }, { onSuccess: () => setEditing(null) })
            }
          />
          <Button title="Cancel" kind="quiet" onPress={() => setEditing(null)} />
          <Txt variant="caption">To share nothing at all, end the sharing instead.</Txt>
        </>
      ) : (
        <>
          <View style={styles.pills}>
            {p.scopes.map((s) => (
              <Pill key={s} text={scopeLabel(s)} tone="ok" />
            ))}
          </View>
          <Button
            testID="edit-scopes"
            title="Change what is shared"
            kind="secondary"
            onPress={() => setEditing(p.scopes)}
          />
        </>
      )}
      {sure ? (
        <Notice tone="warn">
          <Txt variant="bodySmall">
            {p.dietitian_name} will not see anything from their next request. Decisions they already made stay on your
            suggestions.
          </Txt>
          <Button
            testID="end-confirm"
            title="End sharing"
            busy={end.isPending}
            onPress={() => end.mutate(p.permission_id)}
          />
          <Button title="Keep sharing" kind="quiet" onPress={() => setSure(false)} />
        </Notice>
      ) : (
        <Button testID="end" title="End sharing" kind="quiet" onPress={() => setSure(true)} />
      )}
      <FormError message={change.error?.message ?? end.error?.message} />
    </Card>
  );
}

export default function SharingScreen() {
  const sharing = useSharing();
  const invite = useInvite();
  const cancel = useCancelInvite();
  const idem = useIdempotencyKey();
  const [email, setEmail] = useState('');
  const [scopes, setScopes] = useState<SharingScope[]>([]);
  const [touched, setTouched] = useState(false);
  const data = sharing.data;
  const emailError =
    touched && !EMAIL.test(email.trim()) ? 'Enter the email address the dietitian signs in with.' : null;

  const send = () => {
    setTouched(true);
    if (!EMAIL.test(email.trim()) || !scopes.length) return;
    invite.mutate(
      { email: email.trim(), scopes, idem: idem.key },
      {
        onSuccess: () => {
          setEmail('');
          setScopes([]);
          setTouched(false);
          idem.renew();
        },
      },
    );
  };

  return (
    <Page intro="Share chosen parts of your record with a dietitian. They can read them and review your suggested meals; they cannot change your record.">
      {data?.active.map((p) => (
        <Active key={p.permission_id} p={p} />
      ))}

      {data?.invites.map((i) => (
        <Card key={i.invite_id} testID="invite">
          <Txt variant="caption">Code for {i.email}</Txt>
          <Txt variant="display" testID="invite-code" selectable style={{ letterSpacing: 2 }}>
            {i.code}
          </Txt>
          <Txt variant="bodySmall">
            No email is sent. Give this code to the dietitian yourself. It works once, only for {i.email}, until{' '}
            {when(i.expires_at)}.
          </Txt>
          <View style={styles.pills}>
            {i.scopes.map((s) => (
              <Pill key={s} text={scopeLabel(s)} />
            ))}
          </View>
          <Button
            title="Cancel this code"
            kind="quiet"
            busy={cancel.isPending}
            onPress={() => cancel.mutate(i.invite_id)}
          />
        </Card>
      ))}

      {data && !data.active.length ? (
        <Card testID="invite-form">
          <Txt variant="heading">Invite a dietitian</Txt>
          <Field
            label="Their email address"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            error={emailError}
            testID="invite-email"
          />
          <Txt variant="bodySmall" style={{ fontFamily: fonts.bodySemi, color: colors.ink }}>
            What to share
          </Txt>
          <ScopePicker value={scopes} onChange={setScopes} />
          {touched && !scopes.length ? <FormError message="Choose at least one part." /> : null}
          <Notice>
            The dietitian needs an account on the HumanTwin dietitian website. The app does not check their licence or
            their email address, so share only with someone you know.
          </Notice>
          <Button testID="invite-send" title="Make a code" busy={invite.isPending} onPress={send} />
          <FormError message={invite.error?.message} />
        </Card>
      ) : null}

      {data?.ended.length ? (
        <Section title={`Ended or changed (${data.ended.length})`} testID="ended">
          {data.ended.map((p) => (
            <Txt key={p.permission_id} variant="bodySmall">
              {p.dietitian_name}: {p.scopes.map(scopeLabel).join(', ')} · {when(p.granted_at)} to{' '}
              {p.revoked_at ? when(p.revoked_at) : ''}
            </Txt>
          ))}
        </Section>
      ) : null}
      <FormError message={sharing.error?.message} />
    </Page>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  scope: {
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'center',
    padding: space.md,
    minHeight: minTouch,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scopeOn: { borderColor: colors.twin, backgroundColor: colors.surfaceAlt },
  box: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.inkSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { borderColor: colors.twinText, backgroundColor: colors.twinText },
  tick: { color: colors.surface, fontFamily: fonts.bodySemi, lineHeight: 18 },
});
