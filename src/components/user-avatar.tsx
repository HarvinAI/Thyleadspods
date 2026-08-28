"use client";

import { useState } from "react";

/**
 * A person's face, wherever one is shown.
 *
 * It lived inside the sidebar and nowhere else could reach it, so the leaderboard grew its
 * own and the two would have drifted. One component: the photo when we have one, and a
 * coloured monogram when we do not — never a broken image, because a profile picture URL
 * from a third party can start 404ing long after it was saved.
 *
 * The fallback colour is derived from the email so the same person is the same colour on
 * every screen and every visit, which makes a list of monograms scannable rather than a
 * row of identical circles.
 */

const TONES = [
  "from-violet-500 to-indigo-600", "from-amber-400 to-orange-600", "from-emerald-400 to-teal-600",
  "from-rose-400 to-pink-600", "from-sky-400 to-blue-600", "from-fuchsia-400 to-purple-600",
];

export function avatarTone(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 997;
  return TONES[h % TONES.length];
}

function monogram(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

export function UserAvatar({
  src, name, email, size = 32, ring, className = "",
}: {
  src?: string;
  name?: string;
  /** Only used to pick the fallback colour. */
  email?: string;
  size?: number;
  /** A heavier ring, for the podium where the avatar is the subject rather than a label. */
  ring?: boolean;
  className?: string;
}) {
  const [errored, setErrored] = useState(false);
  const ringClass = ring ? "ring-4 ring-white/25 shadow-lg" : "ring-2 ring-white/10";

  if (src && !errored) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name || "Profile"}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setErrored(true)}
        className={`rounded-full object-cover shrink-0 ${ringClass} ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className={`inline-grid place-items-center rounded-full bg-gradient-to-br ${avatarTone(email || name || "")} text-white font-bold shrink-0 ${ringClass} ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      title={name}
    >
      {monogram(name || "")}
    </span>
  );
}

export default UserAvatar;
