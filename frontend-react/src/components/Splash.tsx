import React, { useEffect, useRef, useState } from 'react';

const SPLASH_KEY = 'kuberix_splash_seen';
const SPLASH_PLAY_MS = 2300;
const SPLASH_LEAVE_MS = 680;

interface SplashProps {
  onDone: () => void;
}

/** Branded splash: logo mark rolls in, wordmark letters rise, orange curtain wipes away. */
export const Splash: React.FC<SplashProps> = ({ onDone }) => {
  const [leaving, setLeaving] = useState(false);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const playTimer = window.setTimeout(() => setLeaving(true), reduced ? 200 : SPLASH_PLAY_MS);
    return () => window.clearTimeout(playTimer);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const doneTimer = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem(SPLASH_KEY, '1');
      } catch {
        // Ignore storage access errors
      }
      onDoneRef.current();
    }, reduced ? 40 : SPLASH_LEAVE_MS);
    return () => window.clearTimeout(doneTimer);
  }, [leaving]);

  const word = 'Kuberix'.split('');

  return (
    <div
      className={`splash${leaving ? ' is-leaving' : ''}`}
      onClick={() => setLeaving(true)}
      role="presentation"
    >
      <div className="splash__backdrop" aria-hidden="true">
        <div className="splash__glow" />
        <div className="splash__orbit splash__orbit--1" />
        <div className="splash__orbit splash__orbit--2" />
      </div>
      <div className="splash__stage">
        <div className="splash__mark-wrap">
          <span className="splash__ring" aria-hidden="true" />
          <img className="splash__mark" src="/kuberix-mark.png" alt="" draggable={false} />
        </div>
        <div className="splash__word" aria-label="Kuberix">
          {word.map((letter, idx) => (
            <span
              key={`${letter}-${idx}`}
              className={idx >= word.length - 2 ? 'splash__ix' : undefined}
              style={{ '--d': `${520 + idx * 55}ms` } as React.CSSProperties}
              aria-hidden="true"
            >
              {letter}
            </span>
          ))}
        </div>
        <p className="splash__tag">SmartBudget AI</p>
      </div>
      <button type="button" className="splash__skip" onClick={() => setLeaving(true)}>
        Tap to continue
      </button>
      <div className="splash__curtain" aria-hidden="true" />
    </div>
  );
};

/** Calm boot screen shown while the refresh cookie is exchanged for a session. */
export const BootScreen: React.FC = () => (
  <div className="boot" role="status" aria-live="polite">
    <div className="boot__mark-wrap">
      <span className="boot__ring" aria-hidden="true" />
      <img className="boot__mark" src="/kuberix-mark.png" alt="" />
    </div>
    <div className="wordmark boot__word">
      Kuber<b>ix</b>
    </div>
    <p className="boot__text">Restoring your ledger…</p>
    <div className="boot__bar" aria-hidden="true">
      <i />
    </div>
  </div>
);

/** Splash is shown once per browser session; read outside so initial state is stable. */
export function hasSeenSplash(): boolean {
  try {
    return window.sessionStorage.getItem(SPLASH_KEY) === '1';
  } catch {
    return false;
  }
}

export default Splash;
