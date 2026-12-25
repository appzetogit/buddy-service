import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSenderPaid } from '../src/modules/taxi/services/rideService.js';

const STARTED = 'started';
const parcel = (extra = {}) => ({
  serviceType: 'parcel',
  paymentMethod: 'cash',
  fare: 78,
  parcel: { cashPayer: 'sender' },
  ...extra,
});

test('a sender-pays cash parcel cannot start before the fare is in', () => {
  assert.throws(() => assertSenderPaid(parcel(), STARTED), /Collect ₹78 from the sender/);
});

test('cash marked, link paid, receiver pays, online, a taxi ride or a later step: all pass', () => {
  assertSenderPaid(parcel({ cashCollectedAt: new Date() }), STARTED);
  assertSenderPaid(parcel({ driverPaymentCollection: { status: 'paid' } }), STARTED);
  assertSenderPaid(parcel({ parcel: { cashPayer: 'receiver' } }), STARTED);
  assertSenderPaid(parcel({ paymentMethod: 'online' }), STARTED);
  assertSenderPaid({ ...parcel(), serviceType: 'ride' }, STARTED);
  assertSenderPaid(parcel(), 'completed');
});
