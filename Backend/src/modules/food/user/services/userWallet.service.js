import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';
import { FoodUserWallet } from '../models/userWallet.model.js';
import { assertRazorpayAvailableInProduction, createRazorpayOrder, fetchCapturedPayment, getRazorpayInstance, getRazorpayKeyId, isRazorpayConfigured, verifyPaymentSignature } from '../../orders/helpers/razorpay.helper.js';

const ensureWallet = async (userId) => {
    const id = String(userId || '');
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        throw new ValidationError('User not found');
    }
    const oid = new mongoose.Types.ObjectId(id);
    const existing = await FoodUserWallet.findOne({ userId: oid });
    if (existing) return existing;
    return FoodUserWallet.create({ userId: oid, balance: 0, transactions: [] });
};

export const creditReferralReward = async (userId, amountInr, metadata = {}) => {
    const amount = Number(amountInr);
    if (!Number.isFinite(amount) || amount <= 0) {
        return { wallet: await getUserWallet(userId) };
    }
    const wallet = await ensureWallet(userId);
    wallet.transactions.unshift({
        type: 'addition',
        amount,
        status: 'Completed',
        description: 'Referral reward',
        metadata: { source: 'referral_reward', ...(metadata || {}) }
    });
    wallet.balance = Number(wallet.balance || 0) + amount;
    wallet.referralEarnings = Number(wallet.referralEarnings || 0) + amount;
    await wallet.save();
    return { wallet: await getUserWallet(userId) };
};

export const getUserWallet = async (userId) => {
    const id = String(userId || '');
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        throw new ValidationError('User not found');
    }
    const oid = new mongoose.Types.ObjectId(id);
    const wallet = await FoodUserWallet.findOne({ userId: oid });
    if (!wallet) {
        return { balance: 0, referralEarnings: 0, transactions: [] };
    }
    // Return newest first (UI expects recent transactions on top)
    const tx = Array.isArray(wallet.transactions) ? [...wallet.transactions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) : [];
    return {
        balance: Number(wallet.balance) || 0,
        referralEarnings: Number(wallet.referralEarnings) || 0,
        transactions: tx.map((t) => ({
            id: String(t._id),
            _id: t._id,
            type: t.type,
            amount: Number(t.amount) || 0,
            status: t.status || 'Completed',
            description: t.description || '',
            date: t.createdAt,
            createdAt: t.createdAt,
            metadata: t.metadata || {},
            // Set on top-ups paid through Razorpay; lets the app say "via UPI / Card".
            razorpayPaymentId: t.razorpayPaymentId || null
        }))
    };
};

export const createWalletTopupOrder = async (userId, amountInr) => {
    const amount = Number(amountInr);
    if (!Number.isFinite(amount) || amount <= 0) {
        throw new ValidationError('Amount must be greater than 0');
    }
    if (amount > 50000) {
        throw new ValidationError('Maximum amount is 50,000');
    }

    const amountPaise = Math.round(amount * 100);

    if (!isRazorpayConfigured()) {
        // In production this must not silently hand back a stub — see the helper.
        assertRazorpayAvailableInProduction();
        // Dev fallback: return a compatible shape without writing to DB.
        const orderId = `order_dev_${Date.now()}`;
        return {
            razorpay: {
                key: getRazorpayKeyId() || 'rzp_test_dummy',
                orderId,
                amount: amountPaise,
                currency: 'INR'
            }
        };
    }

    const receipt = `wallet_topup_${String(userId).slice(-8)}_${Date.now()}`;
    // userId is stamped on the Razorpay order so a verify can only credit the account that paid.
    const order = await createRazorpayOrder(amountPaise, 'INR', receipt, { userId: String(userId), purpose: 'wallet_topup' });

    return {
        razorpay: {
            key: getRazorpayKeyId(),
            orderId: String(order.id),
            amount: Number(order.amount) || amountPaise,
            currency: order.currency || 'INR'
        }
    };
};

export const verifyWalletTopupPayment = async (userId, payload) => {
    const orderId = String(payload?.razorpayOrderId || '').trim();
    const paymentId = String(payload?.razorpayPaymentId || '').trim();
    const signature = String(payload?.razorpaySignature || '').trim();
    let amount = Number(payload?.amount);

    if (!orderId) throw new ValidationError('razorpayOrderId is required');
    if (!paymentId) throw new ValidationError('razorpayPaymentId is required');
    if (!signature) throw new ValidationError('razorpaySignature is required');

    const wallet = await ensureWallet(userId);
    const existing = wallet.transactions.find((t) => String(t.razorpayOrderId || '') === orderId);
    if (existing && String(existing.status).toLowerCase() === 'completed') {
        return { wallet: await getUserWallet(userId) };
    }

    if (!isRazorpayConfigured() && process.env.NODE_ENV === 'production') {
        throw new ValidationError('Payments are not available right now');
    }
    // If razorpay not configured (dev), accept and credit wallet.
    const ok = isRazorpayConfigured()
        ? verifyPaymentSignature(orderId, paymentId, signature)
        : true;
    if (!ok) {
        throw new ValidationError('Payment verification failed');
    }

    if (isRazorpayConfigured()) {
        // Ask Razorpay itself: only a captured payment on THIS order, for THIS user, adds money,
        // and the amount is Razorpay's, never the client's.
        let payment;
        try {
            payment = await fetchCapturedPayment(paymentId, orderId);
            const rzOrder = await getRazorpayInstance().orders.fetch(orderId);
            const owner = String(rzOrder?.notes?.userId || '');
            if (owner && owner !== String(userId)) throw new Error('This payment belongs to another account');
        } catch (err) {
            throw new ValidationError(err?.message || 'Payment verification failed');
        }
        amount = Math.round(Number(payment.amount)) / 100;
    } else if (!Number.isFinite(amount) || amount <= 0) {
        throw new ValidationError('amount is required');
    }

    // Store ONLY after payment is verified.
    // One atomic step: two parallel verify calls for the same payment cannot both credit.
    await FoodUserWallet.updateOne(
        { _id: wallet._id, 'transactions.razorpayOrderId': { $ne: orderId } },
        {
            $inc: { balance: amount },
            $push: {
                transactions: {
                    $each: [{
                        type: 'addition',
                        amount,
                        status: 'Completed',
                        description: isRazorpayConfigured() ? 'Wallet top-up' : 'Wallet top-up (dev)',
                        metadata: { source: 'wallet_topup', mode: isRazorpayConfigured() ? 'razorpay' : 'dev' },
                        razorpayOrderId: orderId,
                        razorpayPaymentId: paymentId,
                        razorpaySignature: signature,
                    }],
                    $position: 0,
                },
            },
        },
    );

    return { wallet: await getUserWallet(userId) };
};

const money = (n) => Math.round(Number(n) * 100) / 100;

/** Spendable balance (0 when the user has no wallet yet). */
export const getWalletBalance = async (userId) => {
    const id = String(userId || '');
    if (!mongoose.Types.ObjectId.isValid(id)) return 0;
    const wallet = await FoodUserWallet.findOne({ userId: new mongoose.Types.ObjectId(id) }).select('balance').lean();
    return Math.max(0, money(wallet?.balance || 0));
};

// Balance + ledger row change together in ONE atomic update, so two requests at once cannot both
// spend the same rupees and a crash cannot leave a balance without its transaction row.
export const deductWalletBalance = async (userId, amountInr, description = 'Order payment', metadata = {}) => {
    const amount = money(amountInr);
    if (!Number.isFinite(amount) || amount <= 0) {
        throw new ValidationError('Invalid deduction amount');
    }

    await ensureWallet(userId);
    const updated = await FoodUserWallet.findOneAndUpdate(
        { userId: new mongoose.Types.ObjectId(String(userId)), balance: { $gte: amount } },
        {
            $inc: { balance: -amount },
            $push: {
                transactions: {
                    $each: [{
                        type: 'deduction',
                        amount,
                        status: 'Completed',
                        description,
                        metadata: { source: 'order_payment', ...(metadata || {}) },
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    }],
                    $position: 0,
                },
            },
        },
        { new: true },
    );
    if (!updated) throw new ValidationError('Insufficient wallet balance');

    return { wallet: await getUserWallet(userId) };
};

export const refundWalletBalance = async (userId, amountInr, description = 'Order refund', metadata = {}) => {
    const amount = money(amountInr);
    if (!Number.isFinite(amount) || amount <= 0) {
        return { wallet: await getUserWallet(userId) };
    }

    await ensureWallet(userId);
    await FoodUserWallet.updateOne(
        {
            userId: new mongoose.Types.ObjectId(String(userId)),
            // Same refundKey twice (webhook retry, app + webhook together) credits only once.
            ...(metadata?.refundKey ? { 'transactions.metadata.refundKey': { $ne: metadata.refundKey } } : {}),
        },
        {
            $inc: { balance: amount },
            $push: {
                transactions: {
                    $each: [{
                        type: 'refund',
                        amount,
                        status: 'Completed',
                        description,
                        metadata: { source: 'order_refund', ...(metadata || {}) },
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    }],
                    $position: 0,
                },
            },
        },
    );

    return { wallet: await getUserWallet(userId) };
};

/** One page of the wallet rows that match, newest first, plus the total of all of them. */
const walletLedger = async (userId, query, match) => {
    const id = String(userId || '');
    if (!mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('User not found');
    const page = Math.max(parseInt(query?.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(query?.limit, 10) || 20, 1), 100);
    const wallet = await FoodUserWallet.findOne({ userId: new mongoose.Types.ObjectId(id) }).select('transactions').lean();
    const rows = (wallet?.transactions || []).filter(match).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return {
        rows: rows.slice((page - 1) * limit, page * limit),
        sum: money(rows.reduce((total, t) => total + (Number(t.amount) || 0), 0)),
        pagination: { page, limit, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) },
    };
};

/** Refund history for the app. Every refund goes to the wallet, so its refund rows are the full list. */
export const getRefundHistory = async (userId, query = {}) => {
    const { rows, sum, pagination } = await walletLedger(userId, query, (t) => t.type === 'refund');
    return {
        totalRefunded: sum,
        refunds: rows.map((t) => ({
            id: String(t._id),
            orderId: String(t.metadata?.orderId || ''),
            orderDisplayId: String(t.metadata?.orderDisplayId || t.metadata?.orderId || ''),
            restaurantName: '',
            amount: Number(t.amount) || 0,
            status: 'processed',
            method: 'wallet',
            refundId: String(t._id),
            reason: t.description || '',
            creditedToWallet: true,
            processedAt: t.createdAt || null,
            orderStatus: '',
            createdAt: t.createdAt || null,
            updatedAt: t.updatedAt || t.createdAt || null,
        })),
        pagination,
    };
};

/** Cashback history for the app. Buddy has no cashback scheme, so this stays empty until one credits the wallet. */
export const getCashbackHistory = async (userId, query = {}) => {
    const { rows, sum, pagination } = await walletLedger(userId, query, (t) => t.metadata?.source === 'cashback');
    return {
        totalEarned: sum,
        items: rows.map((t) => ({
            id: String(t._id),
            amount: Number(t.amount) || 0,
            description: t.description || '',
            orderId: t.metadata?.orderId ? String(t.metadata.orderId) : null,
            orderDisplayId: t.metadata?.orderDisplayId || null,
            status: t.status || 'Completed',
            date: t.createdAt || null,
            createdAt: t.createdAt || null,
        })),
        pagination,
    };
};
