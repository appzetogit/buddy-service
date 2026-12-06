import mongoose from 'mongoose';
import dns from 'dns';
import { config } from './env.js';
import { logger } from '../utils/logger.js';

// Override default DNS servers with Google DNS & Cloudflare DNS to ensure SRV record resolution
dns.setServers(['8.8.8.8', '1.1.1.1']);


/** Throws if Mongoose isn't connected (readyState !== 1). Used by money-critical paths. */
export const assertMongoConnected = () => {
    const state = mongoose.connection.readyState;
    if (state !== 1) {
        const error = new Error(`MongoDB not connected (readyState=${state})`);
        error.code = 'MONGO_NOT_CONNECTED';
        throw error;
    }
    return mongoose.connection;
};

export const connectDB = async () => {
    try {
        // Default pool was 10 connections: under load every request beyond 10 concurrent queries just queued in
        // the driver. 50 is far below MongoDB's own limit even with the 3-instance API pool + workers.
        const poolSize = Number(process.env.MONGO_MAX_POOL_SIZE || 50);
        // Index creation on every start (1000+ createIndex calls) is only needed on the main process; the
        // API-only pool never builds indexes (MONGO_AUTO_INDEX=false forces it off everywhere).
        const autoIndex = !(process.env.API_ONLY === 'true' || process.env.MONGO_AUTO_INDEX === 'false');
        const conn = await mongoose.connect(config.mongodbUri, {
            autoIndex,
            maxPoolSize: Number.isFinite(poolSize) && poolSize > 0 ? poolSize : 50,
            serverSelectionTimeoutMS: Number(process.env.MONGO_CONNECT_TIMEOUT_MS || 10000),
            socketTimeoutMS: Number(process.env.MONGO_SOCKET_TIMEOUT_MS || 45000),
        });
        logger.info(`MongoDB connected: ${conn.connection.host}`);
    } catch (error) {
        logger.error(`MongoDB connection error: ${error.message}`);
        process.exit(1);
    }
};

/**
 * Close MongoDB connection (e.g. graceful shutdown).
 * @returns {Promise<void>}
 */
export const disconnectDB = async () => {
    await mongoose.connection.close();
    logger.info('MongoDB connection closed');
};
