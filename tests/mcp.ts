import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
process.env.DB_PATH = ":memory:";
const { createApp } = await import("../src/server.ts");
test("SDK over HTTP exercises the required contract", async (t) => {
  let app = await createApp(),
    url = await app.listen({ port: 0, host: "127.0.0.1" });
  t.after(() => app.close());
  assert.equal((await fetch(url + "/mcp")).status, 401);
  let { token } = await (
    await fetch(url + "/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet: "veg", city: "Bengaluru", budget: 500 }),
    })
  ).json();
  const c = new Client({ name: "test", version: "1.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  t.after(() => c.close());
  const call = async (name, args = {}) => {
    let x = await c.callTool({ name, arguments: args });
    assert.ok(!x.isError, JSON.stringify(x.content).slice(0, 150));
    return x.structuredContent;
  };
  assert.ok((await c.listTools()).tools.length >= 8);
  assert.ok((await call("search_restaurants")).results.length);
  await call("get_menu", { restaurant_id: "R001" });
  await call("add_to_cart", { dish_id: "D0001" });
  assert.equal((await call("view_cart")).total, 343);
  let { confirmation_id } = await call("preview_order");
  let { order_id } = await call("place_order", { confirmation_id });
  await call("track_order", { order_id });
  assert.equal((await call("cancel_order", { order_id })).status, "CANCELLED");
});
