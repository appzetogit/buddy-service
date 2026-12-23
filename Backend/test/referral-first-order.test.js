import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { FoodUser } from '../src/core/users/user.model.js';
import { FoodReferralLog } from '../src/modules/food/admin/models/referralLog.model.js';
import { FoodUserWallet } from '../src/modules/food/user/models/userWallet.model.js';
import { creditUserReferral, creditPendingUserReferral } from '../src/modules/food/user/services/userReferral.service.js';

const id = () => new mongoose.Types.ObjectId();
const lean = (v) => ({ select: () => ({ lean: async () => v }), lean: async () => v });

test('signup only records a pending referral; the first delivered order pays it once', async () => {
  const referrerId = id();
  const referee = { _id: id(), save: async () => {} };
  const logs = [];
  FoodUser.findById = () => lean({ _id: referrerId, referralCount: 0 });
  FoodReferralLog.countDocuments = async () => 0;
  FoodReferralLog.create = async (doc) => { logs.push(doc); return { _id: id(), ...doc }; };

  await creditUserReferral(referee, referrerId, { referralRewardUser: 40, referralLimitUser: 2 });
  assert.equal(logs[0].status, 'pending');
  assert.equal(String(referee.referredBy), String(referrerId));

  let pending = { _id: id(), referrerId, rewardAmount: 40 };
  FoodReferralLog.findOneAndUpdate = async () => { const l = pending; pending = null; return l; };
  let incs = 0;
  FoodUser.updateOne = async () => { incs += 1; };
  const wallet = { transactions: [], balance: 0, referralEarnings: 0, save: async () => {} };
  FoodUserWallet.findOne = Object.assign(async () => wallet, {});

  await creditPendingUserReferral(referee._id);
  await creditPendingUserReferral(referee._id); // second delivered order: nothing more
  assert.equal(incs, 1);
  assert.equal(wallet.referralEarnings, 40);
});

test('limit counts referrals still waiting for a first order', async () => {
  const referrerId = id();
  FoodUser.findById = () => lean({ _id: referrerId, referralCount: 1 });
  FoodReferralLog.countDocuments = async () => 1;
  const logs = [];
  FoodReferralLog.create = async (doc) => { logs.push(doc); return doc; };
  await assert.rejects(
    creditUserReferral({ _id: id(), save: async () => {} }, referrerId, { referralRewardUser: 40, referralLimitUser: 2 }),
  );
  assert.equal(logs[0].reason, 'limit_reached');
});
