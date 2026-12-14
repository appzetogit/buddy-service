import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { badgeStreamPipeline, getMarketplaceAndTaxiCounts, watchSidebarBadges } from '../src/core/admin/sidebarBadges.js';
import { getSidebarBadges } from '../src/modules/food/admin/services/admin.service.js';

test('the stream is limited to the given collections and ignores non-status updates', () => {
    const [{ $match }] = badgeStreamPipeline(['orders']);
    assert.deepEqual($match['ns.coll'], { $in: ['orders'] });
    const regex = new RegExp($match.$or[1].$expr.$anyElementTrue.$map.in.$regexMatch.regex, 'i');
    for (const field of ['status', 'orderStatus', 'approvalStatus', 'deletionRequest.status', 'deletedAt']) assert.ok(regex.test(field), field);
    for (const field of ['location', 'lastSeenAt', 'walletBalance']) assert.ok(!regex.test(field), field);
});

test('the modules load and export what server.js and the badge endpoint use', () => {
    assert.equal(typeof watchSidebarBadges, 'function');
    assert.equal(typeof getMarketplaceAndTaxiCounts, 'function');
    assert.equal(typeof getSidebarBadges, 'function');
    mongoose.disconnect();
});
