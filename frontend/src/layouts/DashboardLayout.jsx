import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Share2,
  Shield,
  UserCheck,
  UserCircle2,
  Users,
  Video,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { PcsLogo } from '../components/ui/PcsLogo';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { formatDate } from '../utils/formatters';

const NAV_BY_ROLE = {
  super_admin: [
    { label: 'Dashboard', to: '/super-admin/dashboard', icon: LayoutDashboard },
    { label: 'Vendor Companies', to: '/super-admin/companies', icon: Building2 },
    { label: 'Trainer Sharing', to: '/super-admin/trainer-sharing', icon: Share2 },
    { label: 'Users & Faculty', to: '/super-admin/users', icon: Users },
    { label: 'Courses & Categories', to: '/super-admin/courses', icon: BookOpen },
    { label: 'Subscriptions & Plans', to: '/super-admin/plans', icon: Shield },
    { label: 'Payments & Revenue', to: '/super-admin/payments', icon: CreditCard },
    { label: 'Reports & Settings', to: '/super-admin/settings', icon: Settings },
  ],
  vendor: [
    { label: 'Dashboard', to: '/vendor/dashboard', icon: LayoutDashboard },
    { label: 'Company Profile', to: '/vendor/company', icon: Building2 },
    { label: 'Trainers & Students', to: '/vendor/users', icon: Users },
    { label: 'Courses & Enrollments', to: '/vendor/courses', icon: BookOpen },
    { label: 'Trainer Requests', to: '/vendor/trainer-requests', icon: Share2 },
    { label: 'Subscription & Billing', to: '/vendor/subscription', icon: CreditCard },
    { label: 'Reports & Analytics', to: '/vendor/reports', icon: BarChart3 },
  ],
  trainer: [
    { label: 'Dashboard', to: '/trainer/dashboard', icon: LayoutDashboard },
    { label: 'Assigned Courses', to: '/trainer/courses', icon: BookOpen },
    { label: 'Assigned Companies', to: '/trainer/companies', icon: Building2 },
    { label: 'Live Classes & Attendance', to: '/trainer/live-classes', icon: Video },
    { label: 'Assignments & Grading', to: '/trainer/assignments', icon: ClipboardCheck },
    { label: 'Quizzes & Assessments', to: '/trainer/quizzes', icon: FileSpreadsheet },
    { label: 'Availability & Schedule', to: '/trainer/availability', icon: CalendarClock },
  ],
  student: [
    { label: 'Dashboard', to: '/student/dashboard', icon: LayoutDashboard },
    { label: 'My Courses', to: '/student/courses', icon: GraduationCap },
    { label: 'Course Catalog', to: '/student/catalog', icon: FolderKanban },
    { label: 'Live Classes', to: '/student/live-classes', icon: Video },
    { label: 'Assignments & Quizzes', to: '/student/assessments', icon: ClipboardCheck },
    { label: 'Certificates', to: '/student/certificates', icon: Award },
    { label: 'Payment History', to: '/student/payments', icon: CreditCard },
  ],
};

export function DashboardLayout() {
  const { user, logout, unreadNotifications, setUnreadNotifications } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);

  const navItems = NAV_BY_ROLE[user?.role] || [];

  useEffect(() => {
    setMobileOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  const loadNotifications = async () => {
    try {
      const { data } = await api.get('/notifications');
      setNotifications(data.notifications || []);
      setUnreadNotifications(data.unread_count || 0);
    } catch {
      // Ignore silent poll errors
    }
  };

  useEffect(() => {
    if (notifOpen) {
      loadNotifications();
    }
  }, [notifOpen]);

  const handleMarkAllRead = async () => {
    try {
      await api.post('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadNotifications(0);
    } catch {
      toast.error('Failed to mark notifications read.');
    }
  };

  const handleLogout = async () => {
    await logout();
    toast.success('Signed out securely.');
    navigate('/login', { replace: true });
  };

  const SidebarBody = ({ isMobile = false }) => (
    <div className="flex h-full flex-col justify-between bg-white border-r border-[#E2E7FB]">
      <div>
        {/* Brand Header */}
        <div className="flex h-16 items-center justify-between border-b border-[#EDF1FE] px-4">
          {(!collapsed || isMobile) ? (
            <PcsLogo className="h-8 w-auto" />
          ) : (
            <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-[#11156B] text-white font-display font-extrabold text-sm">
              P
            </div>
          )}
          {!isMobile ? (
            <button
              type="button"
              onClick={() => setCollapsed((p) => !p)}
              className="hidden lg:inline-flex rounded-lg p-1.5 text-[#5c638a] hover:bg-[#E9EDFF] hover:text-[#11156B] cursor-pointer"
              aria-label="Toggle sidebar"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg p-1.5 text-[#5c638a] hover:bg-[#E9EDFF]"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Company Identity Pill */}
        {(!collapsed || isMobile) && user?.company && (
          <div className="mx-3 mt-4 rounded-xl border border-[#E2E7FB] bg-[#F5F7FF] p-3">
            <div className="flex items-center gap-2.5">
              {user.company.company_logo_url ? (
                <img
                  src={user.company.company_logo_url}
                  alt={user.company.company_name}
                  className="h-8 w-8 rounded-lg object-cover border border-[#d8dff8] bg-white"
                />
              ) : (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2638A8] text-xs font-bold text-white">
                  {user.company.company_name?.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-[#11156B]">{user.company.company_name}</p>
                <p className="text-[11px] font-medium text-[#4F6BED]">{user.role_display_name}</p>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="mt-4 space-y-1 px-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-[#2638A8] text-white shadow-sm shadow-[#2638A8]/25'
                      : 'text-[#424869] hover:bg-[#E9EDFF]/70 hover:text-[#11156B]'
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Bottom Profile & Logout */}
      <div className="border-t border-[#EDF1FE] p-3 space-y-1">
        <NavLink
          to="/profile"
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
              isActive
                ? 'bg-[#E9EDFF] text-[#11156B]'
                : 'text-[#424869] hover:bg-[#F5F7FF] hover:text-[#11156B]'
            }`
          }
        >
          <UserCircle2 className="h-4.5 w-4.5 shrink-0" />
          {(!collapsed || isMobile) && <span>My Profile</span>}
        </NavLink>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
        >
          <LogOut className="h-4.5 w-4.5 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F5F7FF] flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-20' : 'w-68'
        }`}
      >
        <div className="sticky top-0 h-screen">
          <SidebarBody />
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-[#11156B]/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.22 }}
              className="relative z-10 w-72 h-full"
            >
              <SidebarBody isMobile />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Navbar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#E2E7FB] bg-white/90 px-4 sm:px-6 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-xl p-2 text-[#171A35] hover:bg-[#E9EDFF]"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#4F6BED]">
                {user?.company?.company_name || 'PCS LearnSphere'}
              </p>
              <p className="text-sm font-bold text-[#11156B]">
                {user?.role_display_name} Workspace
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                className="relative rounded-xl border border-[#E2E7FB] bg-white p-2.5 text-[#171A35] hover:bg-[#F5F7FF] cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4.5 w-4.5" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#4F6BED] px-1 text-[10px] font-bold text-white">
                    {unreadNotifications}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[#E2E7FB] bg-white p-4 shadow-2xl z-40"
                  >
                    <div className="flex items-center justify-between border-b border-[#EDF1FE] pb-2.5">
                      <h4 className="text-sm font-bold text-[#11156B]">Notifications</h4>
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#2638A8] hover:underline cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Mark all read
                      </button>
                    </div>
                    <div className="mt-2 max-h-72 overflow-y-auto divide-y divide-[#F1F4FD]">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-[#5c638a]">No notifications yet.</p>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            onClick={async () => {
                              if (!n.is_read) {
                                await api.patch(`/notifications/${n.id}/read`).catch(() => {});
                                setUnreadNotifications((c) => Math.max(0, c - 1));
                              }
                              setNotifOpen(false);
                              if (n.action_url) navigate(n.action_url);
                            }}
                            className={`py-2.5 px-2 rounded-lg cursor-pointer transition hover:bg-[#F5F7FF] ${
                              !n.is_read ? 'bg-[#F5F7FF]/70' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold text-[#11156B]">{n.title}</p>
                              {!n.is_read && <span className="h-2 w-2 rounded-full bg-[#4F6BED]" />}
                            </div>
                            <p className="mt-0.5 text-xs text-[#5c638a]">{n.message}</p>
                            <p className="mt-1 text-[10px] text-[#8991b6]">{formatDate(n.created_at, true)}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* User Pill */}
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="flex items-center gap-2.5 rounded-xl border border-[#E2E7FB] bg-white px-3 py-1.5 hover:bg-[#F5F7FF] cursor-pointer"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E9EDFF] text-xs font-bold text-[#11156B]">
                {user?.name?.slice(0, 2).toUpperCase()}
              </div>
              <div className="hidden sm:block text-left">
                <p className="text-xs font-bold text-[#171A35] leading-none">{user?.name}</p>
                <p className="mt-0.5 text-[11px] text-[#5c638a] leading-none">{user?.email}</p>
              </div>
            </button>
          </div>
        </header>

        {/* Page Outlet */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <motion.div
            key={location.pathname}
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
