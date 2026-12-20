import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { config } = await import('../src/config/env.js');
config.uploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'drvdoc-'));
const { updateDeliveryPartnerProfile } = await import('../src/modules/food/delivery/services/delivery.service.js');
const { FoodDeliveryPartner } = await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
const { BuddyIdentity } = await import('../src/core/identity/buddyIdentity.model.js');

const pdf = { buffer: Buffer.from('%PDF-1.4'), mimetype: 'application/pdf' };

test('approved driver: a missing document is saved, one on file cannot be swapped', async () => {
    const partner = { status: 'approved', identityId: 'i1', aadharPhoto: 'old-aadhaar', save: async () => {}, toObject() { return this; } };
    let identitySet;
    FoodDeliveryPartner.findById = async () => partner;
    BuddyIdentity.findById = () => ({ select: () => ({ lean: async () => ({ _id: 'i1', kyc: {} }) }) });
    BuddyIdentity.updateOne = async (_q, u) => { identitySet = u.$set; };

    await updateDeliveryPartnerProfile('p1', {}, { panPhoto: [pdf] });
    assert.match(partner.panPhoto, /\.pdf$/);
    assert.strictEqual(identitySet['kyc.pan.documentUrl'], partner.panPhoto);

    await assert.rejects(updateDeliveryPartnerProfile('p1', {}, { aadharPhoto: [pdf] }), /already uploaded/);
    assert.strictEqual(partner.aadharPhoto, 'old-aadhaar');

    partner.docsHold = true; // on hold: admin asked for documents again
    await updateDeliveryPartnerProfile('p1', {}, { aadharPhoto: [pdf] });
    assert.match(partner.aadharPhoto, /\.pdf$/);
});
