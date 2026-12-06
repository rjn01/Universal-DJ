// Which key presses belong to the page's global shortcuts (Space = play/pause,
// ←/→ = previous/next track) and which belong to the control that has focus.
// A focused button, link, slider, checkbox, radio, select or text field keeps
// its own keys: Space presses the button, arrows move the slider or radio.

export const OWN_KEYS = [
  'button', 'a[href]', 'input', 'select', 'textarea', 'summary',
  '[role="radio"]', '[role="slider"]', '[role="button"]', '[role="tab"]', '[role="menuitem"]',
  '[contenteditable=""]', '[contenteditable="true"]',
].join(', ');

export function isShortcutTarget(e) {
  if (!e || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return false;
  const t = e.target;
  if (t && typeof t.closest === 'function' && t.closest(OWN_KEYS)) return false;
  return true;
}

export default { OWN_KEYS, isShortcutTarget };
