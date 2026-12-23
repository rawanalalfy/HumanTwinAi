import type { Chat, DailyRecordIn } from '@humantwin/api-client';
import { useRouter } from 'expo-router';
import { Mic } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { Button, Field, FormError, Notice, SavedNote } from '@/components/form';
import { CheckChips } from '@/components/recommendation';
import { useExerciseLabel } from '@/components/records';
import { Card, Txt } from '@/components/ui';
import { EXAMPLES, LINK, askAssistant } from '@/lib/assistant';
import { setMealDraft } from '@/lib/draft';
import { useAddRecords, useIdempotencyKey } from '@/lib/queries';
import { describeProposal } from '@/lib/records';
import { colors, minTouch, radius, space } from '@/theme/tokens';

type Turn = { id: number; question: string; answer: Chat };

/** One answer: its words, then what can be done with it. Nothing is saved until the person presses a button. */
function Answer({ turn }: { turn: Turn }) {
  const router = useRouter();
  const { answer: a } = turn;
  const ar = a.language === 'ar';
  const save = useAddRecords();
  const idem = useIdempotencyKey();
  const exerciseLabel = useExerciseLabel();
  const [version, setVersion] = useState<number | null | undefined>(undefined);
  const link = a.link ? LINK[a.link] : null;

  const openMeal = () => {
    setMealDraft({
      meal_type: a.meal_type ?? null,
      when: new Date(),
      items: a.foods.map((f) => ({ food_id: f.food_id, name: f.name, fdc_id: '', grams: f.grams ?? 0 })),
    });
    router.push('/meals/add');
  };

  return (
    <View style={[styles.bubble, a.kind === 'emergency' && styles.urgent]} testID={`answer-${a.kind}`}>
      <Txt variant="body" style={{ writingDirection: ar ? 'rtl' : 'ltr' }} testID="answer-text">
        {a.text}
      </Txt>
      {a.kind === 'emergency' ? (
        <Txt variant="caption" style={{ color: colors.ink }}>
          {ar ? 'اتصل بالإسعاف: ١٢٣' : 'Ambulance in Egypt: 123'}
        </Txt>
      ) : null}
      {a.checks.length ? (
        <>
          <CheckChips checks={a.checks} />
          {a.twin_version ? (
            <Txt variant="caption">
              {ar ? `اتفحص على نسخة ${a.twin_version} من بياناتك` : `Checked on version ${a.twin_version} of your twin`}
            </Txt>
          ) : null}
        </>
      ) : null}
      {a.records.length && a.kind === 'records' && version === undefined ? (
        <Notice>
          {a.records.map((r, i) => (
            <Txt key={i} variant="body" testID={`chat-proposal-${i}`}>
              {describeProposal(r as DailyRecordIn, exerciseLabel)}
            </Txt>
          ))}
          {a.read_by === 'model' ? (
            <Txt variant="caption">Read by a language model. Check it before you save.</Txt>
          ) : null}
          <Button
            testID="chat-save"
            title={ar ? 'حفظ' : 'Save'}
            busy={save.isPending}
            onPress={() =>
              save
                .mutateAsync({ records: a.records as DailyRecordIn[], key: idem.key })
                .then((r) => setVersion(r.twin_version))
                .catch(() => undefined)
            }
          />
          <FormError message={save.error?.message} />
        </Notice>
      ) : null}
      <SavedNote version={version} />
      {a.kind === 'meal' ? (
        <View style={{ gap: space.xs }}>
          {a.foods.map((f) => (
            <Txt key={f.food_id} variant="bodySmall">
              • {f.name} · {f.grams == null ? (ar ? 'الجرامات: اكتبها' : 'grams: enter them') : `${f.grams} g`}
              {f.from_recipe ? (ar ? ' (من الوصفة)' : ' (usual recipe)') : ''}
            </Txt>
          ))}
          <Button testID="chat-meal" title={link!.label[ar ? 1 : 0]} onPress={openMeal} />
        </View>
      ) : link ? (
        <Button
          testID="chat-link"
          kind="secondary"
          title={link.label[ar ? 1 : 0]}
          onPress={() => router.push(link.href)}
        />
      ) : null}
      {a.kind === 'suggest' ? (
        <Button
          testID="chat-suggest"
          title={ar ? 'دور على وجبة' : 'Find a meal'}
          onPress={() => router.push({ pathname: '/suggest', params: a.meal_type ? { meal_type: a.meal_type } : {} })}
        />
      ) : null}
    </View>
  );
}

export default function AssistantScreen() {
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const next = useRef(1);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [talking, setTalking] = useState(false);
  const page = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0); // where the page starts under the header, so the box stays above the keyboard

  const send = async (message: string) => {
    const q = message.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await askAssistant(q);
      setTurns((t) => [...t, { id: next.current++, question: q, answer }]);
      setText('');
      setTalking(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the assistant. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      ref={page}
      style={{ flex: 1, backgroundColor: colors.bg }}
      onLayout={() => page.current?.measureInWindow((_x, y) => setTop(y))}>
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={{ flex: 1 }}>
        <ScrollView ref={scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          <Card>
            <Txt variant="bodySmall">
              Ask in English or Egyptian Arabic. Questions about a food are answered by the same fixed checks as your
              suggestions; records and meals are saved only when you confirm. The conversation is not stored.
            </Txt>
            <View style={styles.examples}>
              {EXAMPLES.map((e) => (
                <Pressable key={e} accessibilityRole="button" onPress={() => void send(e)} style={styles.example}>
                  <Txt variant="caption" style={{ color: colors.twinText }}>
                    {e}
                  </Txt>
                </Pressable>
              ))}
            </View>
          </Card>
          {turns.map((t) => (
            <View key={t.id} style={{ gap: space.sm }}>
              <View style={styles.mine}>
                <Txt variant="body" style={{ color: colors.surface }}>
                  {t.question}
                </Txt>
              </View>
              <Answer turn={t} />
            </View>
          ))}
          <FormError message={error} />
        </ScrollView>
        {talking ? (
          <View style={styles.talk} testID="talk-hint">
            <Notice>
              <Txt variant="bodySmall" style={{ color: colors.ink }}>
                Now tap the microphone on your keyboard and say what you ate, for example “فطرت فول وبيض”. Then press
                Send.
              </Txt>
              <Txt variant="caption">
                For Arabic, switch to the Arabic keyboard first. Your phone turns the voice into words; the app gets
                only the words, and you confirm the foods and grams.
              </Txt>
            </Notice>
          </View>
        ) : null}
        <View style={styles.bar}>
          <View style={{ flex: 1 }}>
            <Field
              ref={input}
              label="Message"
              testID="chat-text"
              value={text}
              maxLength={300}
              onChangeText={setText}
              onSubmitEditing={() => void send(text)}
              returnKeyType="send"
              placeholder="Can I eat tahini? · آكل إيه؟"
            />
          </View>
          <Pressable
            testID="chat-talk"
            accessibilityRole="button"
            accessibilityLabel="Log by talking"
            onPress={() => {
              setTalking(true);
              input.current?.focus();
            }}
            style={({ pressed }) => [styles.mic, pressed && { opacity: 0.85 }]}>
            <Mic color={colors.twinText} size={22} />
          </Pressable>
          <Button testID="chat-send" title="Send" busy={busy} disabled={!text.trim()} onPress={() => void send(text)} />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.lg, gap: space.md, paddingBottom: space.xl },
  examples: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  example: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.chip,
    backgroundColor: colors.surfaceAlt,
  },
  mine: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    backgroundColor: colors.ink,
    borderRadius: radius.card,
    padding: space.md,
  },
  bubble: {
    alignSelf: 'flex-start',
    maxWidth: '95%',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.sm,
  },
  urgent: { backgroundColor: colors.safetySoft, borderColor: colors.safety },
  talk: { paddingHorizontal: space.md, paddingTop: space.sm, backgroundColor: colors.surface },
  mic: {
    width: minTouch + 6,
    height: minTouch + 6,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.twin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
});
