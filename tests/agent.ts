import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
delete process.env.OPENROUTER_API_KEY;
const { createApp } = await import("../src/server.ts");
test("chat uses MCP and distinguishes a revision from consent", async (t) => {
  const app = await createApp();
  await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  const token = (
    await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", city: "Bengaluru", budget: 1000 },
    })
  ).json().token;
  let say = async (text) =>
    (
      await app.inject({
        method: "POST",
        url: "/api/chat",
        payload: { text },
        headers: { authorization: "Bearer " + token },
      })
    ).body;
  assert.match(await say("order dosa"), /preview_order/);
  let edit = await say("yes, make it two");
  assert.match(edit, /update_cart/);
  assert.doesNotMatch(edit, /place_order/);
  assert.match(await say("haan"), /place_order/);
  assert.doesNotMatch(await say("yes"), /place_order/);
});
test("browsing a cheaper dish leaves the live cart intact and multiple exclusions are respected", async (t) => {
  const app = await createApp();
  await app.listen({ port: 0, host: "127.0.0.1" });
  t.after(() => app.close());
  const { token } = (
    await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", city: "Bengaluru", budget: 500 },
    })
  ).json();
  const headers = { authorization: "Bearer " + token };
  const post = (url, payload) =>
    app.inject({ method: "POST", url, headers, payload });
  const me = async () => (await app.inject({ url: "/api/me", headers })).json();
  await post("/api/tools/add_to_cart", { dish_id: "D0001" });
  await post("/api/chat", { text: "find dosa under 150" });
  assert.equal((await me()).cart.total, 343);
  assert.equal((await me()).profile.budget, 500);
  await post("/api/chat", {
    text: "I am allergic to peanuts and dairy, no soy",
  });
  assert.deepEqual((await me()).profile.allergens.sort(), [
    "dairy",
    "peanut",
    "soy",
  ]);
  await post("/api/chat", { text: "make it less spicy" });
  const line = (await me()).cart.items[0];
  assert.ok(line.spice < 4);
  assert.equal(line.restaurant_id, "R001");
});
