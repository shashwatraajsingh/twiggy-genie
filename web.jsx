import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./web.css";
const token = () => sessionStorage.getItem("token");
const headers = () => ({
  "Content-Type": "application/json",
  Authorization: "Bearer " + token(),
});
async function api(path, data) {
  let r = await fetch("/api/" + path, {
    headers: headers(),
    ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
  });
  const x = await r.json();
  if (!r.ok) throw Error(x.error || "Request failed");
  return x;
}
const tool = (name, args = {}) => api("tools/" + name, args);
function Brand() {
  return (
    <strong className="brand">
      <b>✳</b> Twiggy <i>Genie</i>
    </strong>
  );
}
function Access({ start }) {
  const [mode, set] = useState("Try demo"),
    [error, fail] = useState("");
  async function submit(e) {
    e.preventDefault();
    const x = Object.fromEntries(new FormData(e.target));
    x.allergens = new FormData(e.target).getAll("avoid");
    x.budget = Number(x.budget);
    try {
      let { token } = await api(
        { "Try demo": "eval/token", "Sign in": "login", "Sign up": "signup" }[
          mode
        ],
        x,
      );
      sessionStorage.setItem("token", token);
      await start();
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <main className="entry">
      <div>
        <Brand />
        <h1>
          One table.
          <br />
          <em>Every voice.</em>
        </h1>
        <p>
          Find food that fits your plans. Split a group order without making
          everyone choose twice.
        </p>
        <span className="tag">120 kitchens</span>{" "}
        <span className="tag">6 cities</span>{" "}
        <span className="tag">Simulated orders</span>
      </div>
      <form className="card" onSubmit={submit}>
        <nav>
          {["Try demo", "Sign in", "Sign up"].map((m) => (
            <button
              type="button"
              key={m}
              className={mode === m ? "active" : ""}
              onClick={() => {
                set(m);
                fail("");
              }}
            >
              {m}
            </button>
          ))}
        </nav>
        {mode !== "Try demo" && (
          <>
            <label>
              Email
              <input name="email" type="email" required />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                required
                minLength={10}
                placeholder="10+ characters"
              />
            </label>
          </>
        )}
        {mode !== "Sign in" && (
          <>
            <div className="row">
              <label>
                City
                <select name="city">
                  {[
                    "Hyderabad",
                    "Bengaluru",
                    "Mumbai",
                    "Delhi",
                    "Pune",
                    "Chennai",
                  ].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Budget · ₹
                <input
                  type="number"
                  defaultValue={500}
                  min={1}
                  required
                  name="budget"
                />
              </label>
            </div>
            <label>
              Delivery address
              <input defaultValue="City centre" required name="address" />
            </label>
            <label>
              Diet
              <select name="diet">
                {["veg", "jain", "eggetarian", "nonveg"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>Exclude allergens</label>
            <div className="tags">
              {[
                "peanut",
                "tree_nut",
                "soy",
                "shellfish",
                "gluten",
                "egg",
                "dairy",
              ].map((x) => (
                <label key={x}>
                  <input type="checkbox" name="avoid" value={x} />
                  {x.replace("_", " ")}
                </label>
              ))}
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary">
          {mode === "Sign in" ? "Sign in" : "Open Genie"} →
        </button>
        <small>
          Demo catalogue only. No real payments or deliveries. Delivery
          estimates use a city reference point.
        </small>
      </form>
    </main>
  );
}
function Room({ me, refresh }) {
  const [g, set] = useState(),
    [venues, list] = useState([]),
    [menu, fill] = useState([]),
    [venue, choose] = useState(""),
    [code, paste] = useState(location.hash.slice(1)),
    [budget, cap] = useState(700),
    [error, fail] = useState(""),
    [high, confirm] = useState(false);
  useEffect(() => {
    tool("search_restaurants", { budget: me.profile.budget })
      .then((x) => {
        list(x.restaurants);
        choose(x.restaurants[0]?.id);
      })
      .catch((e) => fail(e.message));
  }, []);
  const v = g?.venue || venue;
  useEffect(() => {
    if (v)
      tool("get_menu", { restaurant_id: v })
        .then((x) => fill(x.items.filter((i) => i.price <= me.profile.budget)))
        .catch((e) => fail(e.message));
  }, [v, me.profile.budget]);
  async function act(name, data = {}) {
    try {
      const x = await api("group/" + name, {
        code: g?.code || code || undefined,
        rev: g?.rev,
        ...data,
      });
      set((prev) => (prev && prev.rev > x.rev ? prev : x));
      if (name !== "view") {
        fail("");
        confirm(false);
        refresh();
      }
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    if (!g || g.order) return;
    let t = setInterval(() => act("view"), 3500);
    return () => clearInterval(t);
  }, [g?.rev, g?.code]);
  const mine = g?.members[g.mine];
  const second = !!g?.preview && high === g.preview.confirmation_id;
  return (
    <section className="card">
      <span className="eyebrow">Shared table · 2–6 diners</span>
      <h2>{g ? g.restaurant : "Start a group order"}</h2>
      {error && <p role="alert">{error}</p>}
      {!g ? (
        <>
          <label>
            Restaurant
            <select
              value={venue || ""}
              onChange={(e) => choose(e.target.value)}
            >
              {venues.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.cuisine}
                </option>
              ))}
            </select>
          </label>
          <label>
            Total budget · ₹
            <input
              type="number"
              value={budget}
              onChange={(e) => cap(+e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={!venue}
            onClick={() =>
              act("create", { code: undefined, restaurant_id: venue, budget })
            }
          >
            Create table
          </button>
          <hr />
          <label>
            Already invited?
            <input
              value={code}
              onChange={(e) => paste(e.target.value.split("#").pop())}
              placeholder="Paste invitation link"
            />
          </label>
          <button disabled={!code} onClick={() => act("join")}>
            Join table
          </button>
        </>
      ) : (
        <>
          {g.order ? (
            <p>Group order placed. Check your orders for updates.</p>
          ) : (
            <>
              <label>
                Invitation · open in another browser with the same city
                <input
                  readOnly
                  value={location.origin + "/#" + g.code}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <button
                onClick={() =>
                  navigator.clipboard
                    .writeText(location.origin + "/#" + g.code)
                    .catch(() => fail("Select and copy your link manually."))
                }
              >
                Copy invite
              </button>
              <p>
                ₹{g.members.reduce((n, m) => n + (m.price || 0), 0)} of ₹
                {g.proposal ?? g.budget}{" "}
                {g.proposal ? "· proposed revision" : "· current cart"}
              </p>
              {g.members.map((m, i) => (
                <div key={i} className="line">
                  <div>
                    <strong>{i === g.mine ? "You" : "Guest " + (i + 1)}</strong>
                    <small>
                      {m.item || "Choosing…"}{" "}
                      {m.offerId !== m.itemId ? "→ " + m.offer : ""}{" "}
                      {m.locked ? " · locked" : ""}
                    </small>
                  </div>
                  <span>
                    {m.price ? "₹" + m.price : ""}{" "}
                    {m.approved ? "✓" : " · pending"}
                  </span>
                </div>
              ))}
              {!g.proposal && (
                <form
                  key={(mine.itemId || "new") + menu.length}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.target);
                    act("select", {
                      dish_id: f.get("dish"),
                      alternatives: f.getAll("alts"),
                    });
                  }}
                >
                  <label>
                    My dish
                    <select name="dish" defaultValue={mine.itemId}>
                      {menu.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} · ₹{d.price} · {d.id}
                        </option>
                      ))}
                    </select>
                  </label>
                  <details>
                    <summary>Allow specific replacements</summary>
                    {menu.map((d) => (
                      <label key={d.id}>
                        <input type="checkbox" name="alts" value={d.id} />
                        {d.name} · ₹{d.price}
                      </label>
                    ))}
                  </details>
                  <button disabled={!menu.length}>Save my choice</button>
                </form>
              )}
              {mine.offer && !mine.approved && (
                <button className="primary" onClick={() => act("approve")}>
                  Approve {mine.offer} ({mine.offerId}) · ₹{mine.price}
                </button>
              )}
              {g.proposal && (
                <button onClick={() => act("reject")}>
                  Reject and lock my original
                </button>
              )}
              {g.host && !g.proposal && (
                <>
                  <hr />
                  <label>
                    New group budget · ₹
                    <input
                      type="number"
                      value={budget}
                      onChange={(e) => cap(+e.target.value)}
                    />
                  </label>
                  <button onClick={() => act("repair", { budget })}>
                    Propose fewest changes
                  </button>
                  {!g.preview ? (
                    <button onClick={() => act("preview")}>
                      Review checkout
                    </button>
                  ) : (
                    <button
                      className="primary"
                      onClick={() =>
                        g.preview.total > 2000 && !second
                          ? confirm(g.preview.confirmation_id)
                          : act("place", {
                              confirmation_id: g.preview.confirmation_id,
                              confirm_high_value: second,
                            })
                      }
                    >
                      {second ? "Confirm again" : "Place group order"} · ₹
                      {g.preview.total}
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
function Replay({ snapshot }) {
  const [budget, edit] = useState(snapshot.budget),
    [out, show] = useState(null);
  return (
    <details>
      <summary>Replay this search · {snapshot.count} matches</summary>
      <small>
        Original ₹{snapshot.budget}. Change only the simulated cap. Your cart
        and approvals stay unchanged.
      </small>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            show(await api("replay", { key: snapshot.key, budget }));
          } catch (e) {
            show({ error: e.message });
          }
        }}
      >
        <input
          aria-label="Simulated budget"
          type="number"
          min="1"
          max="100000"
          value={budget}
          onChange={(e) => {
            edit(+e.target.value);
            show(null);
          }}
        />
        <button>Compare</button>
      </form>
      {out && (
        <p>
          {out.error ||
            snapshot.count +
              " → " +
              out.count +
              " choices" +
              (out.dish ? " · " + out.dish + " · ₹" + out.total : "")}
        </p>
      )}
    </details>
  );
}

function App() {
  const [me, set] = useState(),
    [tab, select] = useState(location.hash ? "Table" : "Genie"),
    [messages, history] = useState([]),
    [busy, wait] = useState(false),
    [err, fail] = useState(""),
    [options, results] = useState([]);
  async function refresh() {
    try {
      set(await api("me"));
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    if (token()) refresh();
  }, []);
  useEffect(() => {
    if (!me) return;
    let t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [!!me]);
  async function doTool(name, args) {
    try {
      fail("");
      const x = await tool(name, args);
      if (name === "search_restaurants") results(x.results);
      await refresh();
    } catch (e) {
      fail(e.message);
    }
  }
  async function send(text) {
    if (!text.trim() || busy) return;
    select("Genie");
    wait(true);
    fail("");
    let msg = { text, tools: [], reply: "" },
      list = [...messages, msg];
    history(list);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ text }),
      });
      if (!response.ok) throw Error("Chat unavailable. Please retry.");
      let tail = "";
      for await (const data of response.body.pipeThrough(
        new TextDecoderStream(),
      )) {
        let lines = (tail + data).split("\n");
        tail = lines.pop();
        for (const l of lines) {
          const e = JSON.parse(l);
          if (e.snapshot) msg.snapshot = e.snapshot;
          if (e.tool) msg.tools.push(e.tool);
          msg.reply += e.chunk || e.error || e.warning || "";
          if (e.conflict) msg.conflict = e.conflict;
        }
        history([...list]);
      }
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
      refresh();
    }
  }
  if (!me) return <Access start={refresh} />;
  return (
    <>
      <header>
        <Brand />
        <nav>
          {["Genie", "Menu", "Table"].map((n) => (
            <button
              key={n}
              className={tab === n ? "active" : ""}
              onClick={() => {
                select(n);
                if (n === "Menu") doTool("search_restaurants", {});
              }}
            >
              {n}
            </button>
          ))}
        </nav>
        <button
          onClick={() => {
            sessionStorage.clear();
            location.reload();
          }}
        >
          Sign out
        </button>
      </header>
      <main>
        <div>
          {err && <p role="alert">{err}</p>}
          <div hidden={tab !== "Table"}>
            <Room me={me} refresh={refresh} />
          </div>
          {tab === "Menu" && (
            <section className="card">
              <h2>Find a dish</h2>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  doTool("search_restaurants", { query: e.target.q.value });
                }}
              >
                <input name="q" placeholder="Dish or cuisine" />
                <button>Search</button>
              </form>
              {!options.length && <p>No eligible dishes found.</p>}
              {options.map((o) => (
                <div className="line" key={o.id}>
                  <div>
                    {o.name}
                    <small>
                      {o.restaurant} · {o.eta} min · spice {o.spice_level}
                    </small>
                  </div>
                  <button
                    onClick={() => doTool("add_to_cart", { dish_id: o.id })}
                  >
                    + ₹{o.price}
                  </button>
                </div>
              ))}
            </section>
          )}
          {tab === "Genie" && (
            <section className="card chat">
              <span className="eyebrow">
                ✳ &nbsp; {me.profile.city} · {me.profile.diet}
              </span>
              <h2>What's for lunch?</h2>
              <div className="tags">
                {[
                  "Spicy under ₹300",
                  "Find biryani",
                  "Make it two",
                  "Less spicy",
                ].map((x) => (
                  <button key={x} onClick={() => send(x)}>
                    {x}
                  </button>
                ))}
              </div>
              {!messages.length && (
                <div className="welcome">
                  <b>✳</b>
                  <p>
                    Tell me a craving, a budget or a time limit.
                    <br />
                    I’ll check your menu before you decide.
                  </p>
                </div>
              )}
              {messages.map((m, i) => (
                <article key={i}>
                  <div className="bubble">{m.text}</div>
                  <small>{m.tools.join(" → ")}</small>
                  {m.conflict && (
                    <strong>
                      Conflict · {[m.conflict].flat().join(" + ")}
                    </strong>
                  )}
                  <p>{m.reply || "Checking…"}</p>
                  {m.snapshot && <Replay snapshot={m.snapshot} />}
                </article>
              ))}
              <form
                className="row compose"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(e.target.q.value);
                  e.target.reset();
                }}
              >
                <input
                  name="q"
                  autoComplete="off"
                  aria-label="Order request"
                  placeholder="Ask Genie…"
                  maxLength={600}
                />
                <button disabled={busy}>Send ↑</button>
              </form>
            </section>
          )}
        </div>
        <aside>
          <section className="card">
            <span className="eyebrow">Personal cart</span>
            <h2>
              ₹{me.cart.total} <small> / ₹{me.profile.budget}</small>
            </h2>
            {me.cart.items.map((l) => (
              <div className="line" key={l.dish_id}>
                <div>
                  {l.name}
                  <small>
                    {l.quantity} × ₹{l.price}
                  </small>
                </div>
                <button
                  onClick={() =>
                    doTool("update_cart", {
                      dish_id: l.dish_id,
                      quantity: l.quantity - 1,
                    })
                  }
                >
                  −
                </button>
              </div>
            ))}
            {me.cart.total ? (
              <>
                <p>
                  ~{me.cart.eta} min · {me.profile.address}
                </p>
                <button className="primary" onClick={() => send("preview")}>
                  Review order →
                </button>
                <button onClick={() => send("clear cart")}>Clear</button>
              </>
            ) : (
              <p>Your selections will appear here.</p>
            )}
            <small>
              {me.profile.allergens.length
                ? "Excluding " + me.profile.allergens.join(", ")
                : "No exclusions selected"}
              . Menu labels cannot guarantee absence of cross-contact.
            </small>
          </section>
          <section className="card">
            <span className="eyebrow">Orders · simulated</span>
            {!me.orders.length && <p>No orders yet.</p>}
            {me.orders.slice(0, 4).map((o) => (
              <div key={o.order_id}>
                <p>
                  ₹{o.total} · {o.status.replaceAll("_", " ")}
                </p>
                {!o.shared && ["PLACED", "ACCEPTED"].includes(o.status) && (
                  <button
                    onClick={() =>
                      doTool("cancel_order", { order_id: o.order_id })
                    }
                  >
                    Cancel order
                  </button>
                )}
              </div>
            ))}
          </section>
        </aside>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
