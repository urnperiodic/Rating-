import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIOServer, type Socket } from 'socket.io';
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
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_PLAYERS_PER_ROOM = 16;
const MAX_CHAT_HISTORY = 100;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface ServerPlayer {
  id: string;
  sessionToken: string;
  socketId: string | null;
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

interface ServerRoom {
  code: string;
  phase: RoomPhase;
  roundNumber: number;
  hostId: string;
  promptGiverId: string;
  settings: RoomSettings;
  deck: Deck | null;
  currentPrompt: DeckItem | null;
  promptNumber: number;
  promptHistory: DeckItem[];
  chatMessages: ChatMessage[];
  players: Map<string, ServerPlayer>;
  votes: Map<string, string>;
  winnerIds: string[];
  lastActivityAt: number;
}

const rooms = new Map<string, ServerRoom>();
const socketMembership = new Map<string, { roomCode: string; playerId: string }>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 30; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getRankers(room: ServerRoom): ServerPlayer[] {
  return Array.from(room.players.values())
    .filter((p) => p.id !== room.promptGiverId)
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

function canPromptGiverSendNext(room: ServerRoom): boolean {
  if (room.phase !== 'PLAYING') return false;
  const connectedRankers = getRankers(room).filter((p) => p.connected && !p.finished);
  if (connectedRankers.length === 0) return false;
  return connectedRankers.every((p) => !p.awaitingCurrentPrompt);
}

function buildPublicPlayers(room: ServerRoom): PublicPlayer[] {
  const tally = new Map<string, number>();
  if (room.phase === 'RESULTS') {
    for (const targetId of room.votes.values()) {
      tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
    }
  }

  return Array.from(room.players.values())
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      isHost: p.id === room.hostId,
      isPromptGiver: p.id === room.promptGiverId,
      placedCount: p.placedCount,
      finished: p.finished,
      awaitingCurrentPrompt: p.awaitingCurrentPrompt,
      skipsLeft: p.skipsLeft,
      swapsLeft: p.swapsLeft,
      hasVoted: room.votes.has(p.id),
      voteCount: tally.get(p.id) ?? 0,
    }));
}

function buildRevealedBoards(room: ServerRoom): RevealedBoard[] | null {
  if (room.phase !== 'VOTING' && room.phase !== 'RESULTS') return null;

  const votesByTarget = new Map<string, string[]>();
  if (room.phase === 'RESULTS') {
    for (const [voterId, targetId] of room.votes.entries()) {
      const voter = room.players.get(voterId);
      const list = votesByTarget.get(targetId) ?? [];
      list.push(voter ? voter.name : 'Player');
      votesByTarget.set(targetId, list);
    }
  }

  return getRankers(room)
    .sort((a, b) => {
      if (room.phase === 'RESULTS') {
        const diff = (votesByTarget.get(b.id)?.length ?? 0) - (votesByTarget.get(a.id)?.length ?? 0);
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

function buildLiveRankerBoards(room: ServerRoom): LiveRankerBoard[] {
  return getRankers(room).map((p) => ({
    playerId: p.id,
    playerName: p.name,
    slots: p.slots,
    skippedCardIds: p.skippedCardIds,
    placedCount: p.placedCount,
    finished: p.finished,
    awaitingCurrentPrompt: p.awaitingCurrentPrompt,
  }));
}

function buildStateForPlayer(room: ServerRoom, player: ServerPlayer): PublicRoomState {
  const isPromptGiver = player.id === room.promptGiverId;
  const isHost = player.id === room.hostId;
  const activeCard =
    room.phase === 'PLAYING' && !isPromptGiver && !player.finished && player.awaitingCurrentPrompt
      ? room.currentPrompt
      : null;

  return {
    code: room.code,
    phase: room.phase,
    roundNumber: room.roundNumber,
    hostId: room.hostId,
    promptGiverId: room.promptGiverId,
    settings: room.settings,
    deck: room.deck
      ? {
          id: room.deck.id,
          title: room.deck.title,
          description: room.deck.description,
          category: room.deck.category,
          coverImage: room.deck.coverImage,
          itemCount: room.deck.items.length,
        }
      : null,
    currentPrompt: room.currentPrompt,
    promptNumber: room.promptNumber,
    promptHistory: room.promptHistory,
    canSendNextPrompt: canPromptGiverSendNext(room),
    players: buildPublicPlayers(room),
    chatMessages: room.chatMessages,
    revealedBoards: buildRevealedBoards(room),
    winnerIds: room.phase === 'RESULTS' ? room.winnerIds : [],
    myPlayerId: player.id,
    privateView: {
      slots: player.slots,
      activeCard,
      turnDeadline: player.turnDeadline,
      myVoteTargetId: room.votes.get(player.id) ?? null,
      deckSuggestions: isPromptGiver && room.phase === 'PLAYING' && room.deck ? room.deck.items : null,
      liveRankerBoards:
        room.phase === 'PLAYING' && (isHost || isPromptGiver)
          ? buildLiveRankerBoards(room)
          : null,
    },
  };
}

function broadcastRoom(io: SocketIOServer, room: ServerRoom): void {
  room.lastActivityAt = Date.now();
  for (const player of room.players.values()) {
    if (player.connected && player.socketId) {
      io.to(player.socketId).emit('room:state', buildStateForPlayer(room, player));
    }
  }
}

function finalizeVoting(room: ServerRoom): void {
  const rankerIds = new Set(getRankers(room).map((r) => r.id));
  const counts = new Map<string, number>();
  for (const targetId of room.votes.values()) {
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
  room.winnerIds = winners;
  room.phase = 'RESULTS';
}

function maybeAdvanceFromPlaying(room: ServerRoom): void {
  if (room.phase !== 'PLAYING') return;
  const rankers = getRankers(room);
  const connectedRankers = rankers.filter((p) => p.connected);
  if (connectedRankers.length === 0) return;

  const allDone = connectedRankers.every((p) => p.finished);
  if (!allDone) return;

  for (const p of room.players.values()) {
    p.turnDeadline = null;
    p.awaitingCurrentPrompt = false;
  }

  if (rankers.length <= 1) {
    room.winnerIds = rankers.map((r) => r.id);
    room.phase = 'RESULTS';
  } else {
    room.votes.clear();
    room.winnerIds = [];
    room.phase = 'VOTING';
  }
}

function maybeAdvanceFromVoting(room: ServerRoom): void {
  if (room.phase !== 'VOTING') return;
  const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
  if (connectedPlayers.length === 0) return;

  const allVoted = connectedPlayers.every((p) => room.votes.has(p.id));
  if (allVoted) {
    finalizeVoting(room);
  }
}

function startRound(room: ServerRoom): void {
  room.roundNumber += 1;
  room.phase = 'PLAYING';
  room.currentPrompt = null;
  room.promptNumber = 0;
  room.promptHistory = [];
  room.votes.clear();
  room.winnerIds = [];

  for (const player of room.players.values()) {
    const isGiver = player.id === room.promptGiverId;
    player.slots = Array.from({ length: room.settings.slotCount }, () => null);
    player.skippedCardIds = [];
    player.placedCount = 0;
    player.finished = isGiver;
    player.awaitingCurrentPrompt = false;
    player.skipsLeft = isGiver ? 0 : room.settings.maxSkips;
    player.swapsLeft = isGiver ? 0 : room.settings.maxSwaps;
    player.turnDeadline = null;
  }
}

function placeActiveCardForPlayer(room: ServerRoom, player: ServerPlayer, slotIndex: number): boolean {
  if (room.phase !== 'PLAYING' || player.id === room.promptGiverId) return false;
  if (player.finished || !player.awaitingCurrentPrompt || !room.currentPrompt) return false;
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= room.settings.slotCount) return false;
  if (player.slots[slotIndex] !== null) return false;

  player.slots[slotIndex] = room.currentPrompt;
  player.placedCount += 1;
  player.awaitingCurrentPrompt = false;
  player.turnDeadline = null;

  if (player.placedCount >= room.settings.slotCount) {
    player.finished = true;
  }

  return true;
}

function detachSocketFromCurrentRoom(io: SocketIOServer, socket: Socket, removeFromLobby: boolean): void {
  const membership = socketMembership.get(socket.id);
  if (!membership) return;
  socketMembership.delete(socket.id);
  socket.leave(membership.roomCode);

  const room = rooms.get(membership.roomCode);
  if (!room) return;
  const player = room.players.get(membership.playerId);
  if (!player) return;

  if (player.socketId !== socket.id) return;

  if (removeFromLobby && room.phase === 'LOBBY') {
    room.players.delete(player.id);
  } else {
    player.connected = false;
    player.socketId = null;
  }

  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === player.id) {
    const nextHost =
      Array.from(room.players.values()).find((p) => p.connected) ??
      Array.from(room.players.values())[0];
    if (nextHost) {
      room.hostId = nextHost.id;
    }
  }

  if (!room.players.has(room.promptGiverId)) {
    room.promptGiverId = room.hostId;
  }

  maybeAdvanceFromPlaying(room);
  maybeAdvanceFromVoting(room);
  broadcastRoom(io, room);
}

async function bootstrap() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    maxHttpBufferSize: 4 * 1024 * 1024,
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.phase !== 'PLAYING' || !room.settings.timerSeconds || !room.currentPrompt) continue;
      let changed = false;

      for (const player of getRankers(room)) {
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
            if (placeActiveCardForPlayer(room, player, pick)) {
              changed = true;
            }
          }
        }
      }

      if (changed) {
        maybeAdvanceFromPlaying(room);
        broadcastRoom(io, room);
      }
    }
  }, 1000);

  setInterval(() => {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      const anyConnected = Array.from(room.players.values()).some((p) => p.connected);
      if (!anyConnected && room.lastActivityAt < cutoff) {
        rooms.delete(code);
      }
    }
  }, 5 * 60 * 1000);

  io.on('connection', (socket) => {
    const getContext = (): { room: ServerRoom; player: ServerPlayer } | null => {
      const mem = socketMembership.get(socket.id);
      if (!mem) return null;
      const room = rooms.get(mem.roomCode);
      if (!room) return null;
      const player = room.players.get(mem.playerId);
      if (!player) return null;
      return { room, player };
    };

    socket.on(
      'room:create',
      (
        payload: {
          playerName?: string;
          sessionToken?: string;
          deck?: unknown;
          settings?: Partial<RoomSettings>;
        },
        callback?: (res: SocketResponse<PublicRoomState>) => void
      ) => {
        const reply = (res: SocketResponse<PublicRoomState>) => {
          if (typeof callback === 'function') callback(res);
        };

        const cleanName = sanitizeText(payload?.playerName, MAX_PLAYER_NAME_LENGTH);
        if (!cleanName) {
          return reply({ ok: false, error: 'Please enter a display name first.' });
        }

        const sessionToken = sanitizeText(payload?.sessionToken, 64) || generateId('sess');
        const sanitizedDeck = payload?.deck ? sanitizeDeck(payload.deck) : null;
        const settings = sanitizeRoomSettings(payload?.settings ?? DEFAULT_ROOM_SETTINGS);

        detachSocketFromCurrentRoom(io, socket, true);

        const code = generateRoomCode();
        const playerId = generateId('p');
        const player: ServerPlayer = {
          id: playerId,
          sessionToken,
          socketId: socket.id,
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

        const room: ServerRoom = {
          code,
          phase: 'LOBBY',
          roundNumber: 0,
          hostId: playerId,
          promptGiverId: playerId,
          settings,
          deck: sanitizedDeck,
          currentPrompt: null,
          promptNumber: 0,
          promptHistory: [],
          chatMessages: [],
          players: new Map([[playerId, player]]),
          votes: new Map(),
          winnerIds: [],
          lastActivityAt: Date.now(),
        };

        rooms.set(code, room);
        socketMembership.set(socket.id, { roomCode: code, playerId });
        socket.join(code);

        const state = buildStateForPlayer(room, player);
        reply({ ok: true, data: state });
        broadcastRoom(io, room);
      }
    );

    socket.on(
      'room:join',
      (
        payload: { code?: string; playerName?: string; sessionToken?: string },
        callback?: (res: SocketResponse<PublicRoomState>) => void
      ) => {
        const reply = (res: SocketResponse<PublicRoomState>) => {
          if (typeof callback === 'function') callback(res);
        };

        const code = sanitizeText(payload?.code, 8).toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          return reply({
            ok: false,
            error: `Room "${code || '—'}" was not found. Double-check the 5-letter code.`,
          });
        }

        const cleanName = sanitizeText(payload?.playerName, MAX_PLAYER_NAME_LENGTH);
        if (!cleanName) {
          return reply({ ok: false, error: 'Please enter a display name before joining.' });
        }

        const sessionToken = sanitizeText(payload?.sessionToken, 64);

        let existingPlayer: ServerPlayer | undefined;
        if (sessionToken) {
          for (const p of room.players.values()) {
            if (p.sessionToken === sessionToken) {
              existingPlayer = p;
              break;
            }
          }
        }

        detachSocketFromCurrentRoom(io, socket, true);

        if (existingPlayer) {
          existingPlayer.socketId = socket.id;
          existingPlayer.connected = true;
          existingPlayer.name = cleanName;
          socketMembership.set(socket.id, { roomCode: code, playerId: existingPlayer.id });
          socket.join(code);

          if (!room.players.get(room.hostId)?.connected) {
            room.hostId = existingPlayer.id;
          }

          const state = buildStateForPlayer(room, existingPlayer);
          reply({ ok: true, data: state });
          broadcastRoom(io, room);
          return;
        }

        if (room.phase !== 'LOBBY') {
          return reply({
            ok: false,
            error:
              'A round is already in progress in this room. Ask the host to return to the lobby to let you join.',
          });
        }

        if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
          return reply({ ok: false, error: `This room is full (${MAX_PLAYERS_PER_ROOM} players max).` });
        }

        const playerId = generateId('p');
        const newPlayer: ServerPlayer = {
          id: playerId,
          sessionToken: sessionToken || generateId('sess'),
          socketId: socket.id,
          name: cleanName,
          connected: true,
          joinedAt: Date.now(),
          slots: Array.from({ length: room.settings.slotCount }, () => null),
          skippedCardIds: [],
          placedCount: 0,
          finished: false,
          awaitingCurrentPrompt: false,
          skipsLeft: room.settings.maxSkips,
          swapsLeft: room.settings.maxSwaps,
          turnDeadline: null,
        };

        room.players.set(playerId, newPlayer);
        socketMembership.set(socket.id, { roomCode: code, playerId });
        socket.join(code);

        const state = buildStateForPlayer(room, newPlayer);
        reply({ ok: true, data: state });
        broadcastRoom(io, room);
      }
    );

    socket.on('room:leave', (callback?: (res: SocketResponse) => void) => {
      detachSocketFromCurrentRoom(io, socket, true);
      if (typeof callback === 'function') callback({ ok: true });
    });

    socket.on(
      'chat:send',
      (payload: { text?: string }, callback?: (res: SocketResponse<ChatMessage>) => void) => {
        const reply = (res: SocketResponse<ChatMessage>) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'You are not in a room.' });

        const text = sanitizeText(payload?.text, MAX_CHAT_MESSAGE_LENGTH);
        if (!text) return reply({ ok: false, error: 'Message cannot be empty.' });

        const message: ChatMessage = {
          id: generateId('msg'),
          playerId: ctx.player.id,
          playerName: ctx.player.name,
          isHost: ctx.player.id === ctx.room.hostId,
          isPromptGiver: ctx.player.id === ctx.room.promptGiverId,
          text,
          createdAt: Date.now(),
        };

        ctx.room.chatMessages.push(message);
        if (ctx.room.chatMessages.length > MAX_CHAT_HISTORY) {
          ctx.room.chatMessages.splice(0, ctx.room.chatMessages.length - MAX_CHAT_HISTORY);
        }
        ctx.room.lastActivityAt = Date.now();

        io.to(ctx.room.code).emit('chat:message', message);
        reply({ ok: true, data: message });
      }
    );

    socket.on(
      'room:setPromptGiver',
      (payload: { targetPlayerId?: string }, callback?: (res: SocketResponse) => void) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'You are not in a room.' });
        if (ctx.room.hostId !== ctx.player.id) {
          return reply({ ok: false, error: 'Only the host can choose the Prompt Giver.' });
        }
        if (ctx.room.phase !== 'LOBBY') {
          return reply({ ok: false, error: 'Prompt Giver can only be changed in the lobby.' });
        }

        const targetId = sanitizeText(payload?.targetPlayerId, 64);
        if (!targetId || !ctx.room.players.has(targetId)) {
          return reply({ ok: false, error: 'Selected player is not in the room.' });
        }

        ctx.room.promptGiverId = targetId;
        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on(
      'room:updateSettings',
      (payload: { settings?: Partial<RoomSettings> }, callback?: (res: SocketResponse) => void) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'You are not in a room.' });
        if (ctx.room.hostId !== ctx.player.id) {
          return reply({ ok: false, error: 'Only the room host can change settings.' });
        }
        if (ctx.room.phase !== 'LOBBY') {
          return reply({ ok: false, error: 'Settings can only be edited in the lobby.' });
        }

        ctx.room.settings = sanitizeRoomSettings({ ...ctx.room.settings, ...payload?.settings });
        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on(
      'room:selectDeck',
      (payload: { deck?: unknown }, callback?: (res: SocketResponse) => void) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'You are not in a room.' });
        if (ctx.room.hostId !== ctx.player.id) {
          return reply({ ok: false, error: 'Only the room host can change the custom deck.' });
        }
        if (ctx.room.phase !== 'LOBBY') {
          return reply({ ok: false, error: 'Decks can only be changed in the lobby.' });
        }

        if (payload?.deck === null) {
          ctx.room.deck = null;
          broadcastRoom(io, ctx.room);
          return reply({ ok: true });
        }

        const sanitized = sanitizeDeck(payload?.deck);
        if (!sanitized) {
          return reply({ ok: false, error: 'Deck is invalid or needs at least 3 items.' });
        }

        ctx.room.deck = sanitized;
        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on(
      'room:kickPlayer',
      (payload: { targetPlayerId?: string }, callback?: (res: SocketResponse) => void) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'You are not in a room.' });
        if (ctx.room.hostId !== ctx.player.id) {
          return reply({ ok: false, error: 'Only the room host can remove players.' });
        }
        const targetId = sanitizeText(payload?.targetPlayerId, 64);
        if (!targetId || targetId === ctx.player.id) {
          return reply({ ok: false, error: 'Invalid player selection.' });
        }

        const target = ctx.room.players.get(targetId);
        if (!target) return reply({ ok: true });

        if (target.socketId) {
          socketMembership.delete(target.socketId);
          io.to(target.socketId).emit('room:kicked', { message: 'The host removed you from the room.' });
          const targetSocket = io.sockets.sockets.get(target.socketId);
          targetSocket?.leave(ctx.room.code);
        }

        ctx.room.players.delete(targetId);
        ctx.room.votes.delete(targetId);
        if (ctx.room.promptGiverId === targetId) {
          ctx.room.promptGiverId = ctx.room.hostId;
        }
        maybeAdvanceFromPlaying(ctx.room);
        maybeAdvanceFromVoting(ctx.room);
        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on('game:start', (callback?: (res: SocketResponse) => void) => {
      const reply = (res: SocketResponse) => {
        if (typeof callback === 'function') callback(res);
      };
      const ctx = getContext();
      if (!ctx) return reply({ ok: false, error: 'You are not in a room.' });
      if (ctx.room.hostId !== ctx.player.id) {
        return reply({ ok: false, error: 'Only the host can start the round.' });
      }
      if (ctx.room.phase !== 'LOBBY') {
        return reply({ ok: false, error: 'Round is already running.' });
      }
      if (!ctx.room.players.has(ctx.room.promptGiverId)) {
        ctx.room.promptGiverId = ctx.room.hostId;
      }

      const rankers = getRankers(ctx.room).filter((p) => p.connected);
      if (rankers.length < 1) {
        return reply({
          ok: false,
          error: 'Wait for at least 1 other player to join so someone can rank the prompts.',
        });
      }

      startRound(ctx.room);
      broadcastRoom(io, ctx.room);
      reply({ ok: true });
    });

    socket.on(
      'game:sendPrompt',
      (
        payload: { label?: string; subtitle?: string; emoji?: string; imageUrl?: string },
        callback?: (res: SocketResponse) => void
      ) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
        if (ctx.room.phase !== 'PLAYING') {
          return reply({ ok: false, error: 'Prompts can only be sent during an active round.' });
        }
        if (ctx.room.promptGiverId !== ctx.player.id) {
          return reply({ ok: false, error: 'Only the selected Prompt Giver can send prompts.' });
        }
        if (!canPromptGiverSendNext(ctx.room)) {
          return reply({
            ok: false,
            error: 'Wait for all rankers to place (or skip) the current prompt first.',
          });
        }

        const label = sanitizeText(payload?.label, MAX_LABEL_LENGTH);
        if (!label) {
          return reply({ ok: false, error: 'Type something to send to the rankers.' });
        }

        const subtitle = sanitizeText(payload?.subtitle, MAX_SUBTITLE_LENGTH) || undefined;
        const emoji = sanitizeText(payload?.emoji, 8) || undefined;
        const rawImage = typeof payload?.imageUrl === 'string' ? payload.imageUrl.trim() : '';
        const imageUrl = rawImage ? sanitizeImageUrl(rawImage) : undefined;
        if (rawImage && !imageUrl) {
          return reply({
            ok: false,
            error: 'Image URL must start with https:// or be an uploaded JPG/PNG/WebP image.',
          });
        }

        const nextPrompt: DeckItem = {
          id: `prompt_${Date.now()}_${ctx.room.promptNumber + 1}`,
          label,
          subtitle,
          emoji,
          imageUrl,
        };

        ctx.room.promptNumber += 1;
        ctx.room.currentPrompt = nextPrompt;
        ctx.room.promptHistory.push(nextPrompt);

        const deadline = ctx.room.settings.timerSeconds
          ? Date.now() + ctx.room.settings.timerSeconds * 1000
          : null;

        for (const ranker of getRankers(ctx.room)) {
          if (!ranker.finished) {
            ranker.awaitingCurrentPrompt = true;
            ranker.turnDeadline = deadline;
          }
        }

        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on(
      'game:placeCard',
      (payload: { slotIndex?: number }, callback?: (res: SocketResponse) => void) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
        if (ctx.room.phase !== 'PLAYING') {
          return reply({ ok: false, error: 'Round is not accepting placements.' });
        }

        const slotIndex = Number(payload?.slotIndex);
        if (!placeActiveCardForPlayer(ctx.room, ctx.player, slotIndex)) {
          return reply({ ok: false, error: 'That slot is unavailable right now.' });
        }

        maybeAdvanceFromPlaying(ctx.room);
        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on('game:skipCard', (callback?: (res: SocketResponse) => void) => {
      const reply = (res: SocketResponse) => {
        if (typeof callback === 'function') callback(res);
      };
      const ctx = getContext();
      if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
      if (ctx.room.phase !== 'PLAYING' || ctx.player.id === ctx.room.promptGiverId) {
        return reply({ ok: false, error: 'Cannot skip right now.' });
      }
      if (ctx.player.finished || !ctx.player.awaitingCurrentPrompt) {
        return reply({ ok: false, error: 'No active prompt to skip.' });
      }
      if (ctx.player.skipsLeft <= 0) {
        return reply({ ok: false, error: 'No skips remaining.' });
      }

      ctx.player.skipsLeft -= 1;
      if (ctx.room.currentPrompt) {
        ctx.player.skippedCardIds.push(ctx.room.currentPrompt.id);
      }
      ctx.player.awaitingCurrentPrompt = false;
      ctx.player.turnDeadline = null;

      broadcastRoom(io, ctx.room);
      reply({ ok: true });
    });

    socket.on(
      'game:swapSlots',
      (payload: { indexA?: number; indexB?: number }, callback?: (res: SocketResponse) => void) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
        if (ctx.room.phase !== 'PLAYING' || ctx.player.id === ctx.room.promptGiverId) {
          return reply({ ok: false, error: 'Swaps are only allowed for rankers during a round.' });
        }
        if (ctx.player.swapsLeft <= 0) {
          return reply({ ok: false, error: 'No swaps remaining.' });
        }

        const a = Number(payload?.indexA);
        const b = Number(payload?.indexB);
        if (
          !Number.isInteger(a) ||
          !Number.isInteger(b) ||
          a === b ||
          a < 0 ||
          b < 0 ||
          a >= ctx.player.slots.length ||
          b >= ctx.player.slots.length
        ) {
          return reply({ ok: false, error: 'Pick two different filled slots to swap.' });
        }

        if (!ctx.player.slots[a] || !ctx.player.slots[b]) {
          return reply({ ok: false, error: 'Both slots must contain cards to swap.' });
        }

        const tmp = ctx.player.slots[a];
        ctx.player.slots[a] = ctx.player.slots[b];
        ctx.player.slots[b] = tmp;
        ctx.player.swapsLeft -= 1;

        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on('game:forceReveal', (callback?: (res: SocketResponse) => void) => {
      const reply = (res: SocketResponse) => {
        if (typeof callback === 'function') callback(res);
      };
      const ctx = getContext();
      if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
      if (ctx.room.hostId !== ctx.player.id && ctx.room.promptGiverId !== ctx.player.id) {
        return reply({ ok: false, error: 'Only the host or Prompt Giver can reveal early.' });
      }
      if (ctx.room.phase !== 'PLAYING') {
        return reply({ ok: false, error: 'Round is not in ranking phase.' });
      }

      const rankers = getRankers(ctx.room);
      for (const p of ctx.room.players.values()) {
        p.awaitingCurrentPrompt = false;
        p.turnDeadline = null;
        p.finished = true;
      }

      if (rankers.length <= 1) {
        ctx.room.winnerIds = rankers.map((r) => r.id);
        ctx.room.phase = 'RESULTS';
      } else {
        ctx.room.votes.clear();
        ctx.room.winnerIds = [];
        ctx.room.phase = 'VOTING';
      }

      broadcastRoom(io, ctx.room);
      reply({ ok: true });
    });

    socket.on(
      'vote:cast',
      (payload: { targetPlayerId?: string }, callback?: (res: SocketResponse) => void) => {
        const reply = (res: SocketResponse) => {
          if (typeof callback === 'function') callback(res);
        };
        const ctx = getContext();
        if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
        if (ctx.room.phase !== 'VOTING') {
          return reply({ ok: false, error: 'Voting is not currently open.' });
        }

        const targetId = sanitizeText(payload?.targetPlayerId, 64);
        const target = ctx.room.players.get(targetId);
        if (!target || target.id === ctx.room.promptGiverId) {
          return reply({ ok: false, error: 'Select one of the ranked boards to vote for.' });
        }
        if (!ctx.room.settings.allowSelfVote && targetId === ctx.player.id) {
          return reply({ ok: false, error: 'Self-voting is disabled for this room.' });
        }

        ctx.room.votes.set(ctx.player.id, targetId);
        maybeAdvanceFromVoting(ctx.room);
        broadcastRoom(io, ctx.room);
        reply({ ok: true });
      }
    );

    socket.on('vote:finalize', (callback?: (res: SocketResponse) => void) => {
      const reply = (res: SocketResponse) => {
        if (typeof callback === 'function') callback(res);
      };
      const ctx = getContext();
      if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
      if (ctx.room.hostId !== ctx.player.id) {
        return reply({ ok: false, error: 'Only the host can finalize votes early.' });
      }
      if (ctx.room.phase !== 'VOTING') {
        return reply({ ok: false, error: 'Room is not in voting phase.' });
      }

      finalizeVoting(ctx.room);
      broadcastRoom(io, ctx.room);
      reply({ ok: true });
    });

    socket.on('game:playAgain', (callback?: (res: SocketResponse) => void) => {
      const reply = (res: SocketResponse) => {
        if (typeof callback === 'function') callback(res);
      };
      const ctx = getContext();
      if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
      if (ctx.room.hostId !== ctx.player.id) {
        return reply({ ok: false, error: 'Only the host can start another round.' });
      }

      const rankers = getRankers(ctx.room).filter((p) => p.connected);
      if (rankers.length < 1) {
        return reply({ ok: false, error: 'Need at least 1 ranker connected to deal another round.' });
      }

      startRound(ctx.room);
      broadcastRoom(io, ctx.room);
      reply({ ok: true });
    });

    socket.on('game:returnToLobby', (callback?: (res: SocketResponse) => void) => {
      const reply = (res: SocketResponse) => {
        if (typeof callback === 'function') callback(res);
      };
      const ctx = getContext();
      if (!ctx) return reply({ ok: false, error: 'Not in a room.' });
      if (ctx.room.hostId !== ctx.player.id) {
        return reply({ ok: false, error: 'Only the host can return to the lobby.' });
      }

      ctx.room.phase = 'LOBBY';
      ctx.room.currentPrompt = null;
      ctx.room.promptNumber = 0;
      ctx.room.promptHistory = [];
      ctx.room.votes.clear();
      ctx.room.winnerIds = [];

      for (const [id, p] of ctx.room.players.entries()) {
        if (!p.connected) {
          ctx.room.players.delete(id);
        } else {
          p.slots = Array.from({ length: ctx.room.settings.slotCount }, () => null);
          p.skippedCardIds = [];
          p.placedCount = 0;
          p.finished = false;
          p.awaitingCurrentPrompt = false;
          p.turnDeadline = null;
        }
      }

      if (!ctx.room.players.has(ctx.room.promptGiverId)) {
        ctx.room.promptGiverId = ctx.room.hostId;
      }

      broadcastRoom(io, ctx.room);
      reply({ ok: true });
    });

    socket.on('disconnect', () => {
      detachSocketFromCurrentRoom(io, socket, false);
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BlindRank server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start BlindRank server:', err);
  process.exit(1);
});
