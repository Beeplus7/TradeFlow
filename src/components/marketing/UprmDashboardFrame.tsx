import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  ensureMemberTokenFromSupabase,
  readMemberToken,
} from '../../lib/auth/memberDesk';
import { colors } from '../../theme/colors';

const IFRAME_SRC = '/artifacts/tradeflow-uprm-dashboard/index.html';

/** Full-viewport UPRM dashboard artifact with member session bridge. */
export function UprmDashboardFrame() {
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
      const t = ev.data?.type;
      if (t === 'tradeflow_uprm_ready' || t === 'tradeflow_dashboard_ready') {
        void pushAuth();
        return;
      }
      if (t === 'tradeflow_os_navigate' && typeof ev.data?.path === 'string') {
        const path = ev.data.path as string;
        try {
          router.push(path as never);
        } catch {
          window.location.assign(path.startsWith('/') ? path : `/${path}`);
        }
      }
    };

    window.addEventListener('message', onMessage);
    void pushAuth();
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
        title="TradeFlow UPRM Home"
        src={IFRAME_SRC}
        onLoad={() => {
          void (async () => {
            let token = readMemberToken();
            if (!token) {
              token = await ensureMemberTokenFromSupabase();
            }
            iframeRef.current?.contentWindow?.postMessage(
              { type: 'tradeflow_member_auth', token },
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