import test from 'node:test';
import assert from 'node:assert/strict';
import { demoOtpFor } from '../src/core/otp/otp.service.js';

test('driver-only fixed OTP: only the driver role on the listed number', () => {
    process.env.DRIVER_FIXED_OTP_PHONES = '9999999999:1234';
    process.env.DEMO_LOGIN_PHONES = '';
    assert.equal(demoOtpFor('9999999999', 'driver'), '1234');
    assert.equal(demoOtpFor('+919999999999', 'DRIVER'), '1234');
    assert.equal(demoOtpFor('9999999999', 'user'), null);
    assert.equal(demoOtpFor('9999999999', 'restaurant'), null);
    assert.equal(demoOtpFor('9999999999'), null);
    assert.equal(demoOtpFor('9876543210', 'driver'), null);
});
