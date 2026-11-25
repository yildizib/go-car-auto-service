/** Shared between uploader and cross-tenant worker; never changes by deployment. */
export const keyPattern = /^[a-f0-9]{64}$/;
export const lockSql =
  "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-media:' || $1::text, 0))";
