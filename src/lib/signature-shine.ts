export const SHINE_W = 108;
export const SHINE_H = 30;
export const SHINE_FONT_SIZE = 22;

export interface ShineFrame {
  reveal: number;
  shine: number;
  delay: number;
}

export function easeInOutCubic(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

export function shineFrameSvg(reveal: number, shine: number): string {
  const x1 = (150 - 300 * shine).toFixed(2);
  const x2 = (250 - 300 * shine).toFixed(2);
  const clipW = Math.max(0, Math.min(SHINE_W, Math.round(SHINE_W * reveal)));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SHINE_W}" height="${SHINE_H}" viewBox="0 0 ${SHINE_W} ${SHINE_H}">` +
    `<defs>` +
    `<linearGradient id="g" x1="${x1}%" y1="0" x2="${x2}%" y2="0">` +
    `<stop offset="0" stop-color="#0f172a"/>` +
    `<stop offset="0.38" stop-color="#0f172a"/>` +
    `<stop offset="0.47" stop-color="#b48bff"/>` +
    `<stop offset="0.50" stop-color="#ffffff"/>` +
    `<stop offset="0.53" stop-color="#b48bff"/>` +
    `<stop offset="0.62" stop-color="#0f172a"/>` +
    `<stop offset="1" stop-color="#0f172a"/>` +
    `</linearGradient>` +
    `<clipPath id="rev"><rect x="0" y="0" width="${clipW}" height="${SHINE_H}"/></clipPath>` +
    `</defs>` +
    `<rect x="0" y="0" width="${SHINE_W}" height="${SHINE_H}" fill="#ffffff"/>` +
    `<text clip-path="url(#rev)" x="0" y="${Math.round(SHINE_H * 0.74)}" font-family="Inter" font-size="${SHINE_FONT_SIZE}" font-weight="800" letter-spacing="0.22" fill="url(#g)" text-anchor="start">Thyleads</text>` +
    `</svg>`;
}

function buildSchedule({
  revealCount,
  revealMs,
  holdMs,
  shineCount,
  shineMs,
  restMs,
}: {
  revealCount: number;
  revealMs: number;
  holdMs: number;
  shineCount: number;
  shineMs: number;
  restMs: number;
}): ShineFrame[] {
  const revealSteps = Array.from({ length: revealCount }, (_, i) =>
    easeInOutCubic((i + 1) / revealCount)
  );
  return [
    { reveal: 1, shine: 0, delay: 20 },
    ...revealSteps.map<ShineFrame>((r, i) => ({
      reveal: r,
      shine: 0,
      delay: i === revealSteps.length - 1 ? holdMs : revealMs,
    })),
    ...Array.from({ length: shineCount }, (_, i) => {
      const p = (i + 1) / (shineCount + 1);
      return { reveal: 1, shine: easeInOutCubic(p), delay: shineMs };
    }),
    { reveal: 1, shine: 1, delay: restMs },
  ];
}

export function buildShineFramesCompact(): ShineFrame[] {
  return buildSchedule({
    revealCount: 18,
    revealMs: 60,
    holdMs: 1100,
    shineCount: 36,
    shineMs: 50,
    restMs: 2800,
  });
}

export function buildShineFramesSmooth(): ShineFrame[] {
  return buildSchedule({
    revealCount: 48,
    revealMs: 35,
    holdMs: 1200,
    shineCount: 96,
    shineMs: 28,
    restMs: 3000,
  });
}

export function buildShineFrames(): ShineFrame[] {
  return buildShineFramesCompact();
}
