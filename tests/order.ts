import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { run } = await import("../src/commerce.ts");
const { identity, authenticate } = await import("../src/store.ts");
test("rejects unsafe edits, cross-user access and stale or reused approvals", async () => {
  const user = async () =>
    identity(
      (
        await authenticate("eval", {
          city: "Bengaluru",
          diet: "veg",
          budget: 5000,
        })
      ).token,
    );
  let uid = await user(),
    other = await user(),
    go = (n, a = {}) => run(uid, n, a);
  assert.throws(() => go("add_to_cart", { dish_id: "D0002" }));
  go("add_to_cart", { dish_id: "D0001" });
  let old = go("preview_order");
  go("update_cart", { dish_id: "D0001", quantity: 7 });
  assert.throws(() => go("place_order", old));
  let q = go("preview_order");
  assert.throws(() => go("place_order", q));
  q.confirm_high_value = true;
  assert.throws(() => run(other, "place_order", q));
  let o = go("place_order", q);
  assert.throws(() => go("place_order", q));
  assert.throws(() => run(other, "track_order", o));
  assert.equal(go("cancel_order", o).status, "CANCELLED");
});
