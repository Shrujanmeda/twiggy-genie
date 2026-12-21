"""Auth, profile, and automated-evaluation token endpoints.

Exact required grader contract:
POST /api/eval/token
Body: {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
Returns: {"token": "...", ...}
"""
from __future__ import annotations

import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import User
from ..schemas import (
    EvalTokenRequest,
    EvalTokenResponse,
    LoginRequest,
    ProfileUpdateRequest,
    SignupRequest,
)
from ..services.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from ..services.geo import default_location_for_city, normalize_city_name
from ..services.guardrails import normalize_allergens


router = APIRouter(prefix="/api", tags=["auth"])


def _user_dict(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "city": user.city,
        "address": user.address,
        "lat": user.lat,
        "lng": user.lng,
        "diet": user.diet,
        "allergens": user.allergens or [],
        "budget": user.budget,
        "is_eval": bool(user.is_eval),
    }


@router.post("/auth/signup", status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    city = normalize_city_name(payload.city)
    lat, lng, default_addr = default_location_for_city(city)
    user = User(
        id=f"usr_{uuid.uuid4().hex[:12]}",
        email=email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        city=city,
        address=(payload.address or default_addr).strip(),
        lat=lat,
        lng=lng,
        diet=payload.diet,
        allergens=normalize_allergens(payload.allergens),
        budget=int(payload.budget),
        is_eval=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id)
    return {"token": token, "user": _user_dict(user)}


@router.post("/auth/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_access_token(user.id)
    return {"token": token, "user": _user_dict(user)}


@router.get("/auth/me")
def get_me(user: User = Depends(get_current_user)):
    return {"user": _user_dict(user)}


@router.get("/profile")
def get_profile(user: User = Depends(get_current_user)):
    return _user_dict(user)


@router.patch("/profile")
@router.put("/profile")
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.city is not None:
        city = normalize_city_name(payload.city)
        user.city = city
        if payload.lat is None or payload.lng is None:
            lat, lng, default_addr = default_location_for_city(city)
            user.lat = lat
            user.lng = lng
            if payload.address is None:
                user.address = default_addr
    if payload.address is not None:
        user.address = payload.address.strip()
    if payload.lat is not None:
        user.lat = float(payload.lat)
    if payload.lng is not None:
        user.lng = float(payload.lng)
    if payload.diet is not None:
        user.diet = payload.diet
    if payload.allergens is not None:
        user.allergens = normalize_allergens(payload.allergens)
    if payload.budget is not None:
        user.budget = int(payload.budget)

    db.add(user)
    db.commit()
    db.refresh(user)
    return _user_dict(user)


@router.post("/eval/token", response_model=EvalTokenResponse)
def create_eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)):
    """Creates a fresh isolated user with the requested dietary/allergen profile and returns a Bearer token."""
    city = normalize_city_name(payload.city)
    lat, lng, default_addr = default_location_for_city(city)
    uid = f"eval_{uuid.uuid4().hex[:12]}"
    user = User(
        id=uid,
        email=f"{uid}@eval.twiggy.local",
        name=(payload.name or f"Eval User ({payload.diet})").strip(),
        password_hash=hash_password(uuid.uuid4().hex),
        city=city,
        address=(payload.address or default_addr).strip(),
        lat=lat,
        lng=lng,
        diet=payload.diet,
        allergens=normalize_allergens(payload.allergens),
        budget=int(payload.budget),
        is_eval=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, expires_days=7)
    return EvalTokenResponse(
        token=token,
        user_id=user.id,
        profile={
            "diet": user.diet,
            "allergens": user.allergens or [],
            "city": user.city,
            "budget": user.budget,
            "address": user.address,
        },
    )
