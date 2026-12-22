import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize2,
  MessageSquare,
  Paperclip,
  Pin,
  Reply,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { PollComposer, PollMessageCard } from './PollCard';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import {
  CHAT_PII_RESTRICTION_MESSAGE,
  containsAnyPersonalInformation,
  isChatPiiRestrictedRole,
} from '../../utils/chatPiiProtection';
import { formatDate, getApiErrorMessage, requiresPasswordSetup } from '../../utils/formatters';

const QUICK_EMOJIS = ['👍', '👏', '💡', '🔥'];

const DISCUSSIONS_ROUTE_BY_ROLE = {
  super_admin: '/super-admin/discussions',
  organization: '/organization/discussions',
  trainer: '/trainer/discussions',
  student: '/student/discussions',
};

function AiRobotIcon({ className = 'h-7 w-7', sparkle = true }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Antenna stem & glowing orb */}
      <line x1="18" y1="6.2" x2="18" y2="10.2" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
      <circle cx="18" cy="4.8" r="2.2" fill="#7DD3FC" />

      {/* AI sparkle accent */}
      {sparkle && (
        <path
          d="M28.6 4.4L29.4 6.6L31.6 7.4L29.4 8.2L28.6 10.4L27.8 8.2L25.6 7.4L27.8 6.6L28.6 4.4Z"
          fill="#BAE6FD"
        />
      )}

      {/* Side ear pods */}
      <rect x="3.8" y="16.2" width="3.2" height="7" rx="1.6" fill="#C7D2FE" />
      <rect x="29" y="16.2" width="3.2" height="7" rx="1.6" fill="#C7D2FE" />

      {/* Robot head shell */}
      <rect x="7" y="10.2" width="22" height="19" rx="7.5" fill="#FFFFFF" />

      {/* Dark glass visor */}
      <rect x="10" y="13.5" width="16" height="10.5" rx="4.5" fill="#11156B" />

      {/* Expressive glowing AI eyes */}
      <circle cx="14.6" cy="18.2" r="2" fill="#67E8F9" />
      <circle cx="21.4" cy="18.2" r="2" fill="#67E8F9" />
      <circle cx="15.2" cy="17.6" r="0.65" fill="#FFFFFF" />
      <circle cx="22" cy="17.6" r="0.65" fill="#FFFFFF" />

      {/* Friendly smile line */}
      <path
        d="M15.1 21.7C15.95 22.55 20.05 22.55 20.9 21.7"
        stroke="#A5F3FC"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Base collar / chat notch */}
      <path
        d="M13.5 31.2H22.5"
        stroke="#C7D2FE"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FloatingBatchChatWidget() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const canViewMembers = user?.role === 'super_admin' || user?.role === 'organization';
  const canCreatePoll = user?.role === 'trainer' || user?.role === 'super_admin';
  const fullPagePath = DISCUSSIONS_ROUTE_BY_ROLE[user?.role] || null;
  const isOnDiscussionsPage = location.pathname.endsWith('/discussions');
  const shouldHide = !user || requiresPasswordSetup(user) || !fullPagePath || isOnDiscussionsPage;

  const mountedRef = useRef(true);
  const messagesEndRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const fileInputRef = useRef(null);
  const shouldScrollBottomRef = useRef(true);

  const [open, setOpen] = useState(false);
  const [rooms, setRooms] = useState([]);
  const [roomSearch, setRoomSearch] = useState('');
  const [activeRoom, setActiveRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [availableLessons, setAvailableLessons] = useState([]);
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [participants, setParticipants] = useState({ students: [], trainers: [], courses: [], category_name: null });
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [roomsError, setRoomsError] = useState(null);

  const [showMembers, setShowMembers] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showPollComposer, setShowPollComposer] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [body, setBody] = useState('');
  const [messageType, setMessageType] = useState('message');
  const [resourceUrl, setResourceUrl] = useState('');
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [sending, setSending] = useState(false);
  const [piiWarning, setPiiWarning] = useState('');
  const [docViewer, setDocViewer] = useState(null);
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

  const totalUnread = useMemo(
    () => rooms.reduce((sum, room) => sum + (Number(room.unread_count) || 0), 0),
    [rooms]
  );

  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => {
      const name = String(r.batch?.name || r.title || '').toLowerCase();
      const cat = String(r.category_name || r.course?.title || '').toLowerCase();
      return name.includes(q) || cat.includes(q);
    });
  }, [rooms, roomSearch]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Automatically close popup when user navigates to full discussions page
  useEffect(() => {
    if (isOnDiscussionsPage) {
      setOpen(false);
    }
  }, [isOnDiscussionsPage]);

  // Revoke any blob URL on unmount
  useEffect(() => {
    return () => {
      if (docViewer?.url) URL.revokeObjectURL(docViewer.url);
    };
  }, [docViewer]);

  const loadRooms = useCallback(async ({ silent = false } = {}) => {
    if (shouldHide) return;
    if (!silent) {
      setLoadingRooms(true);
      setRoomsError(null);
    }
    try {
      const { data } = await api.get('/discussions');
      if (!mountedRef.current) return;
      const list = data.discussions || [];
      setRooms(list);
      setActiveRoom((prev) => {
        if (prev) {
          return list.find((r) => r.id === prev.id) || null;
        }
        return null;
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (!silent) {
        setRoomsError(getApiErrorMessage(err, 'Unable to load chats.'));
      }
    } finally {
      if (mountedRef.current && !silent) setLoadingRooms(false);
    }
  }, [shouldHide]);

  const loadMessages = useCallback(async (roomId, { showLoader = false } = {}) => {
    if (!roomId) return;
    if (showLoader) setLoadingMessages(true);
    try {
      const { data } = await api.get(`/discussions/${roomId}/messages`, {
        params: {
          ...(search ? { search } : {}),
          ...(typeFilter ? { message_type: typeFilter } : {}),
        },
      });
      if (!mountedRef.current) return;
      setMessages(data.messages || []);
      if (Array.isArray(data.available_lessons)) {
        setAvailableLessons(data.available_lessons);
      }
      if (data.participants) {
        setParticipants(data.participants);
      }
      setRooms((prev) =>
        prev.map((r) => (r.id === roomId ? { ...r, unread_count: 0 } : r))
      );
    } catch {
      // silent polling fallback
    } finally {
      if (mountedRef.current && showLoader) setLoadingMessages(false);
    }
  }, [search, typeFilter]);

  // Initial room fetch & soft background polling for unread badge when closed
  useEffect(() => {
    if (shouldHide) return undefined;
    loadRooms({ silent: true });
    if (open) return undefined;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadRooms({ silent: true });
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [shouldHide, open, loadRooms]);

  // Refresh rooms when opening
  useEffect(() => {
    if (!open || shouldHide) return;
    loadRooms({ silent: rooms.length > 0 });
  }, [open, shouldHide]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-open single room when user belongs to just one room
  useEffect(() => {
    if (open && !activeRoom && rooms.length === 1) {
      shouldScrollBottomRef.current = true;
      setActiveRoom(rooms[0]);
    }
  }, [open, activeRoom, rooms]);

  // Poll messages only while widget is open and a room is selected
  useEffect(() => {
    if (!open || !activeRoom?.id || shouldHide) return undefined;
    shouldScrollBottomRef.current = true;
    loadMessages(activeRoom.id, { showLoader: true });
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadMessages(activeRoom.id);
      }
    }, 4500);
    return () => clearInterval(interval);
  }, [open, activeRoom?.id, shouldHide, loadMessages]);

  // Auto-scroll to bottom when opening room or receiving new message while near bottom
  useEffect(() => {
    if (!open || !activeRoom?.id) return;
    if (shouldScrollBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
      shouldScrollBottomRef.current = false;
    }
  }, [messages, open, activeRoom?.id, reduced]);

  // Escape key closes popup when attachment modal is not open
  useEffect(() => {
    if (!open || docViewer) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, docViewer]);

  const handleStreamScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 80) {
      shouldScrollBottomRef.current = true;
    }
  };

  const openRoom = (room) => {
    setShowMembers(false);
    setShowSearch(false);
    setShowPollComposer(false);
    setPiiWarning('');
    setSearch('');
    setTypeFilter('');
    setReplyTo(null);
    setMessages([]);
    shouldScrollBottomRef.current = true;
    setActiveRoom(room);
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
      if (fileInputRef.current) fileInputRef.current.value = '';
      setReplyTo(null);
      setPiiWarning('');
      shouldScrollBottomRef.current = true;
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
      shouldScrollBottomRef.current = true;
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
    if (!activeRoom?.id) return;
    try {
      await api.post(`/discussion-messages/${messageId}/react`, { emoji });
      await loadMessages(activeRoom.id);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const togglePin = async (messageId) => {
    if (!activeRoom?.id) return;
    try {
      await api.patch(`/discussion-messages/${messageId}/pin`);
      await loadMessages(activeRoom.id);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const removeMessage = async (messageId) => {
    if (!activeRoom?.id) return;
    try {
      await api.delete(`/discussion-messages/${messageId}`);
      await loadMessages(activeRoom.id);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (shouldHide) return null;

  const pinnedMessages = messages.filter((m) => m.is_pinned);
  const headerTitle = user?.role === 'super_admin' ? 'Batch Discussions' : 'Batch Chat Assistant';
  const unreadLabel = totalUnread > 99 ? '99+' : String(totalUnread);

  return (
    <>
      {/* Floating AI Chat Popup */}
      <AnimatePresence>
        {open && (
          <motion.section
            role="dialog"
            aria-label="Batch chat popup"
            initial={reduced ? false : { opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed bottom-[88px] right-4 sm:right-6 z-40 flex h-[min(600px,calc(100vh-7.5rem))] w-[calc(100vw-2rem)] sm:w-[400px] flex-col overflow-hidden rounded-[24px] border border-[#D8E1FB] bg-white shadow-[0_24px_60px_rgba(17,21,107,0.22),0_4px_16px_rgba(38,56,168,0.10)]"
          >
            {/* Brand Gradient Header */}
            <div className="shrink-0 pcs-gradient-primary flex items-center justify-between gap-2 px-4 py-3.5 text-white">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                {activeRoom && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRoom(null);
                      setShowMembers(false);
                      setShowSearch(false);
                      setShowPollComposer(false);
                      loadRooms({ silent: true });
                    }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
                    aria-label="Back to chat rooms"
                    title="All batch rooms"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                )}

                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-xs">
                  <AiRobotIcon className="h-6.5 w-6.5" sparkle={false} />
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-[#1E2E96]"
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-[14px] font-bold leading-tight text-white">
                    {activeRoom ? (activeRoom.batch?.name || activeRoom.title) : headerTitle}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] leading-tight text-blue-100/85">
                    {activeRoom
                      ? (participants.category_name || activeRoom.category_name || activeRoom.course?.title || 'Batch cohort chat')
                      : `${rooms.length} authorized ${rooms.length === 1 ? 'room' : 'rooms'} · Live`}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {activeRoom && (
                  <>
                    {canViewMembers && (
                      <button
                        type="button"
                        onClick={() => setShowMembers((v) => !v)}
                        className={`flex h-8 w-8 items-center justify-center rounded-xl transition cursor-pointer ${
                          showMembers ? 'bg-white text-[#11156B]' : 'bg-white/10 text-white hover:bg-white/20'
                        }`}
                        title="Toggle batch members"
                        aria-label="Toggle batch members"
                      >
                        <Users className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowSearch((v) => !v)}
                      className={`flex h-8 w-8 items-center justify-center rounded-xl transition cursor-pointer ${
                        showSearch ? 'bg-white text-[#11156B]' : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                      title="Search & filter messages"
                      aria-label="Search and filter messages"
                    >
                      <Search className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate(fullPagePath);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
                  title="Open full chat page"
                  aria-label="Open full chat page"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
                  title="Close chat"
                  aria-label="Close chat"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Popup Body */}
            {!activeRoom ? (
              <div className="flex flex-1 min-h-0 flex-col bg-[#F7F9FE]">
                {/* Quick Room Filter */}
                {rooms.length > 3 && (
                  <div className="shrink-0 border-b border-[#E6EBFA] bg-white px-3.5 py-2.5">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search batch rooms..."
                        value={roomSearch}
                        onChange={(e) => setRoomSearch(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[#DCE4FA] bg-[#F7F9FE] pl-8.5 pr-3 text-xs text-[#171A35] outline-none transition focus:border-[#2638A8] focus:bg-white"
                      />
                    </div>
                  </div>
                )}

                <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
                  {loadingRooms && rooms.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs font-medium text-slate-500">
                      Loading your chats...
                    </div>
                  ) : roomsError ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 text-center px-4">
                      <p className="text-xs font-medium text-rose-600">{roomsError}</p>
                      <Button size="sm" variant="outline" onClick={() => loadRooms()}>
                        Retry
                      </Button>
                    </div>
                  ) : filteredRooms.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2.5 text-center px-6">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#2638A8]">
                        <MessageSquare className="h-5.5 w-5.5" />
                      </div>
                      <p className="text-xs font-bold text-[#11156B]">
                        {roomSearch ? 'No matching rooms found' : 'No active batch chats yet'}
                      </p>
                      <p className="text-[11px] leading-relaxed text-slate-500">
                        {roomSearch
                          ? 'Try a different batch or course name.'
                          : 'Enroll or get assigned to a batch to join your cohort discussion.'}
                      </p>
                    </div>
                  ) : (
                    filteredRooms.map((room) => {
                      const roomTitle = room.batch?.name || room.title || 'Batch Chat';
                      const initials = roomTitle.slice(0, 2).toUpperCase();
                      return (
                        <button
                          key={room.id}
                          type="button"
                          onClick={() => openRoom(room)}
                          className="group flex w-full items-center gap-3 rounded-2xl border border-[#E2E7FB] bg-white p-3 text-left shadow-[0_1px_2px_rgba(17,21,107,0.03)] transition hover:border-[#4F6BED] hover:bg-[#F5F7FF] cursor-pointer"
                        >
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#EEF2FF] to-[#E0E7FF] font-display text-xs font-extrabold text-[#11156B]">
                            {initials}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13px] font-bold text-[#11156B]">
                                {roomTitle}
                              </span>
                              {room.unread_count > 0 && (
                                <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#FF4D6A] px-1.5 text-[10px] font-bold text-white">
                                  {room.unread_count > 99 ? '99+' : room.unread_count}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              {room.category_name || room.course?.title || 'Cohort Discussion'}
                            </p>
                            <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-[#4F6BED]">
                              <span>{room.messages_count || 0} msgs</span>
                              {canViewMembers && room.students_count !== null && room.students_count !== undefined && (
                                <>
                                  <span className="text-slate-300">•</span>
                                  <span>{room.students_count} students</span>
                                </>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#2638A8]" />
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Clean Bottom Footer */}
                <div className="shrink-0 flex items-center justify-between border-t border-[#E6EBFA] bg-white px-4 py-2.5">
                  <span className="text-[11px] text-slate-500">
                    Synced with your batch rooms
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate(fullPagePath);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2638A8] hover:underline cursor-pointer"
                  >
                    Full Page <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Optional Search / Filter Toolbar */}
                {showSearch && (
                  <div className="shrink-0 flex items-center gap-2 border-b border-[#E6EBFA] bg-white px-3.5 py-2.5">
                    <div className="relative flex-1 min-w-0">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search messages..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="h-8 w-full rounded-xl border border-[#DCE4FA] bg-[#F7F9FE] pl-8 pr-2.5 text-[11px] text-[#171A35] outline-none focus:border-[#2638A8] focus:bg-white"
                      />
                    </div>
                    <select
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value)}
                      className="h-8 rounded-xl border border-[#DCE4FA] bg-[#F7F9FE] px-2.5 text-[11px] font-medium text-[#171A35] outline-none focus:border-[#2638A8] focus:bg-white"
                    >
                      <option value="">All Types</option>
                      <option value="poll">Polls</option>
                      <option value="announcement">Announcements</option>
                      <option value="doubt">Doubts</option>
                      <option value="resource">Resources</option>
                    </select>
                  </div>
                )}

                {/* Optional Members Drawer */}
                {canViewMembers && showMembers && (participants.students?.length > 0 || participants.trainers?.length > 0) && (
                  <div className="shrink-0 border-b border-[#E6EBFA] bg-[#F8FAFF] px-3.5 py-2.5 space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#2638A8]">
                      Members · {participants.trainers?.length || 0} Trainers · {participants.students?.length || 0} Students
                    </p>
                    <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pr-0.5">
                      {(participants.trainers || []).map((t) => (
                        <span
                          key={`t-${t.id}`}
                          className="inline-flex items-center rounded-full bg-[#11156B] px-2.5 py-0.5 text-[10px] font-semibold text-white"
                        >
                          {t.name} (Trainer)
                        </span>
                      ))}
                      {(participants.students || []).map((s) => (
                        <span
                          key={`s-${s.id}`}
                          className="inline-flex items-center rounded-full border border-[#D8E1FB] bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#2638A8]"
                        >
                          {s.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Pinned Messages Banner */}
                {pinnedMessages.length > 0 && (
                  <div className="shrink-0 border-b border-amber-200/80 bg-amber-50/90 px-3.5 py-2 max-h-16 overflow-y-auto space-y-1">
                    {pinnedMessages.map((pm) => (
                      <p key={pm.id} className="flex items-center gap-1.5 text-[10.5px] text-amber-900">
                        <Pin className="h-3 w-3 shrink-0 text-amber-600" />
                        <span className="truncate">
                          <strong>{pm.user?.name}:</strong> {pm.body}
                        </span>
                      </p>
                    ))}
                  </div>
                )}

                {/* Message Stream */}
                <div
                  ref={messagesContainerRef}
                  onScroll={handleStreamScroll}
                  className="flex-1 min-h-0 overflow-y-auto bg-[#F7F9FE] p-3.5 space-y-3"
                >
                  {loadingMessages && messages.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs font-medium text-slate-500">
                      Loading messages...
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-center px-6">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#11156B] to-[#4F6BED] shadow-md">
                        <AiRobotIcon className="h-7 w-7" />
                      </div>
                      <p className="text-xs font-bold text-[#11156B]">No messages yet</p>
                      <p className="text-[11px] leading-relaxed text-slate-500">
                        Start the cohort conversation or post a doubt!
                      </p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isOwn = Number(msg.user_id) === Number(user?.id) && !msg.is_bot;
                      const isAnnouncement = msg.message_type === 'announcement';
                      const canModerate = user?.role !== 'student';
                      const useDarkText = !isOwn || isAnnouncement || msg.is_bot;

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isOwn && !isAnnouncement ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`rounded-2xl px-3.5 py-2.5 text-xs space-y-1.5 ${
                              isAnnouncement
                                ? 'w-full border border-[#2638A8]/25 bg-gradient-to-br from-[#EEF2FF] to-white text-[#171A35] shadow-[0_1px_2px_rgba(17,21,107,0.04)]'
                                : msg.is_bot
                                ? 'w-full border border-[#C7D2FE] border-l-[3px] border-l-[#4F6BED] bg-gradient-to-br from-[#F5F7FF] to-white text-[#171A35] shadow-[0_2px_6px_rgba(79,107,237,0.08)]'
                                : isOwn
                                ? 'max-w-[86%] rounded-br-sm bg-gradient-to-br from-[#11156B] to-[#2638A8] text-white shadow-[0_4px_12px_rgba(17,21,107,0.16)]'
                                : 'max-w-[86%] rounded-bl-sm border border-[#E6EBFA] bg-white text-[#171A35] shadow-[0_1px_3px_rgba(17,21,107,0.04)]'
                            }`}
                          >
                            {/* Sender Header */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              {msg.is_bot && (
                                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#11156B] to-[#4F6BED]">
                                  <AiRobotIcon className="h-3.5 w-3.5" sparkle={false} />
                                </span>
                              )}
                              <span
                                className={`text-[11px] font-bold leading-none ${
                                  useDarkText ? 'text-[#11156B]' : 'text-white'
                                }`}
                              >
                                {msg.is_bot ? 'PCS Schedule Assistant' : msg.user?.name}
                              </span>
                              {msg.is_bot ? (
                                <Badge tone="navy" className="px-1.5 py-0 text-[9px]">AI Bot</Badge>
                              ) : !isOwn && msg.user?.role?.display_name ? (
                                <span className="rounded-full bg-[#EEF2FF] px-1.5 py-0.5 text-[9px] font-semibold text-[#2638A8] leading-none">
                                  {msg.user.role.display_name}
                                </span>
                              ) : null}
                              {msg.message_type !== 'message' && (
                                <Badge
                                  tone={isAnnouncement ? 'warning' : 'success'}
                                  className="px-1.5 py-0 text-[9px]"
                                >
                                  {msg.message_type}
                                </Badge>
                              )}
                            </div>

                            {/* Reply Preview */}
                            {msg.parent && (
                              <div
                                className={`rounded-lg border-l-2 px-2.5 py-1 text-[10.5px] leading-snug ${
                                  useDarkText
                                    ? 'border-[#4F6BED] bg-[#F5F7FF] text-slate-600'
                                    : 'border-white/55 bg-white/12 text-white/90'
                                }`}
                              >
                                <strong className={useDarkText ? 'text-[#11156B]' : 'text-white'}>
                                  {msg.parent.user?.name}:
                                </strong>{' '}
                                {msg.parent.body?.slice(0, 65)}
                              </div>
                            )}

                            {/* Body or Poll */}
                            {msg.poll ? (
                              <PollMessageCard
                                msg={msg}
                                onVote={handleVotePoll}
                                isDark={!useDarkText}
                              />
                            ) : (
                              <p
                                className={`text-[12.5px] leading-[1.45] whitespace-pre-wrap break-words ${
                                  useDarkText ? 'text-[#171A35]' : 'text-white'
                                }`}
                              >
                                {msg.body}
                              </p>
                            )}

                            {/* Attachment Button */}
                            {msg.has_attachment && (
                              <button
                                type="button"
                                onClick={() => openViewOnlyAttachment(msg)}
                                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[10.5px] font-semibold cursor-pointer transition ${
                                  useDarkText
                                    ? 'border border-[#D8E1FB] bg-[#F8FAFF] text-[#2638A8] hover:bg-[#EEF2FF]'
                                    : 'bg-white/15 text-white hover:bg-white/25'
                                }`}
                              >
                                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate max-w-[190px]">
                                  {msg.attachment_name || 'View Document'}
                                </span>
                              </button>
                            )}

                            {!msg.has_attachment && msg.is_study_material && !msg.resource_url && (
                              <button
                                type="button"
                                onClick={() => openViewOnlyMaterialNote(msg)}
                                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[10.5px] font-semibold cursor-pointer transition ${
                                  useDarkText
                                    ? 'border border-[#D8E1FB] bg-[#F8FAFF] text-[#2638A8] hover:bg-[#EEF2FF]'
                                    : 'bg-white/15 text-white hover:bg-white/25'
                                }`}
                              >
                                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                                <span>View Study Notes</span>
                              </button>
                            )}

                            {/* Resource URL */}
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
                                className={`block break-all text-[11px] font-semibold underline ${
                                  useDarkText ? 'text-[#2638A8]' : 'text-blue-200'
                                }`}
                              >
                                {msg.resource_url}
                              </a>
                            )}

                            {/* Reactions & Actions Row */}
                            <div
                              className={`flex flex-wrap items-center justify-between gap-2 pt-1 border-t ${
                                useDarkText ? 'border-[#EDF1FE]' : 'border-white/15'
                              }`}
                            >
                              <div className="flex items-center gap-1">
                                {QUICK_EMOJIS.map((em) => {
                                  const count = msg.reactions?.[em]?.length || 0;
                                  const reacted = msg.reactions?.[em]?.includes(user?.id);
                                  if (count === 0 && !useDarkText) return null;
                                  return (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => react(msg.id, em)}
                                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] border cursor-pointer transition ${
                                        reacted
                                          ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B] font-semibold'
                                          : useDarkText
                                          ? 'border-[#E6EBFA] bg-[#F8FAFF] text-slate-600 hover:bg-[#EEF2FF]'
                                          : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                                      }`}
                                    >
                                      <span>{em}</span>
                                      {count > 0 && <span>{count}</span>}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setReplyTo(msg)}
                                  title="Reply"
                                  className={`rounded-md p-1 transition cursor-pointer ${
                                    useDarkText
                                      ? 'text-[#2638A8] hover:bg-[#EEF2FF]'
                                      : 'text-white/85 hover:bg-white/15'
                                  }`}
                                >
                                  <Reply className="h-3 w-3" />
                                </button>
                                {canModerate && (
                                  <button
                                    type="button"
                                    onClick={() => togglePin(msg.id)}
                                    title={msg.is_pinned ? 'Unpin' : 'Pin'}
                                    className={`rounded-md p-1 transition cursor-pointer ${
                                      useDarkText
                                        ? 'text-amber-600 hover:bg-amber-50'
                                        : 'text-amber-300 hover:bg-white/15'
                                    }`}
                                  >
                                    <Pin className="h-3 w-3" />
                                  </button>
                                )}
                                {(isOwn || canModerate) && (
                                  <button
                                    type="button"
                                    onClick={() => removeMessage(msg.id)}
                                    title="Delete"
                                    className={`rounded-md p-1 transition cursor-pointer ${
                                      useDarkText
                                        ? 'text-rose-500 hover:bg-rose-50'
                                        : 'text-rose-200 hover:bg-white/15'
                                    }`}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                          <span className="mt-1 px-1 text-[9.5px] font-medium text-slate-400">
                            {formatDate(msg.created_at, true)}
                            {msg.edited_at ? ' · edited' : ''}
                          </span>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Neat Aligned Composer */}
                <div className="shrink-0 border-t border-[#E6EBFA] bg-white px-3.5 py-3 max-h-[270px] overflow-y-auto">
                  {canCreatePoll && showPollComposer ? (
                    <div className="space-y-2">
                      {piiWarning && (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-900"
                        >
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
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
                    <form onSubmit={handleSend} className="space-y-2">
                      {replyTo && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE4FA] bg-[#F5F7FF] px-3 py-1.5 text-[10.5px]">
                          <span className="truncate text-[#171A35]">
                            Replying to <strong className="text-[#11156B]">{replyTo.user?.name}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => setReplyTo(null)}
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-rose-100 hover:text-rose-600 cursor-pointer"
                            aria-label="Cancel reply"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      )}

                      {piiWarning && (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-900"
                        >
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span>{piiWarning}</span>
                        </div>
                      )}

                      {attachmentFile && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE4FA] bg-[#EEF2FF]/70 px-3 py-1.5 text-[10.5px] text-[#11156B]">
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                            <Paperclip className="h-3 w-3 shrink-0" />
                            <span className="truncate">{attachmentFile.name}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAttachmentFile(null);
                              if (fileInputRef.current) fileInputRef.current.value = '';
                            }}
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-rose-100 hover:text-rose-600 cursor-pointer"
                            aria-label="Remove attachment"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <select
                          value={messageType}
                          onChange={(e) => setMessageType(e.target.value)}
                          className="h-7 rounded-lg border border-[#DCE4FA] bg-[#F7F9FE] px-2 text-[10.5px] font-semibold text-[#171A35] outline-none transition focus:border-[#2638A8] focus:bg-white"
                        >
                          <option value="message">Message</option>
                          <option value="doubt">Doubt</option>
                          <option value="resource">Resource Link</option>
                          {user?.role !== 'student' && <option value="announcement">Announcement</option>}
                        </select>

                        <div className="flex items-center gap-1.5">
                          {canCreatePoll && (
                            <button
                              type="button"
                              onClick={() => setShowPollComposer(true)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE4FA] bg-[#F7F9FE] px-2.5 text-[10.5px] font-semibold text-[#2638A8] transition hover:bg-[#EEF2FF] cursor-pointer"
                              title="Create class poll"
                            >
                              <BarChart3 className="h-3 w-3" /> Poll
                            </button>
                          )}
                          {user?.role !== 'student' && (
                            <>
                              <input
                                ref={fileInputRef}
                                type="file"
                                accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
                                onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
                                className="hidden"
                              />
                              <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-semibold transition cursor-pointer ${
                                  attachmentFile
                                    ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B]'
                                    : 'border-[#DCE4FA] bg-[#F7F9FE] text-slate-600 hover:bg-[#EEF2FF] hover:text-[#2638A8]'
                                }`}
                                title="Attach file"
                                aria-label="Attach file"
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {messageType === 'resource' && (
                        <input
                          type="url"
                          placeholder="Paste resource link (https://...)"
                          value={resourceUrl}
                          onChange={(e) => {
                            setResourceUrl(e.target.value);
                            if (piiWarning) setPiiWarning('');
                          }}
                          onKeyDown={handleComposerKeyDown}
                          className="h-8.5 w-full rounded-xl border border-[#DCE4FA] bg-[#F7F9FE] px-3 text-[11px] text-[#171A35] outline-none transition focus:border-[#2638A8] focus:bg-white"
                        />
                      )}

                      {canCreatePoll && availableLessons.length > 0 && (messageType === 'resource' || attachmentFile) && (
                        <select
                          value={selectedLessonId}
                          onChange={(e) => setSelectedLessonId(e.target.value)}
                          aria-label="Select matching Day and Topic lesson"
                          className="h-8 w-full rounded-xl border border-[#DCE4FA] bg-[#F7F9FE] px-2.5 text-[11px] font-medium text-[#171A35] outline-none transition focus:border-[#2638A8] focus:bg-white"
                        >
                          <option value="">Map to Day / Topic (Auto)</option>
                          {availableLessons.map((lesson) => (
                            <option key={lesson.id} value={lesson.id}>
                              {lesson.day_number ? `Day ${lesson.day_number}: ` : ''}{lesson.title}
                            </option>
                          ))}
                        </select>
                      )}

                      <div className="flex items-center gap-2 rounded-2xl border border-[#DCE4FA] bg-[#F7F9FE] py-1.5 pl-3.5 pr-1.5 transition focus-within:border-[#2638A8] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#2638A8]/12">
                        <input
                          type="text"
                          placeholder={
                            user?.role === 'trainer'
                              ? 'Type a message or schedule update...'
                              : 'Ask or send a message...'
                          }
                          value={body}
                          onChange={(e) => {
                            setBody(e.target.value);
                            if (piiWarning) setPiiWarning('');
                          }}
                          onKeyDown={handleComposerKeyDown}
                          className="min-w-0 flex-1 bg-transparent text-xs text-[#171A35] placeholder:text-slate-400 outline-none"
                        />
                        <button
                          type="submit"
                          disabled={sending || (!body.trim() && !attachmentFile)}
                          className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl pcs-gradient-primary text-white shadow-sm transition hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                          aria-label="Send message"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Fixed Bottom-Right AI Robot Launcher Button */}
      <motion.button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        whileHover={reduced ? undefined : { scale: 1.07 }}
        whileTap={reduced ? undefined : { scale: 0.94 }}
        aria-label={open ? 'Close batch chat' : totalUnread > 0 ? `Open batch chat (${totalUnread} unread)` : 'Open batch chat'}
        title={open ? 'Close chat' : totalUnread > 0 ? `Batch Chat (${totalUnread} unread)` : 'Batch Chat Assistant'}
        className="fixed bottom-5 right-4 sm:right-6 z-40 flex h-14 w-14 items-center justify-center rounded-full pcs-gradient-primary text-white ring-4 ring-white/95 shadow-[0_10px_28px_rgba(38,56,168,0.38)] transition hover:shadow-[0_14px_34px_rgba(17,21,107,0.46)] cursor-pointer"
      >
        <AnimatePresence mode="wait" initial={false}>
          {open ? (
            <motion.span
              key="close"
              initial={reduced ? false : { rotate: -45, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              exit={reduced ? undefined : { rotate: 45, opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="flex items-center justify-center"
            >
              <X className="h-6 w-6 text-white" />
            </motion.span>
          ) : (
            <motion.span
              key="bot"
              initial={reduced ? false : { scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={reduced ? undefined : { scale: 0.85, opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="flex items-center justify-center"
            >
              <AiRobotIcon className="h-8.5 w-8.5" />
            </motion.span>
          )}
        </AnimatePresence>

        {!open && totalUnread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF4D6A] px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white shadow-sm"
          >
            {unreadLabel}
          </span>
        )}
      </motion.button>

      {/* Protected View-Only Document Modal */}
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
    </>
  );
}
