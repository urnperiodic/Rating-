import {
  type Deck,
  MAX_IMAGE_DATA_URL_LENGTH,
  sanitizeDeck,
  sanitizeImageUrl,
} from '../shared/types.ts';

const CUSTOM_DECKS_KEY = 'blindrank_custom_decks_v1';
const PLAYER_NAME_KEY = 'blindrank_player_name_v1';
const SESSION_TOKEN_KEY = 'blindrank_session_token_v1';

export function loadCustomDecks(): Deck[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_DECKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: Deck[] = [];
    for (const item of parsed) {
      const clean = sanitizeDeck(item);
      if (clean) {
        valid.push(clean);
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveCustomDecks(decks: Deck[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_DECKS_KEY, JSON.stringify(decks));
  } catch {
    // localStorage quota exceeded
  }
}

export function loadSavedPlayerName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(PLAYER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PLAYER_NAME_KEY, name);
  } catch {
    // ignore
  }
}

export function getOrCreateSessionToken(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (existing && existing.length >= 12) return existing;
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    return token;
  } catch {
    return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export async function compressImageFile(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WebP image.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Image file must be smaller than 8 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  const maxSide = 480;
  let { width, height } = img;
  if (width > maxSide || height > maxSide) {
    const ratio = Math.min(maxSide / width, maxSide / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas image processing is unavailable in this browser.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.82;
  let output = canvas.toDataURL('image/jpeg', quality);
  while (output.length > MAX_IMAGE_DATA_URL_LENGTH && quality > 0.35) {
    quality -= 0.12;
    output = canvas.toDataURL('image/jpeg', quality);
  }

  const verified = sanitizeImageUrl(output);
  if (!verified) {
    throw new Error('Compressed image exceeded safe size limit. Try a smaller photo.');
  }
  return verified;
}

export function exportDeckToJson(deck: Deck): string {
  const cleanExport = {
    format: 'blindrank-deck-v1',
    title: deck.title,
    description: deck.description,
    category: deck.category,
    coverImage: deck.coverImage,
    items: deck.items.map((item) => ({
      id: item.id,
      label: item.label,
      ...(item.subtitle ? { subtitle: item.subtitle } : {}),
      ...(item.emoji ? { emoji: item.emoji } : {}),
      ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
    })),
  };
  return JSON.stringify(cleanExport, null, 2);
}

export function parseImportedDeckJson(rawJson: string): { deck?: Deck; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { error: 'Invalid JSON syntax. Please check the pasted text or file.' };
  }

  const sanitized = sanitizeDeck(parsed);
  if (!sanitized) {
    return {
      error: 'Deck must include a title and at least 3 valid items (each with a "label").',
    };
  }

  return {
    deck: {
      ...sanitized,
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    },
  };
}
