import { handleFriends } from '../api/friends.js';
import handler from '../netlify/functions/api.mjs';
import { envDeps } from '../server/deps.js';
import { userOf } from '../server/handlers.js';
import { json } from '../server/http.js';
import { friendsLiveProtocol } from '../src/features/friends/types.js';
import { FriendsLive } from './FriendsLive.js';

export { FriendsLive };

type Env = { FRIENDS_LIVE: DurableObjectNamespace<FriendsLive> };

async function openFriendsSocket(request: Request, url: URL, env: Env): Promise<Response> {
  if (request.method !== 'GET' || request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return json({ error: 'websocket_required' }, 426);
  if (request.headers.get('origin') !== url.origin) return json({ error: 'forbidden' }, 403);

  // Browsers cannot attach Authorization to a WebSocket handshake. Keep the existing session
  // token in the request header, and negotiate only the public protocol name.
  const [protocol, authorization, ...extra] = (request.headers.get('sec-websocket-protocol') ?? '')
    .split(',')
    .map((part) => part.trim());
  const token = authorization?.match(/^session\.([\w-]+\.[\w-]+)$/)?.[1];
  if (protocol !== friendsLiveProtocol || !token || extra.length)
    return json({ error: 'unauthorized' }, 401);

  const authRequest = new Request(url, { headers: { authorization: `Bearer ${token}` } });
  const id = await userOf(envDeps(), authRequest);
  if (!id) return json({ error: 'unauthorized' }, 401);
  return env.FRIENDS_LIVE.getByName(id).fetch('https://friends.internal/live', {
    headers: { upgrade: 'websocket' },
  });
}

/** Static files are served by Workers Assets. Other API requests go to the shared router. */
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | Response {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    if (path === '/api/friends/live') return openFriendsSocket(request, url, env);
    if (path === '/api/friends' && request.method === 'POST') {
      return handleFriends(request, (ids) => {
        ctx.waitUntil(
          Promise.allSettled(ids.map(async (id) => env.FRIENDS_LIVE.getByName(id).notify())),
        );
      });
    }
    return handler(request);
  },
};
