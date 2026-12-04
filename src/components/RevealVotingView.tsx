import { useMemo, useState } from 'react';
import {
  Check,
  Crown,
  Eye,
  MessageSquare,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PublicRoomState } from '../shared/types.ts';
import { CardImage } from './CardImage.tsx';

interface RevealVotingViewProps {
  room: PublicRoomState;
  onCastVote: (targetPlayerId: string) => void;
  onFinalizeVoting: () => void;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
  onOpenChat: () => void;
  unreadChatCount: number;
  muted: boolean;
  onToggleMute: () => void;
  errorMessage: string | null;
}

export function RevealVotingView({
  room,
  onCastVote,
  onFinalizeVoting,
  onPlayAgain,
  onReturnToLobby,
  onOpenChat,
  unreadChatCount,
  muted,
  onToggleMute,
  errorMessage,
}: RevealVotingViewProps) {
  const [highlightConsensus, setHighlightConsensus] = useState(true);

  const boards = room.revealedBoards ?? [];
  const isHost = room.myPlayerId === room.hostId;
  const isResults = room.phase === 'RESULTS';
  const isSingleRankerReveal = boards.length <= 1;
  const myVoteTargetId = room.privateView.myVoteTargetId;
  const promptGiver = room.players.find((p) => p.id === room.promptGiverId);
  const topicText = room.settings.topic.trim();

  const votedCount = room.players.filter((p) => p.hasVoted).length;
  const connectedCount = room.players.filter((p) => p.connected).length;

  const exactSlotMatches = useMemo(() => {
    const slotItemCounts = new Map<string, number>();
    for (const board of boards) {
      board.slots.forEach((item, idx) => {
        if (!item) return;
        const key = `${idx}:${item.id}`;
        slotItemCounts.set(key, (slotItemCounts.get(key) ?? 0) + 1);
      });
    }
    const matched = new Set<string>();
    for (const [key, count] of slotItemCounts.entries()) {
      if (count >= 2) matched.add(key);
    }
    return matched;
  }, [boards]);

  const winnerNames = useMemo(() => {
    if (!isResults || room.winnerIds.length === 0) return [];
    return room.winnerIds
      .map((id) => room.players.find((p) => p.id === id)?.name)
      .filter((name): name is string => Boolean(name));
  }, [isResults, room.winnerIds, room.players]);

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 sm:py-8">
      {/* Phase Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D8DDD6] pb-5">
        <div>
          <p className="text-xs font-medium text-[#56635C]">
            Room {room.code} <span aria-hidden="true">·</span> Round {room.roundNumber}{' '}
            <span aria-hidden="true">·</span> Prompts by{' '}
            <strong className="text-[#18201C]">{promptGiver?.name ?? 'Prompt Giver'}</strong>
            {topicText && (
              <>
                {' '}
                <span aria-hidden="true">·</span> Topic:{' '}
                <strong className="text-[#18201C]">{topicText}</strong>
              </>
            )}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#18201C]">
            {isSingleRankerReveal
              ? topicText
                ? `${topicText} — Final Reveal`
                : 'Final Blind Ranking Reveal'
              : isResults
              ? 'Round Results'
              : 'Side-by-Side Reveal & Voting'}
          </h1>
          {!isSingleRankerReveal && !isResults && (
            <p className="mt-1 text-sm text-[#56635C]">
              Compare every ranker&apos;s blind list and vote for the best ranking.{' '}
              <span className="font-mono tabular-nums font-medium text-[#18201C]">
                {votedCount}/{Math.max(1, connectedCount)} voted
              </span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {boards.length > 1 && (
            <button
              type="button"
              onClick={() => setHighlightConsensus((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                highlightConsensus
                  ? 'border-[#1B4D3E] bg-[#E7F0EC] text-[#1B4D3E]'
                  : 'border-[#D8DDD6] bg-white text-[#56635C] hover:text-[#18201C]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {highlightConsensus ? 'Matches highlighted' : 'Highlight matches'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3.5 py-2 text-xs font-semibold text-[#18201C] hover:border-[#1B4D3E]/50 hover:bg-[#E7F0EC]/45 whitespace-nowrap"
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
            className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#D8DDD6] bg-white px-2.5 text-[#56635C] hover:text-[#18201C]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {!isResults && isHost && (
            <button
              type="button"
              onClick={onFinalizeVoting}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1B4D3E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143B2F] whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5" />
              Reveal Winner Now
            </button>
          )}

          {isResults && isHost && (
            <>
              <button
                type="button"
                onClick={onPlayAgain}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1B4D3E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143B2F] whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Play Another Round
              </button>
              <button
                type="button"
                onClick={onReturnToLobby}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-4 py-2 text-xs font-medium text-[#18201C] hover:bg-[#F3F4F2] whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Lobby &amp; Settings
              </button>
            </>
          )}
        </div>
      </div>

      {/* Winner Banner */}
      {isResults && !isSingleRankerReveal && (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#B07D2B]/35 bg-[#F7F1E3] p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#B07D2B] text-white">
              <Crown className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#8A611C]">
                {winnerNames.length > 1 ? 'Round Co-Champions' : 'Round Winner'}
              </p>
              <h2 className="font-display text-2xl font-bold text-[#18201C]">
                {winnerNames.length > 0 ? winnerNames.join(' & ') : 'No votes cast this round'}
              </h2>
            </div>
          </div>

          {!isHost && (
            <p className="text-sm text-[#56635C]">
              Waiting for the host to start another round or pick a new Prompt Giver in the lobby.
            </p>
          )}
        </section>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-[#B83B32]/30 bg-[#FCECEB] px-4 py-2.5 text-sm font-medium text-[#8C2821]"
        >
          {errorMessage}
        </div>
      )}

      {/* Side-by-Side Boards Grid */}
      <section
        className={`mt-6 grid gap-5 ${
          boards.length === 1
            ? 'mx-auto max-w-xl grid-cols-1'
            : boards.length === 2
            ? 'grid-cols-1 md:grid-cols-2'
            : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
        }`}
      >
        {boards.map((board) => {
          const isMe = board.playerId === room.myPlayerId;
          const isWinner = isResults && !isSingleRankerReveal && room.winnerIds.includes(board.playerId);
          const isMyVote = myVoteTargetId === board.playerId;
          const canVoteForThis = !isResults && (room.settings.allowSelfVote || !isMe);

          return (
            <article
              key={board.playerId}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-5 transition-colors ${
                isWinner
                  ? 'border-[#B07D2B] ring-2 ring-[#B07D2B]/20'
                  : isMyVote
                  ? 'border-[#1B4D3E] ring-2 ring-[#1B4D3E]/15'
                  : 'border-[#D8DDD6]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3 border-b border-[#EAECE8] pb-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-display text-lg font-bold text-[#18201C]">
                        {board.playerName}
                      </h3>
                      {isWinner && <Crown className="h-4 w-4 shrink-0 text-[#B07D2B]" />}
                    </div>
                    <p className="text-xs text-[#56635C]">
                      {isMe ? 'Your board' : 'Ranker board'}
                      {isResults && !isSingleRankerReveal && (
                        <>
                          {' '}
                          <span aria-hidden="true">·</span>{' '}
                          <span className="font-mono tabular-nums font-semibold text-[#18201C]">
                            {board.votesReceived}{' '}
                            {board.votesReceived === 1 ? 'vote' : 'votes'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {!isResults && (
                    <button
                      type="button"
                      disabled={!canVoteForThis}
                      onClick={() => onCastVote(board.playerId)}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        isMyVote
                          ? 'bg-[#1B4D3E] text-white'
                          : canVoteForThis
                          ? 'border border-[#D8DDD6] bg-[#F8F9F7] text-[#18201C] hover:border-[#1B4D3E] hover:bg-[#E7F0EC] hover:text-[#1B4D3E]'
                          : 'cursor-not-allowed border border-[#EAECE8] bg-[#F8F9F7] text-[#8B9790]'
                      }`}
                    >
                      {isMyVote ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Voted
                        </>
                      ) : canVoteForThis ? (
                        <>
                          <ThumbsUp className="h-3.5 w-3.5" />
                          Vote
                        </>
                      ) : (
                        'Your list'
                      )}
                    </button>
                  )}
                </div>

                <ol className="mt-3.5 space-y-2">
                  {board.slots.map((item, idx) => {
                    const rank = idx + 1;
                    const isConsensusMatch =
                      highlightConsensus && item && exactSlotMatches.has(`${idx}:${item.id}`);

                    return (
                      <li
                        key={rank}
                        className={`flex items-center gap-3 rounded-xl border p-2 ${
                          isConsensusMatch
                            ? 'border-[#1B4D3E]/35 bg-[#E7F0EC]/45'
                            : 'border-[#EAECE8] bg-[#F8F9F7]'
                        }`}
                      >
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md font-display text-sm font-bold tabular-nums ${
                            rank === 1
                              ? 'bg-[#F7F1E3] text-[#9A6A1D]'
                              : 'bg-[#EAECE8] text-[#18201C]'
                          }`}
                        >
                          #{rank}
                        </div>
                        {item ? (
                          <>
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
                                <div className="truncate text-xs text-[#56635C]">
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                            {isConsensusMatch && (
                              <span
                                title="Matched exact rank with another player"
                                className="pr-1 text-[11px] font-medium text-[#1B4D3E] whitespace-nowrap"
                              >
                                Match
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-[#7B8780]">Empty</span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>

              {isResults && !isSingleRankerReveal && board.votedByNames.length > 0 && (
                <div className="mt-4 border-t border-[#EAECE8] pt-3 text-xs text-[#56635C]">
                  Voted by:{' '}
                  <span className="font-medium text-[#18201C]">
                    {board.votedByNames.join(', ')}
                  </span>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
