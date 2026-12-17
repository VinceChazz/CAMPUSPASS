import * as SecureStore from 'expo-secure-store';

/**
 * Bearer token storage backed by the platform keystore (iOS Keychain /
 * Android Keystore via expo-secure-store). Tokens are never written to
 * AsyncStorage or logs. Accessible only after first unlock, on this device.
 */
const TOKEN_KEY = 'campuspass.accessToken';
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const tokenStore = {
  get(): Promise<string | null> {
    return SecureStore.getItemAsync(TOKEN_KEY, OPTIONS);
  },
  async set(token: string): Promise<void> {
    await SecureStore.setItemAsync(TOKEN_KEY, token, OPTIONS);
  },
  async clear(): Promise<void> {
    await SecureStore.deleteItemAsync(TOKEN_KEY, OPTIONS);
  },
};
