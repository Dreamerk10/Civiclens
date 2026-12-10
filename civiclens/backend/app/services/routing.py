"""Turns a model prediction into a department assignment."""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Category, Department
from .classifier import ClassifierResult

TRIAGE_CODE = "TRIAGE"


@dataclass
class RoutingDecision:
    category: Category
    department: Department
    confidence: float
    needs_triage: bool


def triage_department(db: Session) -> Department:
    return db.execute(select(Department).where(Department.code == TRIAGE_CODE)).scalar_one()


def route(db: Session, result: ClassifierResult) -> RoutingDecision:
    """Pick the category/department for the top prediction.

    Low confidence (or an untrained model) sends the report to the Citizen Services
    triage desk instead of guessing — a human then re-routes it.
    """
    s = get_settings()
    cats = {c.key: c for c in db.execute(select(Category)).scalars()}
    top = next((p for p in result.predictions if p.key in cats), None)
    if top is None:
        top_cat = cats["other"]
        return RoutingDecision(top_cat, triage_department(db), 0.0, True)

    category = cats[top.key]
    needs_triage = (not result.model_ready) or top.confidence < s.min_confidence or top.key == "other"
    department = triage_department(db) if needs_triage else category.department
    return RoutingDecision(category, department, top.confidence, needs_triage)
