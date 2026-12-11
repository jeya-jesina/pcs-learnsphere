import { useMemo, useState } from 'react';
import { Check, Eye, EyeOff, RotateCcw, SlidersHorizontal } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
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

function CustomizeCardsBody({ cards, activeMap, defaultMap, onSave, onClose }) {
  const [draft, setDraft] = useState(() => ({ ...activeMap }));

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
      seen.get(groupName).items.push(card);
    }
    return groups;
  }, [cards]);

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

  const handleResetDraft = () => {
    setDraft({ ...defaultMap });
  };

  const handleSave = () => {
    onSave(draft);
    toast.success('Dashboard cards updated.');
    onClose();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E7FB] bg-[#F6F8FC] px-4 py-3">
        <div className="text-xs">
          <span className="font-bold text-[#11156B]">{draftActiveCount}</span>{' '}
          <span className="text-slate-600">of {cards.length} cards active</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      <div className="space-y-5 max-h-[52vh] overflow-y-auto pr-1">
        {groupedCards.map((group) => (
          <div key={group.name} className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {group.name}
            </p>
            <div className="space-y-2">
              {group.items.map((card) => {
                const active = Boolean(draft[card.id]);
                return (
                  <button
                    key={card.id}
                    type="button"
                    role="switch"
                    aria-checked={active}
                    onClick={() => toggleCard(card.id)}
                    className={`flex w-full items-center justify-between gap-4 rounded-xl border p-3.5 text-left transition cursor-pointer ${
                      active
                        ? 'border-[#4F6BED]/50 bg-[#F8FAFF]'
                        : 'border-[#E2E7FB] bg-white opacity-80 hover:opacity-100'
                    }`}
                  >
                    <div className="min-w-0">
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
                        <p className="mt-1 text-xs text-slate-500">{card.description}</p>
                      )}
                    </div>
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        active ? 'bg-[#2638A8]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                          active ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-end gap-2.5 border-t border-[#EDF1FE] pt-4">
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

export function CustomizeCardsModal({
  open,
  onClose,
  cards,
  activeMap,
  defaultMap,
  onSave,
  subtitle = 'Choose which cards are active or inactive on your dashboard.',
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Customize Dashboard Cards"
      subtitle={subtitle}
      maxWidth="max-w-2xl"
    >
      <CustomizeCardsBody
        cards={cards}
        activeMap={activeMap}
        defaultMap={defaultMap}
        onSave={onSave}
        onClose={onClose}
      />
    </Modal>
  );
}
