/** `<tenantId>/<yyyy>/<mm>/<assetId>` in UTC; nothing in it comes from the client. */
export function buildStorageKey(tenantId: string, assetId: string, now: Date): string {
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${tenantId}/${yyyy}/${mm}/${assetId}`;
}
