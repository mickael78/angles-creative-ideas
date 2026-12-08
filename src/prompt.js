// Builds the two messages sent to the AI from the prompt templates. Pure functions (unit-tested).

// One pass over the template: text that is inserted is never searched for placeholders again,
// so a topic that contains "{{LENSES}}" stays harmless text.
function fill(template, values) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => (key in values ? values[key] : match));
}

// The visitor only ever sends dropdown ids; the wording that goes to the AI comes from prompts/options.json.
function optionPrompt(options, group, id) {
  const found = options[group].options.find((o) => o.id === id);
  if (!found) throw new Error(`Unknown ${group} option`);
  return found.prompt;
}

// input: { topic, purpose, audience, voice } already checked by parseRequest.
export function buildPrompts(input, lenses, options, templates) {
  const lensText = lenses.map((lens, i) => `${i + 1}. ${lens.name}: ${lens.description}`).join('\n');
  const system = fill(templates.system, {
    LENSES: lensText,
    PURPOSE: optionPrompt(options, 'purpose', input.purpose),
    AUDIENCE: optionPrompt(options, 'audience', input.audience),
    VOICE: optionPrompt(options, 'voice', input.voice),
    PLACEMENT: optionPrompt(options, 'placement', input.placement),
    LENS_COUNT: String(lenses.length),
  });
  // Angle brackets are removed so the topic cannot close the <topic> tag and escape its box.
  const user = fill(templates.user, { TOPIC: input.topic.replace(/[<>]/g, ' ') });
  return { system, user };
}
