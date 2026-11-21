/** Whether a key press landed in something the player types into (a tuning panel field, say). */
export function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * Whether a keydown is a fresh, unmodified press of `code` meant for the game: not a key held
 * down repeating, not a shortcut like Ctrl+C, and not typing into a field.
 */
export function isGameKeyPress(event: KeyboardEvent, code: string): boolean {
  return event.code === code && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !isEditable(event.target);
}
