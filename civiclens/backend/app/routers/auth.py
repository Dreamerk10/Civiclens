from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Department, User
from ..schemas import DepartmentOut, LoginIn, ProfileUpdateIn, RegisterIn, TokenOut, UserOut
from ..security import create_access_token, hash_password, verify_password
from ..services.rewards import (
    POINTS_REFERRAL_BONUS,
    award_points,
    make_unique_referral_code,
)
from ..services.serializers import to_user_out

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=TokenOut, status_code=201)
def register(body: RegisterIn, db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")

    referrer: User | None = None
    ref_code = (body.referral_code or "").strip().upper()
    if ref_code:
        referrer = db.scalar(select(User).where(User.referral_code == ref_code))
        if referrer is None:
            raise HTTPException(422, "Referral code not found")

    user = User(
        name=body.name.strip(),
        email=email,
        password_hash=hash_password(body.password),
        referral_code=make_unique_referral_code(db, body.name),
        referred_by_id=referrer.id if referrer else None,
        ward=body.ward.strip() or "Ward 9",
        city=body.city.strip() or "Raipur",
        state=body.state.strip() or "Chhattisgarh",
        segment=body.segment,
        org_name=body.org_name.strip(),
    )
    db.add(user)
    db.flush()

    if referrer is not None and not referrer.is_flagged:
        award_points(
            db,
            user=referrer,
            delta=POINTS_REFERRAL_BONUS,
            action_type="referral_bonus",
            source_type="user",
            source_id=user.id,
            description=f"Referral bonus: {user.name} joined CivicLens",
        )

    db.commit()
    db.refresh(user)
    return TokenOut(access_token=create_access_token(user.id), user=to_user_out(user))


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect email or password")
    return TokenOut(access_token=create_access_token(user.id), user=to_user_out(user))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return to_user_out(user)


@router.patch("/me", response_model=UserOut)
def update_me(body: ProfileUpdateIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if body.ward is not None:
        user.ward = body.ward.strip() or user.ward
    if body.city is not None:
        user.city = body.city.strip() or user.city
    if body.state is not None:
        user.state = body.state.strip() or user.state
    if body.segment is not None:
        user.segment = body.segment
    if body.org_name is not None:
        user.org_name = body.org_name.strip()
    if body.public_anonymous is not None:
        user.public_anonymous = body.public_anonymous
    db.commit()
    db.refresh(user)
    return to_user_out(user)


@router.get("/departments", response_model=list[DepartmentOut], tags=["meta"])
def departments(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.scalars(select(Department).order_by(Department.name)).all()
