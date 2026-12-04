export type AppTab = 'play' | 'studio' | 'rules';

interface TopBarProps {
  activeTab: AppTab;
  inActiveRoom: boolean;
  onSelectTab: (tab: AppTab) => void;
  onPrimaryAction: () => void;
  primaryActionLabel: string;
}

export function TopBar({
  activeTab,
  inActiveRoom,
  onSelectTab,
  onPrimaryAction,
  primaryActionLabel,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#D8DDD6] bg-[#F3F4F2]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('play')}
          className="font-display text-xl font-bold tracking-tight text-[#18201C] transition-colors hover:text-[#1B4D3E] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4D3E] rounded"
        >
          BlindRank
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary" className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => onSelectTab('play')}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
              activeTab === 'play'
                ? 'border-[#1B4D3E] text-[#18201C]'
                : 'border-transparent text-[#56635C] hover:text-[#18201C]'
            }`}
          >
            {inActiveRoom ? 'Game Table' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('studio')}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
              activeTab === 'studio'
                ? 'border-[#1B4D3E] text-[#18201C]'
                : 'border-transparent text-[#56635C] hover:text-[#18201C]'
            }`}
          >
            Deck Studio
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('rules')}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
              activeTab === 'rules'
                ? 'border-[#1B4D3E] text-[#18201C]'
                : 'border-transparent text-[#56635C] hover:text-[#18201C]'
            }`}
          >
            How to Play
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onPrimaryAction}
            className="min-h-[40px] rounded-lg bg-[#1B4D3E] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#143B2F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4D3E] focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
          >
            {primaryActionLabel}
          </button>
        </div>
      </div>
    </header>
  );
}
