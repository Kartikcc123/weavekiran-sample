import React from 'react';
import { Link } from 'react-router-dom';
import { BarChart2, ArrowRight, Settings, CheckCircle2, OctagonAlert, ShieldAlert } from 'lucide-react';
import { useSimulation, DEFAULT_DEFECT_LIMITS } from '../context/SimulationContext';

const ACCEPTANCE_OPTIONS = [1, 2, 3, 5, 10, 15, 20, 25, 30, 50];

export default function DefectClassesCard() {
  const {
    stats,
    groupedDefectCounts,
    defectLimits,
    updateDefectLimit,
    machineStoppedByLimit,
    autoStoppedReason
  } = useSimulation();

  const stainCount = groupedDefectCounts?.stain ?? 0;
  const holeCount = groupedDefectCounts?.hole ?? 0;
  const threadCount = groupedDefectCounts?.thread ?? 0;
  const normalCount = stats?.normalCount ?? 0;

  const classes = [
    {
      id: 'stain',
      name: 'Stain',
      count: stainCount,
      limit: defectLimits?.stain ?? DEFAULT_DEFECT_LIMITS.stain,
      isDefect: true,
      icon: Settings,
      iconBg: 'bg-[#FEE2E2]',
      iconColor: 'text-[#EF4444]',
      countColor: 'text-[#EF4444]'
    },
    {
      id: 'hole',
      name: 'Hole',
      count: holeCount,
      limit: defectLimits?.hole ?? DEFAULT_DEFECT_LIMITS.hole,
      isDefect: true,
      icon: Settings,
      iconBg: 'bg-[#DBEAFE]',
      iconColor: 'text-[#2563EB]',
      countColor: 'text-[#2563EB]'
    },
    {
      id: 'thread',
      name: 'Thread Error',
      count: threadCount,
      limit: defectLimits?.thread ?? DEFAULT_DEFECT_LIMITS.thread,
      isDefect: true,
      icon: Settings,
      iconBg: 'bg-[#F3E8FF]',
      iconColor: 'text-[#9333EA]',
      countColor: 'text-[#9333EA]'
    },
    {
      id: 'normal',
      name: 'Normal',
      count: normalCount,
      limit: null,
      isDefect: false,
      icon: CheckCircle2,
      iconBg: 'bg-[#DCFCE7]',
      iconColor: 'text-[#16A34A]',
      countColor: 'text-[#16A34A]'
    }
  ];

  return (
    <div
      className={`bg-white rounded-2xl p-4 border shadow-xs flex flex-col justify-between transition-colors ${
        machineStoppedByLimit ? 'border-red-400 ring-2 ring-red-100' : 'border-[#E5E7EB]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-[#F1F5F9]">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-[#FFF7ED] text-[#EA580C] flex items-center justify-center">
            <BarChart2 className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-bold text-[#0F172A] leading-tight">Defect Classes</span>
            <span className="text-[10px] font-medium text-[#64748B]">
              Set company defect acceptance limit (stops machine if exceeded)
            </span>
          </div>
        </div>

        <Link
          to="/history"
          className="flex items-center gap-1 text-xs font-bold text-[#EA580C] hover:text-[#C2410C] transition-colors shrink-0"
        >
          <span>View All</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Automatic Machine Stop Banner when any defect count > acceptance limit */}
      {machineStoppedByLimit && (
        <div className="mt-3 px-3 py-2 rounded-xl bg-red-600 text-white flex items-center gap-2 shadow-sm animate-pulse">
          <OctagonAlert className="w-4 h-4 shrink-0 stroke-[2.5]" />
          <div className="text-[11px] font-extrabold leading-snug">
            {autoStoppedReason || 'Machine stopped: Defect acceptance limit exceeded!'}
          </div>
        </div>
      )}

      {/* 4 Circular Badge Columns */}
      <div className="grid grid-cols-4 gap-2 pt-3">
        {classes.map((cls) => {
          const Icon = cls.icon;
          const isExceeded = cls.isDefect && cls.limit != null && cls.count > cls.limit;
          const isAtLimit = cls.isDefect && cls.limit != null && cls.count === cls.limit && cls.limit > 0;

          return (
            <div
              key={cls.id}
              className={`flex flex-col items-center text-center p-2 rounded-xl transition-all ${
                isExceeded
                  ? 'bg-red-50 border border-red-300 ring-1 ring-red-200'
                  : isAtLimit
                  ? 'bg-amber-50/70 border border-amber-300'
                  : 'hover:bg-gray-50/80 border border-transparent'
              }`}
            >
              {/* Circular Icon */}
              <div
                className={`w-9 h-9 rounded-full ${cls.iconBg} ${cls.iconColor} flex items-center justify-center shadow-xs mb-1.5`}
              >
                <Icon className="w-5 h-5 stroke-[2]" />
              </div>

              {/* Class Name */}
              <div className="text-[11px] font-bold text-[#334155] leading-tight truncate w-full">
                {cls.name}
              </div>

              {/* Count */}
              <div className={`text-lg font-black ${isExceeded ? 'text-red-600' : cls.countColor} leading-tight mt-0.5`}>
                {cls.count}
                {cls.isDefect && (
                  <span className="text-[10px] font-bold text-[#94A3B8] ml-0.5">
                    /{cls.limit}
                  </span>
                )}
              </div>

              {/* Sublabel / Status */}
              {isExceeded ? (
                <div className="text-[9px] font-black text-white bg-red-600 px-1.5 py-0.5 rounded-full uppercase tracking-wider mt-0.5 flex items-center gap-0.5">
                  <ShieldAlert className="w-2.5 h-2.5" />
                  <span>STOPPED</span>
                </div>
              ) : isAtLimit ? (
                <div className="text-[9px] font-extrabold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full uppercase tracking-wider mt-0.5">
                  AT LIMIT
                </div>
              ) : (
                <div className="text-[10px] font-medium text-[#94A3B8]">
                  Today
                </div>
              )}

              {/* Company Acceptance Limit Dropdown */}
              {cls.isDefect ? (
                <div className="w-full mt-2 pt-1.5 border-t border-slate-100">
                  <label
                    htmlFor={`accept-limit-${cls.id}`}
                    className="block text-[9px] font-bold text-[#64748B] uppercase tracking-wider mb-1"
                  >
                    Accept Limit
                  </label>
                  <select
                    id={`accept-limit-${cls.id}`}
                    value={cls.limit}
                    onChange={(e) => updateDefectLimit(cls.id, Number(e.target.value))}
                    title={`Select how many ${cls.name} defects are accepted before machine stops`}
                    className={`w-full text-[11px] font-extrabold rounded-lg px-1.5 py-1 border text-center cursor-pointer transition-colors focus:outline-none focus:ring-2 ${
                      isExceeded
                        ? 'bg-red-100 border-red-400 text-red-800 focus:ring-red-300'
                        : 'bg-slate-50 border-slate-200 text-[#0F172A] hover:border-[#EA580C] focus:ring-[#EA580C]/20 focus:border-[#EA580C]'
                    }`}
                  >
                    {ACCEPTANCE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        Max {opt}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="w-full mt-2 pt-1.5 border-t border-slate-100 flex flex-col items-center justify-center">
                  <span className="block text-[9px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                    Quality
                  </span>
                  <span className="w-full text-[10px] font-extrabold rounded-lg px-1.5 py-1 bg-emerald-50 border border-emerald-200 text-emerald-700 text-center">
                    Accepted
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
