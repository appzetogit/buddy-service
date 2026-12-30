import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOutstationFare, isRoundTripType, outstationTripDays } from '../src/modules/taxi/services/outstationFareService.js';
import { computeCodSplit } from '../src/modules/common/cod/cod.service.js';

const setPrice = {
  enable_outstation_ride: true, service_tax: 5,
  outstation_base_price: 240, outstation_base_distance: 20, outstation_price_per_distance: 11.7, outstation_time_price: 1.5,
  outstation_min_km_per_day: 250, outstation_driver_allowance_per_day: 300,
};
const trip = (over) => computeOutstationFare({ setPrice, distanceMeters: 200000, durationMinutes: 240, ...over });

test('round trip is recognised however the client writes it', () => {
  for (const type of ['Round Trip', 'round_trip', 'ROUND-TRIP', 'two way']) assert.equal(isRoundTripType(type), true, type);
  for (const type of ['One Way', '', null]) assert.equal(isRoundTripType(type), false);
});

test('days count both dates; display text as travel date means today', () => {
  assert.equal(outstationTripDays('2027-01-10', '2027-01-12'), 3);
  assert.equal(outstationTripDays('Ride Now', new Date(Date.now() + 86400000)), 2);
  assert.equal(outstationTripDays('2027-01-10', null), 1);
});

test('fares: one way by km and time, round trip by km or days, plus the driver allowance', () => {
  assert.equal(trip({ tripType: 'One Way' }).total, 2841); // (240 + 180 x 11.7 + 240 x 1.5) + 5%
  const back = trip({ tripType: 'Round Trip', travelDate: '2027-01-10', returnDate: '2027-01-12' });
  assert.deepEqual([back.days, back.chargeableKm, back.driverAllowance, back.total], [3, 750, 900, 10411]);
});

test('25% advance', () => {
  assert.deepEqual(computeCodSplit(2841, 25), { total: 2841, percent: 25, advanceAmount: 710.25, remainingAmount: 2130.75 });
});
