import { randomUUID } from 'node:crypto';
import redis from '../config/redis';

const DEFAULT_LOCK_TTL_SECONDS = 300;

const RELEASE_LOCK_LUA_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export function buildSlotLockKey(
  orgId: string,
  staffId: string,
  startTimeISO: string
): string {
  return `lock:slot:${orgId}:${staffId}:${startTimeISO}`;
}

/**
 * Atomically acquire an exclusive distributed lock for a staff slot in Redis.
 * Returns the ownership token when acquired, or null if the slot is already locked.
 */
export async function acquireSlotLock(
  orgId: string,
  staffId: string,
  startTimeISO: string,
  ttlSeconds = DEFAULT_LOCK_TTL_SECONDS
): Promise<string | null> {
  const key = buildSlotLockKey(orgId, staffId, startTimeISO);
  const lockToken = randomUUID();

  const result = await redis.set(key, lockToken, 'EX', ttlSeconds, 'NX');
  return result === 'OK' ? lockToken : null;
}

/**
 * Atomically release a slot lock only if the stored token matches the caller's lockToken.
 */
export async function releaseSlotLock(
  orgId: string,
  staffId: string,
  startTimeISO: string,
  lockToken: string
): Promise<boolean> {
  const key = buildSlotLockKey(orgId, staffId, startTimeISO);
  const deletedCount = await redis.eval(RELEASE_LOCK_LUA_SCRIPT, 1, key, lockToken);
  return Number(deletedCount) === 1;
}
