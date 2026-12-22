import express from 'express';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoSanitize from 'mongo-sanitize';
import xssClean from 'xss-clean';
import routes from './routes/index.js';
import errorHandler from './middleware/errorHandler.js';
import { apiRateLimiter, adminApiRateLimiter, deliveryApiRateLimiter } from './middleware/rateLimit.js';
import { responseTimeLogger } from './middleware/responseTimeLogger.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { healthCheck } from './config/health.js';
import { config } from './config/env.js';
import { ensureUploadRoot } from './services/localUpload.service.js';
const app = express();

// Trust first proxy (essential for express-rate-limit if behind a proxy)
app.set('trust proxy', 1);

// Gzip/Brotli-compatible compression for JSON responses
// Behind nginx the response is compressed there (gzip_types json): set NODE_COMPRESSION=false to skip the
// second, Node-side compression pass (CPU on the single event-loop thread). Default stays on.
if (process.env.NODE_COMPRESSION !== 'false') {
    app.use(compression());
}

// Request ID tracing (before other middlewares so all logs can use it)
app.use(requestIdMiddleware);

// Health endpoints (no rate limit, minimal JSON, no secrets)
app.get('/health', async (_req, res) => {
    try {
        const data = await healthCheck();
        res.status(200).json(data);
    } catch (err) {
        res.status(503).json({ status: 'DOWN', error: 'Health check failed' });
    }
});
app.get('/ready', (_req, res) => {
    res.status(200).json({ status: 'ready' });
});

// Security & parsing middlewares
app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"] } },
    hsts: config.nodeEnv === 'production' ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
    xssFilter: true,
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));
app.use(cors({
    origin: (origin, cb) => {
        // No Origin = mobile app / server-to-server; development = anything.
        if (!origin || config.nodeEnv !== 'production') return cb(null, true);
        const ok =
            config.corsOrigins.includes(origin) ||
            /^(capacitor|ionic):\/\/localhost$/.test(origin) ||
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) && process.env.CORS_ALLOW_LOCALHOST === 'true';
        return cb(null, ok);
    },
    maxAge: 600,
}));
// Request access log. In production it is OFF by default: failed (>= 400) and slow (>= 1 s) requests are
// already logged by errorHandler / responseTimeLogger, and morgan costs ~3 % CPU + a synchronous console
// write per request. LOG_ALL_REQUESTS=true brings the full access log back.
if (config.nodeEnv !== 'production' || process.env.LOG_ALL_REQUESTS === 'true') {
    app.use(morgan('dev'));
}

// Locally uploaded files (replaces Cloudinary). Served before the API's JSON body parser since
// these are plain GETs, not API calls, and shouldn't count against /api rate limits.
ensureUploadRoot();
app.use(config.uploadPublicBaseUrl, express.static(config.uploadRoot, { maxAge: '30d', etag: true }));

app.use(express.json({
    limit: '10mb',
    verify: (req, res, buf) => {
        // ✅ Store rawBody for signature verification (Razorpay Webhooks)
        if (req.originalUrl && req.originalUrl.includes('/webhook/razorpay')) {
            req.rawBody = buf;
        }
    }
}));
app.use(express.urlencoded({ extended: true }));

// Protect against NoSQL injection and XSS
app.use((req, _res, next) => {
    req.body = mongoSanitize(req.body);
    req.query = mongoSanitize(req.query);
    req.params = mongoSanitize(req.params);
    next();
});
app.use(xssClean());

// Admin dashboards (Food, Quick Commerce, Taxi) get their own, higher-ceiling bucket — mounted
// first so it, not the public apiRateLimiter below, is what actually counts their requests.
app.use(/^\/api\/.*\/admin(\/|$)/, adminApiRateLimiter);

// Global rate limiting for API routes
app.use(/^\/api\/.*\/(food\/delivery|quick-commerce\/delivery|taxi\/delivery|delivery|driver)\//i, deliveryApiRateLimiter);
app.use('/api', apiRateLimiter);

// Optional: log API response time (method, path, status, duration) - no sensitive data
app.use('/api', responseTimeLogger);

// API Routes
app.use('/api', routes);

// Error Handling
app.use(errorHandler);

export default app;
