/**
 * A small tap felt in the hand when something is saved, refused or chosen (UI polish, INC-08). Never the only signal:
 * the same thing is always shown in words. Phones without a vibration motor, and the web, simply do nothing.
 */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const ok = Platform.OS === 'ios' || Platform.OS === 'android';
const quiet = () => undefined;

export const haptic = {
  saved: () => ok && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(quiet),
  problem: () => ok && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(quiet),
  choose: () => ok && Haptics.selectionAsync().catch(quiet),
};
