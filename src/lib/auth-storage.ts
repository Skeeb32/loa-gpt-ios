type SecureStoreLike = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

type LegacyStorageLike = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export function createAuthStorage(
  secure: SecureStoreLike,
  legacy: LegacyStorageLike,
  isWeb: boolean,
) {
  if (isWeb) {
    return {
      async getItem(key: string) { return legacy.getItem(key); },
      async setItem(key: string, value: string) { legacy.setItem(key, value); },
      async removeItem(key: string) { legacy.removeItem(key); },
    };
  }

  return {
    async getItem(key: string) {
      const value = await secure.getItemAsync(key);
      if (value !== null) return value;

      // Move sessions saved by older app builds into protected OS storage.
      const oldValue = legacy.getItem(key);
      if (oldValue !== null) {
        await secure.setItemAsync(key, oldValue);
        legacy.removeItem(key);
      }
      return oldValue;
    },
    async setItem(key: string, value: string) {
      await secure.setItemAsync(key, value);
      legacy.removeItem(key);
    },
    async removeItem(key: string) {
      await secure.deleteItemAsync(key);
      legacy.removeItem(key);
    },
  };
}
