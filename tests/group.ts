import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { group } = await import("../src/groups.ts");
const { identity, authenticate } = await import("../src/store.ts");
test("selective reapproval, rejection locks, stale edits and host-only placement", async () => {
  const user = async () =>
    identity(
      (
        await authenticate("eval", {
          city: "Hyderabad",
          diet: "veg",
          budget: 500,
        })
      ).token,
    );
  let a = await user(),
    b = await user(),
    g = group(a, "create", { restaurant_id: "R004", budget: 700 });
  const go = (u, n, x = {}) =>
    (g = group(u, n, { code: g.code, rev: g.rev, ...x }));
  go(b, "join");
  go(a, "select", { dish_id: "D0076", alternatives: ["D0087"] });
  go(b, "select", { dish_id: "D0080", alternatives: ["D0093"] });
  go(b, "approve");
  go(a, "approve");
  let old = go(a, "preview").preview;
  go(a, "repair", { budget: 600 });
  assert.equal(g.members.filter((m) => m.approved).length, 1);
  assert.throws(() => go(b, "approve", { rev: 1 }));
  go(a, "reject");
  assert.throws(() => go(a, "repair", { budget: 500 }));
  go(a, "repair", { budget: 600 });
  go(b, "approve");
  assert.equal(g.budget, 600);
  assert.throws(() => go(a, "place", { confirmation_id: old.confirmation_id }));
  assert.throws(() => go(b, "preview"));
  const p = go(a, "preview").preview;
  assert.equal(p.total, 571);
  assert.ok(go(a, "place", { confirmation_id: p.confirmation_id }).order);
});
