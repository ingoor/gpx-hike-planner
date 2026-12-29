// A finger on an elevation profile. Recharts reports it through onTouchMove, never through onMouseMove, and the
// value stays when the finger is lifted, so there is time to look at the map.
import { useEffect } from 'react';

// Class for the box around the chart. A touch keeps reporting to the element it began on, and Recharts replaces its
// drawing when the app renders, which happens as soon as the point moves; so the touch must begin on the chart's frame.
export const PROFILE_TOUCH = '[&_.recharts-surface]:pointer-events-none';

// Chart handler for onTouchMove; two fingers zoom the profile, so they do not move the point
export const oneFinger = (handler) => (state, e) => { if (e?.touches?.length === 1) handler(state); };

// Lets go of the point, on the profile and through the chart's onMouseLeave also on the map, when a finger touches
// something else, or when the points change. Touching a map keeps it, to zoom in on the point.
export function useProfileRelease(el, points) {
  useEffect(() => {
    if (!el) return undefined;
    const release = () => el.querySelector('.recharts-wrapper')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const onDown = (e) => {
      if (e.pointerType === 'touch' && !el.contains(e.target) && !e.target.closest?.('.leaflet-container')) release();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => { document.removeEventListener('pointerdown', onDown, true); release(); };
  }, [el, points]);
}
