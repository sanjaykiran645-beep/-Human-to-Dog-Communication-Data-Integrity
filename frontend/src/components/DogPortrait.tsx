import { memo, useEffect, useState } from "react";
import { getLocalDogPhotoUrl } from "../localMedia";
import { DEFAULT_DOG_PORTRAIT, getDogPortrait } from "../utils/dogBreedAvatar";

type DogPortraitProps = {
  breed?: string | null;
  photoUrl?: string | null;
  avatarUrl?: string | null;
  photoKey?: string | null;
  seed?: string | number;
  alt: string;
  className?: string;
  loading?: "eager" | "lazy";
};

function DogPortrait({
  breed,
  photoUrl,
  avatarUrl,
  photoKey,
  alt,
  className,
  loading = "lazy",
}: DogPortraitProps) {
  const [localPhoto, setLocalPhoto] = useState<{ key: string; url: string } | null>(null);
  const [failedState, setFailedState] = useState<{ signature: string; sources: Set<string> } | null>(null);
  const localPhotoUrl = localPhoto && localPhoto.key === photoKey ? localPhoto.url : null;

  useEffect(() => {
    if (!photoKey) return undefined;

    let cancelled = false;
    let objectUrl: string | null = null;
    getLocalDogPhotoUrl(photoKey)
      .then((url) => {
        if (cancelled) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        if (url) setLocalPhoto({ key: photoKey, url });
      })
      .catch((error: unknown) => {
        console.warn("Could not load the local dog portrait; using the bundled breed photo.", error);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoKey]);

  const breedSource = getDogPortrait(breed);
  const signature = JSON.stringify([photoUrl, localPhotoUrl, avatarUrl, breed]);
  const failedSources = failedState?.signature === signature ? failedState.sources : new Set<string>();
  const source = [photoUrl, localPhotoUrl, avatarUrl, breedSource, DEFAULT_DOG_PORTRAIT]
    .find((candidate): candidate is string => candidate !== null && candidate !== undefined && !failedSources.has(candidate));

  if (!source) {
    return (
      <svg
        className={className}
        viewBox="0 0 96 96"
        role="img"
        aria-label={`${alt} placeholder`}
      >
        <circle cx="48" cy="48" r="48" fill="#efe4d4" />
        <path d="M22 35 15 18c-1-3 2-6 5-4l19 11m35 10 7-17c1-3-2-6-5-4L57 25" fill="#b7794b" />
        <path d="M21 45c0-17 12-28 27-28s27 11 27 28v13c0 18-12 27-27 27S21 76 21 58z" fill="#d59a68" />
        <ellipse cx="38" cy="50" rx="3" ry="4" fill="#263238" />
        <ellipse cx="58" cy="50" rx="3" ry="4" fill="#263238" />
        <ellipse cx="48" cy="64" rx="7" ry="5" fill="#263238" />
        <path d="M43 71q5 5 10 0" fill="none" stroke="#263238" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <img
      src={source}
      alt={alt}
      className={className}
      loading={loading}
      decoding="async"
      onError={() => setFailedState((current) => {
        const sources = current?.signature === signature ? new Set(current.sources) : new Set<string>();
        sources.add(source);
        return { signature, sources };
      })}
    />
  );
}

export default memo(DogPortrait);
