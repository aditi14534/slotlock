import Redis, { type RedisOptions } from 'ioredis';

const globalForRedis = globalThis as unknown as {
  redis: Redis | undefined;
};

function createRedisClient(): Redis {
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  const isTls = redisUrl.startsWith('rediss://');

  const options: RedisOptions = {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    ...(isTls ? { tls: { rejectUnauthorized: false } } : {}),
  };

  const client = new Redis(redisUrl, options);

  client.on('error', (err) => {
    console.error('[redis] connection error:', err.message);
  });

  return client;
}

/**
 * Shared singleton ioredis client to avoid opening duplicate connections across modules and hot reloads.
 */
export const redis = globalForRedis.redis ?? createRedisClient();

if (process.env.NODE_ENV !== 'production') {
  globalForRedis.redis = redis;
}

export default redis;
