export type MascotMood = 'happy' | 'confident' | 'worried' | 'idle';

/**
 * KS the shop mascot — hand-drawn SVG so it stays crisp, animates smoothly and
 * needs no image assets. Expressions: happy, confident, worried, idle.
 */
export function Mascot({
  mood = 'happy',
  size = 180,
  animated = true,
  className = '',
}: {
  mood?: MascotMood;
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const eyesClosed = mood === 'happy';
  const worried = mood === 'worried';

  return (
    <div
      className={`mascot ${animated ? 'animated' : ''} ${className}`.trim()}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 200 220" width={size} height={size} role="img" aria-label={`Maskot kasir (${mood})`}>
        <ellipse cx="100" cy="207" rx="52" ry="8" fill="rgba(15,23,42,0.12)" />

        <g className="mascot-float">
          {/* arms */}
          {mood === 'happy' && (
            <>
              <path
                d="M66 158 C50 142 46 128 52 114"
                fill="none"
                stroke="#ffe0bd"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <path
                d="M134 158 C150 142 154 128 148 114"
                fill="none"
                stroke="#ffe0bd"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <circle cx="52" cy="112" r="7.5" fill="#ffe0bd" />
              <circle cx="148" cy="112" r="7.5" fill="#ffe0bd" />
            </>
          )}
          {mood !== 'happy' && (
            <>
              <path
                d="M66 158 C56 168 54 178 58 188"
                fill="none"
                stroke="#ffe0bd"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <path
                d="M134 158 C144 168 146 178 142 188"
                fill="none"
                stroke="#ffe0bd"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <circle cx="58" cy="189" r="7.5" fill="#ffe0bd" />
              <circle cx="142" cy="189" r="7.5" fill="#ffe0bd" />
            </>
          )}

          {/* body + apron */}
          <path d="M64 146 C61 182 62 198 68 202 H132 C138 198 139 182 136 146 Z" fill="#243044" />
          <path d="M80 154 H120 L126 202 H74 Z" fill="#f59e0b" />
          <path d="M86 146 L100 160 L114 146" fill="none" stroke="#fbbf24" strokeWidth="3" />
          <circle cx="100" cy="176" r="7" fill="#fff7ed" />
          <path d="M96 175 h8 v5 a4 4 0 0 1 -8 0 z" fill="#b45309" />

          {/* shoes */}
          <ellipse cx="84" cy="204" rx="14" ry="6" fill="#0f172a" />
          <ellipse cx="116" cy="204" rx="14" ry="6" fill="#0f172a" />

          {/* ears */}
          <circle cx="54" cy="96" r="7" fill="#ffe0bd" />
          <circle cx="146" cy="96" r="7" fill="#ffe0bd" />

          {/* head */}
          <circle cx="100" cy="90" r="46" fill="#ffe0bd" />

          {/* hair */}
          <path
            d="M54 88 C50 44 72 26 100 26 C128 26 150 44 146 88 C140 72 132 62 122 58 C114 68 106 70 98 66 C90 74 80 74 72 64 C64 70 58 78 54 88 Z"
            fill="#f6b73c"
            stroke="#d97706"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M64 60 L68 38 L80 54 L90 32 L100 52 L112 32 L122 54 L134 40 L138 64"
            fill="#f6b73c"
            stroke="#d97706"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M86 34 C92 46 96 54 98 62" fill="none" stroke="#d97706" strokeWidth="1.5" opacity="0.5" />

          {/* face */}
          <g className={mood === 'happy' ? '' : 'mascot-blink'}>
            {eyesClosed ? (
              <>
                <path
                  d="M80 92 q8 -10 16 0"
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <path
                  d="M104 92 q8 -10 16 0"
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                <ellipse cx="87" cy="92" rx="6" ry={worried ? 5 : 6.5} fill="#0f172a" />
                <ellipse cx="113" cy="92" rx="6" ry={worried ? 5 : 6.5} fill="#0f172a" />
                <circle cx="89" cy="90" r="1.9" fill="#ffffff" />
                <circle cx="115" cy="90" r="1.9" fill="#ffffff" />
              </>
            )}
          </g>

          {worried && (
            <>
              <path d="M78 82 l14 4" stroke="#78350f" strokeWidth="3" strokeLinecap="round" />
              <path d="M122 82 l-14 4" stroke="#78350f" strokeWidth="3" strokeLinecap="round" />
              <path d="M146 76 q7 12 0 16 q-7 -4 0 -16 z" fill="#60a5fa" />
            </>
          )}

          {mood === 'happy' && (
            <>
              <ellipse cx="76" cy="102" rx="8" ry="4.5" fill="#fca5a5" opacity="0.75" />
              <ellipse cx="124" cy="102" rx="8" ry="4.5" fill="#fca5a5" opacity="0.75" />
            </>
          )}

          {mood === 'happy' ? (
            <path d="M90 106 q10 18 20 0 q-10 5 -20 0 z" fill="#7f1d1d" />
          ) : worried ? (
            <path
              d="M90 116 q5 -7 10 0 q5 7 10 0"
              fill="none"
              stroke="#7f1d1d"
              strokeWidth="3"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M90 110 q10 9 20 0"
              fill="none"
              stroke="#7f1d1d"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          )}
        </g>

        {mood === 'happy' && (
          <>
            <g className="mascot-sparkle s1">
              <path d="M40 60 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3 z" fill="#fbbf24" />
            </g>
            <g className="mascot-sparkle s2">
              <path d="M162 78 l2.5 6.5 l6.5 2.5 l-6.5 2.5 l-2.5 6.5 l-2.5 -6.5 l-6.5 -2.5 l6.5 -2.5 z" fill="#fcd34d" />
            </g>
            <g className="mascot-sparkle s3">
              <circle cx="152" cy="46" r="4" fill="#60a5fa" />
            </g>
          </>
        )}
      </svg>
    </div>
  );
}
