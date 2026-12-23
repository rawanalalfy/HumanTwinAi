import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';

import { Button, FormError } from '@/components/form';
import { Card, Page, Skeleton, Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import { useAuth } from '@/lib/auth';
import { reportText, weekRange, type ReportInput } from '@/lib/extras';
import { useMedications, useProfile, useProgress, useTwinVersions } from '@/lib/queries';
import { summary } from '@/lib/twinSummary';
import { fonts } from '@/theme/tokens';

export default function WeeklyReportScreen() {
  const [{ start, end }] = useState(() => weekRange(new Date()));
  const router = useRouter();
  const { user } = useAuth();
  const progress = useProgress(start, end);
  const versions = useTwinVersions();
  const profile = useProfile();
  const meds = useMedications();
  const loading = progress.isLoading || versions.isLoading || profile.isLoading || meds.isLoading;
  const failed = progress.isError || versions.isError || profile.isError || meds.isError;
  const p = progress.data;

  const input: ReportInput | null =
    p && profile.data
      ? {
          start,
          end,
          name: user?.name ?? null,
          version: profile.data.twin.current_version ?? null,
          versionsThisWeek: (versions.data ?? []).filter((v) => v.created_at.slice(0, 10) >= start).length,
          daysWithMeals: p.days_with_meals,
          averages: p.averages.filter((a) => ['energy_kcal', 'protein', 'fibre', 'sodium'].includes(a.key)),
          targets: p.targets,
          weights: p.weights,
          recommendations: p.recommendations,
          adherence: p.adherence,
          allergies: summary(profile.data).allergies ?? 'unknown',
          medicines: (meds.data ?? []).filter((m) => m.active).map((m) => m.name),
        }
      : null;
  const text = input ? reportText(input) : '';

  return (
    <Page intro="A one-page summary of your last 7 days for your dietitian or doctor. Share it by message or email; nothing is sent until you choose where.">
      {loading ? <Skeleton rows={6} /> : null}
      {failed ? (
        <Card>
          <FormError message="Part of the report could not be loaded. Try again in a moment." />
        </Card>
      ) : null}
      {input ? (
        <>
          <Card testID="report">
            <Label>Weekly report</Label>
            <Txt variant="bodySmall" style={{ fontFamily: fonts.bodyMedium }} selectable>
              {text}
            </Txt>
          </Card>
          <Button
            testID="share-report"
            title="Share the report"
            onPress={() => void Share.share({ message: text, title: 'HumanTwin weekly report' })}
          />
          <Button testID="see-story" kind="secondary" title="See it as a story" onPress={() => router.push('/story')} />
          <Txt variant="caption">A dietitian you share your twin with can also see these records in their portal.</Txt>
        </>
      ) : null}
    </Page>
  );
}
