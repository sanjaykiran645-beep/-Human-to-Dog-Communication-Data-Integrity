import React from "react";
import { Link } from "react-router-dom";
import type { Dog } from "../api";
import { HERO_DOG_PORTRAIT, getDogPortrait } from "../utils/dogAvatars";

type DashboardHeaderProps = {
  activeDog?: Dog | null;
};

const DashboardHeader: React.FC<DashboardHeaderProps> = ({ activeDog }) => {
  const portraitSrc = activeDog
    ? getDogPortrait(activeDog.breed, activeDog.id)
    : HERO_DOG_PORTRAIT;

  return (
    <section className="pet-hero" aria-label="Canine workspace overview">
      <div className="pet-hero-copy">
        <span className="pet-hero-eyebrow">CANINESENSE AI STUDIO</span>
        <h1 className="pet-hero-title">A closer look at every bark.</h1>
        <p className="pet-hero-desc">
          Local canine workspace – manage profiles, recordings, and experiments.
        </p>
        <div className="pet-hero-actions">
          <Link to="/app/analyze" className="btn accent">
            <span aria-hidden="true">●</span> Record Bark
          </Link>
          <Link to="/app/communicate" className="btn hero-secondary">
            Speak to Dog <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
      <div className="pet-hero-media">
        <img
          src={portraitSrc}
          alt={activeDog ? `${activeDog.name} portrait` : "Friendly golden retriever dog portrait"}
          className="pet-hero-img"
        />
        <div className="hero-portrait-label">
          <span>{activeDog?.name || "Your canine workspace"}</span>
          <span>{activeDog?.breed || "Private · device isolated"}</span>
        </div>
      </div>
    </section>
  );
};

export default React.memo(DashboardHeader);
