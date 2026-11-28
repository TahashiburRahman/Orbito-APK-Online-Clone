import {
  applyMoveOpponentMarble,
  applyOrbit,
  applyPlaceMarble,
  getValidEmptyCells,
  getValidOpponentMoves,
  INNER_CELLS,
  opponentOf,
  WIN_LINES,
} from './rules.ts';
import type { AIDifficulty, CellValue, OrbitoState, PlayerColor } from './types.ts';

export type AIAction =
  | { type: 'place'; cell: number }
  | { type: 'move'; from: number; to: number };

const CENTER_WEIGHT = [
  1, 2, 2, 1,
  2, 5, 5, 2,
  2, 5, 5, 2,
  1, 2, 2, 1,
];

function getAllCandidateActions(state: OrbitoState): { action: AIAction; afterOrbit: OrbitoState }[] {
  const results: { action: AIAction; afterOrbit: OrbitoState }[] = [];

  for (const cell of getValidEmptyCells(state)) {
    const placed = applyPlaceMarble(state, cell);
    if (!placed) continue;
    const orbited = applyOrbit(placed);
    if (orbited) {
      results.push({ action: { type: 'place', cell }, afterOrbit: orbited });
    }
  }

  for (const group of getValidOpponentMoves(state)) {
    for (const to of group.targets) {
      const moved = applyMoveOpponentMarble(state, group.from, to);
      if (!moved) continue;
      const orbited = applyOrbit(moved);
      if (orbited) {
        results.push({ action: { type: 'move', from: group.from, to }, afterOrbit: orbited });
      }
    }
  }

  return results;
}

function evaluateBoard(board: readonly CellValue[], aiColor: PlayerColor): number {
  const humanColor = opponentOf(aiColor);
  let score = 0;

  for (const line of WIN_LINES) {
    let aiCount = 0;
    let humanCount = 0;
    for (const idx of line) {
      if (board[idx] === aiColor) aiCount++;
      else if (board[idx] === humanColor) humanCount++;
    }

    if (aiCount > 0 && humanCount === 0) {
      if (aiCount === 4) score += 10000;
      else if (aiCount === 3) score += 160;
      else if (aiCount === 2) score += 28;
      else score += 5;
    } else if (humanCount > 0 && aiCount === 0) {
      if (humanCount === 4) score -= 10000;
      else if (humanCount === 3) score -= 190;
      else if (humanCount === 2) score -= 32;
      else score -= 6;
    }
  }

  // Subtle preference for central inner 2x2 orbit cells and center-adjacent cells
  for (let i = 0; i < 16; i++) {
    if (board[i] === aiColor) score += CENTER_WEIGHT[i] * 1.5;
    else if (board[i] === humanColor) score -= CENTER_WEIGHT[i] * 1.5;
  }
  for (const inner of INNER_CELLS) {
    if (board[inner] === aiColor) score += 6;
    else if (board[inner] === humanColor) score -= 6;
  }

  return score;
}

function opponentHasImmediateWin(state: OrbitoState, humanColor: PlayerColor): boolean {
  if (state.winner === humanColor) return true;
  if (state.winner !== null) return false;
  if (state.turnStep === 'orbit') {
    const orbited = applyOrbit(state);
    return orbited?.winner === humanColor;
  }
  const oppMoves = getAllCandidateActions(state);
  return oppMoves.some((m) => m.afterOrbit.winner === humanColor);
}

function chooseMediumMove(state: OrbitoState, aiColor: PlayerColor): AIAction {
  const candidates = getAllCandidateActions(state);
  if (candidates.length === 0) {
    return { type: 'place', cell: 0 };
  }
  const humanColor = opponentOf(aiColor);

  // 1. Take immediate win this turn (after orbit)
  const winning = candidates.filter((c) => c.afterOrbit.winner === aiColor);
  if (winning.length > 0) {
    return winning[Math.floor(Math.random() * winning.length)].action;
  }

  // Filter out suicidal moves that hand the human an immediate win next turn
  const safeMoves = candidates.filter(
    (c) =>
      c.afterOrbit.winner !== humanColor &&
      !opponentHasImmediateWin(c.afterOrbit, humanColor)
  );
  const pool = safeMoves.length > 0 ? safeMoves : candidates;

  // 2. Check if human currently has an immediate win threat we must block
  const neutralNextState: OrbitoState = {
    ...state,
    currentPlayer: humanColor,
  };
  const humanHasThreatNow = opponentHasImmediateWin(neutralNextState, humanColor);

  // 3. Score remaining candidates (preferring 3-in-a-row setups, center-adjacent control, and blocking)
  let bestScore = -Infinity;
  let bestActions: AIAction[] = [];

  for (const c of pool) {
    let s = evaluateBoard(c.afterOrbit.board, aiColor);
    if (c.afterOrbit.winner === 'draw') s -= 15;
    // Slight bonus for placing vs moving when scores tie so game progresses cleanly
    if (c.action.type === 'place') s += 4;
    if (humanHasThreatNow && safeMoves.length > 0) {
      s += 50;
    }

    if (s > bestScore + 0.01) {
      bestScore = s;
      bestActions = [c.action];
    } else if (Math.abs(s - bestScore) <= 0.01) {
      bestActions.push(c.action);
    }
  }

  return bestActions[Math.floor(Math.random() * bestActions.length)];
}

function chooseEasyMove(state: OrbitoState, aiColor: PlayerColor): AIAction {
  const candidates = getAllCandidateActions(state);
  if (candidates.length === 0) {
    return { type: 'place', cell: 0 };
  }

  // 65% chance to spot an immediate win
  const winning = candidates.filter((c) => c.afterOrbit.winner === aiColor);
  if (winning.length > 0 && Math.random() < 0.65) {
    return winning[0].action;
  }

  // Prefer placements with soft noise
  const scored = candidates
    .map((c) => ({
      action: c.action,
      score:
        evaluateBoard(c.afterOrbit.board, aiColor) * 0.25 +
        (c.action.type === 'place' ? 12 : 0) +
        (Math.random() * 40 - 20),
    }))
    .sort((a, b) => b.score - a.score);

  const topCount = Math.min(3, scored.length);
  return scored[Math.floor(Math.random() * topCount)].action;
}

function chooseHardMove(state: OrbitoState, aiColor: PlayerColor): AIAction {
  const candidates = getAllCandidateActions(state);
  if (candidates.length === 0) {
    return { type: 'place', cell: 0 };
  }
  const humanColor = opponentOf(aiColor);

  // Instant win check
  const immediateWin = candidates.find((c) => c.afterOrbit.winner === aiColor);
  if (immediateWin) return immediateWin.action;

  // Order candidates by static heuristic for fast pruning, keep top 14 branches if many
  const ordered = candidates
    .map((c) => ({
      ...c,
      staticScore:
        evaluateBoard(c.afterOrbit.board, aiColor) +
        (c.action.type === 'place' ? 3 : 0),
    }))
    .sort((a, b) => b.staticScore - a.staticScore)
    .slice(0, 14);

  let bestScore = -Infinity;
  let bestAction = ordered[0].action;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const branch of ordered) {
    const nextState = branch.afterOrbit;
    let branchVal: number;

    if (nextState.winner === aiColor) {
      branchVal = 20000;
    } else if (nextState.winner === humanColor) {
      branchVal = -20000;
    } else if (nextState.winner === 'draw') {
      branchVal = 0;
    } else if (nextState.turnStep === 'orbit') {
      const oppOrbited = applyOrbit(nextState);
      branchVal = oppOrbited
        ? evaluateBoard(oppOrbited.board, aiColor)
        : branch.staticScore;
    } else {
      // Opponent's best response (minimizing player)
      const oppCandidates = getAllCandidateActions(nextState);
      if (oppCandidates.length === 0) {
        branchVal = branch.staticScore;
      } else {
        let worstForAi = Infinity;
        for (const opp of oppCandidates) {
          let val: number;
          if (opp.afterOrbit.winner === humanColor) {
            val = -15000;
          } else if (opp.afterOrbit.winner === aiColor) {
            val = 15000;
          } else if (opp.afterOrbit.winner === 'draw') {
            val = 0;
          } else {
            val = evaluateBoard(opp.afterOrbit.board, aiColor);
          }
          if (val < worstForAi) worstForAi = val;
          if (worstForAi <= alpha) break; // alpha cutoff
        }
        branchVal = worstForAi;
      }
    }

    if (branchVal > bestScore) {
      bestScore = branchVal;
      bestAction = branch.action;
    }
    if (bestScore > alpha) alpha = bestScore;
    if (alpha >= beta) break;
  }

  return bestAction;
}

export function chooseAIMove(state: OrbitoState, difficulty: AIDifficulty): AIAction {
  const aiColor = state.currentPlayer;
  switch (difficulty) {
    case 'easy':
      return chooseEasyMove(state, aiColor);
    case 'medium':
      return chooseMediumMove(state, aiColor);
    case 'hard':
      return chooseHardMove(state, aiColor);
  }
}
