import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileJson,
  ImagePlus,
  Layers,
  ListPlus,
  Play,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type Deck,
  type DeckItem,
  MAX_DECK_ITEMS,
  sanitizeImageUrl,
} from '../shared/types.ts';
import {
  compressImageFile,
  exportDeckToJson,
  parseImportedDeckJson,
} from '../utils/deckStorage.ts';
import { CardImage } from './CardImage.tsx';

interface DeckStudioViewProps {
  decks: Deck[];
  initialDeckId?: string | null;
  inHostedLobby: boolean;
  onSaveDeck: (deck: Deck) => void;
  onDeleteDeck: (deckId: string) => void;
  onUseDeck: (deck: Deck) => void;
}

function createBlankDeck(): Deck {
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'Untitled Custom Deck',
    description: 'A custom list of prompts to blind rank with friends.',
    category: 'Custom',
    createdAt: Date.now(),
    items: [
      { id: `item-${Date.now()}-1`, label: 'First item', subtitle: '' },
      { id: `item-${Date.now()}-2`, label: 'Second item', subtitle: '' },
      { id: `item-${Date.now()}-3`, label: 'Third item', subtitle: '' },
    ],
  };
}

export function DeckStudioView({
  decks,
  initialDeckId,
  inHostedLobby,
  onSaveDeck,
  onDeleteDeck,
  onUseDeck,
}: DeckStudioViewProps) {
  const [selectedId, setSelectedId] = useState<string>(initialDeckId || decks[0]?.id || '');
  const [draft, setDraft] = useState<Deck | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  const [newLabel, setNewLabel] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newEmoji, setNewEmoji] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);

  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const [showImportModal, setShowImportModal] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);
  const itemImageInputRef = useRef<HTMLInputElement | null>(null);
  const coverImageInputRef = useRef<HTMLInputElement | null>(null);

  const selectedDeck = decks.find((d) => d.id === selectedId) ?? decks[0] ?? null;

  useEffect(() => {
    if (initialDeckId && decks.some((d) => d.id === initialDeckId)) {
      setSelectedId(initialDeckId);
    }
  }, [initialDeckId, decks]);

  useEffect(() => {
    if (selectedDeck) {
      setDraft(structuredClone(selectedDeck));
      setFeedback(null);
    } else {
      setDraft(null);
    }
  }, [selectedDeck?.id]);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const handleCreateNewDeck = () => {
    const fresh = createBlankDeck();
    onSaveDeck(fresh);
    setSelectedId(fresh.id);
    setDraft(structuredClone(fresh));
    showToast('ok', 'Created a new custom deck. Add your items below!');
  };

  const persistDraft = (updated: Deck, notify = false) => {
    setDraft(updated);
    if (updated.title.trim() && updated.items.length >= 3) {
      onSaveDeck(updated);
      if (notify) showToast('ok', 'Deck changes saved.');
    }
  };

  const handleCoverFileChange = async (file: File | undefined) => {
    if (!file || !draft) return;
    setUploadingImage(true);
    try {
      const compressed = await compressImageFile(file);
      persistDraft({ ...draft, coverImage: compressed });
      showToast('ok', 'Cover image compressed and attached.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleNewItemFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadingImage(true);
    try {
      const compressed = await compressImageFile(file);
      setNewImageUrl(compressed);
      showToast('ok', 'Card image ready.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleReplaceItemImage = async (itemId: string, file: File | undefined) => {
    if (!file || !draft) return;
    setUploadingImage(true);
    try {
      const compressed = await compressImageFile(file);
      const nextItems = draft.items.map((it) =>
        it.id === itemId ? { ...it, imageUrl: compressed } : it
      );
      persistDraft({ ...draft, items: nextItems });
      showToast('ok', 'Updated card photo.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const label = newLabel.trim();
    if (!label) {
      showToast('err', 'Enter a card title first.');
      return;
    }
    if (draft.items.length >= MAX_DECK_ITEMS) {
      showToast('err', `Decks can hold up to ${MAX_DECK_ITEMS} items.`);
      return;
    }

    const cleanImg = newImageUrl.trim() ? sanitizeImageUrl(newImageUrl.trim()) : undefined;
    if (newImageUrl.trim() && !cleanImg) {
      showToast('err', 'Image URL must start with https:// or be an uploaded JPG/PNG/WebP photo.');
      return;
    }

    const item: DeckItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.slice(0, 80),
      subtitle: newSubtitle.trim().slice(0, 120) || undefined,
      emoji: newEmoji.trim().slice(0, 8) || undefined,
      imageUrl: cleanImg,
    };

    persistDraft({ ...draft, items: [...draft.items, item] });
    setNewLabel('');
    setNewSubtitle('');
    setNewEmoji('');
    setNewImageUrl('');
  };

  const handleBulkAdd = () => {
    if (!draft) return;
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const remainingCapacity = Math.max(0, MAX_DECK_ITEMS - draft.items.length);
    const toAdd: DeckItem[] = lines.slice(0, remainingCapacity).map((line, i) => {
      const [labelPart, subPart] = line.split('|').map((s) => s.trim());
      return {
        id: `item-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        label: labelPart.slice(0, 80),
        subtitle: subPart ? subPart.slice(0, 120) : undefined,
      };
    });

    persistDraft({ ...draft, items: [...draft.items, ...toAdd] });
    setBulkText('');
    setShowBulkAdd(false);
    showToast('ok', `Added ${toAdd.length} items to "${draft.title}".`);
  };

  const handleUpdateItemField = (itemId: string, patch: Partial<DeckItem>) => {
    if (!draft) return;
    const nextItems = draft.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
    persistDraft({ ...draft, items: nextItems });
  };

  const handleRemoveItem = (itemId: string) => {
    if (!draft) return;
    const nextItems = draft.items.filter((it) => it.id !== itemId);
    setDraft({ ...draft, items: nextItems });
    if (nextItems.length >= 3) {
      onSaveDeck({ ...draft, items: nextItems });
    }
  };

  const handleDownloadJson = () => {
    if (!draft) return;
    const json = exportDeckToJson(draft);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug =
      draft.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'blindrank-deck';
    a.href = url;
    a.download = `${slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ok', `Downloaded ${slug}.json`);
  };

  const handleCopyJson = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(exportDeckToJson(draft));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      showToast('err', 'Could not copy JSON to clipboard.');
    }
  };

  const handleImportJsonSubmit = () => {
    setImportError(null);
    const { deck, error } = parseImportedDeckJson(importJsonText);
    if (error || !deck) {
      setImportError(error || 'Could not import deck.');
      return;
    }
    onSaveDeck(deck);
    setSelectedId(deck.id);
    setDraft(structuredClone(deck));
    setImportJsonText('');
    setShowImportModal(false);
    showToast('ok', `Imported "${deck.title}" (${deck.items.length} cards).`);
  };

  const handleImportJsonFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setImportJsonText(text);
      const { deck, error } = parseImportedDeckJson(text);
      if (error || !deck) {
        setImportError(error || 'Invalid JSON deck file.');
        setShowImportModal(true);
        return;
      }
      onSaveDeck(deck);
      setSelectedId(deck.id);
      setDraft(structuredClone(deck));
      setShowImportModal(false);
      setImportJsonText('');
      showToast('ok', `Imported "${deck.title}" (${deck.items.length} cards).`);
    } catch {
      setImportError('Failed to read selected file.');
      setShowImportModal(true);
    }
  };

  const handleDeleteCurrent = () => {
    if (!draft) return;
    const remaining = decks.filter((d) => d.id !== draft.id);
    onDeleteDeck(draft.id);
    setSelectedId(remaining[0]?.id || '');
    showToast('ok', `Deleted "${draft.title}".`);
  };

  const handleUseCurrentDeck = () => {
    if (!draft) return;
    if (draft.items.length < 3) {
      showToast('err', 'Add at least 3 items before attaching this deck.');
      return;
    }
    onSaveDeck(draft);
    onUseDeck(draft);
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">
      {/* Studio Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D8DDD6] pb-5">
        <div>
          <p className="text-xs font-medium text-[#56635C]">
            Deck Studio <span aria-hidden="true">·</span> Your custom decks &amp; JSON sharing
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#18201C]">
            Build your own prompt decks
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setShowImportModal(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3.5 py-2 text-xs font-medium text-[#18201C] transition-colors hover:bg-[#F3F4F2] whitespace-nowrap"
          >
            <FileJson className="h-4 w-4 text-[#1B4D3E]" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={handleCreateNewDeck}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1B4D3E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#143B2F] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Custom Deck
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mt-4 rounded-lg border px-4 py-2.5 text-sm font-medium ${
            feedback.kind === 'err'
              ? 'border-[#B83B32]/30 bg-[#FCECEB] text-[#8C2821]'
              : 'border-[#1B4D3E]/25 bg-[#E7F0EC] text-[#143B2F]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {decks.length === 0 || !draft ? (
        <section className="mt-8 rounded-2xl border border-[#D8DDD6] bg-white p-8 text-center sm:p-12">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#E7F0EC] text-[#1B4D3E]">
            <Layers className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-bold text-[#18201C]">
            No custom decks yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#56635C]">
            You can always type prompts live during a round—or build reusable custom decks here with
            your own text, photos, and shareable JSON files.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleCreateNewDeck}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1B4D3E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#143B2F]"
            >
              <Plus className="h-4 w-4" />
              Create Custom Deck
            </button>
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setShowImportModal(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#D8DDD6] bg-white px-4 py-2.5 text-sm font-medium text-[#18201C] hover:bg-[#F3F4F2]"
            >
              <FileJson className="h-4 w-4 text-[#1B4D3E]" />
              Import JSON Deck
            </button>
          </div>
        </section>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Left Sidebar: Custom Deck Collection */}
          <aside className="lg:col-span-4">
            <div className="rounded-2xl border border-[#D8DDD6] bg-white p-4">
              <div className="flex items-center justify-between px-1 pb-2">
                <h2 className="text-xs font-semibold text-[#56635C]">Your Custom Decks</h2>
                <span className="font-mono text-xs text-[#56635C] tabular-nums">{decks.length}</span>
              </div>
              <ul className="space-y-1.5">
                {decks.map((d) => {
                  const active = d.id === draft.id;
                  return (
                    <li key={d.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(d.id)}
                        className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                          active
                            ? 'border-[#1B4D3E] bg-[#E7F0EC]/55'
                            : 'border-transparent hover:bg-[#F3F4F2]'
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
                            {d.items.length} cards
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>

          {/* Right Workspace: Custom Deck Editor */}
          <div className="space-y-6 lg:col-span-8">
            <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAECE8] pb-4">
                <div className="text-xs font-medium text-[#56635C]">
                  Custom Deck <span aria-hidden="true">·</span>{' '}
                  <span className="font-mono tabular-nums">
                    {draft.items.length}/{MAX_DECK_ITEMS} items
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#18201C] hover:bg-[#F3F4F2] whitespace-nowrap"
                  >
                    {copiedJson ? <Check className="h-3.5 w-3.5 text-[#1B4D3E]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedJson ? 'JSON copied' : 'Copy JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#18201C] hover:bg-[#F3F4F2] whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export .json
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteCurrent}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-medium text-[#B83B32] hover:border-[#B83B32]/40 hover:bg-[#FCECEB] whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={handleUseCurrentDeck}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1B4D3E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#143B2F] whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {inHostedLobby ? 'Attach to Room' : 'Use at Table'}
                  </button>
                </div>
              </div>

              <div className="mt-5 grid gap-5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <CardImage
                    src={draft.coverImage || draft.items.find((i) => i.imageUrl)?.imageUrl}
                    alt={draft.title}
                    emoji={draft.items[0]?.emoji}
                    className="h-36 w-full rounded-xl border border-[#D8DDD6]"
                  />
                  <div className="mt-2.5 flex gap-2">
                    <input
                      ref={coverImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        void handleCoverFileChange(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => coverImageInputRef.current?.click()}
                      className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-2.5 py-1.5 text-xs font-medium text-[#18201C] hover:bg-[#EAECE8]"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#1B4D3E]" />
                      Cover photo
                    </button>
                    {draft.coverImage && (
                      <button
                        type="button"
                        onClick={() => persistDraft({ ...draft, coverImage: undefined })}
                        className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-[#D8DDD6] px-2 text-xs text-[#56635C] hover:text-[#B83B32]"
                        aria-label="Remove cover photo"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3.5 sm:col-span-8">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#56635C]">Deck Title</label>
                      <input
                        type="text"
                        maxLength={70}
                        value={draft.title}
                        onChange={(e) => persistDraft({ ...draft, title: e.target.value })}
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-2 text-sm font-semibold text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#56635C]">Category</label>
                      <input
                        type="text"
                        maxLength={32}
                        value={draft.category}
                        onChange={(e) => persistDraft({ ...draft, category: e.target.value })}
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-2 text-sm text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#56635C]">Description</label>
                    <input
                      type="text"
                      maxLength={200}
                      value={draft.description}
                      onChange={(e) => persistDraft({ ...draft, description: e.target.value })}
                      className="mt-1 w-full min-h-[40px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-2 text-sm text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Add New Items */}
            <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-[#18201C]">Add Ranking Items</h2>
                <button
                  type="button"
                  onClick={() => setShowBulkAdd((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4D3E] hover:underline whitespace-nowrap"
                >
                  <ListPlus className="h-3.5 w-3.5" />
                  {showBulkAdd ? 'Single item form' : 'Paste a list of items'}
                </button>
              </div>

              {showBulkAdd ? (
                <div className="mt-4 space-y-3">
                  <p className="text-xs text-[#56635C]">
                    Enter one item per line. Optionally separate a subtitle with <code>|</code>.
                  </p>
                  <textarea
                    rows={5}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={'Curly Fries | Seasoned spiral crunch\nWaffle Fries | Built for dipping\nShoestring Fries | Extra crispy'}
                    className="w-full rounded-xl border border-[#D8DDD6] bg-[#F8F9F7] p-3 text-sm text-[#18201C] placeholder:text-[#86928A] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBulkAdd(false)}
                      className="min-h-[40px] rounded-lg border border-[#D8DDD6] px-4 py-2 text-xs font-medium text-[#56635C] hover:text-[#18201C]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkAdd}
                      className="min-h-[40px] rounded-lg bg-[#1B4D3E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143B2F]"
                    >
                      Add All Lines
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleAddItem} className="mt-4 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <label className="block text-xs font-medium text-[#56635C]">Item Name *</label>
                      <input
                        type="text"
                        maxLength={80}
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                        placeholder="e.g. Matcha Latte"
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-2 text-sm text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label className="block text-xs font-medium text-[#56635C]">
                        Short Subtitle (optional)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={newSubtitle}
                        onChange={(e) => setNewSubtitle(e.target.value)}
                        placeholder="e.g. Iced oat milk"
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-2 text-sm text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#56635C]">Emoji</label>
                      <input
                        type="text"
                        maxLength={8}
                        value={newEmoji}
                        onChange={(e) => setNewEmoji(e.target.value)}
                        placeholder="🍵"
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-2 text-center text-sm text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[220px] flex-1">
                      <label className="block text-xs font-medium text-[#56635C]">
                        Card Photo (upload or paste https:// URL)
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="text"
                          value={newImageUrl.startsWith('data:image/') ? '[Uploaded photo attached]' : newImageUrl}
                          readOnly={newImageUrl.startsWith('data:image/')}
                          onChange={(e) => setNewImageUrl(e.target.value)}
                          placeholder="https://example.com/photo.jpg"
                          className="w-full min-h-[40px] rounded-lg border border-[#D8DDD6] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                        />
                        {newImageUrl && (
                          <button
                            type="button"
                            onClick={() => setNewImageUrl('')}
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#D8DDD6] text-[#56635C] hover:text-[#B83B32]"
                            aria-label="Clear image"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      ref={itemImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        void handleNewItemFileChange(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => itemImageInputRef.current?.click()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8DDD6] bg-white px-3.5 py-2 text-xs font-medium text-[#18201C] hover:bg-[#F3F4F2] whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5 text-[#1B4D3E]" />
                      {uploadingImage ? 'Compressing...' : 'Upload Photo'}
                    </button>

                    <button
                      type="submit"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1B4D3E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143B2F] whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" />
                      Add Card
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Cards List */}
            <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
              <div className="flex items-center justify-between gap-2 pb-4">
                <h2 className="font-display text-lg font-bold text-[#18201C]">
                  Cards in Deck ({draft.items.length})
                </h2>
                {draft.items.length < 3 && (
                  <span className="text-xs font-medium text-[#B83B32]">
                    Minimum 3 cards required to save
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {draft.items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-3 rounded-xl border border-[#EAECE8] bg-[#F8F9F7] p-3"
                  >
                    <div className="relative shrink-0">
                      <CardImage
                        src={item.imageUrl}
                        alt={item.label}
                        emoji={item.emoji}
                        compact
                        className="h-14 w-14 rounded-lg border border-[#D8DDD6]"
                      />
                      <label
                        title="Upload photo for this card"
                        className="absolute -right-1.5 -bottom-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-[#D8DDD6] bg-white text-[#1B4D3E] shadow-xs hover:bg-[#E7F0EC]"
                      >
                        <ImagePlus className="h-3 w-3" />
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            void handleReplaceItemImage(item.id, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <input
                        type="text"
                        maxLength={80}
                        value={item.label}
                        onChange={(e) => handleUpdateItemField(item.id, { label: e.target.value })}
                        aria-label={`Card ${idx + 1} title`}
                        className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold text-[#18201C] hover:border-[#D8DDD6] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                      />
                      <input
                        type="text"
                        maxLength={120}
                        value={item.subtitle || ''}
                        placeholder="Add note..."
                        onChange={(e) =>
                          handleUpdateItemField(item.id, {
                            subtitle: e.target.value || undefined,
                          })
                        }
                        aria-label={`Card ${idx + 1} subtitle`}
                        className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-[#56635C] hover:border-[#D8DDD6] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveItem(item.id)}
                      aria-label={`Remove ${item.label}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#7B8780] hover:bg-[#FCECEB] hover:text-[#B83B32]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* JSON Import Modal */}
      {showImportModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-json-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#18201C]/45 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#D8DDD6] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 id="import-json-title" className="font-display text-xl font-bold text-[#18201C]">
                Import Shareable JSON Deck
              </h2>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#56635C] hover:bg-[#F3F4F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-[#56635C]">
              Upload a <code>.json</code> file exported from BlindRank or paste deck JSON below.
              Requires a <code>title</code> and at least 3 <code>items</code> with <code>label</code>.
            </p>

            <div className="mt-4">
              <input
                ref={jsonFileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleImportJsonFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => jsonFileInputRef.current?.click()}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#B7C2B9] bg-[#F8F9F7] px-4 py-2.5 text-xs font-semibold text-[#18201C] hover:border-[#1B4D3E] hover:bg-[#E7F0EC]/45"
              >
                <Upload className="h-4 w-4 text-[#1B4D3E]" />
                Choose .json file from your device
              </button>
            </div>

            <div className="mt-4">
              <label htmlFor="json-paste" className="block text-xs font-medium text-[#56635C]">
                Or paste JSON directly
              </label>
              <textarea
                id="json-paste"
                rows={6}
                value={importJsonText}
                onChange={(e) => setImportJsonText(e.target.value)}
                placeholder={'{\n  "title": "Top 90s Cartoons",\n  "items": [\n    { "label": "Avatar", "emoji": "🌊" },\n    { "label": "SpongeBob", "emoji": "🧽" },\n    { "label": "Rugrats", "emoji": "🍼" }\n  ]\n}'}
                className="mt-1.5 w-full rounded-xl border border-[#D8DDD6] bg-[#F8F9F7] p-3 font-mono text-xs text-[#18201C] focus:border-[#1B4D3E] focus:bg-white focus:outline-none"
              />
            </div>

            {importError && (
              <p className="mt-3 rounded-lg bg-[#FCECEB] px-3 py-2 text-xs font-medium text-[#8C2821]">
                {importError}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="min-h-[40px] rounded-lg border border-[#D8DDD6] px-4 py-2 text-xs font-medium text-[#56635C] hover:text-[#18201C]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportJsonSubmit}
                className="min-h-[40px] rounded-lg bg-[#1B4D3E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143B2F]"
              >
                Import Deck
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
