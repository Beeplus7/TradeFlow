declare module '*memberSession.mjs' {
  export const MEMBER_TOKEN_KEY: string;
  export const MEMBER_SIGNOUT: string;
  export function applyFrameMessage(
    data: { type?: string; token?: string } | null,
    storage: {
      getItem(key: string): string | null;
      setItem(key: string, value: string): void;
      removeItem(key: string): void;
    },
  ): 'set' | 'clear' | 'ignore';
  export function clearSignedInFrames(): void;
  export function framesAfterSignOut(
    parentStore: {
      getItem(key: string): string | null;
      setItem(key: string, value: string): void;
      removeItem(key: string): void;
    },
    frames: Array<{
      store: {
        getItem(key: string): string | null;
        setItem(key: string, value: string): void;
        removeItem(key: string): void;
      };
      received?: { type: string };
    }>,
  ): {
    parentToken: string | null;
    frameTokens: Array<string | null>;
    messages: Array<{ type: string }>;
  };
}
