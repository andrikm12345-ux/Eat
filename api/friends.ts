import { envDeps } from '../server/deps.js';
import { friends } from '../server/friends.js';
import { json } from '../server/http.js';

export async function handleFriends(
  request: Request,
  onChange?: (ids: string[]) => void,
): Promise<Response> {
  try {
    return await friends(envDeps(), request, onChange);
  } catch (error) {
    console.error('friends failed', error);
    return json({ error: 'server_error' }, 500);
  }
}

export const GET = (request: Request) => handleFriends(request);
export const POST = GET;
