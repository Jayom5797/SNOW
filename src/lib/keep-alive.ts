/**
 * The deployed gateway drops a request that stays silent for about 25s. This answers at once,
 * sends whitespace while the work runs, then the JSON (leading whitespace is valid JSON).
 *
 * The status is always 200 because headers go out first, so clients must check `error` in the
 * body. Do authentication and input validation before calling this, with normal status codes.
 */
export function keepAliveJson(work: () => Promise<unknown>): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          open = false; // the client went away
        }
      };
      send(' ');
      timer = setInterval(() => send(' '), 5000);
      try {
        send(JSON.stringify(await work()));
      } catch (err) {
        send(JSON.stringify({ error: err instanceof Error ? err.message : 'Request failed.' }));
      } finally {
        clearInterval(timer);
        if (open) controller.close();
      }
    },
    cancel() {
      clearInterval(timer);
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // no-transform keeps compression from buffering the heartbeat.
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
