import { useCallback, useMemo, useState } from 'react';
import { useAuth } from './useAuth';

function buildDefaultMap(cards) {
  return cards.reduce((acc, card) => {
    acc[card.id] = Boolean(card.defaultActive);
    return acc;
  }, {});
}

function buildDefaultOrder(cards) {
  return cards.map((card) => card.id);
}

function normalizeOrder(rawOrder, cards) {
  const validIds = new Set(cards.map((c) => c.id));
  const seen = new Set();
  const normalized = [];

  if (Array.isArray(rawOrder)) {
    for (const id of rawOrder) {
      if (validIds.has(id) && !seen.has(id)) {
        seen.add(id);
        normalized.push(id);
      }
    }
  }

  for (const card of cards) {
    if (!seen.has(card.id)) {
      seen.add(card.id);
      normalized.push(card.id);
    }
  }

  return normalized;
}

function normalizeMap(rawMap, cards) {
  const defaults = buildDefaultMap(cards);
  if (!rawMap || typeof rawMap !== 'object') return defaults;
  const merged = { ...defaults };
  for (const card of cards) {
    if (typeof rawMap[card.id] === 'boolean') {
      merged[card.id] = rawMap[card.id];
    }
  }
  return merged;
}

function readStoredState(storageKey, cards) {
  const defaults = {
    map: buildDefaultMap(cards),
    order: buildDefaultOrder(cards),
  };

  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    // Support both new { map, order } format and legacy { [cardId]: boolean } format
    if (parsed.map && typeof parsed.map === 'object') {
      return {
        map: normalizeMap(parsed.map, cards),
        order: normalizeOrder(parsed.order, cards),
      };
    }

    return {
      map: normalizeMap(parsed, cards),
      order: defaults.order,
    };
  } catch {
    return defaults;
  }
}

export function useDashboardCards(dashboardKey, cards) {
  const { user } = useAuth();
  const storageKey = `pcs_dashboard_cards_${dashboardKey}_${user?.id || 'guest'}`;

  const [savedState, setSavedState] = useState(() => ({
    key: storageKey,
    ...readStoredState(storageKey, cards),
  }));

  const currentState = useMemo(
    () => (savedState.key === storageKey ? savedState : readStoredState(storageKey, cards)),
    [savedState, storageKey, cards]
  );

  const activeMap = currentState.map;
  const order = currentState.order;

  const orderedCards = useMemo(() => {
    const byId = new Map(cards.map((c) => [c.id, c]));
    return order.map((id) => byId.get(id)).filter(Boolean);
  }, [cards, order]);

  const saveSelection = useCallback(
    (nextMap, nextOrder) => {
      const normalizedMap = normalizeMap(nextMap, cards);
      const normalizedOrder = normalizeOrder(nextOrder ?? currentState.order, cards);
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ map: normalizedMap, order: normalizedOrder })
        );
      } catch {
        // Ignore storage quota errors
      }
      setSavedState({ key: storageKey, map: normalizedMap, order: normalizedOrder });
    },
    [cards, storageKey, currentState.order]
  );

  const resetDefaults = useCallback(() => {
    const defaults = {
      map: buildDefaultMap(cards),
      order: buildDefaultOrder(cards),
    };
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
    setSavedState({ key: storageKey, ...defaults });
  }, [cards, storageKey]);

  const isActive = useCallback((id) => Boolean(activeMap[id]), [activeMap]);

  const activeCount = useMemo(
    () => cards.filter((card) => Boolean(activeMap[card.id])).length,
    [cards, activeMap]
  );

  return {
    activeMap,
    order,
    orderedCards,
    isActive,
    saveSelection,
    resetDefaults,
    activeCount,
    totalCount: cards.length,
    defaultMap: useMemo(() => buildDefaultMap(cards), [cards]),
    defaultOrder: useMemo(() => buildDefaultOrder(cards), [cards]),
  };
}
