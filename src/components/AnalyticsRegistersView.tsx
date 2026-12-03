import { useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, ClipboardList, Database, Search } from 'lucide-react';
import { DATABASE_ENTITIES } from '../data/pixeldebrisKnowledge';
import type { PixelDebrisState } from '../types/pixeldebris';
import { ProgressStatusTag } from './StatusBadge';

interface AnalyticsRegistersViewProps {
  state: PixelDebrisState;
}

interface TestingRecordRow {
  id: string;
  area: string;
  testCase: string;
  status: 'Verified (API E2E)' | 'Manual Device Test' | 'Pending SMTP';
  evidence: string;
}

const TESTING_RECORDS: TestingRecordRow[] = [
  {
    id: 'TST-01',
    area: '3-Role Registration & Login',
    testCase: 'Public registration & login for Resident, Collection Team, and Administrator portals plus server-side role isolation (403 cross-portal rejection)',
    status: 'Verified (API E2E)',
    evidence: 'Tested via automated E2E against /api/auth/register, /api/auth/register-collection-team, /api/auth/register-admin, /api/auth/login, and /api/auth/sample-login.',
  },
  {
    id: 'TST-02',
    area: 'Authentication Security',
    testCase: 'scrypt password hashing, 5-attempt login rate limiting (429), RFC 6238 TOTP MFA, CSRF validation, and session revocation on logout',
    status: 'Verified (API E2E)',
    evidence: 'Unauthenticated /api/state returns 401; logout invalidates session token; 5 failed logins trigger lockout.',
  },
  {
    id: 'TST-03',
    area: 'Image Upload & Privacy',
    testCase: 'JPEG/PNG/WebP magic-byte verification, 5 MB limit, path confinement, and auth-protected image retrieval',
    status: 'Verified (API E2E)',
    evidence: 'Spoofed binary payload rejected with 400; valid JPEG stored under .data/uploads/ and requires valid Bearer/cookie auth.',
  },
  {
    id: 'TST-04',
    area: '3-Tier GPS & Coordinate Masking',
    testCase: 'Separate storage of photo GPS, resident submission GPS, and confirmed waste GPS; submission GPS masked for Collection Teams',
    status: 'Verified (API E2E)',
    evidence: 'Collection Team /api/state returns submissionLat=null and submissionLng=null while retaining confirmedLat/confirmedLng.',
  },
  {
    id: 'TST-05',
    area: 'Idempotency & Route Optimiser',
    testCase: 'Duplicate submission prevention via idempotencyKey and Haversine + priority weighted VRP generation',
    status: 'Verified (API E2E)',
    evidence: 'Repeated POST /api/reports with identical idempotencyKey returns duplicatePrevented:true without inserting a second row.',
  },
  {
    id: 'TST-06',
    area: 'Live Camera & Browser Geolocation',
    testCase: 'MediaDevices getUserMedia rear/front camera stream, EXIF GPS extraction, and browser geolocation permission fallback',
    status: 'Manual Device Test',
    evidence: 'Depends on interactive physical camera/GPS permissions in the browser iframe (camera & geolocation enabled in metadata.json).',
  },
  {
    id: 'TST-07',
    area: 'Password Reset Delivery',
    testCase: 'Outbound automated SMTP email dispatch of password reset codes',
    status: 'Pending SMTP',
    evidence: 'Admin-issued one-time 8-character reset codes and /api/auth/reset-password verified active as immediate operational workflow.',
  },
];

export function AnalyticsRegistersView({ state }: AnalyticsRegistersViewProps) {
  const [subTab, setSubTab] = useState<'analytics' | 'schema' | 'register' | 'testing'>(
    'analytics',
  );
  const [entityQuery, setEntityQuery] = useState('');

  const categoryStats = useMemo(() => {
    const counts = new Map<string, { count: number; massKg: number }>();
    for (const rep of state.reports) {
      const curr = counts.get(rep.wasteCategory) ?? { count: 0, massKg: 0 };
      curr.count += 1;
      curr.massKg += rep.estimatedWeightKg;
      counts.set(rep.wasteCategory, curr);
    }
    const maxCount = Math.max(1, ...Array.from(counts.values()).map((v) => v.count));
    return Array.from(counts.entries())
      .map(([category, data]) => ({
        category,
        count: data.count,
        massKg: data.massKg,
        pctWidth: Math.round((data.count / maxCount) * 100),
      }))
      .sort((a, b) => b.massKg - a.massKg);
  }, [state.reports]);

  const suburbHotspots = useMemo(() => {
    const map = new Map<
      string,
      { suburb: string; ward: string; open: number; resolved: number; totalMassKg: number }
    >();
    for (const rep of state.reports) {
      const key = `${rep.suburb} (${rep.ward})`;
      const curr = map.get(key) ?? {
        suburb: rep.suburb,
        ward: rep.ward,
        open: 0,
        resolved: 0,
        totalMassKg: 0,
      };
      if (rep.status === 'Collected' || rep.status === 'Resolved') {
        curr.resolved += 1;
      } else {
        curr.open += 1;
      }
      curr.totalMassKg += rep.estimatedWeightKg;
      map.set(key, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.open - a.open || b.totalMassKg - a.totalMassKg);
  }, [state.reports]);

  const filteredEntities = useMemo(() => {
    if (!entityQuery.trim()) return DATABASE_ENTITIES;
    const q = entityQuery.toLowerCase();
    return DATABASE_ENTITIES.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.purpose.toLowerCase().includes(q) ||
        e.keyFields.some((f) => f.toLowerCase().includes(q)),
    );
  }, [entityQuery]);

  return (
    <div className="space-y-6">
      {/* Sub-navigation Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('analytics')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'analytics'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Waste & Hotspot Analytics
          </button>
          <button
            type="button"
            onClick={() => setSubTab('schema')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'schema'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            15-Entity Database Schema
          </button>
          <button
            type="button"
            onClick={() => setSubTab('register')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'register'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            Progress Register & Audit
          </button>
          <button
            type="button"
            onClick={() => setSubTab('testing')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'testing'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Testing Records
          </button>
        </div>
      </div>

      {subTab === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Waste Stream Composition */}
          <div className="lg:col-span-6 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Waste Composition by Stream
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {state.reports.length} total reports
              </span>
            </div>

            <div className="space-y-3.5">
              {categoryStats.map((item) => (
                <div key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {item.category}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {item.count} reports · {item.massKg.toLocaleString()} kg
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-700 dark:bg-emerald-600 rounded-full"
                      style={{ width: `${item.pctWidth}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Suburb Hotspot Density Table */}
          <div className="lg:col-span-6 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Suburb Hotspot Summary
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Ranked by open incidents
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900">
                    <th className="py-2.5 px-4">Suburb / Ward</th>
                    <th className="py-2.5 px-4 text-right">Open</th>
                    <th className="py-2.5 px-4 text-right">Collected</th>
                    <th className="py-2.5 px-4 text-right">Total Mass</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {suburbHotspots.map((row) => (
                    <tr
                      key={`${row.suburb}-${row.ward}`}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {row.suburb}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">{row.ward}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                        {row.open}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {row.resolved}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {row.totalMassKg.toLocaleString()} kg
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'schema' && (
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                PixelDebris Relational Data Dictionary (15 Entities)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aligned with the proposed MySQL production schema and Flask/OR-Tools architecture.
              </p>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={entityQuery}
                onChange={(e) => setEntityQuery(e.target.value)}
                placeholder="Filter entities or fields..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900">
                  <th className="py-2.5 px-4">Entity</th>
                  <th className="py-2.5 px-4">Primary Key</th>
                  <th className="py-2.5 px-4">Key Attributes</th>
                  <th className="py-2.5 px-4">Purpose & Cardinality</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredEntities.map((ent) => (
                  <tr
                    key={ent.name}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 align-top"
                  >
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {ent.name}
                    </td>
                    <td className="py-3 px-4 font-mono text-teal-800 dark:text-emerald-400 whitespace-nowrap">
                      {ent.primaryKey}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {ent.keyFields.join(', ')}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 space-y-1">
                      <div>{ent.purpose}</div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                        {ent.relationships}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'register' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Project Progress Register
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Distinguishing Implemented, Defined, Proposed, and Pending capabilities
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900">
                    <th className="py-2.5 px-4">Module</th>
                    <th className="py-2.5 px-4">Capability</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Stack & Verification Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {state.progressRegister.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 align-top"
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {item.module}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {item.capability}
                      </td>
                      <td className="py-3 px-4">
                        <ProgressStatusTag status={item.status} />
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400 space-y-0.5">
                        <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                          {item.stackAlignment}
                        </div>
                        <div>{item.notes}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Audit Log Stream */}
          <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recent System Audit Logs
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {state.auditLogs.length} events recorded
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {state.auditLogs.slice(0, 12).map((log) => (
                <div
                  key={log.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono font-medium text-teal-800 dark:text-emerald-400 shrink-0">
                      {log.action}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {log.detail}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 shrink-0">
                    <span>{log.actor}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(log.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'testing' && (
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Verification & Testing Matrix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Accurate status separation between verified API integration tests and hardware/external integrations.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900">
                  <th className="py-2.5 px-4">ID</th>
                  <th className="py-2.5 px-4">Area</th>
                  <th className="py-2.5 px-4">Test Scope</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4">Evidence / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {TESTING_RECORDS.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {row.id}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {row.area}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{row.testCase}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border font-medium ${
                          row.status === 'Verified (API E2E)'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                            : row.status === 'Manual Device Test'
                              ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{row.evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
