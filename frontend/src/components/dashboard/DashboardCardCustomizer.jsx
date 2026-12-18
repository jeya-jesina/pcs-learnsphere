import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Filter,
  GripVertical,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';

export function CustomizeCardsButton({ activeCount, totalCount, onClick, className = '' }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={onClick}
      className={className}
    >
      <SlidersHorizontal className="h-4 w-4 text-[#2638A8]" />
      <span>Customize Cards</span>
      <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-bold text-[#2638A8]">
        {activeCount}/{totalCount}
      </span>
    </Button>
  );
}

export function DisabledCardsEmptyState({ onOpenCustomize }) {
  return (
    <EmptyState
      icon={EyeOff}
      title="All dashboard cards are inactive"
      description="You have hidden all cards on this dashboard. Activate one or more cards to view your workspace metrics."
      action={
        <Button size="sm" onClick={onOpenCustomize}>
          <SlidersHorizontal className="h-4 w-4" />
          Customize Dashboard Cards
        </Button>
      }
    />
  );
}

function shuffleIds(ids) {
  if (ids.length < 2) return ids;
  const copy = [...ids];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  // Ensure at least one item moved when 2+ items exist
  if (copy.every((id, idx) => id === ids[idx])) {
    [copy[0], copy[1]] = [copy[1], copy[0]];
  }
  return copy;
}

function CustomizeCardsBody({
  cards,
  activeMap,
  defaultMap,
  order,
  defaultOrder,
  onSave,
  onClose,
}) {
  const fallbackOrder = useMemo(() => cards.map((c) => c.id), [cards]);
  const [draft, setDraft] = useState(() => ({ ...activeMap }));
  const [draftOrder, setDraftOrder] = useState(() =>
    Array.isArray(order) && order.length > 0 ? [...order] : fallbackOrder
  );
  const [draggedId, setDraggedId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);

  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const groupedCards = useMemo(() => {
    const groups = [];
    const seen = new Map();
    for (const card of cards) {
      const groupName = card.group || 'Dashboard Cards';
      if (!seen.has(groupName)) {
        const entry = { name: groupName, items: [] };
        seen.set(groupName, entry);
        groups.push(entry);
      }
    }

    for (const id of draftOrder) {
      const card = cardById.get(id);
      if (!card) continue;
      const groupName = card.group || 'Dashboard Cards';
      seen.get(groupName)?.items.push(card);
    }

    // Safety fallback for any card missing from draftOrder
    for (const card of cards) {
      if (!draftOrder.includes(card.id)) {
        const groupName = card.group || 'Dashboard Cards';
        seen.get(groupName)?.items.push(card);
      }
    }

    return groups;
  }, [cards, cardById, draftOrder]);

  const draftActiveCount = cards.filter((c) => Boolean(draft[c.id])).length;

  const toggleCard = (id) => {
    setDraft((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setAll = (value) => {
    setDraft(
      cards.reduce((acc, card) => {
        acc[card.id] = value;
        return acc;
      }, {})
    );
  };

  const moveWithinGroup = (groupItems, cardId, direction) => {
    const idx = groupItems.findIndex((c) => c.id === cardId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= groupItems.length) return;

    const targetId = groupItems[targetIdx].id;
    setDraftOrder((prev) => {
      const next = [...prev];
      const posA = next.indexOf(cardId);
      const posB = next.indexOf(targetId);
      if (posA === -1 || posB === -1) return prev;
      [next[posA], next[posB]] = [next[posB], next[posA]];
      return next;
    });
  };

  const reorderByDrop = (sourceId, targetId) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const sourceCard = cardById.get(sourceId);
    const targetCard = cardById.get(targetId);
    if (!sourceCard || !targetCard) return;
    if ((sourceCard.group || 'Dashboard Cards') !== (targetCard.group || 'Dashboard Cards')) {
      return;
    }

    setDraftOrder((prev) => {
      const next = [...prev];
      const fromIdx = next.indexOf(sourceId);
      const toIdx = next.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, sourceId);
      return next;
    });
  };

  const handleShuffle = () => {
    const nextIds = [];
    for (const group of groupedCards) {
      const ids = group.items.map((c) => c.id);
      nextIds.push(...shuffleIds(ids));
    }
    setDraftOrder(nextIds);
    toast.success('Card order shuffled. Click Save Selection to apply.');
  };

  const handleResetDraft = () => {
    setDraft({ ...defaultMap });
    setDraftOrder(
      Array.isArray(defaultOrder) && defaultOrder.length > 0 ? [...defaultOrder] : fallbackOrder
    );
  };

  const handleSave = () => {
    onSave(draft, draftOrder);
    toast.success('Dashboard cards updated.');
    onClose();
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2E7FB] bg-[#F6F8FC] px-4 py-3">
        <div className="text-xs">
          <span className="font-bold text-[#11156B]">{draftActiveCount}</span>{' '}
          <span className="text-slate-600">of {cards.length} cards active</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={handleShuffle}>
            <Shuffle className="h-3.5 w-3.5 text-[#2638A8]" />
            Shuffle
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setAll(true)}>
            <Eye className="h-3.5 w-3.5" />
            Activate All
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setAll(false)}>
            <EyeOff className="h-3.5 w-3.5" />
            Deactivate All
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={handleResetDraft}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-0 space-y-5 overflow-y-auto pr-1.5">
        {groupedCards.map((group) => (
          <div key={group.name} className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                {group.name}
              </p>
              <span className="text-[11px] text-slate-400">
                Drag or use arrows to reorder
              </span>
            </div>
            <div className="space-y-2">
              {group.items.map((card, idx) => {
                const active = Boolean(draft[card.id]);
                const isDragged = draggedId === card.id;
                const isDropTarget = dragOverId === card.id && draggedId && draggedId !== card.id;

                return (
                  <div
                    key={card.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedId(card.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', card.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverId !== card.id) setDragOverId(card.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === card.id) setDragOverId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sourceId = draggedId || e.dataTransfer.getData('text/plain');
                      reorderByDrop(sourceId, card.id);
                      setDraggedId(null);
                      setDragOverId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDragOverId(null);
                    }}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition ${
                      isDropTarget
                        ? 'border-[#2638A8] bg-[#EEF2FF]/70 ring-2 ring-[#2638A8]/20'
                        : active
                          ? 'border-[#4F6BED]/50 bg-[#F8FAFF]'
                          : 'border-[#E2E7FB] bg-white opacity-80 hover:opacity-100'
                    } ${isDragged ? 'opacity-50' : ''}`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        title="Drag to reorder"
                        className="flex h-8 w-6 shrink-0 cursor-grab items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF2FF] hover:text-[#2638A8] active:cursor-grabbing"
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF2FF] text-[11px] font-bold text-[#2638A8]">
                        {idx + 1}
                      </span>
                      <div
                        onClick={() => toggleCard(card.id)}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#11156B]">{card.label}</span>
                          {card.requiredDefault && (
                            <Badge tone="blue">Required Default</Badge>
                          )}
                          <Badge tone={active ? 'success' : 'slate'}>
                            {active ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                        {card.description && (
                          <p className="mt-0.5 text-xs text-slate-500 line-clamp-2">
                            {card.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <div className="flex items-center gap-1 rounded-lg border border-[#E2E7FB] bg-white p-0.5">
                        <button
                          type="button"
                          onClick={() => moveWithinGroup(group.items, card.id, -1)}
                          disabled={idx === 0}
                          aria-label={`Move ${card.label} up`}
                          title="Move up"
                          className="rounded-md p-1 text-slate-500 transition hover:bg-[#EEF2FF] hover:text-[#2638A8] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveWithinGroup(group.items, card.id, 1)}
                          disabled={idx === group.items.length - 1}
                          aria-label={`Move ${card.label} down`}
                          title="Move down"
                          className="rounded-md p-1 text-slate-500 transition hover:bg-[#EEF2FF] hover:text-[#2638A8] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        aria-label={`Toggle ${card.label}`}
                        onClick={() => toggleCard(card.id)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          active ? 'bg-[#2638A8]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                            active ? 'translate-x-5.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#EDF1FE] pt-4">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" onClick={handleSave}>
          <Check className="h-4 w-4" />
          Save Selection
        </Button>
      </div>
    </div>
  );
}

export function DashboardIconToggle({
  id,
  label,
  active,
  hasIndicator = false,
  tooltipAlign = 'right',
  onClick,
  icon: Icon,
}) {
  const tooltipId = `${id}-tooltip`;
  const tooltipPosClass =
    tooltipAlign === 'left' ? 'left-0' : 'left-0 sm:left-auto sm:right-0';
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        aria-expanded={active}
        aria-describedby={tooltipId}
        className={`peer relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#4F6BED] focus:ring-offset-1 active:scale-[0.98] ${
          active
            ? 'border-[#2638A8] bg-[#2638A8] text-white shadow-sm shadow-[#2638A8]/25 hover:border-[#11156B] hover:bg-[#11156B]'
            : 'border-[#d7defa] bg-white text-[#2638A8] hover:border-[#4F6BED] hover:bg-[#F5F7FF] hover:text-[#11156B]'
        }`}
      >
        <Icon className="h-4 w-4" />
        {hasIndicator && !active && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#4F6BED] ring-2 ring-white"
          />
        )}
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={`pointer-events-none absolute ${tooltipPosClass} top-full z-30 mt-2 whitespace-nowrap rounded-lg bg-[#11156B] px-2.5 py-1 text-[11px] font-semibold text-white opacity-0 shadow-md transition-opacity duration-150 peer-hover:opacity-100 peer-focus-visible:opacity-100`}
      >
        {label}
      </span>
    </div>
  );
}

export function DashboardCommandToggles({
  idPrefix = 'dashboard',
  customizeOpen,
  onToggleCustomize,
  showFilters,
  onToggleFilters,
  hasActiveFilters = false,
}) {
  return (
    <div className="flex items-center gap-2">
      <DashboardIconToggle
        id={`${idPrefix}-cards`}
        label="Customized Cards"
        active={customizeOpen}
        onClick={onToggleCustomize}
        icon={SlidersHorizontal}
      />
      <DashboardIconToggle
        id={`${idPrefix}-filters`}
        label="Filters"
        active={showFilters}
        hasIndicator={hasActiveFilters}
        onClick={onToggleFilters}
        icon={Filter}
      />
    </div>
  );
}

export function DashboardCollapsibleSection({ open, panelKey, children }) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key={panelKey}
          initial={reduced ? false : { opacity: 0, height: 0, y: -6 }}
          animate={{ opacity: 1, height: 'auto', y: 0 }}
          exit={reduced ? undefined : { opacity: 0, height: 0, y: -6 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="overflow-hidden -mx-1 px-1 py-1"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function CustomizeCardsPanel({
  cards,
  activeMap,
  defaultMap,
  order,
  defaultOrder,
  onSave,
  onClose,
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex max-h-[32rem] flex-col overflow-hidden">
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <CustomizeCardsBody
            cards={cards}
            activeMap={activeMap}
            defaultMap={defaultMap}
            order={order}
            defaultOrder={defaultOrder}
            onSave={onSave}
            onClose={onClose}
          />
        </div>
      </div>
    </Card>
  );
}

export function CustomizeCardsModal({
  open,
  onClose,
  cards,
  activeMap,
  defaultMap,
  order,
  defaultOrder,
  onSave,
  subtitle = 'Choose which cards are active and drag or use arrows to reorder them.',
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Customize Dashboard Cards"
      subtitle={subtitle}
      maxWidth="max-w-2xl"
      scrollBody={false}
    >
      <CustomizeCardsBody
        cards={cards}
        activeMap={activeMap}
        defaultMap={defaultMap}
        order={order}
        defaultOrder={defaultOrder}
        onSave={onSave}
        onClose={onClose}
      />
    </Modal>
  );
}
