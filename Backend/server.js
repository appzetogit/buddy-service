import { withLock } from './src/utils/redisLock.js';
import http from 'http';
import app from './src/app.js';
import { config } from './src/config/env.js';
import { validateConfig } from './src/config/validateEnv.js';
import { connectDB, disconnectDB } from './src/config/db.js';
import { connectRedis, closeRedis } from './src/config/redis.js';
import { initSocket } from './src/config/socket.js';
import { initializeQueues, closeBullMQConnection } from './src/queues/index.js';
import { expireExpiredOffers } from './src/modules/food/admin/services/admin.service.js';
import { seedDefaultAdmin } from './src/core/admin/seedAdmin.js';
import { syncExpiredFssaiNotifications } from './src/modules/food/restaurant/services/fssaiExpiry.service.js';

import { logger } from './src/utils/logger.js';
import { initializeFirebaseRealtime } from './src/config/firebase.js';

const SHUTDOWN_TIMEOUT_MS = 10000;
let server = null;
let expireOffersInterval = null;
let fssaiExpiryInterval = null;
let autoOnlineInterval = null;
let scheduledAlertInterval = null;
let stuckOrdersWatchdogInterval = null;

const gracefulShutdown = async (signal) => {
    logger.info(`${signal} received, starting graceful shutdown`);
    if (!server) {
        process.exit(0);
        return;
    }
    server.close(async () => {
        try {
            await disconnectDB();
            await closeRedis();
            await closeBullMQConnection();
            if (expireOffersInterval) clearInterval(expireOffersInterval);
            if (fssaiExpiryInterval) clearInterval(fssaiExpiryInterval);
            if (autoOnlineInterval) clearInterval(autoOnlineInterval);
            if (scheduledAlertInterval) clearInterval(scheduledAlertInterval);
            if (stuckOrdersWatchdogInterval) clearInterval(stuckOrdersWatchdogInterval);
            logger.info('Graceful shutdown complete');
            process.exit(0);
        } catch (err) {
            logger.error(`Shutdown error: ${err.message}`);
            process.exit(1);
        }
    });
    setTimeout(() => {
        logger.error('Shutdown timeout, forcing exit');
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
};

/**
 * API_ONLY=true: a stateless read-only API worker (used as the scaled-out "api pool" in pm2 cluster mode).
 * It serves HTTP only - no Socket.IO, Taxi dispatch/surge loops, watchdogs, queues or schedulers - so any
 * number of copies can run without doing the background jobs twice. The single main process keeps all of that.
 */
const startApiOnly = async () => {
    validateConfig();
    await connectDB();
    if (config.redisEnabled) await connectRedis();
    const httpServer = http.createServer(app);
    server = httpServer.listen(config.port, config.host, () => {
        logger.info(`API-only worker (pid ${process.pid}) listening on ${config.host}:${config.port}`);
    });
    server.keepAliveTimeout = 65000; // longer than nginx's upstream keepalive so reused connections are never cut mid-request
    server.headersTimeout = 66000;
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('uncaughtException', (err) => { logger.error(`Uncaught Exception: ${err?.message || err}`); process.exit(1); });
};

const startServer = async () => {
    try {
        if (process.env.API_ONLY === 'true') {
            await startApiOnly();
            return;
        }
        validateConfig();
        initializeFirebaseRealtime();

        // 1. Connect to Database (MongoDB)
        await connectDB();

        // Seed default admin for unified admin panel (first startup only)
        await seedDefaultAdmin();

        // 2. Create HTTP server from Express app
        const httpServer = http.createServer(app);

        // 3. Initialize Socket.IO with the HTTP server (Redis adapter when Redis enabled)
        const platformIo = await initSocket(httpServer);

        // Live red counts on the admin sidebar.
        try {
            const { watchSidebarBadges } = await import('./src/core/admin/sidebarBadges.js');
            watchSidebarBadges(platformIo);
        } catch (err) {
            logger.error(`Live sidebar badges failed to start (panel still polls): ${err.message}`);
        }

        // Taxi (riders + admin). Isolated: if anything here fails, Food and Quick Commerce keep running.
        try {
            const { registerTaxiSocket } = await import('./src/modules/taxi/socket/index.js');
            registerTaxiSocket(platformIo);
            const { restoreScheduledDispatches, startDispatchRecoveryLoop } = await import('./src/modules/taxi/services/dispatchService.js');
            await restoreScheduledDispatches();
            startDispatchRecoveryLoop();
            const { startSurgeEngineLoop } = await import('./src/modules/taxi/services/surgeService.js');
            startSurgeEngineLoop();
            // "Head out now" / "pickup time" reminders for rides booked ahead.
            const { startScheduledRideReminderLoop } = await import('./src/modules/taxi/services/scheduledRideReminderService.js');
            startScheduledRideReminderLoop();
            logger.info('Taxi module ready (socket, dispatch recovery, surge engine, scheduled-ride reminders)');
        } catch (err) {
            logger.error(`Taxi module failed to start (Food / Quick Commerce unaffected): ${err.message}`);
        }

        // Late Food / QC / Taxi orders: one alert to admin (+ restaurant / seller). Isolated like the others.
        try {
            const { startLateOrderAlerts } = await import('./src/core/lateOrderAlerts.service.js');
            startLateOrderAlerts();
        } catch (err) {
            logger.error(`Late-order alerts failed to start (orders unaffected): ${err.message}`);
        }

        // Full day gig offer: counts each rider's working minutes.
        try {
            const { startGigOfferClock } = await import('./src/modules/common/gigs/gigOffer.service.js');
            startGigOfferClock();
        } catch (err) {
            logger.error(`Gig offer clock failed to start (orders unaffected): ${err.message}`);
        }

        if (config.redisEnabled) {
            await connectRedis();
        }
        
        // 5a. Watchdog: Recover stuck orders from previous run
        try {
            const { recoverStuckOrders } = await import('./src/modules/food/orders/services/order.service.js');
            await recoverStuckOrders();
        } catch (err) {
            logger.error(`Watchdog startup error: ${err.message}`);
        }

        // 5. Conditionally initialize BullMQ queues.
        // BullMQ requires Redis; skip queue bootstrap when Redis is disabled.
        if (config.bullmqEnabled && config.redisEnabled) {
            try {
                initializeQueues();
            } catch (err) {
                logger.error(`BullMQ initialization error (server continues): ${err.message}`);
            }
        } else if (config.bullmqEnabled && !config.redisEnabled) {
            logger.warn('BullMQ is enabled but Redis is disabled. Queue initialization skipped.');
        }

        // Make the degraded dispatch path visible at boot rather than as a per-job warning.
        // Without BullMQ, addOrderJob() is a no-op, so tryAutoAssign cannot re-queue its own
        // DISPATCH_TIMEOUT_CHECK. Re-hunting then depends entirely on recoverStuckOrders(),
        // which runs every 30s below and now also heals orders left in 'offered'.
        if (!config.bullmqEnabled || !config.redisEnabled) {
            logger.warn(
                'Dispatch retries are running in WATCHDOG-ONLY mode ' +
                `(BULLMQ_ENABLED=${config.bullmqEnabled}, REDIS_ENABLED=${config.redisEnabled}). ` +
                'Re-offers happen on the 30s watchdog instead of the 60s job. ' +
                'Enable Redis + BullMQ for precise timing — and confirm the Socket.IO Redis ' +
                'adapter attaches first, or worker-process emits will be silently dropped.',
            );
        }

        // 6. Start the HTTP server
        // keep-alive longer than nginx's upstream keepalive so reused connections are not cut mid-request
        httpServer.keepAliveTimeout = 65000;
        httpServer.headersTimeout = 66000;
        server = httpServer.listen(config.port, config.host, () => {
            logger.info(`Server running in ${config.nodeEnv} mode on ${config.host}:${config.port}`);
            console.log(`🌐 [URL] http://localhost:${config.port}`);
        });

        const runExpire = async () => {
            try {
                await expireExpiredOffers();
            } catch (err) {
                logger.error(`Expire offers error: ${err.message}`);
            }
        };
        runExpire();
        expireOffersInterval = setInterval(() => withLock('expire-offers', 240000, runExpire), 5 * 60 * 1000);

        const runFssaiExpirySync = async () => {
            try {
                await syncExpiredFssaiNotifications();
            } catch (err) {
                logger.error(`FSSAI expiry sync error: ${err.message}`);
            }
        };
        runFssaiExpirySync();
        fssaiExpiryInterval = setInterval(() => withLock('fssai-sync', 3300000, runFssaiExpirySync), 60 * 60 * 1000);

        // Restaurants go online at opening time and offline at closing time by themselves.
        const runAutoOnline = async () => {
            try {
                const { sweepAutoOnline } = await import('./src/modules/food/restaurant/services/autoOnline.service.js');
                await sweepAutoOnline();
            } catch (err) {
                logger.error(`Auto online/offline error: ${err.message}`);
            }
        };
        autoOnlineInterval = setInterval(() => withLock('auto-online', 50000, runAutoOnline), 60 * 1000);

        const runSelfieCleanup = async () => {
            try {
                const { cleanupExpiredSelfieChecks } = await import('./src/core/identity/driverSelfieCheck.service.js');
                await cleanupExpiredSelfieChecks();
            } catch (err) {
                logger.error(`Selfie check cleanup error: ${err.message}`);
            }
        };
        setInterval(() => withLock('selfie-check-cleanup', 3300000, runSelfieCleanup), 60 * 60 * 1000);

        // Order-target bonuses a completed delivery did not trigger (Every 5 minutes)
        const runEarningAddonSweep = async () => {
            try {
                const { sweepEarningAddons } = await import('./src/modules/food/delivery/services/earningAddon.service.js');
                await sweepEarningAddons();
            } catch (err) {
                logger.error(`Earning addon sweep error: ${err.message}`);
            }
        };
        setInterval(() => withLock('earning-addons', 240000, runEarningAddonSweep), 5 * 60 * 1000);

        // Scheduled Order Pre-Alerts (Every 1 minute)
        const runScheduledAlerts = async () => {
            try {
                const { processScheduledOrderAlerts } = await import('./src/modules/food/orders/services/order.service.js');
                await processScheduledOrderAlerts();
            } catch (err) {
                logger.error(`Scheduled alert error: ${err.message}`);
            }
        };
        runScheduledAlerts();
        scheduledAlertInterval = setInterval(() => withLock('scheduled-alerts', 55000, runScheduledAlerts), 60 * 1000);

        let stuckWatchdogRunning = false;
        const runStuckOrdersWatchdog = async () => {
            // A slow tick (outage, many stuck orders) must not overlap the next one and re-heal the same orders.
            if (stuckWatchdogRunning) return;
            stuckWatchdogRunning = true;
            try {
            try {
                const { recoverStuckOrders } = await import('./src/modules/food/orders/services/order.service.js');
                await recoverStuckOrders();
            } catch (err) {
                logger.error(`Stuck orders watchdog error: ${err.message}`);
            }
            // Quick Commerce keeps its own orders, so it needs its own re-offer sweep.
            try {
                const { recoverStuckQuickOrders } = await import('./src/modules/quick-commerce/services/quickDispatch.service.js');
                await recoverStuckQuickOrders();
            } catch (err) {
                logger.error(`Quick commerce dispatch watchdog error: ${err.message}`);
            }
            // Marketplace return pickups nobody accepted yet are offered again.
            try {
                const { recoverStuckReturnPickups } = await import('./src/modules/quick-commerce/services/returnDispatch.adapter.js');
                await recoverStuckReturnPickups();
            } catch (err) {
                logger.error(`Return pickup watchdog error: ${err.message}`);
            }
            } finally {
                stuckWatchdogRunning = false;
            }
        };
        runStuckOrdersWatchdog();
        stuckOrdersWatchdogInterval = setInterval(() => withLock('stuck-orders', 25000, runStuckOrdersWatchdog), 30 * 1000);

        process.on('SIGINT', () => gracefulShutdown('SIGINT'));
        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

        // Handle server errors (like EADDRINUSE)
        server.on('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                logger.error(`Port ${config.port} is already in use. Please kill the process or use a different port.`);
            } else {
                logger.error(`Server Error: ${err.message}`);
            }
            process.exit(1);
        });

        // Handle unhandled promise rejections
        process.on('unhandledRejection', (err) => {
            logger.error(`Unhandled Rejection: ${err?.message || err}`);
            if (config.nodeEnv === 'production') {
                if (server) server.close(() => process.exit(1));
                else process.exit(1);
            }
        });

        process.on('uncaughtException', (err) => {
            logger.error(`Uncaught Exception: ${err?.message || err}`);
            if (config.nodeEnv === 'production') {
                process.exit(1);
            }
        });

    } catch (error) {
        logger.error(`Error starting server: ${error.message}`);
        process.exit(1);
    }
};

startServer();
