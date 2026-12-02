import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchFriends } from './live';

class TestSocket {
  static OPEN = 1;
  static latest: TestSocket;
  readyState = 0;
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { wasClean: boolean }) => void;

  constructor(
    readonly url: URL,
    readonly protocols: string[],
  ) {
    TestSocket.latest = this;
  }

  open() {
    this.readyState = TestSocket.OPEN;
    this.onopen?.();
  }

  close() {
    this.readyState = 3;
    this.onclose?.({ wasClean: false });
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('live friends feed', () => {
  it('refreshes on a server signal and polls faster while disconnected', () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', TestSocket);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const refresh = vi.fn();
    const stop = watchFriends('test.token', refresh);
    const first = TestSocket.latest;

    try {
      expect(first.url.pathname).toBe('/api/friends/live');
      expect(first.url.search).toBe('');
      expect(first.protocols).toEqual(['eat-friends-v1', 'session.test.token']);
      expect(refresh).toHaveBeenCalledTimes(1);
      first.open();
      expect(refresh).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(12_000);
      expect(refresh).toHaveBeenCalledTimes(2);

      first.onmessage?.({ data: 'something else' });
      expect(refresh).toHaveBeenCalledTimes(2);
      first.onmessage?.({ data: 'changed' });
      expect(refresh).toHaveBeenCalledTimes(3);
      vi.advanceTimersByTime(60_000);
      expect(refresh).toHaveBeenCalledTimes(4);

      first.close();
      vi.advanceTimersByTime(1000);
      expect(TestSocket.latest).not.toBe(first);
      vi.advanceTimersByTime(11_000);
      expect(refresh).toHaveBeenCalledTimes(5);
    } finally {
      stop();
    }
    expect(TestSocket.latest.readyState).toBe(3);
    vi.advanceTimersByTime(30_000);
    expect(refresh).toHaveBeenCalledTimes(5);
  });
});
