import test from 'node:test';
import assert from 'node:assert/strict';
import { Ride } from '../src/modules/taxi/user/models/Ride.js';
import { cancelRideByUser, settleUserCancellationFee } from '../src/modules/taxi/services/dispatchService.js';

test('cancel after a driver accepted is refused with 409 and the ride is left alone', async (t) => {
  const accepted = { _id: '507f1f77bcf86cd799439011', userId: 'u1', driverId: 'd1', status: 'accepted', liveStatus: 'accepted' };
  t.mock.method(Ride, 'findOne', async () => accepted);
  const write = t.mock.method(Ride, 'findOneAndUpdate', async () => { throw new Error('must not write'); });
  await assert.rejects(cancelRideByUser({ rideId: accepted._id, userId: 'u1' }), (e) => {
    assert.equal(e.statusCode ?? e.status, 409);
    assert.equal(e.details?.code ?? e.code, 'DRIVER_ALREADY_ACCEPTED');
    return true;
  });
  assert.equal(write.mock.callCount(), 0);
});

test('cancel while still searching charges no fee', async () => {
  const r = await settleUserCancellationFee({ _id: 'x', userId: 'u1', driverId: null, fare: 58, vehicleTypeId: 'v' });
  assert.equal(r.feeAmount, 0);
});
