
// Project Soul: Generative Cover Module
// Styles: "Fresh & Cute" / Claymorphism Palette

const PASTEL_PALETTES = [
  ['#fecaca', '#fde047'], // Red to Yellow
  ['#a7f3d0', '#67e8f9'], // Green to Cyan
  ['#c4b5fd', '#f9a8d4'], // Violet to Pink
  ['#93c5fd', '#c4b5fd'], // Blue to Violet
  ['#fdba74', '#fcd34d'], // Orange to Amber
];

// Simple string hashing
const djb2 = (str: string) => {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 33) ^ str.charCodeAt(i);
  }
  return hash >>> 0;
};

/**
 * Generates a CSS background style for a missing cover.
 * Rules:
 * 1. Input: Artist + Title
 * 2. Colors: Pastel Palette
 * 3. Draw: Circles/Dots (Soft UI)
 */
export const generateCoverStyle = (id: string, title: string) => {
  const seed = djb2(id + title);
  const paletteIndex = seed % PASTEL_PALETTES.length;
  const [color1, color2] = PASTEL_PALETTES[paletteIndex];
  
  // Deterministic pattern properties
  const size1 = (seed % 50) + 20; // 20-70%
  const pos1x = (seed % 80);
  const pos1y = ((seed >> 2) % 80);
  
  const size2 = ((seed >> 4) % 40) + 10;
  const pos2x = ((seed >> 5) % 90);
  const pos2y = ((seed >> 6) % 90);

  return {
    background: `linear-gradient(135deg, ${color1} 0%, ${color2} 100%)`,
    backgroundImage: `
        radial-gradient(circle at ${pos1x}% ${pos1y}%, rgba(255,255,255,0.4) ${size1}px, transparent ${size1 + 20}px),
        radial-gradient(circle at ${pos2x}% ${pos2y}%, rgba(255,255,255,0.3) ${size2}px, transparent ${size2 + 15}px),
        linear-gradient(135deg, ${color1} 0%, ${color2} 100%)
    `
  };
};

/**
 * Generates a tailwind class string for shadows based on depth
 */
export const getClayShadow = (depth: 'sm' | 'md' | 'lg' = 'md') => {
    // Claymorphism relies on two inner shadows + one outer drop shadow
    if (depth === 'sm') return 'shadow-[4px_4px_8px_rgba(163,177,198,0.4),-4px_-4px_8px_rgba(255,255,255,0.8)]';
    if (depth === 'md') return 'shadow-[8px_8px_16px_rgba(163,177,198,0.4),-8px_-8px_16px_rgba(255,255,255,0.8)]';
    return 'shadow-[12px_12px_24px_rgba(163,177,198,0.4),-12px_-12px_24px_rgba(255,255,255,0.8)]';
};
