import { useState } from 'react';
import { ArrowRight, Layers, Megaphone, MessageSquare, Users, Volume2, VolumeX } from 'lucide-react';
import type { Deck } from '../shared/types.ts';
import { CardImage } from './CardImage.tsx';

type EntryMode = 'host' | 'join';

interface HomeViewProps {
  playerName: string;
  onChangePlayerName: (name: string) => void;
  initialRoomCode: string;
  customDecks: Deck[];
  selectedDeckId: string | null;
  onSelectDeck: (deckId: string | null) => void;
  onHostRoom: () => void;
  onJoinRoom: (code: string) => void;
  onOpenStudio: (deckId?: string) => void;
  isBusy: boolean;
  errorMessage: string | null;
  muted: boolean;
  onToggleMute: () => void;
}

export function HomeView({
  playerName,
  onChangePlayerName,
  initialRoomCode,
  customDecks,
  selectedDeckId,
  onSelectDeck,
  onHostRoom,
  onJoinRoom,
  onOpenStudio,
  isBusy,
  errorMessage,
  muted,
  onToggleMute,
}: HomeViewProps) {
  const [mode, setMode] = useState<EntryMode>(initialRoomCode ? 'join' : 'host');
  const [joinCode, setJoinCode] = useState(initialRoomCode);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'host') {
      onHostRoom();
    } else {
      onJoinRoom(joinCode);
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 sm:py-12">
      {/* Main 2-column hero card table */}
      <section className="grid gap-8 lg:grid-cols-12 lg:items-stretch">
        {/* Left: Entry & Room Controls */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#D8DDD6] bg-white p-6 sm:p-8 lg:col-span-7">
          <div>
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs font-medium text-[#56635C]">
                Live multiplayer card table <span aria-hidden="true">·</span> Real-time Socket.IO
              </p>
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#56635C] transition-colors hover:bg-[#F3F4F2] hover:text-[#18201C]"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                <span className="whitespace-nowrap">{muted ? 'Sound off' : 'Sound on'}</span>
              </button>
            </div>

            <h1
              className="mt-4 font-display text-4xl font-bold tracking-tight text-[#18201C] sm:text-5xl"
              style={{ textWrap: 'balance' }}
            >
              Send surprise prompts. Rank every card blind.
            </h1>

            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#56635C]">
              Set a custom topic, pick one player to be the Prompt Giver, and watch everyone else
              blind-rank whatever they type into slots #1 through #N—complete with live room chat
              and side-by-side voting.
            </p>

            {/* Mode Segmented Control */}
            <div
              role="tablist"
              aria-label="Room mode"
              className="mt-7 grid grid-cols-2 gap-1 rounded-xl bg-[#EAECE8] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'host'}
                onClick={() => setMode('host')}
                className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  mode === 'host'
                    ? 'bg-white text-[#18201C] shadow-xs'
                    : 'text-[#56635C] hover:text-[#18201C]'
                }`}
              >
                Host Room
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'join'}
                onClick={() => setMode('join')}
                className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  mode === 'join'
                    ? 'bg-white text-[#18201C] shadow-xs'
                    : 'text-[#56635C] hover:text-[#18201C]'
                }`}
              >
                Join Room
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="player-name" className="block text-sm font-medium text-[#18201C]">
                  Your name at the table
                </label>
                <input
                  id="player-name"
                  type="text"
                  maxLength={24}
                  value={playerName}
                  onChange={(e) => onChangePlayerName(e.target.value)}
                  placeholder="e.g. Maya, Sam, Alex"
                  className="mt-1.5 w-full min-h-[44px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3.5 py-2.5 text-sm text-[#18201C] placeholder:text-[#7B8780] focus:border-[#1B4D3E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]/20"
                />
              </div>

              {mode === 'join' && (
                <div>
                  <label htmlFor="room-code" className="block text-sm font-medium text-[#18201C]">
                    5-character room code
                  </label>
                  <input
                    id="room-code"
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) =>
                      setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="ABCDE"
                    className="mt-1.5 w-full min-h-[44px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3.5 py-2.5 font-mono text-base font-semibold tracking-[0.2em] text-[#18201C] uppercase placeholder:tracking-normal placeholder:font-normal placeholder:text-[#7B8780] focus:border-[#1B4D3E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]/20"
                  />
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#B83B32]/30 bg-[#FCECEB] px-3.5 py-2.5 text-sm font-medium text-[#8C2821]"
                >
                  {errorMessage}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isBusy}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#1B4D3E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#143B2F] disabled:opacity-60 whitespace-nowrap"
                >
                  {mode === 'host' ? (
                    <>
                      <Users className="h-4 w-4" />
                      {isBusy ? 'Opening room...' : 'Create Multiplayer Room'}
                    </>
                  ) : (
                    <>
                      <ArrowRight className="h-4 w-4" />
                      {isBusy ? 'Joining...' : 'Join Room'}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenStudio()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#D8DDD6] bg-white px-4 py-2.5 text-sm font-medium text-[#18201C] transition-colors hover:border-[#1B4D3E]/40 hover:bg-[#F3F4F2] whitespace-nowrap"
                >
                  <Layers className="h-4 w-4 text-[#1B4D3E]" />
                  Custom Decks
                </button>
              </div>
            </form>
          </div>

          <div className="mt-8 border-t border-[#EAECE8] pt-4 text-xs text-[#56635C]">
            Custom round topic <span aria-hidden="true">·</span> Host picks Prompt Giver{' '}
            <span aria-hidden="true">·</span> Live room chat <span aria-hidden="true">·</span>{' '}
            Infinite time default
          </div>
        </div>

        {/* Right: Clean Tabletop Flow Overview */}
        <div className="card-table-grid flex flex-col justify-between rounded-2xl border border-[#D8DDD6] bg-[#EAECE8] p-6 sm:p-8 lg:col-span-5">
          <div>
            <p className="text-xs font-medium text-[#56635C]">How each round works</p>
            <h2 className="mt-1.5 font-display text-2xl font-bold text-[#18201C]">
              100% custom, live at the table
            </h2>

            <ol className="mt-6 space-y-4">
              <li className="rounded-xl border border-[#D8DDD6] bg-white p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E7F0EC] font-mono text-xs font-bold text-[#1B4D3E]">
                    01
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#18201C]">
                      Set the Topic &amp; Prompt Giver
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#56635C]">
                      Type any topic in lobby settings, pick who gives the prompts, and tune slots,
                      lifelines, and timer rules.
                    </p>
                  </div>
                </div>
              </li>

              <li className="rounded-xl border border-[#D8DDD6] bg-white p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E7F0EC] text-[#1B4D3E]">
                    <Megaphone className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#18201C]">
                      Type Prompts Live in Real Time
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#56635C]">
                      The Prompt Giver types anything into their prompt bar (with optional photos or
                      custom decks) while rankers lock each item blind.
                    </p>
                  </div>
                </div>
              </li>

              <li className="rounded-xl border border-[#D8DDD6] bg-white p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E7F0EC] text-[#1B4D3E]">
                    <MessageSquare className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#18201C]">
                      Chat, Reveal &amp; Vote
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#56635C]">
                      React in live room chat as cards drop, then compare everyone&apos;s final
                      boards side by side and vote for the best ranking.
                    </p>
                  </div>
                </div>
              </li>
            </ol>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-[#D8DDD6] pt-4 text-xs text-[#56635C]">
            <span>No premade decks — make it yours</span>
            <button
              type="button"
              onClick={() => onOpenStudio()}
              className="font-semibold text-[#1B4D3E] hover:underline whitespace-nowrap"
            >
              Build a deck →
            </button>
          </div>
        </div>
      </section>

      {/* Only render Your Custom Decks section if the user has built/imported custom decks */}
      {customDecks.length > 0 && (
        <section className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#18201C]">Your custom decks</h2>
              <p className="mt-1 text-sm text-[#56635C]">
                Optionally attach one when hosting so the Prompt Giver can quick-send your saved
                items alongside freehand typing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenStudio()}
              className="text-sm font-medium text-[#1B4D3E] hover:underline whitespace-nowrap"
            >
              Manage in Studio →
            </button>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {customDecks.map((deck) => {
              const isSelected = deck.id === selectedDeckId;
              return (
                <button
                  key={deck.id}
                  type="button"
                  onClick={() => onSelectDeck(isSelected ? null : deck.id)}
                  className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                    isSelected
                      ? 'border-[#1B4D3E] bg-white ring-2 ring-[#1B4D3E]/20'
                      : 'border-[#D8DDD6] bg-white hover:border-[#1B4D3E]/50'
                  }`}
                >
                  <CardImage
                    src={deck.coverImage || deck.items.find((i) => i.imageUrl)?.imageUrl}
                    alt={deck.title}
                    emoji={deck.items[0]?.emoji}
                    className="h-32 w-full"
                  />
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#56635C]">
                        <span className="truncate">{deck.category}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {deck.items.length} items
                        </span>
                      </div>
                      <h3 className="mt-1.5 font-display text-base font-bold text-[#18201C] group-hover:text-[#1B4D3E]">
                        {deck.title}
                      </h3>
                    </div>
                    <div className="mt-3 pt-2 text-xs font-medium text-[#1B4D3E]">
                      {isSelected ? 'Attached to next room (click to clear)' : 'Attach to next room'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
