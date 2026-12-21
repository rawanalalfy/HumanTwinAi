import { useRouter } from 'expo-router';

import { Button, Row } from '@/components/form';
import { Card, Page, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { sharingDetail, summary } from '@/lib/twinSummary';
import { useMedications, useProfile } from '@/lib/queries';
import { useSharing } from '@/lib/sharing';

export default function MeScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const profile = useProfile();
  const meds = useMedications();
  const sharing = useSharing();
  const s = summary(profile.data);
  const unresolved = meds.data?.filter((m) => m.interaction_check === 'UNRESOLVED').length ?? 0;

  return (
    <Page intro={user ? `${user.name} · ${user.email}` : undefined}>
      <Card>
        <Row testID="row-about" title="About you" detail={s.about} onPress={() => router.push('/profile/about')} />
        <Row
          testID="row-allergies"
          title="Allergies"
          detail={s.allergies}
          onPress={() => router.push('/profile/allergies')}
        />
        <Row title="Health conditions" detail={s.conditions} onPress={() => router.push('/profile/conditions')} />
        <Row
          testID="row-meds"
          title="Medicines"
          detail={
            meds.data ? `${meds.data.length} recorded${unresolved ? ` · ${unresolved} unresolved` : ''}` : undefined
          }
          onPress={() => router.push('/medications')}
        />
        <Row title="Goals" detail={s.goals} onPress={() => router.push('/profile/goals')} />
        <Row
          title="Food preferences and rules"
          detail={s.preferences}
          onPress={() => router.push('/profile/preferences')}
        />
        <Row title="Lab results" detail={s.labs} onPress={() => router.push('/profile/labs')} />
      </Card>
      <Card>
        <Row testID="row-health" title="Phone health data" onPress={() => router.push('/phone-health')} />
        <Row testID="row-progress" title="Progress" onPress={() => router.push('/progress')} />
        <Row testID="row-twin" title="Twin history" detail={s.twin} onPress={() => router.push('/twin/history')} />
        <Row title="Connection status" onPress={() => router.push('/connection')} />
      </Card>
      <Card>
        <Row
          testID="row-assistant"
          title="Assistant"
          detail="Ask about a food, or tell it what you ate, in English or Arabic"
          onPress={() => router.push('/assistant')}
        />
        <Row
          testID="row-sharing"
          title="Share with a dietitian"
          detail={sharingDetail(sharing.data)}
          onPress={() => router.push('/sharing')}
        />
      </Card>
      <Card>
        <Row
          testID="row-privacy"
          title="Privacy notice"
          detail="How your records are kept, shared and deleted"
          onPress={() => router.push('/privacy')}
        />
        <Row testID="row-delete" title="Delete my account" onPress={() => router.push('/delete-account')} />
      </Card>
      {profile.error ? <Txt variant="bodySmall">{profile.error.message}</Txt> : null}
      <Button testID="sign-out" title="Sign out" kind="quiet" onPress={signOut} />
    </Page>
  );
}
