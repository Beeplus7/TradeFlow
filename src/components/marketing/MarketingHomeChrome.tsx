import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { brandCopy, colors } from '../../theme/colors';

/** Fixed nav above full-screen marketing iframe on public home. */
export function MarketingHomeChrome() {
  return (
    <View style={styles.bar}>
      <View style={styles.inner}>
        <Link href="/" asChild>
          <Pressable style={styles.brandWrap}>
            <Text style={styles.brand}>TradFlow</Text>
          </Pressable>
        </Link>
        <View style={styles.actions}>
          <Link href="/app/login" asChild>
            <Pressable style={styles.ghost}>
              <Text style={styles.ghostText}>Sign in</Text>
            </Pressable>
          </Link>
          <Link href="/app/login" asChild>
            <Pressable style={styles.cta}>
              <Text style={styles.ctaText}>Enter OS</Text>
            </Pressable>
          </Link>
        </View>
      </View>
      <Text style={styles.strip}>{brandCopy.primary}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    zIndex: 40,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.navy,
  },
  inner: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 12,
  },
  brandWrap: { flexShrink: 0 },
  brand: {
    fontFamily: 'Montserrat_800ExtraBold',
    fontSize: 22,
    color: colors.gold,
    letterSpacing: -0.5,
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ghost: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ghostText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    color: colors.text,
  },
  cta: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: colors.gold,
  },
  ctaText: {
    fontFamily: 'Montserrat_700Bold',
    fontSize: 13,
    color: colors.navy,
  },
  strip: {
    textAlign: 'center',
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 9,
    letterSpacing: 1.4,
    color: colors.goldLight,
    paddingBottom: 6,
  },
});