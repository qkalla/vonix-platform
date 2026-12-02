type AccountEventListener = (code: string) => void;

const listeners = new Set<AccountEventListener>();

export function subscribeAccountEvents(listener: AccountEventListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitAccountEvent(code: string): void {
  listeners.forEach((listener) => {
    try {
      listener(code);
    } catch {
      // listener errors must not break API error handling
    }
  });
}
