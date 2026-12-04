import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Layers,
  LogOut,
  Megaphone,
  MessageSquare,
  Play,
  SlidersHorizontal,
  Tag,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  MAX_TOPIC_LENGTH,
  type Deck,
  type PublicRoomState,
  type RoomSettings,
  type TimerOption,
} from '../shared/types.ts';
import { CardImage } from './CardImage.tsx';

interface LobbyViewProps {
  room: PublicRoomState;
  customDecks: Deck[];
  onSetPromptGiver: (playerId: string) => void;
  onUpdateSettings: (partial: Partial<RoomSettings>) => void;
  onSelectDeck: (deck: Deck | null) => void;
  onStartGame: () => void;
  onKickPlayer: (playerId: string) => void;
  onLeaveRoom: () => void;
  onOpenStudio: () => void;
  onOpenChat: () => void;
  unreadChatCount: number;
  muted: boolean;
  onToggleMute: () => void;
  errorMessage: string | null;
}

const TIMER_OPTIONS: Array<{ value: TimerOption; label: string }> = [
  { value: null, label: 'Infinite' },
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
  { value: 60, label: '60s' },
];

export function LobbyView({
  room,
  customDecks,
  onSetPromptGiver,
  onUpdateSettings,
  onSelectDeck,
  onStartGame,
  onKickPlayer,
  onLeaveRoom,
  onOpenStudio,
  onOpenChat,
  unreadChatCount,
  muted,
  onToggleMute,
  errorMessage,
}: LobbyViewProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [topicDraft, setTopicDraft] = useState(room.settings.topic);

  const isHost = room.myPlayerId === room.hostId;
  const promptGiver = room.players.find((p) => p.id === room.promptGiverId);
  const rankerCount = room.players.filter((p) => p.id !== room.promptGiverId && p.connected).length;
  const canStart = isHost && rankerCount >= 1;

  // Keep topic input synced when changed remotely (e.g. for guests or after host transfer)
  useEffect(() => {
    setTopicDraft(room.settings.topic);
  }, [room.settings.topic]);

  // Debounce topic broadcasts while host types
  useEffect(() => {
    if (!isHost) return;
    if (topicDraft === room.settings.topic) return;
    const handle = window.setTimeout(() => {
      onUpdateSettings({ topic: topicDraft });
    }, 220);
    return () => window.clearTimeout(handle);
  }, [topicDraft, isHost, room.settings.topic, onUpdateSettings]);

  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const copyInviteLink = async () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('room', room.code);
      await navigator.clipboard.writeText(url.toString());
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">
      {/* Room Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D8DDD6] pb-5">
        <div>
          <p className="text-xs font-medium text-[#56635C]">
            Multiplayer lobby <span aria-hidden="true">·</span> {room.players.length}{' '}
            {room.players.length === 1 ? 'player' : 'players'} seated{' '}
            <span aria-hidden="true">·</span> Prompt Giver:{' '}
            <span className="font-semibold text-[#18201C]">{promptGiver?.name ?? '—'}</span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-bold text-[#18201C] sm:text-3xl">
              Room{' '}
              <span className="font-mono tracking-[0.14em] text-[#1B4D3E] tabular-nums">
                {room.code}
              </span>
            </h1>
            <button
              type="button"
              onClick={copyRoomCode}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#18201C] transition-colors hover:bg-[#F3F4F2] whitespace-nowrap"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-[#1B4D3E]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCode ? 'Code copied' : 'Copy code'}
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#18201C] transition-colors hover:bg-[#F3F4F2] whitespace-nowrap"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-[#1B4D3E]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedLink ? 'Invite link copied' : 'Copy invite link'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3.5 py-2 text-xs font-semibold text-[#18201C] transition-colors hover:border-[#1B4D3E]/50 hover:bg-[#E7F0EC]/45 whitespace-nowrap"
          >
            <MessageSquare className="h-4 w-4 text-[#1B4D3E]" />
            <span>Chat</span>
            {unreadChatCount > 0 && (
              <span className="font-mono text-[#1B4D3E] tabular-nums">({unreadChatCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-2 text-xs font-medium text-[#56635C] hover:text-[#18201C]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound'}</span>
          </button>

          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3.5 py-2 text-xs font-medium text-[#56635C] transition-colors hover:border-[#B83B32]/40 hover:text-[#B83B32] whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" />
            Leave
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-[#B83B32]/30 bg-[#FCECEB] px-4 py-3 text-sm font-medium text-[#8C2821]"
        >
          {errorMessage}
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        {/* Left: Settings (with Topic box) & Optional Custom Deck */}
        <div className="space-y-6 lg:col-span-8">
          <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#1B4D3E]" />
                <h2 className="font-display text-xl font-bold text-[#18201C]">Table Settings</h2>
              </div>
              <span className="text-xs text-[#56635C]">
                {isHost ? 'You control the table settings' : 'Host controls settings'}
              </span>
            </div>

            {/* Topic Input Box */}
            <div className="mt-5 border-b border-[#EAECE8] pb-5">
              <label
                htmlFor="room-topic"
                className="flex items-center gap-1.5 text-sm font-medium text-[#18201C]"
              >
                <Tag className="h-3.5 w-3.5 text-[#1B4D3E]" />
                Round Topic
              </label>
              <p className="mt-0.5 text-xs text-[#56635C]">
                Set the category or theme everyone is blind ranking this round.
              </p>
              <input
                id="room-topic"
                type="text"
                maxLength={MAX_TOPIC_LENGTH}
                disabled={!isHost}
                value={topicDraft}
                onChange={(e) => setTopicDraft(e.target.value)}
                onBlur={() => {
                  if (isHost && topicDraft !== room.settings.topic) {
                    onUpdateSettings({ topic: topicDraft });
                  }
                }}
                placeholder={
                  isHost
                    ? 'e.g. Fast Food Fries, 2000s Movies, Pizza Toppings, Anything Goes'
                    : 'No topic set yet (host can add one)'
                }
                className="mt-2 w-full min-h-[44px] rounded-xl border border-[#D8DDD6] bg-[#F8F9F7] px-3.5 py-2.5 text-sm font-medium text-[#18201C] placeholder:font-normal placeholder:text-[#7B8780] focus:border-[#1B4D3E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]/20 disabled:cursor-default disabled:opacity-80"
              />
            </div>

            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              {/* Turn Timer */}
              <div>
                <label className="block text-sm font-medium text-[#18201C]">Turn Timer</label>
                <p className="mt-0.5 text-xs text-[#56635C]">
                  Default is Infinite time so everyone can debate freely.
                </p>
                <div className="mt-2.5 grid grid-cols-4 gap-1 rounded-lg bg-[#EAECE8] p-1">
                  {TIMER_OPTIONS.map((opt) => {
                    const active = room.settings.timerSeconds === opt.value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateSettings({ timerSeconds: opt.value })}
                        className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#18201C] shadow-xs'
                            : 'text-[#56635C] hover:text-[#18201C]'
                        } disabled:cursor-default`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Ranking Slots */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-sm font-medium text-[#18201C]">Ranking Slots</label>
                  <span className="font-mono text-sm font-semibold text-[#1B4D3E] tabular-nums">
                    #1 – #{room.settings.slotCount}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#56635C]">
                  Number of prompts each ranker locks in (3–10).
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!isHost || room.settings.slotCount <= 3}
                    onClick={() => onUpdateSettings({ slotCount: room.settings.slotCount - 1 })}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#D8DDD6] bg-white font-mono text-base font-semibold text-[#18201C] hover:bg-[#F3F4F2] disabled:opacity-40"
                  >
                    −
                  </button>
                  <div className="grid flex-1 grid-cols-3 gap-1 rounded-lg bg-[#EAECE8] p-1">
                    {[5, 7, 10].map((preset) => {
                      const active = room.settings.slotCount === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={!isHost}
                          onClick={() => onUpdateSettings({ slotCount: preset })}
                          className={`min-h-[32px] rounded-md font-mono text-xs font-medium tabular-nums transition-colors ${
                            active
                              ? 'bg-white text-[#18201C] shadow-xs'
                              : 'text-[#56635C] hover:text-[#18201C]'
                          } disabled:opacity-40`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={!isHost || room.settings.slotCount >= 10}
                    onClick={() => onUpdateSettings({ slotCount: room.settings.slotCount + 1 })}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#D8DDD6] bg-white font-mono text-base font-semibold text-[#18201C] hover:bg-[#F3F4F2] disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Skip Lifelines */}
              <div>
                <label className="block text-sm font-medium text-[#18201C]">Skip Lifelines</label>
                <p className="mt-0.5 text-xs text-[#56635C]">
                  Let rankers pass on a prompt and wait for the next one.
                </p>
                <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-[#EAECE8] p-1">
                  {[0, 1, 2].map((count) => {
                    const active = room.settings.maxSkips === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateSettings({ maxSkips: count })}
                        className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-medium tabular-nums transition-colors ${
                          active
                            ? 'bg-white text-[#18201C] shadow-xs'
                            : 'text-[#56635C] hover:text-[#18201C]'
                        }`}
                      >
                        {count === 0 ? 'None' : `${count} ${count === 1 ? 'skip' : 'skips'}`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Swap Lifelines */}
              <div>
                <label className="block text-sm font-medium text-[#18201C]">Swap Lifelines</label>
                <p className="mt-0.5 text-xs text-[#56635C]">
                  Trade two already-placed cards to rescue a trapped rank.
                </p>
                <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-[#EAECE8] p-1">
                  {[0, 1, 2].map((count) => {
                    const active = room.settings.maxSwaps === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateSettings({ maxSwaps: count })}
                        className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-medium tabular-nums transition-colors ${
                          active
                            ? 'bg-white text-[#18201C] shadow-xs'
                            : 'text-[#56635C] hover:text-[#18201C]'
                        }`}
                      >
                        {count === 0 ? 'None' : `${count} ${count === 1 ? 'swap' : 'swaps'}`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Voting Rule */}
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-[#18201C]">Room Voting Rule</label>
                <p className="mt-0.5 text-xs text-[#56635C]">
                  When 2+ rankers finish, everyone votes on the best board.
                </p>
                <div className="mt-2.5 grid max-w-sm grid-cols-2 gap-1 rounded-lg bg-[#EAECE8] p-1">
                  <button
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ allowSelfVote: false })}
                    className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !room.settings.allowSelfVote
                        ? 'bg-white text-[#18201C] shadow-xs'
                        : 'text-[#56635C] hover:text-[#18201C]'
                    }`}
                  >
                    Others only
                  </button>
                  <button
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ allowSelfVote: true })}
                    className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      room.settings.allowSelfVote
                        ? 'bg-white text-[#18201C] shadow-xs'
                        : 'text-[#56635C] hover:text-[#18201C]'
                    }`}
                  >
                    Allow self-vote
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Optional User Custom Deck Quick-Pick */}
          <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#1B4D3E]" />
                <h2 className="font-display text-lg font-bold text-[#18201C]">
                  Optional Custom Deck
                </h2>
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={onOpenStudio}
                  className="text-xs font-medium text-[#1B4D3E] hover:underline whitespace-nowrap"
                >
                  Open Deck Studio →
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-[#56635C]">
              The Prompt Giver always has a live text bar to type anything. You can also optionally
              attach one of your own custom decks for one-click prompts.
            </p>

            {room.deck ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1B4D3E]/35 bg-[#E7F0EC]/40 p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <CardImage
                    src={room.deck.coverImage}
                    alt={room.deck.title}
                    compact
                    className="h-11 w-11 shrink-0 rounded-lg"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#18201C]">
                      {room.deck.title}
                    </div>
                    <div className="text-xs text-[#56635C] font-mono tabular-nums">
                      {room.deck.itemCount} custom items attached
                    </div>
                  </div>
                </div>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => onSelectDeck(null)}
                    className="rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#56635C] hover:text-[#18201C]"
                  >
                    Clear deck
                  </button>
                )}
              </div>
            ) : (
              <p className="mt-3 rounded-xl bg-[#F3F4F2] px-4 py-3 text-xs text-[#56635C]">
                Freehand mode active — Prompt Giver will type custom prompts directly in the text bar.
              </p>
            )}

            {isHost && customDecks.length > 0 && (
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {customDecks.map((d) => {
                  const active = room.deck?.id === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onSelectDeck(active ? null : d)}
                      className={`flex items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-[#1B4D3E] bg-[#E7F0EC]/50'
                          : 'border-[#D8DDD6] bg-white hover:border-[#1B4D3E]/40'
                      }`}
                    >
                      <CardImage
                        src={d.coverImage || d.items.find((i) => i.imageUrl)?.imageUrl}
                        alt={d.title}
                        emoji={d.items[0]?.emoji}
                        compact
                        className="h-10 w-10 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[#18201C]">
                          {d.title}
                        </div>
                        <div className="font-mono text-xs text-[#56635C] tabular-nums">
                          {d.items.length} items
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Seated Players & Prompt Giver Assignment */}
        <aside className="flex flex-col justify-between rounded-2xl border border-[#D8DDD6] bg-white p-6 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#18201C]">Players &amp; Roles</h2>
              <span className="font-mono text-xs text-[#56635C] tabular-nums">
                {room.players.length}/16
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#56635C]">
              {isHost
                ? 'Choose who gives the blind ranking prompts. Everyone else ranks the things they send.'
                : 'The host chooses who gives prompts for this round. Everyone else ranks them blind.'}
            </p>

            <ul className="mt-5 space-y-2.5">
              {room.players.map((p) => {
                const isMe = p.id === room.myPlayerId;
                return (
                  <li
                    key={p.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      p.isPromptGiver
                        ? 'border-[#1B4D3E] bg-[#E7F0EC]/50'
                        : 'border-[#EAECE8] bg-[#F8F9F7]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[#18201C]">
                            {p.name}
                          </span>
                          {p.isHost && (
                            <Crown className="h-3.5 w-3.5 shrink-0 text-[#B07D2B]" aria-label="Host" />
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[#56635C]">
                          {p.isPromptGiver ? (
                            <span className="font-semibold text-[#1B4D3E]">Prompt Giver</span>
                          ) : (
                            <span>Ranker</span>
                          )}
                          {isMe && ' · You'}
                          {!p.connected && ' · Reconnecting'}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isHost && !p.isPromptGiver && (
                          <button
                            type="button"
                            onClick={() => onSetPromptGiver(p.id)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#D8DDD6] bg-white px-2.5 py-1 text-xs font-medium text-[#18201C] transition-colors hover:border-[#1B4D3E] hover:text-[#1B4D3E] whitespace-nowrap"
                          >
                            <Megaphone className="h-3 w-3" />
                            Give Prompts
                          </button>
                        )}
                        {p.isPromptGiver && (
                          <Megaphone
                            className="h-4 w-4 text-[#1B4D3E]"
                            aria-label="Selected Prompt Giver"
                          />
                        )}
                        {isHost && !isMe && (
                          <button
                            type="button"
                            onClick={() => onKickPlayer(p.id)}
                            title={`Remove ${p.name}`}
                            aria-label={`Remove ${p.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#56635C] transition-colors hover:bg-[#FCECEB] hover:text-[#B83B32]"
                          >
                            <UserX className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="mt-6 space-y-3 border-t border-[#EAECE8] pt-5">
            {isHost ? (
              <>
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={onStartGame}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#143B2F] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                >
                  <Play className="h-4 w-4" />
                  Start Round {room.roundNumber + 1}
                </button>
                <p className="text-center text-xs text-[#56635C]">
                  {rankerCount < 1
                    ? `Share code ${room.code} so at least 1 other player can join and rank prompts.`
                    : `${promptGiver?.name ?? 'Prompt Giver'} will send prompts live to ${rankerCount} ${
                        rankerCount === 1 ? 'ranker' : 'rankers'
                      }.`}
                </p>
              </>
            ) : (
              <div className="rounded-xl bg-[#F3F4F2] p-4 text-center text-sm text-[#56635C]">
                Waiting for the host to start Round {room.roundNumber + 1}...
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
