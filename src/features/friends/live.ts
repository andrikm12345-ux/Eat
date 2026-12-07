import { friendsLiveChanged, friendsLiveProtocol } from './types';

const FALLBACK_REFRESH_MS = 12_000;
const RESYNC_MS = 60_000;
const MAX_RECONNECT_MS = 30_000;

/** Use server signals for immediate updates and reconcile periodically if a signal was missed. */
export function watchFriends(token: string, refresh: () => void): () => void {
  let socket: WebSocket | undefined;
  let reconnect: number | undefined;
  let delay = 1000;
  let lastRefresh = 0;
  const visible = () => document.visibilityState === 'visible';

  function update() {
    lastRefresh = Date.now();
    refresh();
  }

  function disconnect() {
    window.clearTimeout(reconnect);
    const current = socket;
    socket = undefined;
    current?.close();
  }

  function connect() {
    if (socket || !visible() || !navigator.onLine || typeof WebSocket === 'undefined') return;
    const url = new URL('/api/friends/live', window.location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const current = new WebSocket(url, [friendsLiveProtocol, `session.${token}`]);
    socket = current;
    current.onopen = () => {
      if (socket !== current) return;
      delay = 1000;
      // Catch anything saved between the initial GET and the completed handshake.
      update();
    };
    current.onmessage = (event) => {
      if (socket === current && event.data === friendsLiveChanged) update();
    };
    current.onclose = (event) => {
      if (socket !== current) return;
      socket = undefined;
      if (event.wasClean) {
        connect();
      } else {
        reconnect = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_RECONNECT_MS);
      }
    };
  }

  function resume() {
    if (!visible() || !navigator.onLine) {
      disconnect();
      return;
    }
    window.clearTimeout(reconnect);
    update();
    connect();
  }

  const fallback = window.setInterval(() => {
    if (!visible() || !navigator.onLine) return;
    // A missed signal or a change through the backup host is picked up by a slower resync.
    if (!socket || socket.readyState !== WebSocket.OPEN || Date.now() - lastRefresh >= RESYNC_MS)
      update();
  }, FALLBACK_REFRESH_MS);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('online', resume);
  window.addEventListener('offline', disconnect);
  resume();

  return () => {
    disconnect();
    window.clearInterval(fallback);
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('online', resume);
    window.removeEventListener('offline', disconnect);
  };
}
