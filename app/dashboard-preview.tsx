import { Redirect, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { UprmDashboardFrame } from '../src/components/marketing/UprmDashboardFrame';
import { useAuth } from '../src/lib/auth/AuthProvider';
import { colors } from '../src/theme/colors';

/** Main UPRM production home — navy/gold desk (replaces plug-and-play artifact). */
export default function DashboardPreviewPage() {
  const { user, loading } = useAuth();

  if (!loading && !user) {
    return <Redirect href="/app/login" />;
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, title: 'UPRM Home' }} />
      <UprmDashboardFrame />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
});