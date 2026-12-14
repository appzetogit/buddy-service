import mongoose from 'mongoose';
import { ValidationError } from '../auth/errors.js';

export const MAX_BULK_DELETE = 1000;

const saveToArchive = (rows) => mongoose.connection.collection('admin_deleted_items').insertMany(rows);

/**
 * Deletes the chosen records after copying them to `admin_deleted_items`, so a wrong
 * "select all" can be put back. Images are left on disk for the same reason.
 */
export const archiveAndDelete = async (Model, ids, { kind, adminId = null } = {}, archive = saveToArchive) => {
    const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((id) => /^[a-f0-9]{24}$/i.test(id));
    if (!wanted.length) throw new ValidationError('Select at least one item');
    if (wanted.length > MAX_BULK_DELETE) throw new ValidationError(`Delete at most ${MAX_BULK_DELETE} items at a time`);

    const docs = await Model.find({ _id: { $in: wanted } }).lean();
    if (!docs.length) return [];
    const deletedAt = new Date();
    await archive(docs.map((doc) => ({ kind, deletedBy: adminId, deletedAt, doc })));
    await Model.deleteMany({ _id: { $in: docs.map((doc) => doc._id) } });
    return docs;
};
