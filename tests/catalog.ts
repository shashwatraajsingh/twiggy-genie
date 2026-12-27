import test from "node:test";
import assert from "node:assert/strict";
import { dish, venues, search } from "../src/catalog.ts";
test("catalogue references and real minimal conflict", () => {
  assert.equal(dish.size, 3000);
  assert.equal(venues.size, 120);
  for (let d of dish.values()) assert.ok(venues.has(d.restaurant_id));
  const p = {
    city: "Mumbai",
    diet: "jain",
    allergens: ["peanut"],
    lat: 19,
    lng: 73,
    budget: 200,
  };
  let s = search(p, { min_spice: 3 });
  assert.deepEqual(s.conflict, ["budget", "spice"]);
  assert.equal(
    s.repairs.find((r) => r.drop.includes("budget")).example.price,
    218,
  );
  assert.equal(search(p).results.length, 5);
  assert.equal(
    search({ ...p, budget: 5000 }, { min_spice: 3 }).results.length,
    6,
  );
});

test("a dosa order cannot match only a restaurant name", () => {
  const p = {
    city: "Bengaluru",
    diet: "veg",
    allergens: [],
    lat: 12.97,
    lng: 77.59,
    budget: 500,
  };
  const { results } = search(p, { query: "dosa" });
  assert.ok(results.length);
  for (const d of results) assert.match(d.name, /dosa/i);
  const venue = results[0].restaurant;
  assert.ok(search(p, { query: venue }).results.length);
});
