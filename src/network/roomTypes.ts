import type { OrbitoState, PlayerColor } from '../game/types.ts';

export interface PlayerSeatView {
  nickname: string;
  connected: boolean;
  rematchReady: boolean;
}

export interface RoomSnapshot {
  code: string;
  status: 'waiting' | 'playing' | 'finished';
  players: {
    white: PlayerSeatView | null;
    black: PlayerSeatView | null;
  };
  viewerCount?: number;
  maxGuests?: number;
  game: OrbitoState;
}

export type ClientToServerMessage =
  | { type: 'room:create'; nickname: string }
  | { type: 'room:join'; code: string; nickname: string; sessionToken?: string }
  | { type: 'matchmaking:join'; nickname: string }
  | { type: 'matchmaking:cancel' }
  | {
      type: 'room:action';
      code: string;
      action:
        | { type: 'place'; cell: number }
        | { type: 'move'; from: number; to: number };
    }
  | { type: 'room:orbit'; code: string }
  | { type: 'room:rematch'; code: string }
  | { type: 'room:leave'; code: string }
  | { type: 'ping' };

export type ServerToClientMessage =
  | {
      type: 'room:joined';
      code: string;
      seat: PlayerColor | null;
      role?: 'player' | 'spectator';
      sessionToken: string;
      room: RoomSnapshot;
    }
  | {
      type: 'matchmaking:waiting';
    }
  | {
      type: 'matchmaking:cancelled';
    }
  | {
      type: 'room:state';
      room: RoomSnapshot;
    }
  | {
      type: 'room:notice';
      message: string;
    }
  | {
      type: 'room:error';
      message: string;
    }
  | {
      type: 'pong';
    };

export interface RoomLookupResponse {
  exists: boolean;
  code: string;
  status?: 'waiting' | 'playing' | 'finished';
  hostNickname?: string | null;
  openSeats?: number;
  viewerCount?: number;
  maxGuests?: number;
  reason?: string;
}

