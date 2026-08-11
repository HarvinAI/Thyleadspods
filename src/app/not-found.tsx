import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "404 — Wrong Box",
};

function Sparkle({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0,-9 C1.6,-1.6 1.6,-1.6 9,0 C1.6,1.6 1.6,1.6 0,9 C-1.6,1.6 -1.6,1.6 -9,0 C-1.6,-1.6 -1.6,-1.6 0,-9 Z" fill="#0D0D0C" />
    </g>
  );
}

export default function NotFound() {
  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-white px-6 text-center">
      <div className="relative flex items-center justify-center select-none" aria-hidden>
        <span className="font-black leading-none text-slate-100 text-[clamp(130px,24vw,260px)]">4</span>

        <div className="relative mx-[-1.5vw]">
          <svg
            viewBox="0 0 260 300"
            className="w-[clamp(150px,26vw,280px)] h-auto"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <Sparkle x={202} y={66} s={1.15} />
            <Sparkle x={120} y={150} s={0.72} />

            <path
              d="M66 154 q7 -13 17 -6 q7 6 -4 13 q-9 5 -13 6 q11 0 19 -1"
              fill="none"
              stroke="#0D0D0C"
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            <g transform="rotate(-16 100 122)">
              <rect x="70" y="90" width="60" height="72" rx="7" fill="#fff" stroke="#0D0D0C" strokeWidth={4} />
              <path d="M80 152 Q88 120 101 139 T124 129" fill="none" stroke="#0D0D0C" strokeWidth={3.5} strokeLinecap="round" />
            </g>

            <g transform="rotate(20 176 110)">
              <rect x="148" y="78" width="58" height="68" rx="7" fill="#fff" stroke="#0D0D0C" strokeWidth={4} />
              <path d="M155 120 L186 87 M164 132 L197 97 M177 141 L205 110" stroke="#0D0D0C" strokeWidth={3} strokeLinecap="round" />
            </g>

            <polygon points="130,168 202,205 130,242 58,205" fill="#0D0D0C" />
            <polygon points="58,205 130,242 130,300 58,263" fill="#fff" stroke="#0D0D0C" strokeWidth={4} strokeLinejoin="round" />
            <polygon points="202,205 130,242 130,300 202,263" fill="#fafafa" stroke="#0D0D0C" strokeWidth={4} strokeLinejoin="round" />
          </svg>
        </div>

        <span className="font-black leading-none text-slate-100 text-[clamp(130px,24vw,260px)]">4</span>
      </div>

      <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
        Oops… Wrong Box!
      </h1>
      <p className="mt-3 max-w-md text-[15px] leading-relaxed text-slate-500">
        You were aiming for a page, but unleashed ancient chaos instead. Typical Pandora move.
      </p>

      <Link
        href="/"
        className="mt-7 inline-flex items-center justify-center rounded-md bg-[#0D0D0C] px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-black/80"
      >
        Go Home
      </Link>
    </div>
  );
}
