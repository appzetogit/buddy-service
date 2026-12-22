import test from 'node:test';
import assert from 'node:assert/strict';
import { emitRideStateToRoom } from '../src/modules/taxi/services/dispatchService.js';

const fakeIo = () => {
  const sent = [];
  const make = (rooms, except = []) => ({
    except: (r) => make(rooms, [...except, r]),
    emit: (event, payload) => sent.push({ rooms, except, event, payload }),
  });
  return { sent, to: (r) => make([r]) };
};

test('ride state: the passenger gets the ride code, the rest of the ride room does not', () => {
  const io = fakeIo();
  const ride = { _id: 'r1', userId: 'u1', driverId: 'd1', otp: '4821', status: 'accepted', liveStatus: 'accepted' };
  const state = emitRideStateToRoom(io, ride);
  assert.equal(state.otp, '4821');
  const toRoom = io.sent.find((s) => s.rooms[0].startsWith('ride_'));
  assert.equal(toRoom.payload.otp, '');
  assert.deepEqual(toRoom.except, ['taxi:user:u1']);
  const toUser = io.sent.find((s) => s.rooms[0] === 'taxi:user:u1');
  assert.equal(toUser.payload.otp, '4821');
});
