import type { MenuLine } from '@humantwin/api-client';
import { useState } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';

import { Button, FormError, Pill } from '@/components/form';
import { CheckChips } from '@/components/recommendation';
import { Card, Page, Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import type { ApiFailure } from '@/lib/api';
import { MENU_ORDER, MENU_OUTCOME, useMenuCheck } from '@/lib/extras';
import { colors, fonts, radius, space } from '@/theme/tokens';

const EXAMPLE = 'Koshari\nGrilled chicken with rice\nShrimp pasta\nFalafel sandwich';

export default function MenuCheckScreen() {
  const [text, setText] = useState('');
  const check = useMenuCheck();
  const out = check.data;
  const error = check.error as ApiFailure | null;
  const lines = out ? [...out.lines].sort((a, b) => MENU_ORDER.indexOf(a.outcome) - MENU_ORDER.indexOf(b.outcome)) : [];
  const count = (o: MenuLine['outcome']) => lines.filter((l) => l.outcome === o).length;

  return (
    <Page intro="At a restaurant? Type or paste the menu, one dish per line. Each dish is checked against your allergies, medicines and dietary rules. Prices are ignored.">
      <Card>
        <Label>Menu</Label>
        <TextInput
          testID="menu-text"
          accessibilityLabel="Menu, one dish per line"
          keyboardAppearance="dark"
          multiline
          value={text}
          onChangeText={setText}
          placeholder={EXAMPLE}
          placeholderTextColor={colors.grey}
          style={styles.input}
        />
        <Button
          testID="menu-check"
          title="Check the menu"
          onPress={() => {
            Keyboard.dismiss();
            check.mutate(text);
          }}
          busy={check.isPending}
          disabled={!text.trim()}
        />
        <FormError message={error?.message} />
      </Card>

      {out ? (
        <>
          <Card testID="menu-summary">
            <Txt variant="heading">{`${lines.length} dish${lines.length === 1 ? '' : 'es'} checked`}</Txt>
            <View style={styles.pills}>
              {MENU_ORDER.filter((o) => count(o)).map((o) => (
                <Pill key={o} text={`${count(o)} · ${MENU_OUTCOME[o].label}`} tone={MENU_OUTCOME[o].tone} />
              ))}
            </View>
            <Txt variant="caption">{`${out.note} Checked on twin version ${out.twin_version}.`}</Txt>
          </Card>
          {lines.map((l, i) => (
            <Card key={`${l.text}-${i}`} testID={`menu-line-${l.outcome}`}>
              <View style={styles.head}>
                <Txt variant="body" style={{ flex: 1, fontFamily: fonts.bodySemi }}>
                  {l.text}
                </Txt>
                <Pill text={MENU_OUTCOME[l.outcome].label} tone={MENU_OUTCOME[l.outcome].tone} />
              </View>
              {l.matched.length ? (
                <Txt variant="caption">
                  {`Recognised: ${l.matched.join(', ')}${l.from_catalogue ? ' · its usual recipe was checked' : ''}`}
                </Txt>
              ) : null}
              {l.checks.length ? <CheckChips checks={l.checks} /> : null}
              {l.checks
                .filter((c) => c.result === 'FAILED')
                .map((c) => (
                  <Txt key={c.text} variant="bodySmall" style={{ color: colors.safetyText }}>
                    {c.text}
                  </Txt>
                ))}
              {l.not_recognised.length ? (
                <Txt variant="caption">{`Not recognised: ${l.not_recognised.join(', ')}`}</Txt>
              ) : null}
            </Card>
          ))}
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 140,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.button,
    padding: space.md,
    color: colors.ink,
    backgroundColor: colors.bg,
    textAlignVertical: 'top',
    fontFamily: fonts.body,
    fontSize: 16,
  },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});
