import { Button, Input } from '@mail/ui';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';

export interface SearchFilterState {
  q: string;
  from: string;
  to: string;
  subject: string;
  dateFrom: string;
  dateTo: string;
  hasAttachment: boolean;
  unreadOnly: boolean;
}

export function SearchBar({
  filters,
  onChange,
  inputRef,
}: {
  filters: SearchFilterState;
  onChange: (next: SearchFilterState) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [open, setOpen] = useState(false);

  const hasAdvanced = Boolean(
    filters.from ||
      filters.to ||
      filters.subject ||
      filters.dateFrom ||
      filters.dateTo ||
      filters.hasAttachment ||
      filters.unreadOnly
  );

  return (
    <div className="relative flex-1 max-w-2xl">
      <div className="flex h-11 items-center gap-2 rounded-full border border-transparent bg-[var(--color-surface-muted)] px-4 transition-all focus-within:border-[var(--color-border)] focus-within:bg-[var(--color-surface)] focus-within:shadow-md">
        <Search className="h-[18px] w-[18px] text-[var(--color-text-muted)] shrink-0" />
        <input
          ref={inputRef}
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          placeholder="Search mail (press /)"
          className="w-full bg-transparent text-[15px] text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
        />
        {(filters.q || hasAdvanced) && (
          <button
            type="button"
            onClick={() =>
              onChange({
                q: '',
                from: '',
                to: '',
                subject: '',
                dateFrom: '',
                dateTo: '',
                hasAttachment: false,
                unreadOnly: false,
              })
            }
            className="rounded-full p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-border)]/40 hover:text-[var(--color-text)] cursor-pointer"
            aria-label="Clear search"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`rounded-full p-1.5 cursor-pointer transition-colors ${
            hasAdvanced
              ? 'bg-[var(--color-brand-soft)] text-[var(--color-brand)]'
              : 'text-[var(--color-text-muted)] hover:bg-[var(--color-border)]/40 hover:text-[var(--color-text)]'
          }`}
          aria-label="Toggle search filters"
          title="Search options"
        >
          <SlidersHorizontal className="h-[18px] w-[18px]" />
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-12 z-30 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xl">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 text-sm">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">From</label>
              <Input
                value={filters.from}
                onChange={(e) => onChange({ ...filters, from: e.target.value })}
                placeholder="sender@domain.com"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">To</label>
              <Input
                value={filters.to}
                onChange={(e) => onChange({ ...filters, to: e.target.value })}
                placeholder="recipient@domain.com"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                Subject contains
              </label>
              <Input
                value={filters.subject}
                onChange={(e) => onChange({ ...filters, subject: e.target.value })}
                placeholder="Invoice, Security alert..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">After</label>
              <Input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">Before</label>
              <Input
                type="date"
                value={filters.dateTo}
                onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3.5 text-sm">
            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded accent-[var(--color-brand)]"
                  checked={filters.hasAttachment}
                  onChange={(e) => onChange({ ...filters, hasAttachment: e.target.checked })}
                />
                <span>Has attachment</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded accent-[var(--color-brand)]"
                  checked={filters.unreadOnly}
                  onChange={(e) => onChange({ ...filters, unreadOnly: e.target.checked })}
                />
                <span>Unread only</span>
              </label>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
