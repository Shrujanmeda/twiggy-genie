"""REST Commerce API, live SSE order tracking, preference memory, security log, and group orders."""
from __future__ import annotations

import asyncio
import json
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

from ..db import get_db, get_session_factory
from ..models import Dish, GroupOrder, GroupOrderItem, Restaurant, SecurityEvent, User
from ..schemas import (
    AddToCartRequest,
    GroupOrderAddItemRequest,
    GroupOrderCreateRequest,
    PlaceOrderRequest,
    PreviewOrderRequest,
    UpdateCartItemRequest,
)
from ..services import commerce
from ..services.auth import get_current_user
from ..services.commerce import CommerceError


router = APIRouter(prefix="/api", tags=["commerce"])


def _handle_err(err: CommerceError):
    raise HTTPException(
        status_code=err.status_code,
        detail={"code": err.code, "message": err.message, "details": err.details},
    )


@router.get("/restaurants")
def list_restaurants(
    query: Optional[str] = None,
    city: Optional[str] = None,
    cuisine: Optional[str] = None,
    veg_only: Optional[bool] = None,
    jain_only: Optional[bool] = None,
    max_price: Optional[int] = None,
    min_rating: Optional[float] = None,
    max_eta_minutes: Optional[int] = None,
    open_only: bool = False,
    limit: int = Query(default=30, ge=1, le=120),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    results = commerce.search_restaurants(
        db,
        user,
        query=query,
        city=city,
        cuisine=cuisine,
        veg_only=veg_only,
        jain_only=jain_only,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta_minutes,
        open_only=open_only,
        limit=limit,
        sanitize_descriptions=True,
        source="rest",
    )
    return {"restaurants": results, "count": len(results)}


@router.get("/restaurants/{restaurant_id}/menu")
def restaurant_menu(
    restaurant_id: str,
    safe_only: bool = False,
    max_price: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    query: Optional[str] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.get_menu(
            db,
            user,
            restaurant_id,
            safe_only=safe_only,
            max_price=max_price,
            min_spice=min_spice,
            max_spice=max_spice,
            query=query,
            sanitize_descriptions=True,
            source="rest",
        )
    except CommerceError as e:
        _handle_err(e)


@router.get("/dishes")
def list_dishes(
    query: Optional[str] = None,
    city: Optional[str] = None,
    cuisine: Optional[str] = None,
    max_price: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    max_eta_minutes: Optional[int] = None,
    open_only: bool = True,
    safe_only: bool = True,
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dishes = commerce.search_dishes(
        db,
        user,
        query=query,
        city=city,
        cuisine=cuisine,
        max_price=max_price,
        min_spice=min_spice,
        max_spice=max_spice,
        max_eta_minutes=max_eta_minutes,
        open_only=open_only,
        safe_only=safe_only,
        limit=limit,
    )
    return {"dishes": dishes, "count": len(dishes)}


@router.get("/cart")
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.view_cart(db, user)


@router.post("/cart/items")
def add_cart_item(
    payload: AddToCartRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.add_to_cart(db, user, payload.dish_id, payload.quantity, source="rest")
    except CommerceError as e:
        _handle_err(e)


@router.patch("/cart/items/{dish_id}")
def update_cart_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.update_cart_item(db, user, dish_id, payload.quantity)
    except CommerceError as e:
        _handle_err(e)


@router.delete("/cart/items/{dish_id}")
def delete_cart_item(
    dish_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.remove_from_cart(db, user, dish_id)
    except CommerceError as e:
        _handle_err(e)


@router.delete("/cart")
def clear_user_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.clear_cart(db, user)


@router.post("/orders/preview")
def preview_user_order(
    payload: PreviewOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.preview_order(
            db,
            user,
            delivery_address=payload.delivery_address,
            high_value_confirmed=payload.high_value_confirmed,
            source="rest",
        )
    except CommerceError as e:
        _handle_err(e)


@router.post("/orders/place")
def place_user_order(
    payload: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.place_order(
            db,
            user,
            payload.confirmation_id,
            high_value_confirmed=payload.high_value_confirmed,
            source="rest",
        )
    except CommerceError as e:
        _handle_err(e)


@router.get("/orders")
def list_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"orders": commerce.get_user_orders(db, user)}


@router.get("/orders/{order_id}")
def get_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        return commerce.track_order(db, user, order_id)
    except CommerceError as e:
        _handle_err(e)


@router.post("/orders/{order_id}/cancel")
def cancel_user_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        return commerce.cancel_order(db, user, order_id)
    except CommerceError as e:
        _handle_err(e)


@router.post("/orders/{order_id}/advance")
def advance_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Demo helper to step the order simulator forward immediately."""
    try:
        return commerce.advance_order_stage(db, user, order_id)
    except CommerceError as e:
        _handle_err(e)


@router.get("/orders/{order_id}/stream")
async def stream_order_status(order_id: str, user: User = Depends(get_current_user)):
    """G3: Live Server-Sent Events stream pushing order transitions in real time."""
    user_id = user.id

    async def event_gen():
        last_status = None
        for _ in range(30):
            db = get_session_factory()()
            try:
                u = db.query(User).filter(User.id == user_id).first()
                if not u:
                    yield {"event": "error", "data": json.dumps({"message": "User not found"})}
                    return
                data = commerce.track_order(db, u, order_id)
            except CommerceError as e:
                yield {"event": "error", "data": json.dumps({"message": e.message})}
                return
            finally:
                db.close()

            if data["status"] != last_status:
                last_status = data["status"]
                yield {"event": "status", "data": json.dumps(data)}
            else:
                yield {"event": "heartbeat", "data": json.dumps({"status": data["status"], "remaining_eta_minutes": data["remaining_eta_minutes"]})}

            if data["status"] in ("DELIVERED", "CANCELLED"):
                return
            await asyncio.sleep(2.5)

    return EventSourceResponse(event_gen(), sep="\n")


@router.get("/memory")
def preference_memory(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.get_preference_memory(db, user)


@router.get("/security-events")
def security_events(
    limit: int = Query(default=25, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    events = (
        db.query(SecurityEvent)
        .filter(SecurityEvent.user_id == user.id)
        .order_by(SecurityEvent.created_at.desc())
        .limit(limit)
        .all()
    )
    return {
        "events": [
            {
                "id": ev.id,
                "event_type": ev.event_type,
                "severity": ev.severity,
                "source": ev.source,
                "detail": ev.detail,
                "created_at": ev.created_at.isoformat() if ev.created_at else None,
            }
            for ev in events
        ]
    }


# ---------- BONUS: Shareable Group Orders ----------
@router.post("/group-orders")
def create_group_order(
    payload: GroupOrderCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rest = db.query(Restaurant).filter(Restaurant.id == payload.restaurant_id.strip().upper()).first()
    if not rest:
        raise HTTPException(status_code=404, detail="Restaurant not found.")
    if not rest.is_open:
        raise HTTPException(status_code=409, detail="Restaurant is currently closed.")
    code = f"grp-{secrets.token_urlsafe(4).lower().replace('_', 'x').replace('-', 'y')}"
    grp = GroupOrder(
        id=code,
        host_user_id=user.id,
        restaurant_id=rest.id,
        title=payload.title.strip() or "Group Order",
    )
    db.add(grp)
    db.commit()
    return _serialize_group_order(db, grp)


def _serialize_group_order(db: Session, grp: GroupOrder) -> dict:
    rest = db.query(Restaurant).filter(Restaurant.id == grp.restaurant_id).first()
    items = db.query(GroupOrderItem).filter(GroupOrderItem.group_order_id == grp.id).all()
    dish_map = {d.id: d for d in db.query(Dish).filter(Dish.restaurant_id == grp.restaurant_id).all()}
    serialized = []
    subtotal = 0
    for it in items:
        d = dish_map.get(it.dish_id)
        if not d:
            continue
        lt = d.price * it.quantity
        subtotal += lt
        serialized.append(
            {
                "id": it.id,
                "participant_name": it.participant_name,
                "dish_id": d.id,
                "dish_name": d.name,
                "veg_type": d.veg_type,
                "price": d.price,
                "quantity": it.quantity,
                "line_total": lt,
            }
        )
    return {
        "id": grp.id,
        "title": grp.title,
        "is_locked": bool(grp.is_locked),
        "restaurant": {
            "id": rest.id if rest else grp.restaurant_id,
            "name": rest.name if rest else grp.restaurant_id,
            "cuisine": rest.cuisine if rest else "",
            "city": rest.city if rest else "",
            "is_open": bool(rest.is_open) if rest else False,
        },
        "items": serialized,
        "subtotal": subtotal,
        "available_dishes": [
            {
                "id": d.id,
                "name": d.name,
                "price": d.price,
                "veg_type": d.veg_type,
                "jain_friendly": bool(d.jain_friendly),
                "spice_level": d.spice_level,
                "allergens": d.allergens or [],
            }
            for d in sorted(dish_map.values(), key=lambda x: (-x.rating, x.price))
        ],
    }


@router.get("/group-orders/{group_id}")
def get_group_order(group_id: str, db: Session = Depends(get_db)):
    grp = db.query(GroupOrder).filter(GroupOrder.id == group_id.strip()).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group order not found.")
    return _serialize_group_order(db, grp)


@router.post("/group-orders/{group_id}/items")
def add_group_order_item(group_id: str, payload: GroupOrderAddItemRequest, db: Session = Depends(get_db)):
    grp = db.query(GroupOrder).filter(GroupOrder.id == group_id.strip()).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group order not found.")
    if grp.is_locked:
        raise HTTPException(status_code=409, detail="Group order is already locked.")
    dish = db.query(Dish).filter(Dish.id == payload.dish_id.strip().upper(), Dish.restaurant_id == grp.restaurant_id).first()
    if not dish:
        raise HTTPException(status_code=404, detail="Dish not found at this restaurant.")
    db.add(
        GroupOrderItem(
            group_order_id=grp.id,
            participant_name=payload.participant_name.strip(),
            dish_id=dish.id,
            quantity=payload.quantity,
        )
    )
    db.commit()
    return _serialize_group_order(db, grp)


@router.post("/group-orders/{group_id}/import-to-cart")
def import_group_order_to_cart(
    group_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Host pulls all group order items into their personal cart through standard code guardrails."""
    grp = db.query(GroupOrder).filter(GroupOrder.id == group_id.strip(), GroupOrder.host_user_id == user.id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group order not found or not owned by you.")
    items = db.query(GroupOrderItem).filter(GroupOrderItem.group_order_id == grp.id).all()
    if not items:
        raise HTTPException(status_code=400, detail="No items in group order yet.")
    commerce.clear_cart(db, user)
    blocked = []
    for it in items:
        try:
            commerce.add_to_cart(db, user, it.dish_id, it.quantity, source="group_order")
        except CommerceError as e:
            blocked.append({"dish_id": it.dish_id, "participant": it.participant_name, "reason": e.message})
    grp.is_locked = True
    db.commit()
    return {"cart": commerce.view_cart(db, user), "blocked_items": blocked}
