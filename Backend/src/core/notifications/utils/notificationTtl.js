/** Shared 24h TTL helper for Food notification collections. */
export const NOTIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

/** Admin broadcasts and the customer / restaurant / driver inbox are deleted from the database after 48 hours. */
export const INBOX_TTL_SECONDS = 48 * 60 * 60;

/** expiresAt = createdAt (or now) + 24 hours */
export function computeNotificationExpiresAt(createdAt = new Date()) {
    const base = createdAt instanceof Date ? createdAt : new Date(createdAt);
    const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
    return new Date(safeBase.getTime() + NOTIFICATION_TTL_MS);
}
