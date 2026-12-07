import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FastForward,
  Hourglass,
  ImagePlus,
  Infinity as InfinityIcon,
  Megaphone,
  MessageSquare,
  Send,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { DeckItem, LiveRankerBoard, PublicRoomState } from '../shared/types.ts';
import { compressImageFile } from '../utils/deckStorage.ts';
import { CardImage } from './CardImage.tsx';

type CardRankStatus =
  | { kind: 'ranked'; rank: number }
  | { kind: 'skipped' }
  | { kind: 'choosing' }
  | { kind: 'none' };

function getRankerStatusForCard(
  board: LiveRankerBoard,
  cardId: string,
  currentPromptId: string | null
): CardRankStatus {
  const idx = board.slots.findIndex((slot) => slot?.id === cardId);
  if (idx !== -1) {
    return { kind: 'ranked', rank: idx + 1 };
  }
  if (board.skippedCardIds.includes(cardId)) {
    return { kind: 'skipped' };
  }
  if (currentPromptId === cardId && board.awaitingCurrentPrompt && !board.finished) {
    return { kind: 'choosing' };
  }
  return { kind: 'none' };
}

interface PlayingViewProps {
  room: PublicRoomState;
  onSendPrompt: (payload: {
    label: string;
    subtitle?: string;
    emoji?: string;
    imageUrl?: string;
  }) => Promise<boolean>;
  onPlaceCard: (slotIndex: number) => void;
  onSkipCard: () => void;
  onSwapSlots: (indexA: number, indexB: number) => void;
  onForceReveal: () => void;
  onReturnToLobby: () => void;
  onOpenChat: () => void;
  unreadChatCount: number;
  muted: boolean;
  onToggleMute: () => void;
  errorMessage: string | null;
}

export function PlayingView({
  room,
  onSendPrompt,
  onPlaceCard,
  onSkipCard,
  onSwapSlots,
  onForceReveal,
  onReturnToLobby,
  onOpenChat,
  unreadChatCount,
  muted,
  onToggleMute,
  errorMessage,
}: PlayingViewProps) {
  const [swapMode, setSwapMode] = useState(false);
  const [firstSwapSlot, setFirstSwapSlot] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const [promptText, setPromptText] = useState('');
  const [promptSubtitle, setPromptSubtitle] = useState('');
  const [promptEmoji, setPromptEmoji] = useState('');
  const [promptImageUrl, setPromptImageUrl] = useState('');
  const [showExtras, setShowExtras] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [showHostLiveBoards, setShowHostLiveBoards] = useState(true);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const promptInputRef = useRef<HTMLInputElement | null>(null);

  const me = room.players.find((p) => p.id === room.myPlayerId);
  const promptGiver = room.players.find((p) => p.id === room.promptGiverId);
  const rankers = room.players.filter((p) => !p.isPromptGiver);
  const liveBoards = room.privateView.liveRankerBoards ?? [];

  const isHost = room.myPlayerId === room.hostId;
  const isPromptGiver = room.myPlayerId === room.promptGiverId;

  const activeCard = room.privateView.activeCard;
  const slots = room.privateView.slots;
  const filledCount = slots.filter(Boolean).length;
  const isFinished = Boolean(me?.finished);

  const canSkip = !isPromptGiver && !isFinished && Boolean(activeCard) && (me?.skipsLeft ?? 0) > 0;
  const canSwap = !isPromptGiver && (me?.swapsLeft ?? 0) > 0 && filledCount >= 2;
  const topicText = room.settings.topic.trim();
  const otherRankerBoards = liveBoards.filter((b) => b.playerId !== room.myPlayerId);

  useEffect(() => {
    if (isPromptGiver && room.canSendNextPrompt) {
      promptInputRef.current?.focus();
    }
  }, [isPromptGiver, room.canSendNextPrompt, room.promptNumber]);

  useEffect(() => {
    const deadline = room.privateView.turnDeadline;
    if (!deadline || isFinished || isPromptGiver) {
      setSecondsLeft(null);
      return;
    }

    const update = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [room.privateView.turnDeadline, isFinished, isPromptGiver]);

  useEffect(() => {
    if (!canSwap && swapMode) {
      setSwapMode(false);
      setFirstSwapSlot(null);
    }
  }, [canSwap, swapMode]);

  useEffect(() => {
    if (isPromptGiver || isFinished || swapMode || !activeCard) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      let idx: number | null = null;
      if (e.key >= '1' && e.key <= '9') {
        idx = Number(e.key) - 1;
      } else if (e.key === '0') {
        idx = 9;
      }

      if (idx !== null && idx < slots.length && slots[idx] === null) {
        e.preventDefault();
        onPlaceCard(idx);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPromptGiver, isFinished, swapMode, activeCard, slots, onPlaceCard]);

  const handleSlotClick = (index: number) => {
    if (isPromptGiver) return;
    if (swapMode) {
      if (!slots[index]) return;
      if (firstSwapSlot === null) {
        setFirstSwapSlot(index);
      } else if (firstSwapSlot === index) {
        setFirstSwapSlot(null);
      } else {
        onSwapSlots(firstSwapSlot, index);
        setSwapMode(false);
        setFirstSwapSlot(null);
      }
      return;
    }

    if (!isFinished && activeCard && slots[index] === null) {
      onPlaceCard(index);
    }
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingImage(true);
    setLocalError(null);
    try {
      const compressed = await compressImageFile(file);
      setPromptImageUrl(compressed);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmitPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room.canSendNextPrompt || sending) return;
    const label = promptText.trim();
    if (!label) {
      setLocalError('Type something in the prompt bar first.');
      return;
    }

    setLocalError(null);
    setSending(true);
    const ok = await onSendPrompt({
      label,
      subtitle: promptSubtitle.trim() || undefined,
      emoji: promptEmoji.trim() || undefined,
      imageUrl: promptImageUrl.trim() || undefined,
    });
    setSending(false);
    if (ok) {
      setPromptText('');
      setPromptSubtitle('');
      setPromptEmoji('');
      setPromptImageUrl('');
    }
  };

  const handleQuickSendDeckItem = async (item: DeckItem) => {
    if (!room.canSendNextPrompt || sending) return;
    setLocalError(null);
    setSending(true);
    await onSendPrompt({
      label: item.label,
      subtitle: item.subtitle,
      emoji: item.emoji,
      imageUrl: item.imageUrl,
    });
    setSending(false);
  };

  const usedLabels = new Set(room.promptHistory.map((p) => p.label.toLowerCase()));
  const suggestions = (room.privateView.deckSuggestions ?? []).filter(
    (item) => !usedLabels.has(item.label.toLowerCase())
  );

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">
      {/* Unobtrusive Game HUD Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D8DDD6] pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#56635C]">
            <span>Room {room.code}</span>
            <span aria-hidden="true">·</span>
            <span>Round {room.roundNumber}</span>
            <span aria-hidden="true">·</span>
            <span>
              Prompt Giver: <strong className="text-[#18201C]">{promptGiver?.name ?? '—'}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {room.promptNumber} {room.promptNumber === 1 ? 'prompt' : 'prompts'} sent
            </span>
          </div>
          <h1 className="mt-0.5 font-display text-2xl font-bold text-[#18201C]">
            {topicText
              ? topicText
              : isPromptGiver
              ? 'Send Blind Ranking Prompts'
              : `Blind Rank #1 to #${room.settings.slotCount}`}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-medium tabular-nums ${
              secondsLeft !== null && secondsLeft <= 5
                ? 'border-[#B83B32]/40 bg-[#FCECEB] text-[#8C2821]'
                : 'border-[#D8DDD6] bg-white text-[#18201C]'
            }`}
          >
            {room.settings.timerSeconds === null ? (
              <>
                <InfinityIcon className="h-3.5 w-3.5 text-[#1B4D3E]" />
                <span>Infinite time</span>
              </>
            ) : (
              <>
                <Clock className="h-3.5 w-3.5 text-[#1B4D3E]" />
                <span>
                  {isPromptGiver
                    ? `${room.settings.timerSeconds}s/prompt`
                    : secondsLeft !== null
                    ? `${secondsLeft}s left`
                    : 'Waiting'}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-semibold text-[#18201C] hover:border-[#1B4D3E]/50 hover:bg-[#E7F0EC]/45 whitespace-nowrap"
          >
            <MessageSquare className="h-3.5 w-3.5 text-[#1B4D3E]" />
            <span>Chat</span>
            {unreadChatCount > 0 && (
              <span className="font-mono text-[#1B4D3E] tabular-nums">({unreadChatCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#D8DDD6] bg-white px-2.5 text-[#56635C] hover:text-[#18201C]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {(isHost || isPromptGiver) && (
            <button
              type="button"
              onClick={onForceReveal}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#18201C] hover:bg-[#F3F4F2] whitespace-nowrap"
            >
              <FastForward className="h-3.5 w-3.5 text-[#1B4D3E]" />
              End &amp; Reveal
            </button>
          )}

          {isHost && (
            <button
              type="button"
              onClick={onReturnToLobby}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#56635C] hover:text-[#18201C] whitespace-nowrap"
            >
              Lobby
            </button>
          )}
        </div>
      </div>

      {/* Live Rankers Progress Strip */}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-[#D8DDD6] bg-white px-4 py-2.5 text-xs">
        <span className="font-medium text-[#56635C]">Rankers</span>
        {rankers.map((p) => (
          <div key={p.id} className="flex items-center gap-1.5">
            <span className={`font-semibold ${p.id === room.myPlayerId ? 'text-[#1B4D3E]' : 'text-[#18201C]'}`}>
              {p.name}
            </span>
            <span className="font-mono tabular-nums text-[#56635C]">
              {p.finished
                ? 'Done'
                : p.awaitingCurrentPrompt
                ? `Placing (${p.placedCount}/${room.settings.slotCount})`
                : `Ready (${p.placedCount}/${room.settings.slotCount})`}
            </span>
          </div>
        ))}
      </div>

      {(errorMessage || localError) && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-[#B83B32]/30 bg-[#FCECEB] px-4 py-2.5 text-sm font-medium text-[#8C2821]"
        >
          {localError || errorMessage}
        </div>
      )}

      {/* PROMPT GIVER VIEW */}
      {isPromptGiver ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="space-y-6 lg:col-span-7">
            <section className="card-table-grid rounded-2xl border border-[#D8DDD6] bg-[#EAECE8] p-5 sm:p-6">
              <div className="rounded-2xl border border-[#D8DDD6] bg-white p-5 sm:p-6 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-[#1B4D3E]" />
                    <h2 className="font-display text-xl font-bold text-[#18201C]">
                      {room.canSendNextPrompt
                        ? `Give Prompt #${room.promptNumber + 1}`
                        : `Prompt #${room.promptNumber} Live`}
                    </h2>
                  </div>
                  <span className="text-xs font-medium text-[#56635C]">
                    {room.canSendNextPrompt ? 'Rankers are waiting' : 'Rankers are placing...'}
                  </span>
                </div>

                <form onSubmit={handleSubmitPrompt} className="mt-4 space-y-3">
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      ref={promptInputRef}
                      type="text"
                      maxLength={80}
                      disabled={!room.canSendNextPrompt || sending}
                      value={promptText}
                      onChange={(e) => setPromptText(e.target.value)}
                      placeholder={
                        room.canSendNextPrompt
                          ? topicText
                            ? `Type a "${topicText}" prompt for them to rank...`
                            : 'Type anything for them to blind rank...'
                          : 'Waiting for rankers to lock in the current prompt...'
                      }
                      className="min-h-[48px] flex-1 rounded-xl border border-[#D8DDD6] bg-[#F8F9F7] px-4 py-2.5 text-base font-medium text-[#18201C] placeholder:font-normal placeholder:text-[#7B8780] focus:border-[#1B4D3E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]/20 disabled:cursor-not-allowed disabled:opacity-65"
                    />
                    <button
                      type="submit"
                      disabled={!room.canSendNextPrompt || sending || !promptText.trim()}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#143B2F] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                    >
                      <Send className="h-4 w-4" />
                      {sending ? 'Sending...' : 'Send Prompt'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setShowExtras((v) => !v)}
                      className="text-xs font-medium text-[#1B4D3E] hover:underline"
                    >
                      {showExtras
                        ? 'Hide note, emoji & photo options'
                        : '+ Add optional note, emoji, or photo'}
                    </button>
                    {promptImageUrl && (
                      <span className="text-xs font-medium text-[#1B4D3E]">Photo attached</span>
                    )}
                  </div>

                  {showExtras && (
                    <div className="grid gap-3 rounded-xl border border-[#EAECE8] bg-[#F8F9F7] p-3.5 sm:grid-cols-12">
                      <div className="sm:col-span-6">
                        <label className="block text-xs font-medium text-[#56635C]">
                          Short subtitle / note
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          disabled={!room.canSendNextPrompt}
                          value={promptSubtitle}
                          onChange={(e) => setPromptSubtitle(e.target.value)}
                          placeholder="e.g. Only the crispy burnt edges"
                          className="mt-1 w-full min-h-[38px] rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs text-[#18201C] focus:border-[#1B4D3E] focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#56635C]">Emoji</label>
                        <input
                          type="text"
                          maxLength={8}
                          disabled={!room.canSendNextPrompt}
                          value={promptEmoji}
                          onChange={(e) => setPromptEmoji(e.target.value)}
                          placeholder="🔥"
                          className="mt-1 w-full min-h-[38px] rounded-lg border border-[#D8DDD6] bg-white px-2 py-1.5 text-center text-sm text-[#18201C] focus:border-[#1B4D3E] focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-xs font-medium text-[#56635C]">Photo</label>
                        <div className="mt-1 flex gap-1.5">
                          <input
                            ref={photoInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              void handlePhotoUpload(e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                          <button
                            type="button"
                            disabled={!room.canSendNextPrompt || uploadingImage}
                            onClick={() => photoInputRef.current?.click()}
                            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-2.5 text-xs font-medium text-[#18201C] hover:bg-[#F3F4F2] disabled:opacity-50"
                          >
                            <ImagePlus className="h-3.5 w-3.5 text-[#1B4D3E]" />
                            {uploadingImage ? 'Loading...' : promptImageUrl ? 'Replace' : 'Upload'}
                          </button>
                          {promptImageUrl && (
                            <button
                              type="button"
                              onClick={() => setPromptImageUrl('')}
                              aria-label="Remove attached photo"
                              className="flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[#D8DDD6] bg-white text-[#56635C] hover:text-[#B83B32]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </form>

                {room.currentPrompt && (
                  <div className="mt-4 rounded-xl border border-[#1B4D3E]/25 bg-[#E7F0EC]/45 p-3.5">
                    <div className="flex items-center gap-3.5">
                      <CardImage
                        src={room.currentPrompt.imageUrl}
                        alt={room.currentPrompt.label}
                        emoji={room.currentPrompt.emoji}
                        compact
                        className="h-12 w-12 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#1B4D3E]">
                          {room.canSendNextPrompt
                            ? `Prompt #${room.promptNumber} ranked`
                            : `Currently on the table · Prompt #${room.promptNumber}`}
                        </p>
                        <p className="truncate font-display text-base font-bold text-[#18201C]">
                          {room.currentPrompt.label}
                        </p>
                        {room.currentPrompt.subtitle && (
                          <p className="truncate text-xs text-[#56635C]">
                            {room.currentPrompt.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    {liveBoards.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-[#1B4D3E]/15 pt-3">
                        {liveBoards.map((board) => {
                          const status = getRankerStatusForCard(
                            board,
                            room.currentPrompt!.id,
                            room.currentPrompt!.id
                          );
                          return (
                            <div
                              key={board.playerId}
                              className="inline-flex items-center gap-2 rounded-lg border border-[#D8DDD6] bg-white px-2.5 py-1.5 text-xs"
                            >
                              <span className="font-semibold text-[#18201C]">
                                {board.playerName}
                              </span>
                              {status.kind === 'ranked' ? (
                                <span
                                  className={`rounded px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums ${
                                    status.rank === 1
                                      ? 'bg-[#F7F1E3] text-[#9A6A1D]'
                                      : 'bg-[#E7F0EC] text-[#1B4D3E]'
                                  }`}
                                >
                                  #{status.rank}
                                </span>
                              ) : status.kind === 'skipped' ? (
                                <span className="font-medium text-[#7B8780]">Skipped</span>
                              ) : status.kind === 'choosing' ? (
                                <span className="font-medium text-[#56635C]">Choosing...</span>
                              ) : (
                                <span className="text-[#7B8780]">—</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Quick-Pick Suggestions if a custom deck was attached */}
            {room.deck && suggestions.length > 0 && (
              <section className="rounded-2xl border border-[#D8DDD6] bg-white p-5 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#18201C]">
                      Or send from {room.deck.title}
                    </h3>
                    <p className="text-xs text-[#56635C]">
                      Click any saved item below to deal it directly to the rankers.
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#56635C] tabular-nums">
                    {suggestions.length} left
                  </span>
                </div>

                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {suggestions.slice(0, 12).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!room.canSendNextPrompt || sending}
                      onClick={() => void handleQuickSendDeckItem(item)}
                      className="flex items-center gap-2.5 rounded-xl border border-[#EAECE8] bg-[#F8F9F7] p-2.5 text-left transition-colors hover:border-[#1B4D3E]/50 hover:bg-[#E7F0EC]/40 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <CardImage
                        src={item.imageUrl}
                        alt={item.label}
                        emoji={item.emoji}
                        compact
                        className="h-9 w-9 shrink-0 rounded-md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[#18201C]">
                          {item.label}
                        </div>
                        {item.subtitle && (
                          <div className="truncate text-xs text-[#56635C]">{item.subtitle}</div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>

          <div className="space-y-6 lg:col-span-5">
            <section className="rounded-2xl border border-[#D8DDD6] bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-[#18201C]">
                  Live Ranker Boards
                </h2>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4D3E]">
                  <Eye className="h-3.5 w-3.5" />
                  Live
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#56635C]">
                You can watch every placement live. Rankers still cannot see each other&apos;s
                boards until reveal.
              </p>

              <div className="mt-4 space-y-4">
                {liveBoards.map((board) => (
                  <div
                    key={board.playerId}
                    className="rounded-xl border border-[#EAECE8] bg-[#F8F9F7] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[#18201C]">
                          {board.playerName}
                        </div>
                        <div className="text-xs text-[#56635C]">
                          {board.finished
                            ? 'Board complete'
                            : board.awaitingCurrentPrompt
                            ? 'Choosing a slot now...'
                            : 'Waiting for your next prompt'}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#1B4D3E] tabular-nums shrink-0">
                        {board.placedCount}/{room.settings.slotCount}
                      </span>
                    </div>

                    <ol className="space-y-1.5">
                      {board.slots.map((slotCard, idx) => {
                        const rank = idx + 1;
                        const isLatest =
                          Boolean(slotCard) &&
                          Boolean(room.currentPrompt) &&
                          slotCard?.id === room.currentPrompt?.id;
                        return (
                          <li
                            key={rank}
                            className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                              isLatest
                                ? 'border-[#1B4D3E]/45 bg-[#E7F0EC]/65'
                                : slotCard
                                ? 'border-[#D8DDD6] bg-white'
                                : 'border-dashed border-[#D8DDD6] bg-white/50'
                            }`}
                          >
                            <span
                              className={`flex h-6 w-7 shrink-0 items-center justify-center rounded font-mono text-[11px] font-bold tabular-nums ${
                                rank === 1 && slotCard
                                  ? 'bg-[#F7F1E3] text-[#9A6A1D]'
                                  : slotCard
                                  ? 'bg-[#1B4D3E] text-white'
                                  : 'bg-[#EAECE8] text-[#7B8780]'
                              }`}
                            >
                              #{rank}
                            </span>
                            {slotCard ? (
                              <span className="min-w-0 flex-1 truncate font-medium text-[#18201C]">
                                {slotCard.emoji ? `${slotCard.emoji} ` : ''}
                                {slotCard.label}
                              </span>
                            ) : (
                              <span className="text-[#8B968F]">Open</span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-[#D8DDD6] bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#18201C]">Prompts You Sent</h2>
                <span className="font-mono text-xs text-[#56635C] tabular-nums">
                  {room.promptHistory.length}
                </span>
              </div>

              {room.promptHistory.length === 0 ? (
                <p className="mt-3 rounded-xl bg-[#F3F4F2] p-4 text-xs text-[#56635C]">
                  Nothing sent yet—type your first thing in the prompt bar to kick off the round!
                </p>
              ) : (
                <ol className="mt-3 space-y-2">
                  {[...room.promptHistory].reverse().map((item, idx) => {
                    const num = room.promptHistory.length - idx;
                    return (
                      <li
                        key={item.id}
                        className="rounded-xl border border-[#EAECE8] bg-[#F8F9F7] p-2.5"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#EAECE8] font-mono text-xs font-semibold text-[#56635C] tabular-nums">
                            {num}
                          </span>
                          <CardImage
                            src={item.imageUrl}
                            alt={item.label}
                            emoji={item.emoji}
                            compact
                            className="h-8 w-8 shrink-0 rounded-md"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-[#18201C]">
                              {item.label}
                            </div>
                            {item.subtitle && (
                              <div className="truncate text-xs text-[#56635C]">{item.subtitle}</div>
                            )}
                          </div>
                        </div>

                        {liveBoards.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[#EAECE8] pt-2 pl-10">
                            {liveBoards.map((board) => {
                              const status = getRankerStatusForCard(
                                board,
                                item.id,
                                room.currentPrompt?.id ?? null
                              );
                              return (
                                <span
                                  key={board.playerId}
                                  className="inline-flex items-center gap-1 rounded border border-[#D8DDD6] bg-white px-2 py-0.5 text-[11px]"
                                >
                                  <span className="font-medium text-[#56635C]">
                                    {board.playerName}
                                  </span>
                                  {status.kind === 'ranked' ? (
                                    <span
                                      className={`font-mono font-bold tabular-nums ${
                                        status.rank === 1 ? 'text-[#9A6A1D]' : 'text-[#1B4D3E]'
                                      }`}
                                    >
                                      #{status.rank}
                                    </span>
                                  ) : status.kind === 'skipped' ? (
                                    <span className="text-[#7B8780]">Skipped</span>
                                  ) : status.kind === 'choosing' ? (
                                    <span className="text-[#56635C]">…</span>
                                  ) : (
                                    <span className="text-[#8B968F]">—</span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        </div>
      ) : (
        /* RANKER VIEW */
        <div className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="lg:sticky lg:top-24 lg:col-span-5">
            <div className="card-table-grid rounded-2xl border border-[#D8DDD6] bg-[#EAECE8] p-5 sm:p-6">
              {isFinished ? (
                <div className="rounded-2xl border border-[#D8DDD6] bg-white p-6 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-[#1B4D3E]" />
                  <h2 className="mt-3 font-display text-2xl font-bold text-[#18201C]">
                    Your ranking is locked
                  </h2>
                  <p className="mt-1.5 text-sm text-[#56635C]">
                    Waiting for everyone else to fill their final slots before the side-by-side
                    reveal.
                  </p>
                  {canSwap && (
                    <button
                      type="button"
                      onClick={() => {
                        setSwapMode((prev) => !prev);
                        setFirstSwapSlot(null);
                      }}
                      className={`mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors ${
                        swapMode
                          ? 'border-[#1B4D3E] bg-[#1B4D3E] text-white'
                          : 'border-[#D8DDD6] bg-[#F8F9F7] text-[#18201C] hover:border-[#1B4D3E]/50'
                      }`}
                    >
                      <ArrowLeftRight className="h-4 w-4" />
                      {swapMode ? 'Cancel swap' : `Use remaining swap (${me?.swapsLeft})`}
                    </button>
                  )}
                </div>
              ) : activeCard ? (
                <div>
                  <div className="flex items-center justify-between text-xs text-[#56635C]">
                    <span className="font-medium text-[#18201C]">
                      Prompt #{room.promptNumber} from {promptGiver?.name ?? 'Prompt Giver'}
                    </span>
                    <span className="font-mono tabular-nums">
                      Slot {filledCount + 1} of {room.settings.slotCount}
                    </span>
                  </div>

                  <div
                    key={activeCard.id}
                    className="mt-3 overflow-hidden rounded-2xl border border-[#D8DDD6] bg-white shadow-sm transition-transform duration-150"
                  >
                    <CardImage
                      src={activeCard.imageUrl}
                      alt={activeCard.label}
                      emoji={activeCard.emoji}
                      className="h-56 w-full sm:h-64"
                    />
                    <div className="p-5">
                      <h2 className="font-display text-2xl font-bold leading-snug text-[#18201C]">
                        {activeCard.label}
                      </h2>
                      {activeCard.subtitle && (
                        <p className="mt-1.5 text-sm leading-relaxed text-[#56635C]">
                          {activeCard.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  <p className="mt-3 text-center text-xs text-[#56635C]">
                    {swapMode
                      ? firstSwapSlot === null
                        ? 'Select the first filled slot on your ladder to swap.'
                        : `Pick a second filled slot to trade with #${firstSwapSlot + 1}.`
                      : `Click an empty slot (or press keys 1–${room.settings.slotCount === 10 ? '0' : room.settings.slotCount}) to place this prompt.`}
                  </p>

                  {(room.settings.maxSkips > 0 || room.settings.maxSwaps > 0) && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {room.settings.maxSkips > 0 && (
                        <button
                          type="button"
                          disabled={!canSkip || swapMode}
                          onClick={onSkipCard}
                          className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#D8DDD6] bg-white px-3.5 py-2 text-xs font-semibold text-[#18201C] transition-colors hover:border-[#1B4D3E]/50 hover:bg-[#F8F9F7] disabled:opacity-45 whitespace-nowrap"
                        >
                          <SkipForward className="h-4 w-4 text-[#1B4D3E]" />
                          Skip Prompt
                          <span className="font-mono text-[#56635C] tabular-nums">
                            ({me?.skipsLeft ?? 0})
                          </span>
                        </button>
                      )}

                      {room.settings.maxSwaps > 0 && (
                        <button
                          type="button"
                          disabled={!canSwap}
                          onClick={() => {
                            setSwapMode((prev) => !prev);
                            setFirstSwapSlot(null);
                          }}
                          className={`flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-45 whitespace-nowrap ${
                            swapMode
                              ? 'border-[#1B4D3E] bg-[#1B4D3E] text-white'
                              : 'border-[#D8DDD6] bg-white text-[#18201C] hover:border-[#1B4D3E]/50 hover:bg-[#F8F9F7]'
                          }`}
                        >
                          <ArrowLeftRight className="h-4 w-4" />
                          {swapMode ? 'Cancel Swap' : 'Swap Slots'}
                          <span className="font-mono opacity-80 tabular-nums">
                            ({me?.swapsLeft ?? 0})
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-[#D8DDD6] bg-white p-6 text-center">
                  <Hourglass className="mx-auto h-9 w-9 text-[#1B4D3E]" />
                  <h2 className="mt-3 font-display text-xl font-bold text-[#18201C]">
                    Waiting for {promptGiver?.name ?? 'Prompt Giver'}
                  </h2>
                  <p className="mt-1.5 text-sm text-[#56635C]">
                    {room.promptNumber === 0
                      ? 'They are typing the very first thing for you to blind rank.'
                      : 'They are typing the next prompt for the table. Your card will drop in automatically.'}
                  </p>
                  {canSwap && (
                    <button
                      type="button"
                      onClick={() => {
                        setSwapMode((prev) => !prev);
                        setFirstSwapSlot(null);
                      }}
                      className={`mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors ${
                        swapMode
                          ? 'border-[#1B4D3E] bg-[#1B4D3E] text-white'
                          : 'border-[#D8DDD6] bg-[#F8F9F7] text-[#18201C] hover:border-[#1B4D3E]/50'
                      }`}
                    >
                      <ArrowLeftRight className="h-4 w-4" />
                      {swapMode ? 'Cancel Swap' : `Swap Two Placed Slots (${me?.swapsLeft})`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#D8DDD6] bg-white p-5 sm:p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-4 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#18201C]">
                  {topicText ? `Ranking: ${topicText}` : 'Your Ranking Ladder'}
                </h2>
                <p className="text-xs text-[#56635C]">
                  #1 is your top pick <span aria-hidden="true">·</span> #{room.settings.slotCount} is
                  bottom of the list
                </p>
              </div>
              {swapMode && (
                <span className="text-xs font-semibold text-[#1B4D3E]">Swap mode active</span>
              )}
            </div>

            <ol className="space-y-2.5">
              {slots.map((card, idx) => {
                const rank = idx + 1;
                const isOpen = card === null;
                const isPlaceable = !swapMode && !isFinished && Boolean(activeCard) && isOpen;
                const isSwappable = swapMode && !isOpen;
                const isSelectedForSwap = swapMode && firstSwapSlot === idx;
                const isTopRank = rank === 1;

                return (
                  <li key={rank}>
                    <button
                      type="button"
                      disabled={!isPlaceable && !isSwappable}
                      onClick={() => handleSlotClick(idx)}
                      className={`group flex min-h-[64px] w-full items-center gap-3.5 rounded-xl border p-2.5 text-left transition-all duration-150 ${
                        isSelectedForSwap
                          ? 'border-[#1B4D3E] bg-[#E7F0EC] ring-2 ring-[#1B4D3E]/25'
                          : isSwappable
                          ? 'cursor-pointer border-[#1B4D3E]/50 bg-[#F8F9F7] hover:bg-[#E7F0EC]/60'
                          : isPlaceable
                          ? 'cursor-pointer border-dashed border-[#B7C2B9] bg-[#F8F9F7] hover:border-solid hover:border-[#1B4D3E] hover:bg-[#E7F0EC]/45'
                          : 'cursor-default border-[#D8DDD6] bg-white'
                      }`}
                    >
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg font-display text-lg font-bold tabular-nums ${
                          isTopRank
                            ? card
                              ? 'bg-[#F7F1E3] text-[#9A6A1D]'
                              : 'bg-[#F7F1E3]/70 text-[#B07D2B]'
                            : card
                            ? 'bg-[#1B4D3E] text-white'
                            : 'bg-[#EAECE8] text-[#56635C] group-hover:bg-[#1B4D3E] group-hover:text-white'
                        }`}
                      >
                        #{rank}
                      </div>

                      {card ? (
                        <>
                          <CardImage
                            src={card.imageUrl}
                            alt={card.label}
                            emoji={card.emoji}
                            compact
                            className="h-11 w-11 shrink-0 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-[#18201C]">
                              {card.label}
                            </div>
                            {card.subtitle && (
                              <div className="truncate text-xs text-[#56635C]">{card.subtitle}</div>
                            )}
                          </div>
                          {isSwappable && (
                            <span className="pr-2 text-xs font-medium text-[#1B4D3E] whitespace-nowrap">
                              {isSelectedForSwap ? 'Selected' : 'Pick to swap'}
                            </span>
                          )}
                        </>
                      ) : (
                        <div className="flex flex-1 items-center justify-between pr-2">
                          <span className="text-sm font-medium text-[#56635C] group-hover:text-[#1B4D3E]">
                            {isPlaceable
                              ? `Place "${activeCard?.label}" at #${rank}`
                              : `Open slot #${rank}`}
                          </span>
                          {isPlaceable && rank <= 10 && (
                            <span className="hidden font-mono text-xs text-[#7B8780] sm:inline">
                              Key {rank === 10 ? '0' : rank}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          {isHost && otherRankerBoards.length > 0 && (
            <section className="rounded-2xl border border-[#D8DDD6] bg-white p-5 sm:p-6 lg:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#18201C]">
                    Host Live View — Other Players&apos; Rankings
                  </h2>
                  <p className="text-xs text-[#56635C]">
                    {room.currentPrompt
                      ? `Latest card: "${room.currentPrompt.label}"`
                      : 'Updates live as players rank each prompt.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHostLiveBoards((v) => !v)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-1.5 text-xs font-semibold text-[#18201C] hover:border-[#1B4D3E]/50"
                >
                  {showHostLiveBoards ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5 text-[#56635C]" />
                      Hide Boards
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 text-[#1B4D3E]" />
                      Show Boards
                    </>
                  )}
                </button>
              </div>

              {showHostLiveBoards && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {otherRankerBoards.map((board) => {
                    const currentStatus = room.currentPrompt
                      ? getRankerStatusForCard(
                          board,
                          room.currentPrompt.id,
                          room.currentPrompt.id
                        )
                      : null;
                    return (
                      <div
                        key={board.playerId}
                        className="rounded-xl border border-[#EAECE8] bg-[#F8F9F7] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2.5">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[#18201C]">
                              {board.playerName}
                            </div>
                            {currentStatus && room.currentPrompt && (
                              <div className="text-xs text-[#56635C]">
                                {currentStatus.kind === 'ranked'
                                  ? `Ranked latest card #${currentStatus.rank}`
                                  : currentStatus.kind === 'skipped'
                                  ? 'Skipped latest card'
                                  : currentStatus.kind === 'choosing'
                                  ? 'Choosing slot...'
                                  : `${board.placedCount}/${room.settings.slotCount} placed`}
                              </div>
                            )}
                          </div>
                          <span className="font-mono text-xs font-semibold text-[#1B4D3E] tabular-nums shrink-0">
                            {board.placedCount}/{room.settings.slotCount}
                          </span>
                        </div>

                        <ol className="space-y-1.5">
                          {board.slots.map((slotCard, idx) => {
                            const rank = idx + 1;
                            const isLatest =
                              Boolean(slotCard) &&
                              Boolean(room.currentPrompt) &&
                              slotCard?.id === room.currentPrompt?.id;
                            return (
                              <li
                                key={rank}
                                className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                                  isLatest
                                    ? 'border-[#1B4D3E]/45 bg-[#E7F0EC]/65'
                                    : slotCard
                                    ? 'border-[#D8DDD6] bg-white'
                                    : 'border-dashed border-[#D8DDD6] bg-white/50'
                                }`}
                              >
                                <span
                                  className={`flex h-6 w-7 shrink-0 items-center justify-center rounded font-mono text-[11px] font-bold tabular-nums ${
                                    rank === 1 && slotCard
                                      ? 'bg-[#F7F1E3] text-[#9A6A1D]'
                                      : slotCard
                                      ? 'bg-[#1B4D3E] text-white'
                                      : 'bg-[#EAECE8] text-[#7B8780]'
                                  }`}
                                >
                                  #{rank}
                                </span>
                                {slotCard ? (
                                  <span className="min-w-0 flex-1 truncate font-medium text-[#18201C]">
                                    {slotCard.emoji ? `${slotCard.emoji} ` : ''}
                                    {slotCard.label}
                                  </span>
                                ) : (
                                  <span className="text-[#8B968F]">Open</span>
                                )}
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
