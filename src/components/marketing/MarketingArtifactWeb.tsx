import { Link } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme/colors';

type Props = {
  /** Path under site root, e.g. /artifacts/foo.html */
  src: string;
  title: string;
};

/** Full-viewport HTML artifact on web; deep-link hint on native. */
export function MarketingArtifactWeb({ src, title }: Props) {
  if (Platform.OS === 'web') {
    return (
      <View style={styles.frame}>
        <iframe
          title={title}
          src={src}
          style={{
            border: 'none',
            width: '100%',
            height: '100%',
            background: colors.navy,
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.fallback}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.copy}>
        Open the polished TradeFlow marketing artifact in your browser for the full
        navy–gold layout.
      </Text>
      <Link href={src as any} asChild>
        <Pressable style={styles.btn}>
          <Text style={styles.btnText}>Open artifact</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    width: '100%',
    minHeight: '100vh' as unknown as number,
    backgroundColor: colors.navy,
  },
  fallback: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 16,
    backgroundColor: colors.navy,
  },
  title: {
    fontFamily: 'Montserrat_800ExtraBold',
    fontSize: 22,
    color: colors.white,
  },
  copy: {
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: colors.textMuted,
  },
  btn: {
    alignSelf: 'flex-start',
    backgroundColor: colors.gold,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnText: {
    fontFamily: 'Montserrat_700Bold',
    color: colors.navy,
    fontSize: 14,
  },
});