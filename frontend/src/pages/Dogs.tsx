import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { api, apiCached } from "../api";
import type { Dog } from "../api";
import DogPortrait from "../components/DogPortrait";
import { deleteLocalDogPhoto, saveLocalDogPhoto } from "../localMedia";

const POPULAR_BREEDS = [
  "Golden Retriever",
  "American Pit Bull Terrier",
  "German Shepherd",
  "Labrador Retriever",
  "Siberian Husky",
  "Indian Pariah Dog (Indie)",
  "Beagle",
  "Rottweiler",
  "Pug",
  "Chihuahua",
];

export default function Dogs() {
  const [dogs, setDogs] = useState<Dog[]>([]);
  const [name, setName] = useState("");
  const [breed, setBreed] = useState("");
  const [sex, setSex] = useState<"male" | "female">("male");
  const [age, setAge] = useState("");
  const [weight, setWeight] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function load() {
    try {
      const list = await api<Dog[]>("/api/dogs");
      setDogs(list || []);
    } catch (e: any) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    if (!photoPreviewUrl) return undefined;
    return () => URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  useEffect(() => {
    const controller = new AbortController();
    apiCached<Dog[]>("/api/dogs", { signal: controller.signal, ttlMs: 10_000 })
      .then((list) => {
        if (!controller.signal.aborted) setDogs(list || []);
      })
      .catch((e: any) => {
        if (!controller.signal.aborted && e?.name !== "AbortError") setErr(e.message);
      });
    return () => {
      controller.abort();
    };
  }, []);

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] || null;
    setErr(null);
    if (!file) {
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      setErr("Choose a JPEG, PNG, or WebP dog photo.");
      event.currentTarget.value = "";
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      setErr("Dog photos must be 8 MB or smaller.");
      event.currentTarget.value = "";
      return;
    }
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setErr(null);
    setSavedMsg(null);
    setBusy(true);
    let photoKey: string | null = null;
    let dogCreated = false;
    try {
      if (photoFile) {
        photoKey = `dog-photo-${crypto.randomUUID()}`;
        await saveLocalDogPhoto(photoKey, photoFile);
      }
      const created = await api<Dog>("/api/dogs", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          breed: breed.trim() || "Mixed Breed",
          sex,
          age_years: age ? Number(age) : null,
          weight_kg: weight ? Number(weight) : null,
          breed_photo_key: photoKey,
        }),
      });
      dogCreated = true;
      localStorage.setItem("cs_active_dog_id", created.id);
      setName("");
      setBreed("");
      setAge("");
      setWeight("");
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      setSavedMsg("Dog profile saved to this private workspace.");
      await load();
    } catch (e: any) {
      const message = String(e?.message || "Could not save this dog profile.");
      if (photoKey && !dogCreated) {
        try {
          await deleteLocalDogPhoto(photoKey);
        } catch (cleanupError) {
          setErr(`${message} The local photo could not be removed: ${String(cleanupError)}`);
          return;
        }
      }
      setErr(message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(dog: Dog) {
    try {
      await api(`/api/dogs/${dog.id}`, { method: "DELETE" });
      setDogs((current) => current.filter((entry) => entry.id !== dog.id));
      if (localStorage.getItem("cs_active_dog_id") === dog.id) {
        localStorage.removeItem("cs_active_dog_id");
      }
      if (dog.breed_photo_key) {
        try {
          await deleteLocalDogPhoto(dog.breed_photo_key);
        } catch (photoError) {
          setErr(`Dog profile deleted, but its local photo could not be removed: ${String(photoError)}`);
          return;
        }
      }
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  return (
    <div className="grid-2" style={{ maxWidth: 1060, margin: "0 auto", gap: 24, alignItems: "start" }}>
      <form className="card stack" onSubmit={submit} style={{ padding: 28, borderRadius: 18 }}>
        <div>
          <h2 style={{ margin: "0 0 6px 0", fontSize: 22 }}>Add Canine Profile</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Add optional dog details to this private workspace. Profiles do not imply individual model calibration.
          </p>
        </div>

        {err && <div className="alert alert-error">{err}</div>}
        {savedMsg && (
          <div className="alert" style={{ background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", fontWeight: 600 }}>
            {savedMsg}
          </div>
        )}

        <div className="field">
          <label>Dog's Name *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Max, Bella, Bruno, Luna" />
        </div>

        <div className="field">
          <label>Canine sex *</label>
          <div className="grid-2" style={{ gap: 10 }}>
            <button
              type="button"
              onClick={() => setSex("male")}
              style={{
                padding: "12px 14px",
                borderRadius: 12,
                border: sex === "male" ? "2px solid #2563eb" : "1px solid rgba(0,0,0,0.15)",
                background: sex === "male" ? "rgba(37, 99, 235, 0.08)" : "#fff",
                fontWeight: 700,
                color: sex === "male" ? "#1d4ed8" : "#334155",
                cursor: "pointer",
              }}
            >
              Male
            </button>
            <button
              type="button"
              onClick={() => setSex("female")}
              style={{
                padding: "12px 14px",
                borderRadius: 12,
                border: sex === "female" ? "2px solid #db2777" : "1px solid rgba(0,0,0,0.15)",
                background: sex === "female" ? "rgba(219, 39, 119, 0.08)" : "#fff",
                fontWeight: 700,
                color: sex === "female" ? "#be185d" : "#334155",
                cursor: "pointer",
              }}
            >
              Female
            </button>
          </div>
        </div>

        <div className="field">
          <label>Breed (optional)</label>
          <input value={breed} onChange={(e) => setBreed(e.target.value)} placeholder="e.g. Golden Retriever, American Pit Bull..." />
          <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {POPULAR_BREEDS.map((b) => (
              <button
                key={b}
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: 11, padding: "4px 10px", borderRadius: 999 }}
                onClick={() => setBreed(b)}
              >
                {b}
              </button>
            ))}
          </div>
        </div>

        <div className="row" style={{ gap: 14, alignItems: "center", flexWrap: "wrap" }}>
          <DogPortrait
            breed={breed}
            photoUrl={photoPreviewUrl}
            alt={photoFile ? `${name || "Dog"} uploaded photo preview` : `${breed || "Default"} breed portrait preview`}
            className="pet-avatar-lg"
            loading="eager"
          />
          <div className="field" style={{ flex: "1 1 220px", minWidth: 0 }}>
            <label htmlFor="dog-photo">Custom dog photo (optional)</label>
            <input id="dog-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
            <span className="tiny">JPEG, PNG, or WebP · up to 8 MB · stored locally on this device</span>
          </div>
        </div>

        <div className="grid-2" style={{ gap: 12 }}>
          <div className="field">
            <label>Age in Years (Optional)</label>
            <input type="number" step="0.5" min="0" max="30" value={age} onChange={(e) => setAge(e.target.value)} placeholder="e.g. 3" />
          </div>
          <div className="field">
            <label>Weight in kg (optional)</label>
            <input type="number" step="0.5" min="0.5" max="110" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="e.g. 18" />
          </div>
        </div>

        <button className="btn btn-primary" disabled={busy} style={{ borderRadius: 999, padding: "12px 24px", fontWeight: 700 }}>
          {busy ? "Saving profile..." : "Save Dog Profile"}
        </button>
      </form>

      <div className="card stack" style={{ padding: 28, borderRadius: 18 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 22 }}>Your Dogs ({dogs.length})</h2>
        </div>

        {dogs.length === 0 ? (
          <p className="muted" style={{ fontSize: 14 }}>No dogs added yet. Add a Male or Female profile on the left.</p>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            {dogs.map((d) => {
              const isFemale = (d.sex || "").toLowerCase() === "female";
              return (
                <div
                  key={d.id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "14px 18px",
                    borderRadius: 14,
                    background: "rgba(0,0,0,0.025)",
                    borderLeft: isFemale ? "4px solid #db2777" : "4px solid #2563eb",
                  }}
                >
                  <div className="row" style={{ gap: 12, alignItems: "center", minWidth: 0, flex: "1 1 180px" }}>
                    <DogPortrait
                      breed={d.breed}
                      photoUrl={d.photoUrl}
                      avatarUrl={d.avatar_url}
                      photoKey={d.breed_photo_key}
                      alt={`${d.name} portrait`}
                      className="pet-avatar-lg"
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 8, alignItems: "center" }}>
                        <span style={{ fontWeight: 700, fontSize: 16 }}>{d.name}</span>
                        <span
                          style={{
                            fontSize: 11,
                            padding: "2px 8px",
                            borderRadius: 999,
                            fontWeight: 700,
                            background: isFemale ? "rgba(219, 39, 119, 0.14)" : "rgba(37, 99, 235, 0.14)",
                            color: isFemale ? "#9d174d" : "#1e40af",
                          }}
                        >
                          {isFemale ? "FEMALE" : "MALE"}
                        </span>
                      </div>
                      <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                        {d.breed || "Mixed Breed"} {d.age_years ? `· ${d.age_years} yrs` : ""} {d.weight_kg ? `· ${d.weight_kg} kg` : ""}
                      </div>
                    </div>
                  </div>
                  <button className="btn btn-danger btn-sm" onClick={() => remove(d)}>Delete</button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
