import { useState, useRef } from 'react';
import { X, Plus, Trash2, Eye, EyeOff, ChevronDown, ChevronRight, Scissors, FileSpreadsheet, Clock, Save, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import * as XLSX from 'xlsx';
import { formatTimeShort } from '@/lib/timeFormat';

interface TimelineInterval {
  id: string;
  startMin: number;
  endMin: number;
}

interface ImportSubChannel {
  id: string;
  name: string;
  intervals: TimelineInterval[];
  expanded: boolean;
  isCutoff?: boolean;
}

interface ImportHeadChannel {
  id: string;
  name: string;
  totalMinutes: number;
  subChannels: ImportSubChannel[];
  expanded: boolean;
}

interface ImportTimelineProps {
  onClose: () => void;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// Format duration in minutes to readable string
function formatDuration(mins: number): string {
  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

// Calculate duration between two minutes
function getDurationMinutes(startMin: number, endMin: number): number {
  return Math.max(0, endMin - startMin);
}

// Calculate actual active time for a sub-channel after cutoff slicing
interface CutoffInterval {
  startMins: number;
  endMins: number;
}

function calculateSlicedDuration(intervals: { startMin: number; endMin: number }[], cutoffs: CutoffInterval[]): number {
  let totalMins = 0;
  for (const interval of intervals) {
    const intStart = interval.startMin;
    const intEnd = interval.endMin;
    let segments: { start: number; end: number }[] = [{ start: intStart, end: intEnd }];
    
    for (const cutoff of cutoffs) {
      const newSegments: { start: number; end: number }[] = [];
      for (const seg of segments) {
        if (cutoff.endMins <= seg.start || cutoff.startMins >= seg.end) {
          newSegments.push(seg);
        } else {
          if (cutoff.startMins > seg.start) {
            newSegments.push({ start: seg.start, end: cutoff.startMins });
          }
          if (cutoff.endMins < seg.end) {
            newSegments.push({ start: cutoff.endMins, end: seg.end });
          }
        }
      }
      segments = newSegments;
    }
    for (const seg of segments) {
      totalMins += seg.end - seg.start;
    }
  }
  return totalMins;
}

// Get visual segments for sub-channel intervals after cutoff slicing
function getSlicedSegments(
  intervals: { id: string; startMin: number; endMin: number }[],
  cutoffs: CutoffInterval[],
  totalDurationMins: number
): { id: string; left: number; width: number; startMin: number; endMin: number }[] {
  const result: { id: string; left: number; width: number; startMin: number; endMin: number }[] = [];
  
  for (const interval of intervals) {
    const intStart = interval.startMin;
    const intEnd = interval.endMin;
    let segments: { start: number; end: number }[] = [{ start: intStart, end: intEnd }];
    
    for (const cutoff of cutoffs) {
      const newSegments: { start: number; end: number }[] = [];
      for (const seg of segments) {
        if (cutoff.endMins <= seg.start || cutoff.startMins >= seg.end) {
          newSegments.push(seg);
        } else {
          if (cutoff.startMins > seg.start) {
            newSegments.push({ start: seg.start, end: cutoff.startMins });
          }
          if (cutoff.endMins < seg.end) {
            newSegments.push({ start: cutoff.endMins, end: seg.end });
          }
        }
      }
      segments = newSegments;
    }
    
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const left = (seg.start / totalDurationMins) * 100;
      const width = ((seg.end - seg.start) / totalDurationMins) * 100;
      result.push({
        id: `${interval.id}-seg-${i}`,
        left,
        width,
        startMin: seg.start,
        endMin: seg.end
      });
    }
  }
  return result;
}

function TimelineVisualization({ headChannels, showCutoff }: { headChannels: ImportHeadChannel[]; showCutoff: boolean }) {
  if (headChannels.length === 0) {
    return (
      <div className="text-center text-muted-foreground py-4 text-xs">
        Tambahkan Head Channel untuk melihat visualisasi
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {headChannels.map((head) => {
        const totalDurationMins = head.totalMinutes;
        if (totalDurationMins === 0) return null;

        const cutoffSubs = head.subChannels.filter(s => s.isCutoff);
        const totalCutoffMins = cutoffSubs.reduce((acc, sub) => 
          acc + sub.intervals.reduce((a, int) => a + getDurationMinutes(int.startMin, int.endMin), 0), 0);
        const netOperationalMins = totalDurationMins - totalCutoffMins;

        // Generate time markers
        const timeMarkers: { mins: number; label: string }[] = [];
        const stepMinutes = totalDurationMins > 120 ? 30 : totalDurationMins > 60 ? 15 : totalDurationMins > 30 ? 10 : 5;
        for (let i = 0; i <= totalDurationMins; i += stepMinutes) {
          timeMarkers.push({ mins: i, label: i.toString() });
        }
        if (timeMarkers[timeMarkers.length - 1]?.mins !== totalDurationMins) {
          timeMarkers.push({ mins: totalDurationMins, label: totalDurationMins.toString() });
        }

        return (
          <div key={head.id} className="bg-gradient-to-b from-card to-card/80 rounded-xl p-2 shadow-lg border border-border/50 backdrop-blur-sm">
            {/* Compact Single-line Header */}
            <div className="flex items-center justify-between mb-0.5">
              <h3 className="text-xs font-semibold text-foreground tracking-tight">
                {head.name} <span className="text-muted-foreground font-normal">|</span> <span className="text-[10px] font-normal text-muted-foreground">{totalDurationMins}m total</span>
              </h3>
              {totalCutoffMins > 0 && (
                <div className="px-1.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/20">
                  <span className="text-[9px] font-medium text-rose-400">-{formatDuration(totalCutoffMins)}</span>
                </div>
              )}
            </div>

            {/* Timeline Container */}
            <TooltipProvider delayDuration={100}>
              <div className="relative">
                {/* Time markers */}
                <div className="flex items-end mb-0.5 ml-12 mr-8">
                  <div className="flex-1 relative h-4">
                    {timeMarkers.map((marker, idx) => {
                      const pct = (marker.mins / totalDurationMins) * 100;
                      const isFirst = idx === 0;
                      const isLast = idx === timeMarkers.length - 1;
                      return (
                        <div
                          key={idx}
                          className="absolute flex flex-col items-center"
                          style={{
                            left: `${pct}%`,
                            transform: isFirst ? 'translateX(0)' : isLast ? 'translateX(-100%)' : 'translateX(-50%)'
                          }}
                        >
                          <span className="text-[9px] font-medium text-muted-foreground tabular-nums">
                            {marker.label}
                          </span>
                          <div className="w-px h-1 bg-border/60 mt-0.5" />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Timeline Bars */}
                <div className="space-y-0.5">
                  {/* Head channel bar */}
                  <div className="flex items-center gap-1">
                    <div className="w-10 text-right pr-1 flex-shrink-0">
                      <span className="text-[8px] font-semibold text-muted-foreground uppercase tracking-wider">Total</span>
                    </div>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="flex-1 h-6 bg-gradient-to-r from-primary/20 to-primary/10 rounded relative overflow-hidden border border-primary/20 cursor-pointer">
                          <div className="absolute inset-0 bg-gradient-to-r from-primary/30 to-primary/20" />
                          {/* Cutoff overlays */}
                          {showCutoff && cutoffSubs.map(sub => sub.intervals.map(interval => {
                            const left = (interval.startMin / totalDurationMins) * 100;
                            const width = ((interval.endMin - interval.startMin) / totalDurationMins) * 100;
                            return (
                              <div
                                key={interval.id}
                                className="absolute top-0 h-full bg-rose-500/50 backdrop-blur-sm"
                                style={{
                                  left: `${Math.max(0, left)}%`,
                                  width: `${Math.max(width, 0.5)}%`,
                                  backgroundImage: 'repeating-linear-gradient(135deg, transparent, transparent 4px, rgba(255,255,255,0.1) 4px, rgba(255,255,255,0.1) 8px)'
                                }}
                              />
                            );
                          }))}
                        </div>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-[10px]">
                        <p className="font-medium">0m → {totalDurationMins}m</p>
                        <p className="text-muted-foreground">Net: {formatDuration(netOperationalMins)} ({netOperationalMins} menit)</p>
                      </TooltipContent>
                    </Tooltip>
                    <div className="w-8 text-right flex-shrink-0">
                      <span className="text-[9px] font-semibold text-foreground tabular-nums">{formatDuration(netOperationalMins)}</span>
                    </div>
                  </div>

                  {/* Sub channel bars */}
                  {head.subChannels.filter(s => !s.isCutoff).map(sub => {
                    const cutoffIntervals: CutoffInterval[] = cutoffSubs.flatMap(cs =>
                      cs.intervals.map(int => ({ startMins: int.startMin, endMins: int.endMin }))
                    );
                    const slicedActiveMins = calculateSlicedDuration(sub.intervals, cutoffIntervals);
                    const slicedSegments = getSlicedSegments(sub.intervals, cutoffIntervals, totalDurationMins);
                    const firstInt = sub.intervals[0];
                    const lastInt = sub.intervals[sub.intervals.length - 1];

                    return (
                      <div key={sub.id} className="flex items-center gap-1">
                        <div className="w-10 text-right pr-1 flex-shrink-0">
                          <span className="text-[8px] text-muted-foreground truncate block">{sub.name}</span>
                        </div>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div className="flex-1 h-5 relative cursor-pointer">
                              {slicedSegments.map(segment => (
                                <div
                                  key={segment.id}
                                  className="absolute top-0 bottom-0 bg-gradient-to-r from-emerald-500 to-emerald-400 rounded shadow-sm border border-emerald-500/30"
                                  style={{
                                    left: `${Math.max(0, segment.left)}%`,
                                    width: `${Math.max(segment.width, 0.5)}%`
                                  }}
                                />
                              ))}
                            </div>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="text-[10px]">
                            <p className="font-medium">{sub.name}</p>
                            <p>{firstInt?.startMin || 0}m → {lastInt?.endMin || 0}m</p>
                            <p className="text-muted-foreground">Aktif: {formatDuration(slicedActiveMins)} ({slicedActiveMins} menit)</p>
                          </TooltipContent>
                        </Tooltip>
                        <div className="w-8 text-right flex-shrink-0">
                          <span className="text-[8px] text-muted-foreground tabular-nums">{formatDuration(slicedActiveMins)}</span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Cutoff sub channels */}
                  {showCutoff && cutoffSubs.map(sub => {
                    const totalCutMins = sub.intervals.reduce((acc, int) => acc + getDurationMinutes(int.startMin, int.endMin), 0);
                    const firstCut = sub.intervals[0];
                    const lastCut = sub.intervals[sub.intervals.length - 1];

                    return (
                      <div key={sub.id} className="flex items-center gap-1">
                        <div className="w-10 text-right pr-1 flex items-center justify-end gap-0.5 flex-shrink-0">
                          <Scissors className="w-2 h-2 text-rose-400" />
                          <span className="text-[8px] text-rose-400 truncate">{sub.name}</span>
                        </div>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div className="flex-1 h-5 relative cursor-pointer">
                              {sub.intervals.map(interval => {
                                const left = (interval.startMin / totalDurationMins) * 100;
                                const width = ((interval.endMin - interval.startMin) / totalDurationMins) * 100;
                                return (
                                  <div
                                    key={interval.id}
                                    className="absolute top-0 bottom-0 bg-gradient-to-r from-rose-500 to-rose-400 rounded shadow-sm border border-rose-500/30"
                                    style={{
                                      left: `${Math.max(0, left)}%`,
                                      width: `${Math.max(width, 0.5)}%`,
                                      backgroundImage: 'repeating-linear-gradient(135deg, transparent, transparent 3px, rgba(255,255,255,0.2) 3px, rgba(255,255,255,0.2) 6px)'
                                    }}
                                  />
                                );
                              })}
                            </div>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="text-[10px]">
                            <p className="font-medium text-rose-400">{sub.name} (Cutoff)</p>
                            <p>{firstCut?.startMin || 0}m → {lastCut?.endMin || 0}m</p>
                            <p className="text-muted-foreground">Dipotong: {formatDuration(totalCutMins)} ({totalCutMins} menit)</p>
                          </TooltipContent>
                        </Tooltip>
                        <div className="w-8 text-right flex-shrink-0">
                          <span className="text-[8px] text-rose-400 tabular-nums">-{formatDuration(totalCutMins)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Compact Legend */}
                <div className="flex items-center gap-2 mt-1.5 pt-1 border-t border-border/20">
                  <div className="flex items-center gap-1">
                    <div className="w-1.5 h-1.5 rounded-sm bg-gradient-to-r from-primary/40 to-primary/30" />
                    <span className="text-[7px] text-muted-foreground">Total</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="w-1.5 h-1.5 rounded-sm bg-gradient-to-r from-emerald-500 to-emerald-400" />
                    <span className="text-[7px] text-muted-foreground">Active</span>
                  </div>
                  {showCutoff && (
                    <div className="flex items-center gap-1">
                      <div className="w-1.5 h-1.5 rounded-sm bg-gradient-to-r from-rose-500 to-rose-400" />
                      <span className="text-[7px] text-rose-400">Cutoff</span>
                    </div>
                  )}
                </div>
              </div>
            </TooltipProvider>
          </div>
        );
      })}
    </div>
  );
}

export function ImportTimeline({ onClose }: ImportTimelineProps) {
  const [headChannels, setHeadChannels] = useState<ImportHeadChannel[]>([]);
  const [showVisualization, setShowVisualization] = useState(false);
  const [showCutoffVisual, setShowCutoffVisual] = useState(false);
  const visualizationRef = useRef<HTMLDivElement>(null);

  // Export to Excel
  const exportToExcel = () => {
    if (headChannels.length === 0) return;
    const wb = XLSX.utils.book_new();

    // RAW DATA Sheet
    const rawRows: (string | number)[][] = [];
    rawRows.push(['TIMELINE RAW DATA', '', '', '', '', '', '']);
    rawRows.push(['Generated:', new Date().toLocaleString(), '', '', '', '', '']);
    rawRows.push(['', '', '', '', '', '', '']);

    headChannels.forEach((head, headIdx) => {
      rawRows.push([`HEAD ${headIdx + 1}: ${head.name}`, '', '', '', '', '', '']);
      rawRows.push(['Type', 'Name', 'Start (min)', 'End (min)', 'Duration (mins)', 'Duration', 'Status']);
      rawRows.push(['HEAD', head.name, 0, head.totalMinutes, head.totalMinutes, formatDuration(head.totalMinutes), 'Total Range']);

      head.subChannels.filter(s => !s.isCutoff).forEach(sub => {
        sub.intervals.forEach((interval, idx) => {
          const intDuration = interval.endMin - interval.startMin;
          rawRows.push(['SUB', `${sub.name} [Interval ${idx + 1}]`, interval.startMin, interval.endMin, intDuration, formatDuration(intDuration), 'Active']);
        });
      });

      head.subChannels.filter(s => s.isCutoff).forEach(sub => {
        sub.intervals.forEach((interval, idx) => {
          const cutDuration = interval.endMin - interval.startMin;
          rawRows.push(['CUTOFF', `${sub.name} [${idx + 1}]`, interval.startMin, interval.endMin, cutDuration, formatDuration(cutDuration), 'Non-Operational']);
        });
      });

      rawRows.push(['', '', '', '', '', '', '']);
    });

    const wsRaw = XLSX.utils.aoa_to_sheet(rawRows);
    wsRaw['!cols'] = [{ wch: 12 }, { wch: 35 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, wsRaw, 'Raw Data');

    const timestamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `timeline-data-${timestamp}.xlsx`);
    toast.success('Excel berhasil di-export!');
  };

  // Add new head channel
  const addHeadChannel = () => {
    const newHead: ImportHeadChannel = {
      id: generateId(),
      name: `Head ${headChannels.length + 1}`,
      totalMinutes: 60,
      subChannels: [],
      expanded: true,
    };
    setHeadChannels([...headChannels, newHead]);
  };

  // Delete head channel
  const deleteHeadChannel = (headId: string) => {
    setHeadChannels(headChannels.filter(h => h.id !== headId));
  };

  // Update head channel
  const updateHeadChannel = (headId: string, updates: Partial<ImportHeadChannel>) => {
    setHeadChannels(headChannels.map(h => h.id === headId ? { ...h, ...updates } : h));
  };

  // Toggle head channel expand
  const toggleHeadExpand = (headId: string) => {
    setHeadChannels(headChannels.map(h => h.id === headId ? { ...h, expanded: !h.expanded } : h));
  };

  // Add sub channel to head
  const addSubChannel = (headId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      const newSub: ImportSubChannel = {
        id: generateId(),
        name: `Sub ${h.subChannels.filter(s => !s.isCutoff).length + 1}`,
        intervals: [],
        expanded: true,
        isCutoff: false
      };
      return { ...h, subChannels: [...h.subChannels, newSub] };
    }));
  };

  // Add cutoff timer
  const addCutoffTimer = (headId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      const cutoffCount = h.subChannels.filter(s => s.isCutoff).length;
      const newCutoff: ImportSubChannel = {
        id: generateId(),
        name: `Cutoff ${cutoffCount + 1}`,
        intervals: [],
        expanded: true,
        isCutoff: true
      };
      return { ...h, subChannels: [...h.subChannels, newCutoff] };
    }));
  };

  // Delete sub channel
  const deleteSubChannel = (headId: string, subId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      return { ...h, subChannels: h.subChannels.filter(s => s.id !== subId) };
    }));
  };

  // Update sub channel
  const updateSubChannel = (headId: string, subId: string, updates: Partial<ImportSubChannel>) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      return {
        ...h,
        subChannels: h.subChannels.map(s => s.id === subId ? { ...s, ...updates } : s),
      };
    }));
  };

  // Toggle sub channel expand
  const toggleSubExpand = (headId: string, subId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      return {
        ...h,
        subChannels: h.subChannels.map(s => s.id === subId ? { ...s, expanded: !s.expanded } : s),
      };
    }));
  };

  // Add interval to sub channel
  const addInterval = (headId: string, subId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      return {
        ...h,
        subChannels: h.subChannels.map(s => {
          if (s.id !== subId) return s;
          const lastEnd = s.intervals.length > 0 ? s.intervals[s.intervals.length - 1].endMin : 0;
          const newEndMin = Math.min(lastEnd + 5, h.totalMinutes);
          const newInterval: TimelineInterval = {
            id: generateId(),
            startMin: lastEnd,
            endMin: newEndMin
          };
          return { ...s, intervals: [...s.intervals, newInterval] };
        }),
      };
    }));
  };

  // Delete interval
  const deleteInterval = (headId: string, subId: string, intervalId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      return {
        ...h,
        subChannels: h.subChannels.map(s => {
          if (s.id !== subId) return s;
          return { ...s, intervals: s.intervals.filter(i => i.id !== intervalId) };
        }),
      };
    }));
  };

  // Update interval
  const updateInterval = (headId: string, subId: string, intervalId: string, updates: Partial<TimelineInterval>) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      return {
        ...h,
        subChannels: h.subChannels.map(s => {
          if (s.id !== subId) return s;
          return {
            ...s,
            intervals: s.intervals.map(i => i.id === intervalId ? { ...i, ...updates } : i),
          };
        }),
      };
    }));
  };

  // Calculate head summary with cutoff
  const getHeadSummary = (head: ImportHeadChannel) => {
    const totalMins = head.totalMinutes;
    const cutoffMins = head.subChannels.filter(s => s.isCutoff).reduce((acc, s) => 
      acc + s.intervals.reduce((intAcc, int) => intAcc + getDurationMinutes(int.startMin, int.endMin), 0), 0);
    return { totalMins, cutoffMins, netMins: totalMins - cutoffMins };
  };

  // Save to compact JSON
  const saveToJson = () => {
    if (headChannels.length === 0) {
      toast.error('Tidak ada data untuk disimpan');
      return;
    }
    const data = headChannels.map(h => ({
      n: h.name,
      t: h.totalMinutes,
      s: h.subChannels.map(sc => ({
        n: sc.name,
        c: sc.isCutoff ? 1 : 0,
        i: sc.intervals.map(int => [int.startMin, int.endMin])
      }))
    }));
    const jsonStr = JSON.stringify(data);
    navigator.clipboard.writeText(jsonStr).then(() => {
      toast.success('Data disalin ke clipboard!');
    }).catch(() => {
      toast.error('Gagal menyalin ke clipboard');
    });
  };

  // Import from JSON
  const importFromJson = () => {
    const input = prompt('Paste JSON data yang sudah disimpan:');
    if (!input) return;
    try {
      const data = JSON.parse(input);
      if (!Array.isArray(data)) throw new Error('Format tidak valid');
      const imported: ImportHeadChannel[] = data.map((h: any) => ({
        id: generateId(),
        name: h.n || 'Head',
        totalMinutes: h.t || 60,
        expanded: true,
        subChannels: (h.s || []).map((sc: any) => ({
          id: generateId(),
          name: sc.n || 'Sub',
          isCutoff: sc.c === 1,
          expanded: true,
          intervals: (sc.i || []).map((int: any) => ({
            id: generateId(),
            startMin: int[0] || 0,
            endMin: int[1] || 5
          }))
        }))
      }));
      setHeadChannels(imported);
      toast.success(`Berhasil import ${imported.length} head channel!`);
    } catch (e) {
      toast.error('Format JSON tidak valid');
    }
  };

  const hasData = headChannels.length > 0;

  return (
    <div className="bg-secondary rounded-xl p-4 relative">
      {/* Close button */}
      <button
        onClick={onClose}
        className="absolute top-2 right-2 w-6 h-6 rounded-full bg-muted/80 hover:bg-destructive hover:text-white flex items-center justify-center transition-all"
        aria-label="Close"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <h3 className="text-sm font-semibold text-foreground mb-3">Timeline Builder (Menit)</h3>
      <p className="text-xs text-muted-foreground mb-4">
        Head Channel = total durasi (menit) · Sub Channel = aktivitas · Cutoff = waktu non-operasional
      </p>

      {/* Builder UI */}
      <div className="space-y-3">
        {/* Action Buttons Row */}
        <div className="flex items-center gap-2">
          <button
            onClick={addHeadChannel}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-medium hover:bg-primary/90 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Head Channel
          </button>

          <button
            onClick={saveToJson}
            disabled={!hasData}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-500 text-white rounded-lg text-xs font-medium hover:bg-sky-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            Save JSON
          </button>

          <button
            onClick={importFromJson}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 text-white rounded-lg text-xs font-medium hover:bg-amber-600 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </button>
        </div>

        {/* Head Channels List */}
        {headChannels.map((head) => {
          const summary = getHeadSummary(head);
          return (
            <div key={head.id} className="bg-muted/50 rounded-lg p-3 space-y-2">
              {/* Head Channel Header */}
              <div className="flex items-center gap-2">
                <button onClick={() => toggleHeadExpand(head.id)} className="text-muted-foreground hover:text-foreground">
                  {head.expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>

                <span className="text-xs text-primary font-medium">📌</span>

                <input
                  type="text"
                  value={head.name}
                  onChange={(e) => updateHeadChannel(head.id, { name: e.target.value })}
                  className="flex-1 bg-transparent text-sm font-medium text-foreground border-none focus:outline-none focus:ring-0"
                  placeholder="Head Channel Name"
                />

                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    value={head.totalMinutes}
                    onChange={(e) => updateHeadChannel(head.id, { totalMinutes: Math.max(1, parseInt(e.target.value) || 1) })}
                    className="w-16 bg-muted rounded px-2 py-1 text-xs text-center focus:outline-none focus:ring-1 focus:ring-primary/50"
                    min="1"
                  />
                  <span className="text-xs text-muted-foreground">menit</span>
                </div>

                {/* Duration with cutoff info */}
                <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <span className="font-medium text-foreground">{formatDuration(summary.netMins)}</span>
                  {summary.cutoffMins > 0 && (
                    <span className="text-rose-300 bg-rose-500/20 px-1.5 py-0.5 rounded">(-{formatDuration(summary.cutoffMins)})</span>
                  )}
                </div>

                <button
                  onClick={() => deleteHeadChannel(head.id)}
                  className="w-6 h-6 rounded-full hover:bg-destructive/20 hover:text-destructive flex items-center justify-center transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Head Channel Content */}
              {head.expanded && (
                <div className="pl-6 space-y-2">
                  {/* Action Buttons - Apple style */}
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => addSubChannel(head.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-all
                        bg-gradient-to-r from-emerald-500 to-teal-500 text-white
                        shadow-lg shadow-emerald-500/25 hover:shadow-emerald-500/40
                        hover:scale-105 active:scale-95
                        border border-emerald-400/30"
                    >
                      <Plus className="w-3 h-3" />
                      Add Sub Channel
                    </button>

                    <button
                      onClick={() => addCutoffTimer(head.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-all
                        bg-gradient-to-r from-rose-500 to-pink-500 text-white
                        shadow-lg shadow-rose-500/25 hover:shadow-rose-500/40
                        hover:scale-105 active:scale-95
                        border border-rose-400/30"
                    >
                      <Scissors className="w-3 h-3" />
                      Add Cutoff Timer
                    </button>
                  </div>

                  {/* Sub Channels (Regular) */}
                  {head.subChannels.filter(s => !s.isCutoff).map((sub) => (
                    <div key={sub.id} className="bg-background/50 rounded-lg p-2 space-y-2">
                      <div className="flex items-center gap-2">
                        <button onClick={() => toggleSubExpand(head.id, sub.id)} className="text-muted-foreground hover:text-foreground">
                          {sub.expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </button>

                        <span className="text-[10px] text-muted-foreground">└</span>

                        <input
                          type="text"
                          value={sub.name}
                          onChange={(e) => updateSubChannel(head.id, sub.id, { name: e.target.value })}
                          className="flex-1 bg-transparent text-xs text-foreground border-none focus:outline-none focus:ring-0"
                          placeholder="Sub Channel Name"
                        />

                        <span className="text-[10px] text-muted-foreground">{sub.intervals.length} interval</span>

                        <button
                          onClick={() => deleteSubChannel(head.id, sub.id)}
                          className="w-5 h-5 rounded-full hover:bg-destructive/20 hover:text-destructive flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {sub.expanded && (
                        <div className="pl-5 space-y-1">
                          <button
                            onClick={() => addInterval(head.id, sub.id)}
                            className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted/50 rounded transition-colors"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            Add Timeline (Start → Pause)
                          </button>

                          {sub.intervals.map((interval, idx) => (
                            <div key={interval.id} className="flex items-center gap-2 text-[10px]">
                              <span className="text-muted-foreground w-4">{idx + 1}.</span>

                              <div className="flex items-center gap-1">
                                <span className="text-green-500">▶</span>
                                <input
                                  type="number"
                                  value={interval.startMin}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, {
                                    startMin: Math.max(0, Math.min(parseInt(e.target.value) || 0, interval.endMin - 1))
                                  })}
                                  className="w-12 bg-muted rounded px-1.5 py-0.5 text-center focus:outline-none focus:ring-1 focus:ring-primary/50"
                                  min="0"
                                  max={head.totalMinutes}
                                />
                                <span className="text-muted-foreground">m</span>
                              </div>

                              <span className="text-muted-foreground">→</span>

                              <div className="flex items-center gap-1">
                                <span className="text-orange-500">⏸</span>
                                <input
                                  type="number"
                                  value={interval.endMin}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, {
                                    endMin: Math.max(interval.startMin + 1, Math.min(parseInt(e.target.value) || 1, head.totalMinutes))
                                  })}
                                  className="w-12 bg-muted rounded px-1.5 py-0.5 text-center focus:outline-none focus:ring-1 focus:ring-primary/50"
                                  min="1"
                                  max={head.totalMinutes}
                                />
                                <span className="text-muted-foreground">m</span>
                              </div>

                              <span className="text-muted-foreground">({interval.endMin - interval.startMin}m aktif)</span>

                              <button
                                onClick={() => deleteInterval(head.id, sub.id, interval.id)}
                                className="w-4 h-4 rounded-full hover:bg-destructive/20 hover:text-destructive flex items-center justify-center transition-colors ml-auto"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}

                          {sub.intervals.length === 0 && (
                            <div className="text-[10px] text-muted-foreground italic pl-4">
                              Belum ada timeline. Klik "Add Timeline" untuk menambahkan.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Cutoff Timers */}
                  {head.subChannels.filter(s => s.isCutoff).map((sub) => (
                    <div key={sub.id} className="bg-rose-500/10 border border-rose-500/20 rounded-lg p-2 space-y-2">
                      <div className="flex items-center gap-2">
                        <button onClick={() => toggleSubExpand(head.id, sub.id)} className="text-rose-400 hover:text-rose-300">
                          {sub.expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </button>

                        <Scissors className="w-3 h-3 text-rose-400" />

                        <input
                          type="text"
                          value={sub.name}
                          onChange={(e) => updateSubChannel(head.id, sub.id, { name: e.target.value })}
                          className="flex-1 bg-transparent text-xs text-rose-300 border-none focus:outline-none focus:ring-0"
                          placeholder="Cutoff Timer Name"
                        />

                        <span className="text-[10px] text-rose-400">{sub.intervals.length} cutoff</span>

                        <button
                          onClick={() => deleteSubChannel(head.id, sub.id)}
                          className="w-5 h-5 rounded-full hover:bg-rose-500/20 text-rose-400 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {sub.expanded && (
                        <div className="pl-5 space-y-1">
                          <button
                            onClick={() => addInterval(head.id, sub.id)}
                            className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-rose-400 hover:text-rose-300 hover:bg-rose-500/20 rounded transition-colors"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            Add Cutoff Period
                          </button>

                          {sub.intervals.map((interval, idx) => (
                            <div key={interval.id} className="flex items-center gap-2 text-[10px]">
                              <span className="text-rose-400 w-4">{idx + 1}.</span>

                              <div className="flex items-center gap-1">
                                <span className="text-rose-400">✂</span>
                                <input
                                  type="number"
                                  value={interval.startMin}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, {
                                    startMin: Math.max(0, Math.min(parseInt(e.target.value) || 0, interval.endMin - 1))
                                  })}
                                  className="w-12 bg-rose-500/20 rounded px-1.5 py-0.5 text-center text-rose-300 focus:outline-none focus:ring-1 focus:ring-rose-400/50"
                                  min="0"
                                  max={head.totalMinutes}
                                />
                                <span className="text-rose-400">m</span>
                              </div>

                              <span className="text-rose-400">→</span>

                              <div className="flex items-center gap-1">
                                <span className="text-rose-400">✂</span>
                                <input
                                  type="number"
                                  value={interval.endMin}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, {
                                    endMin: Math.max(interval.startMin + 1, Math.min(parseInt(e.target.value) || 1, head.totalMinutes))
                                  })}
                                  className="w-12 bg-rose-500/20 rounded px-1.5 py-0.5 text-center text-rose-300 focus:outline-none focus:ring-1 focus:ring-rose-400/50"
                                  min="1"
                                  max={head.totalMinutes}
                                />
                                <span className="text-rose-400">m</span>
                              </div>

                              <span className="text-rose-300">(-{interval.endMin - interval.startMin}m)</span>

                              <button
                                onClick={() => deleteInterval(head.id, sub.id, interval.id)}
                                className="w-4 h-4 rounded-full hover:bg-rose-500/30 text-rose-400 flex items-center justify-center transition-colors ml-auto"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}

                          {sub.intervals.length === 0 && (
                            <div className="text-[10px] text-rose-400/70 italic pl-4">
                              Belum ada cutoff period.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}

                  {head.subChannels.length === 0 && (
                    <div className="text-xs text-muted-foreground italic pl-2">
                      Belum ada sub channel atau cutoff timer
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Empty state */}
        {!hasData && (
          <div className="text-center text-muted-foreground py-4 text-sm">
            Klik "Add Head Channel" untuk mulai membuat timeline
          </div>
        )}
      </div>

      {/* Bottom Actions */}
      {hasData && (
        <div className="mt-4 pt-3 border-t border-border flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setShowVisualization(!showVisualization)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-accent text-accent-foreground rounded-lg text-xs font-medium hover:bg-accent/80 transition-colors"
          >
            {showVisualization ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showVisualization ? 'Sembunyikan' : 'Tampilkan'} Visualisasi
          </button>

          {showVisualization && (
            <button
              onClick={() => setShowCutoffVisual(!showCutoffVisual)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                showCutoffVisual
                  ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              {showCutoffVisual ? 'Hide' : 'Show'} Cutoff
            </button>
          )}

          <button
            onClick={exportToExcel}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700 transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
        </div>
      )}

      {/* Visualization */}
      {showVisualization && hasData && (
        <div className="mt-4 pt-4 border-t border-border" ref={visualizationRef}>
          <h4 className="text-xs font-medium text-muted-foreground mb-3 uppercase tracking-wider flex items-center gap-2">
            <Clock className="w-3.5 h-3.5" />
            Timeline Visualization
          </h4>
          <div className="bg-background rounded-lg p-3">
            <TimelineVisualization headChannels={headChannels} showCutoff={showCutoffVisual} />
          </div>
        </div>
      )}
    </div>
  );
}
