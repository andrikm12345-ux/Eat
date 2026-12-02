import { DurableObject } from 'cloudflare:workers';
import { friendsLiveChanged, friendsLiveProtocol } from '../src/features/friends/types.js';

const CONNECTION_TTL_MS = 5 * 60 * 1000;

/** One object per authenticated account. Push only an invalidation, never a post or a login. */
export class FriendsLive extends DurableObject {
  async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(Date.now() + CONNECTION_TTL_MS);
    const init = {
      status: 101,
      webSocket: client,
      headers: { 'sec-websocket-protocol': friendsLiveProtocol },
    };
    return new Response(null, init);
  }

  notify(): void {
    for (const socket of this.ctx.getWebSockets()) {
      // Reopen and authorize again before sending any newer changes to an expired connection.
      if (Date.now() >= Number(socket.deserializeAttachment())) {
        socket.close(1000, 'Reconnect');
      } else if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(friendsLiveChanged);
        } catch {
          // The peer may have gone away since getWebSockets. Other tabs still get the signal.
        }
      }
    }
  }

  webSocketMessage(socket: WebSocket): void {
    socket.close(1008);
  }

  webSocketClose(socket: WebSocket, code: number, reason: string): void {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
      socket.close(code, reason);
    } else {
      socket.close();
    }
  }
}
