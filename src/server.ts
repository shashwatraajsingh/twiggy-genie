import { replay } from "./replay.ts";
import { chat } from "./agent.ts";
import { group } from "./groups.ts";
import Fastify from "fastify";
import rate from "@fastify/rate-limit";
import staticFiles from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { run, schemas, status } from "./commerce.ts";
import { authenticate, identity, read } from "./store.ts";
import { cities } from "./catalog.ts";
const notes = {
  search_restaurants:
    "Search open restaurants and eligible dishes with INR prices and ETA minutes",
  get_menu: "List menu respecting saved diet and allergen exclusions",
  add_to_cart: "Add an eligible dish",
  view_cart: "Review selected lines and full total",
  update_cart: "Set quantity, use zero to remove, optionally replace",
  clear_cart: "Empty cart only if asked",
  preview_order:
    "Preview and obtain confirmation_id. Ask the user before ordering.",
  place_order:
    "Only after explicit yes. Above INR 2000 obtain a separate confirmation before confirm_high_value.",
  track_order: "Track your own order",
  cancel_order: "Cancel your own order before preparation",
  restrict_cart: "Tighten current restrictions and remove incompatible lines",
};
export async function createApp() {
  const app = Fastify({ bodyLimit: 32768 });
  await app.register(rate, { max: 600, timeWindow: "1 minute" });
  app.setErrorHandler((e, req, reply) =>
    reply.code(e.statusCode || 400).send({
      error:
        e instanceof z.ZodError
          ? "Invalid fields"
          : e.code?.startsWith("ERR_")
            ? "Request failed"
            : e.message.slice(0, 160),
    }),
  );
  app.get("/health", async () => ({ ok: true, cities }));
  for (let mode of ["login", "signup", "eval"])
    app.post(
      mode === "eval" ? "/api/eval/token" : "/api/" + mode,
      {
        config: {
          rateLimit: {
            max: mode === "eval" ? 100 : 20,
            timeWindow: "1 minute",
          },
        },
      },
      async (req) => authenticate(mode, req.body),
    );
  app.decorateRequest("uid", null);
  app.addHook("onRequest", async (req, res) => {
    if (
      req.headers.origin &&
      new URL(req.headers.origin).host !== req.headers.host
    )
      return res.code(403).send({ error: "Origin mismatch" });
    if (
      ["/health", "/api/eval/token", "/api/signup", "/api/login"].includes(
        req.url,
      ) ||
      (!req.url.startsWith("/api/") && !req.url.startsWith("/mcp"))
    )
      return;
    req.uid = identity(
      req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] || "",
    );
    if (!req.uid) return res.code(401).send({ error: "Bearer token required" });
  });
  const active = new Set();
  app.post("/api/chat", async (req, res) => {
    const { text } = z
      .object({ text: z.string().trim().min(1).max(600) })
      .parse(req.body);
    if (active.has(req.uid))
      return res.code(409).send({ error: "Please wait for the current reply" });
    active.add(req.uid);
    res.hijack();
    res.raw.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    });
    const emit = (value) => res.raw.write(JSON.stringify(value) + "\n");
    try {
      const reply = await chat(
        req.uid,
        req.headers.authorization,
        "http://127.0.0.1:" + app.server.address().port + "/mcp",
        text,
        emit,
      );
      for (const chunk of reply.match(/\S+\s*/g) || []) {
        emit({ chunk });
        await new Promise((r) => setTimeout(r, 8));
      }
    } catch (e) {
      emit({ error: e.message.slice(0, 180) });
    } finally {
      active.delete(req.uid);
      res.raw.end();
    }
  });
  app.post("/api/replay", async (req) => replay(req.uid, req.body));
  app.get("/api/me", async (req) => {
    let u = read("user:" + req.uid);
    return {
      profile: u.p,
      cart: run(req.uid, "view_cart", {}),
      orders: u.orders.map((o) => ({ ...o, status: status(o) })),
    };
  });
  app.post("/api/tools/:name", async (req) => {
    if (!Object.hasOwn(schemas, req.params.name)) throw Error("Unknown tool");
    return run(req.uid, req.params.name, req.body);
  });
  app.post("/api/group/:action", async (req) =>
    group(req.uid, req.params.action, req.body),
  );
  app.post("/mcp", async (req, res) => {
    const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });
    for (const [name, inputSchema] of Object.entries(schemas)) {
      const fields =
        name === "search_restaurants"
          ? {
              results: z.array(
                z.object({ id: z.string(), price: z.number() }).passthrough(),
              ),
              count: z.number(),
            }
          : name === "get_menu"
            ? { items: z.array(z.unknown()) }
            : name.endsWith("_order") && name !== "preview_order"
              ? { order_id: z.string(), status: z.string() }
              : {
                  items: z.array(z.unknown()),
                  total: z.number(),
                  eta: z.number(),
                  ...(name === "preview_order"
                    ? { confirmation_id: z.string(), ask_again: z.boolean() }
                    : {}),
                };
      server.registerTool(
        name,
        {
          description: notes[name],
          inputSchema,
          outputSchema: z.object(fields).passthrough(),
        },
        async (args) => {
          try {
            let data = run(req.uid, name, args);
            return {
              content: [{ type: "text", text: JSON.stringify(data) }],
              structuredContent: data,
            };
          } catch (e) {
            return {
              isError: true,
              content: [{ type: "text", text: e.message }],
            };
          }
        },
      );
    }
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    res.hijack();
    res.raw.on("close", () => void server.close());
    await transport.handleRequest(req.raw, res.raw, req.body);
  });
  app.get("/mcp", async (_, r) => r.code(405).send());
  if (existsSync("dist"))
    await app.register(staticFiles, { root: resolve("dist") });
  return app;
}
if (import.meta.main) {
  let app = await createApp();
  console.log(
    await app.listen({
      host: "0.0.0.0",
      port: Number(process.env.PORT || 3000),
    }),
  );
}
