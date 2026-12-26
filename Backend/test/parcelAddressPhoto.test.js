import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeParcelPayload } from '../src/modules/taxi/services/rideService.js';

const own = 'https://sooperbuddy.in/uploads/appzeto/address/gate.webp';

test('parcel keeps address photos only when they are our own uploads', () => {
    const p = normalizeParcelPayload({
        pickupAddressPhoto: own,
        dropAddressPhoto: 'https://evil.example/uploads/x.webp',
        pickupStops: [{ address: 'A', lat: 22.7, lng: 75.8, addressPhoto: own }, { address: 'B', lat: 22.71, lng: 75.81, addressPhoto: 'javascript:x' }],
    });
    assert.equal(p.pickupAddressPhoto, own);
    assert.equal(p.dropAddressPhoto, '');
    assert.equal(p.pickupStops[0].addressPhoto, own);
    assert.equal(p.pickupStops[1].addressPhoto, '');
    assert.equal(normalizeParcelPayload({}).dropAddressPhoto, '');
});
