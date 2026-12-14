import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Building2,
  FolderKanban,
  GraduationCap,
  Layers,
  Loader2,
  Search,
  Shield,
  UserCheck,
  X,
} from 'lucide-react';
import api from '../../services/api';

const EXTRA_PAGES_BY_ROLE = {
  super_admin: [
    { label: 'Create Course', to: '/super-admin/courses/new', keywords: 'new course add curriculum category' },
    { label: 'Add Trainer', to: '/super-admin/trainers/new', keywords: 'new trainer instructor mentor' },
    { label: 'Add Institution / College', to: '/super-admin/institutions/new', keywords: 'new college institute' },
    { label: 'Companies & Organizations', to: '/super-admin/companies', keywords: 'organizations companies' },
  ],
  organization: [
    { label: 'Customize Certificate', to: '/organization/certificates/customize', keywords: 'certificate design template logo branding' },
    { label: 'Add Student', to: '/organization/students/new', keywords: 'new learner enroll student' },
  ],
  trainer: [
    { label: 'Quizzes', to: '/trainer/quizzes', keywords: 'assessments test quiz questions' },
  ],
  student: [],
};

const CATEGORY_ICON_MAP = {
  Courses: BookOpen,
  Categories: FolderKanban,
  Batches: Layers,
  Trainers: UserCheck,
  Students: GraduationCap,
  Institutions: Shield,
  Organizations: Building2,
};

const SEARCH_PLACEHOLDER_BY_ROLE = {
  super_admin: 'Search courses, batches, trainers, students, institutions...',
  organization: 'Search students, courses, batches, or pages...',
  trainer: 'Search assigned courses, batches, or pages...',
  student: 'Search my batches, courses, or pages...',
};

export function GlobalHeaderSearch({ userRole, navItems = [], onInteract }) {
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [remoteResults, setRemoteResults] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const searchablePages = useMemo(() => {
    const base = navItems.map((item) => ({
      id: `page-${item.to}`,
      category: 'Pages',
      title: item.label,
      subtitle: item.to,
      to: item.to,
      icon: item.icon,
      searchText: `${item.label} ${item.to}`.toLowerCase(),
    }));

    const extras = (EXTRA_PAGES_BY_ROLE[userRole] || []).map((item) => ({
      id: `page-${item.to}`,
      category: 'Pages',
      title: item.label,
      subtitle: item.to,
      to: item.to,
      searchText: `${item.label} ${item.to} ${item.keywords || ''}`.toLowerCase(),
    }));

    const profilePage = {
      id: 'page-/profile',
      category: 'Pages',
      title: 'My Profile & Settings',
      subtitle: '/profile',
      to: '/profile',
      searchText: 'my profile security password settings account platform configuration',
    };

    return [...base, ...extras, profilePage];
  }, [navItems, userRole]);

  const trimmedQuery = query.trim();

  const matchingPages = useMemo(() => {
    if (!trimmedQuery) {
      return searchablePages.slice(0, 6);
    }
    const needle = trimmedQuery.toLowerCase();
    return searchablePages.filter((page) => page.searchText.includes(needle)).slice(0, 5);
  }, [searchablePages, trimmedQuery]);

  const combinedItems = useMemo(() => {
    if (trimmedQuery.length < 2) {
      return matchingPages;
    }
    return [...matchingPages, ...remoteResults];
  }, [matchingPages, remoteResults, trimmedQuery]);

  useEffect(() => {
    const handleGlobalKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onInteract?.();
        setOpen(true);
        inputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [onInteract]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (trimmedQuery.length < 2) {
      return undefined;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      api
        .get('/search', { params: { q: trimmedQuery } })
        .then(({ data }) => {
          if (cancelled) return;
          setRemoteResults(Array.isArray(data?.results) ? data.results : []);
          setActiveIndex(0);
        })
        .catch(() => {
          if (cancelled) return;
          setRemoteResults([]);
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery]);

  const handleSelect = (item) => {
    if (!item?.to) return;
    setOpen(false);
    setQuery('');
    setRemoteResults([]);
    setLoading(false);
    navigate(item.to);
  };

  const handleQueryChange = (value) => {
    setQuery(value);
    setOpen(true);
    setActiveIndex(0);
    if (value.trim().length < 2) {
      setRemoteResults([]);
      setLoading(false);
    }
  };

  const handleKeyDown = (event) => {
    if (!open && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (event.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (combinedItems.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % combinedItems.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + combinedItems.length) % combinedItems.length);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      const chosen = combinedItems[activeIndex] || combinedItems[0];
      handleSelect(chosen);
    }
  };

  const placeholder = SEARCH_PLACEHOLDER_BY_ROLE[userRole] || 'Search pages, courses, batches...';

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md lg:max-w-lg">
      <div
        className={`flex items-center gap-2.5 rounded-xl border bg-[#F6F8FC] px-3 py-2 transition-all ${
          open
            ? 'border-[#2638A8] bg-white ring-2 ring-[#2638A8]/10'
            : 'border-[#E2E7FB] hover:border-[#C7D2FE]'
        }`}
      >
        <Search className="h-4 w-4 shrink-0 text-[#4F6BED]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => {
            onInteract?.();
            setOpen(true);
          }}
          onChange={(e) => handleQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Global search"
          className="w-full min-w-0 bg-transparent text-xs sm:text-sm text-[#171A35] placeholder:text-slate-400 focus:outline-none"
        />
        {loading && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#4F6BED]" />}
        {query ? (
          <button
            type="button"
            onClick={() => {
              handleQueryChange('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="rounded-md p-0.5 text-slate-400 hover:bg-[#EEF2FF] hover:text-[#11156B] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="hidden md:inline-flex shrink-0 items-center rounded-md border border-[#E2E7FB] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
            Ctrl K
          </kbd>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-[#E2E7FB] bg-white p-2 shadow-xl z-50">
          {combinedItems.length === 0 && !loading ? (
            <div className="px-3 py-6 text-center text-xs text-slate-500">
              No matching pages or records found for &ldquo;{trimmedQuery}&rdquo;.
            </div>
          ) : (
            <div className="space-y-1">
              {matchingPages.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#4F6BED]">
                    {trimmedQuery ? 'Pages & Navigation' : 'Quick Jump'}
                  </p>
                  {matchingPages.map((item, idx) => {
                    const Icon = item.icon || Search;
                    const isSelected = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelect(item)}
                        onMouseEnter={() => setActiveIndex(idx)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                          isSelected ? 'bg-[#EEF2FF] text-[#11156B]' : 'text-slate-700 hover:bg-[#F6F8FC]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F6F8FC] text-[#2638A8]">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-[#11156B]">{item.title}</span>
                            <span className="block truncate text-[11px] text-slate-400">{item.subtitle}</span>
                          </span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    );
                  })}
                </div>
              )}

              {trimmedQuery.length >= 2 && remoteResults.length > 0 && (
                <div className={matchingPages.length > 0 ? 'border-t border-[#EDF1FE] pt-1.5' : ''}>
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#4F6BED]">
                    Matching Records
                  </p>
                  {remoteResults.map((item, remoteIdx) => {
                    const globalIdx = matchingPages.length + remoteIdx;
                    const Icon = CATEGORY_ICON_MAP[item.category] || Search;
                    const isSelected = globalIdx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelect(item)}
                        onMouseEnter={() => setActiveIndex(globalIdx)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                          isSelected ? 'bg-[#EEF2FF] text-[#11156B]' : 'text-slate-700 hover:bg-[#F6F8FC]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#2638A8]">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-[#11156B]">{item.title}</span>
                            <span className="block truncate text-[11px] text-slate-500">
                              {item.subtitle || item.category}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 rounded-md bg-[#F6F8FC] px-2 py-0.5 text-[10px] font-semibold text-[#4F6BED]">
                          {item.category}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
