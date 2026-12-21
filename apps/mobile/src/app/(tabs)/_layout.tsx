import { Tabs } from 'expo-router/js-tabs';
import { ArrowLeftRight, ChartLine, Dna, House, ListChecks } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { colors, fonts } from '@/theme/tokens';

/**
 * Bottom tabs: Today, Log, Twin (the raised button in the middle), What if and Progress.
 * Suggestions open from Today; the person's account and settings open from the profile button on Today.
 */
export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.twinText,
        tabBarInactiveTintColor: colors.inkSoft,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border },
        tabBarLabelStyle: { fontFamily: fonts.bodyMedium, fontSize: 12 },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Today',
          tabBarButtonTestID: 'tab-index',
          tabBarIcon: ({ color, size }) => <House color={color} size={size} strokeWidth={2} />,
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
        name="twin"
        options={{
          title: 'Twin',
          tabBarButtonTestID: 'tab-twin',
          tabBarIcon: ({ focused }) => (
            <View style={[styles.twin, focused && styles.twinOn]}>
              <Dna color={focused ? colors.surface : colors.twinText} size={26} strokeWidth={2} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="whatif"
        options={{
          title: 'What if',
          tabBarButtonTestID: 'tab-whatif',
          tabBarIcon: ({ color, size }) => <ArrowLeftRight color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          title: 'Progress',
          tabBarButtonTestID: 'tab-progress',
          tabBarIcon: ({ color, size }) => <ChartLine color={color} size={size} strokeWidth={2} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // the Twin button sits higher than the others, a round teal-edged disc
  twin: {
    width: 56,
    height: 56,
    borderRadius: 28,
    marginTop: -22,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.twin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  twinOn: { backgroundColor: colors.twin },
});
