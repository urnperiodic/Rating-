import Peer, { type DataConnection } from 'peerjs';
import {
  type ChatMessage,
  type Deck,
  type PublicRoomState,
  type RoomSettings,
  type SocketResponse,
} from '../shared/types.ts';
import { RoomEngine, generateRoomCode } from '../shared/roomEngine.ts';
import { getSocket } from './socketClient.ts';

export type TransportMode = 'socketio' | 'peerjs';

export interface RoomTransportCallbacks {
  onRoomState: (state: PublicRoomState) => void;
  onChatMessage: (message: ChatMessage) => void;
  onKicked: (payload: { message?: string }) => void;
}

interface RpcRequestFrame {
  type: 'rpc';
  reqId: string;
  event: string;
  payload?: unknown;
}

interface RpcResponseFrame {
  type: 'rpc-res';
  reqId: string;
  response: SocketResponse<unknown>;
}

interface StatePushFrame {
  type: 'room:state';
  state: PublicRoomState;
}

interface ChatPushFrame {
  type: 'chat:message';
  message: ChatMessage;
}

interface KickedPushFrame {
  type: 'room:kicked';
  message: string;
}

type PeerWireFrame =
  | RpcRequestFrame
  | RpcResponseFrame
  | StatePushFrame
  | ChatPushFrame
  | KickedPushFrame;

const PEER_PREFIX = 'blindrank-room-v1-';

class RoomTransport {
  private modePromise: Promise<TransportMode> | null = null;
  private socketBound = false;
  private listeners = new Set<RoomTransportCallbacks>();

  // Reconnection metadata for Socket.IO
  private lastJoinMeta: { code: string; playerName: string; sessionToken: string } | null = null;

  // PeerJS P2P state
  private peer: Peer | null = null;
  private p2pRole: 'host' | 'guest' | null = null;
  private hostEngine: RoomEngine | null = null;
  private hostPlayerId: string | null = null;
  private hostTimerInterval: number | null = null;
  private connToPlayerId = new Map<DataConnection, string>();
  private playerIdToConn = new Map<string, DataConnection>();

  // Guest-side PeerJS state
  private guestConn: DataConnection | null = null;
  private intentionalLeave = false;
  private pendingRpcs = new Map<
    string,
    {
      resolve: (res: SocketResponse<unknown>) => void;
      timer: number;
    }
  >();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => {
        if (this.p2pRole === 'host' && this.peer) {
          this.notifyGuestsOfHostClose();
          this.cleanupPeerSession();
        } else if (this.p2pRole === 'guest' && this.guestConn) {
          this.intentionalLeave = true;
          this.cleanupPeerSession();
        }
      });
    }
  }

  subscribe(callbacks: RoomTransportCallbacks): () => void {
    this.listeners.add(callbacks);
    // Warm up backend detection in the background so hosting/joining is instant
    void this.resolveMode();
    return () => {
      this.listeners.delete(callbacks);
    };
  }

  private emitRoomState(state: PublicRoomState): void {
    for (const cb of this.listeners) {
      cb.onRoomState(state);
    }
  }

  private emitChatMessage(message: ChatMessage): void {
    for (const cb of this.listeners) {
      cb.onChatMessage(message);
    }
  }

  private emitKicked(payload: { message?: string }): void {
    for (const cb of this.listeners) {
      cb.onKicked(payload);
    }
  }

  /**
   * Detects whether the Express + Socket.IO server is reachable.
   * Falls back seamlessly to zero-API-key PeerJS WebRTC P2P when hosted statically
   * (such as GitHub Pages).
   */
  private resolveMode(): Promise<TransportMode> {
    if (!this.modePromise) {
      this.modePromise = this.detectBackendMode().then((mode) => {
        if (mode === 'socketio') {
          this.bindSocketEvents();
        }
        return mode;
      });
    }
    return this.modePromise;
  }

  private async detectBackendMode(): Promise<TransportMode> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return 'peerjs';
    }
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 1600);
    try {
      const res = await fetch('./api/health', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as { ok?: boolean };
        if (data?.ok === true) {
          return 'socketio';
        }
      }
      return 'peerjs';
    } catch {
      return 'peerjs';
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  private bindSocketEvents(): void {
    if (this.socketBound) return;
    this.socketBound = true;
    const socket = getSocket();

    socket.on('room:state', (state: PublicRoomState) => {
      this.emitRoomState(state);
    });

    socket.on('chat:message', (message: ChatMessage) => {
      this.emitChatMessage(message);
    });

    socket.on('room:kicked', (payload: { message?: string }) => {
      this.lastJoinMeta = null;
      this.emitKicked(payload);
    });

    socket.on('connect', () => {
      const meta = this.lastJoinMeta;
      if (!meta) return;
      socket.emit('room:join', meta, (res: SocketResponse<PublicRoomState>) => {
        if (res?.ok && res.data) {
          this.emitRoomState(res.data);
        }
      });
    });
  }

  private emitSocketWithAck<T = undefined>(
    event: string,
    payload?: unknown
  ): Promise<SocketResponse<T>> {
    this.bindSocketEvents();
    const socket = getSocket();
    return new Promise<SocketResponse<T>>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: 'Connection timed out. Please try again.' });
        }
      }, 10000);

      const ack = (res: SocketResponse<T>) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(res ?? { ok: false, error: 'Unexpected empty response.' });
        }
      };

      if (payload === undefined) {
        socket.emit(event, ack);
      } else {
        socket.emit(event, payload, ack);
      }
    });
  }

  // ==================== PeerJS P2P Host Helpers ====================

  private notifyGuestsOfHostClose(): void {
    const frame: KickedPushFrame = {
      type: 'room:kicked',
      message: 'The host closed the room.',
    };
    for (const conn of this.connToPlayerId.keys()) {
      try {
        if (conn.open) conn.send(frame);
      } catch {
        // Ignore errors while tearing down
      }
    }
  }

  private cleanupPeerSession(): void {
    if (this.hostTimerInterval !== null) {
      window.clearInterval(this.hostTimerInterval);
      this.hostTimerInterval = null;
    }

    for (const pending of this.pendingRpcs.values()) {
      window.clearTimeout(pending.timer);
      pending.resolve({ ok: false, error: 'Connection closed.' });
    }
    this.pendingRpcs.clear();

    for (const conn of this.connToPlayerId.keys()) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
    this.connToPlayerId.clear();
    this.playerIdToConn.clear();

    if (this.guestConn) {
      try {
        this.guestConn.close();
      } catch {
        // Ignore
      }
      this.guestConn = null;
    }

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
    }

    this.hostEngine = null;
    this.hostPlayerId = null;
    this.p2pRole = null;
  }

  private broadcastHostRoomState(): void {
    if (!this.hostEngine || !this.hostPlayerId) return;

    const hostState = this.hostEngine.buildStateForPlayer(this.hostPlayerId);
    if (hostState) {
      this.emitRoomState(hostState);
    }

    for (const [playerId, conn] of this.playerIdToConn.entries()) {
      if (!conn.open) continue;
      const state = this.hostEngine.buildStateForPlayer(playerId);
      if (state) {
        const frame: StatePushFrame = { type: 'room:state', state };
        try {
          conn.send(frame);
        } catch {
          // Ignore broken peer write; close listener will clean up
        }
      }
    }
  }

  private broadcastHostChat(message: ChatMessage): void {
    this.emitChatMessage(message);
    const frame: ChatPushFrame = { type: 'chat:message', message };
    for (const conn of this.playerIdToConn.values()) {
      if (!conn.open) continue;
      try {
        conn.send(frame);
      } catch {
        // Ignore broken peer write
      }
    }
  }

  private executeHostAction(
    actorId: string,
    event: string,
    payload: Record<string, unknown> | undefined
  ): SocketResponse<unknown> {
    const engine = this.hostEngine;
    if (!engine) return { ok: false, error: 'Room is no longer active.' };

    switch (event) {
      case 'chat:send': {
        const res = engine.sendChat(actorId, payload?.text);
        if (res.ok && res.data) {
          this.broadcastHostChat(res.data);
        }
        return res;
      }
      case 'room:setPromptGiver': {
        const res = engine.setPromptGiver(actorId, payload?.targetPlayerId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'room:updateSettings': {
        const res = engine.updateSettings(
          actorId,
          payload?.settings as Partial<RoomSettings> | undefined
        );
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'room:selectDeck': {
        const res = engine.selectDeck(actorId, payload?.deck);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'room:kickPlayer': {
        const { res, kickedPlayerId } = engine.kickPlayer(actorId, payload?.targetPlayerId);
        if (kickedPlayerId) {
          const kickedConn = this.playerIdToConn.get(kickedPlayerId);
          if (kickedConn) {
            this.playerIdToConn.delete(kickedPlayerId);
            this.connToPlayerId.delete(kickedConn);
            try {
              if (kickedConn.open) {
                const kickedFrame: KickedPushFrame = {
                  type: 'room:kicked',
                  message: 'The host removed you from the room.',
                };
                kickedConn.send(kickedFrame);
              }
            } catch {
              // Ignore
            }
            window.setTimeout(() => {
              try {
                kickedConn.close();
              } catch {
                // Ignore
              }
            }, 120);
          }
        }
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:start': {
        const res = engine.startGame(actorId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:sendPrompt': {
        const res = engine.sendPrompt(actorId, {
          label: typeof payload?.label === 'string' ? payload.label : undefined,
          subtitle: typeof payload?.subtitle === 'string' ? payload.subtitle : undefined,
          emoji: typeof payload?.emoji === 'string' ? payload.emoji : undefined,
          imageUrl: typeof payload?.imageUrl === 'string' ? payload.imageUrl : undefined,
        });
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:placeCard': {
        const res = engine.placeCard(actorId, payload?.slotIndex);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:skipCard': {
        const res = engine.skipCard(actorId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:swapSlots': {
        const res = engine.swapSlots(actorId, payload?.indexA, payload?.indexB);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:forceReveal': {
        const res = engine.forceReveal(actorId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'vote:cast': {
        const res = engine.castVote(actorId, payload?.targetPlayerId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'vote:finalize': {
        const res = engine.finalizeVoting(actorId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:playAgain': {
        const res = engine.playAgain(actorId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      case 'game:returnToLobby': {
        const res = engine.returnToLobby(actorId);
        if (res.ok) this.broadcastHostRoomState();
        return res;
      }
      default:
        return { ok: false, error: 'Unsupported room action.' };
    }
  }

  private attachHostGuestConnection(conn: DataConnection): void {
    const sendReply = (reqId: string, response: SocketResponse<unknown>) => {
      const frame: RpcResponseFrame = { type: 'rpc-res', reqId, response };
      try {
        if (conn.open) conn.send(frame);
      } catch {
        // Ignore write failures on closing connection
      }
    };

    conn.on('data', (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const frame = raw as Partial<PeerWireFrame>;
      if (frame.type !== 'rpc' || typeof frame.reqId !== 'string' || typeof frame.event !== 'string') {
        return;
      }

      const payload =
        frame.payload && typeof frame.payload === 'object'
          ? (frame.payload as Record<string, unknown>)
          : undefined;

      if (frame.event === 'room:join') {
        if (!this.hostEngine) {
          sendReply(frame.reqId, { ok: false, error: 'Room is no longer active.' });
          return;
        }
        const joinResult = this.hostEngine.joinPlayer({
          playerName: typeof payload?.playerName === 'string' ? payload.playerName : undefined,
          sessionToken: typeof payload?.sessionToken === 'string' ? payload.sessionToken : undefined,
        });

        if (!joinResult.ok || !joinResult.playerId || !joinResult.state) {
          sendReply(frame.reqId, {
            ok: false,
            error: joinResult.error || 'Could not join this room.',
          });
          return;
        }

        const prevConn = this.playerIdToConn.get(joinResult.playerId);
        if (prevConn && prevConn !== conn) {
          this.connToPlayerId.delete(prevConn);
          try {
            prevConn.close();
          } catch {
            // Ignore
          }
        }

        this.connToPlayerId.set(conn, joinResult.playerId);
        this.playerIdToConn.set(joinResult.playerId, conn);

        sendReply(frame.reqId, { ok: true, data: joinResult.state });
        this.broadcastHostRoomState();
        return;
      }

      const playerId = this.connToPlayerId.get(conn);
      if (!playerId) {
        sendReply(frame.reqId, { ok: false, error: 'You are not in this room.' });
        return;
      }

      if (frame.event === 'room:leave') {
        this.connToPlayerId.delete(conn);
        if (this.playerIdToConn.get(playerId) === conn) {
          this.playerIdToConn.delete(playerId);
        }
        this.hostEngine?.disconnectPlayer(playerId, true);
        sendReply(frame.reqId, { ok: true });
        this.broadcastHostRoomState();
        window.setTimeout(() => {
          try {
            conn.close();
          } catch {
            // Ignore
          }
        }, 80);
        return;
      }

      const res = this.executeHostAction(playerId, frame.event, payload);
      sendReply(frame.reqId, res);
    });

    const handleDisconnect = () => {
      const playerId = this.connToPlayerId.get(conn);
      if (!playerId) return;
      this.connToPlayerId.delete(conn);
      if (this.playerIdToConn.get(playerId) === conn) {
        this.playerIdToConn.delete(playerId);
        if (this.hostEngine?.disconnectPlayer(playerId, false)) {
          this.broadcastHostRoomState();
        }
      }
    };

    conn.on('close', handleDisconnect);
    conn.on('error', handleDisconnect);
  }

  private openPeerWithId(peerId?: string): Promise<Peer> {
    return new Promise<Peer>((resolve, reject) => {
      const peer = peerId ? new Peer(peerId, { debug: 0 }) : new Peer({ debug: 0 });
      let settled = false;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            peer.destroy();
          } catch {
            // Ignore
          }
          reject(new Error('Could not reach the peer signaling server. Please check your connection and try again.'));
        }
      }, 12000);

      peer.once('open', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(peer);
        }
      });

      peer.once('error', (err: Error & { type?: string }) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          try {
            peer.destroy();
          } catch {
            // Ignore
          }
          reject(err);
        }
      });
    });
  }

  private sendGuestRpc<T = undefined>(
    event: string,
    payload?: unknown
  ): Promise<SocketResponse<T>> {
    const conn = this.guestConn;
    if (!conn || !conn.open) {
      return Promise.resolve({ ok: false, error: 'Not connected to the room host.' });
    }

    const reqId = `rpc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const frame: RpcRequestFrame = { type: 'rpc', reqId, event, payload };

    return new Promise<SocketResponse<T>>((resolve) => {
      const timer = window.setTimeout(() => {
        this.pendingRpcs.delete(reqId);
        resolve({ ok: false, error: 'Host did not respond in time. Please try again.' });
      }, 10000);

      this.pendingRpcs.set(reqId, {
        resolve: resolve as (res: SocketResponse<unknown>) => void,
        timer,
      });

      try {
        conn.send(frame);
      } catch {
        window.clearTimeout(timer);
        this.pendingRpcs.delete(reqId);
        resolve({ ok: false, error: 'Failed to reach the room host.' });
      }
    });
  }

  private async dispatchRoomAction<T = undefined>(
    event: string,
    payload?: Record<string, unknown>
  ): Promise<SocketResponse<T>> {
    const mode = await this.resolveMode();
    if (mode === 'socketio') {
      return this.emitSocketWithAck<T>(event, payload);
    }

    if (this.p2pRole === 'host' && this.hostPlayerId) {
      return this.executeHostAction(this.hostPlayerId, event, payload) as SocketResponse<T>;
    }

    if (this.p2pRole === 'guest') {
      return this.sendGuestRpc<T>(event, payload);
    }

    return { ok: false, error: 'You are not currently in a room.' };
  }

  // ==================== Public Room API ====================

  async createRoom(payload: {
    playerName: string;
    sessionToken: string;
    deck: Deck | null;
    settings: RoomSettings;
  }): Promise<SocketResponse<PublicRoomState>> {
    const mode = await this.resolveMode();
    if (mode === 'socketio') {
      const res = await this.emitSocketWithAck<PublicRoomState>('room:create', payload);
      if (res.ok && res.data) {
        this.lastJoinMeta = {
          code: res.data.code,
          playerName: payload.playerName,
          sessionToken: payload.sessionToken,
        };
      }
      return res;
    }

    // PeerJS Host mode
    this.cleanupPeerSession();

    let openedPeer: Peer | null = null;
    let roomCode = '';

    for (let attempt = 0; attempt < 5; attempt++) {
      const candidateCode = generateRoomCode();
      try {
        openedPeer = await this.openPeerWithId(`${PEER_PREFIX}${candidateCode}`);
        roomCode = candidateCode;
        break;
      } catch (err) {
        const typedErr = err as Error & { type?: string };
        if (typedErr?.type === 'unavailable-id') {
          continue;
        }
        return {
          ok: false,
          error:
            typedErr?.message ||
            'Could not open a peer-to-peer room right now. Please try again.',
        };
      }
    }

    if (!openedPeer || !roomCode) {
      return { ok: false, error: 'Could not reserve a room code. Please try again.' };
    }

    const created = RoomEngine.create(roomCode, payload);
    if (!created.ok || !created.engine || !created.hostPlayerId || !created.state) {
      try {
        openedPeer.destroy();
      } catch {
        // Ignore
      }
      return { ok: false, error: created.error || 'Could not create room.' };
    }

    this.peer = openedPeer;
    this.p2pRole = 'host';
    this.hostEngine = created.engine;
    this.hostPlayerId = created.hostPlayerId;

    openedPeer.on('connection', (conn) => {
      this.attachHostGuestConnection(conn);
    });

    this.hostTimerInterval = window.setInterval(() => {
      if (this.hostEngine?.tickTimers()) {
        this.broadcastHostRoomState();
      }
    }, 1000);

    return { ok: true, data: created.state };
  }

  async joinRoom(payload: {
    code: string;
    playerName: string;
    sessionToken: string;
  }): Promise<SocketResponse<PublicRoomState>> {
    const mode = await this.resolveMode();
    if (mode === 'socketio') {
      const res = await this.emitSocketWithAck<PublicRoomState>('room:join', payload);
      if (res.ok && res.data) {
        this.lastJoinMeta = {
          code: res.data.code,
          playerName: payload.playerName,
          sessionToken: payload.sessionToken,
        };
      }
      return res;
    }

    // PeerJS Guest mode
    const cleanCode = payload.code.trim().toUpperCase();
    this.cleanupPeerSession();
    this.intentionalLeave = false;

    let guestPeer: Peer;
    try {
      guestPeer = await this.openPeerWithId();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to peer network.';
      return { ok: false, error: msg };
    }

    this.peer = guestPeer;
    this.p2pRole = 'guest';

    const hostPeerId = `${PEER_PREFIX}${cleanCode}`;
    const conn = guestPeer.connect(hostPeerId, {
      reliable: true,
      serialization: 'json',
    });
    this.guestConn = conn;

    const connected = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({
            ok: false,
            error: `Room "${cleanCode}" did not respond. Make sure the host still has the room open and double-check the 5-letter code.`,
          });
        }
      }, 10000);

      const onPeerError = (err: Error & { type?: string }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (err?.type === 'peer-unavailable') {
          resolve({
            ok: false,
            error: `Room "${cleanCode}" was not found. Make sure the host has the room open and double-check the 5-letter code.`,
          });
        } else {
          resolve({
            ok: false,
            error: err?.message || 'Could not connect to the room host.',
          });
        }
      };

      guestPeer.on('error', onPeerError);

      conn.once('open', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          guestPeer.off('error', onPeerError);
          resolve({ ok: true });
        }
      });

      conn.once('error', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          guestPeer.off('error', onPeerError);
          resolve({
            ok: false,
            error: `Could not connect to room "${cleanCode}".`,
          });
        }
      });
    });

    if (!connected.ok) {
      this.cleanupPeerSession();
      return { ok: false, error: connected.error };
    }

    conn.on('data', (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const frame = raw as Partial<PeerWireFrame>;
      if (frame.type === 'rpc-res' && typeof frame.reqId === 'string' && frame.response) {
        const pending = this.pendingRpcs.get(frame.reqId);
        if (pending) {
          this.pendingRpcs.delete(frame.reqId);
          window.clearTimeout(pending.timer);
          pending.resolve(frame.response);
        }
      } else if (frame.type === 'room:state' && frame.state) {
        this.emitRoomState(frame.state);
      } else if (frame.type === 'chat:message' && frame.message) {
        this.emitChatMessage(frame.message);
      } else if (frame.type === 'room:kicked') {
        this.intentionalLeave = true;
        this.cleanupPeerSession();
        this.emitKicked({ message: frame.message || 'You were removed from the room.' });
      }
    });

    conn.on('close', () => {
      if (!this.intentionalLeave && this.p2pRole === 'guest') {
        this.cleanupPeerSession();
        this.emitKicked({ message: 'Disconnected from the room host.' });
      }
    });

    const joinRes = await this.sendGuestRpc<PublicRoomState>('room:join', {
      code: cleanCode,
      playerName: payload.playerName,
      sessionToken: payload.sessionToken,
    });

    if (!joinRes.ok || !joinRes.data) {
      this.intentionalLeave = true;
      this.cleanupPeerSession();
      return joinRes;
    }

    return joinRes;
  }

  async leaveRoom(): Promise<SocketResponse> {
    const mode = await this.resolveMode();
    if (mode === 'socketio') {
      this.lastJoinMeta = null;
      return this.emitSocketWithAck('room:leave');
    }

    if (this.p2pRole === 'host') {
      this.notifyGuestsOfHostClose();
      this.cleanupPeerSession();
      return { ok: true };
    }

    if (this.p2pRole === 'guest') {
      this.intentionalLeave = true;
      if (this.guestConn?.open) {
        await this.sendGuestRpc('room:leave');
      }
      this.cleanupPeerSession();
      return { ok: true };
    }

    return { ok: true };
  }

  setPromptGiver(targetPlayerId: string): Promise<SocketResponse> {
    return this.dispatchRoomAction('room:setPromptGiver', { targetPlayerId });
  }

  updateSettings(settings: Partial<RoomSettings>): Promise<SocketResponse> {
    return this.dispatchRoomAction('room:updateSettings', { settings });
  }

  selectDeck(deck: Deck | null): Promise<SocketResponse> {
    return this.dispatchRoomAction('room:selectDeck', { deck });
  }

  kickPlayer(targetPlayerId: string): Promise<SocketResponse> {
    return this.dispatchRoomAction('room:kickPlayer', { targetPlayerId });
  }

  startGame(): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:start');
  }

  sendPrompt(payload: {
    label: string;
    subtitle?: string;
    emoji?: string;
    imageUrl?: string;
  }): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:sendPrompt', payload);
  }

  sendChat(text: string): Promise<SocketResponse<ChatMessage>> {
    return this.dispatchRoomAction<ChatMessage>('chat:send', { text });
  }

  placeCard(slotIndex: number): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:placeCard', { slotIndex });
  }

  skipCard(): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:skipCard');
  }

  swapSlots(indexA: number, indexB: number): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:swapSlots', { indexA, indexB });
  }

  forceReveal(): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:forceReveal');
  }

  castVote(targetPlayerId: string): Promise<SocketResponse> {
    return this.dispatchRoomAction('vote:cast', { targetPlayerId });
  }

  finalizeVoting(): Promise<SocketResponse> {
    return this.dispatchRoomAction('vote:finalize');
  }

  playAgain(): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:playAgain');
  }

  returnToLobby(): Promise<SocketResponse> {
    return this.dispatchRoomAction('game:returnToLobby');
  }
}

export const roomTransport = new RoomTransport();
