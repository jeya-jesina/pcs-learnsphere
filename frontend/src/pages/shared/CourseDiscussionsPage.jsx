import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpRight, BarChart3, MessageSquare, Pin, Reply, Search, Send, Smile, Trash2, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { PollComposer, PollMessageCard } from '../../components/chat/PollCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import {
  CHAT_PII_RESTRICTION_MESSAGE,
  containsAnyPersonalInformation,
  isChatPiiRestrictedRole,
} from '../../utils/chatPiiProtection';
import { formatDate, getApiErrorMessage, getHomePathForUser, showApiErrorToast } from '../../utils/formatters';

const QUICK_EMOJIS = ['👍', '👏', '💡', '🔥'];

export function CourseDiscussionsPage() {
  const { user } = useAuth();
  const canViewMembers = true;
  const mountedRef = useRef(true);
  const [rooms, setRooms] = useState([]);
  const [activeRoom, setActiveRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [availableLessons, setAvailableLessons] = useState([]);
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [participants, setParticipants] = useState({ students: [], trainers: [], courses: [], category_name: null });
  const [showMembers, setShowMembers] = useState(true);
  const [showPollComposer, setShowPollComposer] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [body, setBody] = useState('');
  const [messageType, setMessageType] = useState('message');
  const [resourceUrl, setResourceUrl] = useState('');
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [piiWarning, setPiiWarning] = useState('');
  const [error, setError] = useState(null);
  const [docViewer, setDocViewer] = useState(null);

  const canCreatePoll = user?.role === 'trainer' || user?.role === 'super_admin';
  const piiRestricted = isChatPiiRestrictedRole(user?.role);

  const notifyPiiBlocked = (message = CHAT_PII_RESTRICTION_MESSAGE) => {
    setPiiWarning(message);
    toast(message, {
      id: 'chat-pii-warning',
      icon: '⚠️',
      duration: 5000,
      style: {
        background: '#FFFBEB',
        color: '#92400E',
        border: '1px solid #FCD34D',
      },
    });
  };

  const handleMaterialCompletionNotice = (meta = {}) => {
    if (!meta?.lessonCompleted) return;
    const dayPrefix = meta.dayNumber ? `Day ${meta.dayNumber} lesson` : 'Missed lesson';
    const progressSuffix = meta.progressPct !== undefined && meta.progressPct !== null && meta.progressPct !== ''
      ? ` (${meta.progressPct}% course progress)`
      : '';
    toast.success(`${dayPrefix} marked Completed through Study Materials${progressSuffix}. Attendance remains unchanged.`);
  };

  const openViewOnlyAttachment = async (msg) => {
    try {
      const res = await api.get(`/discussion-messages/${msg.id}/attachment`, { responseType: 'blob' });
      const completedViaMaterials = res.headers?.['x-lesson-completed'] === '1';
      if (completedViaMaterials) {
        handleMaterialCompletionNotice({
          lessonCompleted: true,
          dayNumber: res.headers?.['x-lesson-day'] || msg.lesson?.day_number || msg.material_metadata?.day_number,
          progressPct: res.headers?.['x-course-progress'],
        });
        if (activeRoom?.id) loadMessages(activeRoom.id);
      }
      const mime = res.headers?.['content-type'] || res.data?.type || 'text/plain';
      if (mime.startsWith('text/')) {
        const textContent = await res.data.text();
        setDocViewer({ title: msg.attachment_name || 'Shared Summary Document', mime, textContent, url: null });
        return;
      }
      const url = URL.createObjectURL(res.data);
      setDocViewer({ title: msg.attachment_name || 'Shared Document', mime, url, textContent: null });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open document in view-only mode.'));
    }
  };

  const openViewOnlyMaterialNote = async (msg) => {
    try {
      if (user?.role === 'student') {
        const { data } = await api.post(`/discussion-messages/${msg.id}/view`);
        if (data?.lesson_completed) {
          handleMaterialCompletionNotice({
            lessonCompleted: true,
            dayNumber: data.day_number,
            progressPct: data.progress_percent,
          });
        }
        if (activeRoom?.id) loadMessages(activeRoom.id);
      }
      if (!msg.resource_url) {
        const title = msg.lesson?.day_number
          ? `Day ${msg.lesson.day_number} Notes — ${msg.lesson.title}`
          : msg.material_metadata?.day_number
          ? `Day ${msg.material_metadata.day_number} Study Notes`
          : 'Trainer Shared Study Notes';
        setDocViewer({ title, mime: 'text/plain', textContent: msg.body || '', url: null });
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open study notes.'));
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/discussions');
      if (!mountedRef.current) return;
      const list = data.discussions || [];
      setRooms(list);
      const firstRoom = list[0] || null;
      setActiveRoom((prev) => prev || firstRoom);
      if (firstRoom?.participants) {
        setParticipants((prev) =>
          (prev.students?.length || prev.trainers?.length || prev.courses?.length) ? prev : firstRoom.participants
        );
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = showApiErrorToast(err);
      setError(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async (roomId) => {
    if (!roomId) return;
    try {
      const { data } = await api.get(`/discussions/${roomId}/messages`, {
        params: {
          ...(search ? { search } : {}),
          ...(typeFilter ? { message_type: typeFilter } : {}),
        },
      });
      setMessages(data.messages || []);
      if (Array.isArray(data.available_lessons)) {
        setAvailableLessons(data.available_lessons);
      }
      if (data.participants) {
        setParticipants(data.participants);
      }
    } catch {
      // silent polling fallback
    }
  }, [search, typeFilter]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (!activeRoom?.id) return undefined;
    loadMessages(activeRoom.id);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadMessages(activeRoom.id);
      }
    }, 4500);
    return () => clearInterval(interval);
  }, [activeRoom?.id, loadMessages]);

  const checkPiiBeforeSend = (values) => {
    if (piiRestricted && containsAnyPersonalInformation(values)) {
      notifyPiiBlocked();
      return true;
    }
    return false;
  };

  const handleSend = async (e) => {
    e?.preventDefault?.();
    if (!activeRoom || (!body.trim() && !attachmentFile)) return;
    if (checkPiiBeforeSend([body, resourceUrl])) {
      return;
    }
    setPiiWarning('');
    setSending(true);
    try {
      const fd = new FormData();
      if (body.trim()) fd.append('body', body.trim());
      fd.append('message_type', messageType);
      if (replyTo?.id) fd.append('parent_id', replyTo.id);
      if (resourceUrl) fd.append('resource_url', resourceUrl);
      if (selectedLessonId && (attachmentFile || messageType === 'resource')) {
        fd.append('lesson_id', selectedLessonId);
      }
      if (attachmentFile) fd.append('attachment', attachmentFile);
      const { data } = await api.post(`/discussions/${activeRoom.id}/messages`, fd);
      if (data.schedule_updated) {
        toast.success('Class schedule updated automatically.');
      }
      setBody('');
      setResourceUrl('');
      setAttachmentFile(null);
      setSelectedLessonId('');
      setReplyTo(null);
      setPiiWarning('');
      await loadMessages(activeRoom.id);
    } catch (err) {
      if (err?.response?.data?.code === 'PII_BLOCKED') {
        notifyPiiBlocked(err.response.data.message || CHAT_PII_RESTRICTION_MESSAGE);
      } else {
        toast.error(getApiErrorMessage(err));
      }
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (checkPiiBeforeSend([body, resourceUrl])) {
        e.preventDefault();
      }
    }
  };

  const handleCreatePoll = async (pollPayload) => {
    if (!activeRoom) return false;
    const pollTexts = [
      pollPayload?.poll_question,
      pollPayload?.topic,
      ...(Array.isArray(pollPayload?.poll_options) ? pollPayload.poll_options : []),
    ];
    if (checkPiiBeforeSend(pollTexts)) {
      return false;
    }
    setPiiWarning('');
    setSending(true);
    try {
      await api.post(`/discussions/${activeRoom.id}/messages`, {
        message_type: 'poll',
        ...pollPayload,
      });
      toast.success('Poll posted to batch group chat.');
      setShowPollComposer(false);
      await loadMessages(activeRoom.id);
      return true;
    } catch (err) {
      if (err?.response?.data?.code === 'PII_BLOCKED') {
        notifyPiiBlocked(err.response.data.message || CHAT_PII_RESTRICTION_MESSAGE);
      } else {
        toast.error(getApiErrorMessage(err));
      }
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleVotePoll = async (messageId, optionId) => {
    try {
      const { data } = await api.post(`/discussion-messages/${messageId}/vote`, { option_id: optionId });
      setMessages((prev) => prev.map((m) => (m.id === messageId ? data.message : m)));
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const react = async (messageId, emoji) => {
    try {
      await api.post(`/discussion-messages/${messageId}/react`, { emoji });
      loadMessages(activeRoom.id);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const togglePin = async (messageId) => {
    try {
      await api.patch(`/discussion-messages/${messageId}/pin`);
      loadMessages(activeRoom.id);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const removeMessage = async (messageId) => {
    try {
      await api.delete(`/discussion-messages/${messageId}`);
      loadMessages(activeRoom.id);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadRooms} />;

  const pinnedMessages = messages.filter((m) => m.is_pinned);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: getHomePathForUser(user) }, { label: 'Course & Batch Discussions' }]}
        title="Course & Batch Group Discussions"
        subtitle="Real-time authorized cohort discussions, trainer announcements, and doubt resolution."
      />

      {rooms.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No active cohort discussion rooms"
          description="Enroll in a course or batch to join your cohort group discussion."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Rooms Sidebar */}
          <Card className="p-4 lg:col-span-4 space-y-2 h-fit">
            <h2 className="font-display text-sm font-bold text-[#11156B] px-1">Authorized Batch Rooms</h2>
            <div className="space-y-1.5 max-h-[65vh] overflow-y-auto">
              {rooms.map((room) => {
                const isSelected = activeRoom?.id === room.id;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setActiveRoom(room)}
                    className={`w-full rounded-xl p-3 text-left text-xs transition cursor-pointer border ${
                      isSelected
                        ? 'bg-[#2638A8] text-white border-[#2638A8]'
                        : 'bg-[#F8FAFF] text-[#171A35] border-[#EDF1FE] hover:bg-[#EEF2FF]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold truncate">{room.batch?.name || room.title}</span>
                      {room.unread_count > 0 && !isSelected && (
                        <Badge tone="danger">{room.unread_count}</Badge>
                      )}
                    </div>
                    <p className={`mt-1 text-[11px] truncate ${isSelected ? 'text-white/80' : 'text-slate-500'}`}>
                      {room.category_name || room.course?.title}
                      {canViewMembers && room.students_count !== null && room.students_count !== undefined
                        ? ` · ${room.students_count} Students`
                        : ''}
                      {' · '}{room.messages_count || 0} msgs
                    </p>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Active Discussion Stream */}
          <Card className="lg:col-span-8 flex flex-col overflow-hidden">
            <div className="border-b border-[#EDF1FE] p-4 space-y-2.5 bg-[#F8FAFF]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-extrabold text-[#11156B]">
                    {activeRoom?.batch?.name || activeRoom?.title}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {participants.category_name || activeRoom?.category_name || activeRoom?.course?.title}
                    {participants.courses?.length > 0 ? ` · ${participants.courses.map((c) => c.title).join(', ')}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canViewMembers && (participants.students?.length > 0 || participants.trainers?.length > 0) && (
                    <Button size="sm" variant="outline" onClick={() => setShowMembers((v) => !v)}>
                      <Users className="h-3.5 w-3.5" />{' '}
                      {user?.role === 'student'
                        ? `Trainer (${participants.trainers?.length || 0})`
                        : user?.role === 'trainer'
                        ? `Students (${participants.students?.length || 0})`
                        : `Members (${(participants.trainers?.length || 0) + (participants.students?.length || 0)})`}
                    </Button>
                  )}
                  <Input
                    placeholder="Search..."
                    icon={Search}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="py-1.5 text-xs w-36"
                  />
                  <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="py-1.5 text-xs w-36">
                    <option value="">All Types</option>
                    <option value="poll">Polls</option>
                    <option value="announcement">Announcements</option>
                    <option value="doubt">Doubts</option>
                    <option value="resource">Resources</option>
                  </Select>
                </div>
              </div>

              {canViewMembers && showMembers && (participants.students?.length > 0 || participants.trainers?.length > 0) && (
                <div className="rounded-xl border border-[#E2E7FB] bg-white p-2.5 space-y-1.5">
                  <p className="text-[11px] font-bold text-[#11156B]">
                    {user?.role === 'student'
                      ? `Assigned Trainer (${participants.trainers?.length || 0})`
                      : user?.role === 'trainer'
                      ? `Assigned Students (${participants.students?.length || 0})`
                      : `Batch Group Members (${participants.trainers?.length || 0} Trainers · ${participants.students?.length || 0} Students)`}
                  </p>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {(participants.trainers || []).map((t) => (
                      <span key={`t-${t.id}`} className="inline-flex items-center gap-1 rounded-full bg-[#11156B] text-white px-2.5 py-0.5 text-[11px] font-semibold">
                        {t.name} {t.user_code ? `(${t.user_code})` : '(Trainer)'}
                      </span>
                    ))}
                    {(participants.students || []).map((s) => (
                      <span key={`s-${s.id}`} className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF] text-[#2638A8] border border-[#D8E1FB] px-2.5 py-0.5 text-[11px] font-semibold">
                        {s.name} {s.user_code ? `(${s.user_code})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {pinnedMessages.length > 0 && (
              <div className="border-b border-amber-200 bg-amber-50/70 px-4 py-2.5 space-y-1">
                {pinnedMessages.map((pm) => (
                  <p key={pm.id} className="text-xs text-amber-900 flex items-center gap-1.5">
                    <Pin className="h-3.5 w-3.5 shrink-0" />
                    <strong>Pinned ({pm.user?.name}):</strong> {pm.body}
                  </p>
                ))}
              </div>
            )}

            <div className="flex-1 space-y-3 p-4 max-h-[52vh] overflow-y-auto bg-white">
              {messages.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No messages yet. Start the cohort discussion or post a doubt!
                </p>
              ) : (
                messages.map((msg) => {
                  const isOwn = Number(msg.user_id) === Number(user?.id);
                  const canModerate = user?.role !== 'student';
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-2xl border p-3.5 text-xs space-y-2 ${
                        msg.message_type === 'announcement'
                          ? 'border-[#2638A8]/30 bg-[#EEF2FF]/70'
                          : isOwn
                          ? 'border-[#D8E1FB] bg-[#F8FAFF]'
                          : 'border-[#EDF1FE] bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#11156B]">
                            {msg.is_bot ? 'PCS Schedule Assistant' : msg.user?.name}
                          </span>
                          <Badge tone={msg.is_bot ? 'navy' : msg.user?.role?.name === 'trainer' ? 'purple' : 'blue'}>
                            {msg.is_bot ? 'Schedule Chatbot' : msg.user?.role?.display_name}
                          </Badge>
                          {!msg.is_bot && (
                            <span className="text-[11px] text-slate-400">{msg.user?.company?.company_name}</span>
                          )}
                          {msg.message_type !== 'message' && (
                            <Badge tone={msg.message_type === 'announcement' ? 'warning' : 'success'}>
                              {msg.message_type}
                            </Badge>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {formatDate(msg.created_at, true)} {msg.edited_at ? '(edited)' : ''}
                        </span>
                      </div>

                      {msg.parent && (
                        <div className="rounded-lg border-l-2 border-[#4F6BED] bg-[#F6F8FC] px-2.5 py-1.5 text-[11px] text-slate-600">
                          Replying to <strong>{msg.parent.user?.name}:</strong> {msg.parent.body?.slice(0, 90)}
                        </div>
                      )}

                      {msg.poll ? (
                        <PollMessageCard msg={msg} onVote={handleVotePoll} />
                      ) : (
                        <p className="text-sm text-[#171A35] whitespace-pre-wrap">{msg.body}</p>
                      )}

                      {msg.has_attachment && (
                        <div>
                          <Button size="sm" variant="outline" onClick={() => openViewOnlyAttachment(msg)}>
                            <ArrowUpRight className="h-3.5 w-3.5" /> View {msg.attachment_name || 'Summary Document'} (View Only)
                          </Button>
                        </div>
                      )}

                      {!msg.has_attachment && msg.is_study_material && !msg.resource_url && (
                        <div>
                          <Button size="sm" variant="outline" onClick={() => openViewOnlyMaterialNote(msg)}>
                            <ArrowUpRight className="h-3.5 w-3.5" /> View Study Notes
                          </Button>
                        </div>
                      )}

                      {msg.resource_url && (
                        <a
                          href={msg.resource_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => {
                            if (msg.is_study_material && user?.role === 'student') {
                              openViewOnlyMaterialNote(msg);
                            }
                          }}
                          className="inline-block text-xs font-semibold text-[#2638A8] underline"
                        >
                          {msg.resource_url}
                        </a>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5">
                          {QUICK_EMOJIS.map((em) => {
                            const count = msg.reactions?.[em]?.length || 0;
                            const reacted = msg.reactions?.[em]?.includes(user?.id);
                            return (
                              <button
                                key={em}
                                type="button"
                                onClick={() => react(msg.id, em)}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] border cursor-pointer ${
                                  reacted
                                    ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B] font-semibold'
                                    : 'border-[#E2E7FB] bg-white text-slate-600 hover:bg-[#F6F8FC]'
                                }`}
                              >
                                <Smile className="h-3 w-3 hidden" />
                                <span>{em}</span>
                                {count > 0 && <span>{count}</span>}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2638A8] hover:underline cursor-pointer"
                          >
                            <Reply className="h-3 w-3" /> Reply
                          </button>
                          {canModerate && (
                            <button
                              type="button"
                              onClick={() => togglePin(msg.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:underline cursor-pointer"
                            >
                              <Pin className="h-3 w-3" /> {msg.is_pinned ? 'Unpin' : 'Pin'}
                            </button>
                          )}
                          {(isOwn || canModerate) && (
                            <button
                              type="button"
                              onClick={() => removeMessage(msg.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="border-t border-[#EDF1FE] bg-[#F8FAFF] p-4 space-y-2.5">
              {canCreatePoll && showPollComposer ? (
                <div className="space-y-2.5">
                  {piiWarning && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>{piiWarning}</span>
                    </div>
                  )}
                  <PollComposer
                    onSubmit={handleCreatePoll}
                    onCancel={() => {
                      setShowPollComposer(false);
                      setPiiWarning('');
                    }}
                    sending={sending}
                  />
                </div>
              ) : (
                <form onSubmit={handleSend} className="space-y-2.5">
                  {replyTo && (
                    <div className="flex items-center justify-between rounded-lg bg-[#EEF2FF] px-3 py-1.5 text-xs">
                      <span>Replying to <strong>{replyTo.user?.name}</strong></span>
                      <button type="button" onClick={() => setReplyTo(null)} className="font-bold text-rose-600 cursor-pointer">
                        Cancel
                      </button>
                    </div>
                  )}

                  {piiWarning && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>{piiWarning}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Select value={messageType} onChange={(e) => setMessageType(e.target.value)} className="text-xs w-44">
                        <option value="message">Cohort Message</option>
                        <option value="doubt">Ask a Doubt</option>
                        <option value="resource">Share Resource Link</option>
                        {user?.role !== 'student' && <option value="announcement">Official Announcement</option>}
                      </Select>
                      {messageType === 'resource' && (
                        <Input
                          type="url"
                          placeholder="https://..."
                          value={resourceUrl}
                          onChange={(e) => {
                            setResourceUrl(e.target.value);
                            if (piiWarning) setPiiWarning('');
                          }}
                          onKeyDown={handleComposerKeyDown}
                          className="w-56"
                        />
                      )}
                      {canCreatePoll && availableLessons.length > 0 && (messageType === 'resource' || attachmentFile) && (
                        <Select
                          value={selectedLessonId}
                          onChange={(e) => setSelectedLessonId(e.target.value)}
                          className="text-xs w-56"
                          aria-label="Select matching Day and Topic lesson"
                        >
                          <option value="">Map to Day / Topic (Auto)</option>
                          {availableLessons.map((lesson) => (
                            <option key={lesson.id} value={lesson.id}>
                              {lesson.day_number ? `Day ${lesson.day_number}: ` : ''}{lesson.title}
                            </option>
                          ))}
                        </Select>
                      )}
                    </div>
                    {canCreatePoll && (
                      <Button type="button" size="sm" variant="secondary" onClick={() => setShowPollComposer(true)}>
                        <BarChart3 className="h-3.5 w-3.5" /> Create Poll
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      placeholder={user?.role === 'trainer' ? 'Write a message or schedule update (e.g. "Today my class is at 1 PM instead of 10 AM")...' : 'Write a message to your batch cohort...'}
                      value={body}
                      onChange={(e) => {
                        setBody(e.target.value);
                        if (piiWarning) setPiiWarning('');
                      }}
                      onKeyDown={handleComposerKeyDown}
                      className="flex-1"
                    />
                    {user?.role !== 'student' && (
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
                        onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
                        className="text-[11px] max-w-[160px]"
                      />
                    )}
                    <Button type="submit" loading={sending}>
                      <Send className="h-4 w-4" />
                      Send
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </Card>
        </div>
      )}
      <Modal
        open={Boolean(docViewer)}
        onClose={() => {
          if (docViewer?.url) URL.revokeObjectURL(docViewer.url);
          setDocViewer(null);
        }}
        title={docViewer?.title || 'View-Only Document'}
        subtitle="Protected preview (downloads disabled)"
        maxWidth="max-w-4xl"
      >
        {docViewer && (
          <div onContextMenu={(e) => e.preventDefault()} className="select-none space-y-3">
            {docViewer.textContent ? (
              <pre className="whitespace-pre-wrap rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 text-xs text-slate-700 leading-relaxed max-h-[70vh] overflow-y-auto font-sans">
                {docViewer.textContent}
              </pre>
            ) : docViewer.mime?.startsWith('image/') ? (
              <img src={docViewer.url} alt={docViewer.title} className="max-h-[70vh] mx-auto rounded-xl" />
            ) : (
              <iframe title={docViewer.title} src={`${docViewer.url}#toolbar=0&navpanes=0`} className="w-full h-[70vh] rounded-xl border border-[#E2E7FB]" />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
