import { Link } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme/colors';

type Props = {
  /** Path under site root, e.g. /artifacts/foo.html */
  src: string;
  title: string;
  /** Route tab inside tradeflow-8-marketing-pages.html */
  initialPage?: string;
};

/** Full-viewport HTML artifact on web; deep-link hint on native. */
export function MarketingArtifactWeb({ src, title, initialPage = '/' }: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const pushGoto = useCallback(() => {
    if (Platform.OS !== 'web' || !initialPage) return;
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'tradeflow_marketing_goto', path: initialPage },
      window.location.origin,
    );
  }, [initialPage]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'tradeflow_marketing_ready') {
        pushGoto();
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pushGoto]);

  useEffect(() => {
    pushGoto();
  }, [pushGoto]);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.frame}>
        <iframe
          ref={(el) => {
            iframeRef.current = el;
          }}
          title={title}
          src={src}
          onLoad={pushGoto}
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