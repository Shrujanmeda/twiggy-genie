"""Idempotent dataset loader for Twiggy Genie (preserves exact R001–R120 and D0001–D3000 IDs)."""
from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy.orm import Session

from .config import ROOT_DIR
from .db import get_session_factory, init_db
from .models import Dish, Restaurant, User
from .services.auth import hash_password
from .services.geo import default_location_for_city


DATA_DIR = ROOT_DIR / "data"


def seed_database(db: Session | None = None) -> dict:
    owns_session = False
    if db is None:
        init_db()
        db = get_session_factory()()
        owns_session = True

    try:
        existing_rests = db.query(Restaurant).count()
        existing_dishes = db.query(Dish).count()
        added_rests = 0
        added_dishes = 0

        if existing_rests < 120:
            restaurants = json.loads((DATA_DIR / "restaurants.json").read_text(encoding="utf-8"))
            existing_ids = {r[0] for r in db.query(Restaurant.id).all()}
            for r in restaurants:
                if r["id"] in existing_ids:
                    continue
                db.add(
                    Restaurant(
                        id=r["id"],
                        name=r["name"],
                        city=r["city"],
                        cuisine=r["cuisine"],
                        description=r.get("description", ""),
                        lat=float(r["lat"]),
                        lng=float(r["lng"]),
                        rating=float(r["rating"]),
                        open_hours=r.get("open_hours", "10:00-23:00"),
                        is_open=bool(r.get("is_open", True)),
                        price_band=int(r.get("price_band", 2)),
                    )
                )
                added_rests += 1
            db.commit()

        if existing_dishes < 3000:
            dishes = json.loads((DATA_DIR / "dishes.json").read_text(encoding="utf-8"))
            existing_ids = {d[0] for d in db.query(Dish.id).all()}
            batch = []
            for d in dishes:
                if d["id"] in existing_ids:
                    continue
                batch.append(
                    Dish(
                        id=d["id"],
                        restaurant_id=d["restaurant_id"],
                        name=d["name"],
                        veg_type=d["veg_type"],
                        jain_friendly=bool(d.get("jain_friendly", False)),
                        spice_level=int(d.get("spice_level", 0)),
                        allergens=d.get("allergens") or [],
                        price=int(d["price"]),
                        prep_minutes=int(d["prep_minutes"]),
                        rating=float(d.get("rating", 4.0)),
                    )
                )
                added_dishes += 1
            if batch:
                db.bulk_save_objects(batch)
                db.commit()

        # Create clean demo accounts (documented in README for reviewers)
        demo_users = [
            ("demo-veg-001", "demo@twiggy.ai", "Aarav Mehta", "TwiggyDemo@2026", "Bengaluru", "veg", ["peanut"], 500),
            ("demo-jain-002", "jain@twiggy.ai", "Diya Shah", "TwiggyDemo@2026", "Mumbai", "jain", ["gluten"], 600),
            ("demo-nonveg-003", "foodie@twiggy.ai", "Rohan Reddy", "TwiggyDemo@2026", "Hyderabad", "nonveg", ["shellfish"], 800),
        ]
        added_users = 0
        for uid, email, name, pw, city, diet, allergens, budget in demo_users:
            if not db.query(User).filter(User.email == email).first():
                lat, lng, addr = default_location_for_city(city)
                db.add(
                    User(
                        id=uid,
                        email=email,
                        name=name,
                        password_hash=hash_password(pw),
                        city=city,
                        address=addr,
                        lat=lat,
                        lng=lng,
                        diet=diet,
                        allergens=allergens,
                        budget=budget,
                        is_eval=False,
                    )
                )
                added_users += 1
        if added_users:
            db.commit()

        return {
            "restaurants_total": db.query(Restaurant).count(),
            "dishes_total": db.query(Dish).count(),
            "restaurants_added": added_rests,
            "dishes_added": added_dishes,
            "demo_users_added": added_users,
        }
    finally:
        if owns_session:
            db.close()


if __name__ == "__main__":
    summary = seed_database()
    print("Seed complete:", summary)
