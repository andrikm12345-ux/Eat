import { envDeps } from '../server/deps.js';
import { friends } from '../server/friends.js';
import { json } from '../server/http.js';

async function run(request: Request): Promise<Response> {
  try {
    return await friends(envDeps(), request);
  } catch (error) {
    console.error('friends failed', error);
    return json({ error: 'server_error' }, 500);
  }
}

export const GET = run;
export const POST = run;
