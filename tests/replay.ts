import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { authenticate, identity, read } = await import("../src/store.ts");
const { capture, replay } = await import("../src/replay.ts");
test("replay changes matches without changing saved budget or preview", async () => {
  const uid = identity(
    (
      await authenticate("eval", {
        city: "Mumbai",
        diet: "jain",
        allergens: ["peanut"],
        budget: 200,
      })
    ).token,
  );
  const { run } = await import("../src/commerce.ts");
  run(uid, "add_to_cart", { dish_id: "D2429" });
  const preview = run(uid, "preview_order", {});
  const q = { min_spice: 3 };
  const { key, count } = capture(uid, q, run(uid, "search_restaurants", q));
  assert.equal(count, 0);
  assert.equal(replay(uid, { key, budget: 218 }).count, 1);
  assert.throws(() => replay("other", { key, budget: 218 }));
  assert.equal(read("user:" + uid).p.budget, 200);
  assert.equal(run(uid, "place_order", preview).total, 184);
});
