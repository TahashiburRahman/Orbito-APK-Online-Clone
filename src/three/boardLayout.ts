import * as THREE from 'three';
import { INNER_RING, OUTER_RING } from '../game/rules.ts';

// Authentic FlexiQ Orbito square board proportions (176 × 176 mm -> 1 scene unit = 30 mm)
export const SCENE_UNITS_TO_METERS = 0.03;
export const BOARD_HALF_EXTENT = 2.9333; // 5.8667 units = 176 mm
export const BOARD_CORNER_RADIUS = 0.34;
export const GRID_OFFSETS = [-1.77, -0.59, 0.59, 1.77] as const;

export const BOARD_TOP_Y = 0.24;
export const MARBLE_RADIUS = 0.285;
export const MARBLE_REST_Y = BOARD_TOP_Y + 0.145;

export const CELL_POSITIONS: readonly THREE.Vector3[] = Array.from(
  { length: 16 },
  (_, index) => {
    const row = Math.floor(index / 4);
    const col = index % 4;
    return new THREE.Vector3(
      GRID_OFFSETS[col],
      MARBLE_REST_Y,
      GRID_OFFSETS[row]
    );
  }
);

export function isInnerCell(cell: number): boolean {
  return (INNER_RING as readonly number[]).includes(cell);
}

export function getOuterRingSlotIndex(cell: number): number {
  return (OUTER_RING as readonly number[]).indexOf(cell);
}

export function getInnerRingSlotIndex(cell: number): number {
  return (INNER_RING as readonly number[]).indexOf(cell);
}

/**
 * Returns the next cell along the counterclockwise square orbit (outer 12 or inner 4).
 */
export function getNextOrbitCell(cellIndex: number): number {
  const outerIdx = getOuterRingSlotIndex(cellIndex);
  if (outerIdx !== -1) {
    return OUTER_RING[(outerIdx + 1) % OUTER_RING.length];
  }
  const innerIdx = getInnerRingSlotIndex(cellIndex);
  if (innerIdx !== -1) {
    return INNER_RING[(innerIdx + 1) % INNER_RING.length];
  }
  return cellIndex;
}

/**
 * Returns the exact Y-axis rotation (radians) so a teardrop slot whose +X tail extends forward
 * points directly toward the next counterclockwise slot in both orbits.
 */
export function getSlotFlowAngle(cellIndex: number): number {
  const from = CELL_POSITIONS[cellIndex];
  const to = CELL_POSITIONS[getNextOrbitCell(cellIndex)];
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return Math.atan2(-dz, dx);
}
