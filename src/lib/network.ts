// Abort the underlying fetch. A failed write may still have reached the server.
export function withTimeout(fetcher: typeof fetch, timeout = 20_000): typeof fetch {
  return async (input, options) => {
    const signal = options?.signal ?? (typeof input === 'object' && 'signal' in input ? input.signal : undefined);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel);
    const timer = setTimeout(cancel, timeout);
    try {
      return await fetcher(input, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  };
}
