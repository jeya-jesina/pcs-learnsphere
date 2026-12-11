import { useCallback, useMemo, useState } from 'react';
import { useAuth } from './useAuth';

function buildDefaultMap(cards) {
  return cards.reduce((acc, card) => {
    acc[card.id] = Boolean(card.defaultActive);
    return acc;
  }, {});
}

function readStoredMap(storageKey, cards) {
  const defaults = buildDefaultMap(cards);
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    const merged = { ...defaults };
    for (const card of cards) {
      if (typeof parsed[card.id] === 'boolean') {
        merged[card.id] = parsed[card.id];
      }
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function useDashboardCards(dashboardKey, cards) {
  const { user } = useAuth();
  const storageKey = `pcs_dashboard_cards_${dashboardKey}_${user?.id || 'guest'}`;

  const [savedState, setSavedState] = useState(() => ({
    key: storageKey,
    map: readStoredMap(storageKey, cards),
  }));

  const activeMap = useMemo(
    () => (savedState.key === storageKey ? savedState.map : readStoredMap(storageKey, cards)),
    [savedState, storageKey, cards]
  );

  const saveSelection = useCallback(
    (nextMap) => {
      const normalized = cards.reduce((acc, card) => {
        acc[card.id] = typeof nextMap[card.id] === 'boolean' ? nextMap[card.id] : Boolean(card.defaultActive);
        return acc;
      }, {});
      try {
        localStorage.setItem(storageKey, JSON.stringify(normalized));
      } catch {
        // Ignore storage quota errors
      }
      setSavedState({ key: storageKey, map: normalized });
    },
    [cards, storageKey]
  );

  const resetDefaults = useCallback(() => {
    const defaults = buildDefaultMap(cards);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
    setSavedState({ key: storageKey, map: defaults });
  }, [cards, storageKey]);

  const isActive = useCallback((id) => Boolean(activeMap[id]), [activeMap]);

  const activeCount = useMemo(
    () => cards.filter((card) => Boolean(activeMap[card.id])).length,
    [cards, activeMap]
  );

  return {
    activeMap,
    isActive,
    saveSelection,
    resetDefaults,
    activeCount,
    totalCount: cards.length,
    defaultMap: useMemo(() => buildDefaultMap(cards), [cards]),
  };
}
