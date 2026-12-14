import test from "node:test"
import assert from "node:assert/strict"
import { badgeCount } from "./adminBadges.js"

const menu = [
  { type: "link", label: "Support Tickets", path: "/admin/taxi/support/tickets" },
  {
    type: "section",
    items: [
      { type: "expandable", subItems: [{ path: "/admin/food/orders/pending" }, { path: "/admin/food/orders/all" }] },
      { type: "link", path: "/admin/food/support-tickets" },
    ],
  },
]
const badges = { orders: 3, userSupportTickets: 2, taxiSupportTickets: 5 }

test("an entry shows its own page's count, a parent the sum of its children", () => {
  assert.equal(badgeCount(menu[0], badges), 5)
  assert.equal(badgeCount(menu[1], badges), 5)
  assert.equal(badgeCount(menu[1].items[0], badges), 3)
  assert.equal(badgeCount({ path: "/admin/food/orders/all" }, badges), 0)
})

test("a module total leaves out links into another module", () => {
  assert.equal(badgeCount(menu, badges, "/admin/food/"), 5)
  assert.equal(badgeCount(menu, badges, "/admin/taxi/"), 5)
  assert.equal(badgeCount(menu, badges), 10)
})
