import { describe, expect, it } from 'vitest';

import { parseEnv } from '../src/config/env.js';

describe('environment configuration', () => {
  it('applies sensible defaults when optional variables are omitted', () => {
    const config = parseEnv({});

    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4000);
    expect(config.DB_HOST).toBe('localhost');
    expect(config.DB_PORT).toBe(5432);
    expect(config.DB_SSL).toBe(false);
  });

  it('coerces numeric and boolean values from environment strings', () => {
    const config = parseEnv({
      NODE_ENV: 'production',
      PORT: '5000',
      DB_PORT: '5433',
      DB_SSL: 'true',
      DB_POOL_MAX: '20',
    });

    expect(config.NODE_ENV).toBe('production');
    expect(config.PORT).toBe(5000);
    expect(config.DB_PORT).toBe(5433);
    expect(config.DB_SSL).toBe(true);
    expect(config.DB_POOL_MAX).toBe(20);
  });

  it('throws an explicit error for invalid environment values', () => {
    expect(() => parseEnv({ PORT: 'not-a-port' })).toThrow(/Invalid environment configuration/);
  });
});
