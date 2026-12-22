"""SSE Streaming Chat router for Twiggy Genie."""
from __future__ import annotations

import json
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

from ..db import get_db
from ..models import ChatMessage, User
from ..schemas import ChatRequest
from ..services.agent import run_agent_turn_stream
from ..services.auth import get_current_user


router = APIRouter(prefix="/api", tags=["agent"])


@router.get("/chat/history")
def get_chat_history(
    session_id: str = Query(default="default", max_length=64),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(ChatMessage)
        .filter(ChatMessage.user_id == user.id, ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at.asc())
        .limit(80)
        .all()
    )
    return {
        "session_id": session_id,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "tool_calls": m.tool_calls or [],
                "guardrail_events": m.guardrail_events or [],
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in rows
        ],
    }


@router.delete("/chat/history")
def clear_chat_history(
    session_id: str = Query(default="default", max_length=64),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(ChatMessage).filter(ChatMessage.user_id == user.id, ChatMessage.session_id == session_id).delete()
    db.commit()
    return {"cleared": True, "session_id": session_id}


@router.post("/chat")
async def chat_stream(
    payload: ChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    async def event_gen():
        async for ev in run_agent_turn_stream(
            db,
            user,
            payload.message.strip(),
            session_id=payload.session_id,
            weather_hint=payload.weather_hint,
            persist_history=True,
        ):
            yield {"event": ev["type"], "data": json.dumps(ev, default=str)}

    return EventSourceResponse(event_gen(), sep="\n")
