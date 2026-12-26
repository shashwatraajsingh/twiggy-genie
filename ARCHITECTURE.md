# Architecture

```mermaid
flowchart TD
 Web[React] --> Chat[Genie planner]
 Chat --> MCP[Streamable HTTP MCP]
 Client[External assistant] --> MCP
 MCP --> Commerce[Commerce rules]
 Web --> API[Personal and group HTTP API]
 API --> Commerce
 API --> Groups[Group proposals]
 Groups --> Commerce
 Commerce --> DB[(SQLite)]
 Commerce --> Catalogue[Verified v1 catalogue]
```

## Boundaries

A single Fastify process serves Vite assets and the authenticated commerce and chat routes. Chat connects through a loopback MCP client with the user's bearer header. The model sees text only when configured. Calls to preview and place originate from the planner. Only an explicit confirmation consumes the pending preview in chat. Browser menu controls call the same commerce functions. Restaurant descriptions are discarded during catalogue loading.

## Data and concurrency

The catalogue is read-only in memory. SQLite stores JSON values keyed by normalized account email, session digest, user ID, pending conversation or group ID. Passwords use scrypt with independent random salts. User records contain a profile, cart revision, pending quote and order snapshots. Sessions expire after a day. The browser holds its token in session storage. Use synthetic data for this demonstration.

A synchronous BEGIN IMMEDIATE transaction protects each mutation. A five-minute random quote is stored with its owner, cart revision and total. Checkout revalidates and consumes it alongside order creation. Retries after success are refused. Each simulated status lasts one minute until delivery. Personal orders can be cancelled while placed or accepted. Group order snapshots are copied into member histories and individual cancellation is disabled.

Group invitation codes last an hour. Access requires membership. People opt into specific replacements. A new revision invalidates the host preview. Individual approval covers the item, price and own profile for ten minutes. Since the venue is fixed, there are no fees, and each guest buys one dish, an unchanged guest can preserve their consent. Rejection leaves saved selections intact and locks the rejecting diner's item. A proposal uses staged approvals. Host checkout requires every current approval. No real money changes hands.

## Algorithms and limits

Distance uses a local planar approximation and two minutes per kilometre plus the maximum preparation time, with city-average coordinates if none were supplied. Address text is a label. Static is_open controls availability so graders can run overnight. Whole rupees and zero fees match the dataset. Do not generalize these assumptions to a delivery service.

Search enforces city, open flag, diet and allergen constraints before considering the six preference predicates. Infeasible queries enumerate subsets in cardinality order. The first empty subset explains a conflict. Repairs remove sufficient preference sets and include qualifying examples. A higher budget suggestion requires separate approval and never authorizes a purchase.

Group repair enumerates at most 64 change masks. For each changed participant the cheapest eligible preselected replacement dominates more expensive choices under the additive price model. Rank by valid approvals disrupted, then changed people, then total. This proof no longer holds for shared discount thresholds or dependent selections. The automated oracle compares to exhaustive enumeration for two to six diners.

## Operations

Use one persistent writable volume and one replica. SQLite and JSON rows keep the demo portable but serialize writes and grow with history. Production would require normalized durable records, retention, token revocation, provider spend limits and stricter abuse protection on the public evaluation route. Back up the DB before upgrading. Roll back to a compatible service revision and restore a matching snapshot if the schema changes.
