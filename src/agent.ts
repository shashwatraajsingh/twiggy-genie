import { capture } from "./replay.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { read, save, diet, allergens } from "./store.ts";
import { z } from "zod";
const extraction = z.object({
  query: z.string().max(80).optional(),
  diet: diet.optional(),
  allergens,
  budget: z.number().int().positive().optional(),
  quantity: z.number().int().min(1).max(100).optional(),
  min_spice: z.number().optional(),
  max_eta_minutes: z.number().positive().optional(),
});
async function extract(text, emit) {
  if (!process.env.OPENROUTER_API_KEY) return {};
  try {
    let res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      signal: AbortSignal.timeout(9000),
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.OPENROUTER_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL,
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "Extract only explicit food preferences from English or Hindi. Query is an English menu name or cuisine, omit for generic requests. Allergens are exclusions only. Never invent limits.",
          },
          { role: "user", content: text },
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "preferences",
              description: "Extract ordering constraints",
              parameters: z.toJSONSchema(extraction),
            },
          },
        ],
        tool_choice: "required",
      }),
    });
    let data = await res.json();
    const parsed = extraction.parse(
      JSON.parse(data.choices[0].message.tool_calls[0].function.arguments),
    );
    emit({ usage: data.usage || {}, model: data.model });
    return parsed;
  } catch {
    emit({ warning: "Model unavailable. Using local language rules." });
    return {};
  }
}
function parse(t) {
  const rules = {};
  const budget = t.match(
    /(?:under|below|within|budget|₹|less than)\s*₹?\s*(\d+)|([0-9]+)\s*(?:ke andar|rupees)/,
  );
  if (budget) rules.budget = Number(budget[1] || budget[2]);
  const minutes = t.match(/(\d+)\s*min/);
  if (minutes) rules.max_eta_minutes = Number(minutes[1]);
  if (/not spicy|no spice|mild\b|spicy nahi/.test(t)) rules.max_spice = 1;
  else if (/spicy|teekha|teekhi/.test(t)) rules.min_spice = 3;
  if (/jain/.test(t)) rules.diet = "jain";
  else if (/\bveg(?:etarian)?\b/.test(t) && !/non.?veg/.test(t))
    rules.diet = "veg";
  const qty = t.match(
    /(?:order|make it|add|for|get me)\s+(\d+|two|three|do\b)/,
  );
  if (qty)
    rules.quantity = Number(qty[1]) || { two: 2, three: 3, do: 2 }[qty[1]];
  if (/do kar do/.test(t)) rules.quantity = 2;
  let words = t
    .replace(/biryanis/g, "biryani")
    .match(
      /\b(?:paneer|prawn|curry|dosa|chicken|biryani|masala|dessert|chinese|pizza|burger|fried rice|idli|noodles|vada|upma|chaat|pav bhaji|egg|spice house \d+|south indian|north indian)\b/g,
    );
  if (words) rules.query = words.join(" ");
  rules.allergens = [
    "peanut",
    "tree_nut",
    "egg",
    "dairy",
    "gluten",
    "shellfish",
    "soy",
  ].filter((w) =>
    new RegExp(
      "(?:no |without |allergic to |avoid )" +
        w +
        "|" +
        w +
        "s?[- ](?:free|allergy|nahi)",
    ).test(t.replaceAll("tree nut", "tree_nut")),
  );
  const avoid = t
    .replaceAll("tree nut", "tree_nut")
    .replace(/\bmilk\b/g, "dairy");
  for (const match of avoid.matchAll(
    /\b(?:no|avoid|without|allergic to|exclude)\s+((?:(?:peanuts?|soy|dairy|eggs?|shellfish|tree_nuts?|gluten)\b(?:\s*(?:,|&|and|or)\s*)?)+)/g,
  )) {
    for (const w of match[1].match(
      /peanuts?|soy|dairy|eggs?|shellfish|tree_nuts?|gluten/g,
    ) || [])
      rules.allergens.push(w.replace(/s$/, ""));
  }
  return rules;
}
export async function chat(uid, auth, url, text, emit) {
  const client = new Client({ name: "Genie", version: "1.0" });
  const call = async (name, args = {}) => {
    emit({ tool: name });
    let r = await client.callTool({ name, arguments: args });
    if (r.isError) throw Error(r.content[0].text);
    return r.structuredContent;
  };
  const t = text.toLowerCase().trim(),
    key = "pending:" + uid,
    pending = read(key);
  save(key, null);
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { authorization: auth } },
      }),
    );
    if (/^(yes|haan|ha|confirm|place order)[.!]?$/.test(t)) {
      if (!pending) return "Review your cart first. Shall I show a preview?";
      if (pending.ask_again && !pending.second) {
        save(key, { ...pending, second: true });
        return (
          "Your total is ₹" +
          pending.total +
          ". Above ₹2,000 needs a second confirmation. Say yes again to place it."
        );
      }
      const o = await call("place_order", {
        confirmation_id: pending.confirmation_id,
        confirm_high_value: !!pending.second,
      });
      return "Order placed · ₹" + o.total + " · " + o.status;
    }
    if (/^(no|nahin|nahi|stop)$/.test(t))
      return "Checkout stopped. No order placed.";
    if (/^(track|cancel)( my| last)?( order)?$/.test(t)) {
      let last = read("user:" + uid).orders[0];
      if (!last) return "No recent order.";
      return (
        await call(t.startsWith("track") ? "track_order" : "cancel_order", {
          order_id: last.order_id,
        })
      ).status;
    }
    if (/^clear( my)? cart$/.test(t)) {
      await call("clear_cart");
      return "Cart cleared.";
    }
    const finish = async () => {
      const q = await call("preview_order");
      save(key, q);
      return (
        q.items.map((i) => i.quantity + " × " + i.name).join(", ") +
        " · ₹" +
        q.total +
        " · ~" +
        q.eta +
        " min. " +
        (q.ask_again ? "Above ₹2,000, two confirmations required. " : "") +
        "Place this order? Say yes or no."
      );
    };
    let cart = await call("view_cart");
    if (/^(preview|checkout|review)( cart)?$/.test(t)) return await finish();
    const local = parse(t),
      model = await extract(t, emit),
      rules = {
        ...model,
        ...local,
        allergens: [
          ...new Set([...(model.allergens || []), ...local.allergens]),
        ],
      };
    const { diet, allergens, budget, ...q } = rules;
    const browsing =
      /\b(show|find|suggest|recommendations|options|browse)\b/.test(t);
    if (browsing) {
      Object.assign(q, { diet, exclude_allergens: allergens, budget });
    } else if (diet || allergens.length || budget)
      cart = await call("restrict_cart", { diet, allergens, budget });
    const line = cart.items.at(-1);
    if (/make it|do kar do|less spicy|milder|swap|remove/.test(t)) {
      if (!line || cart.items.length !== 1)
        return "Which dish should I change? Select it in your cart.";
      let edit = {
        dish_id: line.dish_id,
        quantity: q.quantity ?? line.quantity,
      };
      if (t.includes("remove")) edit.quantity = 0;
      else if (/less spicy|milder|swap/.test(t)) {
        let candidates = await call("search_restaurants", {
          query: q.query,
          restaurant_id: line.restaurant_id,
          max_spice: line.spice - 1,
          quantity: line.quantity,
        });
        if (!candidates.count)
          return "No milder option matched. Would you like a different dish?";
        edit.replacement_id = candidates.results[0].id;
      } else if (!q.quantity) return "How many would you like?";
      const updated = await call("update_cart", edit);
      return updated.items.length ? await finish() : "Removed the selection.";
    }
    if (
      !q.query &&
      !q.min_spice &&
      !diet &&
      !budget &&
      !/lunch|dinner|breakfast|food/.test(t)
    )
      return "What cuisine or dish would you like?";
    const result = await call("search_restaurants", q);
    emit({ snapshot: capture(uid, q, result) });
    if (!result.count) {
      emit({ conflict: result.conflict, repairs: result.repairs });
      return (
        "No exact match. " +
        (result.repairs || [])
          .slice(0, 2)
          .map(
            (r) =>
              "Changing " +
              r.drop.join(" + ") +
              " would allow " +
              r.example.name +
              " at ₹" +
              r.example.price * (q.quantity || 1) +
              ".",
          )
          .join(" ") +
        " Which preference should we revisit?"
      );
    }
    const d = result.results[0];
    if (browsing)
      return result.results
        .slice(0, 3)
        .map((d) => d.name + " · ₹" + d.price + " · " + d.eta + " min")
        .join("\n");
    if (line && !/\badd\b/.test(t))
      return "Keep your current cart or clear it before starting another meal?";
    await call("add_to_cart", { dish_id: d.id, quantity: q.quantity || 1 });
    return await finish();
  } finally {
    await client.close();
  }
}
