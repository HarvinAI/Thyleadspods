export function LinkedinGlyph({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.07 2.07 0 1 1 0-4.13 2.07 2.07 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z" />
    </svg>
  );
}

export function SunriseArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 640 230" preserveAspectRatio="xMaxYMin slice" className={className} aria-hidden>
      <defs>
        <linearGradient id="sdrSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FDE7D6" />
          <stop offset="0.55" stopColor="#FCEFE4" />
          <stop offset="1" stopColor="#F8FAFC" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="sdrSun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FCD9A8" />
          <stop offset="0.6" stopColor="#F9C48C" stopOpacity="0.85" />
          <stop offset="1" stopColor="#F9C48C" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sdrPeakFar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E9B99B" />
          <stop offset="1" stopColor="#F4D8C4" stopOpacity="0.4" />
        </linearGradient>
        <linearGradient id="sdrPeakMid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#C98A6B" />
          <stop offset="1" stopColor="#E6BFA6" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id="sdrPeakNear" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9C6B5A" stopOpacity="0.75" />
          <stop offset="1" stopColor="#D9B7A5" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id="sdrFadeX" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <linearGradient id="sdrFadeY" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.55" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="sdrFadeMask">
          <rect width="640" height="230" fill="url(#sdrFadeX)" />
        </mask>
        <mask id="sdrFadeMaskY">
          <rect width="640" height="230" fill="url(#sdrFadeY)" />
        </mask>
      </defs>
      <g mask="url(#sdrFadeMask)">
        <g mask="url(#sdrFadeMaskY)">
          <rect width="640" height="230" fill="url(#sdrSky)" />
          <circle cx="372" cy="70" r="70" fill="url(#sdrSun)" />
          <circle cx="372" cy="70" r="34" fill="#FBD3A0" opacity="0.75" />
          <path d="M120 200 L230 120 L290 150 L360 92 L430 140 L500 104 L580 150 L640 128 L640 230 L120 230 Z" fill="url(#sdrPeakFar)" />
          <path d="M360 92 L380 106 L372 108 L388 120 L366 112 Z" fill="#fff" opacity="0.55" />
          <path d="M500 104 L516 116 L506 117 L520 128 L500 120 Z" fill="#fff" opacity="0.5" />
          <path d="M180 230 L300 150 L350 172 L420 120 L470 150 L520 132 L600 176 L640 162 L640 230 Z" fill="url(#sdrPeakMid)" />
          <path d="M420 120 L438 134 L426 135 L444 150 L418 140 Z" fill="#fff" opacity="0.45" />
          <path d="M260 230 L380 182 L450 196 L540 160 L610 190 L640 184 L640 230 Z" fill="url(#sdrPeakNear)" />
          <g fill="#8A5A49" opacity="0.35">
            <path d="M560 196 l6 -16 l6 16 Z" />
            <path d="M574 198 l5 -13 l5 13 Z" />
            <path d="M586 194 l7 -19 l7 19 Z" />
            <path d="M602 199 l5 -12 l5 12 Z" />
            <path d="M614 196 l6 -16 l6 16 Z" />
          </g>
        </g>
      </g>
    </svg>
  );
}
