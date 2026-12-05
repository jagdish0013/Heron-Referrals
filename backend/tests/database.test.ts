import { afterAll, describe, expect, it } from 'vitest';

import { buildSequelizeOptions } from '../src/config/database.js';
import { closeDatabase, sequelize } from '../src/database/index.js';

describe('PostgreSQL and Sequelize configuration', () => {
  afterAll(async () => {
    await closeDatabase();
  });

  it('configures Sequelize with PostgreSQL dialect and connection pooling', () => {
    const options = buildSequelizeOptions();

    expect(options.dialect).toBe('postgres');
    expect(options.pool?.max).toBeGreaterThan(0);
    expect(options.define?.underscored).toBe(true);
    expect(options.define?.timestamps).toBe(true);
  });

  it('authenticates and executes a query against PostgreSQL', async () => {
    await expect(sequelize.authenticate()).resolves.toBeUndefined();

    const [rows] = await sequelize.query('SELECT 1 + 1 AS sum');
    expect(rows).toEqual([{ sum: 2 }]);
  });
});
