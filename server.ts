import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  applyMoveOpponentMarble,
  applyOrbit,
  applyPlaceMarble,
  createInitialState,
} from './src/game/rules.ts';
import type { OrbitoState, PlayerColor } from './src/game/types.ts';
import type {
  ClientToServerMessage,
  RoomSnapshot,
  ServerToClientMessage,
} from './src/network/roomTypes.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_REGEX = /^[A-Z2-9]{6}$/;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const DISCONNECTED_ROOM_TTL_MS = 15 * 60 * 1000;
const WS_HEARTBEAT_INTERVAL_MS = 30_000;
const MAX_GUESTS_PER_ROOM = 5;

interface ServerPlayerSeat {
  nickname: string;
  sessionToken: string;
  socket: WebSocket | null;
  connected: boolean;
  rematchReady: boolean;
}

interface ServerRoom {
  code: string;
  players: {
    white: ServerPlayerSeat | null;
    black: ServerPlayerSeat | null;
  };
  spectators: Map<WebSocket, { nickname: string }>;
  game: OrbitoState;
  createdAt: number;
  lastActivityAt: number;
}

interface PersistedPlayerSeat {
  nickname: string;
  sessionToken: string;
  rematchReady: boolean;
}

interface PersistedRoom {
  code: string;
  players: {
    white: PersistedPlayerSeat | null;
    black: PersistedPlayerSeat | null;
  };
  game: OrbitoState;
  createdAt: number;
  lastActivityAt: number;
}

interface SocketContext {
  roomCode: string | null;
  seat: PlayerColor | null;
  role: 'player' | 'spectator' | null;
}

interface QueueEntry {
  ws: WebSocket;
  nickname: string;
}

const rooms = new Map<string, ServerRoom>();
const socketContexts = new WeakMap<WebSocket, SocketContext>();
const socketAlive = new WeakMap<WebSocket, boolean>();
const matchmakingQueue: QueueEntry[] = [];

function resolveRoomStorePath(): string | null {
  if (process.env.DISABLE_ROOM_PERSISTENCE === 'true') return null;
  const explicit = process.env.ROOM_STORE_PATH?.trim();
  if (explicit) return path.resolve(explicit);
  const dataDir = process.env.DATA_DIR?.trim();
  if (dataDir) return path.join(path.resolve(dataDir), 'orbito3d-rooms.json');
  return path.join(os.tmpdir(), 'orbito3d-rooms.json');
}

const ROOM_STORE_PATH = resolveRoomStorePath();
let persistTimer: NodeJS.Timeout | null = null;

function persistRoomsSync(): void {
  if (!ROOM_STORE_PATH) return;
  try {
    const dir = path.dirname(ROOM_STORE_PATH);
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const serialized: PersistedRoom[] = [];
    for (const room of rooms.values()) {
      if (now - room.lastActivityAt > ROOM_IDLE_TTL_MS) continue;
      serialized.push({
        code: room.code,
        players: {
          white: room.players.white
            ? {
                nickname: room.players.white.nickname,
                sessionToken: room.players.white.sessionToken,
                rematchReady: room.players.white.rematchReady,
              }
            : null,
          black: room.players.black
            ? {
                nickname: room.players.black.nickname,
                sessionToken: room.players.black.sessionToken,
                rematchReady: room.players.black.rematchReady,
              }
            : null,
        },
        game: room.game,
        createdAt: room.createdAt,
        lastActivityAt: room.lastActivityAt,
      });
    }
    const tmpPath = `${ROOM_STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({ rooms: serialized }), 'utf8');
    fs.renameSync(tmpPath, ROOM_STORE_PATH);
  } catch (err) {
    console.warn('Could not persist room snapshot:', err);
  }
}

function scheduleRoomPersist(): void {
  if (!ROOM_STORE_PATH || persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistRoomsSync();
  }, 400);
}

function loadPersistedRooms(): void {
  if (!ROOM_STORE_PATH || !fs.existsSync(ROOM_STORE_PATH)) return;
  try {
    const raw = fs.readFileSync(ROOM_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { rooms?: PersistedRoom[] };
    if (!Array.isArray(parsed.rooms)) return;
    const now = Date.now();
    let restoredCount = 0;
    for (const item of parsed.rooms) {
      if (
        !item ||
        typeof item.code !== 'string' ||
        !ROOM_CODE_REGEX.test(item.code) ||
        !item.game ||
        !Array.isArray(item.game.board)
      ) {
        continue;
      }
      if (now - (item.lastActivityAt ?? 0) > ROOM_IDLE_TTL_MS) continue;
      rooms.set(item.code, {
        code: item.code,
        players: {
          white: item.players?.white
            ? {
                nickname: item.players.white.nickname,
                sessionToken: item.players.white.sessionToken,
                socket: null,
                connected: false,
                rematchReady: Boolean(item.players.white.rematchReady),
              }
            : null,
          black: item.players?.black
            ? {
                nickname: item.players.black.nickname,
                sessionToken: item.players.black.sessionToken,
                socket: null,
                connected: false,
                rematchReady: Boolean(item.players.black.rematchReady),
              }
            : null,
        },
        spectators: new Map(),
        game: item.game,
        createdAt: item.createdAt ?? now,
        lastActivityAt: now,
      });
      restoredCount++;
    }
    if (restoredCount > 0) {
      console.log(`Restored ${restoredCount} active Orbito room(s) from snapshot.`);
    }
  } catch (err) {
    console.warn('Could not restore persisted rooms:', err);
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isPlaceholderUrl(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return true;
  return (
    trimmed.includes('your-orbito-server.example.com') ||
    trimmed.includes('your-server.run.app')
  );
}

function isPrivateDevPreviewUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    return new URL(raw.trim()).hostname.startsWith('ais-dev-');
  } catch {
    return false;
  }
}

function resolvePublicShareBaseUrl(req?: express.Request): string {
  const explicitPublic = process.env.PUBLIC_SERVER_URL;
  if (
    explicitPublic &&
    !isPlaceholderUrl(explicitPublic) &&
    /^https?:\/\//i.test(explicitPublic.trim())
  ) {
    return explicitPublic.trim().replace(/\/+$/, '');
  }

  if (req) {
    const xfProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const proto = xfProto || req.protocol || 'https';
    const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host');
    if (host) {
      const reqOrigin = `${proto}://${host}`.replace(/\/+$/, '');
      if (!isPrivateDevPreviewUrl(reqOrigin)) {
        return reqOrigin;
      }
    }
  }

  const appUrl = process.env.APP_URL;
  if (
    appUrl &&
    !isPlaceholderUrl(appUrl) &&
    !isPrivateDevPreviewUrl(appUrl) &&
    /^https?:\/\//i.test(appUrl.trim())
  ) {
    return appUrl.trim().replace(/\/+$/, '');
  }
  return '';
}

function resolveApkDownloadUrl(): string | null {
  const direct = process.env.APK_DOWNLOAD_URL?.trim();
  if (direct && !isPlaceholderUrl(direct) && /^https?:\/\//i.test(direct)) {
    return direct;
  }
  const ghRepo = process.env.GITHUB_REPO?.trim();
  if (ghRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(ghRepo)) {
    return `https://github.com/${ghRepo}/releases/latest/download/Orbito-3D.apk`;
  }
  return null;
}

function isOriginAllowed(originHeader: string | undefined): boolean {
  const rawAllowlist = process.env.ALLOWED_ORIGINS?.trim();
  if (!rawAllowlist || !originHeader) return true;

  // Always allow Capacitor native WebView origins & localhost dev
  if (
    originHeader === 'https://localhost' ||
    originHeader === 'http://localhost' ||
    originHeader === 'http://127.0.0.1' ||
    originHeader === 'https://127.0.0.1' ||
    originHeader === 'capacitor://localhost' ||
    originHeader.startsWith('http://localhost:') ||
    originHeader.startsWith('https://localhost:') ||
    originHeader.startsWith('http://127.0.0.1:') ||
    originHeader.startsWith('https://127.0.0.1:') ||
    originHeader.startsWith('http://[::1]:')
  ) {
    return true;
  }

  const allowed = rawAllowlist
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const normalized = originHeader.trim().replace(/\/+$/, '');
  return allowed.includes(normalized);
}

function removeFromMatchmakingQueue(ws: WebSocket): void {
  for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
    if (
      matchmakingQueue[i].ws === ws ||
      matchmakingQueue[i].ws.readyState !== WebSocket.OPEN
    ) {
      matchmakingQueue.splice(i, 1);
    }
  }
}

function sanitizeNickname(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  const bytes = crypto.randomBytes(6);
  let fallback = '';
  for (let i = 0; i < 6; i++) {
    fallback += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return fallback;
}

function generateSessionToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

function buildRoomSnapshot(room: ServerRoom): RoomSnapshot {
  const status: RoomSnapshot['status'] =
    room.game.winner !== null
      ? 'finished'
      : room.players.white && room.players.black
        ? 'playing'
        : 'waiting';

  return {
    code: room.code,
    status,
    players: {
      white: room.players.white
        ? {
            nickname: room.players.white.nickname,
            connected: room.players.white.connected,
            rematchReady: room.players.white.rematchReady,
          }
        : null,
      black: room.players.black
        ? {
            nickname: room.players.black.nickname,
            connected: room.players.black.connected,
            rematchReady: room.players.black.rematchReady,
          }
        : null,
    },
    viewerCount: room.spectators.size,
    maxGuests: MAX_GUESTS_PER_ROOM,
    game: room.game,
  };
}

function sendToSocket(ws: WebSocket | null, payload: ServerToClientMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function broadcastRoom(room: ServerRoom, exclude?: WebSocket): void {
  const snapshot = buildRoomSnapshot(room);
  const msg: ServerToClientMessage = { type: 'room:state', room: snapshot };
  if (room.players.white?.socket && room.players.white.socket !== exclude) {
    sendToSocket(room.players.white.socket, msg);
  }
  if (room.players.black?.socket && room.players.black.socket !== exclude) {
    sendToSocket(room.players.black.socket, msg);
  }
  for (const spectatorWs of room.spectators.keys()) {
    if (spectatorWs !== exclude) {
      sendToSocket(spectatorWs, msg);
    }
  }
}

function broadcastNotice(room: ServerRoom, message: string, exclude?: WebSocket): void {
  const msg: ServerToClientMessage = { type: 'room:notice', message };
  if (room.players.white?.socket && room.players.white.socket !== exclude) {
    sendToSocket(room.players.white.socket, msg);
  }
  if (room.players.black?.socket && room.players.black.socket !== exclude) {
    sendToSocket(room.players.black.socket, msg);
  }
  for (const spectatorWs of room.spectators.keys()) {
    if (spectatorWs !== exclude) {
      sendToSocket(spectatorWs, msg);
    }
  }
}

function detachSocketFromCurrentRoom(ws: WebSocket, permanentLeave: boolean): void {
  const ctx = socketContexts.get(ws);
  if (!ctx || !ctx.roomCode) return;

  const room = rooms.get(ctx.roomCode);
  socketContexts.set(ws, { roomCode: null, seat: null, role: null });
  if (!room) return;

  if (ctx.role === 'spectator' || !ctx.seat) {
    const removed = room.spectators.delete(ws);
    if (removed) {
      room.lastActivityAt = Date.now();
      broadcastRoom(room, ws);
    }
    return;
  }

  const seatObj = room.players[ctx.seat];
  if (!seatObj || seatObj.socket !== ws) return;

  if (permanentLeave) {
    const leftName = seatObj.nickname;
    room.players[ctx.seat] = null;
    room.lastActivityAt = Date.now();
    if (!room.players.white && !room.players.black) {
      broadcastNotice(room, `${leftName} left — room closed.`, ws);
      for (const specWs of room.spectators.keys()) {
        socketContexts.set(specWs, { roomCode: null, seat: null, role: null });
        sendToSocket(specWs, {
          type: 'room:error',
          message: `Room ${room.code} no longer exists.`,
        });
      }
      room.spectators.clear();
      rooms.delete(room.code);
      scheduleRoomPersist();
      return;
    }
    broadcastNotice(room, `${leftName} left the room.`, ws);
    broadcastRoom(room, ws);
    scheduleRoomPersist();
  } else {
    seatObj.socket = null;
    seatObj.connected = false;
    room.lastActivityAt = Date.now();
    broadcastNotice(room, `${seatObj.nickname} disconnected. Waiting for reconnect...`, ws);
    broadcastRoom(room, ws);
    scheduleRoomPersist();
  }
}

function handleMessage(ws: WebSocket, rawText: string): void {
  let msg: ClientToServerMessage;
  try {
    msg = JSON.parse(rawText) as ClientToServerMessage;
  } catch {
    sendToSocket(ws, { type: 'room:error', message: 'Invalid message format.' });
    return;
  }

  if (!msg || typeof msg.type !== 'string') {
    sendToSocket(ws, { type: 'room:error', message: 'Invalid command.' });
    return;
  }

  if (msg.type === 'ping') {
    socketAlive.set(ws, true);
    sendToSocket(ws, { type: 'pong' });
    return;
  }

  if (msg.type === 'matchmaking:cancel') {
    removeFromMatchmakingQueue(ws);
    sendToSocket(ws, { type: 'matchmaking:cancelled' });
    return;
  }

  if (msg.type === 'matchmaking:join') {
    removeFromMatchmakingQueue(ws);
    detachSocketFromCurrentRoom(ws, true);
    const nickname = sanitizeNickname(msg.nickname, 'Player');

    let opponent: QueueEntry | undefined;
    while (matchmakingQueue.length > 0) {
      const candidate = matchmakingQueue.shift()!;
      if (candidate.ws !== ws && candidate.ws.readyState === WebSocket.OPEN) {
        opponent = candidate;
        break;
      }
    }

    if (!opponent) {
      matchmakingQueue.push({ ws, nickname });
      sendToSocket(ws, { type: 'matchmaking:waiting' });
      return;
    }

    const code = generateRoomCode();
    const whiteToken = generateSessionToken();
    const blackToken = generateSessionToken();
    const now = Date.now();
    const room: ServerRoom = {
      code,
      players: {
        white: {
          nickname: opponent.nickname,
          sessionToken: whiteToken,
          socket: opponent.ws,
          connected: true,
          rematchReady: false,
        },
        black: {
          nickname,
          sessionToken: blackToken,
          socket: ws,
          connected: true,
          rematchReady: false,
        },
      },
      spectators: new Map(),
      game: createInitialState(),
      createdAt: now,
      lastActivityAt: now,
    };
    rooms.set(code, room);
    scheduleRoomPersist();

    socketContexts.set(opponent.ws, { roomCode: code, seat: 'white', role: 'player' });
    socketContexts.set(ws, { roomCode: code, seat: 'black', role: 'player' });

    const snapshot = buildRoomSnapshot(room);
    sendToSocket(opponent.ws, {
      type: 'room:joined',
      code,
      seat: 'white',
      role: 'player',
      sessionToken: whiteToken,
      room: snapshot,
    });
    sendToSocket(ws, {
      type: 'room:joined',
      code,
      seat: 'black',
      role: 'player',
      sessionToken: blackToken,
      room: snapshot,
    });
    broadcastNotice(room, `Matched! ${opponent.nickname} vs ${nickname}`);
    return;
  }

  if (msg.type === 'room:create') {
    removeFromMatchmakingQueue(ws);
    detachSocketFromCurrentRoom(ws, true);
    const code = generateRoomCode();
    const token = generateSessionToken();
    const nickname = sanitizeNickname(msg.nickname, 'Player 1');
    const now = Date.now();
    const room: ServerRoom = {
      code,
      players: {
        white: {
          nickname,
          sessionToken: token,
          socket: ws,
          connected: true,
          rematchReady: false,
        },
        black: null,
      },
      spectators: new Map(),
      game: createInitialState(),
      createdAt: now,
      lastActivityAt: now,
    };
    rooms.set(code, room);
    scheduleRoomPersist();
    socketContexts.set(ws, { roomCode: code, seat: 'white', role: 'player' });
    sendToSocket(ws, {
      type: 'room:joined',
      code,
      seat: 'white',
      role: 'player',
      sessionToken: token,
      room: buildRoomSnapshot(room),
    });
    return;
  }

  if (msg.type === 'room:join') {
    const cleanCode = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
    if (!ROOM_CODE_REGEX.test(cleanCode)) {
      sendToSocket(ws, {
        type: 'room:error',
        message: 'Room code must be 6 letters/numbers (e.g., K7M9P2).',
      });
      return;
    }

    const room = rooms.get(cleanCode);
    if (!room) {
      sendToSocket(ws, {
        type: 'room:error',
        message: `Room ${cleanCode} was not found, expired, or closed after a server restart.`,
      });
      return;
    }

    const currentCtx = socketContexts.get(ws);
    const token = typeof msg.sessionToken === 'string' ? msg.sessionToken : '';
    if (token) {
      for (const seatKey of ['white', 'black'] as const) {
        const existing = room.players[seatKey];
        if (existing && existing.sessionToken === token) {
          const alreadySeatedHere =
            currentCtx?.roomCode === cleanCode &&
            currentCtx.seat === seatKey &&
            existing.socket === ws;

          if (!alreadySeatedHere) {
            if (currentCtx?.roomCode) {
              detachSocketFromCurrentRoom(ws, true);
              if (!rooms.has(cleanCode)) {
                sendToSocket(ws, {
                  type: 'room:error',
                  message: `Room ${cleanCode} was not found or has closed.`,
                });
                return;
              }
            }
            if (existing.socket && existing.socket !== ws) {
              socketContexts.set(existing.socket, {
                roomCode: null,
                seat: null,
                role: null,
              });
              try {
                existing.socket.close(1000, 'Reconnected from another connection');
              } catch {
                // ignore close failure
              }
            }
          }

          existing.socket = ws;
          existing.connected = true;
          room.lastActivityAt = Date.now();
          scheduleRoomPersist();
          socketContexts.set(ws, { roomCode: cleanCode, seat: seatKey, role: 'player' });
          sendToSocket(ws, {
            type: 'room:joined',
            code: cleanCode,
            seat: seatKey,
            role: 'player',
            sessionToken: token,
            room: buildRoomSnapshot(room),
          });
          if (!alreadySeatedHere) {
            broadcastNotice(room, `${existing.nickname} reconnected.`, ws);
            broadcastRoom(room, ws);
          }
          return;
        }
      }
    }

    // Handle double room:join from a socket already seated in this exact room
    if (
      currentCtx?.roomCode === cleanCode &&
      currentCtx.seat &&
      room.players[currentCtx.seat]?.socket === ws
    ) {
      const existingSeat = room.players[currentCtx.seat]!;
      existingSeat.connected = true;
      room.lastActivityAt = Date.now();
      sendToSocket(ws, {
        type: 'room:joined',
        code: cleanCode,
        seat: currentCtx.seat,
        role: 'player',
        sessionToken: existingSeat.sessionToken,
        room: buildRoomSnapshot(room),
      });
      return;
    }

    // Handle double room:join from a socket already watching as spectator
    if (
      currentCtx?.roomCode === cleanCode &&
      currentCtx.role === 'spectator' &&
      room.spectators.has(ws)
    ) {
      room.lastActivityAt = Date.now();
      sendToSocket(ws, {
        type: 'room:joined',
        code: cleanCode,
        seat: null,
        role: 'spectator',
        sessionToken: '',
        room: buildRoomSnapshot(room),
      });
      return;
    }

    let openSeat: PlayerColor | null = null;
    if (!room.players.black) openSeat = 'black';
    else if (!room.players.white) openSeat = 'white';

    if (currentCtx?.roomCode) {
      detachSocketFromCurrentRoom(ws, true);
      if (!rooms.has(cleanCode)) {
        sendToSocket(ws, {
          type: 'room:error',
          message: `Room ${cleanCode} was not found or has closed.`,
        });
        return;
      }
    }

    // If both seats are taken, allow up to MAX_GUESTS_PER_ROOM guests as viewers
    if (!openSeat) {
      if (room.spectators.size >= MAX_GUESTS_PER_ROOM) {
        sendToSocket(ws, {
          type: 'room:error',
          message: `Room ${cleanCode} is full (2/2 players and ${MAX_GUESTS_PER_ROOM}/${MAX_GUESTS_PER_ROOM} guests).`,
        });
        return;
      }
      const viewerName = sanitizeNickname(msg.nickname, 'Guest');
      room.spectators.set(ws, { nickname: viewerName });
      room.lastActivityAt = Date.now();
      socketContexts.set(ws, { roomCode: cleanCode, seat: null, role: 'spectator' });
      sendToSocket(ws, {
        type: 'room:joined',
        code: cleanCode,
        seat: null,
        role: 'spectator',
        sessionToken: '',
        room: buildRoomSnapshot(room),
      });
      broadcastNotice(
        room,
        `${viewerName} joined as Guest (${room.spectators.size}/${MAX_GUESTS_PER_ROOM}).`,
        ws
      );
      broadcastRoom(room, ws);
      return;
    }

    const newToken = generateSessionToken();
    const nickname = sanitizeNickname(
      msg.nickname,
      openSeat === 'white' ? 'Player 1' : 'Player 2'
    );
    room.players[openSeat] = {
      nickname,
      sessionToken: newToken,
      socket: ws,
      connected: true,
      rematchReady: false,
    };
    room.lastActivityAt = Date.now();
    scheduleRoomPersist();
    socketContexts.set(ws, { roomCode: cleanCode, seat: openSeat, role: 'player' });

    sendToSocket(ws, {
      type: 'room:joined',
      code: cleanCode,
      seat: openSeat,
      role: 'player',
      sessionToken: newToken,
      room: buildRoomSnapshot(room),
    });
    broadcastNotice(room, `${nickname} joined the match.`, ws);
    broadcastRoom(room, ws);
    return;
  }

  if (msg.type === 'room:leave') {
    removeFromMatchmakingQueue(ws);
    const ctxForLeave = socketContexts.get(ws);
    const leaveCode =
      typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
    if (!leaveCode || !ctxForLeave?.roomCode || ctxForLeave.roomCode === leaveCode) {
      detachSocketFromCurrentRoom(ws, true);
    }
    return;
  }

  const ctx = socketContexts.get(ws);
  if (!ctx || !ctx.roomCode) {
    sendToSocket(ws, { type: 'room:error', message: 'You are not in an active room.' });
    return;
  }
  if (!ctx.seat || ctx.role !== 'player') {
    sendToSocket(ws, { type: 'room:error', message: 'Viewers cannot control pieces.' });
    return;
  }

  const msgCode =
    'code' in msg && typeof msg.code === 'string'
      ? msg.code.trim().toUpperCase()
      : '';
  if (!msgCode || ctx.roomCode !== msgCode) {
    sendToSocket(ws, { type: 'room:error', message: 'Room code mismatch.' });
    return;
  }

  const room = rooms.get(ctx.roomCode);
  if (!room) {
    sendToSocket(ws, {
      type: 'room:error',
      message: 'Room no longer exists or expired.',
    });
    return;
  }

  if (msg.type === 'room:action') {
    if (!room.players.white || !room.players.black) {
      sendToSocket(ws, {
        type: 'room:error',
        message: 'Waiting for your friend to join before making a move.',
      });
      return;
    }
    if (room.game.currentPlayer !== ctx.seat) {
      sendToSocket(ws, { type: 'room:error', message: 'Not your turn.' });
      return;
    }
    if (!msg.action || typeof msg.action.type !== 'string') {
      sendToSocket(ws, { type: 'room:error', message: 'Invalid move payload.' });
      return;
    }

    let nextGame: OrbitoState | null = null;
    if (msg.action.type === 'place' && Number.isInteger(msg.action.cell)) {
      nextGame = applyPlaceMarble(room.game, msg.action.cell);
    } else if (
      msg.action.type === 'move' &&
      Number.isInteger(msg.action.from) &&
      Number.isInteger(msg.action.to)
    ) {
      nextGame = applyMoveOpponentMarble(room.game, msg.action.from, msg.action.to);
    }

    if (!nextGame) {
      sendToSocket(ws, { type: 'room:error', message: 'Illegal Orbito move.' });
      return;
    }

    room.game = nextGame;
    room.lastActivityAt = Date.now();
    scheduleRoomPersist();
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'room:orbit') {
    if (!room.players.white || !room.players.black) {
      sendToSocket(ws, { type: 'room:error', message: 'Waiting for second player.' });
      return;
    }
    if (room.game.currentPlayer !== ctx.seat) {
      sendToSocket(ws, { type: 'room:error', message: 'Not your turn to press Orbit.' });
      return;
    }

    const nextGame = applyOrbit(room.game);
    if (!nextGame) {
      sendToSocket(ws, { type: 'room:error', message: 'Orbit is not active yet.' });
      return;
    }

    room.game = nextGame;
    room.lastActivityAt = Date.now();
    scheduleRoomPersist();
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'room:rematch') {
    if (room.game.winner === null) {
      sendToSocket(ws, { type: 'room:error', message: 'Match is still in progress.' });
      return;
    }
    const seatObj = room.players[ctx.seat];
    if (!seatObj) return;
    const otherSeat: PlayerColor = ctx.seat === 'white' ? 'black' : 'white';
    const otherPlayer = room.players[otherSeat];
    if (!otherPlayer) {
      sendToSocket(ws, { type: 'room:error', message: 'Your teammate left the room.' });
      broadcastRoom(room);
      return;
    }

    const alreadyReady = seatObj.rematchReady;
    seatObj.rematchReady = true;
    room.lastActivityAt = Date.now();
    scheduleRoomPersist();

    if (room.players.white?.rematchReady && room.players.black?.rematchReady) {
      const prevWhite = room.players.white;
      const prevBlack = room.players.black;
      prevWhite.rematchReady = false;
      prevBlack.rematchReady = false;
      room.players.white = prevBlack;
      room.players.black = prevWhite;
      room.game = createInitialState();

      if (room.players.white.socket) {
        socketContexts.set(room.players.white.socket, {
          roomCode: room.code,
          seat: 'white',
          role: 'player',
        });
        sendToSocket(room.players.white.socket, {
          type: 'room:joined',
          code: room.code,
          seat: 'white',
          role: 'player',
          sessionToken: room.players.white.sessionToken,
          room: buildRoomSnapshot(room),
        });
      }
      if (room.players.black.socket) {
        socketContexts.set(room.players.black.socket, {
          roomCode: room.code,
          seat: 'black',
          role: 'player',
        });
        sendToSocket(room.players.black.socket, {
          type: 'room:joined',
          code: room.code,
          seat: 'black',
          role: 'player',
          sessionToken: room.players.black.sessionToken,
          room: buildRoomSnapshot(room),
        });
      }
      broadcastRoom(room);
      broadcastNotice(room, 'Rematch started — colors swapped!');
    } else {
      if (!alreadyReady) {
        broadcastNotice(room, `${seatObj.nickname} wants a rematch!`, ws);
      }
      broadcastRoom(room);
    }
  }
}

function renderJoinFallbackHtml(options: {
  code: string;
  validCode: boolean;
  roomExists: boolean;
  roomFull: boolean;
  hostNickname: string | null;
  publicBaseUrl: string;
  apkDownloadUrl: string | null;
  androidPackage: string;
}): string {
  const {
    code,
    validCode,
    roomExists,
    roomFull,
    hostNickname,
    publicBaseUrl,
    apkDownloadUrl,
    androidPackage,
  } = options;

  const safeCode = escapeHtml(code || '------');
  const cleanOrigin = publicBaseUrl.replace(/\/+$/, '');
  const webJoinUrl = cleanOrigin
    ? `${cleanOrigin}/?room=${encodeURIComponent(code)}`
    : `/?room=${encodeURIComponent(code)}`;
  const customSchemeUrl = `orbito://join/${encodeURIComponent(code)}`;

  let androidIntentUrl = customSchemeUrl;
  if (cleanOrigin) {
    try {
      const parsed = new URL(cleanOrigin);
      const scheme = parsed.protocol.replace(':', '');
      androidIntentUrl = `intent://${parsed.host}/join/${encodeURIComponent(code)}#Intent;scheme=${scheme};package=${encodeURIComponent(androidPackage)};S.browser_fallback_url=${encodeURIComponent(apkDownloadUrl || webJoinUrl)};end`;
    } catch {
      androidIntentUrl = customSchemeUrl;
    }
  }

  let badgeLabel = 'Room Ready';
  let statusMessage = 'Tap below to jump straight into this Orbito 3D room.';
  let badgeTone = '#7FD199';

  if (!validCode) {
    badgeLabel = 'Invalid Room Code';
    statusMessage =
      'This room code does not look valid. Ask your friend for the 6-character code or link.';
    badgeTone = '#FF8A8A';
  } else if (!roomExists) {
    badgeLabel = 'Room Not Active';
    statusMessage = `Room ${safeCode} is not currently open or has expired. Ask your friend to send a fresh invite.`;
    badgeTone = '#FF8A8A';
  } else if (roomFull) {
    badgeLabel = 'Match Live (2/2) · Guest Seats Open';
    statusMessage = `Room ${safeCode} already has 2 players — open it to watch live as a Guest (up to ${MAX_GUESTS_PER_ROOM} guests).`;
    badgeTone = '#DDA35D';
  } else if (hostNickname) {
    badgeLabel = 'Waiting for Opponent';
    statusMessage = `${escapeHtml(hostNickname)} is waiting for you to join the match!`;
  }

  const ogImageUrl = cleanOrigin ? `${cleanOrigin}/og-image.png` : '/og-image.png';
  const joinUrl = cleanOrigin
    ? `${cleanOrigin}/join/${encodeURIComponent(code)}`
    : `/join/${encodeURIComponent(code)}`;

  const safeApkHref = apkDownloadUrl ? escapeHtml(apkDownloadUrl) : '';
  const inlineData = JSON.stringify({
    code,
    customSchemeUrl,
    androidIntentUrl,
    webJoinUrl,
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Orbito 3D — Join Room ${safeCode}</title>
  <meta name="description" content="Join my private Orbito 3D match (Room ${safeCode}). Place a marble, hit Orbit to rotate the board counterclockwise, and align 4 in a row to win." />
  <meta property="og:site_name" content="Orbito 3D" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(joinUrl)}" />
  <meta property="og:title" content="Orbito 3D — Join Private Room ${safeCode}" />
  <meta property="og:description" content="Tap to join my private Orbito 3D match (${safeCode}). Play on Android or in your browser." />
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Orbito 3D shifting wooden strategy board with white and black marbles" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="Orbito 3D — Join Private Room ${safeCode}" />
  <meta name="twitter:description" content="Tap to join my private Orbito 3D match (${safeCode}). Place a marble, hit Orbit, and align 4 to win!" />
  <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}" />
  <meta name="theme-color" content="#1A120E" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="icon" type="image/svg+xml" href="/icon.svg" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: radial-gradient(circle at top, #352117 0%, #1A120E 65%, #120B08 100%);
      color: #FAF3EA;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: linear-gradient(180deg, rgba(44, 29, 22, 0.96) 0%, rgba(26, 17, 13, 0.98) 100%);
      border: 1px solid rgba(232, 200, 160, 0.22);
      border-radius: 26px;
      padding: 24px 20px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 18px;
    }
    .brand h1 {
      margin: 0;
      font-size: 22px;
      letter-spacing: 0.14em;
      font-weight: 800;
    }
    .brand p {
      margin: 2px 0 0;
      font-size: 12px;
      color: #DFCBBB;
    }
    .room-box {
      background: rgba(16, 10, 7, 0.78);
      border: 1px solid rgba(232, 200, 160, 0.16);
      border-radius: 18px;
      padding: 14px 16px;
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .code-label {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.16em;
      color: #B8A394;
    }
    .code-value {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 28px;
      font-weight: 800;
      letter-spacing: 0.22em;
      color: #FAF3EA;
      margin-top: 2px;
    }
    .pill {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid rgba(255,255,255,0.14);
      background: rgba(255,255,255,0.06);
      color: ${badgeTone};
      margin-bottom: 8px;
    }
    .status-text {
      margin: 0 0 18px;
      font-size: 13px;
      line-height: 1.5;
      color: #EAD9CA;
    }
    .btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      border: none;
      border-radius: 15px;
      padding: 13px 16px;
      font-size: 14px;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
      color: #FAF3EA;
      transition: transform 0.12s ease, opacity 0.15s ease;
    }
    .btn:active { transform: scale(0.98); }
    .btn-primary {
      background: linear-gradient(135deg, #70211A 0%, #C84E32 58%, #D66A50 100%);
      box-shadow: 0 10px 24px rgba(184, 68, 44, 0.38);
      margin-bottom: 10px;
    }
    .btn-apk {
      background: rgba(221, 163, 93, 0.16);
      border: 1px solid rgba(221, 163, 93, 0.45);
      color: #F5DEC0;
      margin-bottom: 10px;
    }
    .row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 16px;
    }
    .btn-secondary {
      background: rgba(250, 243, 234, 0.08);
      border: 1px solid rgba(232, 200, 160, 0.2);
      color: #FAF3EA;
      font-size: 12px;
      padding: 11px 10px;
    }
    .steps {
      background: rgba(16, 10, 7, 0.55);
      border: 1px solid rgba(232, 200, 160, 0.12);
      border-radius: 16px;
      padding: 13px 15px;
      font-size: 12px;
      color: #DFCBBB;
      line-height: 1.5;
    }
    .steps strong { color: #FAF3EA; }
    .steps ol {
      margin: 6px 0 0;
      padding-left: 18px;
    }
    .steps li + li { margin-top: 4px; }
    .hint {
      margin-top: 10px;
      font-size: 11px;
      color: #B8A394;
      text-align: center;
      min-height: 16px;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <svg width="52" height="52" viewBox="0 0 512 512" fill="none" aria-hidden="true">
        <rect width="512" height="512" rx="112" fill="#1b1714"/>
        <circle cx="256" cy="256" r="190" fill="#2c2621" stroke="#b68f56" stroke-width="10"/>
        <circle cx="256" cy="256" r="142" stroke="#c59b5f" stroke-width="10" stroke-dasharray="140 28 140 28" stroke-linecap="round"/>
        <rect x="196" y="196" width="120" height="120" rx="22" fill="#8b6f4e" stroke="#d1ac72" stroke-width="6"/>
        <circle cx="256" cy="256" r="34" fill="#d1ac72"/>
        <circle cx="256" cy="256" r="20" fill="#26221e"/>
        <circle cx="154" cy="154" r="24" fill="#f3eee3"/>
        <circle cx="358" cy="154" r="24" fill="#221f1c" stroke="#8b7d70" stroke-width="4"/>
        <circle cx="358" cy="358" r="24" fill="#f3eee3"/>
        <circle cx="154" cy="358" r="24" fill="#221f1c" stroke="#8b7d70" stroke-width="4"/>
      </svg>
      <div>
        <h1>ORBITO 3D</h1>
        <p>Shifting-Orbit Strategy Board Game</p>
      </div>
    </div>

    <span class="pill">${badgeLabel}</span>
    <p class="status-text">${statusMessage}</p>

    <div class="room-box">
      <div>
        <div class="code-label">Private Room Code</div>
        <div class="code-value" id="roomCode">${safeCode}</div>
      </div>
      <button type="button" class="btn-secondary" style="width:auto;border-radius:12px;padding:9px 13px;" id="copyCodeBtn">Copy Code</button>
    </div>

    <a class="btn btn-primary" id="openAppBtn" href="${escapeHtml(androidIntentUrl)}">
      Open Orbito 3D App
    </a>

    ${
      safeApkHref
        ? `<a class="btn btn-apk" href="${safeApkHref}" rel="noopener noreferrer">Download Orbito-3D.apk (Android 9+)</a>`
        : `<div class="btn btn-apk" style="cursor:default;opacity:0.9;">Don&apos;t have the app? Ask your friend for Orbito-3D.apk</div>`
    }

    <div class="row">
      <a class="btn btn-secondary" href="${escapeHtml(webJoinUrl)}">Play in Browser</a>
      <button type="button" class="btn btn-secondary" id="copyLinkBtn">Copy Room Link</button>
    </div>

    <section class="steps">
      <strong>Android Install Guide (Android 9.0+)</strong>
      <ol>
        <li>Download <strong>Orbito-3D.apk</strong>${safeApkHref ? ' using the button above' : ' from your friend on WhatsApp'}.</li>
        <li>Tap the APK file and allow <strong>Install unknown apps</strong> if prompted.</li>
        <li>Open Orbito 3D and tap <strong>Create Room → Join</strong> with code <strong>${safeCode}</strong>, or tap the invite link again.</li>
      </ol>
    </section>

    <p class="hint" id="actionHint"></p>
  </main>

  <script>
    (function () {
      var data = ${inlineData};
      var hint = document.getElementById('actionHint');
      var copyBtn = document.getElementById('copyCodeBtn');
      var copyLinkBtn = document.getElementById('copyLinkBtn');
      var openBtn = document.getElementById('openAppBtn');

      if (copyBtn) {
        copyBtn.addEventListener('click', function () {
          if (navigator.clipboard && data.code) {
            navigator.clipboard.writeText(data.code).then(function () {
              hint.textContent = 'Room code ' + data.code + ' copied!';
            }).catch(function () {
              hint.textContent = 'Copy code manually: ' + data.code;
            });
          }
        });
      }

      if (copyLinkBtn) {
        copyLinkBtn.addEventListener('click', function () {
          if (navigator.clipboard) {
            var inviteCopy = [
              'Orbito 3D — Shifting-Orbit Strategy Board Game',
              'Join my private Orbito 3D match! Place a marble, hit Orbit to rotate the board counterclockwise, and align 4 in a row to win.',
              '',
              'Room Code: ' + data.code,
              'Join Match: ' + window.location.href
            ].join('\n');
            navigator.clipboard.writeText(inviteCopy).then(function () {
              hint.textContent = 'Invite with title & link copied!';
            }).catch(function () {});
          }
        });
      }

      if (openBtn) {
        openBtn.addEventListener('click', function (ev) {
          var ua = navigator.userAgent || '';
          var isAndroid = /Android/i.test(ua);
          if (!isAndroid) {
            ev.preventDefault();
            window.location.href = data.webJoinUrl;
            return;
          }
          // Try custom scheme immediately after intent navigation as secondary trigger
          setTimeout(function () {
            if (!document.hidden) {
              hint.textContent = 'If Orbito 3D did not open, download Orbito-3D.apk or tap Play in Browser.';
            }
          }, 1400);
        });
      }
    })();
  </script>
</body>
</html>`;
}

loadPersistedRooms();

setInterval(() => {
  const now = Date.now();
  let removed = false;
  for (const [code, room] of rooms.entries()) {
    const anyConnected =
      Boolean(room.players.white?.connected) ||
      Boolean(room.players.black?.connected) ||
      room.spectators.size > 0;
    const age = now - room.lastActivityAt;
    if ((!anyConnected && age > DISCONNECTED_ROOM_TTL_MS) || age > ROOM_IDLE_TTL_MS) {
      rooms.delete(code);
      removed = true;
    }
  }
  if (removed) scheduleRoomPersist();
}, 60_000);

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '16kb' }));

  app.use('/api', (req, res, next) => {
    const origin = req.get('origin');
    if (origin && !isOriginAllowed(origin)) {
      res.status(403).json({ error: 'Origin not allowed.' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const pkg = process.env.ANDROID_PACKAGE_NAME?.trim();
    const rawFingerprints = process.env.ANDROID_SHA256_FINGERPRINT?.trim();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=300');
    if (!pkg || !rawFingerprints) {
      res.json([]);
      return;
    }
    const fingerprints = rawFingerprints
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: pkg,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      activeRooms: rooms.size,
      waitingMatchmaking: matchmakingQueue.length,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const cleanCode =
      typeof req.params.code === 'string'
        ? req.params.code.trim().toUpperCase()
        : '';

    if (!ROOM_CODE_REGEX.test(cleanCode)) {
      res.json({
        exists: false,
        code: cleanCode,
        reason: 'Room code must be 6 letters/numbers (excluding 0, 1, I, O).',
      });
      return;
    }

    const room = rooms.get(cleanCode);
    if (!room) {
      res.json({
        exists: false,
        code: cleanCode,
        reason: `Room ${cleanCode} was not found, has expired, or the server restarted.`,
      });
      return;
    }

    const snapshot = buildRoomSnapshot(room);
    const openSeats =
      (room.players.white ? 0 : 1) + (room.players.black ? 0 : 1);
    const hostNickname =
      room.players.white?.nickname ?? room.players.black?.nickname ?? null;

    res.json({
      exists: true,
      code: room.code,
      status: snapshot.status,
      hostNickname,
      openSeats,
      viewerCount: room.spectators.size,
      maxGuests: MAX_GUESTS_PER_ROOM,
    });
  });

  app.get('/api/config', (req, res) => {
    const shareBaseUrl = resolvePublicShareBaseUrl(req) || null;
    const apkDownloadUrl = resolveApkDownloadUrl();
    const androidPackageName =
      process.env.ANDROID_PACKAGE_NAME?.trim() || 'com.orbito3d.app';
    const appLinksConfigured = Boolean(
      process.env.ANDROID_SHA256_FINGERPRINT?.trim()
    );
    res.json({
      shareBaseUrl,
      apkDownloadUrl,
      androidPackageName,
      appLinksConfigured,
    });
  });

  app.get('/join/:code', (req, res) => {
    const rawCode =
      typeof req.params.code === 'string'
        ? req.params.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
        : '';
    const validCode = ROOM_CODE_REGEX.test(rawCode);
    const room = validCode ? rooms.get(rawCode) : undefined;
    const openSeats = room
      ? (room.players.white ? 0 : 1) + (room.players.black ? 0 : 1)
      : 0;

    const html = renderJoinFallbackHtml({
      code: rawCode,
      validCode,
      roomExists: Boolean(room),
      roomFull: Boolean(room && openSeats === 0),
      hostNickname:
        room?.players.white?.nickname ?? room?.players.black?.nickname ?? null,
      publicBaseUrl: resolvePublicShareBaseUrl(req),
      apkDownloadUrl: resolveApkDownloadUrl(),
      androidPackage: process.env.ANDROID_PACKAGE_NAME?.trim() || 'com.orbito3d.app',
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  });

  app.get('/join', (_req, res) => {
    res.redirect('/');
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (socketAlive.get(client) === false) {
        client.terminate();
        continue;
      }
      socketAlive.set(client, false);
      try {
        client.ping();
      } catch {
        client.terminate();
      }
    }
  }, WS_HEARTBEAT_INTERVAL_MS);

  server.on('upgrade', (request, socket, head) => {
    const pathname = (request.url || '').split('?')[0];
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const origin = request.headers.origin;
    if (!isOriginAllowed(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    socketContexts.set(ws, { roomCode: null, seat: null, role: null });
    socketAlive.set(ws, true);

    ws.on('pong', () => {
      socketAlive.set(ws, true);
    });

    ws.on('message', (data) => {
      socketAlive.set(ws, true);
      handleMessage(ws, data.toString());
    });

    ws.on('close', () => {
      removeFromMatchmakingQueue(ws);
      detachSocketFromCurrentRoom(ws, false);
    });

    ws.on('error', () => {
      removeFromMatchmakingQueue(ws);
      detachSocketFromCurrentRoom(ws, false);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 still executes transport.connect() inside /@vite/client even when
    // hmr/ws are disabled in middlewareMode, which fails on proxied single-port previews.
    // Keep updateStyle/removeStyle/createHotContext intact with a silent no-op transport.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          /const transport = normalizeModuleRunnerTransport\([\s\S]*?\)\(\)\);/,
          'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal} — persisting rooms & closing server...`);
    clearInterval(heartbeatInterval);
    persistRoomsSync();
    for (const client of wss.clients) {
      try {
        client.close(1001, 'Server restarting');
      } catch {
        // ignore close failure
      }
    }
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2500).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Orbito 3D server ready at http://localhost:${PORT} (bound to 0.0.0.0:${PORT})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Orbito server:', err);
  process.exit(1);
});
