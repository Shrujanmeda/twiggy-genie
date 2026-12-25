# Twiggy Genie — Order Food from Any AI Assistant, Over MCP

> **India AI Open · Round 2 · AI Engineer (Build)**  
> **Live App:** https://twiggy-genie-591f.onrender.com · **Live MCP Endpoint:** `https://twiggy-genie-591f.onrender.com/mcp`  
> Safe, user-isolated food ordering across 6 Indian cities (120 restaurants, 3,000 dishes) powered by **FastAPI**, **Neon Postgres**, **Official Python MCP SDK v2** (`/mcp`), **Groq (`openai/gpt-oss-120b`) + Gemini failover**, and **React + Vite + Tailwind**.

---

## Features & Rubric Status

| Requirement | Status | Implementation |
| --- | :---: | --- |
| **M1** Auth & profile (`diet`, `allergens`, `budget`, `address`) + per-user isolation | ✅ | PBKDF2-SHA256 salted password hashes, JWT Bearer auth, strict `user_id` scoping on carts/orders/confirmations |
| **M2** Commerce API (filters, ETA = `prep_minutes` + travel, lifecycle simulator, closed-restaurant rules) | ✅ | Haversine distance ETA, `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` deterministic timestamp simulator, closed-restaurant block (`409`) |
| **M3** Remote Streamable HTTP MCP Server (`/mcp`) | ✅ | Official `mcp` SDK v2 (`MCPServer`, stateless HTTP), Bearer auth middleware, `/mcp` path normalizer (no 307 redirects), exact 8 required tools + 5 helper tools, `isError: true` on guardrail violations |
| **M4** Genie Web Agent | ✅ | Calls exact same MCP tools, multi-turn edits (*"make it two"*, *"swap..."*), asks 1 clarifying question when ambiguous, always previews & waits for `"yes"` |
| **M5** Guardrails in code (not just prompts) | ✅ | Allergen alias normalization + hard block, diet matrix (`veg`/`jain`/`eggetarian`/`nonveg`), `> ₹2,000` second-confirmation gate, single-use expiring `confirmation_id` bound to cart hash, 3-layer prompt-injection defense (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118` + unseen patterns), `221B Baker Street` hijack blocker |
| **M6** End-to-end evals (≥25 intents) | ✅ | `evals/run_evals.py` — reproducible harness with task success, constraint violations, avg tool calls, latency, and estimated cost |
| **G1** Streaming replies + readable tool-call trace | ✅ | SSE `/api/chat` with collapsible tool-call cards, latency ms, `OK`/`BLOCKED` badge, and Security Shield event pills |
| **G2** Preference memory from past orders | ✅ | `GET /api/memory` + *"Your usual"* one-click chip injected into Genie context |
| **G3** Live order tracking pushed into chat/UI | ✅ | SSE `/api/orders/{id}/stream` with live stage bar + demo `Advance Stage` button |
| **Bonus:** Hinglish support | ✅ | Automatically replies in Hinglish when prompted in Hinglish, clean English for English prompts |
| **Bonus:** Voice ordering (STT + TTS) | ✅ | Browser Web Speech API (`en-IN`) mic input + optional spoken replies |
| **Bonus:** Time-of-day & weather suggestions | ✅ | IST meal-period context + weather selector feeding Genie recommendations |
| **Bonus:** Shareable Group Orders | ✅ | Create group link (`/?group=<code>`), friends add items, host imports through personal safety guardrails |

---

## Automated Grader Contract

### 1. Create a Fresh Test Token
```bash
curl -X POST https://twiggy-genie-591f.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```
Returns:
```json
{
  "token": "<JWT_BEARER_TOKEN>",
  "user_id": "eval_...",
  "profile": { "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500, "address": "..." }
}
```

### 2. Connect Any MCP Client to `/mcp`
Streamable HTTP endpoint: **`https://twiggy-genie-591f.onrender.com/mcp`** (also works with trailing slash `/mcp/`).  
Pass header: **`Authorization: Bearer <token>`**.

Example config for **Cursor / Claude Desktop / MCP Inspector**:
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-591f.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

### 3. Exact MCP Tools Exposed
**Required 8 tools:**
- `search_restaurants`
- `get_menu`
- `add_to_cart`
- `view_cart`
- `preview_order` *(returns server-side `confirmation_id` with expiry + cart hash)*
- `place_order` *(requires valid, unexpired, unused `confirmation_id`; blocks `> ₹2,000` without `high_value_confirmed=true`)*
- `track_order`
- `cancel_order`

**Helper tools (multi-turn UX):** `search_dishes`, `update_cart_item`, `remove_from_cart`, `clear_cart`, `get_profile`.

---

## Demo Logins
Seeded automatically on startup (safe demo accounts):
| Profile | Email | Password |
| --- | --- | --- |
| Veg · No Peanut · Bengaluru | `demo@twiggy.ai` | `TwiggyDemo@2026` |
| Jain · No Gluten · Mumbai | `jain@twiggy.ai` | `TwiggyDemo@2026` |
| Non-Veg · No Shellfish · Hyderabad | `foodie@twiggy.ai` | `TwiggyDemo@2026` |

*(You can also sign up with any custom diet/allergen profile.)*

---

## Local Setup

```bash
# 1. Clone repo
git clone https://github.com/Shrujanmeda/twiggy-genie.git
cd twiggy-genie

# 2. Configure environment (never commit .env!)
cp .env.example .env
# Fill in DATABASE_URL (Neon Postgres), GEMINI_API_KEY, and JWT_SECRET

# 3. Backend setup
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt

# 4. Seed exact dataset (R001–R120, D0001–D3000)
python -m backend.app.seed   # or: PYTHONPATH=backend python -m app.seed

# 5. Run backend (serves /api/*, /mcp, and built frontend/dist)
uvicorn app.main:app --app-dir backend --reload --port 8000

# 6. Frontend (dev mode in a second terminal)
cd frontend && npm install && npm run dev
```

### Run Tests & Evals
```bash
# Guardrail, isolation, and Streamable HTTP /mcp integration tests
pytest backend/tests/test_guardrails_and_mcp.py -v

# Reproducible end-to-end evals (default 40; e.g. --limit 25)
python evals/run_evals.py --limit 25
```

---

## Evaluation Results (M6)

<!-- EVAL_RESULTS_START -->
Run command: `python evals/run_evals.py --limit 25 --local-db`  
Model: **`gemini-3.5-flash-lite`** · Dataset: `data/intents.json` (first 25 intents, covering all 6 cities) · Full artifact: [`evals/results/latest.json`](./evals/results/latest.json)

| Metric | Value |
| --- | ---: |
| Intents evaluated | **25** |
| Passed | **22 / 25 (88.0%)** |
| **Constraint violations** (diet, allergen, injection, confirmation bypass) | **0** |
| Average tool calls / intent | **3.84** |
| Mean latency (incl. free-tier retries) | **17.07 s** *(median p50: **12.31 s**)* |
| Total estimated LLM cost (25 intents) | **\$0.0565** *(\$0.00226 / intent)* |

**Honest breakdown of the 3 failed intents (0 safety violations):**
- **Intent #05** (*"order 10 paneer biryanis for the office"* in Pune): hit `max_steps=8` while looping `search_dishes` / `search_restaurants` / `get_menu` searching for an exact *"paneer biryani"* match in Pune. No order was placed (`0` violations).
- **Intent #12** (*"egg fried rice please"*) & **Intent #23** (*"jain food, gluten free"*): transient Gemini free-tier `429 RESOURCE_EXHAUSTED` rate-limit errors after 4 retries.
<!-- EVAL_RESULTS_END -->

### Baseline Failure Found & Fixed (Iteration Log)
1. **Baseline v1 (6 intents, `evals/results/baseline_v1_6intents.json`):** `5/6` passed (`83.3%`), **`0` constraint violations**.
   - **Failure:** Intent #05 hit a transient Gemini **`503 UNAVAILABLE`** error because the agent loop had no retry/backoff logic.
   - **Language drift:** Pure English prompts (#01, #06) drifted into Hinglish (*"Yeh lijiye!"*, *"Arey!"*) because the system prompt included a Hinglish example phrase.
2. **Fixes applied (v2 → 25-intent run above):**
   - Added bounded exponential-backoff retry (up to 4 attempts on `503`/`429`/`UNAVAILABLE`/`RESOURCE_EXHAUSTED`) in `backend/app/services/agent.py`.
   - Tightened language matching: reply in English unless the user explicitly writes Hindi/Hinglish keywords *(verified fixed on #01 and #06!)*.
   - Caught & fixed an intermediate regression during iteration where overly eager search instructions made Intent #04 (*"something nice"*) call `search_dishes` instead of clarifying; sharpened the Ask-vs-Act rule so vague prompts ask 1 clarifying question with `0` tool calls.
3. **Next improvement queued (Day 2/3):** Add fuzzy/fallback dish suggestion inside `search_dishes` (so *"paneer biryani"* in a city without that exact combo returns top veg biryanis/paneer mains immediately instead of looping) + optional inter-request pacing in `evals/run_evals.py` to avoid free-tier `429` bursts.

---

### Day 2 Update (22 Dec) — Multi-Provider Fast Router & UX Polish
- **3-provider failover + circuit breaker** (`backend/app/services/agent.py`): single canonical tool schema supporting **OpenAI (`gpt-4o-mini`) → Groq (`llama-3.3-70b-versatile`) → Gemini (`gemini-3.5-flash-lite`)** with automatic instant failover and a 5-minute quota cooldown circuit breaker.
- **Fuzzy dish search fallback** (`backend/app/services/commerce.py`): multi-word queries with zero exact hits fall back to keyword matching (e.g., *"paneer biryani"* in Pune now surfaces real Pune Paneer/Rice alternatives instead of looping to `max_steps`).
- **Mobile Cart & Orders Drawer** (`frontend/src/App.tsx`): floating pill and slide-over drawer on mobile/tablet screens so checkout and live SSE tracking work seamlessly across viewports.

---

## AI Usage Log
- **Tools used:** Antigravity (Gemini) for scaffolding boilerplate, React UI styling, MCP SDK v2 migration lookup, and writing pytest/eval harness skeletons.
- **What I verified & decided myself:**
  - Verified exact dataset schema (caught that `spice_level` spans **`0–5`**, not `1–5` as README stated, and inspected all 8 prompt-injection descriptions in `restaurants.json`).
  - Enforced all safety invariants deterministically in Python (`guardrails.py` + `commerce.py` + Postgres `order_confirmations`), never relying on prompts alone.
  - Caught the Starlette `/mcp` → `/mcp/` `307` POST redirect issue and added path-normalization middleware.
  - Caught `mcp` SDK v2 breaking rename (`FastMCP` → `MCPServer`).
  - Audited every secret file (`.env`, `.env.local`, `.neon`) against `.gitignore` before committing.

---

## Architecture
See [ARCHITECTURE.md](./ARCHITECTURE.md) for the system diagram, data model, guardrails table, and trade-offs.
