import { describe, expect, it } from 'vitest';
import { advanceTour, tourStep, TOUR_STEPS } from '../src/next/ui/tour';

describe('P15 first-launch tour', () => {
  const none = { stirred: false, objects: 0, forceOn: false };
  it('goes stir, object, force, then the end, each done by doing it', () => {
    expect(TOUR_STEPS).toEqual(['stir', 'object', 'force']);
    expect(tourStep(none, [])).toBe('stir');
    let done = advanceTour({ ...none, stirred: true }, []);
    expect(done).toEqual(['stir']);
    expect(tourStep({ ...none, stirred: true }, done)).toBe('object');
    done = advanceTour({ stirred: true, objects: 1, forceOn: false }, done);
    expect(tourStep({ stirred: true, objects: 1, forceOn: false }, done)).toBe('force');
    done = advanceTour({ stirred: true, objects: 1, forceOn: true }, done);
    expect(done).toEqual(['stir', 'object', 'force']);
    expect(tourStep({ stirred: true, objects: 1, forceOn: true }, done)).toBe('end');
  });
  it('takes the steps in order: a later fact waits its turn, a done step stays done', () => {
    expect(advanceTour({ stirred: false, objects: 2, forceOn: true }, [])).toEqual([]);
    expect(tourStep({ stirred: false, objects: 2, forceOn: true }, [])).toBe('stir');
    expect(advanceTour({ stirred: true, objects: 2, forceOn: true }, [])).toEqual([
      'stir',
      'object',
      'force',
    ]);
    expect(tourStep({ stirred: false, objects: 0, forceOn: false }, ['stir'])).toBe('object'); // the object removed later does not undo a step
  });
});
