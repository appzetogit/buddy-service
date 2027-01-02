import mongoose from 'mongoose';
import { ValidationError } from '../../../core/auth/errors.js';
import { logger } from '../../../utils/logger.js';
import { isPointInPolygon } from '../../../utils/geo.js';
import { FoodZone } from '../../food/admin/models/zone.model.js';
import { FoodDeliveryPartner } from '../../food/delivery/models/deliveryPartner.model.js';
import { FoodDeliveryWallet } from '../../food/delivery/models/deliveryWallet.model.js';
import { DeliveryBonusTransaction } from '../../food/admin/models/deliveryBonusTransaction.model.js';
import { GigBooking } from './gig.model.js';
import { GigOffer, GigOfferDay } from './gigOffer.model.js';
import { istDate } from './gig.service.js';

const MIN = 60 * 1000;
/** The rider app sends its GPS all the time while it runs: no news for this long = app closed or GPS off. */
const FRESH_MS = 5 * MIN;
const TICK_MS = 30 * 1000;
const hours = (minutes) => `${+(minutes / 60).toFixed(1)} hours`;

const notify = async (targets, payload) => {
  try {
    const { notifyOwnersSafely } = await import('../../food/orders/services/order.helpers.js');
    await notifyOwnersSafely(targets, payload);
  } catch (err) {
    logger.warn(`[GigOffer] notification failed: ${err?.message || err}`);
  }
};
const rider = (day) => [{ ownerType: 'DELIVERY_PARTNER', ownerId: String(day.partnerId) }];

// ---------- settings ---------------------------------------------------------------------------
const loadSettings = async () => (await GigOffer.findOne({ key: 'default' }).lean()) || new GigOffer().toObject();

export const getOfferSettings = async () => {
  const [offer, zones] = await Promise.all([loadSettings(), FoodZone.find().select('name zoneName').sort({ name: 1 }).lean()]);
  return { offer, zones: zones.map((z) => ({ id: String(z._id), name: z.name || z.zoneName })) };
};

export const saveOfferSettings = async (body = {}, now = new Date()) => {
  const number = (value, label, { min, max = Infinity, whole = true }) => {
    const n = Number(value);
    if (value === '' || value === null || !Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n))) {
      throw new ValidationError(`${label} is not valid`);
    }
    return n;
  };
  const amount = number(body.amount, 'Amount', { min: 1, max: 100000 });
  const requiredMinutes = number(body.requiredMinutes, 'Required hours', { min: 60, max: 1440 });
  const graceMinutes = number(body.graceMinutes, 'Allowed break', { min: 0, max: requiredMinutes - 1 });
  const maxRejects = body.maxRejects === null || body.maxRejects === '' || body.maxRejects === undefined
    ? null
    : number(body.maxRejects, 'Allowed rejects', { min: 0, max: 1000 });
  const ids = [...new Set((Array.isArray(body.zoneIds) ? body.zoneIds : []).map(String))].filter((id) => mongoose.Types.ObjectId.isValid(id));
  const zoneIds = (await FoodZone.find({ _id: { $in: ids } }).select('_id').lean()).map((z) => z._id);
  const isActive = body.isActive === true;
  if (isActive && !zoneIds.length) throw new ValidationError('Pick at least one zone');

  await enroll(now); // whoever started under the old terms keeps them
  return GigOffer.findOneAndUpdate(
    { key: 'default' },
    { $set: { isActive, amount, requiredMinutes, graceMinutes, maxRejects, zoneIds, activeSince: now } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean();
};

// ---------- the clock --------------------------------------------------------------------------
const groupByPartner = (bookings) => {
  const groups = new Map();
  for (const b of bookings) {
    const key = `${b.partnerId}:${b.date}`;
    const g = groups.get(key) || { partnerId: b.partnerId, date: b.date, minutes: 0, slots: [] };
    g.minutes += b.endMin - b.startMin;
    g.slots.push({ startAt: b.startAt, endAt: b.endAt });
    groups.set(key, g);
  }
  for (const g of groups.values()) g.slots.sort((a, b) => a.startAt - b.startAt);
  return [...groups.values()];
};

/** Start the day for riders whose first slot has begun, who booked enough hours and work in an offer zone. */
const enroll = async (now) => {
  const offer = await loadSettings();
  if (!offer.isActive || !offer.zoneIds.length) return;
  const date = istDate(now);
  const due = groupByPartner(await GigBooking.find({ date, status: 'booked' }).lean()).filter((g) =>
    g.minutes >= offer.requiredMinutes && g.slots[0].startAt <= now && g.slots[0].startAt >= offer.activeSince);
  if (!due.length) return;
  const started = new Set((await GigOfferDay.find({ date }).distinct('partnerId')).map(String));
  const fresh = due.filter((g) => !started.has(String(g.partnerId)));
  if (!fresh.length) return;
  const partners = await FoodDeliveryPartner.find({ _id: { $in: fresh.map((g) => g.partnerId) }, zone: { $in: offer.zoneIds } }).select('zone').lean();
  const zoneOf = new Map(partners.map((p) => [String(p._id), p.zone]));
  for (const g of fresh) {
    const zoneId = zoneOf.get(String(g.partnerId));
    if (!zoneId) continue;
    await GigOfferDay.updateOne(
      { partnerId: g.partnerId, date },
      {
        $setOnInsert: {
          zoneId,
          amount: offer.amount,
          requiredMinutes: offer.requiredMinutes,
          graceMinutes: offer.graceMinutes,
          maxRejects: offer.maxRejects ?? null,
          bookedMinutes: g.minutes,
          slots: g.slots,
          endsAt: g.slots[g.slots.length - 1].endAt,
        },
      },
      { upsert: true },
    ).catch((err) => { if (err?.code !== 11000) throw err; }); // the other process was first
  }
};

/** Why this minute does not count ('' = it counts). */
export const pauseReasonOf = (day, partner, zoneArea, now) => {
  if (!day.slots.some((s) => s.startAt <= now && now < s.endAt)) return 'no_slot';
  if (partner?.availabilityStatus !== 'online') return 'offline';
  if (!partner.lastLocationAt || now - new Date(partner.lastLocationAt) > FRESH_MS) return 'no_gps';
  return isPointInPolygon(partner.lastLat, partner.lastLng, zoneArea) ? '' : 'outside_zone';
};

const finish = async (id, set) => {
  const day = await GigOfferDay.findOneAndUpdate({ _id: id, status: 'running' }, { $set: { pauseReason: '', ...set } }, { new: true }).lean();
  if (!day) return;
  if (day.status === 'completed') {
    const partner = await FoodDeliveryPartner.findById(day.partnerId).select('name').lean();
    await notify(rider(day), {
      title: 'Full day offer completed',
      body: `You completed ${hours(day.requiredMinutes)}. Rs ${day.amount} will be added to your wallet after the admin approves it.`,
      data: { type: 'gig_offer', status: 'completed', date: day.date, amount: String(day.amount) },
    });
    await notify([{ ownerType: 'ADMIN', ownerId: 'GLOBAL' }], {
      title: 'Full day offer completed',
      body: `${partner?.name || 'A rider'} completed ${hours(day.requiredMinutes)}. Rs ${day.amount} is waiting for your approval.`,
      data: { type: 'gig_offer', link: '/admin/food/gigs/offer' },
    });
  } else {
    await notify(rider(day), {
      title: 'Full day offer not completed',
      body: day.failReason === 'rejects' ? 'You rejected more orders than the offer allows today.' : `You worked ${hours(day.workedMinutes)} of ${hours(day.requiredMinutes)} today.`,
      data: { type: 'gig_offer', status: 'failed', reason: day.failReason, date: day.date },
    });
  }
};

/** Runs every 30 seconds in every server process; each clock minute is added once. */
export const tickGigOffer = async (now = new Date()) => {
  await enroll(now);
  const days = await GigOfferDay.find({ status: 'running' }).lean();
  if (!days.length) return;
  const [partners, zones] = await Promise.all([
    FoodDeliveryPartner.find({ _id: { $in: days.map((d) => d.partnerId) } }).select('availabilityStatus lastLat lastLng lastLocationAt').lean(),
    FoodZone.find({ _id: { $in: days.map((d) => d.zoneId) } }).select('coordinates').lean(),
  ]);
  const partnerOf = new Map(partners.map((p) => [String(p._id), p]));
  const areaOf = new Map(zones.map((z) => [String(z._id), z.coordinates]));
  const minute = Math.floor(now / MIN);

  for (const day of days) {
    const pauseReason = pauseReasonOf(day, partnerOf.get(String(day.partnerId)), areaOf.get(String(day.zoneId)), now);
    let worked = day.workedMinutes;
    if (!pauseReason) {
      const counted = await GigOfferDay.findOneAndUpdate(
        { _id: day._id, status: 'running', lastMinute: { $lt: minute } },
        { $inc: { workedMinutes: 1 }, $set: { lastMinute: minute, pauseReason: '' } },
        { new: true },
      ).lean();
      if (counted) worked = counted.workedMinutes;
    } else if (pauseReason !== day.pauseReason) {
      await GigOfferDay.updateOne({ _id: day._id, status: 'running' }, { $set: { pauseReason } });
    }
    const over = day.endsAt <= now;
    if (worked >= day.requiredMinutes - (over ? day.graceMinutes : 0)) await finish(day._id, { status: 'completed', completedAt: now });
    else if (over) await finish(day._id, { status: 'failed', failReason: 'hours' });
  }
};

let timer = null;
export const startGigOfferClock = () => {
  if (timer) return;
  timer = setInterval(() => tickGigOffer().catch((err) => logger.warn(`[GigOffer] tick failed: ${err?.message || err}`)), TICK_MS);
  timer.unref?.();
};

/** A rider turned an order down (or let an order assigned to them run out). Never throws. */
export const recordGigReject = async (partnerId, orderRef, now = new Date()) => {
  try {
    const day = await GigOfferDay.findOneAndUpdate(
      { partnerId, date: istDate(now), status: 'running', slots: { $elemMatch: { startAt: { $lte: now }, endAt: { $gt: now } } } },
      { $addToSet: { rejectedOrders: String(orderRef) } },
      { new: true },
    ).lean();
    if (day && day.maxRejects != null && day.rejectedOrders.length > day.maxRejects) await finish(day._id, { status: 'failed', failReason: 'rejects' });
  } catch (err) {
    logger.warn(`[GigOffer] reject not recorded for ${partnerId}: ${err?.message || err}`);
  }
};

// ---------- rider ------------------------------------------------------------------------------
const progress = (day, now = new Date()) => ({
  date: day.date,
  status: day.status,
  amount: day.amount,
  requiredMinutes: day.requiredMinutes,
  graceMinutes: day.graceMinutes,
  workedMinutes: day.workedMinutes,
  remainingMinutes: Math.max(0, day.requiredMinutes - day.workedMinutes),
  isCounting: day.status === 'running' && !day.pauseReason && day.lastMinute >= Math.floor(now / MIN) - 1,
  pauseReason: day.status === 'running' ? day.pauseReason : '',
  failReason: day.failReason,
  rejectedCount: day.rejectedOrders.length,
  maxRejects: day.maxRejects ?? null,
  slots: day.slots,
  endsAt: day.endsAt,
  completedAt: day.completedAt || null,
  paidAt: day.paidAt || null,
});

export const riderOffer = async (partnerId, now = new Date()) => {
  const date = istDate(now);
  const [offer, partner, days, bookings] = await Promise.all([
    loadSettings(),
    FoodDeliveryPartner.findById(partnerId).select('zone').lean(),
    GigOfferDay.find({ partnerId }).sort({ date: -1 }).limit(15).lean(),
    GigBooking.find({ partnerId, status: 'booked', date: { $gte: date } }).lean(),
  ]);
  const mine = offer.isActive && offer.zoneIds.some((id) => String(id) === String(partner?.zone));
  const today = days.find((d) => d.date === date);
  return {
    serverTime: now,
    offer: mine ? { amount: offer.amount, requiredMinutes: offer.requiredMinutes, graceMinutes: offer.graceMinutes, maxRejects: offer.maxRejects ?? null } : null,
    today: today ? progress(today, now) : null,
    upcoming: mine
      ? groupByPartner(bookings)
        .filter((g) => g.slots[0].startAt > now)
        .map((g) => ({ date: g.date, bookedMinutes: g.minutes, qualifies: g.minutes >= offer.requiredMinutes, startsAt: g.slots[0].startAt }))
        .sort((a, b) => a.date.localeCompare(b.date))
      : [],
    history: days.filter((d) => d.date !== date).map((d) => progress(d, now)),
  };
};

// ---------- admin ------------------------------------------------------------------------------
export const listOfferDays = async ({ date, status } = {}) => {
  const byDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? { date } : {};
  const filter = { ...byDate, ...(['running', 'completed', 'failed', 'paid'].includes(status) ? { status } : {}) };
  const [rows, counts] = await Promise.all([
    GigOfferDay.find(filter).sort({ date: -1, _id: -1 }).limit(500).lean(),
    GigOfferDay.aggregate([{ $match: byDate }, { $group: { _id: '$status', riders: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
  ]);
  const [partners, zones, work] = await Promise.all([
    FoodDeliveryPartner.find({ _id: { $in: rows.map((r) => r.partnerId) } }).select('name phone').lean(),
    FoodZone.find({ _id: { $in: rows.map((r) => r.zoneId) } }).select('name zoneName').lean(),
    GigBooking.aggregate([
      { $match: { status: 'booked', partnerId: { $in: rows.map((r) => r.partnerId) }, date: { $in: [...new Set(rows.map((r) => r.date))] } } },
      { $group: { _id: { p: '$partnerId', d: '$date' }, orders: { $sum: '$ordersCount' }, slots: { $sum: 1 } } },
    ]),
  ]);
  const partnerOf = new Map(partners.map((p) => [String(p._id), p]));
  const zoneOf = new Map(zones.map((z) => [String(z._id), z.name || z.zoneName]));
  const workOf = new Map(work.map((w) => [`${w._id.p}:${w._id.d}`, w]));
  return {
    counts: Object.fromEntries(counts.map((c) => [c._id, { riders: c.riders, amount: c.amount }])),
    days: rows.map((r) => ({
      id: String(r._id),
      name: partnerOf.get(String(r.partnerId))?.name || '',
      phone: partnerOf.get(String(r.partnerId))?.phone || '',
      zone: zoneOf.get(String(r.zoneId)) || '',
      bookedMinutes: r.bookedMinutes,
      bookedSlots: workOf.get(`${r.partnerId}:${r.date}`)?.slots || 0,
      orders: workOf.get(`${r.partnerId}:${r.date}`)?.orders || 0,
      ...progress(r),
    })),
  };
};

/** Put the amount in the rider's wallet. The ledger's unique id makes a second click pay nothing more. */
export const payOfferDay = async (id, adminId) => {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw new ValidationError('Invalid id');
  const day = await GigOfferDay.findOne({ _id: id }).lean();
  if (!day) throw new ValidationError('Entry not found');
  if (day.status === 'paid') throw new ValidationError('This amount is already in the rider\'s wallet');
  if (day.status !== 'completed') throw new ValidationError('The rider has not completed the offer');
  try {
    await DeliveryBonusTransaction.create({
      deliveryPartnerId: day.partnerId,
      transactionId: `GIGDAY-${day._id}`,
      amount: day.amount,
      reference: `Full day gig offer: ${hours(day.requiredMinutes)} on ${day.date}`,
      ...(adminId ? { createdByAdminId: adminId } : {}),
    });
    await FoodDeliveryWallet.updateOne(
      { deliveryPartnerId: day.partnerId },
      { $inc: { balance: day.amount, totalBonus: day.amount } },
      { upsert: true },
    );
  } catch (err) {
    if (err?.code !== 11000) throw err; // already in the ledger
  }
  const paid = await GigOfferDay.findOneAndUpdate(
    { _id: day._id, status: 'completed' },
    { $set: { status: 'paid', paidAt: new Date(), ...(adminId ? { paidBy: adminId } : {}) } },
    { new: true },
  ).lean();
  if (paid) {
    void notify(rider(day), {
      title: 'Full day offer amount added',
      body: `Rs ${day.amount} for ${day.date} is in your wallet.`,
      data: { type: 'gig_offer', status: 'paid', date: day.date, amount: String(day.amount) },
    });
  }
  return { id: String(day._id), status: 'paid' };
};
