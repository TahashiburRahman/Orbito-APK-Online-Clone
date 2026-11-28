import type { CellValue, OrbitoState, PlayerColor } from './types.ts';

// Counterclockwise concentric square orbit rings matching the original FlexiQ Orbito board:
// Outer (12): 0 -> 4 -> 8 -> 12 -> 13 -> 14 -> 15 -> 11 -> 7 -> 3 -> 2 -> 1 -> 0
// Inner (4):  5 -> 9 -> 10 -> 6 -> 5
export const OUTER_RING = [0, 4, 8, 12, 13, 14, 15, 11, 7, 3, 2, 1] as const;
export const INNER_RING = [5, 9, 10, 6] as const;
export const INNER_CELLS = INNER_RING;

export const WIN_LINES: readonly number[][] = [
  // Rows
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [8, 9, 10, 11],
  [12, 13, 14, 15],
  // Cols
  [0, 4, 8, 12],
  [1, 5, 9, 13],
  [2, 6, 10, 14],
  [3, 7, 11, 15],
  // Diagonals
  [0, 5, 10, 15],
  [3, 6, 9, 12],
];

export function opponentOf(player: PlayerColor): PlayerColor {
  return player === 'white' ? 'black' : 'white';
}

export function createInitialState(): OrbitoState {
  return {
    board: Array<CellValue>(16).fill('empty'),
    currentPlayer: 'white',
    turnStep: 'action',
    turnCount: 1,
    supplies: {
      white: 8,
      black: 8,
    },
    selectedOpponentCell: null,
    fullBoardOrbitsRemaining: null,
    winner: null,
    winningLines: [],
    lastAction: null,
    actionSeq: 0,
  };
}

export function getOrthogonalNeighbors(cell: number): number[] {
  if (cell < 0 || cell > 15) return [];
  const row = Math.floor(cell / 4);
  const col = cell % 4;
  const neighbors: number[] = [];
  if (row > 0) neighbors.push(cell - 4);
  if (row < 3) neighbors.push(cell + 4);
  if (col > 0) neighbors.push(cell - 1);
  if (col < 3) neighbors.push(cell + 1);
  return neighbors;
}

export function getValidEmptyCells(state: OrbitoState): number[] {
  if (state.winner !== null || state.turnStep !== 'action') return [];
  if (state.supplies[state.currentPlayer] <= 0) return [];
  const cells: number[] = [];
  for (let i = 0; i < 16; i++) {
    if (state.board[i] === 'empty') cells.push(i);
  }
  return cells;
}

export function getAdjacentEmptyCells(board: readonly CellValue[], cell: number): number[] {
  return getOrthogonalNeighbors(cell).filter((n) => board[n] === 'empty');
}

export function canSelectOpponentMarble(state: OrbitoState, cell: number): boolean {
  if (state.winner !== null || state.turnStep !== 'action') return false;
  if (state.turnCount <= 1) return false; // First turn: Option A only
  if (cell < 0 || cell > 15) return false;
  const opp = opponentOf(state.currentPlayer);
  if (state.board[cell] !== opp) return false;
  return getAdjacentEmptyCells(state.board, cell).length > 0;
}

export function getValidOpponentMoves(
  state: OrbitoState
): { from: number; targets: number[] }[] {
  if (state.winner !== null || state.turnStep !== 'action' || state.turnCount <= 1) {
    return [];
  }
  const opp = opponentOf(state.currentPlayer);
  const moves: { from: number; targets: number[] }[] = [];
  for (let i = 0; i < 16; i++) {
    if (state.board[i] === opp) {
      const targets = getAdjacentEmptyCells(state.board, i);
      if (targets.length > 0) {
        moves.push({ from: i, targets });
      }
    }
  }
  return moves;
}

export function rotateCounterClockwise(board: readonly CellValue[]): CellValue[] {
  const next = [...board];
  for (let i = 0; i < OUTER_RING.length; i++) {
    const prevCell = OUTER_RING[i];
    const nextCell = OUTER_RING[(i + 1) % OUTER_RING.length];
    next[nextCell] = board[prevCell];
  }
  for (let i = 0; i < INNER_RING.length; i++) {
    const prevCell = INNER_RING[i];
    const nextCell = INNER_RING[(i + 1) % INNER_RING.length];
    next[nextCell] = board[prevCell];
  }
  return next;
}

export function checkWinningLines(board: readonly CellValue[]): {
  winner: PlayerColor | 'draw' | null;
  lines: number[][];
} {
  let whiteWins = false;
  let blackWins = false;
  const lines: number[][] = [];

  for (const line of WIN_LINES) {
    const first = board[line[0]];
    if (first === 'empty') continue;
    if (
      board[line[1]] === first &&
      board[line[2]] === first &&
      board[line[3]] === first
    ) {
      lines.push([...line]);
      if (first === 'white') whiteWins = true;
      else blackWins = true;
    }
  }

  if (whiteWins && blackWins) {
    return { winner: 'draw', lines };
  }
  if (whiteWins) {
    return { winner: 'white', lines };
  }
  if (blackWins) {
    return { winner: 'black', lines };
  }
  return { winner: null, lines: [] };
}

export function applyPlaceMarble(state: OrbitoState, cell: number): OrbitoState | null {
  if (state.winner !== null || state.turnStep !== 'action') return null;
  if (cell < 0 || cell > 15 || !Number.isInteger(cell)) return null;
  if (state.board[cell] !== 'empty') return null;
  if (state.supplies[state.currentPlayer] <= 0) return null;

  const nextBoard = [...state.board];
  nextBoard[cell] = state.currentPlayer;

  const seq = state.actionSeq + 1;
  return {
    ...state,
    board: nextBoard,
    turnStep: 'orbit',
    supplies: {
      ...state.supplies,
      [state.currentPlayer]: state.supplies[state.currentPlayer] - 1,
    },
    selectedOpponentCell: null,
    actionSeq: seq,
    lastAction: {
      type: 'place',
      cell,
      player: state.currentPlayer,
      seq,
    },
  };
}

export function applyMoveOpponentMarble(
  state: OrbitoState,
  from: number,
  to: number
): OrbitoState | null {
  if (state.winner !== null || state.turnStep !== 'action') return null;
  if (state.turnCount <= 1) return null;
  if (from < 0 || from > 15 || to < 0 || to > 15) return null;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return null;

  const opp = opponentOf(state.currentPlayer);
  if (state.board[from] !== opp || state.board[to] !== 'empty') return null;

  const neighbors = getOrthogonalNeighbors(from);
  if (!neighbors.includes(to)) return null;

  const nextBoard = [...state.board];
  nextBoard[from] = 'empty';
  nextBoard[to] = opp;

  const seq = state.actionSeq + 1;
  return {
    ...state,
    board: nextBoard,
    turnStep: 'orbit',
    selectedOpponentCell: null,
    actionSeq: seq,
    lastAction: {
      type: 'move',
      from,
      to,
      pieceColor: opp,
      by: state.currentPlayer,
      seq,
    },
  };
}

export function applyOrbit(state: OrbitoState): OrbitoState | null {
  if (state.winner !== null || state.turnStep !== 'orbit') return null;

  const rotatedFrom = [...state.board];
  const rotatedBoard = rotateCounterClockwise(state.board);
  const { winner, lines } = checkWinningLines(rotatedBoard);
  const seq = state.actionSeq + 1;

  if (winner !== null) {
    return {
      ...state,
      board: rotatedBoard,
      selectedOpponentCell: null,
      winner,
      winningLines: lines,
      actionSeq: seq,
      lastAction: {
        type: 'orbit',
        by: state.currentPlayer,
        seq,
        rotatedFrom,
      },
    };
  }

  const isBoardFull = rotatedBoard.every((cell) => cell !== 'empty');
  let nextTiebreaker = state.fullBoardOrbitsRemaining;

  if (isBoardFull) {
    if (nextTiebreaker === null) {
      // Board just became full with no winner: each player presses orbit 5 times (10 total)
      nextTiebreaker = 10;
    } else {
      nextTiebreaker = nextTiebreaker - 1;
    }

    if (nextTiebreaker <= 0) {
      return {
        ...state,
        board: rotatedBoard,
        selectedOpponentCell: null,
        fullBoardOrbitsRemaining: 0,
        winner: 'draw',
        winningLines: [],
        actionSeq: seq,
        lastAction: {
          type: 'orbit',
          by: state.currentPlayer,
          seq,
          rotatedFrom,
        },
      };
    }
  } else {
    nextTiebreaker = null;
  }

  const nextPlayer = opponentOf(state.currentPlayer);
  const nextTurnCount = state.turnCount + 1;

  // Next player skips directly to 'orbit' if board is full OR if they have no marbles and no legal opponent move
  const nextStatePreview: OrbitoState = {
    ...state,
    board: rotatedBoard,
    currentPlayer: nextPlayer,
    turnStep: 'action',
    turnCount: nextTurnCount,
    selectedOpponentCell: null,
    fullBoardOrbitsRemaining: nextTiebreaker,
    winner: null,
    winningLines: [],
    actionSeq: seq,
    lastAction: {
      type: 'orbit',
      by: state.currentPlayer,
      seq,
      rotatedFrom,
    },
  };

  const hasValidPlace = nextStatePreview.supplies[nextPlayer] > 0 && !isBoardFull;
  const hasValidOppMove =
    nextTurnCount > 1 && getValidOpponentMoves(nextStatePreview).length > 0;

  if (isBoardFull || (!hasValidPlace && !hasValidOppMove)) {
    nextStatePreview.turnStep = 'orbit';
  }

  return nextStatePreview;
}
