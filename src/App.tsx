import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_ROOM_SETTINGS,
  type ChatMessage,
  type Deck,
  type PublicRoomState,
  type RoomSettings,
  type SocketResponse,
} from './shared/types.ts';
import {
  getOrCreateSessionToken,
  loadCustomDecks,
  loadSavedPlayerName,
  saveCustomDecks,
  savePlayerName,
} from './utils/deckStorage.ts';
import { getSocket } from './utils/socketClient.ts';
import { soundFX } from './utils/sound.ts';
import { type AppTab, TopBar } from './components/TopBar.tsx';
import { HomeView } from './components/HomeView.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { PlayingView } from './components/PlayingView.tsx';
import { RevealVotingView } from './components/RevealVotingView.tsx';
import { DeckStudioView } from './components/DeckStudioView.tsx';
import { RulesView } from './components/RulesView.tsx';
import { RoomChat } from './components/RoomChat.tsx';

export default function App() {
  const [customDecks, setCustomDecks] = useState<Deck[]>(() => loadCustomDecks());
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [studioDeckId, setStudioDeckId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('play');

  const [playerName, setPlayerName] = useState<string>(() => loadSavedPlayerName());
  const [initialRoomCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  });

  const [roomState, setRoomState] = useState<PublicRoomState | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(() => soundFX.isMuted());

  const sessionTokenRef = useRef<string>(getOrCreateSessionToken());
  const activeRoomCodeRef = useRef<string | null>(null);
  const lastPhaseRef = useRef<string | null>(null);
  const lastPromptIdRef = useRef<string | null>(null);
  const playerNameRef = useRef<string>(playerName);
  const isChatOpenRef = useRef<boolean>(isChatOpen);
  const myPlayerIdRef = useRef<string | null>(null);

  useEffect(() => {
    playerNameRef.current = playerName;
  }, [playerName]);

  useEffect(() => {
    isChatOpenRef.current = isChatOpen;
    if (isChatOpen) {
      setUnreadChatCount(0);
    }
  }, [isChatOpen]);

  useEffect(() => {
    activeRoomCodeRef.current = roomState?.code ?? null;
    myPlayerIdRef.current = roomState?.myPlayerId ?? null;
  }, [roomState?.code, roomState?.myPlayerId]);

  // Socket.IO lifecycle, live chat & reconnection
  useEffect(() => {
    const socket = getSocket();

    const handleRoomState = (nextState: PublicRoomState) => {
      if (lastPhaseRef.current && lastPhaseRef.current !== nextState.phase) {
        if (nextState.phase === 'VOTING' || nextState.phase === 'RESULTS') {
          soundFX.playReveal();
        } else if (nextState.phase === 'PLAYING') {
          soundFX.playDeal();
        }
      }

      const incomingPromptId = nextState.currentPrompt?.id ?? null;
      if (
        nextState.phase === 'PLAYING' &&
        incomingPromptId &&
        incomingPromptId !== lastPromptIdRef.current
      ) {
        soundFX.playDeal();
      }

      lastPromptIdRef.current = incomingPromptId;
      lastPhaseRef.current = nextState.phase;
      setRoomState(nextState);
      setErrorMessage(null);
    };

    const handleChatMessage = (message: ChatMessage) => {
      setRoomState((prev) => {
        if (!prev) return prev;
        if (prev.chatMessages.some((m) => m.id === message.id)) {
          return prev;
        }
        return {
          ...prev,
          chatMessages: [...prev.chatMessages, message].slice(-100),
        };
      });

      if (!isChatOpenRef.current && message.playerId !== myPlayerIdRef.current) {
        setUnreadChatCount((c) => c + 1);
      }
    };

    const handleKicked = (payload: { message?: string }) => {
      setRoomState(null);
      setIsChatOpen(false);
      setUnreadChatCount(0);
      activeRoomCodeRef.current = null;
      lastPhaseRef.current = null;
      lastPromptIdRef.current = null;
      setErrorMessage(payload?.message || 'You were removed from the room.');
    };

    const handleReconnect = () => {
      const code = activeRoomCodeRef.current;
      if (!code) return;
      socket.emit(
        'room:join',
        {
          code,
          playerName: playerNameRef.current.trim() || 'Player',
          sessionToken: sessionTokenRef.current,
        },
        (res: SocketResponse<PublicRoomState>) => {
          if (res?.ok && res.data) {
            setRoomState(res.data);
          }
        }
      );
    };

    socket.on('room:state', handleRoomState);
    socket.on('chat:message', handleChatMessage);
    socket.on('room:kicked', handleKicked);
    socket.on('connect', handleReconnect);

    return () => {
      socket.off('room:state', handleRoomState);
      socket.off('chat:message', handleChatMessage);
      socket.off('room:kicked', handleKicked);
      socket.off('connect', handleReconnect);
    };
  }, []);

  const handleChangePlayerName = (next: string) => {
    setPlayerName(next);
    savePlayerName(next);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundFX.setMuted(next);
  };

  const updateUrlRoomParam = (code: string | null) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url.toString());
  };

  const handleHostRoom = () => {
    const cleanName = playerName.trim();
    if (!cleanName) {
      setErrorMessage('Enter your display name to open a multiplayer room.');
      return;
    }
    const attachedDeck = selectedDeckId
      ? customDecks.find((d) => d.id === selectedDeckId) ?? null
      : null;

    setIsBusy(true);
    setErrorMessage(null);

    const socket = getSocket();
    socket.emit(
      'room:create',
      {
        playerName: cleanName,
        sessionToken: sessionTokenRef.current,
        deck: attachedDeck,
        settings: DEFAULT_ROOM_SETTINGS,
      },
      (res: SocketResponse<PublicRoomState>) => {
        setIsBusy(false);
        if (!res?.ok || !res.data) {
          setErrorMessage(res?.error || 'Could not create room. Please try again.');
          return;
        }
        lastPhaseRef.current = res.data.phase;
        lastPromptIdRef.current = res.data.currentPrompt?.id ?? null;
        setRoomState(res.data);
        setUnreadChatCount(0);
        setActiveTab('play');
        updateUrlRoomParam(res.data.code);
        soundFX.playDeal();
      }
    );
  };

  const handleJoinRoom = (code: string) => {
    const cleanName = playerName.trim();
    const cleanCode = code.trim().toUpperCase();
    if (!cleanName) {
      setErrorMessage('Enter your display name before joining.');
      return;
    }
    if (cleanCode.length < 4) {
      setErrorMessage('Enter the 5-character room code from your host.');
      return;
    }

    setIsBusy(true);
    setErrorMessage(null);
    const socket = getSocket();
    socket.emit(
      'room:join',
      {
        code: cleanCode,
        playerName: cleanName,
        sessionToken: sessionTokenRef.current,
      },
      (res: SocketResponse<PublicRoomState>) => {
        setIsBusy(false);
        if (!res?.ok || !res.data) {
          setErrorMessage(res?.error || 'Unable to join that room.');
          return;
        }
        lastPhaseRef.current = res.data.phase;
        lastPromptIdRef.current = res.data.currentPrompt?.id ?? null;
        setRoomState(res.data);
        setUnreadChatCount(0);
        setActiveTab('play');
        updateUrlRoomParam(res.data.code);
        soundFX.playDeal();
      }
    );
  };

  const handleLeaveRoom = () => {
    const socket = getSocket();
    socket.emit('room:leave', () => {
      setRoomState(null);
      setIsChatOpen(false);
      setUnreadChatCount(0);
      lastPhaseRef.current = null;
      lastPromptIdRef.current = null;
      setErrorMessage(null);
      updateUrlRoomParam(null);
    });
  };

  const handleSetPromptGiver = (targetPlayerId: string) => {
    const socket = getSocket();
    socket.emit('room:setPromptGiver', { targetPlayerId }, (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleUpdateSettings = useCallback((partial: Partial<RoomSettings>) => {
    const socket = getSocket();
    socket.emit('room:updateSettings', { settings: partial }, (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  }, []);

  const handleSelectRoomDeck = (deck: Deck | null) => {
    const socket = getSocket();
    socket.emit('room:selectDeck', { deck }, (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleKickPlayer = (targetPlayerId: string) => {
    const socket = getSocket();
    socket.emit('room:kickPlayer', { targetPlayerId }, (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleStartGame = () => {
    const socket = getSocket();
    socket.emit('game:start', (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleSendPrompt = useCallback(
    (payload: { label: string; subtitle?: string; emoji?: string; imageUrl?: string }) => {
      return new Promise<boolean>((resolve) => {
        const socket = getSocket();
        socket.emit('game:sendPrompt', payload, (res: SocketResponse) => {
          if (!res?.ok) {
            setErrorMessage(res?.error || 'Could not send prompt.');
            resolve(false);
            return;
          }
          setErrorMessage(null);
          resolve(true);
        });
      });
    },
    []
  );

  const handleSendChatMessage = useCallback((text: string) => {
    return new Promise<boolean>((resolve) => {
      const socket = getSocket();
      socket.emit('chat:send', { text }, (res: SocketResponse<ChatMessage>) => {
        if (!res?.ok) {
          resolve(false);
          return;
        }
        resolve(true);
      });
    });
  }, []);

  const handlePlaceCard = useCallback((slotIndex: number) => {
    const socket = getSocket();
    soundFX.playPlace(slotIndex);
    socket.emit('game:placeCard', { slotIndex }, (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  }, []);

  const handleSkipCard = useCallback(() => {
    const socket = getSocket();
    soundFX.playLifeline();
    socket.emit('game:skipCard', (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  }, []);

  const handleSwapSlots = useCallback((indexA: number, indexB: number) => {
    const socket = getSocket();
    soundFX.playLifeline();
    socket.emit('game:swapSlots', { indexA, indexB }, (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  }, []);

  const handleForceReveal = () => {
    const socket = getSocket();
    socket.emit('game:forceReveal', (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleCastVote = (targetPlayerId: string) => {
    const socket = getSocket();
    soundFX.playVote();
    socket.emit('vote:cast', { targetPlayerId }, (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleFinalizeVoting = () => {
    const socket = getSocket();
    socket.emit('vote:finalize', (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handlePlayAgain = () => {
    const socket = getSocket();
    socket.emit('game:playAgain', (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleReturnToLobby = () => {
    const socket = getSocket();
    socket.emit('game:returnToLobby', (res: SocketResponse) => {
      if (!res?.ok && res?.error) setErrorMessage(res.error);
    });
  };

  const handleSaveDeck = (deck: Deck) => {
    setCustomDecks((prev) => {
      const exists = prev.some((d) => d.id === deck.id);
      const next = exists ? prev.map((d) => (d.id === deck.id ? deck : d)) : [deck, ...prev];
      saveCustomDecks(next);
      return next;
    });
  };

  const handleDeleteDeck = (deckId: string) => {
    setCustomDecks((prev) => {
      const next = prev.filter((d) => d.id !== deckId);
      saveCustomDecks(next);
      return next;
    });
    if (selectedDeckId === deckId) {
      setSelectedDeckId(null);
    }
  };

  const inHostedLobby = Boolean(
    roomState && roomState.phase === 'LOBBY' && roomState.myPlayerId === roomState.hostId
  );

  const handleUseDeckFromStudio = (deck: Deck) => {
    setSelectedDeckId(deck.id);
    if (inHostedLobby) {
      handleSelectRoomDeck(deck);
    }
    setActiveTab('play');
  };

  const handleOpenStudio = (deckId?: string) => {
    setStudioDeckId(deckId ?? null);
    setActiveTab('studio');
  };

  const inActiveGame = Boolean(roomState);

  const handleTopBarPrimaryAction = () => {
    if (activeTab !== 'play') {
      setActiveTab('play');
      return;
    }
    if (roomState) {
      handleLeaveRoom();
      return;
    }
    handleOpenStudio();
  };

  const topBarActionLabel =
    activeTab !== 'play'
      ? inActiveGame
        ? 'Back to Table'
        : 'Back to Play'
      : roomState
      ? 'Leave Room'
      : 'New Deck';

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F4F2] text-[#18201C]">
      <TopBar
        activeTab={activeTab}
        inActiveRoom={inActiveGame}
        onSelectTab={setActiveTab}
        onPrimaryAction={handleTopBarPrimaryAction}
        primaryActionLabel={topBarActionLabel}
      />

      <main className="flex-1">
        {activeTab === 'studio' && (
          <DeckStudioView
            decks={customDecks}
            initialDeckId={studioDeckId}
            inHostedLobby={inHostedLobby}
            onSaveDeck={handleSaveDeck}
            onDeleteDeck={handleDeleteDeck}
            onUseDeck={handleUseDeckFromStudio}
          />
        )}

        {activeTab === 'rules' && (
          <RulesView
            onBackToPlay={() => setActiveTab('play')}
            onOpenStudio={() => handleOpenStudio()}
          />
        )}

        {activeTab === 'play' && (
          <>
            {!roomState && (
              <HomeView
                playerName={playerName}
                onChangePlayerName={handleChangePlayerName}
                initialRoomCode={initialRoomCode}
                customDecks={customDecks}
                selectedDeckId={selectedDeckId}
                onSelectDeck={setSelectedDeckId}
                onHostRoom={handleHostRoom}
                onJoinRoom={handleJoinRoom}
                onOpenStudio={handleOpenStudio}
                isBusy={isBusy}
                errorMessage={errorMessage}
                muted={muted}
                onToggleMute={handleToggleMute}
              />
            )}

            {roomState && roomState.phase === 'LOBBY' && (
              <LobbyView
                room={roomState}
                customDecks={customDecks}
                onSetPromptGiver={handleSetPromptGiver}
                onUpdateSettings={handleUpdateSettings}
                onSelectDeck={handleSelectRoomDeck}
                onStartGame={handleStartGame}
                onKickPlayer={handleKickPlayer}
                onLeaveRoom={handleLeaveRoom}
                onOpenStudio={() => handleOpenStudio()}
                onOpenChat={() => setIsChatOpen(true)}
                unreadChatCount={unreadChatCount}
                muted={muted}
                onToggleMute={handleToggleMute}
                errorMessage={errorMessage}
              />
            )}

            {roomState && roomState.phase === 'PLAYING' && (
              <PlayingView
                room={roomState}
                onSendPrompt={handleSendPrompt}
                onPlaceCard={handlePlaceCard}
                onSkipCard={handleSkipCard}
                onSwapSlots={handleSwapSlots}
                onForceReveal={handleForceReveal}
                onReturnToLobby={handleReturnToLobby}
                onOpenChat={() => setIsChatOpen(true)}
                unreadChatCount={unreadChatCount}
                muted={muted}
                onToggleMute={handleToggleMute}
                errorMessage={errorMessage}
              />
            )}

            {roomState && (roomState.phase === 'VOTING' || roomState.phase === 'RESULTS') && (
              <RevealVotingView
                room={roomState}
                onCastVote={handleCastVote}
                onFinalizeVoting={handleFinalizeVoting}
                onPlayAgain={handlePlayAgain}
                onReturnToLobby={handleReturnToLobby}
                onOpenChat={() => setIsChatOpen(true)}
                unreadChatCount={unreadChatCount}
                muted={muted}
                onToggleMute={handleToggleMute}
                errorMessage={errorMessage}
              />
            )}
          </>
        )}
      </main>

      {roomState && (
        <RoomChat
          roomCode={roomState.code}
          myPlayerId={roomState.myPlayerId}
          messages={roomState.chatMessages}
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
          onSendMessage={handleSendChatMessage}
        />
      )}

      <footer className="border-t border-[#D8DDD6] bg-[#F3F4F2]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-4 text-xs text-[#56635C] sm:px-6">
          <span>BlindRank — Multiplayer blind ranking card table</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => handleOpenStudio()}
              className="hover:text-[#18201C] transition-colors"
            >
              Deck Studio
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rules')}
              className="hover:text-[#18201C] transition-colors"
            >
              How to Play
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
