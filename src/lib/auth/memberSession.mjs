export const MEMBER_TOKEN_KEY = 'tradeflow_member_token';
export const MEMBER_SIGNOUT = 'tradflow_member_signout';

export function applyFrameMessage(data, storage) {
  if (!data || typeof data !== 'object' || !storage) return 'ignore';
  if (data.type === MEMBER_SIGNOUT) {
    storage.removeItem(MEMBER_TOKEN_KEY);
    storage.removeItem('tradflow_member_desk');
    return 'clear';
  }
  if (data.type === 'tradflow_member_auth' && data.token) {
    storage.setItem(MEMBER_TOKEN_KEY, String(data.token));
    return 'set';
  }
  return 'ignore';
}

/** Parent sign-out: clear this window and every same-origin Captain frame. */
export function clearSignedInFrames() {
  if (typeof window === 'undefined') return;
  applyFrameMessage({ type: MEMBER_SIGNOUT }, window.sessionStorage);
  const origin = window.location.origin;
  document.querySelectorAll('iframe').forEach((frame) => {
    const child = frame.contentWindow;
    if (!child) return;
    try {
      applyFrameMessage({ type: MEMBER_SIGNOUT }, child.sessionStorage);
    } catch {
      /* frame storage not reachable yet */
    }
    try {
      child.postMessage({ type: MEMBER_SIGNOUT }, origin);
    } catch {
      /* frame not ready */
    }
  });
}

/** Test harness: parent store and frame stores end with no member token. */
export function framesAfterSignOut(parentStore, frames) {
  applyFrameMessage({ type: MEMBER_SIGNOUT }, parentStore);
  const messages = [];
  for (const frame of frames) {
    applyFrameMessage({ type: MEMBER_SIGNOUT }, frame.store);
    const message = { type: MEMBER_SIGNOUT };
    frame.received = message;
    messages.push(message);
  }
  return {
    parentToken: parentStore.getItem(MEMBER_TOKEN_KEY),
    frameTokens: frames.map((frame) => frame.store.getItem(MEMBER_TOKEN_KEY)),
    messages,
  };
}
