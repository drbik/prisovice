// Přepínání mezi Uchem, Tlampačem a Kukátkem. Posouvání do strany dělá prohlížeč (scroll-snap), skript jen drží
// adresu, titulek a přepínač v souladu s tím, co je vidět.
const pas = document.querySelector<HTMLElement>('.obrazovky');
const odkazy = [...document.querySelectorAll<HTMLAnchorElement>('.prepinac a')];

if (pas) {
  const obrazovka = (id: string) => document.getElementById(`obrazovka-${id}`)!;
  let aktivni = pas.dataset.start ?? 'ucho';

  const ukazat = (id: string, plynule = true) => {
    const klid = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    pas.scrollTo({ left: obrazovka(id).offsetLeft, behavior: plynule && !klid ? 'smooth' : 'instant' });
  };

  const srovnat = () => {
    const index = Math.round(pas.scrollLeft / pas.clientWidth);
    const odkaz = odkazy[index];
    if (!odkaz || odkaz.dataset.cil === aktivni) return;
    aktivni = odkaz.dataset.cil!;
    for (const jiny of odkazy) jiny.toggleAttribute('aria-current', jiny === odkaz);
    odkaz.setAttribute('aria-current', 'page');
    document.title = odkaz.dataset.titulek!;
    history.replaceState(null, '', odkaz.pathname);
  };

  ukazat(aktivni, false);
  let cekani = 0;
  pas.addEventListener('scroll', () => {
    window.clearTimeout(cekani);
    cekani = window.setTimeout(srovnat, 80);
  }, { passive: true });
  // Po otočení telefonu nebo změně okna zůstane stejná obrazovka.
  window.addEventListener('resize', () => ukazat(aktivni, false));

  for (const odkaz of odkazy) {
    odkaz.addEventListener('click', (udalost) => {
      if (udalost.ctrlKey || udalost.metaKey || udalost.shiftKey) return;
      udalost.preventDefault();
      ukazat(odkaz.dataset.cil!);
    });
  }

  document.addEventListener('keydown', (udalost) => {
    if (udalost.key !== 'ArrowLeft' && udalost.key !== 'ArrowRight') return;
    if (udalost.defaultPrevented || udalost.altKey || udalost.ctrlKey || udalost.metaKey) return;
    const cil = udalost.target as HTMLElement;
    if (cil.closest('input, textarea, select, dialog, [role="separator"]')) return;
    udalost.preventDefault();
    const soused = odkazy[odkazy.findIndex((o) => o.dataset.cil === aktivni) + (udalost.key === 'ArrowLeft' ? -1 : 1)];
    if (soused) ukazat(soused.dataset.cil!);
  });
}
