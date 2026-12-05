import { logger } from '../utils/logger.js';

/**
 * Logs API request method, path, status code, response time, and request ID.
 * Does not log body, headers, or any sensitive data.
 */
export const responseTimeLogger = (req, res, next) => {
    const start = Date.now();
    const requestId = req.requestId || '-';
    res.on('finish', () => {
        const duration = Date.now() - start;
        // Production: only slow (>= 1 s) or failed requests; every request used to add a synchronous log line.
        if (process.env.NODE_ENV === 'production' && process.env.LOG_ALL_REQUESTS !== 'true' && duration < 1000 && res.statusCode < 400) return;
        logger.info(`[${requestId}] ${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
    });
    next();
};
