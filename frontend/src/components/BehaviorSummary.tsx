import React from "react";
import type { Dog } from "../api";
import DogPortrait from "./DogPortrait";

type BehaviorSummaryProps = {
  behavior?: Record<string, any> | null;
  features?: Record<string, any> | null;
  dog?: Pick<Dog, "id" | "name" | "breed" | "photoUrl" | "avatar_url" | "breed_photo_key"> | null;
};

const formatContext = (value: unknown) =>
  String(value || "insufficient evidence").replace(/_/g, " ");

function BehaviorSummary({ behavior, features, dog }: BehaviorSummaryProps) {
  const b = behavior || {};
  const f = features || {};
  const profile = b.profile_calibration || {};
  const dimensions = b.acoustic_dimensions || {};
  const formants = Array.isArray(profile.expected_formants_hz)
    ? profile.expected_formants_hz.filter((value: unknown) => Number(value) > 0)
    : [];
  const expectedRange = Array.isArray(profile.expected_f0_range_hz) ? profile.expected_f0_range_hz : [];
  const observedF0 = Number(f.f0_mean ?? dimensions.f0_mean_hz);
  const observedHnr = Number(f.hnr_db ?? dimensions.hnr_db);
  const cues = Array.isArray(b.body_language_cues) ? b.body_language_cues : [];

  return (
    <section
      aria-label="Behavioral context and care guidance"
      className="card stack"
      style={{ minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere", padding: "clamp(14px, 4vw, 22px)" }}
    >
      {dog && (
        <div className="row" style={{ gap: 10, alignItems: "center", minWidth: 0 }}>
          <DogPortrait
            breed={dog.breed}
            photoUrl={dog.photoUrl}
            avatarUrl={dog.avatar_url}
            photoKey={dog.breed_photo_key}
            alt={`${dog.name} portrait`}
            className="pet-avatar-lg"
          />
          <div style={{ minWidth: 0 }}>
            <strong>{dog.name}</strong>
            <div className="tiny">{dog.breed || "Mixed Breed"}</div>
          </div>
        </div>
      )}
      <div>
        <div className="kicker">Tentative behavior context</div>
        <h3 style={{ margin: "4px 0 8px", textTransform: "capitalize" }}>
          {b.insufficient_evidence ? "Insufficient evidence" : formatContext(b.context)}
        </h3>
        <p style={{ margin: 0, overflowWrap: "anywhere" }}>
          {b.rationale || "Audio alone cannot determine a dog's intent."}
        </p>
        <p className="tiny" style={{ margin: "8px 0 0" }}>
          Valence: <strong>{b.valence_label || "undetermined"}</strong>
          {typeof b.valence_score === "number" && ` (${b.valence_score.toFixed(2)}, heuristic)`}
          {" · "}Arousal: <strong>{b.arousal_label || "unavailable"}</strong>
          {typeof b.arousal === "number" && ` (${b.arousal.toFixed(2)})`}
        </p>
      </div>

      <div className="grid-2" style={{ gap: 12, minWidth: 0 }}>
        <div style={{ minWidth: 0 }}>
          <strong>Body language to observe</strong>
          {cues.length ? (
            <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
              {cues.map((cue: string, index: number) => (
                <li key={`${cue}-${index}`}>{cue}</li>
              ))}
            </ul>
          ) : (
            <p className="tiny">Observe posture, ears, tail, gaze, and distance from the trigger.</p>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <strong>Acoustic and profile notes</strong>
          <p className="tiny" style={{ margin: "6px 0 0" }}>
            {Number.isFinite(observedF0) && observedF0 > 0 ? `Measured F₀ ${observedF0.toFixed(0)} Hz` : "F₀ unavailable"}
            {expectedRange.length === 2 ? ` · profile range ${expectedRange[0]}–${expectedRange[1]} Hz` : ""}
            {Number.isFinite(observedHnr) && observedHnr !== 0 ? ` · HNR ${observedHnr.toFixed(1)} dB` : ""}
          </p>
          {profile.breed && (
            <p className="tiny" style={{ margin: "4px 0 0" }}>
              {profile.breed}{profile.size_category ? ` · ${String(profile.size_category).replace(/_/g, " ")} size` : ""}
              {profile.brachycephalic_profile ? " · brachycephalic resonance may differ" : ""}
              {formants.length === 3 ? ` · approximate F₁–F₃ ${formants.map((v: number) => `${Number(v).toFixed(0)} Hz`).join(" / ")}` : ""}
            </p>
          )}
          <p className="tiny" style={{ margin: "4px 0 0" }}>
            {expectedRange.length === 2 || formants.length === 3
              ? "Profile pitch/formant ranges are approximate allometric priors, not measured breed norms."
              : "No profile-calibrated pitch or formant estimate is available for this recording."}
          </p>
        </div>
      </div>

      <div className="grid-2" style={{ gap: 12, minWidth: 0 }}>
        <div style={{ minWidth: 0 }}>
          <strong>Practical guidance</strong>
          <p style={{ margin: "6px 0 0", overflowWrap: "anywhere" }}>
            {b.owner_guidance || "Observe the dog and the surrounding situation; avoid inferring intent from sound alone."}
          </p>
        </div>
        <div style={{ minWidth: 0 }}>
          <strong>When to consult a veterinarian</strong>
          <p style={{ margin: "6px 0 0", overflowWrap: "anywhere" }}>
            {b.veterinary_guidance || "Consult a veterinarian for sudden or persistent vocal changes, pain, or breathing difficulty."}
          </p>
        </div>
      </div>

      <p className="tiny" style={{ margin: 0 }}>
        Experimental acoustic interpretation, not a diagnosis. Consider the dog's behavior and environment.
      </p>
    </section>
  );
}

export default React.memo(BehaviorSummary);
