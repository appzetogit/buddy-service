import test from 'node:test';
import assert from 'node:assert/strict';
import { updateKyc } from '../src/core/identity/driverOnboarding.service.js';

const identity = () => ({ kyc: {}, onboardingStep: 'kyc', onboardingServices: ['food'], markModified() {}, async save() {} });

test('driver can continue with no documents at all', async () => {
    const out = await updateKyc(identity(), {
        aadhaar: { number: '', documentUrl: '' },
        drivingLicense: { number: '', documentUrl: '' },
    });
    assert.equal(out.kyc.aadhaar.number, '');
    assert.equal(out.kyc.drivingLicense, undefined);
});

test('a number without a photo, or a photo without a number, is accepted', async () => {
    const out = await updateKyc(identity(), {
        aadhaar: { number: '123456789012' },
        pan: { number: '', documentUrl: 'https://x.test/pan.jpg' },
        drivingLicense: { documentUrl: 'https://x.test/dl.jpg' },
    });
    assert.equal(out.kyc.aadhaar.number, '123456789012');
    assert.equal(out.kyc.pan.documentUrl, 'https://x.test/pan.jpg');
    assert.equal(out.kyc.drivingLicense.documentUrl, 'https://x.test/dl.jpg');
});

test('a filled-in document must still be well formed', async () => {
    await assert.rejects(updateKyc(identity(), { aadhaar: { number: '123' } }), /12-digit/);
    await assert.rejects(updateKyc(identity(), { pan: { number: 'BAD' } }), /PAN/);
});
