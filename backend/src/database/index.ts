import { Sequelize } from 'sequelize';

import { buildSequelizeOptions } from '../config/database.js';
import { logger } from '../utils/logger.js';

export const sequelize = new Sequelize(buildSequelizeOptions());

export async function connectDatabase(): Promise<void> {
  try {
    await sequelize.authenticate();
    logger.info('PostgreSQL connection established');
  } catch (error) {
    logger.error({ err: error }, 'Failed to connect to PostgreSQL');
    throw error;
  }
}

export async function closeDatabase(): Promise<void> {
  await sequelize.close();
  logger.info('PostgreSQL connection closed');
}
