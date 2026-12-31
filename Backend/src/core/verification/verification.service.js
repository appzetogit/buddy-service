import mongoose from 'mongoose';
import { isGstin } from '../../utils/feeGst.js';
import { FoodRestaurant } from '../../modules/food/restaurant/models/restaurant.model.js';
import { Seller } from '../../modules/quick-commerce/seller/models/seller.model.js';
import '../../modules/quick-commerce/models/homeTile.model.js';
import { FoodDeliveryPartner } from '../../modules/food/delivery/models/deliveryPartner.model.js';
import { BuddyIdentity } from '../identity/buddyIdentity.model.js';
import { sendResponse } from '../../utils/response.js';
import { checklist, docStatus, documentUpdate, missingRequired, summarize } from './verification.js';

const MODELS = { restaurant: FoodRestaurant, seller: Seller, driver: FoodDeliveryPartner };
const OWNER_TYPES = { restaurant: 'RESTAURANT', seller: 'SELLER', driver: 'DELIVERY_PARTNER' };

// Where an uploaded driver document lives on the identity and on the delivery profile.
const DRIVER_PATHS = {
    aadharNumber: 'kyc.aadhaar.number',
    aadharPhoto: 'kyc.aadhaar.documentUrl',
    drivingLicenseNumber: 'kyc.drivingLicense.number',
    drivingLicensePhoto: 'kyc.drivingLicense.documentUrl',
    panNumber: 'kyc.pan.number',
    panPhoto: 'kyc.pan.documentUrl',
};

const fail = (message, status = 400) => Object.assign(new Error(message), { statusCode: status });

/** Driver documents as one flat record; the identity is the source, the delivery profile the fallback. */
function driverView(partner, identity) {
    const doc = { docsHold: partner?.docsHold };
    for (const [field, path] of Object.entries(DRIVER_PATHS)) {
        doc[field] = path.split('.').reduce((o, k) => o?.[k], identity) || partner?.[field] || '';
    }
    for (const field of ['rcUrl', 'insuranceUrl']) {
        doc[field] = identity?.foodVehicle?.[field] || identity?.taxiVehicle?.[field] || '';
    }
    return doc;
}

/**
 * Document status of every record matching `filter`, for the admin lists' tags, filter and counts.
 * shortcut: reads all matching records on each list call; store the status on save if lists reach tens of thousands.
 */
export async function classifyDocs(role, filter) {
    let rows;
    if (role === 'restaurant') {
        rows = await FoodRestaurant.find(filter).select('fssaiNumber fssaiImage docsHold').lean();
    } else if (role === 'seller') {
        rows = await Seller.find(filter).select('documents docsHold businessCategoryIds').populate('businessCategoryIds', 'label').lean();
        for (const row of rows) row.businessCategoryNames = (row.businessCategoryIds || []).map((c) => c?.label).filter(Boolean);
    } else {
        const partners = await FoodDeliveryPartner.find(filter)
            .select(`identityId docsHold ${Object.keys(DRIVER_PATHS).join(' ')}`).lean();
        const identities = await BuddyIdentity.find({ _id: { $in: partners.map((p) => p.identityId).filter(Boolean) } })
            .select('kyc foodVehicle taxiVehicle').lean();
        const byId = new Map(identities.map((i) => [String(i._id), i]));
        rows = partners.map((p) => ({ _id: p._id, ...driverView(p, byId.get(String(p.identityId))) }));
    }

    const byId = new Map();
    const counts = { complete: 0, pending: 0, hold: 0 };
    for (const row of rows) {
        const result = docStatus(role, row);
        counts[result.status] += 1;
        byId.set(String(row._id), result);
    }
    const idsWith = (status) => rows.filter((r) => byId.get(String(r._id)).status === status).map((r) => r._id);
    return { byId, counts, idsWith };
}

/** `id` is the record id; for a driver it may also be the identity id. */
export async function loadSubject(role, id) {
    if (!mongoose.Types.ObjectId.isValid(String(id || ''))) throw fail('Record not found', 404);

    if (role === 'restaurant') {
        const doc = await FoodRestaurant.findById(id).lean();
        if (!doc) throw fail('Restaurant not found', 404);
        return { id: doc._id, doc, approved: doc.status === 'approved' };
    }
    if (role === 'seller') {
        const doc = await Seller.findById(id).populate('businessCategoryIds', 'label').lean();
        if (!doc) throw fail('Seller not found', 404);
        doc.businessCategoryNames = (doc.businessCategoryIds || []).map((c) => c?.label).filter(Boolean);
        return { id: doc._id, doc, approved: doc.approvalStatus === 'approved' };
    }

    const partner = await FoodDeliveryPartner.findOne({ $or: [{ _id: id }, { identityId: id }] }).lean();
    const identity = partner?.identityId
        ? await BuddyIdentity.findById(partner.identityId).lean()
        : await BuddyIdentity.findById(id).lean();
    if (!partner && !identity) throw fail('Driver not found', 404);

    const doc = driverView(partner, identity);
    const approved = Boolean(partner && (partner.status === 'approved' || partner.taxiApproved || partner.isVerified));
    return { id: partner?._id, doc, approved, partner, identity };
}

/** Called on a partner's FIRST approval: hold them if a required document is missing. */
export async function holdIfIncomplete(role, id) {
    const subject = await loadSubject(role, id);
    if (!subject.id) return false;
    const docsHold = missingRequired(role, subject.doc).length > 0;
    await MODELS[role].updateOne({ _id: subject.id }, { $set: { docsHold } });
    return docsHold;
}

export async function getVerification(role, id) {
    const subject = await loadSubject(role, id);
    return { ...summarize(role, subject.doc), approved: subject.approved, id: String(subject.id || id) };
}

export async function saveDocument(role, id, key, body, { byAdmin = false } = {}) {
    const subject = await loadSubject(role, id);
    const item = checklist(role, subject.doc).find((i) => i.key === key);
    // A live partner cannot silently swap a document that is already on file.
    if (!byAdmin && item?.done && !subject.doc.docsHold && !(key === 'gst' && !isGstin(item.number))) {
        throw fail('This document is already uploaded. Contact admin to change it.', 409);
    }

    let set;
    try {
        set = documentUpdate(role, subject.doc, key, body);
    } catch (e) {
        throw fail(e.message);
    }

    // From now on the restaurant's / seller's items are billed with GST (see isGstin in utils/feeGst.js).
    if (key === 'gst') set[role === 'seller' ? 'documents.gstRegistered' : 'gstRegistered'] = true;

    if (role !== 'driver') {
        await MODELS[role].updateOne({ _id: subject.id }, { $set: set });
    } else {
        const { identity, partner } = subject;
        const identitySet = {};
        for (const [field, value] of Object.entries(set)) {
            if (DRIVER_PATHS[field]) identitySet[DRIVER_PATHS[field]] = value;
            else {
                const vehicles = ['foodVehicle', 'taxiVehicle'].filter((v) => identity?.[v]?.number);
                for (const v of vehicles.length ? vehicles : ['foodVehicle']) identitySet[`${v}.${field}`] = value;
            }
        }
        if (identity) await BuddyIdentity.updateOne({ _id: identity._id }, { $set: identitySet });
        const partnerSet = Object.fromEntries(Object.entries(set).filter(([f]) => DRIVER_PATHS[f]));
        if (partner && Object.keys(partnerSet).length) {
            await FoodDeliveryPartner.updateOne({ _id: partner._id }, { $set: partnerSet });
        }
    }
    return getVerification(role, id);
}

/** Admin override: make the partner fully live, whatever is still missing. */
export async function fullApprove(role, id) {
    const subject = await loadSubject(role, id);
    if (!subject.id || !subject.approved) throw fail('Approve the joining request first, then use Full Approve');
    await MODELS[role].updateOne({ _id: subject.id }, { $set: { docsHold: false } });

    try {
        const { notifyOwnerSafely } = await import('../notifications/firebase.service.js');
        await notifyOwnerSafely(
            { ownerType: OWNER_TYPES[role], ownerId: subject.id },
            {
                title: 'Fully approved',
                body: role === 'driver'
                    ? 'Your account is fully approved. You can now go online and take orders.'
                    : 'Your account is fully approved and now visible to customers.',
                data: { type: 'full_approved' },
            },
        );
    } catch (e) {
        console.error('Full approve notification failed:', e?.message || e);
    }
    return getVerification(role, id);
}

/** Admin puts a live partner back on hold: hidden from customers / no new jobs. Running orders go on. */
export async function hold(role, id) {
    const subject = await loadSubject(role, id);
    if (!subject.id || !subject.approved) throw fail('Only an approved partner can be put on hold');
    await MODELS[role].updateOne({ _id: subject.id }, { $set: { docsHold: true } });

    try {
        const { notifyOwnerSafely } = await import('../notifications/firebase.service.js');
        await notifyOwnerSafely(
            { ownerType: OWNER_TYPES[role], ownerId: subject.id },
            {
                title: 'Account on hold',
                body: role === 'driver'
                    ? 'Your account is on hold. You will not get new orders until admin approves it again.'
                    : 'Your account is on hold. Customers cannot see you until admin approves it again.',
                data: { type: 'account_on_hold' },
            },
        );
    } catch (e) {
        console.error('Hold notification failed:', e?.message || e);
    }
    return getVerification(role, id);
}

/**
 * Express handlers. `selfId(req)` is given on partner routes (they act on their own record);
 * admin routes take the id from the URL.
 */
export function verificationHandlers(role, selfId) {
    const wrap = (fn) => async (req, res) => {
        try {
            const id = selfId ? selfId(req) : req.params.id;
            return sendResponse(res, 200, 'Verification', await fn(req, id));
        } catch (e) {
            if (!e.statusCode) console.error('Verification request failed:', e);
            return res.status(e.statusCode || 500).json({ success: false, message: e.statusCode ? e.message : 'Something went wrong' });
        }
    };
    return {
        get: wrap((req, id) => getVerification(role, id)),
        save: wrap((req, id) => saveDocument(role, id, req.params.key, req.body, { byAdmin: !selfId })),
        fullApprove: wrap((req, id) => fullApprove(role, id)),
        hold: wrap((req, id) => hold(role, id)),
    };
}
