import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function ClassUpdatesPage() {
  const [updates, setUpdates] = useState([]);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reviewModal, setReviewModal] = useState(null);
  const [reviewAction, setReviewAction] = useState('confirm');
  const [reviewNotes, setReviewNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadUpdates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/class-updates', { params: filter ? { review_status: filter } : {} });
      setUpdates(data.class_updates || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadUpdates();
  }, [loadUpdates]);

  const handleConfirmDirect = async (upd) => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/super-admin/class-updates/${upd.id}/confirm`, {
        action: 'confirm',
        mark_topic_completed: true,
      });
      toast.success(data.message);
      loadUpdates();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitReview = async (e) => {
    e.preventDefault();
    if (!reviewModal) return;
    setSaving(true);
    try {
      const { data } = await api.patch(`/super-admin/class-updates/${reviewModal.id}/confirm`, {
        action: reviewAction,
        review_notes: reviewNotes,
        mark_topic_completed: reviewAction === 'confirm',
      });
      toast.success(data.message);
      setReviewModal(null);
      setReviewNotes('');
      loadUpdates();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const batchOptions = useMemo(
    () => extractUniqueOptions(updates, (u) => u.batch?.id, (u) => u.batch?.name),
    [updates]
  );

  const courseOptions = useMemo(
    () => extractUniqueOptions(updates, (u) => u.course?.id, (u) => u.course?.title),
    [updates]
  );

  const filteredUpdates = useMemo(() => {
    return updates.filter((upd) => {
      if (batchFilter && String(upd.batch?.id || '') !== String(batchFilter)) return false;
      if (courseFilter && String(upd.course?.id || '') !== String(courseFilter)) return false;
      return matchesSearch(
        [
          upd.topic_covered,
          upd.class_summary,
          upd.trainer?.name,
          upd.trainer?.user_code,
          upd.batch?.name,
          upd.batch?.batch_code,
          upd.course?.title,
        ],
        search
      );
    });
  }, [updates, batchFilter, courseFilter, search]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadUpdates} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Trainer Class Updates' }]}
        title="Trainer Daily Class Completion Updates"
        subtitle="Review post-class reports from Trainers and confirm session completion to update lesson progress and unlock the next lesson."
        actions={
          <div className="w-56">
            <Select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">All Reports</option>
              <option value="submitted">Awaiting Confirmation</option>
              <option value="confirmed">Confirmed</option>
              <option value="revision_requested">Revision Requested</option>
            </Select>
          </div>
        }
      />

      {updates.length > 0 && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search topic, trainer, batch, or summary..."
          selects={[
            {
              key: 'course',
              value: courseFilter,
              onChange: setCourseFilter,
              allLabel: 'All Courses',
              options: courseOptions,
            },
            {
              key: 'batch',
              value: batchFilter,
              onChange: setBatchFilter,
              allLabel: 'All Batches',
              options: batchOptions,
            },
          ]}
          resultCount={filteredUpdates.length}
          totalCount={updates.length}
          onClear={() => {
            setSearch('');
            setCourseFilter('');
            setBatchFilter('');
            setFilter('');
          }}
        />
      )}

      {filteredUpdates.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title={updates.length === 0 ? 'No class completion updates yet' : 'No matching class updates'}
          description={
            updates.length === 0
              ? 'Trainer reports submitted after weekend classes appear here for authorization.'
              : 'Try adjusting your search or filter criteria.'
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredUpdates.map((upd) => (
            <Card key={upd.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="navy">{upd.batch?.name} ({upd.batch?.batch_code})</Badge>
                    <Badge tone="blue">{upd.course?.title}</Badge>
                    {upd.day_number && <Badge tone="purple">Day {upd.day_number}</Badge>}
                    <Badge status={upd.completion_status}>{upd.completion_status}</Badge>
                  </div>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{upd.topic_covered}</h3>
                  <p className="text-xs text-slate-500">
                    Trainer: <strong>{upd.trainer?.name}</strong> ({upd.trainer?.user_code}) · Date: {formatDate(upd.class_date)} · Time: {upd.actual_start_time || '—'} - {upd.actual_end_time || '—'}
                  </p>
                </div>
                <Badge status={upd.review_status}>{upd.review_status.replace('_', ' ')}</Badge>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl bg-[#F6F8FC] border border-[#EDF1FE] p-3 text-xs text-slate-700">
                <div>
                  <p><strong>Class Summary:</strong> {upd.class_summary}</p>
                  {upd.notes_summary && <p className="mt-1"><strong>Notes Summary:</strong> {upd.notes_summary}</p>}
                  {upd.notes_file_name && <p className="mt-1"><strong>Uploaded Notes File:</strong> {upd.notes_file_name}</p>}
                </div>
                <div>
                  {upd.tasks_assigned && <p><strong>Tasks Assigned:</strong> {upd.tasks_assigned}</p>}
                  {upd.student_participation && <p className="mt-1"><strong>Student Participation:</strong> {upd.student_participation}</p>}
                  {upd.additional_remarks && <p className="mt-1"><strong>Remarks:</strong> {upd.additional_remarks}</p>}
                  {upd.confirmer && <p className="mt-1 text-emerald-700 font-semibold">Confirmed by {upd.confirmer.name} on {formatDate(upd.confirmed_at, true)}</p>}
                </div>
              </div>

              {upd.review_status !== 'confirmed' && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" loading={saving} onClick={() => handleConfirmDirect(upd)}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Completion & Update Lesson Progress
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setReviewModal(upd);
                      setReviewAction('request_revision');
                      setReviewNotes('');
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Request Revision
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal open={Boolean(reviewModal)} onClose={() => setReviewModal(null)} title="Request Revision on Class Update">
        <form onSubmit={submitReview} className="space-y-3.5">
          <Textarea
            label="Revision Instructions for Trainer"
            rows={3}
            placeholder="Describe what needs to be updated or clarified"
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReviewModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Send Revision Request</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
