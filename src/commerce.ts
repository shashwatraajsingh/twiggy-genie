import { z } from "zod";
import { safe, check, dish, venues, menu, search, eta } from "./catalog.ts";
import { id, read, save, atomic, diet, allergens } from "./store.ts";
const positive = z.number().int().positive(),
  qty = positive.max(100);
const filters = z
  .object({
    query: z.string().max(100),
    city: z.string(),
    restaurant_id: z.string(),
    diet,
    exclude_allergens: allergens,
    cuisine: z.string(),
    min_rating: z.number(),
    max_price: positive,
    budget: positive,
    max_eta_minutes: positive,
    min_spice: z.number(),
    max_spice: z.number(),
    quantity: qty,
  })
  .partial();
const item = z.object({ dish_id: z.string(), quantity: qty.default(1) });
const order = z.object({ order_id: z.string() });
export const schemas = {
  search_restaurants: filters,
  get_menu: z.object({ restaurant_id: z.string() }),
  add_to_cart: item,
  update_cart: item.extend({
    quantity: z.number().int().min(0).max(100),
    replacement_id: z.string().optional(),
  }),
  view_cart: z.object({}),
  clear_cart: z.object({}),
  preview_order: z.object({}),
  place_order: z.object({
    confirmation_id: z.string(),
    confirm_high_value: z.boolean().optional(),
  }),
  track_order: order,
  cancel_order: order,
  restrict_cart: z.object({
    diet: diet.optional(),
    allergens,
    budget: positive.optional(),
  }),
};
export function price(lines, p) {
  let total = 0,
    minutes = 0;
  const items = lines.map((l) => {
    const d = dish.get(l.dish_id);
    check(safe(d, p), "Diet or allergen restriction");
    let r = venues.get(d.restaurant_id);
    check(r.city === p.city && r.is_open, "Closed or outside delivery area");
    check(
      d.restaurant_id === dish.get(lines[0].dish_id).restaurant_id,
      "Choose a single restaurant",
    );
    total += l.quantity * d.price;
    minutes = Math.max(minutes, eta(d, p));
    return {
      ...l,
      restaurant_id: d.restaurant_id,
      name: d.name,
      price: d.price,
      spice: d.spice_level,
      allergens: d.allergens,
    };
  });
  check(total <= p.budget, "Above your budget of ₹" + p.budget);
  return { items, total, eta: minutes };
}
export function status(o) {
  return o.cancelled
    ? "CANCELLED"
    : ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"][
        Math.min(4, Math.floor((Date.now() - o.at) / 60000))
      ];
}
export function preview(u, quote) {
  check(quote.items.length, "Cart is empty");
  u.preview = {
    confirmation_id: id(),
    expires: Date.now() + 300000,
    rev: u.rev,
    total: quote.total,
  };
  return { ...quote, ...u.preview, ask_again: quote.total > 2000 };
}
export function place(u, a, quote) {
  let key = u.preview;
  check(
    key &&
      key.confirmation_id === a.confirmation_id &&
      key.rev === u.rev &&
      key.expires > Date.now() &&
      key.total === quote.total,
    "Invalid or expired confirmation",
  );
  check(
    quote.total <= 2000 || a.confirm_high_value === true,
    "Second confirmation required above ₹2,000",
  );
  let o = { ...quote, order_id: id(), at: Date.now() };
  u.orders.unshift(o);
  delete u.preview;
  u.rev++;
  return { ...o, status: "PLACED" };
}
export function run(uid, name, args) {
  return atomic(() => {
    const u = read("user:" + uid),
      p = u.p,
      a = schemas[name].parse(args);
    const commit = (v) => {
      save("user:" + uid, u);
      return v;
    };
    const cart = () => ({ ...price(u.cart, p), revision: u.rev });
    const change = () => {
      u.rev++;
      delete u.preview;
      return commit(cart());
    };
    switch (name) {
      case "search_restaurants": {
        check(!a.city || a.city === p.city, "Change delivery profile first");
        let x = search(p, a);
        return {
          ...x,
          count: x.results.length,
          restaurants: [...new Set(x.results.map((d) => d.restaurant_id))].map(
            (k) => venues.get(k),
          ),
          results: x.results.slice(0, 30),
        };
      }
      case "get_menu": {
        const r = venues.get(a.restaurant_id);
        check(r?.city === p.city, "Unknown restaurant in this city");
        return {
          restaurant: r,
          items: menu(r.id)
            .filter((d) => safe(d, p))
            .map((d) => ({ ...d, eta: eta(d, p) })),
        };
      }
      case "restrict_cart": {
        const allowed = {
          nonveg: ["nonveg", "eggetarian", "veg", "jain"],
          eggetarian: ["eggetarian", "veg", "jain"],
          veg: ["veg", "jain"],
          jain: ["jain"],
        };
        if (a.diet && allowed[p.diet].includes(a.diet)) p.diet = a.diet;
        p.allergens = [...new Set([...p.allergens, ...a.allergens])];
        p.budget = Math.min(p.budget, a.budget ?? Infinity);
        u.cart = u.cart.filter((l) => safe(dish.get(l.dish_id), p));
        if (
          u.cart.reduce(
            (s, l) => s + dish.get(l.dish_id).price * l.quantity,
            0,
          ) > p.budget
        )
          u.cart = [];
        return change();
      }
      case "clear_cart":
        u.cart = [];
        return change();
      case "view_cart":
        return cart();
      case "add_to_cart": {
        let old = u.cart.find((l) => l.dish_id === a.dish_id);
        if (old) old.quantity = qty.parse(old.quantity + a.quantity);
        else u.cart.push(a);
        return change();
      }
      case "update_cart": {
        let l = u.cart.find((x) => x.dish_id === a.dish_id);
        check(l, "Missing cart item");
        if (!a.quantity) u.cart = u.cart.filter((x) => x !== l);
        else {
          l.quantity = a.quantity;
          if (a.replacement_id) {
            check(
              !u.cart.some((x) => x.dish_id === a.replacement_id),
              "Already selected",
            );
            l.dish_id = a.replacement_id;
          }
        }
        return change();
      }
      case "preview_order":
        return commit(preview(u, cart()));
      case "place_order": {
        let o = place(u, a, cart());
        u.cart = [];
        return commit(o);
      }
      default: {
        let o = u.orders.find((o) => o.order_id === a.order_id);
        check(o, "Unknown order");
        if (name === "cancel_order") {
          check(!o.shared, "Group orders cannot be cancelled individually");
          check(
            ["PLACED", "ACCEPTED"].includes(status(o)),
            "Too late to cancel",
          );
          o.cancelled = true;
        }
        return commit({ ...o, status: status(o) });
      }
    }
  });
}
