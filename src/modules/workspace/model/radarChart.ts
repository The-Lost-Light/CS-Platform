import {
  RADAR_DIMENSION_KEYS,
  RADAR_MAX_SCORE,
  type RadarDimensionKey,
  type RawRadarDimensions,
} from "@shared/analysisApi";

export interface RadarPoint {
  x: number;
  y: number;
}

export interface RadarRing {
  level: number;
  points: string;
}

export interface RadarVertex {
  key: RadarDimensionKey;
  score: number;
  point: RadarPoint;
  axisEnd: RadarPoint;
  labelPoint: RadarPoint;
  textAnchor: "middle" | "start" | "end";
  dominantBaseline: "auto" | "middle" | "hanging";
}

export interface RadarGeometry {
  cx: number;
  cy: number;
  radius: number;
  rings: RadarRing[];
  vertices: RadarVertex[];
  dataPolygonPoints: string;
}

function round(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function pointAt(cx: number, cy: number, distance: number, angle: number): RadarPoint {
  return {
    x: round(cx + Math.cos(angle) * distance),
    y: round(cy + Math.sin(angle) * distance),
  };
}

function formatPoints(points: readonly RadarPoint[]): string {
  return points.map((point) => `${point.x},${point.y}`).join(" ");
}

export function buildRadarGeometry(
  dimensions: RawRadarDimensions,
  options?: {
    cx?: number;
    cy?: number;
    radius?: number;
    labelOffset?: number;
  },
): RadarGeometry {
  const cx = options?.cx ?? 190;
  const cy = options?.cy ?? 132;
  const radius = options?.radius ?? 74;
  const labelOffset = options?.labelOffset ?? 16;
  const count = RADAR_DIMENSION_KEYS.length;

  const angles = RADAR_DIMENSION_KEYS.map(
    (_, index) => -Math.PI / 2 + (index * 2 * Math.PI) / count,
  );

  const rings: RadarRing[] = Array.from({ length: RADAR_MAX_SCORE }, (_, index) => {
    const level = index + 1;
    const ringRadius = radius * (level / RADAR_MAX_SCORE);
    const points = angles.map((angle) => pointAt(cx, cy, ringRadius, angle));
    return {
      level,
      points: formatPoints(points),
    };
  });

  const vertices: RadarVertex[] = RADAR_DIMENSION_KEYS.map((key, index) => {
    const angle = angles[index];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rawScore = dimensions[key].score;
    const score = Math.min(RADAR_MAX_SCORE, Math.max(1, rawScore));
    const norm = score / RADAR_MAX_SCORE;
    const textAnchor = Math.abs(cos) < 0.15 ? "middle" : cos > 0 ? "start" : "end";
    const dominantBaseline = sin < -0.6 ? "auto" : sin > 0.6 ? "hanging" : "middle";

    return {
      key,
      score,
      point: pointAt(cx, cy, radius * norm, angle),
      axisEnd: pointAt(cx, cy, radius, angle),
      labelPoint: pointAt(cx, cy, radius + labelOffset, angle),
      textAnchor,
      dominantBaseline,
    };
  });

  return {
    cx,
    cy,
    radius,
    rings,
    vertices,
    dataPolygonPoints: formatPoints(vertices.map((vertex) => vertex.point)),
  };
}
