export interface WindowControlsProps {
  isMaximized: boolean;
  isFocused: boolean;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

export function WindowControls({
  isMaximized,
  isFocused,
  onMinimize,
  onToggleMaximize,
  onClose,
}: WindowControlsProps) {
  return (
    <div
      className={`window-controls ${isFocused ? '' : 'unfocused'}`.trim()}
      role="group"
      aria-label="窗口控制"
      data-no-drag="true"
    >
      <button
        type="button"
        className="win-ctrl-btn"
        aria-label="最小化窗口"
        title="最小化"
        onClick={onMinimize}
        data-testid="win-minimize-btn"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2 6H10"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      </button>

      <button
        type="button"
        className="win-ctrl-btn"
        aria-label={isMaximized ? '还原窗口' : '最大化窗口'}
        title={isMaximized ? '还原' : '最大化'}
        aria-pressed={isMaximized}
        onClick={onToggleMaximize}
        data-testid="win-maximize-btn"
      >
        {isMaximized ? (
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="3.6"
              width="6.4"
              height="6.4"
              rx="1.1"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <path
              d="M4.2 3.6V2.9C4.2 2.4 4.6 2 5.1 2H9.1C9.6 2 10 2.4 10 2.9V6.9C10 7.4 9.6 7.8 9.1 7.8H8.4"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="2"
              width="8"
              height="8"
              rx="1.25"
              stroke="currentColor"
              strokeWidth="1.25"
            />
          </svg>
        )}
      </button>

      <button
        type="button"
        className="win-ctrl-btn close"
        aria-label="关闭窗口"
        title="关闭"
        onClick={onClose}
        data-testid="win-close-btn"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}
