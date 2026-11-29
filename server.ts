import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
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
  game: OrbitoState;
  createdAt: number;
  lastActivityAt: number;
}

interface SocketContext {
  roomCode: string | null;
  seat: PlayerColor | null;
}

interface QueueEntry {
  ws: WebSocket;
  nickname: string;
}

const rooms = new Map<string, ServerRoom>();
const socketContexts = new WeakMap<WebSocket, SocketContext>();
const matchmakingQueue: QueueEntry[] = [];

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
}

function broadcastNotice(room: ServerRoom, message: string, exclude?: WebSocket): void {
  const msg: ServerToClientMessage = { type: 'room:notice', message };
  if (room.players.white?.socket && room.players.white.socket !== exclude) {
    sendToSocket(room.players.white.socket, msg);
  }
  if (room.players.black?.socket && room.players.black.socket !== exclude) {
    sendToSocket(room.players.black.socket, msg);
  }
}

function detachSocketFromCurrentRoom(ws: WebSocket, permanentLeave: boolean): void {
  const ctx = socketContexts.get(ws);
  if (!ctx || !ctx.roomCode || !ctx.seat) return;

  const room = rooms.get(ctx.roomCode);
  socketContexts.set(ws, { roomCode: null, seat: null });
  if (!room) return;

  const seatObj = room.players[ctx.seat];
  if (!seatObj || seatObj.socket !== ws) return;

  if (permanentLeave) {
    const leftName = seatObj.nickname;
    room.players[ctx.seat] = null;
    room.lastActivityAt = Date.now();
    if (!room.players.white && !room.players.black) {
      rooms.delete(room.code);
      return;
    }
    broadcastNotice(room, `${leftName} left the room.`, ws);
    broadcastRoom(room, ws);
  } else {
    seatObj.socket = null;
    seatObj.connected = false;
    room.lastActivityAt = Date.now();
    broadcastNotice(room, `${seatObj.nickname} disconnected. Waiting for reconnect...`, ws);
    broadcastRoom(room, ws);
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

  if (msg.type === 'matchmaking:cancel') {
    removeFromMatchmakingQueue(ws);
    sendToSocket(ws, { type: 'matchmaking:cancelled' });
    return;
  }

  if (msg.type === 'matchmaking:join') {
    removeFromMatchmakingQueue(ws);
    detachSocketFromCurrentRoom(ws, true);
    const nickname = sanitizeNickname(msg.nickname, 'Player');

    // Find first open live opponent waiting in queue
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

    // Create live 2-player room and join both players immediately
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
      game: createInitialState(),
      createdAt: now,
      lastActivityAt: now,
    };
    rooms.set(code, room);

    socketContexts.set(opponent.ws, { roomCode: code, seat: 'white' });
    socketContexts.set(ws, { roomCode: code, seat: 'black' });

    const snapshot = buildRoomSnapshot(room);
    sendToSocket(opponent.ws, {
      type: 'room:joined',
      code,
      seat: 'white',
      sessionToken: whiteToken,
      room: snapshot,
    });
    sendToSocket(ws, {
      type: 'room:joined',
      code,
      seat: 'black',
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
      game: createInitialState(),
      createdAt: now,
      lastActivityAt: now,
    };
    rooms.set(code, room);
    socketContexts.set(ws, { roomCode: code, seat: 'white' });
    sendToSocket(ws, {
      type: 'room:joined',
      code,
      seat: 'white',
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
        message: `Room ${cleanCode} not found or expired.`,
      });
      return;
    }

    // Check reconnect token first
    const token = typeof msg.sessionToken === 'string' ? msg.sessionToken : '';
    if (token) {
      for (const seatKey of ['white', 'black'] as const) {
        const existing = room.players[seatKey];
        if (existing && existing.sessionToken === token) {
          detachSocketFromCurrentRoom(ws, true);
          existing.socket = ws;
          existing.connected = true;
          room.lastActivityAt = Date.now();
          socketContexts.set(ws, { roomCode: cleanCode, seat: seatKey });
          sendToSocket(ws, {
            type: 'room:joined',
            code: cleanCode,
            seat: seatKey,
            sessionToken: token,
            room: buildRoomSnapshot(room),
          });
          broadcastNotice(room, `${existing.nickname} reconnected.`, ws);
          broadcastRoom(room, ws);
          return;
        }
      }
    }

    // Assign open seat (prefer black if white is occupied, or white if host left)
    let openSeat: PlayerColor | null = null;
    if (!room.players.black) openSeat = 'black';
    else if (!room.players.white) openSeat = 'white';

    if (!openSeat) {
      sendToSocket(ws, {
        type: 'room:error',
        message: `Room ${cleanCode} already has 2 players.`,
      });
      return;
    }

    detachSocketFromCurrentRoom(ws, true);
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
    socketContexts.set(ws, { roomCode: cleanCode, seat: openSeat });

    sendToSocket(ws, {
      type: 'room:joined',
      code: cleanCode,
      seat: openSeat,
      sessionToken: newToken,
      room: buildRoomSnapshot(room),
    });
    broadcastNotice(room, `${nickname} joined the match.`, ws);
    broadcastRoom(room, ws);
    return;
  }

  if (msg.type === 'room:leave') {
    removeFromMatchmakingQueue(ws);
    detachSocketFromCurrentRoom(ws, true);
    return;
  }

  const ctx = socketContexts.get(ws);
  if (!ctx || !ctx.roomCode || !ctx.seat) {
    sendToSocket(ws, { type: 'room:error', message: 'You are not in an active room.' });
    return;
  }

  const room = rooms.get(ctx.roomCode);
  if (!room) {
    sendToSocket(ws, { type: 'room:error', message: 'Room no longer exists.' });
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
    if (msg.action.type === 'place') {
      nextGame = applyPlaceMarble(room.game, msg.action.cell);
    } else if (msg.action.type === 'move') {
      nextGame = applyMoveOpponentMarble(room.game, msg.action.from, msg.action.to);
    }

    if (!nextGame) {
      sendToSocket(ws, { type: 'room:error', message: 'Illegal Orbito move.' });
      return;
    }

    room.game = nextGame;
    room.lastActivityAt = Date.now();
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

    if (room.players.white?.rematchReady && room.players.black?.rematchReady) {
      // Swap seats so players alternate White/Black fairly on rematch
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
        });
        sendToSocket(room.players.white.socket, {
          type: 'room:joined',
          code: room.code,
          seat: 'white',
          sessionToken: room.players.white.sessionToken,
          room: buildRoomSnapshot(room),
        });
      }
      if (room.players.black.socket) {
        socketContexts.set(room.players.black.socket, {
          roomCode: room.code,
          seat: 'black',
        });
        sendToSocket(room.players.black.socket, {
          type: 'room:joined',
          code: room.code,
          seat: 'black',
          sessionToken: room.players.black.sessionToken,
          room: buildRoomSnapshot(room),
        });
      }
      broadcastNotice(room, 'Rematch started — colors swapped!');
    } else {
      if (!alreadyReady) {
        broadcastNotice(room, `${seatObj.nickname} wants a rematch!`, ws);
      }
      broadcastRoom(room);
    }
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const anyConnected =
      Boolean(room.players.white?.connected) || Boolean(room.players.black?.connected);
    const age = now - room.lastActivityAt;
    if ((!anyConnected && age > DISCONNECTED_ROOM_TTL_MS) || age > ROOM_IDLE_TTL_MS) {
      rooms.delete(code);
    }
  }
}, 60_000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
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
    if (!pkg || !rawFingerprints) {
      res.setHeader('Content-Type', 'application/json');
      res.json([]);
      return;
    }
    const fingerprints = rawFingerprints
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    res.setHeader('Content-Type', 'application/json');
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
    res.json({ ok: true, activeRooms: rooms.size });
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
        reason: `Room ${cleanCode} was not found or has expired.`,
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
    });
  });

  app.get('/api/config', (_req, res) => {
    const candidates = [process.env.PUBLIC_SERVER_URL, process.env.APP_URL];
    let validAppUrl: string | null = null;
    for (const raw of candidates) {
      if (raw && raw !== 'MY_APP_URL' && /^https?:\/\//i.test(raw)) {
        validAppUrl = raw.replace(/\/+$/, '');
        break;
      }
    }
    res.json({ shareBaseUrl: validAppUrl });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });

  server.on('upgrade', (request, socket, head) => {
    const pathname = (request.url || '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    socketContexts.set(ws, { roomCode: null, seat: null });

    ws.on('message', (data) => {
      handleMessage(ws, data.toString());
    });

    ws.on('close', () => {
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
