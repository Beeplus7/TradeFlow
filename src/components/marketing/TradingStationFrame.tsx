import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  ensureMemberTokenFromSupabase,
  readMemberToken,
} from '../../lib/auth/memberDesk';
import { colors } from '../../theme/colors';

const IFRAME_SRC = '/artifacts/tradeflow-trading-station/index.html';

/** Trading station artifact with member token bridge for bot/station APIs. */
export function TradingStationFrame() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const pushAuth = async () => {
      let token = readMemberToken();
      if (!token) {
        token = await ensureMemberTokenFromSupabase();
      }
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'tradflow_member_auth', token },
        window.location.origin,
      );
    };

    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'tradflow_station_ready') void pushAuth();
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (Platform.OS !== 'web') {
    return null;
  }

  return (
    <View style={styles.frame}>
      <iframe
        ref={(el) => {
          iframeRef.current = el;
        }}
        title="TradeFlow Trading Station"
        src={IFRAME_SRC}
        onLoad={() => {
          void (async () => {
            let token = readMemberToken();
            if (!token) {
              token = await ensureMemberTokenFromSupabase();
            }
            iframeRef.current?.contentWindow?.postMessage(
              { type: 'tradflow_member_auth', token },
              window.location.origin,
            );
          })();
        }}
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

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 0 },
});