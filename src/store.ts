import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { check, restaurants, cities } from "./catalog.ts";
const derive = promisify(scrypt);
const db = new DatabaseSync(process.env.DB_PATH || "twiggy.sqlite");
db.exec(
  "PRAGMA busy_timeout=5000; PRAGMA journal_mode=" +
    (process.env.SQLITE_JOURNAL === "DELETE" ? "DELETE" : "WAL") +
    "; CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL)",
);
export const id = () => randomBytes(24).toString("hex");
export const read = (k: string) =>
  JSON.parse(db.prepare("SELECT v FROM kv WHERE k=?").get(k)?.v ?? "null");
export function save(k: string, v: unknown) {
  db.prepare("INSERT OR REPLACE INTO kv VALUES (?,?)").run(
    k,
    JSON.stringify(v),
  );
}
export function atomic(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const v = fn();
    check(!(v instanceof Promise), "Expected synchronous transaction");
    db.exec("COMMIT");
    return v;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const digest = (t: string) => createHash("sha256").update(t).digest("hex");
export const identity = (token: string) => {
  const entry = read("session:" + digest(token));
  return entry?.expires > Date.now() ? entry.uid : null;
};
export const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const allergens = z
  .array(
    z.enum([
      "gluten",
      "tree_nut",
      "peanut",
      "soy",
      "dairy",
      "egg",
      "shellfish",
    ]),
  )
  .default([]);
const schema = z.object({
  city: z.enum(cities),
  address: z.string().trim().max(180).default("City centre"),
  budget: z.number().int().positive().max(100000).default(500),
  diet,
  allergens,
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export function profile(input) {
  const p = schema.parse(input),
    city = restaurants.filter((r) => r.city === p.city);
  for (const k of ["lat", "lng"])
    p[k] ??= city.reduce((x, r) => x + r[k], 0) / city.length;
  return p;
}
export async function authenticate(mode: string, input) {
  const token = id(),
    uid = id();
  let login, hash, salt, account;
  if (mode !== "eval") {
    const c = z
      .object({
        email: z.email().max(150),
        password: z.string().min(10).max(128),
      })
      .parse(input);
    login = "account:" + c.email.toLowerCase();
    account = read(login);
    salt = account?.salt || id();
    hash = (await derive(c.password, salt, 64)).toString("hex");
  }
  return atomic(() => {
    let user = uid;
    if (mode === "login") {
      check(
        account &&
          timingSafeEqual(Buffer.from(hash), Buffer.from(account.hash)),
        "Login failed",
      );
      user = account.uid;
    } else {
      if (login) {
        check(!read(login), "Account already exists");
        save(login, { uid, salt, hash });
      }
      save("user:" + uid, { p: profile(input), cart: [], orders: [], rev: 0 });
    }
    save("session:" + digest(token), {
      uid: user,
      expires: Date.now() + 86400000,
    });
    return { token };
  });
}
