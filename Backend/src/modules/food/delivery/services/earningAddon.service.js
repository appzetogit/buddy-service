import mongoose from 'mongoose';
import { FoodEarningAddon } from '../../admin/models/earningAddon.model.js';
import { FoodEarningAddonHistory } from '../../admin/models/earningAddonHistory.model.js';
import { DeliveryBonusTransaction } from '../../admin/models/deliveryBonusTransaction.model.js';
import { FoodDeliveryWallet } from '../models/deliveryWallet.model.js';
import { FoodOrder } from '../../orders/models/order.model.js';
import { logger } from '../../../../utils/logger.js';

/**
 * Earning addons: "deliver N orders, earn Rs X" for riders.
 *
 * Offers with the same period and services are steps of one ladder: the amount of a step is the total the rider has
 * earned by reaching it, so 7 -> 80, 15 -> 170, 24 -> 280 pays 80, then 90 more, then 110 more. An offer marked
 * `stackable` stands alone and always pays its full amount. Bonuses are credited automatically.
 */
export const ADDON_PERIODS = ['daily', 'weekly', 'once'];
export const ADDON_SERVICES = ['food', 'quickCommerce', 'taxi'];

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_MS = 330 * 60 * 1000;
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const istDay = (at) => new Date(new Date(at).getTime() + IST_MS).toISOString().slice(0, 10);
const istMidnight = (day) => Date.parse(`${day}T00:00:00Z`) - IST_MS;

/** Offers saved before these fields existed are daily and count every service. */
const withDefaults = (offer) => ({
    ...offer,
    period: ADDON_PERIODS.includes(offer.period) ? offer.period : 'daily',
    services: ADDON_SERVICES.filter((s) => !offer.services?.length || offer.services.includes(s)),
    stackable: offer.stackable === true,
});

/** First to last day of the offer in India time, both days included. The dates are stored as calendar days. */
export const offerWindow = (offer) => ({
    start: istMidnight(new Date(offer.startDate).toISOString().slice(0, 10)),
    end: istMidnight(new Date(offer.endDate).toISOString().slice(0, 10)) + DAY_MS,
});

/** The day / week (Monday first) / whole offer that `at` falls in, or null outside the offer. `end` is exclusive. */
export const periodAt = (offer, at = Date.now()) => {
    const time = new Date(at).getTime();
    const window = offerWindow(offer);
    if (time < window.start || time >= window.end) return null;
    if (offer.period === 'once') return { key: 'once', ...window };
    let start = istMidnight(istDay(time));
    if (offer.period === 'weekly') start -= ((new Date(start + IST_MS).getUTCDay() + 6) % 7) * DAY_MS;
    const key = `${offer.period === 'weekly' ? 'week' : 'day'}:${istDay(start)}`;
    return { key, start: Math.max(start, window.start), end: Math.min(start + (offer.period === 'weekly' ? 7 : 1) * DAY_MS, window.end) };
};

const ladderKeyOf = (offer) => (offer.stackable ? `offer:${offer._id}` : `${offer.period}|${offer.services.join('+')}`);

/** Ladders of steps in order, each step with the extra (`bonus`) it adds on top of the steps below it. */
export const buildLadders = (offers) => {
    const ladders = new Map();
    for (const raw of offers) {
        const offer = withDefaults(raw);
        const key = ladderKeyOf(offer);
        ladders.set(key, [...(ladders.get(key) || []), offer]);
    }
    return [...ladders].map(([key, list]) => {
        let reached = 0;
        const steps = list
            .sort((a, b) => a.requiredOrders - b.requiredOrders || a.earningAmount - b.earningAmount)
            .map((offer) => {
                const bonus = Math.max(0, money(offer.earningAmount - reached));
                reached = Math.max(reached, offer.earningAmount);
                return { ...offer, bonus };
            });
        return { key, steps, maxAmount: reached };
    });
};

/** Orders / rides the rider delivered in [start, end), per service. A shared order counts for both riders. */
const deliveredCounts = async (partnerId, { start, end }) => {
    const range = { $gte: new Date(start), $lt: new Date(end) };
    const order = {
        $or: [{ 'dispatch.deliveryPartnerId': partnerId }, { 'dispatch.sharedPartnerId': partnerId }],
        orderStatus: 'delivered',
        'deliveryState.deliveredAt': range,
    };
    const [food, quickCommerce, taxi] = await Promise.all([
        FoodOrder.countDocuments(order),
        mongoose.models.QuickOrder?.countDocuments(order) ?? 0,
        mongoose.models.TaxiRide?.countDocuments({ driverId: partnerId, status: 'completed', completedAt: range }) ?? 0,
    ]);
    return { food, quickCommerce, taxi };
};

const liveLadders = async (at) => {
    const offers = await FoodEarningAddon.find({ status: 'active' }).lean();
    return buildLadders(offers.map(withDefaults).filter((offer) => periodAt(offer, at)));
};

/** Pay one history row into the rider's wallet. The ledger row's unique id makes a repeated call pay nothing more. */
export const creditAddonHistory = async (row, notes = '') => {
    const amount = money(row.earningAmount);
    if (amount > 0) {
        try {
            await DeliveryBonusTransaction.create({
                deliveryPartnerId: row.deliveryPartnerId,
                transactionId: `ADDON-${row._id}`,
                amount,
                reference: `Order target bonus: ${row.offerTitle || 'Earning addon'}`,
            });
            await FoodDeliveryWallet.updateOne(
                { deliveryPartnerId: row.deliveryPartnerId },
                { $inc: { balance: amount, totalBonus: amount } },
                { upsert: true },
            );
        } catch (err) {
            if (err?.code !== 11000) throw err; // already in the ledger
        }
    }
    const credited = await FoodEarningAddonHistory.findOneAndUpdate(
        { _id: row._id, status: 'pending' },
        { $set: { status: 'credited', creditedAt: new Date(), creditedNotes: notes } },
        { new: true },
    ).lean();
    if (!credited) return FoodEarningAddonHistory.findById(row._id).lean();

    try {
        const { notifyOwnerSafely } = await import('../../orders/services/order.helpers.js');
        void notifyOwnerSafely(
            { ownerType: 'DELIVERY_PARTNER', ownerId: String(row.deliveryPartnerId) },
            {
                title: 'Target complete! Bonus added',
                body: `Rs ${amount} added to your pocket for "${row.offerTitle || 'your order target'}".`,
                data: { type: 'incentive_credited', historyId: String(row._id), amount: String(amount) },
            },
        ).catch(() => {});
    } catch {
        /* the push is a nicety; the money is already credited */
    }
    return credited;
};

/**
 * Give the rider every bonus reached in the current period (and in the one that just ended, for an order delivered
 * right before it did). Safe to call any number of times. Returns how many bonuses were given.
 */
export const awardEarningAddons = async (partnerId, at = Date.now()) => {
    const id = new mongoose.Types.ObjectId(String(partnerId));
    const offers = (await FoodEarningAddon.find({ status: 'active' }).lean()).map(withDefaults);
    let given = 0;
    for (const moment of [at - 2 * 60 * 60 * 1000, at]) {
        for (const { steps } of buildLadders(offers.filter((offer) => periodAt(offer, moment)))) {
            for (const step of steps) {
                if (step.bonus <= 0) continue;
                const period = periodAt(step, moment);
                const once = { offerId: step._id, deliveryPartnerId: id, periodKey: period.key };
                let row = await FoodEarningAddonHistory.findOne(once).lean();
                if (!row) {
                    const counts = await deliveredCounts(id, period);
                    const done = step.services.reduce((sum, service) => sum + counts[service], 0);
                    if (done < step.requiredOrders) break; // the higher steps are not reached either
                    try {
                        row = (await FoodEarningAddonHistory.create({
                            ...once,
                            offerTitle: step.title,
                            ordersCompleted: done,
                            ordersRequired: step.requiredOrders,
                            earningAmount: step.bonus,
                            totalEarning: step.earningAmount,
                            status: 'pending',
                        })).toObject();
                    } catch (err) {
                        if (err?.code === 11000) continue; // another process is giving it right now
                        throw err;
                    }
                    await FoodEarningAddon.updateOne({ _id: step._id }, { $inc: { currentRedemptions: 1 } });
                    given += 1;
                }
                if (row.status === 'pending') await creditAddonHistory(row, 'Credited automatically');
            }
        }
    }
    return given;
};

/** Safety net for a missed trigger: everyone who delivered something in the last hours. */
export const sweepEarningAddons = async () => {
    if (!(await FoodEarningAddon.exists({ status: 'active' }))) return;
    const since = { $gte: new Date(Date.now() - 2 * 60 * 60 * 1000) };
    const order = { orderStatus: 'delivered', 'deliveryState.deliveredAt': since };
    const sets = await Promise.all([
        ...[FoodOrder, mongoose.models.QuickOrder].filter(Boolean)
            .flatMap((Model) => ['dispatch.deliveryPartnerId', 'dispatch.sharedPartnerId'].map((path) => Model.distinct(path, order))),
        mongoose.models.TaxiRide?.distinct('driverId', { status: 'completed', completedAt: since }) ?? [],
    ]);
    for (const partnerId of new Set(sets.flat().filter(Boolean).map(String))) {
        await awardEarningAddons(partnerId).catch((err) => logger.warn(`[EarningAddon] ${partnerId}: ${err.message}`));
    }
};

/** What the rider's app shows: every live ladder with its steps, the progress in this period and what is earned. */
export const getEarningAddonProgress = async (partnerId, at = Date.now()) => {
    const id = new mongoose.Types.ObjectId(String(partnerId));
    const ladders = await Promise.all((await liveLadders(at)).map(async ({ key, steps, maxAmount }) => {
        const [first] = steps;
        // Offers of one ladder may start or end on different days; the count runs over the widest part of the period.
        const periods = steps.map((step) => periodAt(step, at));
        const period = { start: Math.min(...periods.map((p) => p.start)), end: Math.max(...periods.map((p) => p.end)) };
        const counts = await deliveredCounts(id, period);
        const currentOrders = first.services.reduce((sum, service) => sum + counts[service], 0);
        const rows = await FoodEarningAddonHistory.find({
            deliveryPartnerId: id,
            $or: steps.map((step, i) => ({ offerId: step._id, periodKey: periods[i].key })),
        }).lean();
        const rowOf = (step) => rows.find((row) => String(row.offerId) === String(step._id));

        const view = steps.map((step, i) => {
            const row = rowOf(step);
            const reached = Boolean(row) || currentOrders >= step.requiredOrders;
            return {
                id: step._id,
                title: step.title || 'Order target',
                description: step.description || '',
                targetOrders: step.requiredOrders,
                targetAmount: step.earningAmount, // total earned by reaching this step
                bonusAmount: step.bonus, // what this step adds
                currentOrders,
                remainingOrders: Math.max(0, step.requiredOrders - currentOrders),
                status: row?.status === 'credited' ? 'credited' : reached ? 'completed' : 'in_progress',
                creditedAt: row?.creditedAt || null,
                period: step.period,
                services: step.services,
                startDate: step.startDate,
                endDate: step.endDate,
                validTill: new Date(periods[i].end).toISOString(),
                isLive: true,
            };
        });
        return {
            key,
            period: first.period,
            services: first.services,
            periodStart: new Date(period.start).toISOString(),
            periodEnd: new Date(period.end).toISOString(),
            currentOrders,
            earnedAmount: money(rows.filter((row) => row.status === 'credited').reduce((sum, row) => sum + row.earningAmount, 0)),
            maxAmount,
            nextStep: view.find((step) => step.status === 'in_progress') || null,
            steps: view,
        };
    }));

    const offers = ladders.flatMap((ladder) => ladder.steps);
    return {
        ladders,
        // Kept for app versions that show a flat list or a single offer.
        offers,
        activeOffer: ladders.find((ladder) => ladder.nextStep)?.nextStep || offers[offers.length - 1] || null,
    };
};
