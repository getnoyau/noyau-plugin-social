// WCAG contrast between two #rrggbb colours.
const channel = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const luminance = (color) => [1, 3, 5].map((at) => channel(Number.parseInt(color.slice(at, at + 2), 16) / 255)).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);

export function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
// What the ratio allows: any text, large text only, or no text.
export const grade = (ratio) => (ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "Large" : "Low");
// Rounded down: 4.49 never shows as the 4.5 that would pass.
export const ratioText = (ratio) => (Math.floor(ratio * 10) / 10).toFixed(1);
export const inkOn = (color) => (contrast(color, "#ffffff") >= contrast(color, "#000000") ? "#ffffff" : "#000000");
