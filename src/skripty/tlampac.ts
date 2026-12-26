// Tlampač: odkaz na příspěvek (#prispevek-…) kartu rozbalí a dojede k ní.
const koren = document.querySelector<HTMLElement>('[data-tlampac]');

if (koren) {
  const otevrit = (kotva: string, fokus: boolean) => {
    const clanek = kotva.startsWith('#prispevek-') ? document.getElementById(kotva.slice(1)) : null;
    if (!clanek) return;
    clanek.querySelector('details')!.open = true;
    clanek.scrollIntoView({ behavior: 'instant', block: 'start', inline: 'nearest' });
    if (fokus) clanek.querySelector('summary')!.focus({ preventScroll: true });
  };
  koren.addEventListener('click', (udalost) => {
    const odkaz = (udalost.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#prispevek-"]');
    if (odkaz) requestAnimationFrame(() => otevrit(odkaz.hash, true));
  });
  window.addEventListener('hashchange', () => otevrit(location.hash, false));
  requestAnimationFrame(() => otevrit(location.hash, false));
}
