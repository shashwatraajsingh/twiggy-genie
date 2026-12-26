import { id, read, save } from "./store.ts";
import { search, check } from "./catalog.ts";
import { z } from "zod";
// Only the last ten decision inputs per account. No session, address text,
// checkout ID, or mutable reference to a live cart enters a snapshot.
export function capture(uid, q, result) {
  const { address, ...profile } = read("user:" + uid).p;
  const key = "history:" + uid;
  const entry = { key: id(), q, profile, count: result.count };
  save(key, [entry, ...(read(key) || [])].slice(0, 10));
  return {
    key: entry.key,
    budget: Math.min(q.budget ?? Infinity, profile.budget),
    count: entry.count,
  };
}
export function replay(uid, input) {
  const { key, budget } = z
    .object({
      key: z.string().length(48),
      budget: z.number().int().positive().max(100000),
    })
    .parse(input);
  const entry = (read("history:" + uid) || []).find((x) => x.key === key);
  check(entry, "Search expired or unavailable");
  const results = search(
    { ...entry.profile, budget },
    { ...entry.q, budget },
  ).results;
  return {
    count: results.length,
    dish: results[0]?.name,
    total: results[0]?.price * (entry.q.quantity || 1) || null,
  };
}
