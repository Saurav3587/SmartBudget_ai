import type { CSSProperties } from 'react';
import '../splash.css';

export type SplashPhase = 'play' | 'leave';

// Timings are taken 1:1 from the approved Kuberix splash design.
const LETTERS_A = 'kuber'.split('').map((c, i) => ({ c, delay: 650 + i * 170 }));
const LETTERS_B = 'ix'.split('').map((c, i) => ({ c, delay: 1500 + i * 170 }));

const PIECES = Array.from({ length: 10 }, (_, i) => ({
  left: `${18 + i * 6}%`,
  top: `${44 + (i % 3) * 5}%`,
  x: `${(i % 2 ? 1 : -1) * (30 + i * 6)}px`,
  y: `${(i % 3 - 1) * 48}px`,
  delay: `${350 + i * 90}ms`,
}));

const PARTICLES = Array.from({ length: 16 }, (_, i) => ({
  left: `${6 + ((i * 37) % 88)}%`,
  top: `${16 + ((i * 29) % 64)}%`,
  size: `${4 + (i % 3) * 3}px`,
  delay: `${i * 180}ms`,
}));

interface KuberixSplashProps {
  phase: SplashPhase;
  onSkip: () => void;
}

/**
 * Opening splash: logo rolls in, "kuberix" types letter-by-letter, glow +
 * shine, then an orange wave rises. On `leave` the wave floods the screen and
 * dissolves, revealing the login page underneath.
 */
export function KuberixSplash({ phase, onSkip }: KuberixSplashProps) {
  return (
    <div
      className={`kbs${phase === 'leave' ? ' leave' : ''}`}
      aria-hidden="true"
      onClick={onSkip}
    >
      <div className="kbs-circle kbs-c1" />
      <div className="kbs-circle kbs-c2" />
      {PARTICLES.map((p, i) => (
        <div
          key={i}
          className="kbs-particle"
          style={{ left: p.left, top: p.top, width: p.size, height: p.size, animationDelay: p.delay }}
        />
      ))}
      <div className="kbs-glow" />
      {PIECES.map((p, i) => (
        <div
          key={i}
          className="kbs-piece"
          style={
            { left: p.left, top: p.top, '--x': p.x, '--y': p.y, animationDelay: p.delay } as CSSProperties
          }
        />
      ))}

      <div className="kbs-stage">
        <div className="kbs-scale">
          <div className="kbs-row">
            <div className="kbs-word">
              {LETTERS_A.map((l) => (
                <i key={l.delay} style={{ animationDelay: `${l.delay}ms` }}>
                  {l.c}
                </i>
              ))}
              <span>
                {LETTERS_B.map((l) => (
                  <i key={l.delay} style={{ animationDelay: `${l.delay}ms` }}>
                    {l.c}
                  </i>
                ))}
              </span>
            </div>
            <div className="kbs-logo-wrap">
              <img className="kbs-logo" src="/kuberix-mark.png" alt="" draggable={false} />
              <div className="kbs-shine" />
            </div>
          </div>
        </div>
      </div>

      <div className="kbs-tag">TRACK • SAVE • GROW</div>
      <div className="kbs-dots">
        <b />
        <b />
        <b />
      </div>
      <div className="kbs-wave" />
      <div className="kbs-cover" />
    </div>
  );
}
