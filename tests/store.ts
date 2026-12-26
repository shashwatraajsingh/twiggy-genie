import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { authenticate, read, identity } = await import("../src/store.ts");
test("isolates profiles and verifies credentials", async () => {
  const a = {
    diet: "veg",
    city: "Delhi",
    email: "abc@example.org",
    password: "1234567890",
  };
  let x = await authenticate("signup", a),
    y = await authenticate("login", a),
    g = await authenticate("eval", a);
  assert.equal(identity(x.token), identity(y.token));
  assert.notEqual(identity(g.token), identity(x.token));
  assert.equal(read("user:" + identity(x.token)).p.city, "Delhi");
  await assert.rejects(
    authenticate("login", { ...a, password: "badpassword" }),
  );
});
