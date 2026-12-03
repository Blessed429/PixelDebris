import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Truck,
  XCircle,
} from 'lucide-react';
import type {
  ProjectProgressStatus,
  ReportPriority,
  ReportSeverity,
  ReportStatus,
} from '../types/pixeldebris';

export function SeverityText({ severity }: { severity: ReportSeverity }) {
  const styles: Record<ReportSeverity, string> = {
    Critical: 'text-red-700 dark:text-red-400 font-semibold',
    High: 'text-amber-700 dark:text-amber-400 font-semibold',
    Medium: 'text-emerald-700 dark:text-emerald-400 font-medium',
    Low: 'text-slate-600 dark:text-slate-400 font-medium',
  };
  const Icon = severity === 'Critical' || severity === 'High' ? ShieldAlert : AlertTriangle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap ${styles[severity]}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      {severity}
    </span>
  );
}

export function PriorityText({ priority }: { priority: ReportPriority }) {
  const styles: Record<ReportPriority, string> = {
    Urgent: 'text-red-700 dark:text-red-400 font-semibold',
    High: 'text-amber-700 dark:text-amber-400 font-semibold',
    Medium: 'text-emerald-700 dark:text-emerald-400 font-medium',
    Low: 'text-slate-600 dark:text-slate-400 font-medium',
  };
  return <span className={`text-xs whitespace-nowrap ${styles[priority]}`}>{priority}</span>;
}

export function ReportStatusTag({ status }: { status: ReportStatus }) {
  const map: Record<ReportStatus, { cls: string; icon: typeof Clock }> = {
    Submitted: {
      cls: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      icon: Clock,
    },
    'Pending Review': {
      cls: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800',
      icon: Clock,
    },
    Verified: {
      cls: 'text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 border-teal-200 dark:border-teal-800',
      icon: CheckCircle2,
    },
    Assigned: {
      cls: 'text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800',
      icon: Truck,
    },
    'In Progress': {
      cls: 'text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/60 border-amber-300 dark:border-amber-700',
      icon: Truck,
    },
    Collected: {
      cls: 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800',
      icon: CheckCircle2,
    },
    Resolved: {
      cls: 'text-emerald-900 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/60 border-emerald-300 dark:border-emerald-700',
      icon: CheckCircle2,
    },
    Rejected: {
      cls: 'text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800',
      icon: XCircle,
    },
  };
  const { cls, icon: Icon } = map[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${cls}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      {status}
    </span>
  );
}

export function ProgressStatusTag({ status }: { status: ProjectProgressStatus }) {
  const clsMap: Record<ProjectProgressStatus, string> = {
    Implemented:
      'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800',
    Tested:
      'text-emerald-900 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/60 border-emerald-300 dark:border-emerald-700',
    'In Progress':
      'text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 border-teal-200 dark:border-teal-800',
    Defined:
      'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
    Proposed:
      'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800',
    Pending:
      'text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/60 border-amber-300 dark:border-amber-700',
    'Requires Verification':
      'text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${clsMap[status]}`}
    >
      {status}
    </span>
  );
}
