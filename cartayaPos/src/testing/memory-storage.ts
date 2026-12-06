/** In-memory stand-in for StorageService, so specs can assert on what is persisted. */
export function memoryStorage(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    data,
    init: async () => undefined,
    get: async <T>(key: string) => (data.get(key) as T | undefined) ?? null,
    set: async (key: string, value: unknown) => void data.set(key, value),
    remove: async (key: string) => void data.delete(key),
    clear: async () => data.clear(),
  };
}
