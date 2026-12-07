export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export const readJson = async (
  req: Request,
  limit?: number,
): Promise<Record<string, unknown> | null> => {
  try {
    const v: unknown =
      limit === undefined ? await req.json() : JSON.parse(await boundedText(req, limit));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

async function boundedText(req: Request, limit: number): Promise<string> {
  const reader = req.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      void reader.cancel().catch(() => undefined);
      throw new Error('Request body is too large');
    }
    text += decoder.decode(value, { stream: true });
  }
}

export const bearer = (req: Request) =>
  /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1] ?? null;
