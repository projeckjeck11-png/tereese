import { useState, useCallback, ReactNode } from 'react';

interface CursorTooltipProps {
  children: ReactNode;
  content: ReactNode;
  className?: string;
}

export function CursorTooltip({ children, content, className = '' }: CursorTooltipProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    setPosition({ x: e.clientX, y: e.clientY });
  }, []);

  const handleMouseEnter = useCallback(() => {
    setIsVisible(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    setIsVisible(false);
  }, []);

  return (
    <div
      className={`flex-1 ${className}`}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {children}
      {isVisible && (
        <div
          className="fixed z-50 pointer-events-none"
          style={{
            left: position.x + 12,
            top: position.y - 40,
          }}
        >
          <div className="bg-popover text-popover-foreground px-2.5 py-1.5 rounded-md shadow-lg border border-border/50 text-[10px] whitespace-nowrap">
            {content}
          </div>
        </div>
      )}
    </div>
  );
}
