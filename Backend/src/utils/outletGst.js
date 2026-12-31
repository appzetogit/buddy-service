import mongoose from 'mongoose';
import { isGstin } from './feeGst.js';
import { logger } from './logger.js';

const read = (doc, path) => path.split('.').reduce((o, k) => o?.[k], doc);

/**
 * Gives a main restaurant's / seller's GST details to its outlets that have no valid number of their own.
 * An outlet with its own number (another state needs another GSTIN) keeps it.
 */
export const shareGstWithOutlets = async (Model, mainId, { parent, number, fields }) => {
  const main = await Model.collection.findOne({ _id: mainId }, { projection: Object.fromEntries([parent, ...fields].map((f) => [f, 1])) });
  if (!main || main[parent] || !isGstin(read(main, number))) return 0;
  const outlets = await Model.collection.find({ [parent]: main._id }, { projection: { [number]: 1 } }).toArray();
  const ids = outlets.filter((o) => !isGstin(read(o, number))).map((o) => o._id);
  if (!ids.length) return 0;
  const set = Object.fromEntries(fields.map((f) => [f, read(main, f)]).filter(([, v]) => v !== undefined));
  await Model.collection.updateMany({ _id: { $in: ids } }, { $set: set });
  return ids.length;
};

/** Runs it whenever a GST number is saved, whichever screen or API saved it. */
export const outletGstPlugin = (schema, options) => {
  const share = (Model, id) => shareGstWithOutlets(Model, id, options)
    .catch((err) => logger.error(`[GST] outlets of ${id} not updated: ${err.message}`));

  schema.pre('save', function rememberGstChange() {
    this.$locals.gstChanged = this.isModified(options.number);
  });
  schema.post('save', async function shareAfterSave(doc) {
    if (doc.$locals.gstChanged) await share(doc.constructor, doc._id);
  });
  schema.post(['updateOne', 'findOneAndUpdate'], async function shareAfterUpdate() {
    const update = this.getUpdate?.() || {}; // document.updateOne() has no query here
    if ((update.$set?.[options.number] ?? update[options.number]) === undefined) return;
    // Every caller updates one record by its _id.
    const id = this.getFilter()._id;
    if (id) await share(this.model, new mongoose.Types.ObjectId(String(id)));
  });
};
