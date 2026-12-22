import { useState } from 'react';
import { BarChart3, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';

export function PollMessageCard({ msg, onVote, isDark = false }) {
  const poll = msg.poll;
  if (!poll) return null;

  return (
    <div className="space-y-2.5 min-w-[240px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={isDark ? 'blue' : 'navy'}>
          <BarChart3 className="h-3 w-3 inline mr-1" /> Class Poll
        </Badge>
        {poll.day_number && <Badge tone="blue">Day {poll.day_number}</Badge>}
        {poll.topic && (
          <span className={`text-[11px] font-medium ${isDark ? 'text-blue-100' : 'text-[#2638A8]'}`}>
            {poll.topic}
          </span>
        )}
      </div>

      <p className={`text-sm font-bold ${isDark ? 'text-white' : 'text-[#11156B]'}`}>
        {poll.question}
      </p>

      <div className="space-y-1.5">
        {(poll.options || []).map((opt) => {
          const isSelected = poll.my_vote_option_id === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onVote(msg.id, opt.id)}
              className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                isSelected
                  ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B] font-semibold'
                  : 'border-[#D8E1FB] bg-white text-[#171A35] hover:border-[#4F6BED]'
              }`}
            >
              <div
                className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                  isSelected ? 'bg-[#2638A8]/15' : 'bg-[#EEF2FF]/70'
                }`}
                style={{ width: `${opt.percentage || 0}%` }}
              />
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 min-w-0">
                  {isSelected && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                  <span className="truncate">{opt.text}</span>
                </span>
                <span className="shrink-0 text-[11px] font-bold text-[#2638A8]">
                  {opt.votes_count || 0} ({opt.percentage || 0}%)
                </span>
              </div>
              {opt.voters?.length > 0 && (
                <p className="relative z-10 mt-1 text-[10px] text-slate-500 truncate">
                  Voted: {opt.voters.map((v) => v.name).filter(Boolean).join(', ')}
                </p>
              )}
            </button>
          );
        })}
      </div>

      <p className={`text-[10px] ${isDark ? 'text-blue-200' : 'text-slate-500'}`}>
        {poll.total_votes || 0} {(poll.total_votes || 0) === 1 ? 'vote' : 'votes'} · Tap an option to vote or change vote
      </p>
    </div>
  );
}

export function PollComposer({ onSubmit, onCancel, sending = false }) {
  const [question, setQuestion] = useState('');
  const [dayNumber, setDayNumber] = useState('');
  const [topic, setTopic] = useState('');
  const [options, setOptions] = useState(['', '']);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanedOptions = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || cleanedOptions.length < 2) return;
    const result = await onSubmit({
      poll_question: question.trim(),
      poll_options: cleanedOptions,
      day_number: dayNumber ? Number(dayNumber) : undefined,
      topic: topic.trim() || undefined,
    });
    if (result === false) return;
    setQuestion('');
    setDayNumber('');
    setTopic('');
    setOptions(['', '']);
  };

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-[#C7D2FE] bg-[#F8FAFF] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold text-[#11156B] flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-[#2638A8]" /> Create Class Poll (Trainer Only)
        </p>
        <button type="button" onClick={onCancel} className="text-xs font-semibold text-rose-600 cursor-pointer">
          Close
        </button>
      </div>
      <Input
        placeholder="Ask a class question (e.g. Today's Python topic clear?)"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        required
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Input
          type="number"
          min="1"
          placeholder="Day # (optional)"
          value={dayNumber}
          onChange={(e) => setDayNumber(e.target.value)}
        />
        <div className="sm:col-span-2">
          <Input
            placeholder="Topic (optional, e.g. Variables & Data Types)"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        {options.map((opt, idx) => (
          <div key={idx} className="flex items-center gap-1.5">
            <Input
              placeholder={`Option ${idx + 1}`}
              value={opt}
              onChange={(e) => setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
              required
              className="flex-1"
            />
            {options.length > 2 && (
              <button
                type="button"
                onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                title="Remove option"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        {options.length < 6 ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOptions((prev) => [...prev, ''])}
          >
            <Plus className="h-3.5 w-3.5" /> Add Option
          </Button>
        ) : <span />}
        <Button type="submit" size="sm" loading={sending}>
          Post Poll to Group
        </Button>
      </div>
    </form>
  );
}
