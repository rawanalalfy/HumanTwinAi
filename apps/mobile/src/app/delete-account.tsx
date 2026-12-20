import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button, Field, FormError, Notice } from '@/components/form';
import { Card, Screen, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { space } from '@/theme/tokens';

const GOES = [
  'Your profile, allergies, conditions, medicines, goals and lab results',
  'Every meal, photo, record, twin version, suggestion and Twin Lab comparison',
  'Any dietitian’s access, at once',
];

export default function DeleteAccountScreen() {
  const { deleteAccount } = useAuth();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = password.length > 0 && typed.trim() === 'DELETE';

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(password); // signs out on success; the app returns to sign-in
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the account. Nothing was deleted. Try again.');
      setBusy(false);
    }
  };

  return (
    <Screen title="Delete my account" subtitle="This cannot be undone. There is no backup to bring it back.">
      <Card style={{ gap: space.sm }}>
        <Txt variant="heading">What is deleted</Txt>
        {GOES.map((g) => (
          <Txt key={g} variant="body">
            {`• ${g}`}
          </Txt>
        ))}
      </Card>
      <Notice>
        If you want to keep your records, sign out instead. To stop a dietitian seeing them, end sharing under Share
        with a dietitian.
      </Notice>
      <Field
        testID="delete-password"
        label="Your password"
        secureTextEntry
        autoComplete="current-password"
        value={password}
        onChangeText={setPassword}
      />
      <Field
        testID="delete-confirm"
        label="Type DELETE to confirm"
        autoCapitalize="characters"
        autoCorrect={false}
        value={typed}
        onChangeText={setTyped}
      />
      <FormError message={error} />
      <Button
        testID="delete-account"
        title="Delete my account and data"
        kind="danger"
        onPress={submit}
        busy={busy}
        disabled={!ready}
      />
      <Button title="Read the privacy notice" kind="quiet" onPress={() => router.push('/privacy')} />
    </Screen>
  );
}
