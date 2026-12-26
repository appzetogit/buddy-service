import test from 'node:test';
import assert from 'node:assert/strict';
import { updateKyc } from '../src/core/identity/driverOnboarding.service.js';

const identity = () => ({ kyc: {}, onboardingStep: 'kyc', onboardingServices: ['food'], markModified() {}, async save() {} });

test('driver must provide 12-digit Aadhaar number and front photo', async () => {
    await assert.rejects(
        updateKyc(identity(), { aadhaar: { number: '', documentUrl: '' } }),
        /Aadhaar number is required/,
    );
    await assert.rejects(
        updateKyc(identity(), { aadhaar: { number: '123456789012', documentUrl: '' } }),
        /Aadhaar front photo is required/,
    );
});

test('PAN and Driving Licence remain optional when valid Aadhaar is provided', async () => {
    const out = await updateKyc(identity(), {
        aadhaar: { number: '123456789012', documentUrl: 'https://x.test/aadhaar-front.jpg' },
        pan: { number: '', documentUrl: 'https://x.test/pan.jpg' },
        drivingLicense: { documentUrl: 'https://x.test/dl.jpg' },
    });
    assert.equal(out.kyc.aadhaar.number, '123456789012');
    assert.equal(out.kyc.aadhaar.documentUrl, 'https://x.test/aadhaar-front.jpg');
    assert.equal(out.kyc.pan.documentUrl, 'https://x.test/pan.jpg');
    assert.equal(out.kyc.drivingLicense.documentUrl, 'https://x.test/dl.jpg');
});

test('a filled-in document must still be well formed', async () => {
    await assert.rejects(
        updateKyc(identity(), { aadhaar: { number: '123', documentUrl: 'https://x.test/a.jpg' } }),
        /12-digit/,
    );
    await assert.rejects(
        updateKyc(identity(), {
            aadhaar: { number: '123456789012', documentUrl: 'https://x.test/a.jpg' },
            pan: { number: 'BAD' },
        }),
        /PAN/,
    );
});
