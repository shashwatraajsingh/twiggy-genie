import dishes from "../data/dishes.json" with { type: "json" };
import raw from "../data/restaurants.json" with { type: "json" };
export const restaurants = raw.map(({ description, ...safe }) => safe);
export const dish = new Map(dishes.map((d) => [d.id, d]));
export const venues = new Map(restaurants.map((r) => [r.id, r]));
export const cities = [...new Set(restaurants.map((r) => r.city))];
export const menu = (id: string) =>
  dishes.filter((d) => d.restaurant_id === id);
export function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
export function safe(d, p) {
  return (
    !!d &&
    Array.isArray(d.allergens) &&
    !d.allergens.some((a) => p.allergens.includes(a)) &&
    (p.diet === "nonveg" ||
      (p.diet === "eggetarian" && d.veg_type === "egg") ||
      (d.veg_type === "veg" && (p.diet !== "jain" || d.jain_friendly)))
  );
}
export function eta(d, p) {
  let r = venues.get(d.restaurant_id);
  let km =
    111 *
    Math.hypot(
      r.lat - p.lat,
      (r.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180),
    );
  return d.prep_minutes + Math.ceil(km * 2);
}
// This simulated service uses the supplied operational snapshot throughout the demo.
export function search(p, q = {}) {
  const query = (q.query || "").trim().toLowerCase();
  const venueQuery = restaurants.some((r) => r.name.toLowerCase() === query);
  let base = dishes
    .filter((d) => {
      let r = venues.get(d.restaurant_id);
      return (
        r.city === p.city &&
        r.is_open &&
        safe(d, p) &&
        safe(d, {
          diet: q.diet || "nonveg",
          allergens: q.exclude_allergens || [],
        }) &&
        (!q.restaurant_id || r.id === q.restaurant_id)
      );
    })
    .map((d) => ({
      ...d,
      eta: eta(d, p),
      restaurant: venues.get(d.restaurant_id).name,
      cuisine: venues.get(d.restaurant_id).cuisine,
    }));
  const tests = {
    budget: (d) =>
      d.price * (q.quantity || 1) <=
      Math.min(q.max_price ?? Infinity, q.budget ?? Infinity, p.budget),
    time: (d) => d.eta <= (q.max_eta_minutes ?? Infinity),
    spice: (d) =>
      d.spice_level >= (q.min_spice ?? 0) &&
      d.spice_level <= (q.max_spice ?? 5),
    rating: (d) => venues.get(d.restaurant_id).rating >= (q.min_rating || 0),
    cuisine: (d) =>
      d.cuisine.toLowerCase().includes((q.cuisine || "").toLowerCase()),
    query: (d) =>
      venueQuery
        ? d.restaurant.toLowerCase() === query
        : query
            .split(/\s+/)
            .every((word) =>
              (d.name + " " + d.cuisine).toLowerCase().includes(word),
            ),
  };
  const keys = Object.keys(tests);
  const matches = (set) => base.filter((d) => set.every((k) => tests[k](d)));
  const results = matches(keys).sort(
    (a, b) => a.price - b.price || a.eta - b.eta,
  );
  if (results.length || !base.length)
    return {
      results,
      conflict: results.length ? null : "No eligible dish at open venues",
    };
  const sets = Array.from({ length: 64 }, (_, i) =>
    keys.filter((_, k) => i & (1 << k)),
  ).sort((a, b) => a.length - b.length);
  const conflict = sets.find((s) => !matches(s).length);
  const repairs = [];
  for (const drop of sets) {
    if (repairs.some((r) => r.drop.every((k) => drop.includes(k)))) continue;
    let valid = matches(keys.filter((k) => !drop.includes(k)));
    if (valid.length)
      repairs.push({
        drop,
        example: valid.sort((a, b) =>
          drop.includes("time") ? a.eta - b.eta : a.price - b.price,
        )[0],
      });
  }
  return { results, conflict, repairs };
}
