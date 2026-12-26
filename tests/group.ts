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
test("zero-change budget revision keeps valid approvals without blocking host checkout", async () => {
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
  const host = await user(),
    guest = await user();
  let g = group(host, "create", { restaurant_id: "R004", budget: 800 });
  function step(uid, act, fields = {}) {
    g = group(uid, act, { code: g.code, rev: g.rev, ...fields });
  }
  step(guest, "join");
  for (const uid of [host, guest]) {
    step(uid, "select", { dish_id: "D0076" });
    step(uid, "approve");
  }
  step(host, "repair", { budget: 700 });
  assert.equal(g.proposal, undefined);
  assert.ok(g.members.every((m) => m.approved));
  step(host, "preview");
  assert.equal(g.preview.total, 686);
});
test("bounded solver agrees with exhaustive cart enumeration", async () => {
  const { solve } = await import("../src/groups.ts");
  const { dish } = await import("../src/catalog.ts");
  for (let n = 2; n <= 6; n++) {
    const members = Array.from({ length: n }, (_, i) => ({
      item: "D0076",
      alternatives: ["D0079", "D0087"],
      approved: i % 2 === 0,
      locked: i === 3,
    }));
    let all = [[]];
    for (let m of members)
      all = all.flatMap((xs) =>
        (m.locked ? [m.item] : [m.item, ...m.alternatives]).map((y) => [
          ...xs,
          y,
        ]),
      );
    const tuples = all.map((xs) => [
      xs.filter((x, i) => members[i].approved && x !== members[i].item).length,
      xs.filter((x, i) => x !== members[i].item).length,
      xs.reduce((s, x) => s + dish.get(x).price, 0),
    ]);
    tuples.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    for (let budget = 200 * n; budget <= 350 * n; budget += 13) {
      const best = solve(members, budget, () => true);
      assert.deepEqual(
        best ? [best.affected, best.changes, best.total] : undefined,
        tuples.find((x) => x[2] <= budget),
      );
    }
  }
});
test("expired quote and missing consent allow a fresh group preview", async () => {
  const uid = identity(
    (await authenticate("eval", { city: "Hyderabad", diet: "veg" })).token,
  );
  let g = group(uid, "create", { restaurant_id: "R004", budget: 900 });
  const guest = identity(
    (await authenticate("eval", { city: "Hyderabad", diet: "veg" })).token,
  );
  const go = (user, name, data = {}) =>
    (g = group(user, name, { code: g.code, rev: g.rev, ...data }));
  go(guest, "join");
  for (const user of [uid, guest]) {
    go(user, "select", { dish_id: "D0079" });
    go(user, "approve");
  }
  const old = go(uid, "preview").preview;
  const now = Date.now;
  try {
    Date.now = () => now() + 301000;
    assert.equal(go(uid, "view").preview, undefined);
    assert.throws(() =>
      go(uid, "place", { confirmation_id: old.confirmation_id }),
    );
    const fresh = go(uid, "preview").preview;
    assert.notEqual(fresh.confirmation_id, old.confirmation_id);
    Date.now = () => now() + 601000;
    assert.equal(go(uid, "view").preview, undefined);
    assert.equal(g.members[0].itemId, "D0079");
  } finally {
    Date.now = now;
  }
});
