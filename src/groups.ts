import { z } from "zod";
import { dish, venues, check, safe, eta } from "./catalog.ts";
import { read, save, id, atomic } from "./store.ts";
import { place, preview } from "./commerce.ts";
const payload = z.object({
  code: z.string().length(48).optional(),
  rev: z.number().int().optional(),
  restaurant_id: z.string().optional(),
  dish_id: z.string().optional(),
  alternatives: z.array(z.string()).max(24).default([]),
  budget: z.number().int().positive().optional(),
  confirmation_id: z.string().optional(),
  confirm_high_value: z.boolean().optional(),
});
// With zero fees and independent choices, the cheapest allowed substitution
// dominates every other replacement for a fixed subset of changed diners.
export function solve(members, budget, valid) {
  let best = null;
  for (let mask = 0; mask < 2 ** members.length; mask++) {
    let changes = 0,
      affected = 0,
      total = 0,
      choices = [];
    for (const [i, m] of members.entries()) {
      const swap = mask & (1 << i);
      let choice = (swap ? (m.locked ? [] : m.alternatives) : [m.item])
        .filter((x) => valid(m, x))
        .sort((a, b) => dish.get(a).price - dish.get(b).price)[0];
      if (!choice) break;
      total += dish.get(choice).price;
      choices.push(choice);
      if (choice !== m.item) {
        changes++;
        if (m.approved) affected++;
      }
    }
    if (choices.length !== members.length || total > budget) continue;
    if (
      !best ||
      affected < best.affected ||
      (affected === best.affected &&
        (changes < best.changes ||
          (changes === best.changes && total < best.total)))
    )
      best = { choices, changes, affected, total };
  }
  return best;
}
const profile = (m) => read("user:" + m.uid).p;
const valid = (m, x) => {
  let p = profile(m),
    d = dish.get(x);
  return (
    safe(d, p) &&
    d.price <= p.budget &&
    venues.get(d.restaurant_id).city === p.city
  );
};
const fingerprint = (m, x) =>
  JSON.stringify([x, dish.get(x)?.price, profile(m)]);
const approved = (m, x) =>
  m.approved === fingerprint(m, x) && m.until > Date.now();
export function group(uid, action, body) {
  let a = payload.parse(body);
  return atomic(() => {
    let me = { uid, alternatives: [] },
      code = action === "create" ? id() : a.code;
    let g =
      action === "create"
        ? {
            host: uid,
            rev: 0,
            orders: [],
            members: [me],
            venue: a.restaurant_id,
            budget: a.budget,
            expires: Date.now() + 3600000,
          }
        : read("group:" + code);
    check(g && g.expires > Date.now(), "Room expired or missing");
    let venue = venues.get(g.venue);
    check(
      venue?.is_open && venue.city === profile(me).city && g.budget,
      "Choose an open restaurant in your city and a group budget",
    );
    let member = g.members.find((m) => m.uid === uid),
      host = g.host === uid;
    const invalidate = () => {
      g.rev++;
      delete g.preview;
    };
    if (action === "join" && !member) {
      check(
        !g.orders.length && !g.proposal && g.members.length < 6,
        "Room locked or full",
      );
      g.members.push(me);
      member = me;
      invalidate();
    }
    check(member, "Join first");
    let mine = g.members.indexOf(member);
    const offered = (m, i) => g.proposal?.choices[i] ?? m.item;
    let receipt;
    if (!["create", "join", "view"].includes(action)) {
      check(
        !g.orders.length && g.rev === a.rev,
        "Stale revision. Refresh your room.",
      );
      if (action === "select") {
        check(!g.proposal, "Resolve the active proposal first");
        for (let x of [a.dish_id, ...a.alternatives])
          check(
            dish.get(x)?.restaurant_id === g.venue && valid(member, x),
            "Ineligible selection",
          );
        Object.assign(member, {
          item: a.dish_id,
          alternatives: a.alternatives.filter((x) => x !== a.dish_id),
          locked: false,
          approved: null,
        });
        invalidate();
      } else if (action === "repair") {
        check(
          host && a.budget && !g.proposal && g.members.every((m) => m.item),
          "Host needs all selections and a target",
        );
        const members = g.members.map((m) => ({
          ...m,
          approved: approved(m, m.item),
        }));
        const plan = solve(members, a.budget, valid);
        check(plan, "No feasible repair using permitted choices and locks");
        if (plan.changes === 0) g.budget = a.budget;
        else g.proposal = { ...plan, budget: a.budget };
        invalidate();
      } else if (action === "reject") {
        check(g.proposal, "No proposal");
        member.locked = true;
        delete g.proposal;
        invalidate();
      } else if (action === "approve") {
        let x = offered(member, mine);
        check(valid(member, x), "Choose a valid dish");
        let approval = {
          approved: fingerprint(member, x),
          until: Date.now() + 600000,
        };
        if (g.proposal) {
          Object.assign((g.proposal.responses ??= {}), { [mine]: approval });
          if (
            g.members.every((m, i) =>
              approved({ ...m, ...g.proposal.responses[i] }, offered(m, i)),
            )
          ) {
            g.members.forEach((m, i) =>
              Object.assign(m, g.proposal.responses[i], {
                item: offered(m, i),
              }),
            );
            g.budget = g.proposal.budget;
            delete g.proposal;
          }
        } else Object.assign(member, approval);
        invalidate();
      } else {
        check(
          host &&
            !g.proposal &&
            g.members.length >= 2 &&
            g.members.every((m) => valid(m, m.item) && approved(m, m.item)),
          "Host needs valid personal approvals",
        );
        const items = g.members.map((m) => dish.get(m.item));
        const quote = {
          items: items.map((d) => ({
            dish_id: d.id,
            name: d.name,
            quantity: 1,
            price: d.price,
          })),
          total: items.reduce((s, d) => s + d.price, 0),
          eta: Math.max(...items.map((d) => eta(d, profile(me)))),
        };
        check(quote.total <= g.budget, "Group total exceeds budget");
        if (action === "preview") preview(g, quote);
        else {
          check(action === "place", "Unknown action");
          receipt = place(g, a, quote);
          for (let m of g.members) {
            let u = read("user:" + m.uid);
            u.orders.unshift({ ...receipt, shared: true, host: m.uid === uid });
            save("user:" + m.uid, u);
          }
        }
      }
    }
    save("group:" + code, g);
    return {
      code,
      rev: g.rev,
      host,
      mine,
      restaurant: venue.name,
      venue: g.venue,
      budget: g.budget,
      proposal: g.proposal?.budget,
      preview:
        host &&
        g.preview?.expires > Date.now() &&
        g.members.every((m) => approved(m, m.item))
          ? g.preview
          : undefined,
      order: g.orders[0]?.order_id,
      members: g.members.map((m, i) => ({
        itemId: m.item,
        offerId: offered(m, i),
        item: dish.get(m.item)?.name,
        offer: dish.get(offered(m, i))?.name,
        price: dish.get(offered(m, i))?.price,
        locked: m.locked,
        approved: approved(
          { ...m, ...g.proposal?.responses?.[i] },
          offered(m, i),
        ),
      })),
    };
  });
}
