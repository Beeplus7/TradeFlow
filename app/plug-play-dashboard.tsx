import { Stack } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { DashboardPlugPlayFrame } from '../src/components/marketing/DashboardPlugPlayFrame';
import { MarketingHomeChrome } from '../src/components/marketing/MarketingHomeChrome';
import { colors } from '../src/theme/colors';

/** Live plug-and-play production dashboard artifact (navy / gold polish). */
export default function PlugPlayDashboardPage() {
  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, title: 'Production dashboard' }} />
      <MarketingHomeChrome />
      {Platform.OS === 'web' ? (
        <DashboardPlugPlayFrame />
      ) : (
        <View style={styles.fallback}>
          <Text style={styles.fallbackText}>
            Open /plug-play-dashboard in the browser for the full desk artifact.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy, minHeight: 0 },
  fallback: { flex: 1, padding: 24, justifyContent: 'center' },
  fallbackText: {
    fontFamily: 'Inter_400Regular',
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
  },
});