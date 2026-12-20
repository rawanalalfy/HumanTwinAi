import { Card, Screen, Txt } from '@/components/ui';
import { PRIVACY, PRIVACY_VERSION } from '@/lib/privacy';
import { space } from '@/theme/tokens';

export default function PrivacyScreen() {
  return (
    <Screen
      title="Privacy notice"
      subtitle={`How your records are kept, shared and deleted. Version ${PRIVACY_VERSION}.`}>
      {PRIVACY.map((s) => (
        <Card key={s.title} style={{ gap: space.sm }}>
          <Txt variant="heading" accessibilityRole="header">
            {s.title}
          </Txt>
          {s.lines.map((l) => (
            <Txt key={l} variant="body">
              {l}
            </Txt>
          ))}
        </Card>
      ))}
    </Screen>
  );
}
