import { useState, useRef } from 'react';
import { X, Plus, Trash2, Eye, EyeOff, ChevronDown, ChevronRight, Download, Scissors, FileSpreadsheet } from 'lucide-react';
import html2canvas from 'html2canvas';
import * as XLSX from 'xlsx';

interface TimelineInterval {
  id: string;
  startTime: string; // Format: "HH:MM"
  endTime: string;   // Format: "HH:MM"
}

interface ImportSubChannel {
  id: string;
  name: string;
  intervals: TimelineInterval[];
  expanded: boolean;
  isCutoff?: boolean; // Cutoff timer flag - non-operational time
}

interface ImportHeadChannel {
  id: string;
  name: string;
  startTime: string; // e.g. "07:00"
  endTime: string;   // e.g. "14:00"
  subChannels: ImportSubChannel[];
  expanded: boolean;
}

interface ImportTimelineOClockProps {
  onClose: () => void;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// Convert "HH:MM" to minutes from midnight
function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

// Convert minutes to "HH:MM" format
function minutesToTime(mins: number): string {
  const hours = Math.floor(mins / 60) % 24;
  const minutes = mins % 60;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

// Calculate duration between two times in minutes
function getDurationMinutes(startTime: string, endTime: string): number {
  return Math.max(0, timeToMinutes(endTime) - timeToMinutes(startTime));
}

// Format duration in minutes to readable string
function formatDuration(mins: number): string {
  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

// Calculate actual active time for a sub-channel after cutoff slicing
interface CutoffInterval {
  startMins: number;
  endMins: number;
}

function calculateSlicedDuration(
  intervals: { startTime: string; endTime: string }[],
  cutoffs: CutoffInterval[]
): number {
  let totalMins = 0;

  for (const interval of intervals) {
    const intStart = timeToMinutes(interval.startTime);
    const intEnd = timeToMinutes(interval.endTime);

    // Create segments that are NOT cut by cutoffs
    let segments: { start: number; end: number }[] = [{ start: intStart, end: intEnd }];

    for (const cutoff of cutoffs) {
      const newSegments: { start: number; end: number }[] = [];
      for (const seg of segments) {
        // If cutoff doesn't overlap, keep segment as-is
        if (cutoff.endMins <= seg.start || cutoff.startMins >= seg.end) {
          newSegments.push(seg);
        } else {
          // Cutoff overlaps - split segment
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

    // Sum remaining segments
    for (const seg of segments) {
      totalMins += seg.end - seg.start;
    }
  }

  return totalMins;
}

// Get visual segments for sub-channel intervals after cutoff slicing
function getSlicedSegments(
  intervals: { id: string; startTime: string; endTime: string }[],
  cutoffs: CutoffInterval[],
  headStartMins: number,
  totalDurationMins: number
): { id: string; left: number; width: number; startTime: string; endTime: string }[] {
  const result: { id: string; left: number; width: number; startTime: string; endTime: string }[] = [];

  for (const interval of intervals) {
    const intStart = timeToMinutes(interval.startTime);
    const intEnd = timeToMinutes(interval.endTime);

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
      const left = ((seg.start - headStartMins) / totalDurationMins) * 100;
      const width = ((seg.end - seg.start) / totalDurationMins) * 100;
      result.push({
        id: `${interval.id}-seg-${i}`,
        left,
        width,
        startTime: minutesToTime(seg.start),
        endTime: minutesToTime(seg.end),
      });
    }
  }

  return result;
}

interface TimelineVisualizationProps {
  headChannels: ImportHeadChannel[];
  showCutoff: boolean;
}

function TimelineVisualization({ headChannels, showCutoff }: TimelineVisualizationProps) {
  if (headChannels.length === 0) {
    return (
      <div className="text-center text-muted-foreground py-6 text-sm">
        Tambahkan Head Channel untuk melihat visualisasi
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {headChannels.map((head) => {
        const headStartMins = timeToMinutes(head.startTime);
        const headEndMins = timeToMinutes(head.endTime);
        const totalDurationMins = headEndMins - headStartMins;

        if (totalDurationMins <= 0) return null;

        // Calculate total cutoff time from cutoff sub-channels
        const cutoffSubs = head.subChannels.filter(s => s.isCutoff);
        const totalCutoffMins = cutoffSubs.reduce((acc, sub) => {
          return acc + sub.intervals.reduce((intAcc, int) => {
            return intAcc + getDurationMinutes(int.startTime, int.endTime);
          }, 0);
        }, 0);

        // Net operational duration
        const netOperationalMins = totalDurationMins - totalCutoffMins;

        // Generate time markers - adaptive interval based on duration
        const timeMarkers: { mins: number; label: string }[] = [];
        // Use larger intervals for longer durations to prevent overlapping
        const markerInterval = totalDurationMins > 300 ? 60 : totalDurationMins > 180 ? 45 : 30;
        const maxMarkers = 8; // Limit markers to prevent overlap
        const actualInterval = Math.max(markerInterval, Math.ceil(totalDurationMins / maxMarkers));
        
        for (let i = 0; i <= totalDurationMins; i += actualInterval) {
          const hours = Math.floor(i / 60);
          const mins = i % 60;
          const label = hours > 0 ? `${hours}h${mins > 0 ? mins + 'm' : ''}` : `${i}m`;
          timeMarkers.push({ mins: i, label });
        }
        // Add final marker if not close to last one
        const lastMarker = timeMarkers[timeMarkers.length - 1];
        if (lastMarker && totalDurationMins - lastMarker.mins > actualInterval / 2) {
          const hours = Math.floor(totalDurationMins / 60);
          const mins = totalDurationMins % 60;
          const label = hours > 0 ? `${hours}h${mins > 0 ? mins + 'm' : ''}` : `${totalDurationMins}m`;
          timeMarkers.push({ mins: totalDurationMins, label });
        }

        return (
          <div key={head.id} className="bg-card border border-border rounded-xl p-6 mb-6">
            {/* Header */}
            <div className="text-base font-semibold text-foreground mb-4 flex items-center gap-4 flex-wrap">
              <span className="text-primary flex items-center gap-2">
                <span className="text-lg">📌</span>
                {head.name}
              </span>
              <span className="text-muted-foreground text-sm">
                ({head.startTime} → {head.endTime})
              </span>
              <span className="text-green-400 text-sm font-medium bg-green-500/10 px-3 py-1 rounded-full">
                Net: {formatDuration(netOperationalMins)}
              </span>
              {totalCutoffMins > 0 && (
                <span className="text-rose-300 text-sm font-medium bg-rose-500/20 px-3 py-1 rounded-full">
                  Cutoff: -{formatDuration(totalCutoffMins)}
                </span>
              )}
            </div>

            <div className="relative">
              {/* Time markers row */}
              <div className="flex items-center gap-4 mb-3">
                <div className="w-36 flex-shrink-0" />
                <div className="flex-1 relative h-6">
                  {timeMarkers.map((marker, idx) => {
                    const pct = Math.min(100, Math.max(0, (marker.mins / totalDurationMins) * 100));
                    
                    // Position adjustment to prevent edge overflow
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
                        <div className="w-px h-2 bg-muted-foreground/30" />
                        <span className="text-xs text-muted-foreground font-medium mt-0.5 whitespace-nowrap">
                          {marker.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="w-24 flex-shrink-0" />
              </div>

              <div className="space-y-3">
                {/* Head channel bar */}
                <div className="flex items-center gap-4">
                  <div className="w-36 text-sm font-medium text-foreground flex-shrink-0">
                    {head.startTime} → {head.endTime}
                  </div>
                  <div className="flex-1 h-7 bg-primary/20 rounded-lg relative overflow-hidden">
                    <div className="absolute top-0 left-0 h-full w-full bg-primary/40 rounded-lg" />
                    
                    {/* Overlay cutoff sections on head bar - only show if showCutoff is true */}
                    {showCutoff && cutoffSubs.map(sub =>
                      sub.intervals.map(interval => {
                        const intStart = timeToMinutes(interval.startTime);
                        const intEnd = timeToMinutes(interval.endTime);
                        const left = ((intStart - headStartMins) / totalDurationMins) * 100;
                        const width = ((intEnd - intStart) / totalDurationMins) * 100;
                        return (
                          <div
                            key={interval.id}
                            className="absolute top-0 h-full bg-rose-500/60 rounded"
                            style={{
                              left: `${Math.max(0, left)}%`,
                              width: `${Math.max(width, 0.5)}%`,
                              backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 3px, rgba(255,255,255,0.2) 3px, rgba(255,255,255,0.2) 6px)'
                            }}
                            title={`Cutoff: ${interval.startTime} → ${interval.endTime}`}
                          />
                        );
                      })
                    )}
                  </div>
                  <div className="w-24 text-sm text-foreground font-semibold text-right flex-shrink-0">
                    {formatDuration(netOperationalMins)}
                  </div>
                </div>

                {/* Sub channel bars (excluding cutoff) - with cutoff slicing */}
                {head.subChannels.filter(s => !s.isCutoff).map((sub) => {
                  // Get all cutoff intervals for this head
                  const cutoffIntervals: CutoffInterval[] = cutoffSubs.flatMap(cs =>
                    cs.intervals.map(int => ({
                      startMins: timeToMinutes(int.startTime),
                      endMins: timeToMinutes(int.endTime),
                    }))
                  );

                  // Calculate sliced active time
                  const slicedActiveMins = calculateSlicedDuration(sub.intervals, cutoffIntervals);

                  // Get visual segments after slicing
                  const slicedSegments = getSlicedSegments(
                    sub.intervals,
                    cutoffIntervals,
                    headStartMins,
                    totalDurationMins
                  );

                  return (
                    <div key={sub.id} className="flex items-center gap-4">
                      <div className="w-36 text-sm text-muted-foreground flex-shrink-0 pl-5">
                        └ {sub.name}
                      </div>
                      <div className="flex-1 h-6 bg-secondary/50 rounded-lg relative overflow-hidden">
                        {/* Sliced interval bars */}
                        {slicedSegments.map((segment) => (
                          <div
                            key={segment.id}
                            className="absolute top-0 h-full bg-green-500/80 rounded"
                            style={{ left: `${Math.max(0, segment.left)}%`, width: `${Math.max(segment.width, 0.5)}%` }}
                            title={`${segment.startTime} → ${segment.endTime}`}
                          />
                        ))}

                        {/* Cutoff overlay on sub-channel (striped pattern to show cut areas) */}
                        {showCutoff && cutoffIntervals.map((cutoff, idx) => {
                          const left = ((cutoff.startMins - headStartMins) / totalDurationMins) * 100;
                          const width = ((cutoff.endMins - cutoff.startMins) / totalDurationMins) * 100;
                          return (
                            <div
                              key={`cutoff-overlay-${idx}`}
                              className="absolute top-0 h-full bg-rose-500/40 rounded"
                              style={{
                                left: `${Math.max(0, left)}%`,
                                width: `${Math.max(width, 0.5)}%`,
                                backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 3px, rgba(255,100,100,0.4) 3px, rgba(255,100,100,0.4) 6px)'
                              }}
                            />
                          );
                        })}

                        {/* Start/end markers for original intervals */}
                        {sub.intervals.map((interval) => {
                          const intStart = timeToMinutes(interval.startTime);
                          const intEnd = timeToMinutes(interval.endTime);
                          return (
                            <div key={`markers-${interval.id}`}>
                              <div
                                className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-background bg-green-400 shadow-sm"
                                style={{ left: `${((intStart - headStartMins) / totalDurationMins) * 100}%` }}
                                title={`▶ Start @${interval.startTime}`}
                              />
                              <div
                                className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-background bg-orange-400 shadow-sm"
                                style={{ left: `${((intEnd - headStartMins) / totalDurationMins) * 100}%` }}
                                title={`⏸ Pause @${interval.endTime}`}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <div className="w-24 text-sm text-muted-foreground text-right flex-shrink-0">
                        {formatDuration(slicedActiveMins)}
                      </div>
                    </div>
                  );
                })}

                {/* Cutoff sub channels - only show if showCutoff is true */}
                {showCutoff && cutoffSubs.map((sub) => {
                  const totalCutMins = sub.intervals.reduce((acc, int) => {
                    return acc + getDurationMinutes(int.startTime, int.endTime);
                  }, 0);

                  return (
                    <div key={sub.id} className="flex items-center gap-4">
                      <div className="w-36 text-sm text-rose-300 font-medium flex-shrink-0 pl-5 flex items-center gap-2">
                        <Scissors className="w-4 h-4 text-rose-400" />
                        {sub.name}
                      </div>
                      <div className="flex-1 h-6 bg-rose-500/20 rounded-lg relative overflow-hidden">
                        {/* Cutoff interval bars */}
                        {sub.intervals.map((interval) => {
                          const intStart = timeToMinutes(interval.startTime);
                          const intEnd = timeToMinutes(interval.endTime);
                          const left = ((intStart - headStartMins) / totalDurationMins) * 100;
                          const width = ((intEnd - intStart) / totalDurationMins) * 100;
                          return (
                            <div
                              key={interval.id}
                              className="absolute top-0 h-full bg-rose-500/80 rounded"
                              style={{
                                left: `${Math.max(0, left)}%`,
                                width: `${Math.max(width, 0.5)}%`,
                                backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 3px, rgba(255,255,255,0.3) 3px, rgba(255,255,255,0.3) 6px)'
                              }}
                              title={`Cutoff: ${interval.startTime} → ${interval.endTime}`}
                            />
                          );
                        })}
                      </div>
                      <div className="w-24 text-sm text-rose-300 font-semibold text-right flex-shrink-0">
                        -{formatDuration(totalCutMins)}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex items-center gap-6 mt-5 pt-4 border-t border-border/50 text-sm text-muted-foreground flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 bg-primary/40 rounded" />
                  <span>Head Channel</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 bg-green-500/80 rounded" />
                  <span>Active</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-green-400 rounded-full border-2 border-background" />
                  <span>Start</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-orange-400 rounded-full border-2 border-background" />
                  <span>Pause</span>
                </div>
                {showCutoff && (
                  <div className="flex items-center gap-2">
                    <div
                      className="w-4 h-4 bg-rose-500/80 rounded"
                      style={{
                        backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 2px, rgba(255,255,255,0.3) 2px, rgba(255,255,255,0.3) 4px)'
                      }}
                    />
                    <span className="text-rose-300">Cutoff</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ImportTimelineOClock({ onClose }: ImportTimelineOClockProps) {
  const [headChannels, setHeadChannels] = useState<ImportHeadChannel[]>([]);
  const [showVisualization, setShowVisualization] = useState(false);
  const [showCutoffVisual, setShowCutoffVisual] = useState(false); // Default: hide cutoff visual
  const [isExporting, setIsExporting] = useState(false);
  const visualizationRef = useRef<HTMLDivElement>(null);

  // Export visualization as PNG - Auto-fit content
  const exportToPng = async () => {
    if (!visualizationRef.current) return;

    setIsExporting(true);
    try {
      // Get actual content dimensions
      const element = visualizationRef.current;
      const rect = element.getBoundingClientRect();
      
      // Add padding for better appearance
      const padding = 40;
      const contentWidth = Math.max(rect.width + padding * 2, 1200);
      const contentHeight = Math.max(rect.height + padding * 2, 400);

      const canvas = await html2canvas(element, {
        scale: 2, // Higher resolution
        backgroundColor: '#1a1a2e',
        width: contentWidth,
        height: contentHeight,
        scrollX: 0,
        scrollY: 0,
        useCORS: true,
        allowTaint: true,
        logging: false,
      });

      const link = document.createElement('a');
      link.download = `timeline-oclock-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (error) {
      console.error('Export failed:', error);
    } finally {
      setIsExporting(false);
    }
  };

  // Export to Excel with Raw and Cutoff-applied data - Professional format
  const exportToExcel = () => {
    if (headChannels.length === 0) return;

    const wb = XLSX.utils.book_new();

    // ===== SHEET 1: RAW DATA (tanpa cutoff) =====
    const rawRows: (string | number)[][] = [];
    
    // Title row
    rawRows.push(['TIMELINE RAW DATA', '', '', '', '', '', '']);
    rawRows.push(['Generated:', new Date().toLocaleString(), '', '', '', '', '']);
    rawRows.push(['', '', '', '', '', '', '']); // Empty row
    
    headChannels.forEach((head, headIdx) => {
      const headStartMins = timeToMinutes(head.startTime);
      const headEndMins = timeToMinutes(head.endTime);
      const headDurationMins = headEndMins - headStartMins;

      // Head section header
      rawRows.push([`HEAD ${headIdx + 1}: ${head.name}`, '', '', '', '', '', '']);
      rawRows.push(['Type', 'Name', 'Start Time', 'End Time', 'Duration (mins)', 'Duration', 'Status']);
      
      // Head row
      rawRows.push(['HEAD', head.name, head.startTime, head.endTime, headDurationMins, formatDuration(headDurationMins), 'Total Range']);

      // Sub channels
      head.subChannels.filter(s => !s.isCutoff).forEach((sub) => {
        sub.intervals.forEach((interval, idx) => {
          const intDuration = getDurationMinutes(interval.startTime, interval.endTime);
          rawRows.push([
            'SUB',
            `${sub.name} [Interval ${idx + 1}]`,
            interval.startTime,
            interval.endTime,
            intDuration,
            formatDuration(intDuration),
            'Active'
          ]);
        });
      });

      // Cutoff entries
      head.subChannels.filter(s => s.isCutoff).forEach((sub) => {
        sub.intervals.forEach((interval, idx) => {
          const cutDuration = getDurationMinutes(interval.startTime, interval.endTime);
          rawRows.push([
            'CUTOFF',
            `${sub.name} [${idx + 1}]`,
            interval.startTime,
            interval.endTime,
            cutDuration,
            formatDuration(cutDuration),
            'Non-Operational'
          ]);
        });
      });

      // Summary for this head
      const totalSubMins = head.subChannels.filter(s => !s.isCutoff)
        .reduce((acc, sub) => acc + sub.intervals.reduce((a, i) => a + getDurationMinutes(i.startTime, i.endTime), 0), 0);
      const totalCutoffMins = head.subChannels.filter(s => s.isCutoff)
        .reduce((acc, sub) => acc + sub.intervals.reduce((a, i) => a + getDurationMinutes(i.startTime, i.endTime), 0), 0);
      
      rawRows.push(['', '', '', '', '', '', '']);
      rawRows.push(['', 'SUMMARY', '', '', '', '', '']);
      rawRows.push(['', 'Total Head Duration:', '', '', headDurationMins, formatDuration(headDurationMins), '']);
      rawRows.push(['', 'Total Sub Active:', '', '', totalSubMins, formatDuration(totalSubMins), '']);
      rawRows.push(['', 'Total Cutoff:', '', '', totalCutoffMins, formatDuration(totalCutoffMins), '']);
      rawRows.push(['', '', '', '', '', '', '']);
      rawRows.push(['', '', '', '', '', '', '']); // Separator
    });

    const wsRaw = XLSX.utils.aoa_to_sheet(rawRows);
    wsRaw['!cols'] = [
      { wch: 12 }, { wch: 35 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 16 }
    ];
    // Merge title cells
    wsRaw['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }];
    XLSX.utils.book_append_sheet(wb, wsRaw, 'Raw Data');

    // ===== SHEET 2: WITH CUTOFF (sudah di-slice) =====
    const cutoffRows: (string | number)[][] = [];
    
    // Title row
    cutoffRows.push(['TIMELINE WITH CUTOFF APPLIED', '', '', '', '', '', '', '', '']);
    cutoffRows.push(['Generated:', new Date().toLocaleString(), '', '', '', '', '', '', '']);
    cutoffRows.push(['', '', '', '', '', '', '', '', '']); // Empty row

    headChannels.forEach((head, headIdx) => {
      const headStartMins = timeToMinutes(head.startTime);
      const headEndMins = timeToMinutes(head.endTime);
      const headDurationMins = headEndMins - headStartMins;

      const cutoffSubs = head.subChannels.filter(s => s.isCutoff);
      const cutoffIntervals: CutoffInterval[] = cutoffSubs.flatMap(cs =>
        cs.intervals.map(int => ({
          startMins: timeToMinutes(int.startTime),
          endMins: timeToMinutes(int.endTime),
        }))
      );
      const totalCutoffMins = cutoffIntervals.reduce((acc, c) => acc + (c.endMins - c.startMins), 0);

      // Head section header
      cutoffRows.push([`HEAD ${headIdx + 1}: ${head.name}`, '', '', '', '', '', '', '', '']);
      cutoffRows.push(['Type', 'Name', 'Start', 'End', 'Raw (mins)', 'Cutoff (mins)', 'Net (mins)', 'Net Duration', 'Status']);

      // Head row
      cutoffRows.push([
        'HEAD',
        head.name,
        head.startTime,
        head.endTime,
        headDurationMins,
        totalCutoffMins,
        headDurationMins - totalCutoffMins,
        formatDuration(headDurationMins - totalCutoffMins),
        'Net Operational'
      ]);

      // Sub channels with slicing
      head.subChannels.filter(s => !s.isCutoff).forEach((sub) => {
        const rawTotalMins = sub.intervals.reduce((acc, int) => 
          acc + getDurationMinutes(int.startTime, int.endTime), 0
        );
        const slicedMins = calculateSlicedDuration(sub.intervals, cutoffIntervals);
        const cutoffLoss = rawTotalMins - slicedMins;

        cutoffRows.push([
          'SUB',
          sub.name,
          sub.intervals[0]?.startTime || '-',
          sub.intervals[sub.intervals.length - 1]?.endTime || '-',
          rawTotalMins,
          cutoffLoss,
          slicedMins,
          formatDuration(slicedMins),
          cutoffLoss > 0 ? 'Partially Cut' : 'Full Active'
        ]);
      });

      // Cutoff entries
      cutoffSubs.forEach((sub) => {
        sub.intervals.forEach((interval, idx) => {
          const cutDuration = getDurationMinutes(interval.startTime, interval.endTime);
          cutoffRows.push([
            'CUTOFF',
            `${sub.name} [${idx + 1}]`,
            interval.startTime,
            interval.endTime,
            cutDuration,
            cutDuration,
            0,
            '0m',
            'Removed'
          ]);
        });
      });

      // Summary
      const netTotal = head.subChannels.filter(s => !s.isCutoff)
        .reduce((acc, sub) => acc + calculateSlicedDuration(sub.intervals, cutoffIntervals), 0);
      
      cutoffRows.push(['', '', '', '', '', '', '', '', '']);
      cutoffRows.push(['', 'SUMMARY', '', '', '', '', '', '', '']);
      cutoffRows.push(['', 'Head Net Duration:', '', '', '', '', headDurationMins - totalCutoffMins, formatDuration(headDurationMins - totalCutoffMins), '']);
      cutoffRows.push(['', 'Total Sub Net Active:', '', '', '', '', netTotal, formatDuration(netTotal), '']);
      cutoffRows.push(['', 'Time Saved by Cutoff:', '', '', '', '', totalCutoffMins, formatDuration(totalCutoffMins), '']);
      cutoffRows.push(['', '', '', '', '', '', '', '', '']);
      cutoffRows.push(['', '', '', '', '', '', '', '', '']); // Separator
    });

    const wsCutoff = XLSX.utils.aoa_to_sheet(cutoffRows);
    wsCutoff['!cols'] = [
      { wch: 10 }, { wch: 30 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }
    ];
    wsCutoff['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 8 } }];
    XLSX.utils.book_append_sheet(wb, wsCutoff, 'With Cutoff');

    // Download
    XLSX.writeFile(wb, `timeline-oclock-${Date.now()}.xlsx`);
  };

  // Add new head channel
  const addHeadChannel = () => {
    const newHead: ImportHeadChannel = {
      id: generateId(),
      name: `Head ${headChannels.length + 1}`,
      startTime: '07:00',
      endTime: '14:00',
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
    setHeadChannels(headChannels.map(h =>
      h.id === headId ? { ...h, ...updates } : h
    ));
  };

  // Toggle head channel expand
  const toggleHeadExpand = (headId: string) => {
    setHeadChannels(headChannels.map(h =>
      h.id === headId ? { ...h, expanded: !h.expanded } : h
    ));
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
        isCutoff: false,
      };
      return { ...h, subChannels: [...h.subChannels, newSub] };
    }));
  };

  // Add cutoff timer to head (special sub channel for non-operational time)
  const addCutoffTimer = (headId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      const cutoffCount = h.subChannels.filter(s => s.isCutoff).length;
      const newCutoff: ImportSubChannel = {
        id: generateId(),
        name: `Cutoff ${cutoffCount + 1}`,
        intervals: [],
        expanded: true,
        isCutoff: true,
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
        subChannels: h.subChannels.map(s =>
          s.id === subId ? { ...s, ...updates } : s
        ),
      };
    }));
  };

  // Toggle sub channel expand
  const toggleSubExpand = (headId: string, subId: string) => {
    setHeadChannels(headChannels.map(h => {
      if (h.id !== headId) return h;
      return {
        ...h,
        subChannels: h.subChannels.map(s =>
          s.id === subId ? { ...s, expanded: !s.expanded } : s
        ),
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
          // Get last interval end time as new start, or head start time
          const lastEnd = s.intervals.length > 0
            ? s.intervals[s.intervals.length - 1].endTime
            : h.startTime;
          const lastEndMins = timeToMinutes(lastEnd);
          const headEndMins = timeToMinutes(h.endTime);
          const newEndMins = Math.min(lastEndMins + 30, headEndMins);

          const newInterval: TimelineInterval = {
            id: generateId(),
            startTime: lastEnd,
            endTime: minutesToTime(newEndMins),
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
            intervals: s.intervals.map(i =>
              i.id === intervalId ? { ...i, ...updates } : i
            ),
          };
        }),
      };
    }));
  };

  // Calculate head summary with cutoff consideration
  const getHeadSummary = (head: ImportHeadChannel) => {
    const totalMins = getDurationMinutes(head.startTime, head.endTime);
    const cutoffMins = head.subChannels
      .filter(s => s.isCutoff)
      .reduce((acc, s) => acc + s.intervals.reduce((intAcc, int) => intAcc + getDurationMinutes(int.startTime, int.endTime), 0), 0);
    return { totalMins, cutoffMins, netMins: totalMins - cutoffMins };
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

      <h3 className="text-sm font-semibold text-foreground mb-3">Timeline Builder (O'Clock)</h3>
      <p className="text-xs text-muted-foreground mb-4">
        Head Channel = range waktu (07:00 → 14:00) · Sub Channel = aktivitas · Cutoff = waktu non-operasional
      </p>

      {/* Builder UI */}
      <div className="space-y-3">
        {/* Add Head Channel Button */}
        <button
          onClick={addHeadChannel}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-medium hover:bg-primary/90 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Head Channel
        </button>

        {/* Head Channels List */}
        {headChannels.map((head) => {
          const summary = getHeadSummary(head);

          return (
            <div key={head.id} className="bg-muted/50 rounded-lg p-3 space-y-2">
              {/* Head Channel Header */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => toggleHeadExpand(head.id)}
                  className="text-muted-foreground hover:text-foreground"
                >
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
                    type="time"
                    value={head.startTime}
                    onChange={(e) => updateHeadChannel(head.id, { startTime: e.target.value })}
                    className="bg-muted rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary/50"
                  />
                  <span className="text-xs text-muted-foreground">→</span>
                  <input
                    type="time"
                    value={head.endTime}
                    onChange={(e) => updateHeadChannel(head.id, { endTime: e.target.value })}
                    className="bg-muted rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary/50"
                  />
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
                  {/* Action Buttons */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => addSubChannel(head.id)}
                      className="flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted rounded transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      Add Sub Channel
                    </button>

                    {/* Apple-like Cutoff Timer Button */}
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
                      {/* Sub Channel Header */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => toggleSubExpand(head.id, sub.id)}
                          className="text-muted-foreground hover:text-foreground"
                        >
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

                        <span className="text-[10px] text-muted-foreground">
                          {sub.intervals.length} interval
                        </span>

                        <button
                          onClick={() => deleteSubChannel(head.id, sub.id)}
                          className="w-5 h-5 rounded-full hover:bg-destructive/20 hover:text-destructive flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Sub Channel Intervals */}
                      {sub.expanded && (
                        <div className="pl-5 space-y-1">
                          {/* Add Interval Button */}
                          <button
                            onClick={() => addInterval(head.id, sub.id)}
                            className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted/50 rounded transition-colors"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            Add Timeline (Start → Pause)
                          </button>

                          {/* Intervals */}
                          {sub.intervals.map((interval, idx) => (
                            <div key={interval.id} className="flex items-center gap-2 text-[10px]">
                              <span className="text-muted-foreground w-4">{idx + 1}.</span>

                              <div className="flex items-center gap-1">
                                <span className="text-green-500">▶</span>
                                <input
                                  type="time"
                                  value={interval.startTime}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, { startTime: e.target.value })}
                                  className="bg-muted rounded px-1.5 py-0.5 text-[10px] focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                              </div>

                              <span className="text-muted-foreground">→</span>

                              <div className="flex items-center gap-1">
                                <span className="text-orange-500">⏸</span>
                                <input
                                  type="time"
                                  value={interval.endTime}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, { endTime: e.target.value })}
                                  className="bg-muted rounded px-1.5 py-0.5 text-[10px] focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                              </div>

                              <span className="text-muted-foreground">
                                ({formatDuration(getDurationMinutes(interval.startTime, interval.endTime))} aktif)
                              </span>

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

                  {/* Cutoff Timer Sub Channels */}
                  {head.subChannels.filter(s => s.isCutoff).map((sub) => (
                    <div key={sub.id} className="rounded-lg p-2 space-y-2 border-2 border-rose-400/50 bg-gradient-to-br from-rose-500/20 to-pink-500/20">
                      {/* Cutoff Header */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => toggleSubExpand(head.id, sub.id)}
                          className="text-rose-300 hover:text-rose-100"
                        >
                          {sub.expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </button>

                        <Scissors className="w-3 h-3 text-rose-300" />

                        <input
                          type="text"
                          value={sub.name}
                          onChange={(e) => updateSubChannel(head.id, sub.id, { name: e.target.value })}
                          className="flex-1 bg-rose-500/20 border border-rose-400/40 rounded px-2 py-0.5 text-xs text-white font-medium focus:outline-none focus:ring-1 focus:ring-rose-400 placeholder:text-rose-300/70"
                          placeholder="Nama Cutoff (misal: Istirahat, Meeting)"
                        />

                        <span className="text-[10px] text-white font-medium px-2 py-0.5 rounded-full bg-rose-500/50 border border-rose-300/50">
                          Non-Operational
                        </span>

                        <button
                          onClick={() => deleteSubChannel(head.id, sub.id)}
                          className="w-5 h-5 rounded-full hover:bg-rose-500/40 text-rose-300 hover:text-white flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Cutoff Intervals */}
                      {sub.expanded && (
                        <div className="pl-5 space-y-1">
                          {/* Add Cutoff Interval Button */}
                          <button
                            onClick={() => addInterval(head.id, sub.id)}
                            className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-white font-medium bg-rose-500/40 hover:bg-rose-500/60 border border-rose-400/50 rounded transition-colors"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            Add Cutoff Time
                          </button>

                          {/* Cutoff Intervals */}
                          {sub.intervals.map((interval, idx) => (
                            <div key={interval.id} className="flex items-center gap-2 text-[10px] bg-rose-500/10 rounded px-2 py-1">
                              <span className="text-white font-medium w-4">{idx + 1}.</span>

                              <div className="flex items-center gap-1">
                                <span className="text-rose-200">✂</span>
                                <input
                                  type="time"
                                  value={interval.startTime}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, { startTime: e.target.value })}
                                  className="bg-rose-500/40 border border-rose-300/60 rounded px-1.5 py-0.5 text-[10px] text-white focus:outline-none focus:ring-1 focus:ring-rose-300"
                                />
                              </div>

                              <span className="text-rose-200 font-bold">→</span>

                              <div className="flex items-center gap-1">
                                <span className="text-rose-200">✂</span>
                                <input
                                  type="time"
                                  value={interval.endTime}
                                  onChange={(e) => updateInterval(head.id, sub.id, interval.id, { endTime: e.target.value })}
                                  className="bg-rose-500/40 border border-rose-300/60 rounded px-1.5 py-0.5 text-[10px] text-white focus:outline-none focus:ring-1 focus:ring-rose-300"
                                />
                              </div>

                              <span className="text-white font-semibold bg-rose-500/50 px-1.5 py-0.5 rounded">
                                -{formatDuration(getDurationMinutes(interval.startTime, interval.endTime))}
                              </span>

                              <button
                                onClick={() => deleteInterval(head.id, sub.id, interval.id)}
                                className="w-4 h-4 rounded-full bg-rose-500/30 hover:bg-rose-500/60 text-white flex items-center justify-center transition-colors ml-auto"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}

                          {sub.intervals.length === 0 && (
                            <div className="text-[10px] text-rose-100 italic pl-4 py-1">
                              Tambahkan waktu cutoff untuk mengurangi durasi dari Head.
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

      {/* Visualize Button */}
      {hasData && (
        <div className="mt-4 pt-3 border-t border-border flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setShowVisualization(!showVisualization)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-accent text-accent-foreground rounded-lg text-xs font-medium hover:bg-accent/80 transition-colors"
          >
            <Eye className="w-3.5 h-3.5" />
            {showVisualization ? 'Sembunyikan' : 'Tampilkan'} Visualisasi
          </button>

          {showVisualization && (
            <>
              <button
                onClick={exportToPng}
                disabled={isExporting}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700 transition-colors disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {isExporting ? 'Exporting...' : 'Export PNG'}
              </button>

              <button
                onClick={exportToExcel}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel
              </button>
            </>
          )}
        </div>
      )}

      {/* Visualization */}
      {showVisualization && hasData && (
        <div className="mt-4 pt-4 border-t border-border">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-medium text-foreground">
              📊 Timeline Visualization
            </h4>
            {/* Cutoff Show/Hide Toggle */}
            <button
              onClick={() => setShowCutoffVisual(!showCutoffVisual)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-all ${
                showCutoffVisual
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30'
                  : 'bg-muted text-muted-foreground border border-border hover:bg-muted/80'
              }`}
            >
              {showCutoffVisual ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  Cutoff Visible
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  Cutoff Hidden
                </>
              )}
            </button>
          </div>
          <div 
            ref={visualizationRef} 
            className="p-6 bg-card border border-border rounded-xl"
            style={{ minWidth: '800px' }}
          >
            <TimelineVisualization headChannels={headChannels} showCutoff={showCutoffVisual} />
          </div>
        </div>
      )}
    </div>
  );
}
