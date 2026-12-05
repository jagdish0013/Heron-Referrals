export function getApiBaseUrl(): string {
  const configuredUrl = import.meta.env.VITE_API_URL;
  return configuredUrl ? configuredUrl.replace(/\/+$/, '') : '';
}
