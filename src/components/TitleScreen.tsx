import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Coins,
  Copy,
  DoorOpen,
  Globe,
  Link2,
  Loader2,
  MessageCircle,
  Pencil,
  RotateCcw,
  Settings,
  Share2,
  Shield,
  ShoppingBag,
  Smartphone,
  Swords,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import type { AIDifficulty } from '../game/types.ts';
import type { OnlineRoomHook } from '../network/useOnlineRoom.ts';
import { PWAInstallButton } from '../pwa/PWAInstallButton.tsx';
import { useOnlineStatus } from '../pwa/useOnlineStatus.ts';
import { getLevelInfo, type PlayerProfile } from '../utils/playerProfile.ts';
import {
  buildInviteLink,
  buildWhatsAppInviteMessage,
  buildWhatsAppShareHref,
  deriveSharedPreviewOrigin,
  formatHostLabel,
  isPrivateDevPreviewOrigin,
  isValidRoomCode,
  normalizeServerUrl,
  parseRoomCodeFromInput,
  testHostedServerHealth,
} from '../utils/serverConfig.ts';

interface TitleScreenProps {
  initialRoomCode: string | null;
  profile: PlayerProfile;
  onUpdateUsername: (name: string) => void;
  aiDifficulty: AIDifficulty;
  onChangeAIDifficulty: (diff: AIDifficulty) => void;
  onStartPvP: () => void;
  onStartAI: () => void;
  online: OnlineRoomHook;
  onOpenSettings: () => void;
  onOpenStats: () => void;
  onOpenShop: () => void;
  onFriendsClick: () => void;
  onOfflineToast: (msg: string) => void;
  onTapFeedback: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  initialRoomCode,
  profile,
  onUpdateUsername,
  aiDifficulty,
  onChangeAIDifficulty,
  onStartPvP,
  onStartAI,
  online,
  onOpenSettings,
  onOpenStats,
  onOpenShop,
  onFriendsClick,
  onOfflineToast,
  onTapFeedback,
}) => {
  const isOnline = useOnlineStatus();
  const [activeSheet, setActiveSheet] = useState<'vs' | 'room' | null>(
    initialRoomCode ? 'room' : null
  );
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(profile.username);
  const [joinCode, setJoinCode] = useState(initialRoomCode ?? '');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<{
    state: 'idle' | 'checking' | 'joining' | 'error';
    message: string | null;
  }>({ state: 'idle', message: null });
  const [serverDraft, setServerDraft] = useState(online.activeServerOrigin);
  const [showServerSetup, setShowServerSetup] = useState(false);
  const [serverTesting, setServerTesting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [inviteRetryTick, setInviteRetryTick] = useState(0);
  const autoJoinedCodeRef = useRef<string | null>(null);

  const levelInfo = getLevelInfo(profile.xp);

  useEffect(() => {
    setDraftName(profile.username);
  }, [profile.username]);

  useEffect(() => {
    setServerDraft(online.activeServerOrigin);
  }, [online.activeServerOrigin]);

  useEffect(() => {
    if (initialRoomCode) {
      setActiveSheet('room');
      setJoinCode(initialRoomCode);
    }
  }, [initialRoomCode]);

  // Auto-check and join when arriving from a shared ?room=CODE invite link
  const {
    lookupRoom,
    joinRoom,
    room: onlineRoomSnapshot,
    backendMode,
    firebaseUser,
    authLoading,
  } = online;
  useEffect(() => {
    if (!initialRoomCode) return;
    if (onlineRoomSnapshot) return;
    if (backendMode === 'firebase') {
      if (authLoading) {
        setInviteStatus({
          state: 'checking',
          message: `Preparing Room ${initialRoomCode}…`,
        });
        return;
      }
      if (!firebaseUser) {
        setInviteStatus({
          state: 'idle',
          message: null,
        });
        return;
      }
    }
    if (autoJoinedCodeRef.current === initialRoomCode && inviteRetryTick === 0) return;

    let cancelled = false;
    setInviteStatus({
      state: 'checking',
      message: `Checking room ${initialRoomCode}…`,
    });

    lookupRoom(initialRoomCode).then((lookup) => {
      if (cancelled) return;
      autoJoinedCodeRef.current = initialRoomCode;

      if (!lookup.exists) {
        setInviteStatus({
          state: 'error',
          message:
            lookup.reason ??
            `Room ${initialRoomCode} was not found or has expired.`,
        });
        return;
      }

      if ((lookup.openSeats ?? 0) === 0) {
        setInviteStatus({
          state: 'error',
          message: `Room ${initialRoomCode} already has 2 players.`,
        });
        return;
      }

      const hostLabel = lookup.hostNickname
        ? `hosted by ${lookup.hostNickname}`
        : 'ready';
      setInviteStatus({
        state: 'joining',
        message: `Room ${initialRoomCode} (${hostLabel}) — joining match…`,
      });
      joinRoom(initialRoomCode, profile.username);
    });

    return () => {
      cancelled = true;
    };
  }, [
    initialRoomCode,
    onlineRoomSnapshot,
    backendMode,
    firebaseUser,
    authLoading,
    lookupRoom,
    joinRoom,
    profile.username,
    inviteRetryTick,
  ]);

  useEffect(() => {
    if (online.room) {
      setActiveSheet(null);
      setInviteStatus({ state: 'idle', message: null });
      if (typeof window !== 'undefined') {
        const hasRoomQuery = new URLSearchParams(window.location.search).has('room');
        const hasJoinPath = /^\/join\/[A-Za-z0-9]+/i.test(window.location.pathname);
        if (hasRoomQuery || hasJoinPath) {
          window.history.replaceState({}, '', '/');
        }
      }
    }
  }, [online.room]);

  const activeRoom = online.room;
  const oppSeat = online.mySeat === 'white' ? 'black' : 'white';
  const myPlayer =
    activeRoom && online.mySeat ? activeRoom.players[online.mySeat] : null;
  const oppPlayer =
    activeRoom && online.mySeat ? activeRoom.players[oppSeat] : null;
  const hasIncomingRematch = Boolean(
    activeRoom &&
      activeRoom.status === 'finished' &&
      oppPlayer?.rematchReady &&
      !myPlayer?.rematchReady
  );
  const showFinishedRoomBanner = Boolean(
    activeRoom &&
      activeRoom.status === 'finished' &&
      oppPlayer &&
      !hasIncomingRematch
  );

  const rawShareBase = online.shareBaseUrl || online.activeServerOrigin;
  const firebaseSharedFallback =
    online.backendMode === 'firebase' && isPrivateDevPreviewOrigin(rawShareBase)
      ? deriveSharedPreviewOrigin(rawShareBase)
      : null;
  const shareBase = firebaseSharedFallback || rawShareBase;
  const canSharePublicInvite =
    online.canSharePublicInvite || Boolean(firebaseSharedFallback);
  const shareUrl =
    activeRoom && shareBase && canSharePublicInvite
      ? buildInviteLink(shareBase, activeRoom.code, online.backendMode)
      : '';
  const whatsAppMessage =
    activeRoom && shareUrl
      ? buildWhatsAppInviteMessage(activeRoom.code, shareUrl)
      : '';
  const whatsAppHref = whatsAppMessage
    ? buildWhatsAppShareHref(whatsAppMessage)
    : '';
  const isPreviewHost = isPrivateDevPreviewOrigin(shareBase);
  const sharedSuggestion = deriveSharedPreviewOrigin(online.activeServerOrigin);
  const needsHostedUrl =
    online.backendMode === 'server' &&
    (!online.activeServerOrigin || isPreviewHost);

  const handleConnectHostedServer = async (rawTarget: string) => {
    const normalized = normalizeServerUrl(rawTarget);
    if (normalized.error || !normalized.url) {
      setServerError(normalized.error ?? 'Enter a valid server URL.');
      return;
    }

    setServerTesting(true);
    setServerError(null);
    const probe = await testHostedServerHealth(normalized.url);
    setServerTesting(false);

    if (!probe.ok) {
      setServerError(probe.error ?? 'Could not reach that server.');
      return;
    }

    const res = online.setCustomServerUrl(normalized.url);
    if (!res.ok) {
      setServerError(res.error ?? 'Could not save server URL.');
      return;
    }

    setShowServerSetup(false);
    setServerError(null);
    onOfflineToast(`Connected to ${formatHostLabel(normalized.url)}`);
  };

  const commitUsername = () => {
    setIsEditingName(false);
    onUpdateUsername(draftName);
  };

  const handleCopyCode = async () => {
    if (!activeRoom) return;
    onTapFeedback();
    try {
      await navigator.clipboard.writeText(activeRoom.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      onOfflineToast(`Clipboard blocked — copy code ${activeRoom.code} manually.`);
    }
  };

  const handleCopyLink = async () => {
    if (!activeRoom) return;
    if (!shareUrl) {
      onOfflineToast(
        'Connect your public Hosted Server URL below before copying a friend invite link.'
      );
      return;
    }
    onTapFeedback();
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onOfflineToast('Clipboard blocked — share the room code manually.');
    }
  };

  const handleNativeShare = async () => {
    onTapFeedback();
    if (!activeRoom) return;
    if (!shareUrl) {
      onOfflineToast(
        'Connect your public Hosted Server URL below before sending an invite link.'
      );
      return;
    }
    const shareText = buildWhatsAppInviteMessage(activeRoom.code, shareUrl);
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: 'Join my Orbito 3D Match',
          text: shareText,
          url: shareUrl,
          dialogTitle: 'Invite a Friend to Orbito 3D',
        });
        return;
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return;
      }
    }
    if (!navigator.share) {
      void handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: 'Join my Orbito 3D Match',
        text: shareText,
        url: shareUrl,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      void handleCopyLink();
    }
  };

  const handleRandomOnlineClick = () => {
    onTapFeedback();
    if (online.isSearchingRandom) {
      online.cancelRandomMatch();
      setActiveSheet(null);
      return;
    }
    if (!isOnline) {
      onOfflineToast('You are offline — connect to internet for VS Online.');
      return;
    }
    online.joinRandomMatch(profile.username);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between animate-orbito-fade">
      {/* FIXED TOP BAR */}
      <header
        className="pointer-events-auto flex w-full items-center justify-between px-4 pb-2"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
      >
        {/* Left: Avatar (tap for Stats) + Level Badge + Editable Username + XP Bar & Coins */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              onTapFeedback();
              onOpenStats();
            }}
            className="group relative shrink-0 rounded-full transition active:scale-95"
            aria-label="Open player stats"
            title="Tap avatar for Stats"
          >
            <div
              className="wood-panel flex h-12 w-12 items-center justify-center rounded-full border-2 text-[#FAF3EA] shadow-md transition group-hover:brightness-110"
              style={{ borderColor: 'var(--orbito-accent)' }}
            >
              <User className="h-5 w-5 text-[#F4ECE1]" />
            </div>
            <div className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-[#1A120E] bg-[#241812] text-[#DDA35D] shadow">
              <Trophy className="h-2.5 w-2.5" />
            </div>
            <div
              className="absolute -right-1.5 -bottom-1 flex items-center gap-0.5 rounded-full border border-[#1A120E] px-1.5 py-0.5 text-[9px] font-bold text-[#FAF3EA] shadow"
              style={{
                background:
                  'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 60%, var(--orbito-highlight) 100%)',
              }}
            >
              <Shield className="h-2.5 w-2.5" />
              <span>LV {levelInfo.level}</span>
            </div>
          </button>

          <div className="min-w-0">
            {isEditingName ? (
              <input
                type="text"
                autoFocus
                maxLength={18}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitUsername}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitUsername();
                  if (e.key === 'Escape') {
                    setDraftName(profile.username);
                    setIsEditingName(false);
                  }
                }}
                className="w-32 rounded-lg border bg-[#241812] px-2 py-0.5 text-sm font-semibold text-[#FAF3EA] outline-none"
                style={{ borderColor: 'var(--orbito-accent)' }}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  setIsEditingName(true);
                }}
                className="group flex items-center gap-1.5 text-left"
                title="Tap to edit username"
              >
                <span className="max-w-[130px] truncate text-sm font-semibold text-[#FAF3EA]">
                  {profile.username}
                </span>
                <Pencil className="h-3 w-3 text-[#B8A394] opacity-75 transition group-hover:text-[#FAF3EA]" />
              </button>
            )}

            {/* XP Progress + Coins */}
            <div className="mt-1 flex items-center gap-2 text-[10px] font-medium text-[#B8A394] tabular-nums">
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#FAF3EA]/12">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(8, levelInfo.progressPct)}%`,
                    background:
                      'linear-gradient(90deg, var(--orbito-accent) 0%, #DDA35D 100%)',
                  }}
                />
              </div>
              <span>
                {levelInfo.currentXp}/{levelInfo.neededXp} XP
              </span>
              <span aria-hidden="true" className="text-[#E8C8A0]/30">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#DDA35D]">
                <Coins className="h-3 w-3" />
                <span>{profile.coins}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Right: Install + Settings Gear */}
        <div className="flex items-center gap-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => {
              onTapFeedback();
              onOpenSettings();
            }}
            className="wood-panel flex h-11 w-11 items-center justify-center rounded-full border border-[#E8C8A0]/15 text-[#FAF3EA] shadow-lg transition active:scale-95 hover:border-[#E8C8A0]/45"
            aria-label="Settings"
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* CENTER HERO LOGO & LIVE MATCHMAKING / ROOM BANNERS */}
      <div className="flex flex-1 flex-col items-center justify-between px-4 py-2">
        <div className="mt-1 flex flex-col items-center text-center sm:mt-3">
          <h1
            className="text-4xl font-extrabold tracking-[0.22em] text-[#FAF3EA] sm:text-5xl"
            style={{
              fontFamily: 'var(--font-display)',
              textShadow:
                '0 0 26px rgba(200, 78, 50, 0.55), 0 4px 16px rgba(0, 0, 0, 0.78)',
            }}
          >
            ORBITO
          </h1>
          <p className="mt-1.5 max-w-xs text-xs italic text-[#DFCBBB] sm:text-sm">
            Get 4 in a row. But the board won&apos;t stop spinning.
          </p>
        </div>

        <div className="pointer-events-auto mb-3 w-full max-w-md space-y-2.5">
          {/* Random Online Matchmaking Searching Banner */}
          {online.isSearchingRandom && !activeRoom && (
            <div className="wood-panel flex items-center justify-between gap-3 rounded-2xl border border-[#E8C8A0]/20 px-4 py-3 shadow-2xl animate-orbito-slide-up">
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 animate-spin text-[#DDA35D]" />
                <div>
                  <p className="text-xs font-bold tracking-wider text-[#DDA35D] uppercase">
                    VS Online
                  </p>
                  <p className="text-xs text-[#FAF3EA]">
                    {online.connectionState === 'connecting'
                      ? 'Connecting to match server…'
                      : 'Searching for an opponent…'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  online.cancelRandomMatch();
                }}
                className="rounded-xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/8 px-3 py-1.5 text-xs font-semibold text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/15"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Explained Matchmaking / Server Error Banner */}
          {online.error && !activeSheet && (
            <div
              role="alert"
              className="wood-panel rounded-2xl border border-[#E05252]/50 p-3.5 text-xs shadow-xl animate-orbito-slide-up"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF8A8A]" />
                  <div>
                    <p className="font-bold text-[#FAF3EA]">Connection Issue</p>
                    <p className="mt-0.5 leading-relaxed text-[#FF9D9D]">
                      {online.error}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={online.clearError}
                  className="text-[#FAF3EA]/70 hover:text-[#FAF3EA]"
                  aria-label="Dismiss error"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onTapFeedback();
                    online.retryConnection();
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] px-3 py-1.5 text-xs font-bold text-[#FAF3EA] transition active:scale-95"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Retry</span>
                </button>
              </div>
            </div>
          )}

          {/* Post-Match Online Room Banner */}
          {showFinishedRoomBanner && activeRoom && oppPlayer && (
            <div className="wood-panel rounded-2xl border border-[#E8C8A0]/15 p-3.5 shadow-2xl animate-orbito-slide-up">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold tracking-wider text-[#DDA35D] uppercase">
                    {myPlayer?.rematchReady ? 'Rematch Sent' : 'Post-Match Room'}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[#FAF3EA]">
                    {myPlayer?.rematchReady
                      ? `Waiting for ${oppPlayer.nickname}…`
                      : `${oppPlayer.nickname} is still in room`}
                  </p>
                </div>
                <span className="rounded-lg border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 px-2 py-0.5 font-mono text-xs font-semibold text-[#FAF3EA]">
                  {activeRoom.code}
                </span>
              </div>

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={Boolean(myPlayer?.rematchReady)}
                  onClick={() => {
                    onTapFeedback();
                    online.requestRematch();
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-[#FAF3EA] transition active:scale-95 disabled:opacity-50"
                  style={{
                    background:
                      'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 60%, var(--orbito-highlight) 100%)',
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>
                    {myPlayer?.rematchReady ? 'Waiting (1/2)…' : 'Send Rematch'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTapFeedback();
                    online.leaveRoom();
                  }}
                  className="rounded-xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 px-3.5 py-2.5 text-xs font-medium text-[#D8C5B6] transition active:scale-95 hover:text-[#FAF3EA]"
                >
                  Leave
                </button>
              </div>
            </div>
          )}

          {/* Created Waiting Room Card */}
          {activeRoom && activeRoom.status === 'waiting' && (
            <div className="wood-panel space-y-3 rounded-3xl border border-[#E8C8A0]/20 p-4 shadow-2xl animate-orbito-slide-up">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-bold tracking-wider text-[#DDA35D] uppercase">
                    Online Room Ready
                  </p>
                  <h2 className="text-sm font-semibold text-[#FAF3EA]">
                    Share code or link with a friend
                  </h2>
                </div>
                <Loader2 className="h-4 w-4 animate-spin text-[#DDA35D]" />
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[#E8C8A0]/12 bg-[#140D0A]/80 px-4 py-2.5">
                <div>
                  <span className="block text-[10px] font-medium tracking-widest text-[#B8A394] uppercase">
                    Room Code
                  </span>
                  <span className="font-mono text-2xl font-bold tracking-[0.22em] text-[#FAF3EA] tabular-nums">
                    {activeRoom.code}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/10 px-3 py-2 text-xs font-semibold text-[#FAF3EA] transition active:scale-95"
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#7FD199]" />
                      <span className="text-[#7FD199]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {shareUrl ? (
                <>
                  <a
                    href={whatsAppHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onTapFeedback}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#25D366]/45 bg-[#1B4332]/85 px-3 py-2.5 text-xs font-bold text-[#E8FFF1] shadow-md transition active:scale-95 hover:bg-[#1F513B]"
                  >
                    <MessageCircle className="h-4 w-4 text-[#4ADE80]" />
                    <span>Share on WhatsApp</span>
                  </a>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-[#FAF3EA] transition active:scale-95"
                      style={{
                        background:
                          'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 60%, var(--orbito-highlight) 100%)',
                      }}
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-4 w-4" />
                          <span>Link Copied!</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-4 w-4" />
                          <span>Copy Invite Link</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleNativeShare()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#E8C8A0]/20 bg-[#FAF3EA]/5 px-3 py-2.5 text-xs font-semibold text-[#FAF3EA] transition active:scale-95"
                    >
                      <Share2 className="h-4 w-4 text-[#DDA35D]" />
                      <span>Share Invite</span>
                    </button>
                  </div>

                  <div className="truncate rounded-xl border border-[#E8C8A0]/10 bg-[#140D0A]/65 px-3 py-1.5 font-mono text-[10px] text-[#DFCBBB]">
                    {shareUrl}
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-[#DDA35D]/35 bg-[#DDA35D]/10 px-3 py-2.5 text-[11px] leading-snug text-[#EBD6C3]">
                  <p className="font-semibold text-[#FAF3EA]">
                    Public Server Required for Invite Links
                  </p>
                  <p className="mt-0.5">
                    {isPreviewHost
                      ? 'You are on a private preview link (ais-dev-). '
                      : 'Local or private URLs cannot be opened by remote friends. '}
                    Set your public hosted server URL in Settings to enable WhatsApp invite links, or share Room Code{' '}
                    <span className="font-mono font-bold text-[#FAF3EA]">
                      {activeRoom.code}
                    </span>
                    .
                  </p>
                  {sharedSuggestion && (
                    <button
                      type="button"
                      disabled={serverTesting}
                      onClick={() => {
                        setServerDraft(sharedSuggestion);
                        void handleConnectHostedServer(sharedSuggestion);
                      }}
                      className="mt-1.5 inline-flex items-center gap-1 font-semibold text-[#DDA35D] hover:underline"
                    >
                      {serverTesting ? 'Connecting…' : 'Switch to Shared App URL'}
                    </button>
                  )}
                </div>
              )}

              {canSharePublicInvite && (
                <div className="flex items-center justify-between text-[11px] text-[#B8A394]">
                  <span className="truncate font-mono">
                    {online.backendMode === 'firebase'
                      ? 'Firebase Mini Server'
                      : `Server: ${formatHostLabel(online.activeServerOrigin)}`}
                  </span>
                  <span className="text-[#7FD199]">Ready</span>
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl border border-[#E8C8A0]/10 bg-[#FAF3EA]/5 px-3 py-2 text-xs">
                <span className="flex items-center gap-2 text-[#FAF3EA]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F4ECE1]" />
                  {activeRoom.players.white?.nickname ?? profile.username} (You)
                </span>
                <span className="font-medium text-[#7FD199]">Waiting for friend…</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  online.leaveRoom();
                }}
                className="w-full rounded-xl border border-[#E8C8A0]/12 py-2 text-xs font-medium text-[#B8A394] transition active:scale-95 hover:text-[#FAF3EA]"
              >
                Cancel Room
              </button>
            </div>
          )}
        </div>
      </div>

      {/* FIXED BOTTOM TRAY: Friends, Pass Phone, VS, Create Room, Shop */}
      <footer
        className="wood-bar pointer-events-auto relative w-full rounded-t-3xl border-t border-[#E8C8A0]/15 px-1.5 shadow-[0_-12px_32px_rgba(0,0,0,0.58)] sm:px-3"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        <div className="mx-auto grid h-[76px] max-w-lg grid-cols-5 items-center gap-0.5 sm:gap-2">
          {/* 1. Friends */}
          <button
            type="button"
            onClick={() => {
              onTapFeedback();
              onFriendsClick();
            }}
            className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[#CBB7A6] transition active:scale-95 hover:text-[#FAF3EA]"
          >
            <Users className="h-5 w-5" />
            <span className="whitespace-nowrap text-[10px] font-medium leading-tight sm:text-[11px]">
              Friends
            </span>
          </button>

          {/* 2. Pass Phone (2 Player Same Device) */}
          <button
            type="button"
            onClick={onStartPvP}
            className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[#CBB7A6] transition active:scale-95 hover:text-[#FAF3EA]"
          >
            <Smartphone className="h-5 w-5" />
            <span className="whitespace-nowrap text-[10px] font-medium leading-tight sm:text-[11px]">
              Pass Phone
            </span>
          </button>

          {/* 3. VS (Unified VS Online & VS Bot) — Raised Center Primary Action */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                onTapFeedback();
                setActiveSheet('vs');
              }}
              className="-mt-6 flex h-[62px] w-full max-w-[104px] flex-col items-center justify-center gap-0.5 rounded-2xl border border-[#FAF3EA]/35 px-1.5 text-[#FAF3EA] transition active:scale-95 animate-orbito-glow"
              style={{
                background:
                  'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 55%, var(--orbito-highlight) 100%)',
              }}
            >
              {online.isSearchingRandom ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Swords className="h-5 w-5" />
              )}
              <span
                className="whitespace-nowrap text-xs font-bold tracking-wider leading-none sm:text-sm"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                VS
              </span>
              <span className="whitespace-nowrap text-[9px] font-medium text-[#FAF3EA]/80 leading-none">
                {online.isSearchingRandom ? 'Matching…' : 'Online · Bot'}
              </span>
            </button>
          </div>

          {/* 4. Create Room */}
          <button
            type="button"
            onClick={() => {
              onTapFeedback();
              if (activeRoom && activeRoom.status === 'waiting') {
                onOfflineToast(
                  `Room ${activeRoom.code} is already open — share the code above or Cancel Room`
                );
                return;
              }
              setActiveSheet('room');
            }}
            className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[#CBB7A6] transition active:scale-95 hover:text-[#FAF3EA]"
          >
            <DoorOpen className="h-5 w-5" />
            <span className="whitespace-nowrap text-[10px] font-medium leading-tight sm:text-[11px]">
              Create Room
            </span>
          </button>

          {/* 5. Shop (Board Skins & Marble Skins) */}
          <button
            type="button"
            onClick={() => {
              onTapFeedback();
              onOpenShop();
            }}
            className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[#DDA35D] transition active:scale-95 hover:text-[#FAF3EA]"
          >
            <ShoppingBag className="h-5 w-5" />
            <span className="whitespace-nowrap text-[10px] font-semibold leading-tight sm:text-[11px]">
              Shop
            </span>
          </button>
        </div>
      </footer>

      {/* UNIFIED VS SHEET (VS Online Random + VS Bot) */}
      {activeSheet === 'vs' && (
        <div
          className="pointer-events-auto fixed inset-0 z-40 flex items-end justify-center bg-black/65 sm:items-center sm:p-4 animate-orbito-fade"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="wood-panel w-full max-w-md rounded-t-3xl border border-[#E8C8A0]/15 p-5 shadow-2xl sm:rounded-3xl animate-orbito-slide-up"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E8C8A0]/15 pb-3">
              <div className="flex items-center gap-2.5">
                <Swords className="h-5 w-5 text-[#DDA35D]" />
                <h2
                  className="text-base font-bold tracking-wider text-[#FAF3EA] uppercase"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  VS Match
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveSheet(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FAF3EA]/10 text-[#FAF3EA] transition active:scale-95"
                aria-label="Close VS modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Option 1: VS Online (Random Matchmaking) */}
            <div className="mt-4 space-y-3">
              {online.error && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#E05252]/45 bg-[#E05252]/12 px-3 py-2.5 text-xs"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF8A8A]" />
                    <div className="flex-1">
                      <p className="font-semibold text-[#FAF3EA]">Unable to Connect</p>
                      <p className="mt-0.5 leading-relaxed text-[#FF9D9D]">
                        {online.error}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {online.backendMode === 'firebase' && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DDA35D]/25 bg-[#160F0B]/85 px-3 py-2 text-[11px]">
                  <span className="truncate text-[#DFCBBB]">
                    {online.firebaseUser
                      ? `Firebase Mini Server · ${online.firebaseUser.displayName || online.firebaseUser.email || 'Signed in'}`
                      : 'Firebase Mini Server · Google Sign-In required'}
                  </span>
                  {!online.firebaseUser && (
                    <button
                      type="button"
                      onClick={() => {
                        onTapFeedback();
                        void online.signInWithGoogle();
                      }}
                      className="shrink-0 rounded-lg border border-[#DDA35D]/40 bg-[#DDA35D]/15 px-2.5 py-1 font-semibold text-[#FAF3EA] transition active:scale-95"
                    >
                      Sign In
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleRandomOnlineClick}
                className="flex w-full items-center justify-between rounded-2xl border border-[#FAF3EA]/25 px-4 py-3.5 text-left text-[#FAF3EA] shadow-lg transition active:scale-[0.98]"
                style={{
                  background:
                    'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 60%, var(--orbito-highlight) 100%)',
                }}
              >
                <div className="flex items-center gap-3">
                  {online.isSearchingRandom ||
                  online.connectingAction === 'random' ? (
                    <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
                  ) : (
                    <Globe className="h-5 w-5 shrink-0" />
                  )}
                  <div>
                    <div className="text-sm font-bold">
                      {online.isSearchingRandom
                        ? 'Cancel Online Search'
                        : online.connectingAction === 'random'
                          ? 'Connecting to Server…'
                          : 'VS Online'}
                    </div>
                    <div className="text-xs text-[#FAF3EA]/80">
                      {online.connectingAction === 'random'
                        ? 'Opening live matchmaking channel…'
                        : online.isSearchingRandom
                          ? 'Currently looking for a random opponent…'
                          : online.backendMode === 'firebase' && !online.firebaseUser
                            ? 'Sign in with Google & find a live opponent'
                            : 'Play a random live opponent'}
                    </div>
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[#B8A394]">
                <span className="h-px flex-1 bg-[#E8C8A0]/15" />
                <span>OR PLAY OFFLINE VS BOT</span>
                <span className="h-px flex-1 bg-[#E8C8A0]/15" />
              </div>

              {/* Option 2: VS Bot */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  {(['easy', 'medium', 'hard'] as const).map((diff) => {
                    const selected = aiDifficulty === diff;
                    return (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => onChangeAIDifficulty(diff)}
                        className={`rounded-xl border py-2.5 text-xs font-semibold capitalize transition active:scale-95 ${
                          selected
                            ? 'border-[#FAF3EA]/60 text-[#FAF3EA] shadow-md'
                            : 'border-[#E8C8A0]/12 bg-[#FAF3EA]/5 text-[#B8A394] hover:text-[#FAF3EA]'
                        }`}
                        style={
                          selected
                            ? { backgroundColor: 'var(--orbito-accent)' }
                            : undefined
                        }
                      >
                        {diff}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSheet(null);
                    onStartAI();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8C8A0]/20 bg-[#FAF3EA]/10 py-3.5 text-sm font-bold tracking-wide text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/15"
                >
                  <Bot className="h-4 w-4 text-[#DDA35D]" />
                  <span>
                    VS Bot ({aiDifficulty.charAt(0).toUpperCase() + aiDifficulty.slice(1)})
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / JOIN ROOM BOTTOM SHEET */}
      {activeSheet === 'room' && !(activeRoom && activeRoom.status === 'waiting') && (
        <div
          className="pointer-events-auto fixed inset-0 z-40 flex items-end justify-center bg-black/65 sm:items-center sm:p-4 animate-orbito-fade"
          onClick={() => {
            online.clearError();
            setActiveSheet(null);
          }}
        >
          <div
            className="wood-panel w-full max-w-md rounded-t-3xl border border-[#E8C8A0]/15 p-5 shadow-2xl sm:rounded-3xl animate-orbito-slide-up"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-[#E8C8A0]/15 pb-3">
                <div className="flex items-center gap-2">
                  <DoorOpen className="h-5 w-5 text-[#DDA35D]" />
                  <h2
                    className="text-base font-bold tracking-wider text-[#FAF3EA] uppercase"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Create or Join Room
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    online.clearError();
                    setActiveSheet(null);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FAF3EA]/10 text-[#FAF3EA] transition active:scale-95"
                  aria-label="Close room modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {inviteStatus.state !== 'idle' && inviteStatus.message && (
                <div
                  role={inviteStatus.state === 'error' ? 'alert' : 'status'}
                  className={`rounded-xl border px-3 py-2.5 text-xs ${
                    inviteStatus.state === 'error'
                      ? 'border-[#E05252]/45 bg-[#E05252]/12 text-[#FF9D9D]'
                      : 'border-[#DDA35D]/40 bg-[#DDA35D]/12 text-[#F2D9BD]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {inviteStatus.state === 'error' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF8A8A]" />
                    ) : (
                      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#DDA35D]" />
                    )}
                    <div className="flex-1 leading-relaxed">{inviteStatus.message}</div>
                    {inviteStatus.state === 'error' && initialRoomCode && (
                      <button
                        type="button"
                        onClick={() => {
                          onTapFeedback();
                          autoJoinedCodeRef.current = null;
                          setInviteRetryTick((n) => n + 1);
                        }}
                        className="shrink-0 rounded-lg border border-[#E05252]/40 bg-[#E05252]/20 px-2.5 py-1 text-[11px] font-semibold text-[#FAF3EA] transition active:scale-95"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              )}

              {online.error && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#E05252]/45 bg-[#E05252]/12 px-3 py-2.5 text-xs"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF8A8A]" />
                    <div className="flex-1">
                      <p className="font-semibold text-[#FAF3EA]">Room Connection Error</p>
                      <p className="mt-0.5 leading-relaxed text-[#FF9D9D]">
                        {online.error}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {!isOnline && (
                <div className="rounded-xl border border-[#DDA35D]/40 bg-[#DDA35D]/10 px-3 py-2 text-xs text-[#F2D9BD]">
                  You appear offline. Reconnect for online rooms, or play Pass Phone / VS Bot offline.
                </div>
              )}

              {/* Backend Status / Server Setup */}
              {online.backendMode === 'firebase' ? (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#DDA35D]/30 bg-[#160F0B]/85 px-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#FAF3EA]">
                      Firebase Mini Server
                    </p>
                    <p className="truncate text-[11px] text-[#DFCBBB]">
                      {online.firebaseUser
                        ? `Signed in: ${online.firebaseUser.email || online.firebaseUser.displayName}`
                        : initialRoomCode
                          ? `Sign in with Google to auto-join Room ${initialRoomCode}`
                          : 'Sign in with Google to host or join live rooms'}
                    </p>
                  </div>
                  {!online.firebaseUser && (
                    <button
                      type="button"
                      onClick={() => {
                        onTapFeedback();
                        void online.signInWithGoogle();
                      }}
                      className="shrink-0 rounded-xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] px-3 py-1.5 text-[11px] font-bold text-[#FAF3EA] transition active:scale-95"
                    >
                      Sign In
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {(needsHostedUrl || showServerSetup) && (
                    <div className="space-y-2 rounded-2xl border border-[#DDA35D]/35 bg-[#160F0B]/90 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#FAF3EA]">
                          {!online.activeServerOrigin
                            ? 'Connect Hosted Server'
                            : isPreviewHost
                              ? 'Preview Server Warning'
                              : 'Hosted Server URL'}
                        </span>
                        {!needsHostedUrl && (
                          <button
                            type="button"
                            onClick={() => setShowServerSetup(false)}
                            className="text-[11px] text-[#B8A394] hover:text-[#FAF3EA]"
                          >
                            Hide
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] leading-snug text-[#DFCBBB]">
                        {!online.activeServerOrigin
                          ? 'Enter your public server URL so this APK joins the same rooms as Web players.'
                          : 'Friends cannot open private preview links (ais-dev-). Point Web & APK to one public hosted URL.'}
                      </p>
                      <div className="flex gap-1.5">
                        <input
                          type="url"
                          value={serverDraft}
                          onChange={(e) => setServerDraft(e.target.value)}
                          placeholder="https://your-server.run.app"
                          className="min-w-0 flex-1 rounded-xl border border-[#E8C8A0]/15 bg-[#120C09] px-2.5 py-2 font-mono text-[11px] text-[#FAF3EA] placeholder-[#B8A394]/60 outline-none focus:border-[#DDA35D]"
                        />
                        <button
                          type="button"
                          disabled={serverTesting || !serverDraft.trim()}
                          onClick={() => void handleConnectHostedServer(serverDraft)}
                          className="inline-flex items-center justify-center rounded-xl border border-[#E8C8A0]/20 bg-[#FAF3EA]/10 px-3 py-2 text-xs font-semibold text-[#FAF3EA] transition active:scale-95 disabled:opacity-40"
                        >
                          {serverTesting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            'Connect'
                          )}
                        </button>
                      </div>
                      {(sharedSuggestion || online.isCustomServer) && (
                        <div className="flex flex-wrap items-center gap-3 text-[11px]">
                          {sharedSuggestion && (
                            <button
                              type="button"
                              disabled={serverTesting}
                              onClick={() => {
                                setServerDraft(sharedSuggestion);
                                void handleConnectHostedServer(sharedSuggestion);
                              }}
                              className="font-semibold text-[#DDA35D] hover:underline"
                            >
                              Use Shared App URL
                            </button>
                          )}
                          {online.isCustomServer && (
                            <button
                              type="button"
                              onClick={() => {
                                const res = online.setCustomServerUrl(null);
                                setServerDraft(res.origin);
                                setServerError(null);
                                onOfflineToast('Reset to default server');
                              }}
                              className="text-[#B8A394] hover:text-[#FAF3EA]"
                            >
                              Reset to Default
                            </button>
                          )}
                        </div>
                      )}
                      {serverError && (
                        <p className="text-[11px] text-[#FF9D9D]">{serverError}</p>
                      )}
                    </div>
                  )}

                  {!needsHostedUrl && !showServerSetup && (
                    <div className="flex items-center justify-between text-[11px] text-[#B8A394]">
                      <span className="truncate font-mono">
                        Host: {formatHostLabel(online.activeServerOrigin)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowServerSetup(true)}
                        className="shrink-0 font-semibold text-[#DDA35D] hover:underline"
                      >
                        Change
                      </button>
                    </div>
                  )}
                </>
              )}

              <button
                type="button"
                disabled={!isOnline || online.connectionState === 'connecting'}
                onClick={() => {
                  onTapFeedback();
                  online.createRoom(profile.username);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold text-[#FAF3EA] shadow-lg transition active:scale-95 disabled:opacity-50"
                style={{
                  background:
                    'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 60%, var(--orbito-highlight) 100%)',
                }}
              >
                {online.connectingAction === 'create' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <DoorOpen className="h-4 w-4" />
                )}
                <span>
                  {online.connectingAction === 'create'
                    ? 'Creating Room…'
                    : `Create Room (${profile.username})`}
                </span>
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[#B8A394]">
                <span className="h-px flex-1 bg-[#E8C8A0]/15" />
                <span>OR JOIN WITH CODE</span>
                <span className="h-px flex-1 bg-[#E8C8A0]/15" />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => {
                    const extracted = parseRoomCodeFromInput(e.target.value);
                    if (extracted) {
                      setJoinCode(extracted);
                    } else {
                      setJoinCode(
                        e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9]/g, '')
                          .slice(0, 6)
                      );
                    }
                  }}
                  placeholder="CODE OR LINK"
                  className="min-w-0 flex-1 rounded-xl border border-[#E8C8A0]/15 bg-[#160F0B] px-3 py-2.5 font-mono text-sm font-semibold tracking-widest text-[#FAF3EA] uppercase placeholder-[#B8A394] outline-none focus:border-[#DDA35D]"
                />
                <button
                  type="button"
                  disabled={
                    !isOnline ||
                    !isValidRoomCode(joinCode) ||
                    online.connectionState === 'connecting'
                  }
                  onClick={() => {
                    onTapFeedback();
                    online.joinRoom(joinCode, profile.username);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-semibold text-[#FAF3EA] transition active:scale-95 disabled:opacity-40"
                  style={{
                    borderColor: 'var(--orbito-accent)',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                  }}
                >
                  {online.connectingAction === 'join' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>{online.connectingAction === 'join' ? 'Joining…' : 'Join'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
