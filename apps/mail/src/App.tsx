import { Badge, Button, Card, EmptyState, Input, Skeleton } from '@mail/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  FileEdit,
  Folder,
  Inbox,
  LogOut,
  Mail,
  MailOpen,
  Menu,
  Moon,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  Star,
  Sun,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast, Toaster } from 'sonner';
import { ComposeDialog, type ComposeInitialState } from './components/ComposeDialog.js';
import { SearchBar, type SearchFilterState } from './components/SearchBar.js';
import { ThreadReader } from './components/ThreadReader.js';
import {
  WebmailApiClient,
  type ContactDto,
  type MessageDto,
  type ThreadSummaryDto,
} from './lib/api.js';
import { formatMailListDate } from './lib/formatDate.js';

const PAGE_SIZE = 50;

const FOLDER_ICONS: Record<string, React.ReactNode> = {
  inbox: <Inbox className="h-[18px] w-[18px]" />,
  starred: <Star className="h-[18px] w-[18px]" />,
  important: <Tag className="h-[18px] w-[18px]" />,
  sent: <Send className="h-[18px] w-[18px]" />,
  drafts: <FileEdit className="h-[18px] w-[18px]" />,
  archive: <Archive className="h-[18px] w-[18px]" />,
  spam: <ShieldAlert className="h-[18px] w-[18px]" />,
  trash: <Trash2 className="h-[18px] w-[18px]" />,
};

export function App() {
  const qc = useQueryClient();
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('mail_token'));
  const [mailboxEmail, setMailboxEmail] = useState<string>(
    () => localStorage.getItem('mail_address') ?? ''
  );
  const [dark, setDark] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeView, setActiveView] = useState<'mail' | 'contacts' | 'settings'>('mail');
  const [activeFolder, setActiveFolder] = useState('inbox');
  const [activeLabel, setActiveLabel] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [checkedThreadIds, setCheckedThreadIds] = useState<Set<string>>(new Set());
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeInitial, setComposeInitial] = useState<ComposeInitialState | undefined>(undefined);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [filters, setFilters] = useState<SearchFilterState>({
    q: '',
    from: '',
    to: '',
    subject: '',
    dateFrom: '',
    dateTo: '',
    hasAttachment: false,
    unreadOnly: false,
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const api = useMemo(() => new WebmailApiClient(() => token), [token]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  // Clear row selection when switching folders/pages/filters
  useEffect(() => {
    setCheckedThreadIds(new Set());
  }, [activeFolder, activeLabel, page, filters]);

  // Real-time SSE mailbox refresh (driven by Dovecot IMAP IDLE) + 5s visible-tab fallback sync
  useEffect(() => {
    if (!token) return;
    const refreshAll = () => {
      void qc.invalidateQueries({ queryKey: ['folders'] });
      void qc.invalidateQueries({ queryKey: ['threads'] });
      void qc.invalidateQueries({ queryKey: ['thread'] });
    };
    const es = new EventSource(`/mail/v1/events?token=${encodeURIComponent(token)}`);
    es.onopen = refreshAll;
    es.onmessage = refreshAll;
    return () => es.close();
  }, [token, qc]);

  const foldersQuery = useQuery({
    queryKey: ['folders'],
    queryFn: () => api.getFolders(),
    enabled: Boolean(token),
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });

  const threadsQuery = useQuery({
    queryKey: ['threads', activeFolder, activeLabel, filters, page],
    queryFn: () =>
      api.listThreads({
        folder: activeFolder,
        label: activeLabel,
        q: filters.q,
        from: filters.from,
        to: filters.to,
        subject: filters.subject,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        hasAttachment: filters.hasAttachment || undefined,
        unreadOnly: filters.unreadOnly || undefined,
        page,
        pageSize: PAGE_SIZE,
      }),
    enabled: Boolean(token) && activeView === 'mail',
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });

  const threadDetailQuery = useQuery({
    queryKey: ['thread', selectedThreadId],
    queryFn: () => api.getThread(selectedThreadId!),
    enabled: Boolean(token && selectedThreadId),
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });

  const contactsQuery = useQuery({
    queryKey: ['contacts'],
    queryFn: () => api.listContacts(),
    enabled: Boolean(token) && activeView === 'contacts',
  });

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.getSettings(),
    enabled: Boolean(token),
  });

  const patchMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<WebmailApiClient['patchMessage']>[1] }) =>
      api.patchMessage(id, patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['folders'] });
      void qc.invalidateQueries({ queryKey: ['threads'] });
      if (selectedThreadId) void qc.invalidateQueries({ queryKey: ['thread', selectedThreadId] });
    },
  });

  // Patch a thread directly from the list (resolving message IDs from cache or thread fetch)
  const patchThreadFromList = async (
    threadId: string,
    patch: Parameters<WebmailApiClient['patchMessage']>[1]
  ) => {
    try {
      const cached = qc.getQueryData<{ threadId: string; messages: MessageDto[] }>(['thread', threadId]);
      const data = cached ?? (await api.getThread(threadId));
      const msgs = data.messages;
      if (msgs.length === 0) return;

      const targetMsgs = patch.folder !== undefined ? msgs : [msgs[msgs.length - 1]!];
      await Promise.all(targetMsgs.map((m) => api.patchMessage(m.id, patch)));
      if (patch.folder && selectedThreadId === threadId) {
        setSelectedThreadId(null);
      }
      void qc.invalidateQueries({ queryKey: ['folders'] });
      void qc.invalidateQueries({ queryKey: ['threads'] });
      void qc.invalidateQueries({ queryKey: ['thread', threadId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update conversation');
    }
  };

  const applyBatchPatch = async (
    patch: Parameters<WebmailApiClient['patchMessage']>[1],
    label: string
  ) => {
    const ids = [...checkedThreadIds];
    if (ids.length === 0) return;
    await Promise.all(ids.map((tid) => patchThreadFromList(tid, patch)));
    setCheckedThreadIds(new Set());
    toast.success(`${label} (${ids.length})`);
  };

  // Auto-mark unread messages as read when opening a thread
  useEffect(() => {
    const msgs = threadDetailQuery.data?.messages;
    if (!msgs || msgs.length === 0) return;
    for (const msg of msgs) {
      if (!msg.isRead) {
        patchMut.mutate({ id: msg.id, patch: { isRead: true } });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadDetailQuery.data?.threadId]);

  // Keyboard shortcuts (`/` search, `c` compose, `j`/`k` thread navigation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'c') {
        e.preventDefault();
        setComposeInitial(undefined);
        setComposeOpen(true);
      } else if (e.key === 'j' || e.key === 'k') {
        const list = threadsQuery.data?.threads ?? [];
        if (list.length === 0) return;
        const idx = list.findIndex((t) => t.threadId === selectedThreadId);
        const nextIdx =
          e.key === 'j'
            ? Math.min(list.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        setSelectedThreadId(list[nextIdx]!.threadId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [threadsQuery.data, selectedThreadId]);

  if (!token) {
    return (
      <LoginScreen
        onLoggedIn={(nextToken, email) => {
          localStorage.setItem('mail_token', nextToken);
          localStorage.setItem('mail_address', email);
          setToken(nextToken);
          setMailboxEmail(email);
        }}
        api={api}
      />
    );
  }

  const handleReply = (mode: 'reply' | 'replyAll' | 'forward', msg: MessageDto) => {
    const prefix = mode === 'forward' ? 'Fwd: ' : 'Re: ';
    const subject = msg.subject.startsWith(prefix) ? msg.subject : `${prefix}${msg.subject}`;
    setComposeInitial({
      to: mode === 'forward' ? '' : msg.from.address,
      cc: mode === 'replyAll' ? msg.cc.map((c) => c.address).join(', ') : '',
      subject,
      body: `\n\n--- On ${msg.receivedAt}, ${msg.from.address} wrote ---\n${msg.textBody}`,
      ...(mode !== 'forward' ? { inReplyToThreadId: msg.threadId } : {}),
    });
    setComposeOpen(true);
  };

  const settings = settingsQuery.data?.settings;
  const usedMb = settings ? (settings.usedBytes / 1_048_576).toFixed(1) : '0';
  const quotaGb = settings ? (settings.quotaBytes / 1_073_741_824).toFixed(1) : '5';

  const threads: ThreadSummaryDto[] = threadsQuery.data?.threads ?? [];
  const totalThreads = threadsQuery.data?.total ?? threads.length;
  const startIdx = totalThreads === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(totalThreads, page * PAGE_SIZE);
  const allVisibleSelected = threads.length > 0 && threads.every((t) => checkedThreadIds.has(t.threadId));
  const selectedThreadsHaveUnread = threads.some(
    (t) => checkedThreadIds.has(t.threadId) && t.unreadCount > 0
  );

  const toggleThreadSelection = (threadId: string) => {
    setCheckedThreadIds((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setCheckedThreadIds(new Set());
    } else {
      setCheckedThreadIds(new Set(threads.map((t) => t.threadId)));
    }
  };

  const handleRefreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['folders'] });
    void qc.invalidateQueries({ queryKey: ['threads'] });
    void qc.invalidateQueries({ queryKey: ['thread'] });
  };

  return (
    <div className="flex h-screen flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      <Toaster position="bottom-right" />

      {/* Gmail-Inspired Compact Top Header Bar */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 px-3 sm:px-4">
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            aria-label="Toggle sidebar"
            onClick={() => {
              if (window.innerWidth < 768) {
                setMobileRailOpen((v) => !v);
              } else {
                setSidebarCollapsed((v) => !v);
              }
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
          >
            {mobileRailOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-brand)] text-white shadow-xs">
              <Mail className="h-[18px] w-[18px]" />
            </div>
            <div className="hidden sm:flex items-center gap-2">
              <span className="text-[19px] font-semibold tracking-tight text-[var(--color-text)]">
                FastConnect
              </span>
              <span className="text-sm font-medium text-[var(--color-text-muted)]">Webmail</span>
            </div>
          </div>

          {mailboxEmail && (
            <Badge tone="neutral" className="hidden xl:inline-flex">
              {mailboxEmail}
            </Badge>
          )}
        </div>

        <SearchBar
          filters={filters}
          onChange={(next) => {
            setFilters(next);
            setPage(1);
          }}
          inputRef={searchInputRef}
        />

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Refresh mail"
            aria-label="Refresh mail"
            onClick={handleRefreshAll}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
          >
            <RefreshCw className={`h-[18px] w-[18px] ${threadsQuery.isFetching ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            title="Toggle theme"
            aria-label="Toggle theme"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
          >
            {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
          <button
            type="button"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => {
              localStorage.removeItem('mail_token');
              setToken(null);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
          >
            <LogOut className="h-[18px] w-[18px]" />
            <span className="hidden md:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Left Navigation Sidebar (Gmail Pill Style) */}
        <aside
          className={`${
            mobileRailOpen
              ? 'flex absolute inset-y-16 left-0 z-30 w-64 bg-[var(--color-surface)] shadow-xl border-r border-[var(--color-border)]'
              : 'hidden'
          } ${
            sidebarCollapsed ? 'md:w-[74px]' : 'md:w-60'
          } shrink-0 flex-col justify-between overflow-y-auto px-2.5 pb-4 pt-1 transition-[width] duration-200 md:static md:flex md:bg-transparent md:border-r-0 md:shadow-none`}
        >
          <div className="space-y-4">
            {/* Prominent Compose Button */}
            <div className={sidebarCollapsed ? 'flex justify-center' : 'px-1'}>
              <button
                type="button"
                onClick={() => {
                  setComposeInitial(undefined);
                  setComposeOpen(true);
                  setMobileRailOpen(false);
                }}
                title="Compose (c)"
                className={`inline-flex items-center justify-center gap-3 rounded-2xl bg-[#C2E7FF] text-[#001D35] dark:bg-[var(--color-brand)] dark:text-white font-semibold shadow-sm transition-shadow hover:shadow-md cursor-pointer ${
                  sidebarCollapsed ? 'h-12 w-12 p-0' : 'px-5 py-3.5 text-sm'
                }`}
              >
                <Pencil className="h-[18px] w-[18px] shrink-0" />
                {!sidebarCollapsed && <span>Compose</span>}
              </button>
            </div>

            {/* Folders Navigation */}
            <nav className="space-y-0.5 text-[14px]">
              {(foldersQuery.data?.folders ?? []).map((f) => {
                const active = activeView === 'mail' && activeFolder === f.id && !activeLabel;
                return (
                  <button
                    key={f.id}
                    type="button"
                    title={sidebarCollapsed ? f.name : undefined}
                    onClick={() => {
                      setActiveView('mail');
                      setActiveFolder(f.id);
                      setActiveLabel(undefined);
                      setPage(1);
                      setSelectedThreadId(null);
                      setMobileRailOpen(false);
                    }}
                    className={`flex w-full items-center ${
                      sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3.5'
                    } rounded-full py-2 text-[14px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#D3E3FD] text-[#041E49] dark:bg-[var(--color-brand-soft)] dark:text-[var(--color-brand)] font-semibold'
                        : 'text-[var(--color-text)] font-medium hover:bg-[var(--color-surface-muted)]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0">{FOLDER_ICONS[f.id] ?? <Folder className="h-[18px] w-[18px]" />}</span>
                      {!sidebarCollapsed && <span className="truncate">{f.name}</span>}
                    </span>
                    {!sidebarCollapsed && f.unreadCount > 0 && (
                      <span className="text-xs font-semibold">{f.unreadCount}</span>
                    )}
                  </button>
                );
              })}
            </nav>

            {!sidebarCollapsed &&
              (newFolderOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = newFolderName.trim();
                    if (!clean) return;
                    void api
                      .createFolder(clean)
                      .then(() => {
                        setNewFolderName('');
                        setNewFolderOpen(false);
                        void qc.invalidateQueries({ queryKey: ['folders'] });
                        toast.success(`Folder "${clean}" created`);
                      })
                      .catch((err) => {
                        toast.error(err instanceof Error ? err.message : 'Unable to create folder');
                      });
                  }}
                  className="flex items-center gap-1.5 px-2"
                >
                  <Input
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Folder name"
                    className="h-8 text-xs"
                    autoFocus
                  />
                  <Button type="submit" size="sm" variant="secondary">
                    Add
                  </Button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(true)}
                  className="flex w-full items-center gap-2.5 rounded-full px-3.5 py-2 text-[13px] font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
                >
                  <Plus className="h-4 w-4" /> New folder
                </button>
              ))}

            {/* Workspace Links */}
            <div className="space-y-0.5 border-t border-[var(--color-border)] pt-3 text-[14px]">
              {!sidebarCollapsed && (
                <div className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Workspace
                </div>
              )}
              <button
                type="button"
                title={sidebarCollapsed ? 'Contacts' : undefined}
                onClick={() => {
                  setActiveView('contacts');
                  setMobileRailOpen(false);
                }}
                className={`flex w-full items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
                } rounded-full py-2 font-medium transition-colors cursor-pointer ${
                  activeView === 'contacts'
                    ? 'bg-[#D3E3FD] text-[#041E49] dark:bg-[var(--color-brand-soft)] dark:text-[var(--color-brand)] font-semibold'
                    : 'text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                }`}
              >
                <Users className="h-[18px] w-[18px] shrink-0" />
                {!sidebarCollapsed && <span>Contacts</span>}
              </button>
              <button
                type="button"
                title={sidebarCollapsed ? 'Settings' : undefined}
                onClick={() => {
                  setActiveView('settings');
                  setMobileRailOpen(false);
                }}
                className={`flex w-full items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
                } rounded-full py-2 font-medium transition-colors cursor-pointer ${
                  activeView === 'settings'
                    ? 'bg-[#D3E3FD] text-[#041E49] dark:bg-[var(--color-brand-soft)] dark:text-[var(--color-brand)] font-semibold'
                    : 'text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                }`}
              >
                <Settings className="h-[18px] w-[18px] shrink-0" />
                {!sidebarCollapsed && <span>Settings</span>}
              </button>
            </div>
          </div>

          {!sidebarCollapsed && (
            <div className="border-t border-[var(--color-border)] px-3.5 pt-3 text-xs text-[var(--color-text-muted)]">
              Storage: {usedMb} MB / {quotaGb} GB
            </div>
          )}
        </aside>

        {/* Main Rounded White Email Sheet */}
        <main className="flex flex-1 overflow-hidden bg-[var(--color-surface)] md:mb-3 md:mr-3 md:rounded-2xl md:border md:border-[var(--color-border)]">
          {activeView === 'mail' && (
            <div className="flex flex-1 overflow-hidden">
              {/* Center Email List Panel (hidden on mobile/tablet when reading a thread) */}
              <section
                className={`${
                  selectedThreadId ? 'hidden lg:flex' : 'flex'
                } w-full flex-col overflow-hidden border-r border-[var(--color-border)] bg-[var(--color-surface)] lg:w-[430px] xl:w-[490px] 2xl:w-[540px] shrink-0`}
              >
                {/* Compact Gmail-style Inbox Toolbar */}
                <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] px-3">
                  <div className="flex items-center gap-1">
                    <label
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-[var(--color-surface-muted)] cursor-pointer"
                      title={allVisibleSelected ? 'Deselect all' : 'Select all'}
                    >
                      <input
                        type="checkbox"
                        aria-label="Select all conversations"
                        checked={allVisibleSelected}
                        ref={(el) => {
                          if (el) {
                            el.indeterminate = checkedThreadIds.size > 0 && !allVisibleSelected;
                          }
                        }}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 rounded accent-[var(--color-brand)] cursor-pointer"
                      />
                    </label>

                    {checkedThreadIds.size > 0 ? (
                      <div className="flex items-center gap-0.5">
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Archive selected"
                          onClick={() => void applyBatchPatch({ folder: 'archive' }, 'Archived')}
                          className="rounded-full"
                        >
                          <Archive className="h-[18px] w-[18px]" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Report spam"
                          onClick={() => void applyBatchPatch({ folder: 'spam' }, 'Reported spam')}
                          className="rounded-full"
                        >
                          <ShieldAlert className="h-[18px] w-[18px]" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title={activeFolder === 'trash' ? 'Delete forever' : 'Move to Trash'}
                          onClick={() =>
                            void applyBatchPatch(
                              { folder: activeFolder === 'trash' ? 'deleteForever' : 'trash' },
                              activeFolder === 'trash' ? 'Deleted' : 'Moved to Trash'
                            )
                          }
                          className="rounded-full"
                        >
                          <Trash2 className="h-[18px] w-[18px]" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title={selectedThreadsHaveUnread ? 'Mark as read' : 'Mark as unread'}
                          onClick={() =>
                            void applyBatchPatch(
                              { isRead: selectedThreadsHaveUnread },
                              selectedThreadsHaveUnread ? 'Marked read' : 'Marked unread'
                            )
                          }
                          className="rounded-full"
                        >
                          <MailOpen className="h-[18px] w-[18px]" />
                        </Button>
                        <span className="ml-1 text-xs font-medium text-[var(--color-text-muted)]">
                          {checkedThreadIds.size} selected
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Refresh"
                          aria-label="Refresh conversations"
                          onClick={handleRefreshAll}
                          className="rounded-full"
                        >
                          <RefreshCw className={`h-[17px] w-[17px] ${threadsQuery.isFetching ? 'animate-spin' : ''}`} />
                        </Button>
                        <button
                          type="button"
                          onClick={() => {
                            setFilters((f) => ({ ...f, unreadOnly: !f.unreadOnly }));
                            setPage(1);
                          }}
                          className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            filters.unreadOnly
                              ? 'bg-[#D3E3FD] text-[#041E49] dark:bg-[var(--color-brand-soft)] dark:text-[var(--color-brand)]'
                              : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]'
                          }`}
                        >
                          Unread
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Pagination & Count */}
                  <div className="flex items-center gap-1 text-xs text-[var(--color-text-muted)]">
                    <span className="mr-1 tabular-nums">
                      {totalThreads === 0 ? '0' : `${startIdx}–${endIdx} of ${totalThreads}`}
                    </span>
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous page"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--color-surface-muted)] disabled:opacity-35 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={endIdx >= totalThreads}
                      onClick={() => setPage((p) => p + 1)}
                      aria-label="Next page"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--color-surface-muted)] disabled:opacity-35 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Email List Rows */}
                <div className="flex-1 overflow-y-auto">
                  {threadsQuery.isLoading ? (
                    <div className="p-4 space-y-3">
                      <Skeleton className="h-14 w-full" />
                      <Skeleton className="h-14 w-full" />
                      <Skeleton className="h-14 w-full" />
                      <Skeleton className="h-14 w-full" />
                    </div>
                  ) : threadsQuery.isError ? (
                    <EmptyState
                      icon={<ShieldAlert className="h-5 w-5 text-[var(--color-danger)]" />}
                      title="Unable to load messages"
                      description={
                        threadsQuery.error instanceof Error
                          ? threadsQuery.error.message
                          : 'Mailbox sync failed. Please retry.'
                      }
                      action={
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            void foldersQuery.refetch();
                            void threadsQuery.refetch();
                          }}
                        >
                          Retry
                        </Button>
                      }
                    />
                  ) : threads.length === 0 ? (
                    <EmptyState
                      icon={<Inbox className="h-5 w-5" />}
                      title="No conversations"
                      description="Nothing matches this folder or search filter."
                    />
                  ) : (
                    threads.map((t) => {
                      const isUnread = t.unreadCount > 0;
                      const isActive = selectedThreadId === t.threadId;
                      const isChecked = checkedThreadIds.has(t.threadId);
                      const senderText =
                        t.participants.map((p) => p.name || p.address).join(', ') || '(Unknown sender)';

                      return (
                        <div
                          key={t.threadId}
                          onClick={() => setSelectedThreadId(t.threadId)}
                          className={`group relative flex items-start gap-2.5 border-b border-[var(--color-border)]/70 px-3 py-2.5 cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[#E8F0FE] dark:bg-[var(--color-brand-soft)]'
                              : isChecked
                                ? 'bg-[#F0F4F9] dark:bg-[var(--color-surface-muted)]'
                                : isUnread
                                  ? 'bg-[var(--color-surface)] hover:bg-[var(--color-surface-muted)]/60'
                                  : 'bg-[var(--color-bg)]/45 hover:bg-[var(--color-surface-muted)]/60'
                          }`}
                        >
                          {/* Checkbox + Star */}
                          <div
                            className="flex shrink-0 items-center gap-1 pt-0.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              aria-label={`Select ${t.subject}`}
                              checked={isChecked}
                              onChange={() => toggleThreadSelection(t.threadId)}
                              className="h-4 w-4 rounded accent-[var(--color-brand)] cursor-pointer"
                            />
                            <button
                              type="button"
                              aria-label={t.isStarred ? 'Unstar' : 'Star'}
                              onClick={() => void patchThreadFromList(t.threadId, { isStarred: !t.isStarred })}
                              className="rounded-full p-1 hover:bg-[var(--color-border)]/40 cursor-pointer"
                            >
                              <Star
                                className={`h-4 w-4 ${
                                  t.isStarred
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-[var(--color-text-muted)]/70'
                                }`}
                              />
                            </button>
                          </div>

                          {/* Sender, Subject, Preview & Right-Aligned Timestamp */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className={`truncate text-[14px] ${
                                    isUnread
                                      ? 'font-bold text-[var(--color-text)]'
                                      : 'font-normal text-[var(--color-text)]'
                                  }`}
                                >
                                  {senderText}
                                </span>
                                {t.messageCount > 1 && (
                                  <span className="shrink-0 text-xs text-[var(--color-text-muted)]">
                                    {t.messageCount}
                                  </span>
                                )}
                                {t.hasAttachments && (
                                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
                                )}
                              </div>

                              <span
                                className={`shrink-0 text-xs tabular-nums group-hover:hidden ${
                                  isUnread
                                    ? 'font-bold text-[var(--color-text)]'
                                    : 'font-normal text-[var(--color-text-muted)]'
                                }`}
                              >
                                {formatMailListDate(t.lastMessageAt)}
                              </span>

                              {/* Hover Quick Actions (Gmail style) */}
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="hidden group-hover:flex shrink-0 items-center gap-0.5"
                              >
                                <button
                                  type="button"
                                  title="Archive"
                                  aria-label="Archive conversation"
                                  onClick={() => void patchThreadFromList(t.threadId, { folder: 'archive' })}
                                  className="rounded-full p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-border)]/50 hover:text-[var(--color-text)] cursor-pointer"
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title={activeFolder === 'trash' ? 'Delete forever' : 'Delete'}
                                  aria-label="Delete conversation"
                                  onClick={() =>
                                    void patchThreadFromList(t.threadId, {
                                      folder: activeFolder === 'trash' ? 'deleteForever' : 'trash',
                                    })
                                  }
                                  className="rounded-full p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-border)]/50 hover:text-[var(--color-text)] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title={isUnread ? 'Mark as read' : 'Mark as unread'}
                                  aria-label={isUnread ? 'Mark as read' : 'Mark as unread'}
                                  onClick={() =>
                                    void patchThreadFromList(t.threadId, { isRead: isUnread })
                                  }
                                  className="rounded-full p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-border)]/50 hover:text-[var(--color-text)] cursor-pointer"
                                >
                                  <MailOpen className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="mt-0.5 flex items-baseline gap-1.5 truncate">
                              <span
                                className={`truncate text-[14px] ${
                                  isUnread
                                    ? 'font-semibold text-[var(--color-text)]'
                                    : 'font-normal text-[var(--color-text)]'
                                }`}
                              >
                                {t.subject || '(no subject)'}
                              </span>
                              {t.snippet && (
                                <span className="truncate text-[13.5px] font-normal text-[var(--color-text-muted)]">
                                  — {t.snippet}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>

              {/* Right Email Reading View */}
              <section
                className={`${
                  selectedThreadId ? 'flex' : 'hidden lg:flex'
                } flex-1 flex-col overflow-hidden bg-[var(--color-surface)]`}
              >
                {selectedThreadId && threadDetailQuery.data ? (
                  <ThreadReader
                    messages={threadDetailQuery.data.messages}
                    onBack={() => setSelectedThreadId(null)}
                    onPatch={(id, patch) => patchMut.mutate({ id, patch })}
                    onReply={handleReply}
                    onEditDraft={(msg) => {
                      setComposeInitial({
                        draftId: msg.id,
                        to: msg.to.map((t) => t.address).join(', '),
                        cc: msg.cc.map((c) => c.address).join(', '),
                        subject:
                          msg.subject === '(No subject)' || msg.subject === '(no subject)'
                            ? ''
                            : msg.subject,
                        body: msg.textBody,
                      });
                      setComposeOpen(true);
                    }}
                    onDownloadAttachment={(messageId, partId, filename) => {
                      void api.downloadAttachment(messageId, partId, filename).catch((err) => {
                        toast.error(err instanceof Error ? err.message : 'Download failed');
                      });
                    }}
                  />
                ) : selectedThreadId && threadDetailQuery.isLoading ? (
                  <div className="p-6 space-y-4">
                    <Skeleton className="h-8 w-2/3" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-48 w-full" />
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center">
                    <EmptyState
                      icon={<Mail className="h-5 w-5" />}
                      title="Select a conversation"
                      description="Choose an email from your inbox or press 'c' to compose a new message."
                    />
                  </div>
                )}
              </section>
            </div>
          )}

          {activeView === 'contacts' && (
            <ContactsView
              api={api}
              contacts={contactsQuery.data?.contacts ?? []}
              onEmailContact={(email) => {
                setComposeInitial({ to: email });
                setComposeOpen(true);
              }}
              onChanged={() => void qc.invalidateQueries({ queryKey: ['contacts'] })}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              api={api}
              settings={settings}
              onSaved={() => void qc.invalidateQueries({ queryKey: ['settings'] })}
            />
          )}
        </main>
      </div>

      <ComposeDialog
        open={composeOpen}
        onOpenChange={setComposeOpen}
        api={api}
        {...(composeInitial !== undefined ? { initial: composeInitial } : {})}
        {...(settings?.signatureHtml !== undefined ? { signatureHtml: settings.signatureHtml } : {})}
        {...(settings?.signatureEnabled !== undefined ? { signatureEnabled: settings.signatureEnabled } : {})}
        onSent={() => {
          void qc.invalidateQueries({ queryKey: ['folders'] });
          void qc.invalidateQueries({ queryKey: ['threads'] });
        }}
      />
    </div>
  );
}

function LoginScreen({
  api,
  onLoggedIn,
}: {
  api: WebmailApiClient;
  onLoggedIn: (token: string, email: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.login(email, password);
      onLoggedIn(res.token, res.mailboxEmail);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--color-bg)] p-4">
      <Toaster position="bottom-right" />
      <Card className="w-full max-w-md p-7 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-brand)] text-white">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <div className="text-lg font-semibold text-[var(--color-text)]">FastConnect Webmail</div>
            <div className="text-xs text-[var(--color-text-muted)]">Sign in to your mailbox</div>
          </div>
        </div>
        <form onSubmit={(e) => void submit(e)} className="space-y-3.5 text-sm">
          <div>
            <label className="block mb-1.5 text-xs font-medium text-[var(--color-text-muted)]">
              Mailbox address
            </label>
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
            />
          </div>
          <div>
            <label className="block mb-1.5 text-xs font-medium text-[var(--color-text-muted)]">
              Password
            </label>
            <Input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>
        <div className="border-t border-[var(--color-border)] pt-3.5 text-xs text-[var(--color-text-muted)]">
          Need a mailbox address and password? Create one inside the{' '}
          <a
            href={
              typeof window !== 'undefined' &&
              (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
                ? `${window.location.protocol}//${window.location.hostname}:5173/mailboxes`
                : 'https://fastconnect.in/mailboxes'
            }
            className="font-medium text-[var(--color-brand)] underline"
          >
            FastConnect Console → Mailboxes
          </a>
          .
        </div>
      </Card>
    </div>
  );
}

function ContactsView({
  api,
  contacts,
  onEmailContact,
  onChanged,
}: {
  api: WebmailApiClient;
  contacts: ContactDto[];
  onEmailContact: (email: string) => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    setSaving(true);
    try {
      await api.createContact({
        name: name.trim(),
        email: email.trim(),
        ...(company.trim() ? { company: company.trim() } : {}),
      });
      setName('');
      setEmail('');
      setCompany('');
      toast.success('Contact saved');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save contact');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (contactId: string) => {
    try {
      await api.deleteContact(contactId);
      toast.success('Contact removed');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete contact');
    }
  };

  return (
    <div className="w-full max-w-4xl overflow-y-auto p-6 space-y-5">
      <h2 className="text-xl font-semibold text-[var(--color-text)]">Contacts</h2>

      <Card className="p-4">
        <form onSubmit={(e) => void handleAdd(e)} className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <Input
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            placeholder="Company (optional)"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Add Contact'}
          </Button>
        </form>
      </Card>

      {contacts.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No contacts yet"
          description="Save frequent recipients here for quick 1-click composing."
        />
      ) : (
        <Card className="divide-y divide-[var(--color-border)] overflow-hidden">
          {contacts.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <div className="font-medium truncate">
                  {c.name}
                  {c.company ? (
                    <span className="ml-2 text-xs font-normal text-[var(--color-text-muted)]">
                      {c.company}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-[var(--color-text-muted)] truncate">{c.email}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="secondary" onClick={() => onEmailContact(c.email)}>
                  Email
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Delete contact"
                  onClick={() => void handleDelete(c.id)}
                >
                  <Trash2 className="h-4 w-4 text-[var(--color-text-muted)]" />
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

function SettingsView({
  api,
  settings,
  onSaved,
}: {
  api: WebmailApiClient;
  settings?: { signatureHtml: string; signatureEnabled: boolean; displayName: string } | undefined;
  onSaved: () => void;
}) {
  const [displayName, setDisplayName] = useState(settings?.displayName ?? '');
  const [sig, setSig] = useState(settings?.signatureHtml ?? '');
  const [enabled, setEnabled] = useState(settings?.signatureEnabled ?? true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setDisplayName(settings.displayName);
      setSig(settings.signatureHtml);
      setEnabled(settings.signatureEnabled);
    }
  }, [settings]);

  const save = async () => {
    setSaving(true);
    try {
      await api.updateSettings({
        displayName: displayName.trim(),
        signatureHtml: sig,
        signatureEnabled: enabled,
      });
      toast.success('Mailbox settings saved');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-3xl overflow-y-auto p-6 space-y-5">
      <h2 className="text-xl font-semibold text-[var(--color-text)]">Mailbox Settings</h2>
      <Card className="p-6 space-y-4 text-sm">
        <div>
          <label className="block mb-1.5 text-xs font-medium text-[var(--color-text-muted)]">
            Sender display name
          </label>
          <Input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your Name"
          />
        </div>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            className="h-4 w-4 rounded accent-[var(--color-brand)]"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>Append email signature automatically</span>
        </label>
        <div>
          <label className="block mb-1.5 text-xs font-medium text-[var(--color-text-muted)]">
            Signature HTML
          </label>
          <textarea
            rows={5}
            value={sig}
            onChange={(e) => setSig(e.target.value)}
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-sm"
          />
        </div>
        <Button onClick={() => void save()} disabled={saving}>
          {saving ? 'Saving...' : 'Save settings'}
        </Button>
      </Card>
    </div>
  );
}
