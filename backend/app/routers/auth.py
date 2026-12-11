"""/api/auth and /api/users"""
from __future__ import annotations

from fastapi import APIRouter, Body, Depends, Response

from .. import auth as svc
from ..db import Db, get_db
from ..schemas import (ChangePasswordRequest, ForgotRequest, LanguageRequest, LoginRequest, RegisterRequest,
                       ResetRequest, UserCreate, UserUpdate)
from ..security import AuthUser, current_user, require_perm as P

router = APIRouter(prefix="/api/auth", tags=["auth"])
users = APIRouter(prefix="/api/users", tags=["users"])


@router.post("/login")
def login(r: LoginRequest, db: Db = Depends(get_db)):
    return svc.login(db, r.email, r.password)


@router.post("/register", status_code=201)
def register(r: RegisterRequest, db: Db = Depends(get_db)):
    return svc.register(db, r.email, r.fullName, r.password, r.language)


@router.post("/logout", status_code=204)
def logout(user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    svc.logout(db, user)
    return Response(status_code=204)


@router.post("/forgot-password")
def forgot(r: ForgotRequest, db: Db = Depends(get_db)):
    token = svc.forgot_password(db, r.email)
    body = {"message": "If the account exists, a reset link has been sent."}
    if token:
        body["demoResetToken"] = token
    return body


@router.post("/reset-password", status_code=204)
def reset(r: ResetRequest, db: Db = Depends(get_db)):
    svc.reset_password(db, r.token, r.newPassword)
    return Response(status_code=204)


@router.post("/change-password", status_code=204)
def change(r: ChangePasswordRequest, user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    svc.change_password(db, user, r.currentPassword, r.newPassword)
    return Response(status_code=204)


@router.get("/me")
def me(user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    return svc.me(db, user)


@router.put("/me/language")
def language(r: LanguageRequest, user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    return svc.set_language(db, user, r.language)


@router.get("/me/preferences")
def get_prefs(user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    return svc.me(db, user)["preferences"]


@router.put("/me/preferences")
def put_prefs(prefs: dict = Body(...), user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    return svc.set_preferences(db, user, prefs)["preferences"]


@users.get("")
def list_users(_: AuthUser = Depends(P("users.manage")), db: Db = Depends(get_db)):
    return svc.list_users(db)


@users.post("", status_code=201)
def create_user(r: UserCreate, user: AuthUser = Depends(P("users.manage")), db: Db = Depends(get_db)):
    return svc.create_user(db, user, r.email, r.fullName, r.password, r.role)


@users.put("/{user_id}")
def update_user(user_id: int, r: UserUpdate, user: AuthUser = Depends(P("users.manage")), db: Db = Depends(get_db)):
    return svc.update_user(db, user, user_id, r.fullName, r.role, r.enabled)


@users.delete("/{user_id}", status_code=204)
def delete_user(user_id: int, user: AuthUser = Depends(P("users.manage")), db: Db = Depends(get_db)):
    svc.delete_user(db, user, user_id)
    return Response(status_code=204)
