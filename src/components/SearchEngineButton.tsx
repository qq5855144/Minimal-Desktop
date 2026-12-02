import { forwardRef, useState } from 'react';
import { type AnyEngine, getEngineIconSrc } from '@/lib/searchEngines';

interface SearchEngineButtonProps {
  engine: AnyEngine;
  expanded: boolean;
  onClick: React.MouseEventHandler<HTMLButtonElement>;
  largeTarget?: boolean;
}

const SearchEngineButton = forwardRef<HTMLButtonElement, SearchEngineButtonProps>(
  ({ engine, expanded, onClick, largeTarget }, ref) => {
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    const iconSrc = getEngineIconSrc(engine);
    return (
      <button
        ref={ref}
        type="button"
        onClick={onClick}
        aria-label={`切换搜索引擎，当前 ${engine.name}`}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        className={`flex shrink-0 items-center justify-center transition-transform active:scale-90 ${largeTarget ? 'size-11 -ml-2' : 'size-6'}`}
      >
        {iconSrc && iconSrc !== failedSrc ? (
          <img key={iconSrc} src={iconSrc} alt="" width={20} height={20}
            className="object-contain" draggable={false} onError={() => setFailedSrc(iconSrc)} />
        ) : (
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-md text-[10px] font-bold text-white"
            style={{ background: engine.color }}>
            {engine.name.slice(0, 1)}
          </span>
        )}
      </button>
    );
  },
);
SearchEngineButton.displayName = 'SearchEngineButton';

export default SearchEngineButton;
