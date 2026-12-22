import { Link } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme/colors';

/** Web toolbar above UPRM iframe — Command Center + Trade Journey. */
export function UprmNavChrome() {
  if (Platform.OS !== 'web') {
    return null;
  }

  return (
    <View style={styles.toolbar}>
      <View style={styles.leftActions}>
        <Link href="/app/trade-journey?ignite=1" asChild>
          <Pressable style={styles.fireBtn}>
            <Text style={styles.fireText}>FIRE</Text>
          </Pressable>
        </Link>
        <Link href="/app/trade-journey" asChild>
          <Pressable>
            <Text style={styles.link}>Trade Journey</Text>
          </Pressable>
        </Link>
      </View>
      <Text style={styles.title}>UPRM HOME · ANALYTICAL DESK</Text>
      <View style={styles.side} />
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.navyDeep,
    zIndex: 20,
  },
  title: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    letterSpacing: 1.2,
    color: colors.gold,
    textAlign: 'center',
    flexShrink: 1,
  },
  link: {
    fontFamily: 'Inter_600SemiBold',
    color: colors.goldLight,
    fontSize: 12,
  },
  leftActions: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  side: { flex: 1 },
  fireBtn: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: colors.gold,
    borderWidth: 2,
    borderColor: colors.goldLight,
  },
  fireText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    letterSpacing: 1.5,
    color: '#14100A',
  },
});