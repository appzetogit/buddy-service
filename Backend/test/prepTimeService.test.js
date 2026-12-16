// The service rules, on a real FoodOrder document with the database calls stubbed.
import test, { mock, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { FoodOrder } from '../src/modules/food/orders/models/order.model.js';
import { extendPrepTimeRestaurant } from '../src/modules/food/orders/services/order.service.js';

mongoose.set('bufferTimeoutMS', 50); // notification lookups fail fast without a database

const rid = String(new mongoose.Types.ObjectId());
let saved;

const orderDoc = (over = {}) => {
    const due = new Date(Date.now() + 10 * 60000);
    const doc = new FoodOrder({
        restaurantId: rid,
        userId: new mongoose.Types.ObjectId(),
        orderStatus: 'preparing',
        estimatedTime: 30,
        deliveryTime: '25-35 mins',
        prepStartedAt: new Date(),
        prepDueAt: due,
        pickups: [{ restaurantId: rid, status: 'preparing', prepStartedAt: new Date(), prepDueAt: due }],
        ...over,
    });
    doc.save = async () => { saved = doc; return doc; };
    mock.method(FoodOrder, 'findOne', async () => doc);
    return doc;
};

after(() => setTimeout(() => process.exit(), 200));

test('adds time, moves the customer promise and keeps the fields on the document', async () => {
    const doc = orderDoc();
    const result = await extendPrepTimeRestaurant(String(doc._id), rid, 10);
    assert.equal(result.delayMinutes, 10);
    assert.equal(result.remainingExtraMinutes, 50);
    assert.equal(saved.pickups[0].prepExtraMinutes, 10);
    assert.equal(saved.prepExtraMinutes, 10);
    assert.equal(saved.estimatedTime, 40);
    assert.equal(saved.deliveryTime, '35-45 mins');
    assert.equal(saved.statusHistory.length, 0); // the accept time must not move
});

test('refuses bad minutes, the 60 minute limit, finished orders and other restaurants', async () => {
    const id = String(orderDoc()._id);
    for (const bad of [0, -5, 31, 2.5, 'abc', undefined]) {
        await assert.rejects(extendPrepTimeRestaurant(id, rid, bad), /addMinutes/);
    }
    const nearLimit = orderDoc();
    nearLimit.pickups[0].prepExtraMinutes = 55;
    await assert.rejects(extendPrepTimeRestaurant(id, rid, 10), /Only 5 more minutes/);

    for (const status of ['ready_for_pickup', 'picked_up', 'delivered', 'cancelled_by_user', 'created']) {
        orderDoc({ orderStatus: status, pickups: [] });
        await assert.rejects(extendPrepTimeRestaurant(id, rid, 5), /being prepared/, status);
    }

    orderDoc({ isMultiRestaurant: true });
    await assert.rejects(
        extendPrepTimeRestaurant(id, String(new mongoose.Types.ObjectId()), 5),
        /Not your restaurant/,
    );
});
