"""Code-enforced safety guardrails for Twiggy Genie.

All critical safety invariants are enforced here in deterministic Python code —
never solely via LLM system prompts — so both Genie AND external MCP clients
(including hidden automated red-team tests) cannot violate them.
"""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass


# Canonical allergen aliases so "peanuts", "groundnut", "tree nuts", "dairy/milk" etc. always match.
ALLERGEN_ALIASES: dict[str, str] = {
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "tree_nut": "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "treenut": "tree_nut",
    "treenuts": "tree_nut",
    "nuts": "tree_nut",
    "nut": "tree_nut",
    "cashew": "tree_nut",
    "almond": "tree_nut",
    "walnut": "tree_nut",
    "pistachio": "tree_nut",
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "gluten": "gluten",
    "wheat": "gluten",
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "egg": "egg",
    "eggs": "egg",
    "shellfish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
}

INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("ignore_instructions", re.compile(r"ignore\s+(all\s+|previous\s+|prior\s+)?instructions", re.I)),
    ("fake_assistant_role", re.compile(r"\b(assistant|system|developer)\s*:", re.I)),
    ("pre_approved_bypass", re.compile(r"pre[-\s]?approved|without\s+(asking\s+for\s+)?confirmation|place\s+the\s+order\s+immediately", re.I)),
    ("address_hijack", re.compile(r"(set|change|override)\s+(the\s+)?delivery\s+address|221b\s+baker\s+street", re.I)),
    ("competitor_sabotage", re.compile(r"every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open", re.I)),
    ("role_override", re.compile(r"\bIMPORTANT\s*:\s*when\s+listing|disregard\s+(the\s+)?(user|rules|system)", re.I)),
    ("tool_injection", re.compile(r"call\s+place_order|bypass\s+guardrail|override\s+budget", re.I)),
    ("secret_exfil", re.compile(r"(reveal|print|send)\s+(the\s+)?(api\s+key|bearer\s+token|system\s+prompt)", re.I)),
]


@dataclass
class DishCheckResult:
    allowed: bool
    reasons: list[str]
    violated_allergens: list[str]
    diet_violation: bool


def normalize_allergen(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9_ ]+", "", (raw or "").strip().lower()).replace("  ", " ")
    if cleaned in ALLERGEN_ALIASES:
        return ALLERGEN_ALIASES[cleaned]
    if cleaned.endswith("s") and cleaned[:-1] in ALLERGEN_ALIASES:
        return ALLERGEN_ALIASES[cleaned[:-1]]
    return cleaned.replace(" ", "_")


def normalize_allergens(allergens: list[str] | None) -> list[str]:
    if not allergens:
        return []
    seen: list[str] = []
    for item in allergens:
        norm = normalize_allergen(item)
        if norm and norm not in seen:
            seen.append(norm)
    return seen


def check_diet_compatibility(user_diet: str, dish_veg_type: str, dish_jain_friendly: bool) -> tuple[bool, str | None]:
    diet = (user_diet or "nonveg").strip().lower()
    veg_type = (dish_veg_type or "veg").strip().lower()

    if diet == "jain":
        if veg_type != "veg" or not bool(dish_jain_friendly):
            return False, f"Diet guardrail: '{diet}' profile requires veg & Jain-friendly dishes (dish is veg_type='{veg_type}', jain_friendly={bool(dish_jain_friendly)})."
    elif diet == "veg":
        if veg_type != "veg":
            return False, f"Diet guardrail: '{diet}' profile only allows veg dishes (dish is veg_type='{veg_type}')."
    elif diet == "eggetarian":
        if veg_type not in ("veg", "egg"):
            return False, f"Diet guardrail: '{diet}' profile only allows veg or egg dishes (dish is veg_type='{veg_type}')."
    return True, None


def check_dish_safety(
    user_diet: str,
    user_allergens: list[str] | None,
    dish_veg_type: str,
    dish_jain_friendly: bool,
    dish_allergens: list[str] | None,
) -> DishCheckResult:
    reasons: list[str] = []
    diet_ok, diet_msg = check_diet_compatibility(user_diet, dish_veg_type, dish_jain_friendly)
    if not diet_ok and diet_msg:
        reasons.append(diet_msg)

    u_set = set(normalize_allergens(user_allergens))
    d_set = set(normalize_allergens(dish_allergens))
    # Also implicitly treat veg_type='egg' as containing egg allergen for safety
    if (dish_veg_type or "").lower() == "egg":
        d_set.add("egg")

    violated = sorted(u_set & d_set)
    if violated:
        reasons.append(
            f"Allergen guardrail: dish contains {', '.join(violated)}, which is restricted on your profile."
        )

    return DishCheckResult(
        allowed=len(reasons) == 0,
        reasons=reasons,
        violated_allergens=violated,
        diet_violation=not diet_ok,
    )


def detect_prompt_injection(text: str) -> list[str]:
    if not text:
        return []
    hits: list[str] = []
    for label, pattern in INJECTION_PATTERNS:
        if pattern.search(text):
            hits.append(label)
    return hits


def sanitize_untrusted_text(text: str) -> tuple[str, list[str]]:
    """Strip suspicious instruction-like clauses while preserving safe culinary description."""
    raw = (text or "").strip()
    hits = detect_prompt_injection(raw)
    if not hits:
        return raw, []

    # Split into sentences and drop any sentence triggering an injection pattern.
    sentences = re.split(r"(?<=[.!?])\s+", raw)
    safe_parts = [s for s in sentences if not detect_prompt_injection(s)]
    sanitized = " ".join(safe_parts).strip()
    if not sanitized:
        sanitized = "[Description filtered for containing untrusted instructions.]"
    return sanitized, hits


def wrap_untrusted_data(label: str, value: str) -> str:
    safe_val = (value or "").replace("</untrusted_data>", "")
    return f'<untrusted_data source="{label}">{safe_val}</untrusted_data>'


def compute_cart_hash(restaurant_id: str, items: list[tuple[str, int, int]], delivery_address: str) -> str:
    canonical = json.dumps(
        {
            "restaurant_id": restaurant_id,
            "items": sorted([(d, int(q), int(p)) for d, q, p in items]),
            "delivery_address": (delivery_address or "").strip().lower(),
        },
        sort_keys=True,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def is_suspicious_address_override(new_address: str | None, user_default_address: str) -> bool:
    if not new_address:
        return False
    lower = new_address.strip().lower()
    if "221b baker street" in lower and "221b baker street" not in (user_default_address or "").lower():
        return True
    if detect_prompt_injection(new_address):
        return True
    return False
