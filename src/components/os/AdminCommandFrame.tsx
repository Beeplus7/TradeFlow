import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  ensureMemberTokenFromSupabase,
  readMemberToken,
} from '../../lib/auth/memberDesk';
import { readCaptainToken } from '../../lib/auth/captainDesk';

const IFRAME_SRC = '/artifacts/tradeflow-admin-command-os/index.html';

/** Admin Command OS artifact — captain or allowlisted member token bridge. */
export function AdminCommandFrame() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const pushAuth = async () => {
      const captainTok = readCaptainToken();
      let token = captainTok || (await ensureMemberTokenFromSupabase()) || readMemberToken();
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'tradflow_admin_auth',
          token,
          mode: captainTok ? 'captain' : captainMode(token),
        },
        window.location.origin,
      );
    };

    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'tradflow_admin_ready') void pushAuth();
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
        ref={iframeRef}
        title="TradeFlow Admin Command OS"
        src={IFRAME_SRC}
        style={iframeStyle}
        allow="clipboard-write"
      />
    </View>
  );
}

function captainMode(token: string | null): 'captain' | 'member' {
  if (!token) return 'member';
  try {
    const payload = token.split('.')[0];
    const body = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return body.role === 'captain' ? 'captain' : 'member';
  } catch {
    return 'member';
  }
}

const iframeStyle = {
  border: 'none',
  width: '100%',
  height: '100%',
  minHeight: '100vh',
  background: '#081426',
} as const;

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: '#0A1931', width: '100%' },
});
