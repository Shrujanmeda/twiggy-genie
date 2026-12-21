"""Deterministic timestamp-based order status simulator.

Why timestamp-based instead of setInterval/background threads?
Because it works identically across process restarts, serverless cold starts,
and horizontal scaling without leaking timers or losing order progression.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ..models import Order


ORDER_STAGES = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
]

# Seconds after order placement for each stage transition (fast enough for live demos!)
STAGE_THRESHOLDS_SECONDS = [
    (0, "PLACED", "Order received by restaurant."),
    (10, "ACCEPTED", "Restaurant accepted your order."),
    (25, "PREPARING", "Chef is preparing your dishes fresh."),
    (45, "OUT_FOR_DELIVERY", "Delivery partner picked up your order."),
    (70, "DELIVERED", "Order delivered. Enjoy your meal!"),
]


def _ensure_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def compute_current_status(order: Order, now: datetime | None = None) -> tuple[str, list[dict], int]:
    if order.cancelled_at is not None or order.status == "CANCELLED":
        placed = _ensure_utc(order.placed_at)
        cancelled = _ensure_utc(order.cancelled_at or order.updated_at)
        return (
            "CANCELLED",
            [
                {"stage": "PLACED", "message": "Order placed.", "reached": True, "at": placed.isoformat()},
                {"stage": "CANCELLED", "message": "Order cancelled by user.", "reached": True, "at": cancelled.isoformat()},
            ],
            0,
        )

    now_utc = _ensure_utc(now)
    placed = _ensure_utc(order.placed_at)
    elapsed = max(0.0, (now_utc - placed).total_seconds())

    auto_index = 0
    for idx, (sec, _stage, _msg) in enumerate(STAGE_THRESHOLDS_SECONDS):
        if elapsed >= sec:
            auto_index = idx

    effective_index = min(len(ORDER_STAGES) - 1, auto_index + int(order.manual_stage_offset or 0))
    current_stage = ORDER_STAGES[effective_index]

    timeline: list[dict] = []
    for idx, (sec, stage, msg) in enumerate(STAGE_THRESHOLDS_SECONDS):
        timeline.append(
            {
                "stage": stage,
                "message": msg,
                "reached": idx <= effective_index,
                "eta_seconds_from_place": sec,
            }
        )

    remaining_eta = 0 if current_stage == "DELIVERED" else max(1, int(order.eta_minutes) - int(elapsed // 60))
    return current_stage, timeline, remaining_eta


def sync_order_status(order: Order, db: Session) -> tuple[str, list[dict], int]:
    stage, timeline, remaining_eta = compute_current_status(order)
    if order.status != stage:
        order.status = stage
        order.updated_at = datetime.now(timezone.utc)
        db.add(order)
        db.commit()
        db.refresh(order)
    return stage, timeline, remaining_eta
