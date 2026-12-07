export interface DeckItem {
  id: string;
  label: string;
  subtitle?: string;
  emoji?: string;
  imageUrl?: string;
}

export interface Deck {
  id: string;
  title: string;
  description: string;
  category: string;
  coverImage?: string;
  createdAt: number;
  items: DeckItem[];
}

export type TimerOption = null | 15 | 30 | 60;

export interface RoomSettings {
  topic: string;
  slotCount: number; // 3..10
  timerSeconds: TimerOption; // null = Infinite (default)
  maxSkips: number; // 0..2
  maxSwaps: number; // 0..2
  allowSelfVote: boolean;
}

export type RoomPhase = 'LOBBY' | 'PLAYING' | 'VOTING' | 'RESULTS';

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  isHost: boolean;
  isPromptGiver: boolean;
  text: string;
  createdAt: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  connected: boolean;
  isHost: boolean;
  isPromptGiver: boolean;
  placedCount: number;
  finished: boolean;
  awaitingCurrentPrompt: boolean;
  skipsLeft: number;
  swapsLeft: number;
  hasVoted: boolean;
  voteCount: number;
}

export interface RevealedBoard {
  playerId: string;
  playerName: string;
  slots: Array<DeckItem | null>;
  votesReceived: number;
  votedByNames: string[];
}

export interface LiveRankerBoard {
  playerId: string;
  playerName: string;
  slots: Array<DeckItem | null>;
  skippedCardIds: string[];
  placedCount: number;
  finished: boolean;
  awaitingCurrentPrompt: boolean;
}

export interface PlayerPrivateView {
  slots: Array<DeckItem | null>;
  activeCard: DeckItem | null;
  turnDeadline: number | null; // epoch ms if timer is active, null if infinite
  myVoteTargetId: string | null;
  deckSuggestions: DeckItem[] | null; // Only populated for the Prompt Giver during PLAYING when a custom deck is attached
  liveRankerBoards: LiveRankerBoard[] | null; // Only populated for the Host or Prompt Giver during PLAYING
}

export interface PublicRoomState {
  code: string;
  phase: RoomPhase;
  roundNumber: number;
  hostId: string;
  promptGiverId: string;
  settings: RoomSettings;
  deck: {
    id: string;
    title: string;
    description: string;
    category: string;
    coverImage?: string;
    itemCount: number;
  } | null;
  currentPrompt: DeckItem | null;
  promptNumber: number;
  promptHistory: DeckItem[];
  canSendNextPrompt: boolean;
  players: PublicPlayer[];
  chatMessages: ChatMessage[];
  revealedBoards: RevealedBoard[] | null;
  winnerIds: string[];
  myPlayerId: string;
  privateView: PlayerPrivateView;
}

export interface SocketResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  topic: '',
  slotCount: 5,
  timerSeconds: null, // Infinite time default
  maxSkips: 1,
  maxSwaps: 0,
  allowSelfVote: false,
};

export const SAFE_IMAGE_DATA_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/jpg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
];

export const MAX_IMAGE_DATA_URL_LENGTH = 260_000; // ~190KB compressed image cap
export const MAX_DECK_ITEMS = 60;
export const MAX_LABEL_LENGTH = 80;
export const MAX_SUBTITLE_LENGTH = 120;
export const MAX_DECK_TITLE_LENGTH = 70;
export const MAX_DECK_DESC_LENGTH = 200;
export const MAX_PLAYER_NAME_LENGTH = 24;
export const MAX_TOPIC_LENGTH = 80;
export const MAX_CHAT_MESSAGE_LENGTH = 240;

/**
 * Validates that an image URL is either a safe https:// URL
 * or a size-capped raster image data URL (no SVGs, no javascript:).
 */
export function sanitizeImageUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  const lower = trimmed.toLowerCase();
  if (SAFE_IMAGE_DATA_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    if (trimmed.length <= MAX_IMAGE_DATA_URL_LENGTH) {
      return trimmed;
    }
    return undefined;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 1000);
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export function sanitizeText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

export function sanitizeRoomSettings(input: Partial<RoomSettings> | undefined): RoomSettings {
  const topic = sanitizeText(input?.topic, MAX_TOPIC_LENGTH);

  const rawSlots = Number(input?.slotCount);
  const slotCount = Number.isFinite(rawSlots)
    ? Math.max(3, Math.min(10, Math.round(rawSlots)))
    : DEFAULT_ROOM_SETTINGS.slotCount;

  const rawTimer = input?.timerSeconds;
  let timerSeconds: TimerOption = null;
  if (rawTimer === 15 || rawTimer === 30 || rawTimer === 60) {
    timerSeconds = rawTimer;
  }

  const rawSkips = Number(input?.maxSkips);
  const maxSkips = Number.isFinite(rawSkips)
    ? Math.max(0, Math.min(2, Math.round(rawSkips)))
    : DEFAULT_ROOM_SETTINGS.maxSkips;

  const rawSwaps = Number(input?.maxSwaps);
  const maxSwaps = Number.isFinite(rawSwaps)
    ? Math.max(0, Math.min(2, Math.round(rawSwaps)))
    : DEFAULT_ROOM_SETTINGS.maxSwaps;

  return {
    topic,
    slotCount,
    timerSeconds,
    maxSkips,
    maxSwaps,
    allowSelfVote:
      typeof input?.allowSelfVote === 'boolean'
        ? input.allowSelfVote
        : DEFAULT_ROOM_SETTINGS.allowSelfVote,
  };
}

export function sanitizeDeck(raw: unknown): Deck | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const title = sanitizeText(candidate.title, MAX_DECK_TITLE_LENGTH);
  if (!title) return null;

  const rawItems = Array.isArray(candidate.items) ? candidate.items : [];
  const items: DeckItem[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < rawItems.length && items.length < MAX_DECK_ITEMS; i++) {
    const entry = rawItems[i];
    if (!entry || typeof entry !== 'object') continue;
    const itemObj = entry as Record<string, unknown>;
    const label = sanitizeText(itemObj.label, MAX_LABEL_LENGTH);
    if (!label) continue;

    let id = sanitizeText(itemObj.id, 48) || `item-${i + 1}`;
    while (seenIds.has(id)) {
      id = `${id}-${Math.floor(Math.random() * 999)}`;
    }
    seenIds.add(id);

    const subtitle = sanitizeText(itemObj.subtitle, MAX_SUBTITLE_LENGTH) || undefined;
    const emoji = sanitizeText(itemObj.emoji, 8) || undefined;
    const imageUrl = sanitizeImageUrl(itemObj.imageUrl);

    items.push({ id, label, subtitle, emoji, imageUrl });
  }

  if (items.length < 3) return null;

  return {
    id: sanitizeText(candidate.id, 64) || `deck-${Date.now()}`,
    title,
    description: sanitizeText(candidate.description, MAX_DECK_DESC_LENGTH) || 'Custom blind ranking deck',
    category: sanitizeText(candidate.category, 32) || 'Custom',
    coverImage: sanitizeImageUrl(candidate.coverImage),
    createdAt:
      typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt)
        ? candidate.createdAt
        : Date.now(),
    items,
  };
}
