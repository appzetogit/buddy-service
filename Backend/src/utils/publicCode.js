import crypto from 'crypto';

// Short human-friendly id shown to admins and typed in bulk-upload files: REST482910 / SELL305177.
// The Mongo _id stays the real key everywhere else; this is only a label that is unique per collection.

export const normalizePublicCode = (value) => String(value ?? '').trim().replace(/^#/, '').toUpperCase();

export const isPublicCode = (value, prefix) => new RegExp(`^${prefix}\\d{6}$`).test(normalizePublicCode(value));

export async function uniquePublicCode(Model, prefix) {
    for (let i = 0; i < 20; i += 1) {
        const code = `${prefix}${crypto.randomInt(100000, 1000000)}`;
        // Raw collection on purpose: the zone-scope plugin must not hide a code used in another zone.
        if (!(await Model.collection.findOne({ publicCode: code }, { projection: { _id: 1 } }))) return code;
    }
    throw new Error('Could not generate a unique ID, please try again');
}

/** Adds `publicCode` to a schema: every NEW document gets one on save (any create path). */
export function addPublicCode(schema, prefix) {
    schema.add({ publicCode: { type: String, trim: true, uppercase: true } });
    schema.index({ publicCode: 1 }, { unique: true, sparse: true });
    schema.pre('validate', async function assignPublicCode() {
        if (this.isNew && !this.publicCode) this.publicCode = await uniquePublicCode(this.constructor, prefix);
    });
}
