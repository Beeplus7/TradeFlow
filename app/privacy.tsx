import { ScrollView, StyleSheet, Text } from 'react-native';
import { Stack } from 'expo-router';
import { colors } from '../src/theme/colors';

export default function PrivacyPage() {
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.inner}>
      <Stack.Screen options={{ title: 'Privacy', headerShown: false }} />
      <Text style={styles.kicker}>TRADEFLOW</Text>
      <Text style={styles.title}>Privacy notice</Text>
      <Text style={styles.body}>
        TradeFlow privacy notice for tradflow.online. This page is the privacy policy URL for sign-in.
        TradeFlow stores the account email, display name, paper-trading journey, TFC service-credit ledger, and optional bank details you save for an unused-TFC refund.
      </Text>
      <Text style={styles.body}>
        Sign-in can use email and password or Google. Google receives the sign-in request. TradeFlow asks only for the openid, email, and profile scopes so it can recognise the same member.
        Payment cards are handled by Stripe in test mode while the product is in staged beta. TradeFlow does not store the card number.
      </Text>
      <Text style={styles.body}>
        Trading capital stays in your own exchange account. Live exchange access is off. TradeFlow does not sell member lists.
        To ask for a copy or a deletion, use the in-app mailbox at /app/support while signed in.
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
