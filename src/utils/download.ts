import { stripUnsafeText } from './format';

const REVOKE_DELAY_MS = 10_000;

function revokeSafely(url: string): void {
  try {
    URL.revokeObjectURL(url);
  } catch {
    // URL may already have been revoked during page teardown.
  }
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const safeName =
    stripUnsafeText(filename)
      .replace(/[\r\n\t/\\]+/g, '')
      .replace(/^[.\s]+|[.\s]+$/g, '') || 'download';
  let link: HTMLAnchorElement | null = null;
  let clicked = false;

  try {
    link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    clicked = true;
  } finally {
    link?.remove();
    if (clicked) {
      // Defer revocation so Safari/iOS and mobile browsers finish the download handoff cleanly.
      window.setTimeout(() => {
        revokeSafely(url);
      }, REVOKE_DELAY_MS);
    } else {
      revokeSafely(url);
    }
  }
}
