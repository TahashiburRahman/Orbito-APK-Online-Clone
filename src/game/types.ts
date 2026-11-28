export type PlayerColor = 'white' | 'black';
export type CellValue = 'empty' | PlayerColor;
export type TurnStep = 'action' | 'orbit';
export type GameMode = 'pvp' | 'ai' | 'online';
export type AIDifficulty = 'easy' | 'medium' | 'hard';

export type LastActionEvent =
  | {
      type: 'place';
      cell: number;
      player: PlayerColor;
      seq: number;
    }
  | {
      type: 'move';
      from: number;
      to: number;
      pieceColor: PlayerColor;
      by: PlayerColor;
      seq: number;
    }
  | {
      type: 'orbit';
      by: PlayerColor;
      seq: number;
      rotatedFrom: CellValue[];
    };

export interface OrbitoState {
  board: CellValue[];
  currentPlayer: PlayerColor;
  turnStep: TurnStep;
  turnCount: number;
  supplies: {
    white: number;
    black: number;
  };
  selectedOpponentCell: number | null;
  fullBoardOrbitsRemaining: number | null;
  winner: PlayerColor | 'draw' | null;
  winningLines: number[][];
  lastAction: LastActionEvent | null;
  actionSeq: number;
}
