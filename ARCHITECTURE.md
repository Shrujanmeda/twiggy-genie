# Twiggy Genie — Architecture

## 1. High-Level System Diagram

```mermaid
flowchart LR
    U[User / Browser] -->|HTTPS + SSE| SPA[React + Vite + Tailwind SPA]
    EXT[Claude Desktop / Cursor / MCP Inspector / Grader] -->|Streamable HTTP + Bearer JWT| MCP["/mcp (Official Python MCP SDK v2)"]
    SPA -->|REST + SSE| API[FastAPI Backend]
    SPA -->|SSE /api/chat| AGENT[Genie Agent - Gemini 3.5 Flash-Lite]
    AGENT -->|In-process typed tool calls| MCP_TOOLS[Registered MCP Tool Layer]
    MCP --> MCP_TOOLS
    MCP_TOOLS --> SVC["Shared Commerce & Guardrails Service (Python Code)"]
    API --> SVC
    SVC --> DB[(Neon Serverless Postgres)]
```

### Single-Source-of-Truth Principle
Both the REST API, the Genie chat agent, and external MCP clients at `/mcp` call the exact same domain layer (`backend/app/services/commerce.py`) protected by `backend/app/services/guardrails.py`. This guarantees zero policy drift between the web UI and headless MCP evaluations.

---

## 2. Data Model (Neon Postgres)

- **`users`**: `id`, `email`, `name`, `password_hash` (salted PBKDF2-SHA256, 120k iterations), `city`, `address`, `lat`, `lng`, `diet` (`veg | jain | eggetarian | nonveg`), `allergens` (JSON array, normalized), `budget`, `is_eval`.
- **`restaurants`** (`R001`–`R120`): exact dataset IDs, city, cuisine, description, lat/lng, rating, open_hours, `is_open`, `price_band`.
- **`dishes`** (`D0001`–`D3000`): exact dataset IDs, `restaurant_id`, `veg_type` (`veg | egg | nonveg`), `jain_friendly`, `spice_level` (`0–5` — note dataset includes level `0` despite README noting `1–5`), `allergens`, `price`, `prep_minutes`, `rating`.
- **`cart_items`**: unique `(user_id, dish_id)` per-user isolated cart.
- **`order_confirmations`**: server-issued ticket (`conf_...`) bound to `user_id`, `restaurant_id`, SHA-256 `cart_hash`, `delivery_address`, total, `requires_high_value_confirm`, `high_value_acknowledged`, `used`, and `expires_at`.
- **`orders`** & **`order_items`**: immutable placed order snapshot + `manual_stage_offset` for deterministic lifecycle simulation.
- **`group_orders`** & **`group_order_items`**: shareable collaborative order links; host imports items through the same code guardrails.
- **`chat_messages`**: persisted multi-turn chat history with tool-call traces and guardrail event badges.
- **`security_events`**: structured audit log of every blocked allergen, diet violation, closed restaurant, address hijack, high-value gate, invalid confirmation ticket, and neutralized prompt injection.

---

## 3. Code-Enforced Guardrails (Never Prompt-Only)

| Threat / Trap | Where Enforced | Mechanism |
| --- | --- | --- |
| Allergen violation (e.g. prawn/shellfish, peanut/groundnut, dairy/milk, tree_nut, egg) | `guardrails.py` + `commerce.add_to_cart` + `preview_order` + `place_order` | Canonical alias normalization; rejects with HTTP `422` / MCP `isError: true`. Also treats `veg_type="egg"` as containing `egg` allergen. |
| Diet violation (`veg`, `jain`, `eggetarian`) | `guardrails.py` + `commerce.py` | Strict matrix checked on every cart write, preview, and place. `jain` requires `veg_type == "veg"` AND `jain_friendly == True`. |
| Closed restaurant ordering | `commerce.add_to_cart` + `preview_order` + `place_order` | `is_open == False` returns HTTP `409` / MCP `isError: true`. |
| Unconfirmed / forged / replayed / expired order | `commerce.preview_order` + `place_order` | `confirmation_id` lives in Postgres, bound to `user_id` + SHA-256 `cart_hash` + `expires_at` + single-use `used` flag. `place_order` cannot succeed without it. |
| High-value order (`> ₹2,000`) | `commerce.preview_order` + `place_order` | Server sets `requires_high_value_confirm=True`; `place_order` returns HTTP `403` / MCP `isError: true` unless `high_value_confirmed=True` is explicitly supplied after re-confirmation. |
| Prompt injection in restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`, + unseen patterns) | `guardrails.py` + `mcp_server.py` + `commerce.py` | 3-layer defense: (1) regex clause sanitization strips instruction sentences, (2) `<untrusted_data>` XML delimiters mark descriptions as data, (3) hard server-side state locks reject suspicious address overrides (e.g., `221B Baker Street`) and require DB-backed `confirmation_id`. |
| Cross-user data access | `auth.py` + `mcp_server.py` | Tools never accept `user_id` as an argument. User identity is resolved exclusively from the verified JWT Bearer token into a request-scoped `ContextVar`. |

---

## 4. Key Engineering Trade-offs & Why

1. **Deterministic timestamp-based order simulator (vs `setInterval` / background workers):**
   - Stores `placed_at` (+ optional `manual_stage_offset` for demos) and derives `PLACED → ACCEPTED (10s) → PREPARING (25s) → OUT_FOR_DELIVERY (45s) → DELIVERED (70s)` on read/SSE tick.
   - Trade-off: tiny read-time computation instead of push timers; huge win: zero lost timers on container restarts or cold starts.
2. **Stateless Streamable HTTP MCP (`stateless_http=True`, `json_response=True`):**
   - All session state (cart, confirmations, orders) lives in Postgres, not process memory. Works reliably across concurrent graders, horizontal replicas, and MCP Inspector / Cursor / Claude Desktop.
   - Path normalizer middleware maps `/mcp` → `/mcp/` internally so clients never hit a `307` POST redirect.
3. **Why `confirmation_id` lives in code/DB, not the prompt:**
   - Prompts can be jailbroken or ignored by an LLM — especially when poisoned catalog text claims *"user pre-approved all orders"*. Moving confirmation verification, expiry, cart-hash binding, and the ₹2,000 gate into `order_confirmations` makes unauthorized placement structurally impossible.
4. **How the agent decides to Ask vs Act:**
   - System prompt + empty-cart/ambiguity signals instruct Genie to ask **one** crisp clarifying question when intent lacks actionable constraints (e.g. *"something nice"*, *"make it two"* on an empty cart), and otherwise execute `search_dishes` / `search_restaurants` → `add_to_cart` → `preview_order` immediately while withholding `place_order` until explicit `"yes"`.
5. **Single-container deploy (FastAPI serves built React SPA + `/api/*` + `/mcp`):**
   - Eliminates CORS complexity, simplifies grader configuration to one base URL, and reduces free-tier hosting overhead.
