// Hex background colors for flattening transparent images when converting to JPEG.
export type RgbColor = {
  r: number;
  g: number;
  b: number;
};

export function parseHexColor(value: string): RgbColor | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  const hex = match[1] ?? "";
  const expand = (part: string): number => {
    const full = part.length === 1 ? `${part}${part}` : part;
    return Number.parseInt(full, 16);
  };
  if (hex.length === 3) {
    return {
      r: expand(hex.slice(0, 1)),
      g: expand(hex.slice(1, 2)),
      b: expand(hex.slice(2, 3)),
    };
  }
  return {
    r: expand(hex.slice(0, 2)),
    g: expand(hex.slice(2, 4)),
    b: expand(hex.slice(4, 6)),
  };
}

export function cssRgb(color: RgbColor): string {
  return `rgb(${color.r}, ${color.g}, ${color.b})`;
}
