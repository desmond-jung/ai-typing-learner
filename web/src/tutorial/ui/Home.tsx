import { useEffect, useMemo, useState } from 'react';
import type { KeyId } from '../contracts';
import { fingerWords } from '../content/finger-map';
import { keyLabel } from '../content/keys';
import { lessonById, PHASES } from '../content/lessons';
import { REPAIR } from '../content/repair';
import type { Habit } from '../engine/habits';
import { advice, canStartLesson } from '../engine/session';
import { COPY } from '../content/feedback-copy';
import { isPassed, lessonStatus, nextLesson, passSessions, repairedAt, skipped, type NodeStatus, type State } from '../store/progress';

const WORD: Record<NodeStatus, string> = { locked: 'Locked', available: 'Start', passed: 'Again', mastered: 'Again' };

interface Props {
  state: State;
  habits: Habit[];
  minutes: number;
  saving: boolean;
  onLesson: (id: string) => void;
  onKey: (k: KeyId) => void;
  onCalibrate: () => void;
}

type CategoryId = string; // phase title, or 'repair'

export function Home({ state, habits, minutes, saving, onLesson, onCalibrate }: Props) {
  const next = nextLesson(state);
  const skip = skipped(state);
  const open = canStartLesson(minutes);
  const tip = advice(minutes);
  const repaired = repairedAt(state);
  const offered = new Set(habits.map((h) => h.lesson));
  const repair = REPAIR.filter((l) => offered.has(l.id) || state.lessons[l.id]);

  const categories = useMemo(() => {
    type Cat = { id: string; title: string; lessons: typeof PHASES[number]['lessons'] | typeof repair; kind: 'phase' | 'repair' };
    const cats: Cat[] = PHASES.map((p) => ({
      id: p.title,
      title: p.title,
      lessons: p.lessons,
      kind: 'phase',
    }));
    if (repair.length) {
      cats.push({
        id: 'repair',
        title: 'Fix a habit',
        lessons: repair,
        kind: 'repair',
      });
    }
    return cats;
  }, [repair]);

  const defaultCat = useMemo(() => {
    if (next) {
      const phase = PHASES.find((p) => p.lessons.some((l) => l.id === next.id));
      if (phase) return phase.title;
    }
    return categories[0]?.id ?? PHASES[0].title;
  }, [next, categories]);

  const [cat, setCat] = useState<CategoryId>(defaultCat);
  useEffect(() => {
    if (!categories.some((c) => c.id === cat)) setCat(defaultCat);
  }, [categories, cat, defaultCat]);

  const active = categories.find((c) => c.id === cat) ?? categories[0];
  const passedInCat = active ? active.lessons.filter((l) => isPassed(state, l.id)).length : 0;

  return (
    <div className="t-page t-home">
      <div className="t-head">
        <div>
          <h2>Lessons</h2>
          {tip !== 'fine' && <p className="t-head-note">{COPY.session[tip]}</p>}
          {!saving && <p className="t-head-note warn">This browser isn’t saving progress.</p>}
        </div>
        <button className="secondary" onClick={onCalibrate}>
          Change keyboard
        </button>
      </div>

      <div className="t-browse">
        <nav className="t-cats" aria-label="Lesson categories">
          {categories.map((c) => {
            const done = c.lessons.filter((l) => isPassed(state, l.id)).length;
            const hasNext = next && c.lessons.some((l) => l.id === next.id);
            return (
              <button
                key={c.id}
                type="button"
                className={`t-cat${c.id === active?.id ? ' active' : ''}${hasNext ? ' has-next' : ''}`}
                aria-current={c.id === active?.id ? 'true' : undefined}
                onClick={() => setCat(c.id)}
              >
                <span className="t-cat-title">{c.title}</span>
                <span className="t-cat-meta">
                  {done}/{c.lessons.length}
                  {hasNext ? ' · next' : ''}
                </span>
              </button>
            );
          })}
        </nav>

        <section className="t-lessons-panel" aria-label={active?.title ?? 'Lessons'}>
          <div className="t-lessons-panel-head">
            <h3>{active?.title}</h3>
            <p>
              {passedInCat} of {active?.lessons.length ?? 0} complete
            </p>
          </div>

          <ol className="t-lesson-rows">
            {active?.kind === 'repair'
              ? active.lessons.map((l, i) => {
                  const h = habits.find((x) => x.lesson === l.id);
                  const days = passSessions(state, l.id, h ? (repaired[l.id] ?? 0) : 0);
                  const st = lessonStatus(state, l.id, skip);
                  return (
                    <li key={l.id} className={`t-lesson-row ${st}${next?.id === l.id ? ' next' : ''}`}>
                      <span className="t-lesson-num">{i + 1}</span>
                      <div className="t-lesson-meta">
                        <strong>{l.title}</strong>
                        <span>
                          {h
                            ? `Your ${fingerWords(h.used)} keeps taking ${keyLabel(h.key)} (${h.count} times).`
                            : isPassed(state, l.id)
                              ? 'Fixed.'
                              : `Passed in ${Math.min(days, 3)} of 3 separate sessions.`}
                        </span>
                      </div>
                      <button
                        className={next?.id === l.id ? undefined : 'secondary'}
                        disabled={st === 'locked' || (!open && st === 'available' && next?.id === l.id)}
                        title={st === 'locked' ? `Opens after ${l.requires.map((r) => lessonById(r)?.title).join(', ')}` : undefined}
                        onClick={() => onLesson(l.id)}
                      >
                        {WORD[st]}
                      </button>
                    </li>
                  );
                })
              : active?.lessons.map((l, i) => {
                  const st = lessonStatus(state, l.id, skip);
                  const isNext = next?.id === l.id;
                  return (
                    <li key={l.id} className={`t-lesson-row ${st}${isNext ? ' next' : ''}`}>
                      <span className="t-lesson-num">{i + 1}</span>
                      <div className="t-lesson-meta">
                        <strong>{l.title}</strong>
                        <span>{l.see.narration}</span>
                      </div>
                      <button
                        className={isNext ? undefined : 'secondary'}
                        disabled={st === 'locked'}
                        title={st === 'locked' ? `Opens after ${l.requires.map((r) => lessonById(r)?.title).join(', ')}` : undefined}
                        onClick={() => onLesson(l.id)}
                      >
                        {!open && isNext ? 'Start anyway' : WORD[st]}
                      </button>
                    </li>
                  );
                })}
          </ol>
          {!open && next && active?.lessons.some((l) => l.id === next.id) && (
            <p className="t-note">{COPY.session.tooLate}</p>
          )}
        </section>
      </div>
    </div>
  );
}
