import mongoose from 'mongoose';
import { sendResponse, sendError } from '../../../utils/response.js';
import { logger } from '../../../utils/logger.js';

/**
 * Progress of a bulk Excel import, kept in Mongo so any server instance can answer the status poll.
 * A client that sends `async=true` gets `{ jobId, total }` right after the upload and polls
 * GET .../bulk-upload/:jobId; everyone else (older apps) still gets the finished result in one response.
 */
const jobSchema = new mongoose.Schema(
    {
        owner: { type: String, index: true },
        state: { type: String, enum: ['running', 'done', 'failed'], default: 'running' },
        processed: { type: Number, default: 0 },
        total: { type: Number, default: 0 },
        result: { type: mongoose.Schema.Types.Mixed, default: null },
        error: { type: String, default: '' },
        updatedAt: { type: Date, default: Date.now },
        createdAt: { type: Date, default: Date.now, expires: 7200 }, // jobs are only needed while the page polls
    },
    { collection: 'bulk_import_jobs', minimize: false },
);
const BulkImportJob = mongoose.models.BulkImportJob || mongoose.model('BulkImportJob', jobSchema);

const ownerOf = (req) => String(req.user?.userId || req.user?._id || req.user?.id || 'admin');
const STALLED_MS = 3 * 60 * 1000; // the process that ran the job was restarted

/** `run(tick)` does the import and calls tick(rowsDone). Sync unless the client asked for async=true. */
export async function respondBulk(req, res, { message, total, run }) {
    if (req.body?.async !== 'true') return sendResponse(res, 200, message, await run(() => {}));

    const job = await BulkImportJob.create({ owner: ownerOf(req), total });
    const id = job._id;
    let lastWrite = 0;
    const tick = (processed) => {
        const now = Date.now();
        if (now - lastWrite < 400) return; // one write per ~0.4s is plenty for a progress bar
        lastWrite = now;
        BulkImportJob.updateOne({ _id: id }, { $set: { processed, updatedAt: new Date() } }).catch(() => {});
    };
    void run(tick)
        .then(
            (result) => BulkImportJob.updateOne({ _id: id }, { $set: { state: 'done', processed: total, result, updatedAt: new Date() } }),
            (err) => BulkImportJob.updateOne({ _id: id }, { $set: { state: 'failed', error: err?.message || 'Import failed', updatedAt: new Date() } }),
        )
        .catch((err) => logger.error(`[bulk-job] could not save the result of ${id}: ${err.message}`));
    return sendResponse(res, 202, message, { jobId: String(id), total });
}

export async function bulkJobStatus(req, res, next) {
    try {
        const { jobId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(jobId)) return sendError(res, 404, 'Job not found');
        const job = await BulkImportJob.findOne({ _id: jobId, owner: ownerOf(req) }).lean();
        if (!job) return sendError(res, 404, 'Job not found');
        let { state, error } = job;
        if (state === 'running' && Date.now() - new Date(job.updatedAt).getTime() > STALLED_MS) {
            state = 'failed';
            error = 'The import stopped unexpectedly. Check which items were added, then upload the rest again.';
        }
        return sendResponse(res, 200, 'Bulk upload status', {
            state, processed: job.processed, total: job.total, error, result: state === 'done' ? job.result : null,
        });
    } catch (err) {
        next(err);
    }
}
