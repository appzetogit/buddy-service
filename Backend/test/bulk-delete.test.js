/**
 * Bulk delete must archive first and never run on an empty or oversized selection.
 * Run: node test/bulk-delete.test.js
 */
import assert from 'node:assert/strict';
import { archiveAndDelete, MAX_BULK_DELETE } from '../src/core/admin/bulkDelete.js';

const id = (n) => n.toString(16).padStart(24, '0');
const calls = [];
const Model = {
  find: ({ _id }) => ({ lean: async () => _id.$in.map((value) => ({ _id: value })) }),
  deleteMany: async ({ _id }) => calls.push(`delete:${_id.$in.length}`),
};
const archive = async (rows) => calls.push(`archive:${rows.length}`);

await archiveAndDelete(Model, [id(1), id(1), id(2), 'junk', { $ne: null }], { kind: 'food' }, archive);
assert.deepEqual(calls, ['archive:2', 'delete:2']);

await assert.rejects(archiveAndDelete(Model, [], {}, archive), /at least one/);
await assert.rejects(archiveAndDelete(Model, 'all', {}, archive), /at least one/);
await assert.rejects(archiveAndDelete(Model, Array.from({ length: MAX_BULK_DELETE + 1 }, (_, i) => id(i)), {}, archive), /at most/);

calls.length = 0;
await assert.rejects(archiveAndDelete(Model, [id(1)], {}, async () => { throw new Error('archive down'); }), /archive down/);
assert.deepEqual(calls, [], 'nothing is deleted when the backup fails');
console.log('bulk-delete: ok');
