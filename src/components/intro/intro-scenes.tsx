import { Check } from 'lucide-react';
import { conceptTours, finaleCards, type IntroTour } from '../../lib/intro';
import { concepts, finale, hook, MUSIC_CREDIT, studioCard, type Concept } from './intro-content';

const READYING = 'Getting the demo ready…';
const LICENCE_URL = 'https://creativecommons.org/licenses/by/4.0/';
const [creditBefore, creditAfter] = MUSIC_CREDIT.split('CC BY 4.0');

export function Hook({ onJump }: { onJump(scene: number): void }) {
  return <div className="intro-hook">
    <div>
      <p className="intro-badge intro-rise">{hook.badge}</p>
      <h1 id="intro-heading" className="intro-h1 intro-rise intro-d1">
        <span className="intro-line">{hook.lines[0]}</span>{' '}
        <span className="intro-line">{hook.lines[1]}</span>{' '}
        <span className="intro-line intro-accent">{hook.lines[2]}</span>
      </h1>
      <p className="intro-lead intro-rise intro-d2">{hook.body}</p>
    </div>
    <div className="intro-tiles intro-rise intro-d3">
      {concepts.map((concept, index) => <button type="button" key={concept.id} className="intro-tile"
        style={{ background: concept.color, color: concept.ink }} onClick={() => onJump(index + 1)}>
        <span>{concept.number}</span><strong>{concept.name}</strong>
      </button>)}
    </div>
  </div>;
}

type Starts = { ready: boolean; onStart(tourId: string): void };

export function ConceptScene({ concept, tours, ready, loading, onStart, onStudio }: Starts & {
  concept: Concept; tours: IntroTour[] | undefined; loading: boolean; onStudio(): void;
}) {
  const matching = tours ? conceptTours(tours, concept.id) : [];
  const studioFallback = tours !== undefined && !matching.length && concept.id === 'products';
  const label = matching.length === 1 ? 'Guided tour · ' + matching[0].title
    : matching.length > 1 ? 'Guided tours · Product Studio' : 'Product Studio';
  return <div className="intro-concept">
    <div>
      <p className="intro-badge intro-rise" style={{ background: concept.color, color: concept.ink }}>{concept.number} · {concept.name}</p>
      <h1 id="intro-heading" className="intro-h1 intro-h1-concept intro-rise intro-d1">{concept.headline}</h1>
      <p className="intro-lead intro-rise intro-d2">{concept.body}</p>
      <ul className="intro-points intro-rise intro-d3">
        {concept.points.map(point => <li key={point}><Check size={20} aria-hidden="true" />{point}</li>)}
      </ul>
    </div>
    <div className="intro-panel intro-rise intro-d2" style={{ background: concept.color, color: concept.ink }}>
      <p className="intro-panel-title">{concept.panelTitle}</p>
      <ul className="intro-rows">
        {concept.rows.map(row => <li key={row.what}><strong>{row.what}</strong><span>{row.note}</span></li>)}
      </ul>
      {loading && <div className="intro-tour-row">
        <span>Guided tour</span>
        <div className="intro-tour-buttons"><button type="button" className="intro-button intro-on-dark" disabled>{READYING}</button></div>
      </div>}
      {(matching.length > 0 || studioFallback) && <div className="intro-tour-row">
        <span>{label}</span>
        <div className="intro-tour-buttons">
          {matching.map(tour => <button type="button" key={tour.id} className="intro-button intro-on-dark" disabled={!ready}
            onClick={() => onStart(tour.id)}>
            {!ready ? READYING : matching.length > 1 ? 'Start: ' + tour.title : 'Start this tour'}
          </button>)}
          {studioFallback && <button type="button" className="intro-button intro-on-dark" onClick={onStudio}>Open Product Studio</button>}
        </div>
      </div>}
    </div>
  </div>;
}

export function Finale({ tours, failed, ready, onStart, onExplore }: Starts & {
  tours: IntroTour[] | undefined; failed: boolean; onExplore(): void;
}) {
  const cards = tours ? finaleCards(tours) : [];
  const conceptOf = (id: string | undefined) => concepts.find(concept => concept.id === id);
  const products = conceptOf('products')!;
  return <div className="intro-finale">
    <h1 id="intro-heading" className="intro-h1 intro-h1-finale intro-rise">{finale.headline}</h1>
    <p className="intro-lead intro-rise intro-d1">{failed ? finale.toursMissing : finale.body}</p>
    {!failed && !tours && <p className="intro-lead" role="status">{READYING}</p>}
    {!failed && tours && <ul className="intro-cards">
      {cards.map(card => {
        if (card.kind === 'studio') return <li key="studio" className="intro-card intro-rise intro-d2">
          <span className="intro-tag" style={{ background: products.color, color: products.ink }}>{products.name}</span>
          <h2>{studioCard.title}</h2>
          <p>{studioCard.summary}</p>
          {card.tours.map(tour => <button type="button" key={tour.id} className="intro-button" disabled={!ready}
            onClick={() => onStart(tour.id)}>{ready ? tour.title : READYING}</button>)}
        </li>;
        const concept = conceptOf(card.concept);
        return <li key={card.tour.id} className="intro-card intro-rise intro-d2">
          {concept && <span className="intro-tag" style={{ background: concept.color, color: concept.ink }}>{concept.name}</span>}
          <h2>{card.tour.title}</h2>
          <p>{card.tour.summary}</p>
          <button type="button" className="intro-button" disabled={!ready} onClick={() => onStart(card.tour.id)}>
            {ready ? `Start · ${card.tour.steps} steps` : READYING}
          </button>
        </li>;
      })}
    </ul>}
    <div className="intro-hood intro-rise intro-d3">
      <p><strong>Under the hood:</strong> {finale.hood}</p>
      <button type="button" className="intro-button intro-outline-light" onClick={onExplore}>{finale.explore}</button>
    </div>
    <p className="intro-credit">{creditBefore}<a href={LICENCE_URL} target="_blank" rel="noreferrer">CC BY 4.0</a>{creditAfter}</p>
  </div>;
}
