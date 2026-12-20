import type { Chat } from '@humantwin/api-client';
import type { Href } from 'expo-router';

import { api, unwrap } from './api';
import { localIso } from './meals';

export async function askAssistant(text: string): Promise<Chat> {
  return unwrap(await api.POST('/api/v1/assistant/chat', { body: { text, local_time: localIso(new Date()) } }));
}

export const LINK: Record<NonNullable<Chat['link']>, { label: [string, string]; href: Href }> = {
  about: { label: ['Fill in your profile', 'املا ملفك'], href: '/profile/about' },
  allergies: { label: ['Open allergies', 'افتح الحساسية'], href: '/profile/allergies' },
  medications: { label: ['Open medicines', 'افتح الأدوية'], href: '/medications' },
  progress: { label: ['Open progress', 'افتح التقدم'], href: '/progress' },
  meal: { label: ['Open the meal form', 'افتح نموذج الوجبة'], href: '/meals/add' },
};

export const EXAMPLES = [
  'Can I eat tahini?',
  'What should I eat for dinner?',
  'I slept 6 hours',
  'ينفع آكل ملوخية؟',
  'فطرت فول وبيض',
  'مشيت نص ساعة',
];
