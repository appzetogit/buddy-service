import assert from 'node:assert/strict';
import { appArtworkWidth, optimizedImageUrl } from './imageUrl.js';

const raw = 'https://res.cloudinary.com/demo/image/upload/v1/taxi/app-modules/a.png';
const small = 'https://res.cloudinary.com/demo/image/upload/f_webp,q_auto,w_600,c_limit/v1/taxi/app-modules/a.png';
assert.equal(optimizedImageUrl(raw, 600), small);
assert.equal(optimizedImageUrl(small, 600), small);
assert.equal(optimizedImageUrl('https://sooperbuddy.in/uploads/a.png'), 'https://sooperbuddy.in/uploads/a.png');
assert.equal(appArtworkWidth('taxi/app-modules content-app-modules'), 600);
assert.equal(appArtworkWidth('taxi/admin-user-app-footer'), 1200);
assert.equal(appArtworkWidth('taxi/driver-documents content-driver-documents'), 0);
assert.equal(appArtworkWidth('taxi/driver-upi-qr'), 0);
console.log('imageUrl ok');
