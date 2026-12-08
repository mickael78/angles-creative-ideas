// Placeholder angles for the preview build (step 4b). Step 4c replaces this with real AI answers.
// Some entries are deliberately long so the page layout can be checked with realistic text.

const LONG_TAKE =
  'This is a deliberately longer sample sentence to show how the card wraps when a model writes close to the full word limit. ' +
  'It keeps going for a little while so you can judge line length, spacing and readability on a phone as well as on a desktop screen.';

export function buildSample(topic, lenses) {
  return lenses.map((lens, i) => ({
    name: `Sample angle ${i + 1}: ${lens.name}`,
    lens: lens.name,
    premise: `Placeholder premise showing where the ${lens.name} lens will frame "${topic}".`,
    take: i % 5 === 0 ? LONG_TAKE : `Placeholder take for the ${lens.name} lens. Real, opinionated text arrives in step 4c.`,
    hook: `Placeholder hook: an opening line you could use about ${topic}.`,
    risk: `Placeholder risk: what might be weak about the ${lens.name} angle.`,
  }));
}
