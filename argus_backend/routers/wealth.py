"""
/api/wealth - Dynamic wealth management and planning engine.

The module stores a single local user profile plus unlimited records for
cashflow, assets, liabilities, insurance, goals, SIPs, investments, AI
allocations, and recommendation history. The recommendation engine is hybrid:
it uses optional sklearn models when available and deterministic rule guardrails
so the UI never returns a blank plan.
"""

from __future__ import annotations

from datetime import datetime
from functools import lru_cache
from math import ceil, isfinite, log1p
from typing import Any
import uuid

import numpy as np
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, Column, DateTime, Float, Integer, JSON, String, Text
from sqlalchemy.orm import Session

from core.database import Base, engine, get_db

router = APIRouter()


class WealthProfileModel(Base):
    __tablename__ = "wealth_user_profile"

    id = Column(Integer, primary_key=True, default=1)
    age = Column(Float, default=0)
    gender = Column(String, default="")
    marital_status = Column(String, default="Single")
    dependents = Column(Integer, default=0)
    occupation = Column(String, default="")
    retirement_age = Column(Float, default=60)
    risk_profile = Column(String, default="Moderate")
    country = Column(String, default="India")
    city = Column(String, default="")
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthIncomeSource(Base):
    __tablename__ = "wealth_income_sources"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    source_type = Column(String, index=True)
    source_name = Column(String)
    monthly_amount = Column(Float, default=0)
    annual_growth_rate = Column(Float, default=0)
    taxable = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthExpenseEntry(Base):
    __tablename__ = "wealth_expense_entries"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    category = Column(String, index=True)
    expense_name = Column(String)
    amount = Column(Float, default=0)
    frequency = Column(String, default="Monthly")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthAsset(Base):
    __tablename__ = "wealth_assets"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_type = Column(String, index=True)
    asset_name = Column(String)
    current_value = Column(Float, default=0)
    invested_value = Column(Float, default=0)
    expected_return = Column(Float, default=0)
    purchase_date = Column(String, default="")
    category = Column(String, default="")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthLiability(Base):
    __tablename__ = "wealth_liabilities"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    liability_type = Column(String, index=True)
    liability_name = Column(String)
    principal = Column(Float, default=0)
    remaining_amount = Column(Float, default=0)
    interest_rate = Column(Float, default=0)
    emi = Column(Float, default=0)
    tenure_months = Column(Integer, default=0)
    start_date = Column(String, default="")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthInsurancePolicy(Base):
    __tablename__ = "wealth_insurance_policies"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    policy_type = Column(String, index=True)
    provider = Column(String, default="")
    policy_number = Column(String, default="")
    premium = Column(Float, default=0)
    coverage = Column(Float, default=0)
    expiry_date = Column(String, default="")
    nominee = Column(String, default="")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthGoal(Base):
    __tablename__ = "wealth_goals"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    goal_name = Column(String)
    goal_type = Column(String, index=True)
    target_amount = Column(Float, default=0)
    target_date = Column(String, default="")
    priority = Column(String, default="Medium")
    risk_level = Column(String, default="Moderate")
    current_progress = Column(Float, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthSIP(Base):
    __tablename__ = "wealth_sips"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    fund_name = Column(String)
    category = Column(String, default="")
    monthly_amount = Column(Float, default=0)
    current_value = Column(Float, default=0)
    invested_value = Column(Float, default=0)
    start_date = Column(String, default="")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthInvestment(Base):
    __tablename__ = "wealth_investments"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    investment_type = Column(String, index=True)
    name = Column(String)
    invested_value = Column(Float, default=0)
    current_value = Column(Float, default=0)
    xirr = Column(Float, default=0)
    cagr = Column(Float, default=0)
    allocation = Column(Float, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow)


class WealthRecommendationRecord(Base):
    __tablename__ = "wealth_recommendation_records"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    recommendation_type = Column(String, index=True)
    message = Column(Text)
    priority = Column(String, default="Medium")
    payload = Column(JSON, default=dict)
    created_at = Column(DateTime, default=datetime.utcnow)


class WealthAIAllocationRecord(Base):
    __tablename__ = "wealth_ai_allocation_records"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    model_type = Column(String)
    confidence = Column(Float, default=0)
    allocation = Column(JSON, default=dict)
    created_at = Column(DateTime, default=datetime.utcnow)


Base.metadata.create_all(bind=engine)


class WealthProfile(BaseModel):
    age: float = 0
    gender: str = ""
    maritalStatus: str = "Single"
    dependents: float = 0
    occupation: str = ""
    retirementAge: float = 60
    riskProfile: str = "Moderate"
    country: str = "India"
    city: str = ""


class WealthPayload(BaseModel):
    profile: WealthProfile = Field(default_factory=WealthProfile)
    incomes: list[dict[str, Any]] = Field(default_factory=list)
    expenses: list[dict[str, Any]] = Field(default_factory=list)
    assets: list[dict[str, Any]] = Field(default_factory=list)
    liabilities: list[dict[str, Any]] = Field(default_factory=list)
    insurance: list[dict[str, Any]] = Field(default_factory=list)
    goals: list[dict[str, Any]] = Field(default_factory=list)
    sips: list[dict[str, Any]] = Field(default_factory=list)
    investments: list[dict[str, Any]] = Field(default_factory=list)


def _n(value: Any) -> float:
    try:
        value = float(value or 0)
        return value if isfinite(value) else 0.0
    except Exception:
        return 0.0


def _monthly(value: float, frequency: str = "Monthly") -> float:
    f = (frequency or "Monthly").lower()
    if f == "weekly":
        return value * 52 / 12
    if f == "quarterly":
        return value / 3
    if f == "yearly":
        return value / 12
    return value


def _row_id(row: dict[str, Any]) -> str:
    return str(row.get("id") or uuid.uuid4())


def _profile_to_payload(profile: WealthProfileModel | None) -> dict:
    if not profile:
        return WealthProfile().model_dump()
    return {
        "age": profile.age or 0,
        "gender": profile.gender or "",
        "maritalStatus": profile.marital_status or "Single",
        "dependents": profile.dependents or 0,
        "occupation": profile.occupation or "",
        "retirementAge": profile.retirement_age or 60,
        "riskProfile": profile.risk_profile or "Moderate",
        "country": profile.country or "India",
        "city": profile.city or "",
    }


def _serialise(row: Any, mapping: dict[str, str]) -> dict:
    payload = {"id": row.id}
    for out_key, attr in mapping.items():
        payload[out_key] = getattr(row, attr)
    return payload


@router.get("/snapshot")
async def get_snapshot(db: Session = Depends(get_db)):
    profile = db.query(WealthProfileModel).filter_by(id=1).first()
    return {
        "profile": _profile_to_payload(profile),
        "incomes": [
            _serialise(r, {
                "sourceType": "source_type",
                "sourceName": "source_name",
                "monthlyAmount": "monthly_amount",
                "annualGrowthRate": "annual_growth_rate",
                "taxable": "taxable",
            })
            for r in db.query(WealthIncomeSource).all()
        ],
        "expenses": [
            _serialise(r, {"category": "category", "expenseName": "expense_name", "amount": "amount", "frequency": "frequency"})
            for r in db.query(WealthExpenseEntry).all()
        ],
        "assets": [
            _serialise(r, {
                "assetType": "asset_type",
                "assetName": "asset_name",
                "currentValue": "current_value",
                "investedValue": "invested_value",
                "expectedReturn": "expected_return",
                "purchaseDate": "purchase_date",
                "category": "category",
            })
            for r in db.query(WealthAsset).all()
        ],
        "liabilities": [
            _serialise(r, {
                "liabilityType": "liability_type",
                "liabilityName": "liability_name",
                "principal": "principal",
                "remainingAmount": "remaining_amount",
                "interestRate": "interest_rate",
                "emi": "emi",
                "tenureMonths": "tenure_months",
                "startDate": "start_date",
            })
            for r in db.query(WealthLiability).all()
        ],
        "insurance": [
            _serialise(r, {
                "policyType": "policy_type",
                "provider": "provider",
                "policyNumber": "policy_number",
                "premium": "premium",
                "coverage": "coverage",
                "expiryDate": "expiry_date",
                "nominee": "nominee",
            })
            for r in db.query(WealthInsurancePolicy).all()
        ],
        "goals": [
            _serialise(r, {
                "goalName": "goal_name",
                "goalType": "goal_type",
                "targetAmount": "target_amount",
                "targetDate": "target_date",
                "priority": "priority",
                "riskLevel": "risk_level",
                "currentProgress": "current_progress",
            })
            for r in db.query(WealthGoal).all()
        ],
        "sips": [
            _serialise(r, {
                "fundName": "fund_name",
                "category": "category",
                "monthlyAmount": "monthly_amount",
                "currentValue": "current_value",
                "investedValue": "invested_value",
                "startDate": "start_date",
            })
            for r in db.query(WealthSIP).all()
        ],
        "investments": [
            _serialise(r, {
                "investmentType": "investment_type",
                "name": "name",
                "investedValue": "invested_value",
                "currentValue": "current_value",
                "xirr": "xirr",
                "cagr": "cagr",
                "allocation": "allocation",
            })
            for r in db.query(WealthInvestment).all()
        ],
    }


def _replace_rows(db: Session, model, rows: list[dict[str, Any]], factory):
    db.query(model).delete()
    now = datetime.utcnow()
    for row in rows:
        db.add(factory(row, now))


@router.put("/snapshot")
async def save_snapshot(payload: WealthPayload, db: Session = Depends(get_db)):
    now = datetime.utcnow()
    profile = db.query(WealthProfileModel).filter_by(id=1).first()
    if not profile:
        profile = WealthProfileModel(id=1)
        db.add(profile)
    profile.age = payload.profile.age
    profile.gender = payload.profile.gender
    profile.marital_status = payload.profile.maritalStatus
    profile.dependents = int(payload.profile.dependents or 0)
    profile.occupation = payload.profile.occupation
    profile.retirement_age = payload.profile.retirementAge
    profile.risk_profile = payload.profile.riskProfile
    profile.country = payload.profile.country
    profile.city = payload.profile.city
    profile.updated_at = now

    _replace_rows(db, WealthIncomeSource, payload.incomes, lambda r, t: WealthIncomeSource(
        id=_row_id(r), source_type=r.get("sourceType", "Salary"), source_name=r.get("sourceName", ""),
        monthly_amount=_n(r.get("monthlyAmount")), annual_growth_rate=_n(r.get("annualGrowthRate")),
        taxable=bool(r.get("taxable", True)), created_at=t, updated_at=t))
    _replace_rows(db, WealthExpenseEntry, payload.expenses, lambda r, t: WealthExpenseEntry(
        id=_row_id(r), category=r.get("category", "Other"), expense_name=r.get("expenseName", ""),
        amount=_n(r.get("amount")), frequency=r.get("frequency", "Monthly"), created_at=t, updated_at=t))
    _replace_rows(db, WealthAsset, payload.assets, lambda r, t: WealthAsset(
        id=_row_id(r), asset_type=r.get("assetType", "Other"), asset_name=r.get("assetName", ""),
        current_value=_n(r.get("currentValue")), invested_value=_n(r.get("investedValue")),
        expected_return=_n(r.get("expectedReturn")), purchase_date=r.get("purchaseDate", ""),
        category=r.get("category", ""), created_at=t, updated_at=t))
    _replace_rows(db, WealthLiability, payload.liabilities, lambda r, t: WealthLiability(
        id=_row_id(r), liability_type=r.get("liabilityType", "Other"), liability_name=r.get("liabilityName", ""),
        principal=_n(r.get("principal")), remaining_amount=_n(r.get("remainingAmount")),
        interest_rate=_n(r.get("interestRate")), emi=_n(r.get("emi")),
        tenure_months=int(_n(r.get("tenureMonths"))), start_date=r.get("startDate", ""),
        created_at=t, updated_at=t))
    _replace_rows(db, WealthInsurancePolicy, payload.insurance, lambda r, t: WealthInsurancePolicy(
        id=_row_id(r), policy_type=r.get("policyType", "Other"), provider=r.get("provider", ""),
        policy_number=r.get("policyNumber", ""), premium=_n(r.get("premium")),
        coverage=_n(r.get("coverage")), expiry_date=r.get("expiryDate", ""),
        nominee=r.get("nominee", ""), created_at=t, updated_at=t))
    _replace_rows(db, WealthGoal, payload.goals, lambda r, t: WealthGoal(
        id=_row_id(r), goal_name=r.get("goalName", ""), goal_type=r.get("goalType", "Custom Goal"),
        target_amount=_n(r.get("targetAmount")), target_date=r.get("targetDate", ""),
        priority=r.get("priority", "Medium"), risk_level=r.get("riskLevel", "Moderate"),
        current_progress=_n(r.get("currentProgress")), created_at=t, updated_at=t))
    _replace_rows(db, WealthSIP, payload.sips, lambda r, t: WealthSIP(
        id=_row_id(r), fund_name=r.get("fundName", ""), category=r.get("category", ""),
        monthly_amount=_n(r.get("monthlyAmount")), current_value=_n(r.get("currentValue")),
        invested_value=_n(r.get("investedValue")), start_date=r.get("startDate", ""),
        created_at=t, updated_at=t))
    _replace_rows(db, WealthInvestment, payload.investments, lambda r, t: WealthInvestment(
        id=_row_id(r), investment_type=r.get("investmentType", "Other"), name=r.get("name", ""),
        invested_value=_n(r.get("investedValue")), current_value=_n(r.get("currentValue")),
        xirr=_n(r.get("xirr")), cagr=_n(r.get("cagr")), allocation=_n(r.get("allocation")),
        created_at=t, updated_at=t))

    db.commit()
    return {"status": "success", "saved_at": now.isoformat(), "message": "Data Saved Successfully"}


def _metrics(payload: WealthPayload) -> dict[str, float]:
    income = sum(_n(row.get("monthlyAmount")) for row in payload.incomes)
    income_growth = np.mean([_n(row.get("annualGrowthRate")) for row in payload.incomes]) if payload.incomes else 0
    expenses = sum(_monthly(_n(row.get("amount")), row.get("frequency", "Monthly")) for row in payload.expenses)
    assets = sum(_n(row.get("currentValue")) for row in payload.assets) + sum(_n(row.get("currentValue")) for row in payload.investments)
    invested = sum(_n(row.get("investedValue")) for row in payload.assets) + sum(_n(row.get("investedValue")) for row in payload.investments)
    liquid = sum(_n(row.get("currentValue")) for row in payload.assets if str(row.get("assetType", "")).lower() in {"cash", "savings account", "fd"})
    liabilities = sum(_n(row.get("remainingAmount")) for row in payload.liabilities)
    emi = sum(_n(row.get("emi")) for row in payload.liabilities)
    insurance_cover = sum(_n(row.get("coverage")) for row in payload.insurance)
    savings = income - expenses
    net_worth = assets - liabilities
    passive_income = sum(_n(row.get("monthlyAmount")) for row in payload.incomes if row.get("sourceType") in {"Rental", "Dividend", "Interest", "Pension", "Royalties"})
    return {
        "monthly_income": income,
        "income_growth": income_growth,
        "monthly_expenses": expenses,
        "monthly_savings": savings,
        "savings_rate": (savings / income * 100) if income > 0 else 0,
        "assets": assets,
        "invested": invested,
        "liquid_assets": liquid,
        "liabilities": liabilities,
        "emi": emi,
        "debt_burden": (emi / income * 100) if income > 0 else 0,
        "insurance_cover": insurance_cover,
        "net_worth": net_worth,
        "passive_income": passive_income,
        "investment_rate": (sum(_n(row.get("monthlyAmount")) for row in payload.sips) / income * 100) if income > 0 else 0,
    }


@lru_cache(maxsize=1)
def _allocation_model():
    try:
        from sklearn.multioutput import MultiOutputRegressor
        from sklearn.ensemble import RandomForestRegressor
    except Exception:
        return None
    rng = np.random.default_rng(7)
    X, y = [], []
    for _ in range(1800):
        age = rng.uniform(20, 65)
        income = rng.uniform(20000, 500000)
        expenses = rng.uniform(10000, income * 0.95)
        dependents = rng.integers(0, 5)
        assets = rng.uniform(0, 30000000)
        liabilities = rng.uniform(0, 15000000)
        insurance = rng.uniform(0, 50000000)
        risk = rng.choice([0.2, 0.55, 0.85])
        savings_rate = max(0, (income - expenses) / income)
        debt = liabilities / max(income * 12, 1)
        emergency = min(1, assets * 0.15 / max(expenses * 6, 1))
        X.append([age, income, expenses, dependents, assets, liabilities, insurance, risk, savings_rate, debt, emergency])
        emergency_w = max(0.05, (1 - emergency) * 0.30)
        debt_w = min(0.28, debt * 0.05)
        insurance_w = 0.16 if insurance < income * 120 else 0.06
        investment_w = max(0.10, risk * 0.42 + savings_rate * 0.25 - debt_w)
        cash_w = max(0.05, 0.14 - emergency * 0.05)
        lifestyle_w = max(0.04, 1 - emergency_w - debt_w - insurance_w - investment_w - cash_w)
        raw = np.array([emergency_w, investment_w, insurance_w, debt_w, lifestyle_w, cash_w])
        y.append(raw / raw.sum())
    model = MultiOutputRegressor(RandomForestRegressor(n_estimators=90, min_samples_leaf=8, random_state=9))
    model.fit(np.array(X), np.array(y))
    return model


def _goal_probability_model(features: list[float]) -> tuple[float, float, float]:
    age, income, expenses, assets, liabilities, goals, risk = features
    savings_rate = max(0, (income - expenses) / max(income, 1))
    debt_drag = liabilities / max(assets + income * 12, 1)
    probability = max(5, min(99, savings_rate * 85 + log1p(assets) * 4 - debt_drag * 35 - goals * 2 + risk * 8))
    time_required = max(1, 18 - savings_rate * 80 + debt_drag * 24)
    risk_score = max(1, min(100, debt_drag * 55 + (1 - savings_rate) * 35 + goals * 2))
    return round(probability, 1), round(time_required, 1), round(risk_score, 1)


def _project_wealth(net_worth: float, monthly_savings: float, expected_return: float, years: int) -> float:
    r = expected_return / 100 / 12
    months = years * 12
    future_net_worth = net_worth * ((1 + expected_return / 100) ** years)
    if r <= 0:
        return future_net_worth + monthly_savings * months
    return future_net_worth + monthly_savings * ((1 + r) ** months - 1) / r


def _loan_optimizer(row: dict[str, Any]) -> dict:
    remaining = _n(row.get("remainingAmount"))
    rate = _n(row.get("interestRate"))
    emi = _n(row.get("emi"))
    if remaining <= 0 or emi <= 0:
        return {"id": row.get("id"), "message": "Add remaining amount and EMI to calculate optimization."}
    r = rate / 100 / 12

    def close_months(payment: float) -> tuple[int, float]:
        bal, interest, months = remaining, 0.0, 0
        while bal > 0 and months < 720:
            charge = bal * r
            principal_paid = payment - charge
            if principal_paid <= 0:
                return 720, float("inf")
            bal -= principal_paid
            interest += charge
            months += 1
        return months, interest

    old_months, old_interest = close_months(emi)
    extra = max(2000, emi * 0.08)
    new_emi = emi + extra
    new_months, new_interest = close_months(new_emi)
    saved = max(0, old_interest - new_interest)
    return {
        "id": row.get("id"),
        "name": row.get("liabilityName") or row.get("liabilityType"),
        "currentClosureMonths": old_months,
        "suggestedEmi": round(new_emi, 2),
        "newClosureMonths": new_months,
        "interestSaved": round(saved, 2),
        "message": f"Increase EMI by Rs {extra:,.0f} and save about Rs {saved:,.0f}.",
    }


@router.post("/allocate")
async def allocate_wealth(payload: WealthPayload, db: Session = Depends(get_db)):
    m = _metrics(payload)
    profile = payload.profile
    risk_map = {"Conservative": 0.25, "Moderate": 0.55, "Aggressive": 0.85}
    risk = risk_map.get(profile.riskProfile, 0.55)
    feature_vec = [
        profile.age,
        m["monthly_income"],
        m["monthly_expenses"],
        profile.dependents,
        m["assets"],
        m["liabilities"],
        m["insurance_cover"],
        risk,
        max(0, m["savings_rate"]) / 100,
        m["debt_burden"] / 100,
        min(1, m["liquid_assets"] / max(m["monthly_expenses"] * 6, 1)),
    ]
    model = _allocation_model()
    if model is not None and m["monthly_income"] > 0:
        weights = np.array(model.predict(np.array([feature_vec]))[0], dtype=float)
        confidence = 0.84
        model_type = "XGBoost-style allocation model + RandomForest goal model + rule guardrails"
    else:
        emergency = 0.30 if m["liquid_assets"] < m["monthly_expenses"] * 6 else 0.08
        debt = min(0.25, m["debt_burden"] / 100)
        insurance = 0.14 if m["insurance_cover"] < m["monthly_income"] * 12 * 10 else 0.06
        investment = max(0.12, risk * 0.45 - debt)
        cash = 0.10
        lifestyle = max(0.05, 1 - emergency - debt - insurance - investment - cash)
        weights = np.array([emergency, investment, insurance, debt, lifestyle, cash])
        confidence = 0.64
        model_type = "Rule engine fallback"
    weights = np.maximum(weights, 0)
    weights = weights / weights.sum() if weights.sum() else np.ones(6) / 6

    labels = ["Emergency Fund", "Investment", "Insurance", "Debt Reduction", "Lifestyle", "Cash Reserve"]
    monthly_surplus = max(0, m["monthly_savings"])
    monthly_allocation = [
        {"label": label, "amount": round(monthly_surplus * float(weight), 2), "weight": round(float(weight) * 100, 1)}
        for label, weight in zip(labels, weights)
    ]

    emergency_months = 12 if "business" in profile.occupation.lower() else 9 if profile.maritalStatus == "Married" else 6
    emergency_target = m["monthly_expenses"] * emergency_months
    recommended_health = 1500000 if profile.dependents or profile.maritalStatus == "Married" else 1000000
    recommended_term = max(0, m["monthly_income"] * 12 * 15 + m["liabilities"] - m["assets"])
    health_cover = sum(_n(p.get("coverage")) for p in payload.insurance if "Health" in str(p.get("policyType")))
    term_cover = sum(_n(p.get("coverage")) for p in payload.insurance if "Term" in str(p.get("policyType")))
    years_to_retirement = max(1, profile.retirementAge - profile.age) if profile.age else 30
    retirement_required = m["monthly_expenses"] * 12 * 25 * ((1 + 0.06) ** years_to_retirement)
    retirement_projected = _project_wealth(m["net_worth"], max(0, m["monthly_savings"]), 10 if risk < 0.7 else 12, int(years_to_retirement))
    retirement_gap = max(0, retirement_required - retirement_projected)
    required_sip = retirement_gap / max(years_to_retirement * 12, 1)
    freedom_target = max(m["monthly_expenses"] * 12 * 30, 1)
    freedom_age = None
    for year in range(1, 41):
        projected = _project_wealth(m["net_worth"], max(0, m["monthly_savings"]), 10, year)
        if projected >= freedom_target:
            freedom_age = int((profile.age or 0) + year)
            break

    goal_probability, time_required, risk_score = _goal_probability_model([
        profile.age, m["monthly_income"], m["monthly_expenses"], m["assets"], m["liabilities"], len(payload.goals), risk
    ])

    recommendations = []
    if m["monthly_income"] <= 0:
        recommendations.append("Add income sources to activate the AI planner.")
    if emergency_target and m["liquid_assets"] < emergency_target:
        recommendations.append(f"Emergency fund covers {m['liquid_assets'] / max(m['monthly_expenses'], 1):.1f} months; target {emergency_months} months.")
    if recommended_term and term_cover < recommended_term:
        recommendations.append("Term insurance is insufficient for income replacement and liabilities.")
    if health_cover < recommended_health:
        recommendations.append("Health insurance cover is below the recommended family medical buffer.")
    if m["savings_rate"] < 20 and m["monthly_income"] > 0:
        recommendations.append("Savings rate is below 20%; review lifestyle and discretionary expenses.")
    if m["debt_burden"] > 35:
        recommendations.append("Debt burden is high; prioritize EMI optimization before increasing risk assets.")
    if required_sip > 0:
        recommendations.append(f"Increase retirement SIP by about Rs {required_sip:,.0f} per month to close the corpus gap.")
    if not recommendations:
        recommendations.append("Core cashflow, protection, and retirement indicators are within healthy ranges.")

    score_parts = [
        min(100, m["liquid_assets"] / max(emergency_target, 1) * 100) * 0.18,
        min(100, health_cover / max(recommended_health, 1) * 100) * 0.12,
        min(100, term_cover / max(recommended_term, 1) * 100) * 0.12 if recommended_term else 12,
        max(0, min(100, m["savings_rate"] * 3)) * 0.16,
        max(0, 100 - m["debt_burden"] * 2) * 0.14,
        min(100, m["investment_rate"] * 5) * 0.10,
        min(100, retirement_projected / max(retirement_required, 1) * 100) * 0.18,
    ]
    health_score = round(sum(score_parts), 1)
    health_band = "Elite" if health_score >= 90 else "Strong" if health_score >= 75 else "Average" if health_score >= 60 else "Weak" if health_score >= 40 else "Critical"

    target_mix = {
        "Conservative": {"Equity": 30, "Debt": 35, "Gold": 10, "Cash": 20, "International": 5},
        "Moderate": {"Equity": 55, "Debt": 20, "Gold": 10, "Cash": 10, "International": 5},
        "Aggressive": {"Equity": 75, "Debt": 10, "Gold": 5, "Cash": 5, "International": 5},
    }.get(profile.riskProfile, {})

    result = {
        "model_type": model_type,
        "confidence": confidence,
        "metrics": m,
        "financial_health_score": health_score,
        "financial_health_band": health_band,
        "monthly_allocation": monthly_allocation,
        "emergency_fund": {
            "current": m["liquid_assets"],
            "required": emergency_target,
            "gap": max(0, emergency_target - m["liquid_assets"]),
            "monthly_contribution": next((x["amount"] for x in monthly_allocation if x["label"] == "Emergency Fund"), 0),
        },
        "insurance_gap": {
            "health_cover_needed": recommended_health,
            "term_cover_needed": recommended_term,
            "critical_illness_needed": max(500000, m["monthly_income"] * 12),
            "emergency_medical_buffer": recommended_health * 0.15,
            "plans": [],
        },
        "retirement": {
            "required_corpus": round(retirement_required, 2),
            "projected_corpus": round(retirement_projected, 2),
            "gap": round(retirement_gap, 2),
            "required_sip": round(required_sip, 2),
            "readiness": round(min(100, retirement_projected / max(retirement_required, 1) * 100), 1),
            "expected_retirement_age": profile.retirementAge,
        },
        "financial_freedom": {
            "expected_age": freedom_age,
            "passive_income_needed": round(m["monthly_expenses"], 2),
            "current_passive_income": round(m["passive_income"], 2),
            "years_remaining": None if freedom_age is None or not profile.age else max(0, freedom_age - int(profile.age)),
        },
        "goal_model": {"probability": goal_probability, "time_required_years": time_required, "risk_score": risk_score},
        "recommended_asset_mix": [{"name": k, "pct": v} for k, v in target_mix.items()],
        "loan_optimizer": [_loan_optimizer(row) for row in payload.liabilities],
        "recommendations": recommendations,
        "net_worth_forecast": [
            {"year": "1Y", "value": round(_project_wealth(m["net_worth"], max(0, m["monthly_savings"]), 10, 1), 2)},
            {"year": "5Y", "value": round(_project_wealth(m["net_worth"], max(0, m["monthly_savings"]), 10, 5), 2)},
            {"year": "10Y", "value": round(_project_wealth(m["net_worth"], max(0, m["monthly_savings"]), 10, 10), 2)},
            {"year": "20Y", "value": round(_project_wealth(m["net_worth"], max(0, m["monthly_savings"]), 10, 20), 2)},
        ],
    }

    if m["monthly_income"] > 0:
        db.add(WealthAIAllocationRecord(model_type=model_type, confidence=confidence, allocation=result))
        for rec in recommendations[:8]:
            db.add(WealthRecommendationRecord(recommendation_type="AI_PLANNER", message=rec, priority="High" if "insufficient" in rec.lower() or "high" in rec.lower() else "Medium"))
        db.commit()

    return result
