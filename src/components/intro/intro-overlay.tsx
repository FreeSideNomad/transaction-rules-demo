import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import type { AccountApi } from '../../account-api';
import { onWorkspaceStatus } from '../../worker-fetch';
import { SCENES, type IntroTour } from '../../lib/intro';
import { concepts, sceneHeadlines } from './intro-content';
import { ConceptScene, Finale, Hook } from './intro-scenes';
import './intro.css';

export type IntroExit = { tour?: string; hash?: string };

const TICK = 100;
const LAST = SCENES.length - 1;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
const editable = (target: EventTarget | null) => target instanceof HTMLElement
  && (target.matches('input, textarea, select') || target.isContentEditable);

function useDocumentHidden() {
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return hidden;
}

export function IntroOverlay({ api, onClose }: { api: AccountApi; onClose(exit?: IntroExit): void }) {
  const [reduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState(!reduced);
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [tours, setTours] = useState<IntroTour[]>();
  const [toursFailed, setToursFailed] = useState(false);
  const [sound, setSound] = useState(false);
  const audio = useRef<HTMLAudioElement | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const hidden = useDocumentHidden();
  const duration = SCENES[scene].seconds;

  const go = useCallback((index: number) => {
    elapsedRef.current = 0;
    setElapsed(0);
    setScene(Math.max(0, Math.min(LAST, index)));
  }, []);

  // The scene timer: stops while paused, while the tab is hidden, and on the finale.
  useEffect(() => {
    if (!playing || hidden || duration === null) return;
    const timer = setInterval(() => {
      elapsedRef.current += TICK;
      if (elapsedRef.current >= duration * 1000) go(scene + 1);
      else setElapsed(elapsedRef.current);
    }, TICK);
    return () => clearInterval(timer);
  }, [playing, hidden, duration, scene, go]);

  useEffect(() => onWorkspaceStatus(status => setReady(status.state === 'ready')), []);

  // The worker answers only once the workspace is ready, so the tours load after seeding.
  useEffect(() => {
    if (!ready) return;
    let live = true;
    api.listTours().then(value => { if (live) setTours(value); }).catch(() => { if (live) setToursFailed(true); });
    return () => { live = false; };
  }, [api, ready]);

  // The app behind the overlay is inert; focus starts on Skip and goes back where it was on close.
  useEffect(() => {
    const app = document.getElementById('root');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    app?.setAttribute('inert', '');
    root.current?.querySelector<HTMLElement>('[data-intro-initial]')?.focus();
    return () => {
      app?.removeAttribute('inert');
      previous?.focus();
    };
  }, []);

  // Music stops and is released when the overlay closes.
  useEffect(() => () => {
    audio.current?.pause();
    audio.current = undefined;
  }, []);

  const toggleSound = () => {
    if (sound) {
      audio.current?.pause();
      setSound(false);
      return;
    }
    if (!audio.current) {
      audio.current = new Audio(import.meta.env.BASE_URL + 'intro/easy-lemon.mp3');
      audio.current.loop = true;
      audio.current.volume = 0.5;
    }
    setSound(true);
    audio.current.play().catch(() => setSound(false));
  };

  const replay = () => {
    go(0);
    setPlaying(!reduced);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      // Marked handled, so a running guided tour behind a replay does not also exit.
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Tab' && root.current) {
      const items = Array.from(root.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      return;
    }
    if (editable(event.target)) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); go(scene + 1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(scene - 1); }
  };

  const start = (tour: string) => onClose({ tour });
  const id = SCENES[scene].id;
  const concept = concepts.find(item => item.id === id);
  const fill = (index: number) => index < scene ? 100 : index > scene ? 0
    : duration === null || reduced ? 100 : Math.min(100, elapsed / (duration * 10));

  return createPortal(<div ref={root} className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-heading"
    onKeyDown={onKeyDown} data-reduced={reduced || undefined}>
    <header className="intro-top">
      <span className="intro-brand"><span className="intro-brand-mark" aria-hidden="true"><span /></span>Transaction Rules</span>
      <div className="intro-top-actions">
        <button type="button" className="intro-pill" aria-pressed={sound} aria-label={sound ? 'Sound on' : 'Sound off'} onClick={toggleSound}>
          {sound ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
          <span className="intro-wide" aria-hidden="true">{sound ? 'Sound on' : 'Sound off'}</span>
        </button>
        <button type="button" className="intro-pill intro-dark" data-intro-initial onClick={() => onClose()}>
          <span className="intro-wide">Skip intro · Esc</span><span className="intro-narrow">Skip</span>
        </button>
      </div>
    </header>
    <main className="intro-stage">
      <div className="intro-scene" key={scene}>
        {id === 'hook' && <Hook onJump={go} />}
        {concept && <ConceptScene concept={concept} tours={toursFailed ? undefined : tours} ready={ready}
          onStart={start} onStudio={() => onClose({ hash: '#/studio/account-types' })} />}
        {id === 'finale' && <Finale tours={tours} failed={toursFailed} ready={ready} onStart={start} onExplore={() => onClose()} />}
      </div>
    </main>
    <p className="sr-only" aria-live="polite">{`Scene ${scene + 1} of ${SCENES.length}: ${sceneHeadlines[scene]}`}</p>
    <footer className="intro-bottom">
      <button type="button" className="intro-round" aria-label="Previous scene" disabled={scene === 0} onClick={() => go(scene - 1)}>
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      {!reduced && duration !== null && <button type="button" className="intro-round" aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => setPlaying(value => !value)}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>}
      <div className="intro-progress" aria-hidden="true">
        {SCENES.map((item, index) => <span key={item.id}><span style={{ width: fill(index) + '%' }} /></span>)}
      </div>
      <span className="intro-counter">{scene + 1} / {SCENES.length}</span>
      <button type="button" className="intro-button intro-next" onClick={() => scene === LAST ? replay() : go(scene + 1)}>
        {scene === LAST ? 'Replay' : 'Next'}
      </button>
    </footer>
  </div>, document.body);
}
