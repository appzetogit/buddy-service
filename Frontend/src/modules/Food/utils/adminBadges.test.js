import test from "node:test"
import assert from "node:assert/strict"
import { badgeCount, markSeen, seenParams } from "./adminBadges.js"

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

test("two pages of the same queue are counted once in their parent", () => {
  const parent = { subItems: [{ path: "/admin/quick-commerce/categories/level2" }, { path: "/admin/quick-commerce/categories/sub" }] }
  assert.equal(badgeCount(parent, { qcCategories: 4 }), 4)
  assert.equal(badgeCount(parent.subItems[1], { qcCategories: 4 }), 4)
})

test("a visit is remembered only for new-since-visit lists", () => {
  const store = {}
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v } }
  const first = seenParams()
  assert.ok(first.newFeedback && first.newTaxiUsers)
  assert.deepEqual(seenParams(), first)
  assert.equal(markSeen("/admin/food/orders/pending"), false)
  assert.equal(markSeen("/admin/food/contact-messages"), true)
})
