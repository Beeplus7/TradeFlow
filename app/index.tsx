import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { MarketingArtifactWeb } from '../src/components/marketing/MarketingArtifactWeb';
import { colors } from '../src/theme/colors';

/**
 * Public home — 8-page marketing artifact (navy / gold), TradFlow-branded.
 */
export default function MarketingHome() {
  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <MarketingArtifactWeb
        src="/artifacts/tradeflow-8-marketing-pages.html"
        title="TradeFlow OS"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
});