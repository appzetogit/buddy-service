import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { config } from '../src/config/env.js';
import { Admin } from '../src/core/admin/admin.model.js';
import { AdminLoginOtp } from '../src/core/admin/adminLoginOtp.model.js';
import { FoodRefreshToken } from '../src/core/refreshTokens/refreshToken.model.js';
import { adminVerifyLoginCode } from '../src/core/auth/auth.service.js';

const adminId = new mongoose.Types.ObjectId();
const doc = { _id: adminId, role: 'ADMIN', email: 'a@x.in', name: 'A', adminRoleId: null, toObject() { return { _id: adminId, email: 'a@x.in', password: 'secret' }; } };
const q = Object.assign(Promise.resolve(doc), { select() { return this; }, lean: async () => doc });

const hash = (id, code) => crypto.createHash('sha256').update(`${id}:${code}:${config.jwtAccessSecret}`).digest('hex');

const setup = (challenge) => {
  const calls = { inc: 0, deleted: 0 };
  AdminLoginOtp.findOne = async () => challenge;
  AdminLoginOtp.updateOne = async () => { calls.inc += 1; };
  AdminLoginOtp.deleteOne = async () => { calls.deleted += 1; };
  AdminLoginOtp.findOneAndDelete = async () => { calls.deleted += 1; return challenge; };
  Admin.findById = () => q;
  Admin.updateOne = async () => ({});
  FoodRefreshToken.create = async () => ({});
  return calls;
};

test('admin sign-in code: right code issues the session once, password never returned', async () => {
  const ch = { _id: 1, challengeId: 'c1', adminId, codeHash: hash('c1', '4821'), expiresAt: new Date(Date.now() + 60000), attempts: 0 };
  const calls = setup(ch);
  const out = await adminVerifyLoginCode('c1', '4821');
  assert.ok(out.accessToken && out.refreshToken);
  assert.equal(out.user.password, undefined);
  assert.equal(calls.deleted, 1);
});

test('admin sign-in code: wrong, expired, unknown and exhausted codes are all refused', async () => {
  const live = { _id: 1, challengeId: 'c2', adminId, codeHash: hash('c2', '1111'), expiresAt: new Date(Date.now() + 60000), attempts: 0 };
  let calls = setup(live);
  await assert.rejects(adminVerifyLoginCode('c2', '2222'), /not correct or has expired/);
  assert.equal(calls.inc, 1);

  setup({ ...live, expiresAt: new Date(Date.now() - 1000) });
  await assert.rejects(adminVerifyLoginCode('c2', '1111'), /not correct or has expired/);

  setup(null);
  await assert.rejects(adminVerifyLoginCode('nope', '1111'), /not correct or has expired/);

  calls = setup({ ...live, attempts: 5 });
  await assert.rejects(adminVerifyLoginCode('c2', '1111'), /not correct or has expired/);
  assert.equal(calls.deleted, 1);

  setup(live);
  await assert.rejects(adminVerifyLoginCode('c2', '12'), /not correct or has expired/);
});
