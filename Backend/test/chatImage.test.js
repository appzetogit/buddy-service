import test from 'node:test';
import assert from 'node:assert/strict';
import { sendMessage } from '../src/modules/food/chat/services/chat.service.js';
import { extractImagePublicIdFromUrl } from '../src/services/localUpload.service.js';

test('chat photo must be one of our own uploads', async () => {
    const user = { role: 'USER', userId: '6b2e2c10f9f9dc4611d3a15e' };
    for (const imageUrl of ['https://evil.example/uploads/x.webp', 'javascript:alert(1)', 'https://sooperbuddy.in/admin/x.png']) {
        await assert.rejects(sendMessage(user, { imageUrl, orderId: '6b2e2c10f9f9dc4611d3a15e' }), /Invalid image/);
    }
    await assert.rejects(sendMessage(user, { text: '  ' }), /text is required/);
    assert.ok(extractImagePublicIdFromUrl('https://sooperbuddy.in/uploads/chat/abc.webp'));
});
