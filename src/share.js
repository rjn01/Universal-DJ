// Shared sets travel as a URL fragment: #s=<base64url recipe>.
// No backend, no database, no upload. The link IS the project file.

import { encodeRecipe, decodeRecipe } from './recipe.js';

export function buildShareUrl(recipe, base) {
  const encoded = encodeRecipe(recipe);
  const root = base || (typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : '');
  return `${root}#s=${encoded}`;
}

export function readShareFromHash(hash) {
  const raw = hash != null ? hash : (typeof location !== 'undefined' ? location.hash : '');
  const match = /[#&]s=([A-Za-z0-9_-]+)/.exec(raw || '');
  if (!match) return null;
  try {
    return decodeRecipe(match[1]);
  } catch {
    return null;
  }
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function clearHash() {
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch { /* ignore */ }
}

export default { buildShareUrl, readShareFromHash, copyText, clearHash };
