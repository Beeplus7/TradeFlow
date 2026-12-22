import { ScrollView, StyleSheet, Text } from 'react-native';
import { Stack } from 'expo-router';
import { colors } from '../src/theme/colors';

export default function TermsPage() {
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.inner}>
      <Stack.Screen options={{ title: 'Terms', headerShown: false }} />
      <Text style={styles.kicker}>TRADEFLOW</Text>
      <Text style={styles.title}>Terms of use</Text>
      <Text style={styles.body}>
        TradeFlow terms of use for tradflow.online. The Captain journey on this site is paper trading. It does not send orders to a live exchange.
        TFC is service credit inside TradeFlow. It is not a deposit, not e-money, and not your trading capital.
      </Text>
      <Text style={styles.body}>
        Stripe checkout on this site is in test mode until the owner switches it. A test payment is not a live charge.
        Nothing on this site is investment advice or a fund. You can lose money when you trade with your own broker.
      </Text>
      <Text style={styles.body}>
        You must sign in with an account you control. Do not share the member session. Kill-Switch and Pause stop paper activity inside TradeFlow. They do not close a position at a broker, because live exchange access is off.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
  inner: { padding: 24, paddingBottom: 120, maxWidth: 760 },
  kicker: { color: colors.gold, fontFamily: 'JetBrainsMono_400Regular', letterSpacing: 1.4, fontSize: 12 },
  title: { color: colors.white, fontFamily: 'Montserrat_800ExtraBold', fontSize: 32, marginTop: 8, marginBottom: 16 },
  body: { color: colors.text, fontFamily: 'Inter_400Regular', fontSize: 16, lineHeight: 24, marginBottom: 14 },
});
