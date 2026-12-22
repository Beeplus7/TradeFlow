import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  ensureMemberTokenFromSupabase,
  readMemberToken,
} from '../../lib/auth/memberDesk';
import { colors } from '../../theme/colors';

const IFRAME_SRC = '/artifacts/tradeflow-captain-ignition/index.html';

function captainIframeSrc(): string {
  if (typeof window === 'undefined') return IFRAME_SRC;
  const params = new URLSearchParams(window.location.search);
  const ignite = params.get('ignite');
  const createNew = params.get('create_new');
  const journey = params.get('journey') || window.localStorage.getItem('tradeflow_selected_journey');
  const q = new URLSearchParams();
  if (ignite) q.set('ignite', ignite);
  if (createNew) q.set('create_new', createNew);
  if (journey) q.set('journey', journey);
  const qs = q.toString();
  return qs ? `${IFRAME_SRC}?${qs}` : IFRAME_SRC;
}

/** Captain Ignition + TFC wallet artifact with member token bridge. */
export function CaptainIgnitionFrame() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    let stopped = false;
    let nextEnsureAt = 0;

    const pushAuth = async () => {
      if (stopped) return;
      let token = readMemberToken();
      if (!token && Date.now() >= nextEnsureAt) {
        nextEnsureAt = Date.now() + 5000;
        token = await ensureMemberTokenFromSupabase();
      }
      const frame = iframeRef.current?.contentWindow;
      if (!frame || !token) return;
      try {
        frame.sessionStorage.setItem('tradeflow_member_token', token);
      } catch {
        /* iframe not same-origin yet */
      }
      try {
        frame.postMessage({ type: 'tradflow_member_auth', token }, window.location.origin);
      } catch {
        /* iframe document still settling */
      }
    };

    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'tradflow_captain_ready') void pushAuth();
    };

    window.addEventListener('message', onMessage);
    const id = window.setInterval(() => void pushAuth(), 1000);
    void pushAuth();
    return () => {
      stopped = true;
      window.clearInterval(id);
      window.removeEventListener('message', onMessage);
    };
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
        title="TradeFlow Captain Ignition"
        src={captainIframeSrc()}
        onLoad={() => {
          void (async () => {
            let token = readMemberToken();
            if (!token) token = await ensureMemberTokenFromSupabase();
            const frame = iframeRef.current?.contentWindow;
            if (!frame || !token) return;
            try {
              frame.sessionStorage.setItem('tradeflow_member_token', token);
            } catch {
              /* iframe not ready */
            }
            try {
              frame.postMessage({ type: 'tradflow_member_auth', token }, window.location.origin);
            } catch {
              /* iframe not ready */
            }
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