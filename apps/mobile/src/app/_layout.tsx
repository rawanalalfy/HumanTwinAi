import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { Sora_600SemiBold, Sora_700Bold } from '@expo-google-fonts/sora';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';

import { AuthProvider, useAuth } from '@/lib/auth';
import { useAutoHealthSync } from '@/lib/health/sync';
import { colors, fonts } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());
  const [loaded, error] = useFonts({
    Sora_600SemiBold,
    Sora_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <StatusBar style="light" />
        <Routes />
      </AuthProvider>
    </QueryClientProvider>
  );
}

/** Signed-out users see only sign-in, sign-up and the connection check; everything else needs an account. */
function Routes() {
  const { status } = useAuth();
  useAutoHealthSync();
  if (status === 'loading') return null;
  const signedIn = status === 'signedIn';
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: fonts.headline },
        headerStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: 'minimal',
      }}>
      <Stack.Protected guard={!signedIn} redirectTo="(tabs)">
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account' }} />
      </Stack.Protected>
      {/* Signed out, or the account was just deleted: any personal screen gives way to sign-in, never to another */}
      <Stack.Protected guard={signedIn} redirectTo="sign-in">
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ title: 'Set up your twin', gestureEnabled: false }} />
        <Stack.Screen name="profile/about" options={{ title: 'About you' }} />
        <Stack.Screen name="profile/allergies" options={{ title: 'Allergies' }} />
        <Stack.Screen name="profile/conditions" options={{ title: 'Health conditions' }} />
        <Stack.Screen name="profile/preferences" options={{ title: 'Food preferences' }} />
        <Stack.Screen name="profile/goals" options={{ title: 'Goals' }} />
        <Stack.Screen name="profile/labs" options={{ title: 'Lab results' }} />
        <Stack.Screen name="medications/index" options={{ title: 'Medicines' }} />
        <Stack.Screen name="medications/add" options={{ title: 'Add a medicine' }} />
        <Stack.Screen name="medications/[id]" options={{ title: 'Medicine' }} />
        <Stack.Screen name="meals/add" options={{ title: 'Add a meal' }} />
        <Stack.Screen name="meals/photo" options={{ title: 'Meal from a photo' }} />
        <Stack.Screen name="meals/[id]" options={{ title: 'Meal' }} />
        <Stack.Screen name="records/add" options={{ title: 'Add a record' }} />
        <Stack.Screen name="records/[id]" options={{ title: 'Record' }} />
        <Stack.Screen name="phone-health" options={{ title: 'Phone health data' }} />
        <Stack.Screen name="lab/[id]" options={{ title: 'What if' }} />
        <Stack.Screen name="suggest" options={{ title: 'What should I eat?' }} />
        <Stack.Screen name="me" options={{ title: 'You' }} />
        <Stack.Screen name="twin/history" options={{ title: 'Time machine' }} />
        <Stack.Screen name="plan" options={{ title: 'Week plan' }} />
        <Stack.Screen name="menu" options={{ title: 'Menu check' }} />
        <Stack.Screen name="vitamin-k" options={{ title: 'Vitamin K' }} />
        <Stack.Screen name="report" options={{ title: 'Weekly report' }} />
        <Stack.Screen name="cook" options={{ title: 'Cook with what I have' }} />
        <Stack.Screen name="fix" options={{ title: 'Fix my plate' }} />
        <Stack.Screen name="story" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="sharing" options={{ title: 'Share with a dietitian' }} />
        <Stack.Screen name="assistant" options={{ title: 'Assistant' }} />
        <Stack.Screen name="delete-account" options={{ title: 'Delete my account' }} />
      </Stack.Protected>
      <Stack.Screen name="connection" options={{ title: 'Connection' }} />
      <Stack.Screen name="privacy" options={{ title: 'Privacy notice' }} />
    </Stack>
  );
}
