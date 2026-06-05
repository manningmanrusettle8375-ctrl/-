function normalizeConfigValue(value, fallback) {
  if (!value || value.includes("%VITE_")) return fallback;
  return value;
}

const runtimeConfig = window.__APP_CONFIG__ || {};

export const appConfig = {
  apiBaseUrl: normalizeConfigValue(runtimeConfig.apiBaseUrl, "/api"),
  userId: normalizeConfigValue(runtimeConfig.userId, "test_user_001")
};
