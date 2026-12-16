import assert from "node:assert/strict"
import { transformOrderForList } from "./orderLiveConfig.js"

assert.equal(transformOrderForList({ fulfillment: "pickup" }).type, "Customer Self Pickup")
assert.equal(transformOrderForList({ fulfillment: "pickup" }).fulfillment, "pickup")
assert.equal(transformOrderForList({}).type, "Home Delivery")
console.log("self pickup tests ok")
