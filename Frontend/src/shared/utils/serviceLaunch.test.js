// Run: node --test Frontend/src/shared/utils/serviceLaunch.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { launchDateInfo, serviceOfPath } from "./serviceLaunch.js";

test("only pages that start something new belong to a service", () => {
  const key = (path) => serviceOfPath(path)?.key || null;
  for (const [path, want] of [
    ["/food/user", "food"], ["/food/user/", "food"], ["/food/user/restaurants/abc", "food"], ["/food/user/cart/checkout", "food"],
    ["/food/user/orders/1", null], ["/food/user/profile", null], ["/food/user/notifications", null], ["/food/user/wallet", null],
    ["/quick", "quick_commerce"], ["/quick/categories/5", "quick_commerce"], ["/quick/orders/1", null], ["/quick/addresses", null],
    ["/taxi/user", "taxi"], ["/taxi/user/ride/select-location", "taxi"], ["/taxi/user/intercity/vehicle", "taxi"],
    ["/taxi/user/ride/tracking", null], ["/taxi/user/activity", null], ["/taxi/user/support/tickets", null],
    ["/taxi/user/parcel/type", "parcel"], ["/taxi/user/parcel/tracking", null],
    ["/user/auth/login", null], ["/admin/food", null], ["/seller", null], ["/food/restaurant", null], ["/food/delivery", null],
  ]) assert.equal(key(path), want, path);
});

test("launch date", () => {
  const now = new Date(2027, 0, 2, 15);
  assert.deepEqual(launchDateInfo("2027-02-01", now), { label: "1 February", left: "30 days to go" });
  assert.equal(launchDateInfo("2027-01-02", now).left, "Launching today!");
  assert.equal(launchDateInfo("2027-01-01", now), null);
  assert.equal(launchDateInfo(null, now), null);
});
