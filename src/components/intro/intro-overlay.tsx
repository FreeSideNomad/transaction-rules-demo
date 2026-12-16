import { useCallback, useEffect, useRef, useState } from 'react';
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
  const playing$ = useRef<Promise<void> | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const stage = useRef<HTMLElement>(null);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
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

  useEffect(() => onWorkspaceStatus(status => {
    setReady(status.state === 'ready');
    // A locked or failed workspace never serves the tours.
    if (status.state === 'locked' || status.state === 'failed') setToursFailed(true);
  }), []);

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

  // Each scene starts at its top, and a scene change that unmounts or disables the focused control moves focus to Next.
  useEffect(() => {
    if (stage.current) stage.current.scrollTop = 0;
    if (!root.current?.contains(document.activeElement)) nextButton.current?.focus();
  }, [scene, duration]);

  // Keys are handled on the document while the intro is open, so they work wherever focus is,
  // and Escape never reaches a guided tour running behind a replay.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const box = root.current;
      if (!box) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key === 'Tab') {
        const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (!box.contains(active) || active === box) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
        else if (event.shiftKey && active === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && active === last) { event.preventDefault(); first?.focus(); }
        return;
      }
      if (editable(event.target)) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); go(sceneRef.current + 1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); go(sceneRef.current - 1); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [go]);

  // Music stops, and its download is released, when the overlay closes.
  useEffect(() => () => {
    const element = audio.current;
    audio.current = undefined;
    playing$.current = undefined;
    if (!element) return;
    element.pause();
    element.removeAttribute('src');
    element.load();
  }, []);

  const toggleSound = () => {
    if (sound) {
      playing$.current = undefined;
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
    const attempt = audio.current.play();
    playing$.current = attempt;
    // Only the latest attempt may turn the toggle back off.
    attempt.catch(() => {
      if (playing$.current !== attempt) return;
      // Drop a failed element, so the next press fetches afresh (for example, back online).
      const failed = audio.current;
      audio.current = undefined;
      failed?.removeAttribute('src');
      failed?.load();
      setSound(false);
    });
  };

  const replay = () => {
    go(0);
    setPlaying(!reduced);
  };

  const start = (tour: string) => onClose({ tour });
  const id = SCENES[scene].id;
  const concept = concepts.find(item => item.id === id);
  const fill = (index: number) => index < scene ? 100 : index > scene ? 0
    : duration === null || reduced ? 100 : Math.min(100, elapsed / (duration * 10));

  return createPortal(<div ref={root} className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-heading"
    tabIndex={-1} data-reduced={reduced || undefined}>
    <header className="intro-top">
      <span className="intro-brand"><span className="intro-brand-mark" aria-hidden="true"><span /></span>Transaction Rules</span>
      <div className="intro-top-actions">
        <button type="button" className="intro-pill" aria-label={sound ? 'Sound on' : 'Sound off'} onClick={toggleSound}>
          {sound ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
          <span className="intro-wide" aria-hidden="true">{sound ? 'Sound on' : 'Sound off'}</span>
        </button>
        <button type="button" className="intro-pill intro-dark" data-intro-initial onClick={() => onClose()}>
          <span className="intro-wide">Skip intro · Esc</span><span className="intro-narrow">Skip</span>
        </button>
      </div>
    </header>
    <main ref={stage} className="intro-stage">
      <div className="intro-scene" key={scene}>
        {id === 'hook' && <Hook onJump={go} />}
        {concept && <ConceptScene concept={concept} tours={toursFailed ? undefined : tours} ready={ready}
          loading={!ready && !toursFailed}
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
      <button ref={nextButton} type="button" className="intro-button intro-next" onClick={() => scene === LAST ? replay() : go(scene + 1)}>
        {scene === LAST ? 'Replay' : 'Next'}
      </button>
    </footer>
  </div>, document.body);
}
