# Twiggy Genie

A food-ordering demo for the India AI Open, AI Engineer track. Genie uses a Streamable HTTP MCP server to find eligible dishes and prepare a cart. Friends can share a table, nominate substitutions and approve their own revised meals.

## Run locally

Use Node 24 and npm. Use synthetic profiles only. All orders, prices and delivery statuses are simulations.

```sh
npm ci
npm run build
npm test
npm start
```

Open http://localhost:3000 and choose **Try demo**. This creates a fresh test account without shared credentials. For sign-in testing select **Sign up** with an unused synthetic email and a password of at least ten characters, then sign out and sign in. The build downloads the original v1 dataset and checks its SHA-256. For offline seeding after dependency installation, run `node seed.ts /path/to/twiggy_genie_v1.zip` and `npx vite build`.

Use environment variables from .env.example. Set both OPENROUTER_API_KEY and OPENROUTER_MODEL on the server to enable optional model-assisted tool argument extraction. This sends chat text to the provider. Without a key, the planner uses local rules and limited English/Hinglish vocabulary. A failed model call emits a warning and falls back. No model can issue checkout directly.

### Troubleshoot model-assisted extraction

- Configure both `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` in the server environment (not the browser or frontend). Use the exact model identifier from OpenRouter and a key with access to that model. Restart the service after changing either variable.
- A successful chat response alone does not establish that OpenRouter was used: the local planner can answer after a provider failure. Check the warning emitted by the service when testing a model change, and check the provider's activity dashboard for a matching request. If the provider rejects the request, verify model availability, key permissions and account limits before retrying.
- Keep the key out of Git, screenshots, logs and frontend environment variables. On Azure, configure it through App Service environment settings.

Run one instance with a writable persistent DB_PATH. The container expects a node-writable volume under /state. Health endpoint is /health.

## Test with an external MCP client

```sh
curl -X POST http://localhost:3000/api/eval/token -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Set the transport to Streamable HTTP, URL to http://localhost:3000/mcp and header to `Authorization: Bearer <token>`. Every request needs this header. Tokens expire in 24 hours. Replace localhost with your deployment origin. For example in MCP Inspector use these calls in sequence.

| Tool | Example arguments |
|---|---|
| search_restaurants | {"query":"dosa","max_price":500} |
| get_menu | {"restaurant_id":"R001"} |
| add_to_cart | {"dish_id":"D0001","quantity":1} |
| view_cart | {} |
| preview_order | {} |
| place_order | {"confirmation_id":"ID from preview after user approval"} |
| track_order | {"order_id":"ID from placement"} |
| cancel_order | {"order_id":"ID from placement"} |

Additional tools are update_cart, clear_cart and restrict_cart. Ask before placing an order. For totals above ₹2,000 obtain a second acknowledgement and pass confirm_high_value=true. A modified, expired or consumed preview cannot place another order. The server cannot independently verify the human interaction in an external client.

## Try the difficult cases

- Choose Mumbai, Jain, exclude peanut and set ₹200. Ask for spicy food. The chat shows the conflicting filters when no dish qualifies. The API also returns candidate witnesses. A suggestion never changes the cart by itself.
- Open two separate browser sessions in Hyderabad, veg, ₹500. Select Royal Corner 4 as host and create a ₹700 table. Invite the second session. Choose D0076 and D0080, each ₹343, allowing D0087 and D0093 respectively. Save and approve both. Propose ₹600. Only one diner needs to switch. Reject to lock that choice and try again. The host must review the final bill and confirm checkout.
- Ask for a dosa in Bengaluru with a ₹1,000 allowance, then say “make it two” and “haan”. Try another “yes” after checkout. It cannot create a duplicate.

## Evaluation

Run `npm run eval` to regenerate [report.json](report.json). The harness exercises all 40 supplied first messages through local HTTP, the planner and MCP, with a fresh account per case. It checks corresponding order state, tool events, reply signals and actual basket eligibility. It does not generate follow-up consent or grade every semantic nuance. Several fixture texts repeat. Separate tests exercise real checkout, group edits and state transitions.

| Recorded local rules run | Measurement |
|---|---|
| First-turn checks passed | 34/40 (85%) |
| Detected constraint violations | 0 |
| Mean tools per case | 3.275 |
| Mean chat latency including local text streaming | 156.4 ms |
| External model cost | USD 0, no provider calls |

Failures 5, 15, 20, 29, 34 and 36 returned no exact match. The harness penalizes missing requested previews even when the catalogue or budget prevents a match. Case 5 never reached high-value checkout, so the second acknowledgement is tested separately. These are development measurements, not a hosted LLM benchmark or an organizer score.

## Status and AI usage log

- M1–M3 implemented locally with bearer sessions, SQLite, catalogue-based ETA and simulated order tracking. The SDK client integration test exercises all eight tools.
- M4–M5 include streaming chat, visible tool calls, quantity edits, substitutions, exact yes handling and server validation. Model-assisted extraction requires configuration. The local parser has limited language coverage. Chat restrictions only tighten the profile for that account. Use a fresh demo to reset.
- M6 is the first-turn harness above. Group ordering supports two to six people and one item each, no fees. Tracking uses polling. Replay any of your last ten chat searches at a different simulated budget. Only the deterministic search is rerun. No voice, weather or preference memory.
- OpenAI Codex assisted design, coding, fixtures, test execution, debugging and documentation. Axiom was used for planning and catalogue verification. Catalogue data belongs to the organizer. This project uses the supplied static open flags, no real restaurant inventory or cross-contact information.

See [architecture and trade-offs](ARCHITECTURE.md).

For a two-browser checkout smoke test, start the service and run `CHROME_PATH=/path/to/chrome node e2e/table.cjs`. Set BASE_URL to the target origin if it is not the local default. This creates two synthetic demo identities and a simulated group order.

### Azure App Service

The prebuilt Twiggy-Genie-Azure.zip contains the Node 24 runtime dependencies, frontend, organizer catalogue and deploy/azure.sh. Upload to Azure Cloud Shell (Bash), review the script and run it from the ZIP folder. It checks for an existing Linux plan with one worker, asks before creating a new Web App, and verifies a chat preview. It does not provision a plan or database. Check available capacity before confirming. Keep the generated site name for future ZIP deployments.

Use a single instance and DB_PATH=/home/twiggy.sqlite with SQLITE_JOURNAL=DELETE on Azure. This avoids relying on SQLite WAL shared memory across a network mount. SQLite on shared storage is intended for this low-traffic demonstration only. Use a managed database before scaling. Set the model variables separately in App Service environment settings, outside version control.
