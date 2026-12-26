// Přepínání mezi Uchem, Tlampačem a Kukátkem. Posouvání do strany dělá prohlížeč (scroll-snap), skript jen drží
// adresu, titulek a záložky v souladu s tím, co je vidět, a rozsvěcí kresby a karty kolem kurzoru.
const pas = document.querySelector<HTMLElement>('.obrazovky');
const odkazy = [...document.querySelectorAll<HTMLAnchorElement>('.prepinac a')];

if (pas) {
  const obrazovka = (id: string) => document.getElementById(`obrazovka-${id}`)!;
  let aktivni = pas.dataset.start ?? 'ucho';

  const ukazat = (id: string, plynule = true) => {
    const klid = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    pas.scrollTo({ left: obrazovka(id).offsetLeft, behavior: plynule && !klid ? 'smooth' : 'instant' });
  };

  // Stránky mimo obraz nesmí procházet Tabulátor ani čtečka. Fokus z opouštěné stránky přejde na záložku.
  const oznacit = (odkaz: HTMLAnchorElement) => {
    if (document.activeElement?.closest('.obrazovka') && document.activeElement.closest('.obrazovka') !== obrazovka(aktivni)) {
      odkaz.focus({ preventScroll: true });
    }
    for (const { dataset } of odkazy) {
      const jeAktivni = dataset.cil === aktivni;
      obrazovka(dataset.cil!).inert = !jeAktivni;
      obrazovka(dataset.cil!).dataset.aktivni = String(jeAktivni);
    }
  };

  const srovnat = () => {
    const index = Math.round(pas.scrollLeft / pas.clientWidth);
    const odkaz = odkazy[index];
    if (!odkaz || odkaz.dataset.cil === aktivni) return;
    aktivni = odkaz.dataset.cil!;
    for (const jiny of odkazy) jiny.removeAttribute('aria-current');
    odkaz.setAttribute('aria-current', 'page');
    oznacit(odkaz);
    document.title = odkaz.dataset.titulek!;
    history.replaceState(null, '', odkaz.pathname);
  };

  ukazat(aktivni, false);
  oznacit(odkazy.find((o) => o.dataset.cil === aktivni)!);
  let cekani = 0;
  pas.addEventListener('scroll', () => {
    window.clearTimeout(cekani);
    cekani = window.setTimeout(srovnat, 80);
  }, { passive: true });
  // Po otočení telefonu nebo změně okna zůstane stejná obrazovka.
  window.addEventListener('resize', () => ukazat(aktivni, false));

  for (const odkaz of document.querySelectorAll<HTMLAnchorElement>('.prepinac a, .soused')) {
    odkaz.addEventListener('click', (udalost) => {
      if (udalost.ctrlKey || udalost.metaKey || udalost.shiftKey) return;
      udalost.preventDefault();
      ukazat(odkaz.dataset.cil ?? odkaz.dataset.soused!);
    });
  }

  document.addEventListener('keydown', (udalost) => {
    if (udalost.key !== 'ArrowLeft' && udalost.key !== 'ArrowRight') return;
    if (udalost.defaultPrevented || udalost.altKey || udalost.ctrlKey || udalost.metaKey) return;
    const cil = udalost.target as HTMLElement;
    if (cil.closest('input, textarea, select, dialog')) return;
    udalost.preventDefault();
    const soused = odkazy[odkazy.findIndex((o) => o.dataset.cil === aktivni) + (udalost.key === 'ArrowLeft' ? -1 : 1)];
    if (soused) ukazat(soused.dataset.cil!);
  });

  // Světlo kolem kurzoru: kresba a okraje karet dostanou jeho polohu. Na dotyku zůstane světlo uprostřed.
  let snimek = 0;
  pas.addEventListener('pointermove', (udalost) => {
    if (udalost.pointerType !== 'mouse' || snimek) return;
    const { clientX, clientY } = udalost;
    snimek = requestAnimationFrame(() => {
      snimek = 0;
      const prvky = [...obrazovka(aktivni).querySelectorAll<HTMLElement | SVGElement>('[data-svit], .svit')]
        .map((prvek) => ({ prvek, okraje: prvek.getBoundingClientRect() }))
        .filter(({ okraje }) => okraje.bottom > 0 && okraje.top < window.innerHeight);
      for (const { prvek, okraje } of prvky) {
        prvek.style.setProperty('--mx', `${clientX - okraje.left}px`);
        prvek.style.setProperty('--my', `${clientY - okraje.top}px`);
      }
    });
  }, { passive: true });
}
