import { Tabs } from 'expo-router/js-tabs';
import { FlaskConical, ListChecks, Sparkles, Sun, UserRound } from 'lucide-react-native';

import { colors, fonts } from '@/theme/tokens';

/** Bottom tabs from docs/plan/08_UX_UI_GUIDELINES.md: Today, Log, Suggest, Twin Lab, Me. */
export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.twinText,
        tabBarInactiveTintColor: colors.inkSoft,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { fontFamily: fonts.bodyMedium, fontSize: 12 },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Today',
          tabBarButtonTestID: 'tab-index',
          tabBarIcon: ({ color, size }) => <Sun color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="log"
        options={{
          title: 'Log',
          tabBarButtonTestID: 'tab-log',
          tabBarIcon: ({ color, size }) => <ListChecks color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="suggest"
        options={{
          title: 'Suggest',
          tabBarButtonTestID: 'tab-suggest',
          tabBarIcon: ({ color, size }) => <Sparkles color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="lab"
        options={{
          title: 'Twin Lab',
          tabBarButtonTestID: 'tab-lab',
          tabBarIcon: ({ color, size }) => <FlaskConical color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="me"
        options={{
          title: 'Me',
          tabBarButtonTestID: 'tab-me',
          tabBarIcon: ({ color, size }) => <UserRound color={color} size={size} strokeWidth={2} />,
        }}
      />
    </Tabs>
  );
}
