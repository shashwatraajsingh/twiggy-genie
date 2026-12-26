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
