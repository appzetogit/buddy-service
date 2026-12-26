import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCreateAddressDto } from '../src/modules/food/user/validators/userAddress.validator.js';
import { ownPhotoUrl } from '../src/services/localUpload.service.js';

const base = { street: 'MG Road', city: 'Indore', state: 'MP', latitude: 22.7, longitude: 75.8 };
const own = 'https://sooperbuddy.in/uploads/appzeto/address/gate.webp';

test('address photo: only our own uploads are kept', () => {
    assert.equal(validateCreateAddressDto({ ...base, photoUrl: own }).photoUrl, own);
    assert.equal(validateCreateAddressDto(base).photoUrl, '');
    assert.throws(() => validateCreateAddressDto({ ...base, photoUrl: 'https://evil.example/uploads/x.webp' }), /Invalid address photo/);
    // Orders copy it through ownPhotoUrl: outside links are dropped, not rejected.
    assert.equal(ownPhotoUrl(own), own);
    assert.equal(ownPhotoUrl('javascript:alert(1)'), '');
    assert.equal(ownPhotoUrl(undefined), '');
});
