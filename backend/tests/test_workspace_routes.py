from __future__ import annotations

import uuid
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app import deps
from app.models import Dog
from app.routers.recordings import _dog_profile_summary
from app.routers import analytics as analytics_router
from tests.conftest import auth_header


def test_workspace_provisioning_supports_legacy_not_null_user_columns():
    legacy_engine = create_engine("sqlite://")
    with legacy_engine.begin() as conn:
        conn.exec_driver_sql(
            """
            CREATE TABLE users (
                id VARCHAR(36) NOT NULL PRIMARY KEY,
                email VARCHAR(320) NOT NULL UNIQUE,
                password_hash VARCHAR(200) NOT NULL,
                name VARCHAR(120) NOT NULL,
                created_at DATETIME,
                updated_at DATETIME
            )
            """
        )

    workspace_id = str(uuid.uuid4())
    with Session(legacy_engine) as session:
        user = deps.get_current_user(workspace_id=workspace_id, db=session)
        assert user.id == workspace_id
        assert user.email.endswith("@workspace.local")
        assert user.password_hash == "!"
        assert deps.get_current_user(workspace_id=workspace_id, db=session).id == workspace_id
    legacy_engine.dispose()


def test_dog_profile_crud_persists_photos_and_partial_updates(client, user_a):
    headers = auth_header(user_a["workspace_key"])
    created = client.post(
        "/api/dogs",
        headers=headers,
        json={
            "name": "Milo",
            "breed": "Mixed",
            "age_years": 4.5,
            "weight_kg": 18.2,
            "avatar_url": "/assets/dogs/milo.webp",
            "breed_photo_key": "mixed-breed",
        },
    )
    assert created.status_code == 201, created.text
    dog = created.json()
    dog_id = dog["id"]
    assert dog["age_years"] == 4.5
    assert dog["weight_kg"] == 18.2
    assert dog["avatar_url"] == "/assets/dogs/milo.webp"
    assert dog["breed_photo_key"] == "mixed-breed"

    patched = client.patch(f"/api/dogs/{dog_id}", headers=headers, json={"age_years": 5.0})
    assert patched.status_code == 200, patched.text
    assert patched.json()["name"] == "Milo"
    assert patched.json()["breed"] == "Mixed"
    assert patched.json()["age_years"] == 5.0
    assert patched.json()["avatar_url"] == "/assets/dogs/milo.webp"
    assert client.get("/api/dogs", headers=headers).json()[0]["weight_kg"] == 18.2

    assert client.delete(f"/api/dogs/{dog_id}", headers=headers).status_code == 200
    assert client.get("/api/dogs", headers=headers).json() == []


def test_recording_dog_summary_includes_portrait_references():
    dog = Dog(
        id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        name="Milo",
        breed="Siberian Husky",
        sex="male",
        avatar_url="/assets/dogs/milo.webp",
        breed_photo_key="milo-local-photo",
    )

    summary = _dog_profile_summary(dog)

    assert summary["avatar_url"] == "/assets/dogs/milo.webp"
    assert summary["breed_photo_key"] == "milo-local-photo"


def test_requested_route_aliases_use_workspace_isolation(client, user_a, monkeypatch):
    repo_data = Path(__file__).resolve().parents[2] / "data"
    monkeypatch.setattr(analytics_router, "DATA_DIR", repo_data)
    headers = auth_header(user_a["workspace_key"])
    assert client.get("/api/health").status_code == 200
    analytics_summary = client.get("/api/analytics", headers=headers).json()
    assert analytics_summary == client.get(
        "/api/analytics/summary", headers=headers
    ).json()
    benchmark = analytics_summary["offline_benchmark"]
    assert benchmark["balanced_accuracy"] == 0.9226
    assert benchmark["clip_count"] == 740
    assert benchmark["dog_count"] == 418
    assert benchmark["fold_count"] == 5
    assert benchmark["dog_disjoint"] is True
    assert client.get("/api/experiments", headers=headers).json() == client.get(
        "/api/experiments/metrics", headers=headers
    ).json()
    assert client.get("/api/recordings", headers=headers).json() == []

    response = client.post("/api/communicate", headers=headers, json={"text": "come here"})
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "ok"
