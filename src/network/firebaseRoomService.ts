import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  formatFirebaseError,
  handleFirestoreError,
  isPermissionDeniedError,
  OperationType,
} from '../firebase/firebaseClient.ts';
import {
  applyMoveOpponentMarble,
  applyOrbit,
  applyPlaceMarble,
  checkWinningLines,
  createInitialState,
} from '../game/rules.ts';
import type {
  CellValue,
  LastActionEvent,
  OrbitoState,
  PlayerColor,
  TurnStep,
} from '../game/types.ts';
import type { RoomLookupResponse, RoomSnapshot } from './roomTypes.ts';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MATCHMAKING_STALE_MS = 2 * 60 * 1000;
const MAX_GUESTS_PER_ROOM = 5;

export interface FirestorePlayerSeat {
  uid: string;
  nickname: string;
  connected: boolean;
  rematchReady: boolean;
}

export interface FirestoreGameDoc {
  board: CellValue[];
  currentPlayer: PlayerColor;
  turnStep: TurnStep;
  turnCount: number;
  supplies: {
    white: number;
    black: number;
  };
  fullBoardOrbitsRemaining: number | null;
  winner: PlayerColor | 'draw' | null;
  lastAction: LastActionEvent | null;
  actionSeq: number;
}

export interface FirestoreRoomDoc {
  code: string;
  status: 'waiting' | 'playing' | 'finished';
  hostUid: string;
  guestUid: string | null;
  white: FirestorePlayerSeat;
  black: FirestorePlayerSeat | null;
  guests?: string[];
  game: FirestoreGameDoc;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FirestoreMatchmakingDoc {
  uid: string;
  nickname: string;
  status: 'waiting' | 'matched';
  roomCode: string | null;
  opponentUid: string | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export class UserFacingRoomError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingRoomError';
  }
}

export function sanitizeFirestoreNickname(
  raw: string,
  fallback = 'Player'
): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

function generateRoomCodeCandidate(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

function orbitoStateToFirestoreGame(state: OrbitoState): FirestoreGameDoc {
  let cleanAction: LastActionEvent | null = null;
  if (state.lastAction) {
    if (state.lastAction.type === 'place') {
      cleanAction = {
        type: 'place',
        cell: state.lastAction.cell,
        player: state.lastAction.player,
        seq: state.lastAction.seq,
      };
    } else if (state.lastAction.type === 'move') {
      cleanAction = {
        type: 'move',
        from: state.lastAction.from,
        to: state.lastAction.to,
        pieceColor: state.lastAction.pieceColor,
        by: state.lastAction.by,
        seq: state.lastAction.seq,
      };
    } else if (state.lastAction.type === 'orbit') {
      cleanAction = {
        type: 'orbit',
        by: state.lastAction.by,
        seq: state.lastAction.seq,
        rotatedFrom: [...state.lastAction.rotatedFrom],
      };
    }
  }

  return {
    board: [...state.board],
    currentPlayer: state.currentPlayer,
    turnStep: state.turnStep,
    turnCount: state.turnCount,
    supplies: {
      white: state.supplies.white,
      black: state.supplies.black,
    },
    fullBoardOrbitsRemaining: state.fullBoardOrbitsRemaining ?? null,
    winner: state.winner ?? null,
    lastAction: cleanAction,
    actionSeq: state.actionSeq,
  };
}

export function firestoreGameToOrbitoState(game: FirestoreGameDoc): OrbitoState {
  const { lines } = game.winner ? checkWinningLines(game.board) : { lines: [] };
  return {
    board: [...game.board],
    currentPlayer: game.currentPlayer,
    turnStep: game.turnStep,
    turnCount: game.turnCount,
    supplies: {
      white: game.supplies.white,
      black: game.supplies.black,
    },
    selectedOpponentCell: null,
    fullBoardOrbitsRemaining: game.fullBoardOrbitsRemaining ?? null,
    winner: game.winner ?? null,
    winningLines: lines,
    lastAction: game.lastAction ?? null,
    actionSeq: game.actionSeq,
  };
}

export function firestoreRoomToSnapshot(data: FirestoreRoomDoc): RoomSnapshot {
  return {
    code: data.code,
    status: data.status,
    players: {
      white: data.white
        ? {
            nickname: data.white.nickname,
            connected: data.white.connected,
            rematchReady: data.white.rematchReady,
          }
        : null,
      black: data.black
        ? {
            nickname: data.black.nickname,
            connected: data.black.connected,
            rematchReady: data.black.rematchReady,
          }
        : null,
    },
    viewerCount: Array.isArray(data.guests) ? data.guests.length : 0,
    maxGuests: MAX_GUESTS_PER_ROOM,
    game: firestoreGameToOrbitoState(data.game),
  };
}

function requireSignedInUid(): { uid: string } {
  if (!db || !auth) {
    throw new UserFacingRoomError('Firebase Mini Server is not configured.');
  }
  const user = auth.currentUser;
  if (!user) {
    throw new UserFacingRoomError(
      'Please sign in with Google first to play on the Firebase Mini Server.'
    );
  }
  if (!user.isAnonymous && !user.emailVerified) {
    throw new UserFacingRoomError(
      'Your Google account email must be verified to join Firebase rooms.'
    );
  }
  return { uid: user.uid };
}

export async function firebaseLookupRoom(
  rawCode: string
): Promise<RoomLookupResponse> {
  const cleanCode = rawCode.trim().toUpperCase();
  if (!db || !auth) {
    return {
      exists: false,
      code: cleanCode,
      reason: 'Firebase Mini Server is not configured.',
    };
  }
  const user = auth.currentUser;
  if (!user) {
    return {
      exists: false,
      code: cleanCode,
      reason: `Sign in with Google below to join Room ${cleanCode}.`,
    };
  }

  const roomPath = `rooms/${cleanCode}`;
  try {
    const snap = await getDoc(doc(db, 'rooms', cleanCode));
    if (!snap.exists()) {
      return {
        exists: false,
        code: cleanCode,
        reason: `Room ${cleanCode} was not found or has expired.`,
      };
    }
    const data = snap.data() as FirestoreRoomDoc;
    const isParticipant =
      data.white.uid === user.uid || data.black?.uid === user.uid;
    const openSeats = data.black === null ? 1 : 0;
    const viewerCount = Array.isArray(data.guests) ? data.guests.length : 0;

    if (!isParticipant && openSeats === 0) {
      return {
        exists: true,
        code: cleanCode,
        status: data.status,
        hostNickname: data.white.nickname,
        openSeats: 0,
        viewerCount,
        maxGuests: MAX_GUESTS_PER_ROOM,
      };
    }

    return {
      exists: true,
      code: cleanCode,
      status: data.status,
      hostNickname: data.white.nickname,
      openSeats,
      viewerCount,
      maxGuests: MAX_GUESTS_PER_ROOM,
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      try {
        handleFirestoreError(err, OperationType.GET, roomPath);
      } catch {
        return {
          exists: false,
          code: cleanCode,
          reason: `Room ${cleanCode} is full or restricted.`,
        };
      }
    }
    return {
      exists: false,
      code: cleanCode,
      reason: formatFirebaseError(err, `Could not check room ${cleanCode}.`),
    };
  }
}

export async function firebaseCreateRoom(rawNickname: string): Promise<{
  code: string;
  seat: PlayerColor;
  room: RoomSnapshot;
}> {
  const { uid } = requireSignedInUid();
  if (!db) throw new UserFacingRoomError('Firestore not ready.');
  const nickname = sanitizeFirestoreNickname(rawNickname, 'Player 1');

  for (let attempt = 0; attempt < 6; attempt++) {
    const code = generateRoomCodeCandidate();
    const roomPath = `rooms/${code}`;
    const roomRef = doc(db, 'rooms', code);

    try {
      const created = await runTransaction(db, async (tx) => {
        const existing = await tx.get(roomRef);
        if (existing.exists()) {
          throw new Error('CODE_COLLISION');
        }
        const initialGame = orbitoStateToFirestoreGame(createInitialState());
        const payload: Omit<FirestoreRoomDoc, 'createdAt' | 'updatedAt'> & {
          createdAt: ReturnType<typeof serverTimestamp>;
          updatedAt: ReturnType<typeof serverTimestamp>;
        } = {
          code,
          status: 'waiting',
          hostUid: uid,
          guestUid: null,
          white: {
            uid,
            nickname,
            connected: true,
            rematchReady: false,
          },
          black: null,
          guests: [],
          game: initialGame,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(roomRef, payload);
        return firestoreRoomToSnapshot(payload as unknown as FirestoreRoomDoc);
      });

      return { code, seat: 'white', room: created };
    } catch (err) {
      if (err instanceof Error && err.message === 'CODE_COLLISION') {
        continue;
      }
      if (isPermissionDeniedError(err)) {
        handleFirestoreError(err, OperationType.CREATE, roomPath);
      }
      throw new UserFacingRoomError(
        formatFirebaseError(err, 'Failed to create Firebase room.')
      );
    }
  }

  throw new UserFacingRoomError(
    'Could not allocate a unique room code. Please try again.'
  );
}

export async function firebaseJoinRoom(
  rawCode: string,
  rawNickname: string
): Promise<{
  code: string;
  seat: PlayerColor | null;
  room: RoomSnapshot;
}> {
  const { uid } = requireSignedInUid();
  if (!db) throw new UserFacingRoomError('Firestore not ready.');
  const cleanCode = rawCode.trim().toUpperCase();
  const nickname = sanitizeFirestoreNickname(rawNickname, 'Player 2');
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new UserFacingRoomError(
          `Room ${cleanCode} was not found or has expired.`
        );
      }

      const data = snap.data() as FirestoreRoomDoc;
      if (data.white.uid === uid) {
        if (data.status !== 'waiting' && !data.white.connected) {
          const updatedWhite: FirestorePlayerSeat = {
            ...data.white,
            connected: true,
          };
          tx.update(roomRef, {
            white: updatedWhite,
            updatedAt: serverTimestamp(),
          });
          return {
            code: cleanCode,
            seat: 'white' as const,
            room: firestoreRoomToSnapshot({ ...data, white: updatedWhite }),
          };
        }
        return {
          code: cleanCode,
          seat: 'white' as const,
          room: firestoreRoomToSnapshot(data),
        };
      }

      if (data.black && data.black.uid === uid) {
        if (data.status !== 'waiting' && !data.black.connected) {
          const updatedBlack: FirestorePlayerSeat = {
            ...data.black,
            connected: true,
          };
          tx.update(roomRef, {
            black: updatedBlack,
            updatedAt: serverTimestamp(),
          });
          return {
            code: cleanCode,
            seat: 'black' as const,
            room: firestoreRoomToSnapshot({ ...data, black: updatedBlack }),
          };
        }
        return {
          code: cleanCode,
          seat: 'black' as const,
          room: firestoreRoomToSnapshot(data),
        };
      }

      if (data.status !== 'waiting' || data.black !== null || data.guestUid !== null) {
        const currentGuests = Array.isArray(data.guests) ? data.guests : [];
        if (currentGuests.includes(uid)) {
          return {
            code: cleanCode,
            seat: null,
            room: firestoreRoomToSnapshot(data),
          };
        }
        if (currentGuests.length >= MAX_GUESTS_PER_ROOM) {
          throw new UserFacingRoomError(
            `Room ${cleanCode} is full (2/2 players and ${MAX_GUESTS_PER_ROOM}/${MAX_GUESTS_PER_ROOM} guests).`
          );
        }
        const nextGuests = [...currentGuests, uid];
        tx.update(roomRef, {
          guests: nextGuests,
          updatedAt: serverTimestamp(),
        });
        return {
          code: cleanCode,
          seat: null,
          room: firestoreRoomToSnapshot({ ...data, guests: nextGuests }),
        };
      }

      const nextBlack: FirestorePlayerSeat = {
        uid,
        nickname,
        connected: true,
        rematchReady: false,
      };
      tx.update(roomRef, {
        status: 'playing',
        guestUid: uid,
        black: nextBlack,
        updatedAt: serverTimestamp(),
      });

      return {
        code: cleanCode,
        seat: 'black' as const,
        room: firestoreRoomToSnapshot({
          ...data,
          status: 'playing',
          guestUid: uid,
          black: nextBlack,
        }),
      };
    });
  } catch (err) {
    if (err instanceof UserFacingRoomError) throw err;
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }
    throw new UserFacingRoomError(
      formatFirebaseError(err, `Failed to join room ${cleanCode}.`)
    );
  }
}

export async function firebaseJoinOrQueueMatchmaking(
  rawNickname: string
): Promise<
  | { matched: true; code: string; seat: PlayerColor; room: RoomSnapshot }
  | { matched: false; uid: string }
> {
  const { uid } = requireSignedInUid();
  if (!db) throw new UserFacingRoomError('Firestore not ready.');
  const nickname = sanitizeFirestoreNickname(rawNickname, 'Player 1');
  const queueCol = collection(db, 'matchmaking');

  let candidates: FirestoreMatchmakingDoc[] = [];
  try {
    const snap = await getDocs(
      query(queueCol, where('status', '==', 'waiting'), limit(10))
    );
    const now = Date.now();
    candidates = snap.docs
      .map((d) => d.data() as FirestoreMatchmakingDoc)
      .filter((ticket) => {
        if (ticket.uid === uid) return false;
        const tsMs = ticket.updatedAt?.toMillis?.();
        if (typeof tsMs === 'number' && now - tsMs > MATCHMAKING_STALE_MS) {
          return false;
        }
        return true;
      });
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.LIST, 'matchmaking');
    }
    throw new UserFacingRoomError(
      formatFirebaseError(err, 'Failed to search matchmaking queue.')
    );
  }

  for (const candidate of candidates) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = generateRoomCodeCandidate();
      const candidateRef = doc(db, 'matchmaking', candidate.uid);
      const myTicketRef = doc(db, 'matchmaking', uid);
      const roomRef = doc(db, 'rooms', code);

      try {
        const roomSnap = await runTransaction(db, async (tx) => {
          const [candSnap, mySnap, existingRoom] = await Promise.all([
            tx.get(candidateRef),
            tx.get(myTicketRef),
            tx.get(roomRef),
          ]);

          if (existingRoom.exists()) {
            throw new Error('CODE_COLLISION');
          }
          if (!candSnap.exists()) {
            throw new Error('CANDIDATE_GONE');
          }
          const candData = candSnap.data() as FirestoreMatchmakingDoc;
          if (candData.status !== 'waiting') {
            throw new Error('CANDIDATE_GONE');
          }

          const initialGame = orbitoStateToFirestoreGame(createInitialState());
          const whiteSeat: FirestorePlayerSeat = {
            uid: candData.uid,
            nickname: sanitizeFirestoreNickname(candData.nickname, 'Player 1'),
            connected: true,
            rematchReady: false,
          };
          const blackSeat: FirestorePlayerSeat = {
            uid,
            nickname,
            connected: true,
            rematchReady: false,
          };

          const roomPayload = {
            code,
            status: 'playing' as const,
            hostUid: candData.uid,
            guestUid: uid,
            white: whiteSeat,
            black: blackSeat,
            guests: [],
            game: initialGame,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          tx.set(roomRef, roomPayload);

          tx.update(candidateRef, {
            status: 'matched',
            roomCode: code,
            opponentUid: uid,
            updatedAt: serverTimestamp(),
          });

          if (mySnap.exists()) {
            tx.update(myTicketRef, {
              nickname,
              status: 'matched',
              roomCode: code,
              opponentUid: candData.uid,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(myTicketRef, {
              uid,
              nickname,
              status: 'matched',
              roomCode: code,
              opponentUid: candData.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          return firestoreRoomToSnapshot(
            roomPayload as unknown as FirestoreRoomDoc
          );
        });

        return { matched: true, code, seat: 'black', room: roomSnap };
      } catch (err) {
        if (err instanceof Error && err.message === 'CODE_COLLISION') {
          continue;
        }
        if (err instanceof Error && err.message === 'CANDIDATE_GONE') {
          break;
        }
        if (isPermissionDeniedError(err)) {
          handleFirestoreError(err, OperationType.WRITE, `matchmaking/${candidate.uid}`);
        }
        // Race contention: try next candidate
        break;
      }
    }
  }

  // No active waiting opponent found: register our own waiting ticket
  const myTicketPath = `matchmaking/${uid}`;
  const myTicketRef = doc(db, 'matchmaking', uid);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(myTicketRef);
      if (snap.exists()) {
        tx.update(myTicketRef, {
          nickname,
          status: 'waiting',
          roomCode: null,
          opponentUid: null,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(myTicketRef, {
          uid,
          nickname,
          status: 'waiting',
          roomCode: null,
          opponentUid: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    return { matched: false, uid };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.WRITE, myTicketPath);
    }
    throw new UserFacingRoomError(
      formatFirebaseError(err, 'Could not join matchmaking queue.')
    );
  }
}

export async function firebaseCancelMatchmaking(): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const uid = auth.currentUser.uid;
  const path = `matchmaking/${uid}`;
  try {
    await deleteDoc(doc(db, 'matchmaking', uid));
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }
}

export function subscribeFirebaseMatchmaking(
  uid: string,
  onMatched: (roomCode: string) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  if (!db) return () => {};
  const ticketPath = `matchmaking/${uid}`;
  return onSnapshot(
    doc(db, 'matchmaking', uid),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as FirestoreMatchmakingDoc;
      if (data.status === 'matched' && data.roomCode) {
        onMatched(data.roomCode);
      }
    },
    (err) => {
      onError(err);
      if (isPermissionDeniedError(err)) {
        handleFirestoreError(err, OperationType.GET, ticketPath);
      }
    }
  );
}

export function subscribeFirebaseRoom(
  code: string,
  uid: string,
  onRoomUpdate: (room: RoomSnapshot | null, mySeat: PlayerColor | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  if (!db) return () => {};
  const cleanCode = code.trim().toUpperCase();
  const roomPath = `rooms/${cleanCode}`;
  return onSnapshot(
    doc(db, 'rooms', cleanCode),
    (snap) => {
      if (!snap.exists()) {
        onRoomUpdate(null, null);
        return;
      }
      const data = snap.data() as FirestoreRoomDoc;
      const seat: PlayerColor | null =
        data.white.uid === uid
          ? 'white'
          : data.black?.uid === uid
            ? 'black'
            : null;
      onRoomUpdate(firestoreRoomToSnapshot(data), seat);
    },
    (err) => {
      onError(err);
      if (isPermissionDeniedError(err)) {
        handleFirestoreError(err, OperationType.GET, roomPath);
      }
    }
  );
}

export async function firebaseSendAction(
  code: string,
  action:
    | { type: 'place'; cell: number }
    | { type: 'move'; from: number; to: number }
): Promise<void> {
  const { uid } = requireSignedInUid();
  if (!db) throw new UserFacingRoomError('Firestore not ready.');
  const cleanCode = code.trim().toUpperCase();
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new UserFacingRoomError('Room no longer exists.');
      }
      const data = snap.data() as FirestoreRoomDoc;
      if (data.status !== 'playing' || !data.black) {
        throw new UserFacingRoomError('Waiting for opponent before playing.');
      }

      const orbitoState = firestoreGameToOrbitoState(data.game);
      const seat: PlayerColor | null =
        data.white.uid === uid
          ? 'white'
          : data.black.uid === uid
            ? 'black'
            : null;
      if (!seat || orbitoState.currentPlayer !== seat) {
        throw new UserFacingRoomError('Not your turn.');
      }

      const nextGame =
        action.type === 'place'
          ? applyPlaceMarble(orbitoState, action.cell)
          : applyMoveOpponentMarble(orbitoState, action.from, action.to);

      if (!nextGame) {
        throw new UserFacingRoomError('Invalid move for the current board state.');
      }

      tx.update(roomRef, {
        game: orbitoStateToFirestoreGame(nextGame),
        status: nextGame.winner ? 'finished' : 'playing',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof UserFacingRoomError) throw err;
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }
    throw new UserFacingRoomError(
      formatFirebaseError(err, 'Failed to sync move to Firebase.')
    );
  }
}

export async function firebaseSendOrbit(code: string): Promise<void> {
  const { uid } = requireSignedInUid();
  if (!db) throw new UserFacingRoomError('Firestore not ready.');
  const cleanCode = code.trim().toUpperCase();
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new UserFacingRoomError('Room no longer exists.');
      }
      const data = snap.data() as FirestoreRoomDoc;
      if (data.status !== 'playing' || !data.black) {
        throw new UserFacingRoomError('Room is not in an active match.');
      }

      const orbitoState = firestoreGameToOrbitoState(data.game);
      const seat: PlayerColor | null =
        data.white.uid === uid
          ? 'white'
          : data.black.uid === uid
            ? 'black'
            : null;
      if (!seat || orbitoState.currentPlayer !== seat) {
        throw new UserFacingRoomError('Only the active player can press Orbit.');
      }

      const nextGame = applyOrbit(orbitoState);
      if (!nextGame) {
        throw new UserFacingRoomError('Cannot orbit right now.');
      }

      tx.update(roomRef, {
        game: orbitoStateToFirestoreGame(nextGame),
        status: nextGame.winner ? 'finished' : 'playing',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof UserFacingRoomError) throw err;
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }
    throw new UserFacingRoomError(
      formatFirebaseError(err, 'Failed to sync Orbit to Firebase.')
    );
  }
}

export async function firebaseRequestRematch(code: string): Promise<void> {
  const { uid } = requireSignedInUid();
  if (!db) throw new UserFacingRoomError('Firestore not ready.');
  const cleanCode = code.trim().toUpperCase();
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new UserFacingRoomError('Room no longer exists.');
      }
      const data = snap.data() as FirestoreRoomDoc;
      if (data.status !== 'finished' || !data.black) {
        return;
      }

      const isWhite = data.white.uid === uid;
      const isBlack = data.black.uid === uid;
      if (!isWhite && !isBlack) {
        throw new UserFacingRoomError('You are not a participant in this room.');
      }

      const oppReady = isWhite ? data.black.rematchReady : data.white.rematchReady;
      const myReady = isWhite ? data.white.rematchReady : data.black.rematchReady;

      if (!oppReady) {
        if (myReady) return;
        if (isWhite) {
          tx.update(roomRef, {
            white: { ...data.white, rematchReady: true, connected: true },
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(roomRef, {
            black: { ...data.black, rematchReady: true, connected: true },
            updatedAt: serverTimestamp(),
          });
        }
        return;
      }

      // Both players ready -> swap White / Black seats and start fresh round
      const nextWhite: FirestorePlayerSeat = {
        uid: data.black.uid,
        nickname: data.black.nickname,
        connected: data.black.connected,
        rematchReady: false,
      };
      const nextBlack: FirestorePlayerSeat = {
        uid: data.white.uid,
        nickname: data.white.nickname,
        connected: data.white.connected,
        rematchReady: false,
      };

      tx.update(roomRef, {
        status: 'playing',
        white: nextWhite,
        black: nextBlack,
        game: orbitoStateToFirestoreGame(createInitialState()),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof UserFacingRoomError) throw err;
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }
    throw new UserFacingRoomError(
      formatFirebaseError(err, 'Failed to request rematch.')
    );
  }
}

export async function firebaseLeaveRoom(code: string): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const uid = auth.currentUser.uid;
  const cleanCode = code.trim().toUpperCase();
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as FirestoreRoomDoc;
    if (data.status === 'waiting' && data.hostUid === uid) {
      await deleteDoc(roomRef);
      return;
    }
    if (data.status === 'playing' || data.status === 'finished') {
      if (data.white.uid === uid && data.white.connected) {
        await updateDoc(roomRef, {
          white: { ...data.white, connected: false },
          updatedAt: serverTimestamp(),
        });
      } else if (data.black && data.black.uid === uid && data.black.connected) {
        await updateDoc(roomRef, {
          black: { ...data.black, connected: false },
          updatedAt: serverTimestamp(),
        });
      } else if (Array.isArray(data.guests) && data.guests.includes(uid)) {
        await updateDoc(roomRef, {
          guests: data.guests.filter((id) => id !== uid),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }
  }
}
