import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { type ChatMessage, MAX_CHAT_MESSAGE_LENGTH } from '../shared/types.ts';

interface RoomChatProps {
  roomCode: string;
  myPlayerId: string;
  messages: ChatMessage[];
  isOpen: boolean;
  onClose: () => void;
  onSendMessage: (text: string) => Promise<boolean>;
}

function formatTime(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function RoomChat({
  roomCode,
  myPlayerId,
  messages,
  isOpen,
  onClose,
  onSendMessage,
}: RoomChatProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      inputRef.current?.focus();
    }
  }, [isOpen, messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    const ok = await onSendMessage(trimmed);
    setSending(false);
    if (ok) {
      setText('');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-label="Room chat"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-[#D8DDD6] bg-white shadow-xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#D8DDD6] px-5 py-4">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#1B4D3E]" />
          <div>
            <h2 className="font-display text-base font-bold text-[#18201C]">Room Chat</h2>
            <p className="text-xs text-[#56635C]">
              Room <span className="font-mono">{roomCode}</span> <span aria-hidden="true">·</span>{' '}
              <span className="font-mono tabular-nums">{messages.length}</span>{' '}
              {messages.length === 1 ? 'message' : 'messages'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close room chat"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#56635C] transition-colors hover:bg-[#F3F4F2] hover:text-[#18201C]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-[#F8F9F7]">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-4">
            <MessageSquare className="h-8 w-8 text-[#B7C2B9]" />
            <p className="mt-2 text-sm font-medium text-[#18201C]">No messages yet</p>
            <p className="mt-1 text-xs leading-relaxed text-[#56635C]">
              Debate rankings, react to surprise prompts, or suggest the next topic here.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.playerId === myPlayerId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] text-[#56635C]">
                  <span className="font-semibold text-[#18201C]">
                    {isMine ? 'You' : msg.playerName}
                  </span>
                  {msg.isPromptGiver && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#1B4D3E]">Prompt Giver</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatTime(msg.createdAt)}</span>
                </div>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                    isMine
                      ? 'rounded-tr-sm bg-[#1B4D3E] text-white'
                      : 'rounded-tl-sm border border-[#D8DDD6] bg-white text-[#18201C]'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[#D8DDD6] bg-white p-3.5"
      >
        <input
          ref={inputRef}
          type="text"
          maxLength={MAX_CHAT_MESSAGE_LENGTH}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message the table..."
          className="min-h-[42px] flex-1 rounded-xl border border-[#D8DDD6] bg-[#F8F9F7] px-3.5 py-2 text-sm text-[#18201C] placeholder:text-[#7B8780] focus:border-[#1B4D3E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]/20"
        />
        <button
          type="submit"
          disabled={!text.trim() || sending}
          aria-label="Send chat message"
          className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-[#1B4D3E] text-white transition-colors hover:bg-[#143B2F] disabled:opacity-45"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
