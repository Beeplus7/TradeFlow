import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { colors } from '../../theme/colors';
import { MarketingArtifactWeb } from './MarketingArtifactWeb';
import { MarketingHomeChrome } from './MarketingHomeChrome';

const ARTIFACT = '/artifacts/tradeflow-8-marketing-pages.html';

type Props = {
  /** Tab id inside the 8-page marketing artifact (matches expo public routes). */
  initialPage?: string;
};

/** Public marketing — navy/gold 8-page artifact with TradFlow chrome. */
export function MarketingArtifactScreen({ initialPage = '/' }: Props) {
  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <MarketingHomeChrome />
      <MarketingArtifactWeb
        src={ARTIFACT}
        title="TradeFlow OS"
        initialPage={initialPage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy, minHeight: 0 },
});