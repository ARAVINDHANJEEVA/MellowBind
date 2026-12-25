export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const safeName = filename.replace(/[\r\n\0]+/g, '').trim() || 'download';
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
      // Defer slightly so browsers finish starting the download stream before revocation.
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1000);
    } else {
      URL.revokeObjectURL(url);
    }
  }
}
