import {
  DEFAULT_ROOM_SETTINGS,
  MAX_CHAT_MESSAGE_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_PLAYER_NAME_LENGTH,
  MAX_SUBTITLE_LENGTH,
  type ChatMessage,
  type Deck,
  type DeckItem,
  type LiveRankerBoard,
  type PublicPlayer,
  type PublicRoomState,
  type RevealedBoard,
  type RoomPhase,
  type RoomSettings,
  type SocketResponse,
  sanitizeDeck,
  sanitizeImageUrl,
  sanitizeRoomSettings,
  sanitizeText,
} from './types.ts';

export const MAX_PLAYERS_PER_ROOM = 16;
export const MAX_CHAT_HISTORY = 100;
export const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface EnginePlayer {
  id: string;
  sessionToken: string;
  name: string;
  connected: boolean;
  joinedAt: number;
  slots: Array<DeckItem | null>;
  skippedCardIds: string[];
  placedCount: number;
  finished: boolean;
  awaitingCurrentPrompt: boolean;
  skipsLeft: number;
  swapsLeft: number;
  turnDeadline: number | null;
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Authoritative, transport-agnostic BlindRank room state machine.
 * Used in-browser by the PeerJS WebRTC P2P host so multiplayer runs
 * identically to the Express + Socket.IO server without needing any backend API.
 */
export class RoomEngine {
  readonly code: string;
  phase: RoomPhase = 'LOBBY';
  roundNumber = 0;
  hostId: string;
  promptGiverId: string;
  settings: RoomSettings;
  deck: Deck | null;
  currentPrompt: DeckItem | null = null;
  promptNumber = 0;
  promptHistory: DeckItem[] = [];
  chatMessages: ChatMessage[] = [];
  players: Map<string, EnginePlayer> = new Map();
  votes: Map<string, string> = new Map();
  winnerIds: string[] = [];
  lastActivityAt: number = Date.now();

  private constructor(
    code: string,
    hostPlayer: EnginePlayer,
    settings: RoomSettings,
    deck: Deck | null
  ) {
    this.code = code;
    this.hostId = hostPlayer.id;
    this.promptGiverId = hostPlayer.id;
    this.settings = settings;
    this.deck = deck;
    this.players.set(hostPlayer.id, hostPlayer);
  }

  static create(
    code: string,
    payload: {
      playerName?: string;
      sessionToken?: string;
      deck?: unknown;
      settings?: Partial<RoomSettings>;
    }
  ): {
    ok: boolean;
    error?: string;
    engine?: RoomEngine;
    hostPlayerId?: string;
    state?: PublicRoomState;
  } {
    const cleanName = sanitizeText(payload?.playerName, MAX_PLAYER_NAME_LENGTH);
    if (!cleanName) {
      return { ok: false, error: 'Please enter a display name first.' };
    }

    const sessionToken = sanitizeText(payload?.sessionToken, 64) || generateId('sess');
    const sanitizedDeck = payload?.deck ? sanitizeDeck(payload.deck) : null;
    const settings = sanitizeRoomSettings(payload?.settings ?? DEFAULT_ROOM_SETTINGS);

    const hostPlayerId = generateId('p');
    const hostPlayer: EnginePlayer = {
      id: hostPlayerId,
      sessionToken,
      name: cleanName,
      connected: true,
      joinedAt: Date.now(),
      slots: Array.from({ length: settings.slotCount }, () => null),
      skippedCardIds: [],
      placedCount: 0,
      finished: false,
      awaitingCurrentPrompt: false,
      skipsLeft: settings.maxSkips,
      swapsLeft: settings.maxSwaps,
      turnDeadline: null,
    };

    const engine = new RoomEngine(code, hostPlayer, settings, sanitizedDeck);
    const state = engine.buildStateForPlayer(hostPlayerId);
    return {
      ok: true,
      engine,
      hostPlayerId,
      state: state ?? undefined,
    };
  }

  private getRankers(): EnginePlayer[] {
    return Array.from(this.players.values())
      .filter((p) => p.id !== this.promptGiverId)
      .sort((a, b) => a.joinedAt - b.joinedAt);
  }

  private canPromptGiverSendNext(): boolean {
    if (this.phase !== 'PLAYING') return false;
    const connectedRankers = this.getRankers().filter((p) => p.connected && !p.finished);
    if (connectedRankers.length === 0) return false;
    return connectedRankers.every((p) => !p.awaitingCurrentPrompt);
  }

  private buildPublicPlayers(): PublicPlayer[] {
    const tally = new Map<string, number>();
    if (this.phase === 'RESULTS') {
      for (const targetId of this.votes.values()) {
        tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
      }
    }

    return Array.from(this.players.values())
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id,
        name: p.name,
        connected: p.connected,
        isHost: p.id === this.hostId,
        isPromptGiver: p.id === this.promptGiverId,
        placedCount: p.placedCount,
        finished: p.finished,
        awaitingCurrentPrompt: p.awaitingCurrentPrompt,
        skipsLeft: p.skipsLeft,
        swapsLeft: p.swapsLeft,
        hasVoted: this.votes.has(p.id),
        voteCount: tally.get(p.id) ?? 0,
      }));
  }

  private buildRevealedBoards(): RevealedBoard[] | null {
    if (this.phase !== 'VOTING' && this.phase !== 'RESULTS') return null;

    const votesByTarget = new Map<string, string[]>();
    if (this.phase === 'RESULTS') {
      for (const [voterId, targetId] of this.votes.entries()) {
        const voter = this.players.get(voterId);
        const list = votesByTarget.get(targetId) ?? [];
        list.push(voter ? voter.name : 'Player');
        votesByTarget.set(targetId, list);
      }
    }

    return this.getRankers()
      .sort((a, b) => {
        if (this.phase === 'RESULTS') {
          const diff =
            (votesByTarget.get(b.id)?.length ?? 0) - (votesByTarget.get(a.id)?.length ?? 0);
          if (diff !== 0) return diff;
        }
        return a.joinedAt - b.joinedAt;
      })
      .map((p) => ({
        playerId: p.id,
        playerName: p.name,
        slots: p.slots,
        votesReceived: votesByTarget.get(p.id)?.length ?? 0,
        votedByNames: votesByTarget.get(p.id) ?? [],
      }));
  }

  private buildLiveRankerBoards(): LiveRankerBoard[] {
    return this.getRankers().map((p) => ({
      playerId: p.id,
      playerName: p.name,
      slots: p.slots,
      skippedCardIds: p.skippedCardIds,
      placedCount: p.placedCount,
      finished: p.finished,
      awaitingCurrentPrompt: p.awaitingCurrentPrompt,
    }));
  }

  buildStateForPlayer(playerId: string): PublicRoomState | null {
    const player = this.players.get(playerId);
    if (!player) return null;

    const isPromptGiver = player.id === this.promptGiverId;
    const isHost = player.id === this.hostId;
    const activeCard =
      this.phase === 'PLAYING' && !isPromptGiver && !player.finished && player.awaitingCurrentPrompt
        ? this.currentPrompt
        : null;

    return {
      code: this.code,
      phase: this.phase,
      roundNumber: this.roundNumber,
      hostId: this.hostId,
      promptGiverId: this.promptGiverId,
      settings: this.settings,
      deck: this.deck
        ? {
            id: this.deck.id,
            title: this.deck.title,
            description: this.deck.description,
            category: this.deck.category,
            coverImage: this.deck.coverImage,
            itemCount: this.deck.items.length,
          }
        : null,
      currentPrompt: this.currentPrompt,
      promptNumber: this.promptNumber,
      promptHistory: this.promptHistory,
      canSendNextPrompt: this.canPromptGiverSendNext(),
      players: this.buildPublicPlayers(),
      chatMessages: this.chatMessages,
      revealedBoards: this.buildRevealedBoards(),
      winnerIds: this.phase === 'RESULTS' ? this.winnerIds : [],
      myPlayerId: player.id,
      privateView: {
        slots: player.slots,
        activeCard,
        turnDeadline: player.turnDeadline,
        myVoteTargetId: this.votes.get(player.id) ?? null,
        deckSuggestions: isPromptGiver && this.phase === 'PLAYING' && this.deck ? this.deck.items : null,
        liveRankerBoards:
          this.phase === 'PLAYING' && (isHost || isPromptGiver)
            ? this.buildLiveRankerBoards()
            : null,
      },
    };
  }

  private finalizeVotingInternal(): void {
    const rankerIds = new Set(this.getRankers().map((r) => r.id));
    const counts = new Map<string, number>();
    for (const targetId of this.votes.values()) {
      if (rankerIds.has(targetId)) {
        counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
      }
    }

    let maxVotes = 0;
    for (const count of counts.values()) {
      if (count > maxVotes) maxVotes = count;
    }

    const winners: string[] = [];
    if (maxVotes > 0) {
      for (const [playerId, count] of counts.entries()) {
        if (count === maxVotes) winners.push(playerId);
      }
    }

    this.winnerIds = winners;
    this.phase = 'RESULTS';
  }

  private maybeAdvanceFromPlaying(): void {
    if (this.phase !== 'PLAYING') return;
    const rankers = this.getRankers();
    const connectedRankers = rankers.filter((p) => p.connected);
    if (connectedRankers.length === 0) return;

    const allDone = connectedRankers.every((p) => p.finished);
    if (!allDone) return;

    for (const p of this.players.values()) {
      p.turnDeadline = null;
      p.awaitingCurrentPrompt = false;
    }

    if (rankers.length <= 1) {
      this.winnerIds = rankers.map((r) => r.id);
      this.phase = 'RESULTS';
    } else {
      this.votes.clear();
      this.winnerIds = [];
      this.phase = 'VOTING';
    }
  }

  private maybeAdvanceFromVoting(): void {
    if (this.phase !== 'VOTING') return;
    const connectedPlayers = Array.from(this.players.values()).filter((p) => p.connected);
    if (connectedPlayers.length === 0) return;

    const allVoted = connectedPlayers.every((p) => this.votes.has(p.id));
    if (allVoted) {
      this.finalizeVotingInternal();
    }
  }

  private startRoundInternal(): void {
    this.roundNumber += 1;
    this.phase = 'PLAYING';
    this.currentPrompt = null;
    this.promptNumber = 0;
    this.promptHistory = [];
    this.votes.clear();
    this.winnerIds = [];

    for (const player of this.players.values()) {
      const isGiver = player.id === this.promptGiverId;
      player.slots = Array.from({ length: this.settings.slotCount }, () => null);
      player.skippedCardIds = [];
      player.placedCount = 0;
      player.finished = isGiver;
      player.awaitingCurrentPrompt = false;
      player.skipsLeft = isGiver ? 0 : this.settings.maxSkips;
      player.swapsLeft = isGiver ? 0 : this.settings.maxSwaps;
      player.turnDeadline = null;
    }
  }

  private placeActiveCardForPlayer(player: EnginePlayer, slotIndex: number): boolean {
    if (this.phase !== 'PLAYING' || player.id === this.promptGiverId) return false;
    if (player.finished || !player.awaitingCurrentPrompt || !this.currentPrompt) return false;
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= this.settings.slotCount) {
      return false;
    }
    if (player.slots[slotIndex] !== null) return false;

    player.slots[slotIndex] = this.currentPrompt;
    player.placedCount += 1;
    player.awaitingCurrentPrompt = false;
    player.turnDeadline = null;

    if (player.placedCount >= this.settings.slotCount) {
      player.finished = true;
    }

    return true;
  }

  joinPlayer(payload: {
    playerName?: string;
    sessionToken?: string;
  }): { ok: boolean; error?: string; playerId?: string; state?: PublicRoomState } {
    const cleanName = sanitizeText(payload?.playerName, MAX_PLAYER_NAME_LENGTH);
    if (!cleanName) {
      return { ok: false, error: 'Please enter a display name before joining.' };
    }

    const sessionToken = sanitizeText(payload?.sessionToken, 64);

    if (sessionToken) {
      for (const p of this.players.values()) {
        if (p.sessionToken === sessionToken && p.id !== this.hostId) {
          p.connected = true;
          p.name = cleanName;
          this.lastActivityAt = Date.now();
          return {
            ok: true,
            playerId: p.id,
            state: this.buildStateForPlayer(p.id) ?? undefined,
          };
        }
      }
    }

    if (this.phase !== 'LOBBY') {
      return {
        ok: false,
        error:
          'A round is already in progress in this room. Ask the host to return to the lobby to let you join.',
      };
    }

    if (this.players.size >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, error: `This room is full (${MAX_PLAYERS_PER_ROOM} players max).` };
    }

    const playerId = generateId('p');
    const newPlayer: EnginePlayer = {
      id: playerId,
      sessionToken: sessionToken || generateId('sess'),
      name: cleanName,
      connected: true,
      joinedAt: Date.now(),
      slots: Array.from({ length: this.settings.slotCount }, () => null),
      skippedCardIds: [],
      placedCount: 0,
      finished: false,
      awaitingCurrentPrompt: false,
      skipsLeft: this.settings.maxSkips,
      swapsLeft: this.settings.maxSwaps,
      turnDeadline: null,
    };

    this.players.set(playerId, newPlayer);
    this.lastActivityAt = Date.now();
    return {
      ok: true,
      playerId,
      state: this.buildStateForPlayer(playerId) ?? undefined,
    };
  }

  disconnectPlayer(playerId: string, removeFromLobby: boolean): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;

    if (removeFromLobby && this.phase === 'LOBBY') {
      this.players.delete(playerId);
    } else {
      player.connected = false;
    }

    if (!this.players.has(this.promptGiverId)) {
      this.promptGiverId = this.hostId;
    }

    this.maybeAdvanceFromPlaying();
    this.maybeAdvanceFromVoting();
    this.lastActivityAt = Date.now();
    return true;
  }

  sendChat(playerId: string, rawText: unknown): SocketResponse<ChatMessage> {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'You are not in a room.' };

    const text = sanitizeText(rawText, MAX_CHAT_MESSAGE_LENGTH);
    if (!text) return { ok: false, error: 'Message cannot be empty.' };

    const message: ChatMessage = {
      id: generateId('msg'),
      playerId: player.id,
      playerName: player.name,
      isHost: player.id === this.hostId,
      isPromptGiver: player.id === this.promptGiverId,
      text,
      createdAt: Date.now(),
    };

    this.chatMessages.push(message);
    if (this.chatMessages.length > MAX_CHAT_HISTORY) {
      this.chatMessages.splice(0, this.chatMessages.length - MAX_CHAT_HISTORY);
    }
    this.lastActivityAt = Date.now();

    return { ok: true, data: message };
  }

  setPromptGiver(actorId: string, rawTargetId: unknown): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'You are not in a room.' };
    if (this.hostId !== actorId) {
      return { ok: false, error: 'Only the host can choose the Prompt Giver.' };
    }
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Prompt Giver can only be changed in the lobby.' };
    }

    const targetId = sanitizeText(rawTargetId, 64);
    if (!targetId || !this.players.has(targetId)) {
      return { ok: false, error: 'Selected player is not in the room.' };
    }

    this.promptGiverId = targetId;
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  updateSettings(actorId: string, partial: Partial<RoomSettings> | undefined): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'You are not in a room.' };
    if (this.hostId !== actorId) {
      return { ok: false, error: 'Only the room host can change settings.' };
    }
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Settings can only be edited in the lobby.' };
    }

    this.settings = sanitizeRoomSettings({ ...this.settings, ...partial });
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  selectDeck(actorId: string, rawDeck: unknown): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'You are not in a room.' };
    if (this.hostId !== actorId) {
      return { ok: false, error: 'Only the room host can change the custom deck.' };
    }
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Decks can only be changed in the lobby.' };
    }

    if (rawDeck === null) {
      this.deck = null;
      this.lastActivityAt = Date.now();
      return { ok: true };
    }

    const sanitized = sanitizeDeck(rawDeck);
    if (!sanitized) {
      return { ok: false, error: 'Deck is invalid or needs at least 3 items.' };
    }

    this.deck = sanitized;
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  kickPlayer(
    actorId: string,
    rawTargetId: unknown
  ): { res: SocketResponse; kickedPlayerId?: string } {
    if (!this.players.has(actorId)) {
      return { res: { ok: false, error: 'You are not in a room.' } };
    }
    if (this.hostId !== actorId) {
      return { res: { ok: false, error: 'Only the room host can remove players.' } };
    }

    const targetId = sanitizeText(rawTargetId, 64);
    if (!targetId || targetId === actorId) {
      return { res: { ok: false, error: 'Invalid player selection.' } };
    }

    const target = this.players.get(targetId);
    if (!target) {
      return { res: { ok: true } };
    }

    this.players.delete(targetId);
    this.votes.delete(targetId);
    if (this.promptGiverId === targetId) {
      this.promptGiverId = this.hostId;
    }

    this.maybeAdvanceFromPlaying();
    this.maybeAdvanceFromVoting();
    this.lastActivityAt = Date.now();
    return { res: { ok: true }, kickedPlayerId: targetId };
  }

  startGame(actorId: string): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'You are not in a room.' };
    if (this.hostId !== actorId) {
      return { ok: false, error: 'Only the host can start the round.' };
    }
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Round is already running.' };
    }
    if (!this.players.has(this.promptGiverId)) {
      this.promptGiverId = this.hostId;
    }

    const rankers = this.getRankers().filter((p) => p.connected);
    if (rankers.length < 1) {
      return {
        ok: false,
        error: 'Wait for at least 1 other player to join so someone can rank the prompts.',
      };
    }

    this.startRoundInternal();
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  sendPrompt(
    actorId: string,
    payload: { label?: string; subtitle?: string; emoji?: string; imageUrl?: string }
  ): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'Not in a room.' };
    if (this.phase !== 'PLAYING') {
      return { ok: false, error: 'Prompts can only be sent during an active round.' };
    }
    if (this.promptGiverId !== actorId) {
      return { ok: false, error: 'Only the selected Prompt Giver can send prompts.' };
    }
    if (!this.canPromptGiverSendNext()) {
      return {
        ok: false,
        error: 'Wait for all rankers to place (or skip) the current prompt first.',
      };
    }

    const label = sanitizeText(payload?.label, MAX_LABEL_LENGTH);
    if (!label) {
      return { ok: false, error: 'Type something to send to the rankers.' };
    }

    const subtitle = sanitizeText(payload?.subtitle, MAX_SUBTITLE_LENGTH) || undefined;
    const emoji = sanitizeText(payload?.emoji, 8) || undefined;
    const rawImage = typeof payload?.imageUrl === 'string' ? payload.imageUrl.trim() : '';
    const imageUrl = rawImage ? sanitizeImageUrl(rawImage) : undefined;
    if (rawImage && !imageUrl) {
      return {
        ok: false,
        error: 'Image URL must start with https:// or be an uploaded JPG/PNG/WebP image.',
      };
    }

    const nextPrompt: DeckItem = {
      id: `prompt_${Date.now()}_${this.promptNumber + 1}`,
      label,
      subtitle,
      emoji,
      imageUrl,
    };

    this.promptNumber += 1;
    this.currentPrompt = nextPrompt;
    this.promptHistory.push(nextPrompt);

    const deadline = this.settings.timerSeconds
      ? Date.now() + this.settings.timerSeconds * 1000
      : null;

    for (const ranker of this.getRankers()) {
      if (!ranker.finished) {
        ranker.awaitingCurrentPrompt = true;
        ranker.turnDeadline = deadline;
      }
    }

    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  placeCard(actorId: string, rawSlotIndex: unknown): SocketResponse {
    const player = this.players.get(actorId);
    if (!player) return { ok: false, error: 'Not in a room.' };
    if (this.phase !== 'PLAYING') {
      return { ok: false, error: 'Round is not accepting placements.' };
    }

    const slotIndex = Number(rawSlotIndex);
    if (!this.placeActiveCardForPlayer(player, slotIndex)) {
      return { ok: false, error: 'That slot is unavailable right now.' };
    }

    this.maybeAdvanceFromPlaying();
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  skipCard(actorId: string): SocketResponse {
    const player = this.players.get(actorId);
    if (!player) return { ok: false, error: 'Not in a room.' };
    if (this.phase !== 'PLAYING' || player.id === this.promptGiverId) {
      return { ok: false, error: 'Cannot skip right now.' };
    }
    if (player.finished || !player.awaitingCurrentPrompt) {
      return { ok: false, error: 'No active prompt to skip.' };
    }
    if (player.skipsLeft <= 0) {
      return { ok: false, error: 'No skips remaining.' };
    }

    player.skipsLeft -= 1;
    if (this.currentPrompt) {
      player.skippedCardIds.push(this.currentPrompt.id);
    }
    player.awaitingCurrentPrompt = false;
    player.turnDeadline = null;
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  swapSlots(actorId: string, rawA: unknown, rawB: unknown): SocketResponse {
    const player = this.players.get(actorId);
    if (!player) return { ok: false, error: 'Not in a room.' };
    if (this.phase !== 'PLAYING' || player.id === this.promptGiverId) {
      return { ok: false, error: 'Swaps are only allowed for rankers during a round.' };
    }
    if (player.swapsLeft <= 0) {
      return { ok: false, error: 'No swaps remaining.' };
    }

    const a = Number(rawA);
    const b = Number(rawB);
    if (
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a === b ||
      a < 0 ||
      b < 0 ||
      a >= player.slots.length ||
      b >= player.slots.length
    ) {
      return { ok: false, error: 'Pick two different filled slots to swap.' };
    }

    if (!player.slots[a] || !player.slots[b]) {
      return { ok: false, error: 'Both slots must contain cards to swap.' };
    }

    const tmp = player.slots[a];
    player.slots[a] = player.slots[b];
    player.slots[b] = tmp;
    player.swapsLeft -= 1;
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  forceReveal(actorId: string): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'Not in a room.' };
    if (this.hostId !== actorId && this.promptGiverId !== actorId) {
      return { ok: false, error: 'Only the host or Prompt Giver can reveal early.' };
    }
    if (this.phase !== 'PLAYING') {
      return { ok: false, error: 'Round is not in ranking phase.' };
    }

    const rankers = this.getRankers();
    for (const p of this.players.values()) {
      p.awaitingCurrentPrompt = false;
      p.turnDeadline = null;
      p.finished = true;
    }

    if (rankers.length <= 1) {
      this.winnerIds = rankers.map((r) => r.id);
      this.phase = 'RESULTS';
    } else {
      this.votes.clear();
      this.winnerIds = [];
      this.phase = 'VOTING';
    }

    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  castVote(actorId: string, rawTargetId: unknown): SocketResponse {
    const player = this.players.get(actorId);
    if (!player) return { ok: false, error: 'Not in a room.' };
    if (this.phase !== 'VOTING') {
      return { ok: false, error: 'Voting is not currently open.' };
    }

    const targetId = sanitizeText(rawTargetId, 64);
    const target = this.players.get(targetId);
    if (!target || target.id === this.promptGiverId) {
      return { ok: false, error: 'Select one of the ranked boards to vote for.' };
    }
    if (!this.settings.allowSelfVote && targetId === player.id) {
      return { ok: false, error: 'Self-voting is disabled for this room.' };
    }

    this.votes.set(player.id, targetId);
    this.maybeAdvanceFromVoting();
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  finalizeVoting(actorId: string): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'Not in a room.' };
    if (this.hostId !== actorId) {
      return { ok: false, error: 'Only the host can finalize votes early.' };
    }
    if (this.phase !== 'VOTING') {
      return { ok: false, error: 'Room is not in voting phase.' };
    }

    this.finalizeVotingInternal();
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  playAgain(actorId: string): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'Not in a room.' };
    if (this.hostId !== actorId) {
      return { ok: false, error: 'Only the host can start another round.' };
    }

    const rankers = this.getRankers().filter((p) => p.connected);
    if (rankers.length < 1) {
      return { ok: false, error: 'Need at least 1 ranker connected to deal another round.' };
    }

    this.startRoundInternal();
    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  returnToLobby(actorId: string): SocketResponse {
    if (!this.players.has(actorId)) return { ok: false, error: 'Not in a room.' };
    if (this.hostId !== actorId) {
      return { ok: false, error: 'Only the host can return to the lobby.' };
    }

    this.phase = 'LOBBY';
    this.currentPrompt = null;
    this.promptNumber = 0;
    this.promptHistory = [];
    this.votes.clear();
    this.winnerIds = [];

    for (const [id, p] of this.players.entries()) {
      if (!p.connected) {
        this.players.delete(id);
      } else {
        p.slots = Array.from({ length: this.settings.slotCount }, () => null);
        p.skippedCardIds = [];
        p.placedCount = 0;
        p.finished = false;
        p.awaitingCurrentPrompt = false;
        p.turnDeadline = null;
      }
    }

    if (!this.players.has(this.promptGiverId)) {
      this.promptGiverId = this.hostId;
    }

    this.lastActivityAt = Date.now();
    return { ok: true };
  }

  tickTimers(now: number = Date.now()): boolean {
    if (this.phase !== 'PLAYING' || !this.settings.timerSeconds || !this.currentPrompt) {
      return false;
    }

    let changed = false;
    for (const player of this.getRankers()) {
      if (
        !player.finished &&
        player.awaitingCurrentPrompt &&
        player.turnDeadline !== null &&
        player.turnDeadline <= now
      ) {
        const emptyIndices: number[] = [];
        for (let i = 0; i < player.slots.length; i++) {
          if (player.slots[i] === null) emptyIndices.push(i);
        }
        if (emptyIndices.length > 0) {
          const pick = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
          if (this.placeActiveCardForPlayer(player, pick)) {
            changed = true;
          }
        }
      }
    }

    if (changed) {
      this.maybeAdvanceFromPlaying();
      this.lastActivityAt = now;
    }
    return changed;
  }
}
