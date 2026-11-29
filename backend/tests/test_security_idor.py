from tests.conftest import auth_header, write_bursts


def test_workspace_cannot_read_update_or_delete_other_dog(client, user_a, user_b):
    created = client.post(
        "/api/dogs",
        headers=auth_header(user_a["token"]),
        json={"name": "Nala", "breed": "Mix"},
    )
    assert created.status_code == 201
    dog_id = created.json()["id"]

    assert client.get(f"/api/dogs/{dog_id}", headers=auth_header(user_b["token"])).status_code == 404
    assert client.patch(
        f"/api/dogs/{dog_id}",
        headers=auth_header(user_b["token"]),
        json={"name": "Hijacked"},
    ).status_code == 404
    assert client.delete(f"/api/dogs/{dog_id}", headers=auth_header(user_b["token"])).status_code == 404

    listed = client.get("/api/dogs", headers=auth_header(user_b["token"]))
    assert listed.status_code == 200
    assert listed.json() == []


def test_x_user_id_header_is_ignored(client, user_a, user_b):
    client.post(
        "/api/dogs",
        headers=auth_header(user_b["token"]),
        json={"name": "WorkspaceB_Dog", "breed": "Beagle"},
    )
    headers = auth_header(user_a["token"])
    headers["X-User-Id"] = user_b["user"]["id"]
    dogs_a = client.get("/api/dogs", headers=headers)
    assert dogs_a.status_code == 200
    assert all(d["name"] != "WorkspaceB_Dog" for d in dogs_a.json())


def test_workspace_cannot_fetch_or_delete_other_recording_media(client, user_a, user_b, tmp_path):
    wav = write_bursts(tmp_path / "barks.wav")
    with wav.open("rb") as fh:
        res = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["token"]),
            files={"file": ("barks.wav", fh, "audio/wav")},
        )
    assert res.status_code == 200, res.text
    rec_id = res.json()["id"]

    assert client.get(f"/api/recordings/{rec_id}/media/processed", headers=auth_header(user_b["token"])).status_code == 404
    assert client.get(f"/api/recordings/{rec_id}/spectrogram-data", headers=auth_header(user_b["token"])).status_code == 404
    assert client.get(f"/api/recordings/{rec_id}", headers=auth_header(user_b["token"])).status_code == 404
    assert client.delete(f"/api/recordings/{rec_id}", headers=auth_header(user_b["token"])).status_code == 404


def test_delete_workspace_purges_all_dogs_recordings_and_media(client, user_a, tmp_path):
    dog_res = client.post(
        "/api/dogs",
        headers=auth_header(user_a["token"]),
        json={"name": "Rex", "breed": "Boxer"},
    )
    assert dog_res.status_code == 201
    dog_id = dog_res.json()["id"]

    wav = write_bursts(tmp_path / "rex.wav")
    with wav.open("rb") as fh:
        rec_res = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["token"]),
            data={"dog_id": dog_id},
            files={"file": ("rex.wav", fh, "audio/wav")},
        )
    assert rec_res.status_code == 200
    rec_id = rec_res.json()["id"]

    del_res = client.delete("/api/workspace", headers=auth_header(user_a["token"]))
    assert del_res.status_code == 200
    assert del_res.json()["ok"] is True

    assert client.get("/api/dogs", headers=auth_header(user_a["token"])).json() == []
    assert client.get("/api/recordings", headers=auth_header(user_a["token"])).json() == []
    assert client.get(f"/api/recordings/{rec_id}/media/processed", headers=auth_header(user_a["token"])).status_code == 404
