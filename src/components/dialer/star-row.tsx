"use client";

import { useState } from "react";
import { Star } from "lucide-react";

export function StarRow({ rating, onRate, label = "How did it go?" }: {
  rating: number;
  onRate: (n: number) => void;
  label?: string;
}) {
  const [hover, setHover] = useState(0);
  return (
    <div>
      <p className="text-[12.5px] font-semibold text-slate-700 mb-2">{label}</p>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            onClick={() => onRate(n === rating ? 0 : n)}
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
            aria-label={`${n} out of 5`}
            className="p-1 rounded-lg hover:bg-amber-50 transition-colors"
          >
            <Star
              size={24}
              className={(hover || rating) >= n ? "text-amber-400" : "text-slate-200"}
              fill={(hover || rating) >= n ? "currentColor" : "none"}
            />
          </button>
        ))}
        {rating > 0 && <span className="ml-2 text-[12px] text-slate-500 tabular-nums">{rating}/5</span>}
      </div>
    </div>
  );
}
