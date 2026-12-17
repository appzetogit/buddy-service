/**
 * "Full Approved" rules for restaurant, seller and driver partners.
 *
 * A partner approved while a legally required document is missing gets `docsHold: true`: they can
 * log in and set things up, but customers see nothing of theirs and drivers get no jobs. Only the
 * admin lifts it (Full Approve). Partners without the field (everyone approved earlier) are
 * unaffected, which is why queries use `docsHold: { $ne: true }`.
 */

const RULES = {
    fssai: { number: /^\d{14}$/, hint: '14 digit FSSAI number' },
    shopLicense: { number: /^[A-Za-z0-9/\-\s]{3,30}$/, hint: '3-30 letters or digits' },
    pan: { number: /^[A-Z]{5}\d{4}[A-Z]$/, hint: 'ABCDE1234F' },
    gst: { number: /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, hint: '15 character GSTIN' },
    aadhaar: { number: /^\d{12}$/, hint: '12 digit Aadhaar number' },
    drivingLicense: { number: /^[A-Z0-9\-\s]{8,20}$/, hint: '8-20 letters or digits' },
};

// shortcut: there is no "sells food" flag on a seller, so it is read off the business category names;
// add a flag on the category if a food category ever uses a name not listed here.
const FOOD_CATEGORY = /food|grocer|kirana|bakery|sweet|dairy|milk|fruit|vegetable|meat|fish|chicken|snack|beverage|restaurant/i;

const filled = (...values) => values.every((v) => String(v ?? '').trim() !== '');

/** Document definitions per role: what is read, and which fields an upload writes. */
const DOCS = {
    restaurant: [
        { key: 'fssai', label: 'FSSAI licence', required: true, number: 'fssaiNumber', image: 'fssaiImage' },
        { key: 'pan', label: 'PAN card', number: 'panNumber', image: 'panImage' },
        { key: 'gst', label: 'GST certificate', number: 'gstNumber', image: 'gstImage' },
    ],
    seller: [
        { key: 'shopLicense', label: 'Shop licence', required: true, number: 'documents.shopLicenseNumber', image: 'documents.shopLicenseImage' },
        { key: 'fssai', label: 'FSSAI licence', required: (s) => (s.businessCategoryNames || []).some((n) => FOOD_CATEGORY.test(n)), number: 'documents.fssaiNumber', image: 'documents.fssaiImage' },
        { key: 'pan', label: 'PAN card', number: 'documents.panNumber' },
        { key: 'gst', label: 'GST number', number: 'documents.gstNumber' },
    ],
    // Read from a flat view of the driver (see verification.service.js).
    driver: [
        { key: 'aadhaar', label: 'Aadhaar card', required: true, number: 'aadharNumber', image: 'aadharPhoto' },
        { key: 'drivingLicense', label: 'Driving licence', required: true, number: 'drivingLicenseNumber', image: 'drivingLicensePhoto' },
        { key: 'rc', label: 'Vehicle RC', required: true, image: 'rcUrl' },
        { key: 'pan', label: 'PAN card', number: 'panNumber', image: 'panPhoto' },
        { key: 'insurance', label: 'Vehicle insurance', image: 'insuranceUrl' },
    ],
};

const read = (doc, path) => path.split('.').reduce((o, k) => o?.[k], doc);

export function checklist(role, doc = {}) {
    return DOCS[role].map(({ key, label, required, number, image }) => ({
        key,
        label,
        required: typeof required === 'function' ? required(doc) : Boolean(required),
        done: filled(...[number, image].filter(Boolean).map((p) => read(doc, p))),
        needsNumber: Boolean(number),
        needsImage: Boolean(image),
        number: number ? String(read(doc, number) || '') : '',
        image: image ? String(read(doc, image)?.url || read(doc, image) || '') : '',
    }));
}

export const missingRequired = (role, doc) => checklist(role, doc).filter((i) => i.required && !i.done);

/** How an approved partner shows in admin lists. */
export function docStatus(role, doc) {
    const missing = missingRequired(role, doc).map((i) => i.label);
    return { status: doc?.docsHold === true ? 'hold' : missing.length ? 'pending' : 'complete', missing };
}

export function summarize(role, doc) {
    const items = checklist(role, doc);
    const required = items.filter((i) => i.required);
    const held = doc?.docsHold === true;
    return {
        items,
        percent: items.length ? Math.round((items.filter((i) => i.done).length / items.length) * 100) : 100,
        pending: required.filter((i) => !i.done).map((i) => i.label),
        docsHold: held,
    };
}

/** Validate one document from the admin or partner; returns the field paths to set. */
export function documentUpdate(role, doc, key, body = {}) {
    const def = DOCS[role].find((d) => d.key === key);
    if (!def) throw new Error('Unknown document');
    const set = {};
    if (def.number) {
        let value = String(body.number ?? '').trim().toUpperCase();
        if (key === 'aadhaar' || key === 'fssai') value = value.replace(/\s+/g, '');
        if (!value) value = String(read(doc, def.number) || '');
        else if (!RULES[key].number.test(value)) throw new Error(`${def.label}: enter a valid number (${RULES[key].hint})`);
        else set[def.number] = value;
        if (!value) throw new Error(`${def.label}: number is required`);
    }
    if (def.image) {
        const url = String(body.url ?? '').trim();
        if (url) {
            if (!/^(https?:\/\/|\/uploads\/)/i.test(url)) throw new Error(`${def.label}: invalid file URL`);
            set[def.image] = url;
        } else if (!filled(read(doc, def.image)?.url || read(doc, def.image))) {
            throw new Error(`${def.label}: photo is required`);
        }
    }
    return set;
}
