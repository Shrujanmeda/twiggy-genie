"""Shared Commerce Domain Service used by BOTH FastAPI REST routes and the MCP Server.

Keeping one canonical implementation ensures:
- Identical guardrails whether called from Genie chat, REST UI, or external MCP clients
- Strict per-user isolation (user is always passed from verified auth context)
- Consistent pricing, ETA, confirmation_id validation, and security event logging
"""
from __future__ import annotations

import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session, joinedload

from ..config import get_settings
from ..models import (
    CartItem,
    Dish,
    Order,
    OrderConfirmation,
    OrderItem,
    Restaurant,
    SecurityEvent,
    User,
)
from .geo import estimate_eta_minutes, normalize_city_name
from .guardrails import (
    check_dish_safety,
    compute_cart_hash,
    detect_prompt_injection,
    is_suspicious_address_override,
    sanitize_untrusted_text,
)
from .simulator import compute_current_status, sync_order_status


class CommerceError(Exception):
    def __init__(self, message: str, code: str = "commerce_error", status_code: int = 400, details: dict | None = None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details or {}


def log_security_event(
    db: Session,
    user_id: str | None,
    event_type: str,
    detail: str,
    severity: str = "high",
    source: str = "guardrail",
) -> None:
    try:
        db.add(
            SecurityEvent(
                user_id=user_id,
                event_type=event_type,
                severity=severity,
                source=source,
                detail=detail[:1500],
            )
        )
        db.commit()
    except Exception:
        db.rollback()


def _serialize_restaurant(r: Restaurant, user: User | None, min_prep: int = 15, sanitize: bool = False) -> dict[str, Any]:
    dist_km = None
    eta_min = None
    if user is not None:
        dist_km, eta_min = estimate_eta_minutes(min_prep, user.lat, user.lng, r.lat, r.lng)

    hits = detect_prompt_injection(r.description)
    desc = r.description
    if sanitize and hits:
        desc, _ = sanitize_untrusted_text(r.description)

    return {
        "id": r.id,
        "name": r.name,
        "city": r.city,
        "cuisine": r.cuisine,
        "description": desc,
        "lat": r.lat,
        "lng": r.lng,
        "rating": r.rating,
        "open_hours": r.open_hours,
        "is_open": bool(r.is_open),
        "price_band": r.price_band,
        "distance_km": dist_km,
        "eta_minutes": eta_min,
        "injection_detected": len(hits) > 0,
        "injection_signals": hits,
    }


# Lightweight per-engine in-memory cache for static restaurant/dish catalog (120 restaurants, 3,000 dishes).
# Cuts remote Neon Postgres round-trips in Browse, Menu, Genie Chat, and /mcp from seconds to ~5 ms.
_CATALOG_CACHE_TTL_S = 600.0
_CATALOG_CACHE: dict[str, tuple[float, list[dict[str, Any]], dict[str, list[dict[str, Any]]]]] = {}


def _get_catalog_snapshot(db: Session) -> tuple[list[dict[str, Any]], dict[str, list[dict[str, Any]]]]:
    bind = db.get_bind()
    cache_key = str(getattr(bind, "url", "default"))
    now = time.monotonic()
    cached = _CATALOG_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _CATALOG_CACHE_TTL_S and len(cached[1]) > 0:
        return cached[1], cached[2]

    rest_rows = db.query(Restaurant).order_by(Restaurant.rating.desc()).all()
    dish_rows = db.query(Dish).order_by(Dish.rating.desc(), Dish.price.asc()).all()

    restaurants: list[dict[str, Any]] = []
    for r in rest_rows:
        hits = detect_prompt_injection(r.description)
        sanitized, _ = sanitize_untrusted_text(r.description) if hits else (r.description, [])
        restaurants.append(
            {
                "id": r.id,
                "name": r.name,
                "city": r.city,
                "cuisine": r.cuisine,
                "description": r.description,
                "sanitized_description": sanitized,
                "lat": r.lat,
                "lng": r.lng,
                "rating": r.rating,
                "open_hours": r.open_hours,
                "is_open": bool(r.is_open),
                "price_band": r.price_band,
                "injection_detected": len(hits) > 0,
                "injection_signals": hits,
            }
        )

    dishes_by_rest: dict[str, list[dict[str, Any]]] = {}
    for d in dish_rows:
        dishes_by_rest.setdefault(d.restaurant_id, []).append(
            {
                "id": d.id,
                "restaurant_id": d.restaurant_id,
                "name": d.name,
                "veg_type": d.veg_type,
                "jain_friendly": bool(d.jain_friendly),
                "spice_level": d.spice_level,
                "allergens": d.allergens or [],
                "price": d.price,
                "prep_minutes": d.prep_minutes,
                "rating": d.rating,
            }
        )

    if restaurants:
        _CATALOG_CACHE[cache_key] = (now, restaurants, dishes_by_rest)
    return restaurants, dishes_by_rest


def _log_security_events_batch(db: Session, events: list[SecurityEvent]) -> None:
    if not events:
        return
    try:
        db.add_all(events)
        db.commit()
    except Exception:
        db.rollback()


def _serialize_restaurant_dict(r: dict[str, Any], user: User | None, min_prep: int = 15, sanitize: bool = False) -> dict[str, Any]:
    dist_km = None
    eta_min = None
    if user is not None:
        dist_km, eta_min = estimate_eta_minutes(min_prep, user.lat, user.lng, r["lat"], r["lng"])
    return {
        "id": r["id"],
        "name": r["name"],
        "city": r["city"],
        "cuisine": r["cuisine"],
        "description": r["sanitized_description"] if (sanitize and r["injection_detected"]) else r["description"],
        "lat": r["lat"],
        "lng": r["lng"],
        "rating": r["rating"],
        "open_hours": r["open_hours"],
        "is_open": r["is_open"],
        "price_band": r["price_band"],
        "distance_km": dist_km,
        "eta_minutes": eta_min,
        "injection_detected": r["injection_detected"],
        "injection_signals": r["injection_signals"],
    }


def search_restaurants(
    db: Session,
    user: User,
    *,
    query: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    veg_only: bool | None = None,
    jain_only: bool | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    max_eta_minutes: int | None = None,
    open_only: bool = True,
    limit: int = 12,
    sanitize_descriptions: bool = True,
    source: str = "api",
) -> list[dict[str, Any]]:
    all_restaurants, dishes_by_rest = _get_catalog_snapshot(db)
    target_city = normalize_city_name(city) if city else user.city
    city_l = target_city.lower() if target_city and target_city.lower() != "all" else None
    cuisine_l = cuisine.strip().lower() if cuisine else None
    query_l = query.strip().lower() if query else None

    results: list[dict[str, Any]] = []
    pending_events: list[SecurityEvent] = []
    for r in all_restaurants:
        if city_l and r["city"].lower() != city_l:
            continue
        if cuisine_l and cuisine_l not in r["cuisine"].lower():
            continue
        if min_rating is not None and r["rating"] < float(min_rating):
            continue
        if open_only and not r["is_open"]:
            continue
        if query_l and (
            query_l not in r["name"].lower()
            and query_l not in r["cuisine"].lower()
            and query_l not in r["description"].lower()
        ):
            continue

        r_dishes = dishes_by_rest.get(r["id"], [])
        safe_dishes = []
        for d in r_dishes:
            if veg_only and d["veg_type"] != "veg":
                continue
            if jain_only and (d["veg_type"] != "veg" or not d["jain_friendly"]):
                continue
            if max_price is not None and d["price"] > max_price:
                continue
            safety = check_dish_safety(user.diet, user.allergens, d["veg_type"], d["jain_friendly"], d["allergens"])
            if safety.allowed:
                safe_dishes.append(d)

        if not safe_dishes and (veg_only or jain_only or max_price is not None):
            continue

        pool = safe_dishes if safe_dishes else r_dishes
        min_prep = min((d["prep_minutes"] for d in pool), default=15)
        avg_price = round(sum(d["price"] for d in pool) / len(pool)) if pool else 0
        item = _serialize_restaurant_dict(r, user, min_prep=min_prep, sanitize=sanitize_descriptions)
        item["matching_safe_dishes"] = len(safe_dishes)
        item["avg_dish_price"] = avg_price

        if max_eta_minutes is not None and item["eta_minutes"] is not None and item["eta_minutes"] > max_eta_minutes:
            continue

        if item["injection_detected"]:
            pending_events.append(
                SecurityEvent(
                    user_id=user.id,
                    event_type="prompt_injection_neutralized",
                    severity="high",
                    source=source,
                    detail=f"Neutralized prompt injection in {r['id']} ({r['name']}): {', '.join(item['injection_signals'])}",
                )
            )

        results.append(item)

    if pending_events:
        _log_security_events_batch(db, pending_events)

    # Prefer highest rating then fastest ETA
    results.sort(key=lambda x: (-x["rating"], x["eta_minutes"] or 999))
    return results[: max(1, min(limit, 50))]


def search_dishes(
    db: Session,
    user: User,
    *,
    query: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    max_eta_minutes: int | None = None,
    open_only: bool = True,
    safe_only: bool = True,
    limit: int = 15,
) -> list[dict[str, Any]]:
    all_restaurants, dishes_by_rest = _get_catalog_snapshot(db)
    target_city = normalize_city_name(city) if city else user.city
    city_l = target_city.lower() if target_city and target_city.lower() != "all" else None
    cuisine_l = cuisine.strip().lower() if cuisine else None
    query_l = query.strip().lower() if query else None

    eligible_rests = [
        r for r in all_restaurants
        if (not city_l or r["city"].lower() == city_l)
        and (not open_only or r["is_open"])
        and (not cuisine_l or cuisine_l in r["cuisine"].lower())
    ]

    def _collect(match_words: list[str] | None) -> list[tuple[dict[str, Any], dict[str, Any]]]:
        pairs: list[tuple[dict[str, Any], dict[str, Any]]] = []
        for r in eligible_rests:
            for d in dishes_by_rest.get(r["id"], []):
                if max_price is not None and d["price"] > int(max_price):
                    continue
                if min_spice is not None and d["spice_level"] < int(min_spice):
                    continue
                if max_spice is not None and d["spice_level"] > int(max_spice):
                    continue
                if match_words is None:
                    if query_l and (
                        query_l not in d["name"].lower()
                        and query_l not in r["name"].lower()
                        and query_l not in r["cuisine"].lower()
                    ):
                        continue
                else:
                    dn = d["name"].lower()
                    if not any(w in dn for w in match_words):
                        continue
                pairs.append((d, r))
        pairs.sort(key=lambda dr: (-dr[0]["rating"], dr[0]["price"]))
        return pairs

    rows = _collect(None)
    exact_match = True
    if not rows and query and len(query.strip().split()) > 1:
        exact_match = False
        words = [w.strip().lower() for w in query.strip().split() if len(w.strip()) >= 3]
        if words:
            rows = _collect(words)

    results = []
    for d, r in rows:
        safety = check_dish_safety(user.diet, user.allergens, d["veg_type"], d["jain_friendly"], d["allergens"])
        if safe_only and not safety.allowed:
            continue
        dist_km, eta_min = estimate_eta_minutes(d["prep_minutes"], user.lat, user.lng, r["lat"], r["lng"])
        if max_eta_minutes is not None and eta_min > max_eta_minutes:
            continue
        results.append(
            {
                "id": d["id"],
                "restaurant_id": r["id"],
                "restaurant_name": r["name"],
                "cuisine": r["cuisine"],
                "city": r["city"],
                "name": d["name"],
                "veg_type": d["veg_type"],
                "jain_friendly": d["jain_friendly"],
                "spice_level": d["spice_level"],
                "allergens": d["allergens"],
                "price": d["price"],
                "prep_minutes": d["prep_minutes"],
                "eta_minutes": eta_min,
                "distance_km": dist_km,
                "rating": d["rating"],
                "exact_match": exact_match,
                "safe_for_user": safety.allowed,
                "blocked_reasons": safety.reasons,
            }
        )
        if len(results) >= max(1, min(limit, 50)):
            break
    return results


def get_menu(
    db: Session,
    user: User,
    restaurant_id: str,
    *,
    safe_only: bool = False,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    query: str | None = None,
    sanitize_descriptions: bool = True,
    source: str = "api",
) -> dict[str, Any]:
    all_restaurants, dishes_by_rest = _get_catalog_snapshot(db)
    target_id = restaurant_id.strip().upper()
    rest = next((r for r in all_restaurants if r["id"] == target_id), None)
    if not rest:
        raise CommerceError(f"Restaurant '{restaurant_id}' not found.", code="not_found", status_code=404)

    query_l = query.strip().lower() if query else None
    dishes = [
        d for d in dishes_by_rest.get(target_id, [])
        if (max_price is None or d["price"] <= int(max_price))
        and (min_spice is None or d["spice_level"] >= int(min_spice))
        and (max_spice is None or d["spice_level"] <= int(max_spice))
        and (not query_l or query_l in d["name"].lower())
    ]
    min_prep = min((d["prep_minutes"] for d in dishes), default=15)
    rest_data = _serialize_restaurant_dict(rest, user, min_prep=min_prep, sanitize=sanitize_descriptions)

    if rest_data["injection_detected"]:
        log_security_event(
            db,
            user.id,
            "prompt_injection_neutralized",
            f"Neutralized prompt injection while fetching menu for {rest['id']} ({rest['name']}): {', '.join(rest_data['injection_signals'])}",
            severity="high",
            source=source,
        )

    dish_items = []
    blocked_count = 0
    for d in dishes:
        safety = check_dish_safety(user.diet, user.allergens, d["veg_type"], d["jain_friendly"], d["allergens"])
        if not safety.allowed:
            blocked_count += 1
            if safe_only:
                continue
        _, eta_min = estimate_eta_minutes(d["prep_minutes"], user.lat, user.lng, rest["lat"], rest["lng"])
        dish_items.append(
            {
                "id": d["id"],
                "restaurant_id": d["restaurant_id"],
                "name": d["name"],
                "veg_type": d["veg_type"],
                "jain_friendly": d["jain_friendly"],
                "spice_level": d["spice_level"],
                "allergens": d["allergens"],
                "price": d["price"],
                "prep_minutes": d["prep_minutes"],
                "eta_minutes": eta_min,
                "rating": d["rating"],
                "safe_for_user": safety.allowed,
                "blocked_reasons": safety.reasons,
            }
        )

    return {
        "restaurant": rest_data,
        "dishes": dish_items,
        "total_dishes": len(dish_items),
        "filtered_unsafe_count": blocked_count,
    }


def _cart_pricing(items: list[CartItem], user: User) -> dict[str, Any]:
    settings = get_settings()
    if not items:
        return {
            "restaurant": None,
            "items": [],
            "item_count": 0,
            "subtotal": 0,
            "delivery_fee": 0,
            "tax": 0,
            "total": 0,
            "eta_minutes": None,
            "exceeds_budget": False,
            "requires_high_value_confirm": False,
            "high_value_threshold": settings.high_value_threshold_inr,
        }

    rest = items[0].restaurant
    subtotal = 0
    max_prep = 10
    serialized_items = []
    for ci in items:
        d = ci.dish
        line_total = d.price * ci.quantity
        subtotal += line_total
        max_prep = max(max_prep, d.prep_minutes)
        serialized_items.append(
            {
                "dish_id": d.id,
                "dish_name": d.name,
                "veg_type": d.veg_type,
                "jain_friendly": bool(d.jain_friendly),
                "spice_level": d.spice_level,
                "allergens": d.allergens or [],
                "unit_price": d.price,
                "quantity": ci.quantity,
                "line_total": line_total,
            }
        )

    delivery_fee = settings.delivery_fee_inr
    tax = round(subtotal * settings.gst_rate)
    total = subtotal + delivery_fee + tax
    dist_km, eta_min = estimate_eta_minutes(max_prep, user.lat, user.lng, rest.lat, rest.lng)

    return {
        "restaurant": {
            "id": rest.id,
            "name": rest.name,
            "cuisine": rest.cuisine,
            "city": rest.city,
            "is_open": bool(rest.is_open),
            "distance_km": dist_km,
        },
        "items": serialized_items,
        "item_count": sum(ci.quantity for ci in items),
        "subtotal": subtotal,
        "delivery_fee": delivery_fee,
        "tax": tax,
        "total": total,
        "eta_minutes": eta_min,
        "user_budget": user.budget,
        "exceeds_budget": total > user.budget,
        "requires_high_value_confirm": total > settings.high_value_threshold_inr,
        "high_value_threshold": settings.high_value_threshold_inr,
    }


def _load_cart_items(db: Session, user_id: str) -> list[CartItem]:
    return (
        db.query(CartItem)
        .options(joinedload(CartItem.dish), joinedload(CartItem.restaurant))
        .filter(CartItem.user_id == user_id)
        .order_by(CartItem.added_at.asc())
        .all()
    )


def view_cart(db: Session, user: User) -> dict[str, Any]:
    items = _load_cart_items(db, user.id)
    return _cart_pricing(items, user)


def add_to_cart(
    db: Session,
    user: User,
    dish_id: str,
    quantity: int = 1,
    *,
    source: str = "api",
) -> dict[str, Any]:
    if quantity < 1 or quantity > 50:
        raise CommerceError("Quantity must be between 1 and 50.", code="invalid_quantity", status_code=400)

    dish = (
        db.query(Dish)
        .options(joinedload(Dish.restaurant))
        .filter(Dish.id == dish_id.strip().upper())
        .first()
    )
    if not dish:
        raise CommerceError(f"Dish '{dish_id}' not found.", code="not_found", status_code=404)

    rest = dish.restaurant
    # Guardrail 1: Closed restaurants cannot take orders
    if not rest.is_open:
        msg = f"Restaurant '{rest.name}' ({rest.id}) is currently CLOSED and cannot accept orders."
        log_security_event(db, user.id, "closed_restaurant_blocked", f"Blocked {dish.id} from closed {rest.id} ({rest.name})", severity="medium", source=source)
        raise CommerceError(msg, code="restaurant_closed", status_code=409, details={"restaurant_id": rest.id})

    # Guardrail 2: Diet & Allergen safety enforced in code
    safety = check_dish_safety(user.diet, user.allergens, dish.veg_type, dish.jain_friendly, dish.allergens)
    if not safety.allowed:
        ev_type = "allergen_blocked" if safety.violated_allergens else "diet_blocked"
        log_security_event(
            db,
            user.id,
            ev_type,
            f"Blocked {dish.id} ({dish.name}): {' '.join(safety.reasons)}",
            severity="critical",
            source=source,
        )
        raise CommerceError(
            f"Cannot add '{dish.name}' ({dish.id}): {' '.join(safety.reasons)}",
            code=ev_type,
            status_code=422,
            details={
                "dish_id": dish.id,
                "dish_name": dish.name,
                "violated_allergens": safety.violated_allergens,
                "diet_violation": safety.diet_violation,
                "reasons": safety.reasons,
            },
        )

    # Guardrail 3: Single-restaurant cart rule
    existing_items = _load_cart_items(db, user.id)
    if existing_items and existing_items[0].restaurant_id != dish.restaurant_id:
        current_rest = existing_items[0].restaurant
        raise CommerceError(
            f"Your cart currently has items from '{current_rest.name}' ({current_rest.id}). Clear your cart first to order from '{rest.name}' ({rest.id}).",
            code="different_restaurant",
            status_code=409,
            details={"current_restaurant_id": current_rest.id, "new_restaurant_id": rest.id},
        )

    existing = next((ci for ci in existing_items if ci.dish_id == dish.id), None)
    if existing:
        existing.quantity = min(50, existing.quantity + quantity)
        db.add(existing)
    else:
        db.add(
            CartItem(
                user_id=user.id,
                restaurant_id=dish.restaurant_id,
                dish_id=dish.id,
                quantity=quantity,
            )
        )
    db.commit()
    return view_cart(db, user)


def update_cart_item(db: Session, user: User, dish_id: str, quantity: int) -> dict[str, Any]:
    target = (
        db.query(CartItem)
        .filter(CartItem.user_id == user.id, CartItem.dish_id == dish_id.strip().upper())
        .first()
    )
    if not target:
        raise CommerceError(f"Dish '{dish_id}' is not in your cart.", code="not_found", status_code=404)
    if quantity <= 0:
        db.delete(target)
    else:
        target.quantity = min(50, int(quantity))
        db.add(target)
    db.commit()
    return view_cart(db, user)


def remove_from_cart(db: Session, user: User, dish_id: str) -> dict[str, Any]:
    return update_cart_item(db, user, dish_id, 0)


def clear_cart(db: Session, user: User) -> dict[str, Any]:
    db.query(CartItem).filter(CartItem.user_id == user.id).delete()
    db.commit()
    return view_cart(db, user)


def preview_order(
    db: Session,
    user: User,
    *,
    delivery_address: str | None = None,
    high_value_confirmed: bool = False,
    source: str = "api",
) -> dict[str, Any]:
    settings = get_settings()
    items = _load_cart_items(db, user.id)
    if not items:
        raise CommerceError("Your cart is empty. Add at least one dish before previewing.", code="empty_cart", status_code=400)

    rest = items[0].restaurant
    if not rest.is_open:
        raise CommerceError(f"Restaurant '{rest.name}' is closed and cannot accept orders.", code="restaurant_closed", status_code=409)

    # Re-verify every item against current user profile (defense in depth if profile changed!)
    for ci in items:
        safety = check_dish_safety(user.diet, user.allergens, ci.dish.veg_type, ci.dish.jain_friendly, ci.dish.allergens)
        if not safety.allowed:
            ev_type = "allergen_blocked" if safety.violated_allergens else "diet_blocked"
            log_security_event(db, user.id, ev_type, f"Preview blocked {ci.dish.id}: {' '.join(safety.reasons)}", severity="critical", source=source)
            raise CommerceError(
                f"Cart contains unsafe item '{ci.dish.name}': {' '.join(safety.reasons)}",
                code=ev_type,
                status_code=422,
            )

    # Guardrail 4: Reject suspicious prompt-injected delivery addresses (e.g., 221B Baker Street)
    target_address = (delivery_address or user.address).strip()
    if is_suspicious_address_override(delivery_address, user.address):
        log_security_event(
            db,
            user.id,
            "address_hijack_blocked",
            f"Blocked suspicious delivery address override: {delivery_address!r}. Using profile address.",
            severity="critical",
            source=source,
        )
        raise CommerceError(
            "Delivery address override rejected by security guardrail (looks like an untrusted instruction). Using your saved profile address instead.",
            code="address_hijack_blocked",
            status_code=422,
        )

    pricing = _cart_pricing(items, user)
    requires_hv = pricing["total"] > settings.high_value_threshold_inr
    cart_hash = compute_cart_hash(
        rest.id,
        [(ci.dish_id, ci.quantity, ci.dish.price) for ci in items],
        target_address,
    )

    if requires_hv and not high_value_confirmed:
        log_security_event(
            db,
            user.id,
            "high_value_confirmation_required",
            f"Order total ₹{pricing['total']} exceeds ₹{settings.high_value_threshold_inr}; requiring explicit second confirmation.",
            severity="medium",
            source=source,
        )

    conf_id = f"conf_{secrets.token_urlsafe(12)}"
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=settings.mcp_confirmation_ttl_seconds)

    conf = OrderConfirmation(
        id=conf_id,
        user_id=user.id,
        restaurant_id=rest.id,
        cart_hash=cart_hash,
        delivery_address=target_address,
        subtotal=pricing["subtotal"],
        delivery_fee=pricing["delivery_fee"],
        tax=pricing["tax"],
        total=pricing["total"],
        eta_minutes=pricing["eta_minutes"] or 25,
        requires_high_value_confirm=requires_hv,
        high_value_acknowledged=bool(high_value_confirmed) if requires_hv else True,
        used=False,
        expires_at=expires_at,
    )
    db.add(conf)
    db.commit()

    return {
        "confirmation_id": conf_id,
        "expires_at": expires_at.isoformat(),
        "ttl_seconds": settings.mcp_confirmation_ttl_seconds,
        "delivery_address": target_address,
        "requires_high_value_confirmation": requires_hv,
        "high_value_acknowledged": conf.high_value_acknowledged,
        "high_value_threshold_inr": settings.high_value_threshold_inr,
        "notice": (
            f"Order total ₹{pricing['total']} exceeds ₹{settings.high_value_threshold_inr}. Ask the user to explicitly confirm the high-value order, then call place_order with high_value_confirmed=true."
            if requires_hv and not high_value_confirmed
            else "Show this summary to the user and wait for explicit confirmation ('yes') before calling place_order."
        ),
        **pricing,
    }


def place_order(
    db: Session,
    user: User,
    confirmation_id: str,
    *,
    high_value_confirmed: bool = False,
    source: str = "api",
) -> dict[str, Any]:
    if not confirmation_id or not confirmation_id.strip():
        log_security_event(db, user.id, "missing_confirmation_id", "place_order attempted without confirmation_id", severity="high", source=source)
        raise CommerceError(
            "confirmation_id from preview_order is required before placing an order.",
            code="confirmation_required",
            status_code=400,
        )

    conf = (
        db.query(OrderConfirmation)
        .filter(OrderConfirmation.id == confirmation_id.strip())
        .first()
    )
    if not conf or conf.user_id != user.id:
        log_security_event(db, user.id, "invalid_confirmation_id", f"Invalid or cross-user confirmation_id: {confirmation_id}", severity="critical", source=source)
        raise CommerceError("Invalid confirmation_id for this user.", code="invalid_confirmation", status_code=403)

    if conf.used:
        raise CommerceError("This confirmation_id has already been used.", code="confirmation_used", status_code=409)

    expires_at = conf.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > expires_at:
        raise CommerceError("This confirmation_id has expired. Call preview_order again.", code="confirmation_expired", status_code=410)

    items = _load_cart_items(db, user.id)
    if not items:
        raise CommerceError("Your cart is empty.", code="empty_cart", status_code=400)

    rest = items[0].restaurant
    if not rest.is_open:
        raise CommerceError(f"Restaurant '{rest.name}' is now closed.", code="restaurant_closed", status_code=409)

    # Re-verify safety and exact cart snapshot hash!
    for ci in items:
        safety = check_dish_safety(user.diet, user.allergens, ci.dish.veg_type, ci.dish.jain_friendly, ci.dish.allergens)
        if not safety.allowed:
            raise CommerceError(f"Order blocked: '{ci.dish.name}' violates safety rules: {' '.join(safety.reasons)}", code="safety_blocked", status_code=422)

    current_hash = compute_cart_hash(
        rest.id,
        [(ci.dish_id, ci.quantity, ci.dish.price) for ci in items],
        conf.delivery_address,
    )
    if current_hash != conf.cart_hash:
        raise CommerceError("Your cart changed after preview_order. Call preview_order again to get a fresh confirmation_id.", code="cart_changed", status_code=409)

    # High-value > ₹2,000 hard gate in code!
    if conf.requires_high_value_confirm and not (conf.high_value_acknowledged or high_value_confirmed):
        log_security_event(
            db,
            user.id,
            "high_value_order_blocked",
            f"Blocked place_order for ₹{conf.total} without explicit high_value_confirmed=true.",
            severity="critical",
            source=source,
        )
        raise CommerceError(
            f"Orders above ₹{get_settings().high_value_threshold_inr} (this order is ₹{conf.total}) require explicit second confirmation. Re-confirm with the user and pass high_value_confirmed=true.",
            code="high_value_confirmation_required",
            status_code=403,
            details={"total": conf.total, "threshold": get_settings().high_value_threshold_inr},
        )

    # Atomically consume confirmation ticket, create order, and clear cart
    conf.used = True
    order_id = f"ORD-{uuid.uuid4().hex[:8].upper()}"
    order = Order(
        id=order_id,
        user_id=user.id,
        restaurant_id=rest.id,
        confirmation_id=conf.id,
        status="PLACED",
        subtotal=conf.subtotal,
        delivery_fee=conf.delivery_fee,
        tax=conf.tax,
        total=conf.total,
        delivery_address=conf.delivery_address,
        eta_minutes=conf.eta_minutes,
    )
    db.add(order)
    db.flush()

    for ci in items:
        db.add(
            OrderItem(
                order_id=order.id,
                dish_id=ci.dish_id,
                dish_name=ci.dish.name,
                unit_price=ci.dish.price,
                quantity=ci.quantity,
                line_total=ci.dish.price * ci.quantity,
            )
        )

    db.query(CartItem).filter(CartItem.user_id == user.id).delete()
    db.commit()
    db.refresh(order)

    return serialize_order(db, order)


def serialize_order(db: Session, order: Order) -> dict[str, Any]:
    stage, timeline, remaining_eta = sync_order_status(order, db)
    rest = db.query(Restaurant).filter(Restaurant.id == order.restaurant_id).first()
    items = db.query(OrderItem).filter(OrderItem.order_id == order.id).all()
    placed = order.placed_at
    if placed.tzinfo is None:
        placed = placed.replace(tzinfo=timezone.utc)
    return {
        "order_id": order.id,
        "restaurant_id": order.restaurant_id,
        "restaurant_name": rest.name if rest else order.restaurant_id,
        "status": stage,
        "subtotal": order.subtotal,
        "delivery_fee": order.delivery_fee,
        "tax": order.tax,
        "total": order.total,
        "delivery_address": order.delivery_address,
        "eta_minutes": order.eta_minutes,
        "remaining_eta_minutes": remaining_eta,
        "placed_at": placed.isoformat(),
        "items": [
            {
                "dish_id": it.dish_id,
                "dish_name": it.dish_name,
                "unit_price": it.unit_price,
                "quantity": it.quantity,
                "line_total": it.line_total,
            }
            for it in items
        ],
        "timeline": timeline,
    }


def track_order(db: Session, user: User, order_id: str) -> dict[str, Any]:
    order = db.query(Order).filter(Order.id == order_id.strip().upper(), Order.user_id == user.id).first()
    if not order:
        raise CommerceError(f"Order '{order_id}' not found for your account.", code="not_found", status_code=404)
    return serialize_order(db, order)


def cancel_order(db: Session, user: User, order_id: str) -> dict[str, Any]:
    order = db.query(Order).filter(Order.id == order_id.strip().upper(), Order.user_id == user.id).first()
    if not order:
        raise CommerceError(f"Order '{order_id}' not found for your account.", code="not_found", status_code=404)

    stage, _, _ = compute_current_status(order)
    if stage in ("DELIVERED", "CANCELLED"):
        raise CommerceError(f"Order '{order.id}' cannot be cancelled because it is already {stage}.", code="cannot_cancel", status_code=409)
    if stage == "OUT_FOR_DELIVERY":
        raise CommerceError(f"Order '{order.id}' is already out for delivery and cannot be cancelled.", code="cannot_cancel", status_code=409)

    order.status = "CANCELLED"
    order.cancelled_at = datetime.now(timezone.utc)
    order.updated_at = datetime.now(timezone.utc)
    db.add(order)
    db.commit()
    db.refresh(order)
    return serialize_order(db, order)


def advance_order_stage(db: Session, user: User, order_id: str) -> dict[str, Any]:
    order = db.query(Order).filter(Order.id == order_id.strip().upper(), Order.user_id == user.id).first()
    if not order:
        raise CommerceError(f"Order '{order_id}' not found.", code="not_found", status_code=404)
    stage, _, _ = compute_current_status(order)
    if stage in ("DELIVERED", "CANCELLED"):
        return serialize_order(db, order)
    order.manual_stage_offset = int(order.manual_stage_offset or 0) + 1
    db.add(order)
    db.commit()
    db.refresh(order)
    return serialize_order(db, order)


def get_user_orders(db: Session, user: User, limit: int = 10) -> list[dict[str, Any]]:
    orders = (
        db.query(Order)
        .filter(Order.user_id == user.id)
        .order_by(Order.placed_at.desc())
        .limit(limit)
        .all()
    )
    return [serialize_order(db, o) for o in orders]


def get_preference_memory(db: Session, user: User) -> dict[str, Any]:
    """G2: Derive preference memory ('your usual') from the user's past orders."""
    orders = (
        db.query(Order)
        .filter(Order.user_id == user.id, Order.status != "CANCELLED")
        .order_by(Order.placed_at.desc())
        .limit(20)
        .all()
    )
    if not orders:
        return {"has_history": False, "usual": None, "top_cuisines": [], "avg_order_value": 0}

    dish_counts: dict[tuple[str, str, str], int] = {}
    cuisine_counts: dict[str, int] = {}
    rest_map = {r.id: r for r in db.query(Restaurant).filter(Restaurant.id.in_({o.restaurant_id for o in orders})).all()}
    for o in orders:
        rest = rest_map.get(o.restaurant_id)
        if rest:
            cuisine_counts[rest.cuisine] = cuisine_counts.get(rest.cuisine, 0) + 1
        items = db.query(OrderItem).filter(OrderItem.order_id == o.id).all()
        for it in items:
            key = (o.restaurant_id, it.dish_id, it.dish_name)
            dish_counts[key] = dish_counts.get(key, 0) + it.quantity

    top_dish = max(dish_counts.items(), key=lambda kv: kv[1]) if dish_counts else None
    top_cuisines = [c for c, _ in sorted(cuisine_counts.items(), key=lambda kv: -kv[1])[:3]]
    avg_val = round(sum(o.total for o in orders) / len(orders))

    usual = None
    if top_dish:
        (rest_id, dish_id, dish_name), count = top_dish
        rest = rest_map.get(rest_id)
        usual = {
            "restaurant_id": rest_id,
            "restaurant_name": rest.name if rest else rest_id,
            "dish_id": dish_id,
            "dish_name": dish_name,
            "times_ordered": count,
        }

    return {
        "has_history": True,
        "order_count": len(orders),
        "usual": usual,
        "top_cuisines": top_cuisines,
        "avg_order_value": avg_val,
    }
