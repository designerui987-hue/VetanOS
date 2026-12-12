import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  type AuditLogDto,
  type AuditOutcome,
  type ListAuditLogsRequest,
  callGetAuditLogDetails,
  callListAuditLogs,
  formatAuditLogError,
} from '../../services/auditLogService';
import type { UserProfile } from '../../services/userProfileService';
import { EmptyState, SlideOverDrawer, StatusLabel } from '../ui';

interface LiveAuditLogsViewProps {
  callerProfile: UserProfile;
}

type FilterMode = 'none' | 'eventType' | 'outcome' | 'actorUid' | 'targetResourceType' | 'targetResourceId';

function outcomeTone(outcome: AuditOutcome): 'ok' | 'warn' | 'danger' {
  if (outcome === 'SUCCESS') return 'ok';
  if (outcome === 'DENIED') return 'warn';
  return 'danger';
}

export function LiveAuditLogsView({ callerProfile }: LiveAuditLogsViewProps) {
  const [events, setEvents] = useState<AuditLogDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [filterMode, setFilterMode] = useState<FilterMode>('none');
  const [filterValue, setFilterValue] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [selectedEvent, setSelectedEvent] = useState<AuditLogDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const buildRequest = useCallback(
    (cursor?: string | null): ListAuditLogsRequest => {
      const req: ListAuditLogsRequest = {
        pageSize: 25,
        cursor: cursor ?? null,
      };
      const val = filterValue.trim();
      if (filterMode === 'eventType' && val) req.eventType = val;
      if (filterMode === 'outcome' && val) req.outcome = val as AuditOutcome;
      if (filterMode === 'actorUid' && val) req.actorUid = val;
      if (filterMode === 'targetResourceType' && val) req.targetResourceType = val;
      if (filterMode === 'targetResourceId' && val) req.targetResourceId = val;
      if (fromDate) req.fromIso = `${fromDate}T00:00:00.000Z`;
      if (toDate) req.toIso = `${toDate}T23:59:59.999Z`;
      return req;
    },
    [filterMode, filterValue, fromDate, toDate]
  );

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await callListAuditLogs(buildRequest(null));
      setEvents(res.events);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setEvents([]);
      setNextCursor(null);
      setErrorMessage(formatAuditLogError(err));
    } finally {
      setLoading(false);
    }
  }, [buildRequest]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setErrorMessage(null);
    try {
      const res = await callListAuditLogs(buildRequest(nextCursor));
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => e.eventId));
        return [...prev, ...res.events.filter((e) => !seen.has(e.eventId))];
      });
      setNextCursor(res.nextCursor);
    } catch (err) {
      setErrorMessage(formatAuditLogError(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const openDetails = async (evt: AuditLogDto) => {
    setSelectedEvent(evt);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const fresh = await callGetAuditLogDetails(evt.eventId);
      setSelectedEvent(fresh);
    } catch (err) {
      setDetailError(formatAuditLogError(err));
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border border-[#e6e7ea] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
              <h2 className="text-[16px] font-medium text-[#14161c] m-0">
                Tenant Audit Trail ({callerProfile.tenantId})
              </h2>
            </div>
            <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-1">
              Read-only, server-sanitized security &amp; HR audit events. Direct client writes are
              disabled by Firestore rules.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLogs()}
            className="h-[36px] px-3.5 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 bg-white text-[13px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-2 border-t border-[#e6e7ea]">
          <div>
            <label htmlFor="audit-filter-mode" className="block text-[12px] font-medium text-[#14161c] mb-1">
              Filter Field
            </label>
            <select
              id="audit-filter-mode"
              value={filterMode}
              onChange={(e) => {
                setFilterMode(e.target.value as FilterMode);
                setFilterValue('');
              }}
              className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
            >
              <option value="none">All events</option>
              <option value="eventType">Action / Event Type</option>
              <option value="outcome">Outcome</option>
              <option value="actorUid">Actor UID</option>
              <option value="targetResourceType">Target Resource Type</option>
              <option value="targetResourceId">Target Resource ID</option>
            </select>
          </div>

          <div>
            <label htmlFor="audit-filter-value" className="block text-[12px] font-medium text-[#14161c] mb-1">
              Filter Value
            </label>
            {filterMode === 'outcome' ? (
              <select
                id="audit-filter-value"
                value={filterValue}
                onChange={(e) => setFilterValue(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="">Select outcome</option>
                <option value="SUCCESS">SUCCESS</option>
                <option value="DENIED">DENIED</option>
                <option value="FAILED">FAILED</option>
              </select>
            ) : (
              <input
                id="audit-filter-value"
                type="text"
                disabled={filterMode === 'none'}
                placeholder={filterMode === 'none' ? 'Select a filter field' : 'Exact match value'}
                value={filterValue}
                onChange={(e) => setFilterValue(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] disabled:bg-[#fafbfc]"
              />
            )}
          </div>

          <div>
            <label htmlFor="audit-from-date" className="block text-[12px] font-medium text-[#14161c] mb-1">
              From Date (UTC)
            </label>
            <input
              id="audit-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px]"
            />
          </div>

          <div>
            <label htmlFor="audit-to-date" className="block text-[12px] font-medium text-[#14161c] mb-1">
              To Date (UTC)
            </label>
            <input
              id="audit-to-date"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px]"
            />
          </div>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-3.5 text-[13px] text-[#991b1b] flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="border border-[#e6e7ea] bg-white">
        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-[13.5px] text-[#7b7f8a]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading audit events...</span>
          </div>
        ) : events.length === 0 ? (
          <div className="p-6">
            <EmptyState message="No audit log events match the selected filters." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[780px]">
              <thead>
                <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
                {events.map((evt) => (
                  <tr key={evt.eventId} className="hover:bg-[#fafbfc]">
                    <td className="py-3 px-4 tabular-nums text-[12.5px] text-[#4b5563]">
                      {new Date(evt.occurredAtIso).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#14161c]">{evt.eventType}</td>
                    <td className="py-3 px-4">
                      <StatusLabel tone={outcomeTone(evt.outcome)}>{evt.outcome}</StatusLabel>
                    </td>
                    <td className="py-3 px-4 text-[12.5px] text-[#4b5563]">
                      <div>{evt.actorRole}</div>
                      <div className="text-[11.5px] text-[#7b7f8a] tabular-nums">{evt.actorUid}</div>
                    </td>
                    <td className="py-3 px-4 text-[12.5px] text-[#4b5563]">
                      <div>{evt.targetResourceType}</div>
                      <div className="text-[11.5px] text-[#7b7f8a] tabular-nums">
                        {evt.targetResourceId}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void openDetails(evt)}
                        className="h-[30px] px-2.5 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[12px] font-medium text-[#14161c] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {nextCursor && (
          <div className="p-4 border-t border-[#e6e7ea] flex justify-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
              className="h-[36px] px-4 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Load More Events</span>
            </button>
          </div>
        )}
      </div>

      <SlideOverDrawer
        open={selectedEvent !== null}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent?.eventType ?? 'Audit Event'}
        subtitle={selectedEvent ? `Event ID: ${selectedEvent.eventId}` : undefined}
      >
        {selectedEvent && (
          <div className="space-y-4 text-[13px]">
            {detailLoading && (
              <div className="flex items-center gap-2 text-[#7b7f8a]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Refreshing verified event details...</span>
              </div>
            )}
            {detailError && (
              <div className="border border-[#f5c2c7] bg-[#fff5f5] p-3 text-[#991b1b]">
                {detailError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 border border-[#e6e7ea] p-3.5 bg-[#fafbfc]">
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">Outcome</div>
                <div className="mt-1">
                  <StatusLabel tone={outcomeTone(selectedEvent.outcome)}>
                    {selectedEvent.outcome}
                  </StatusLabel>
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">Occurred At</div>
                <div className="mt-1 tabular-nums text-[#14161c]">
                  {new Date(selectedEvent.occurredAtIso).toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">Actor UID / Role</div>
                <div className="mt-1 text-[#14161c] break-all">
                  {selectedEvent.actorUid} ({selectedEvent.actorRole})
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">Target</div>
                <div className="mt-1 text-[#14161c] break-all">
                  {selectedEvent.targetResourceType}: {selectedEvent.targetResourceId}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#14161c] mb-1.5">
                <FileText className="w-3.5 h-3.5 text-[#7b7f8a]" />
                <span>Sanitized Metadata</span>
              </div>
              <pre className="p-3 bg-[#fafbfc] border border-[#e6e7ea] text-[12px] overflow-x-auto">
                {JSON.stringify(selectedEvent.metadata, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
