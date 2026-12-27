// Kukátko: filtry, donačítání při rolování a vykreslení dnů. Texty jdou do stránky jen jako text, ne jako HTML.
import type { Davka, Den } from '../lib/kukatko/feed';

const koren = document.querySelector<HTMLElement>('[data-kukatko]');

if (koren) {
  const panel = koren.closest<HTMLElement>('[data-obsah]')!;
  const formular = koren.querySelector('form')!;
  const stav = koren.querySelector<HTMLElement>('.kukatko__stav')!;
  const dny = koren.querySelector<HTMLElement>('.kukatko__dny')!;
  const tlacitko = koren.querySelector<HTMLButtonElement>('.kukatko__dalsi')!;
  const vyber = (jmeno: string) => formular.elements.namedItem(jmeno) as HTMLSelectElement;
  const datumCesky = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'long', timeZone: 'UTC' });
  let dalsi: string | null = null;
  let poradi = 0;
  let nacita = false;
  let spusteno = false;
  let naplneno = false;

  const prvek = <K extends keyof HTMLElementTagNameMap>(znacka: K, text = '', trida = '') => {
    const e = document.createElement(znacka);
    e.textContent = text;
    if (trida) e.className = trida;
    return e;
  };

  function den({ datum, zObce, skupiny }: Den) {
    const blok = prvek('section', '', 'kukatko__den svit');
    const obsah = prvek('div');
    const nadpis = prvek('h2');
    const cas = prvek('time', datumCesky.format(new Date(datum)));
    cas.dateTime = datum;
    nadpis.append(cas, zObce ? prvek('span', `Nové na webu obce: ${zObce}`) : '');
    blok.append(nadpis, obsah);
    for (const skupina of skupiny) {
      obsah.append(prvek('h3', `${skupina.smajlik} ${skupina.nadpis}`));
      for (const p of skupina.polozky) {
        const polozka = prvek('p', '', p.typ === 'tlampac' ? 'kukatko__tlampac' : '');
        const odkaz = prvek('a', p.typ === 'tlampac' ? 'Otevřít v Tlampači' : 'Otevřít na webu obce');
        odkaz.href = p.url;
        odkaz.setAttribute('aria-label', `${odkaz.textContent}: ${p.nazev}`);
        if (p.typ !== 'tlampac') {
          odkaz.target = '_blank';
          odkaz.rel = 'noopener';
        }
        polozka.append(prvek('strong', p.nazev), prvek('br'));
        if (p.shrnuti) polozka.append(p.shrnuti, prvek('br'));
        polozka.append(odkaz);
        obsah.append(polozka);
      }
    }
    return blok;
  }

  // Nabídka typů a roků se plní z první odpovědi, aby v ní nebyly prázdné volby.
  function naplnitNabidky({ typy, roky }: Davka) {
    if (naplneno) return;
    naplneno = true;
    for (const { typ, nadpis } of typy) vyber('typ').add(new Option(nadpis, typ));
    for (const rok of roky) vyber('obdobi').add(new Option(`Rok ${rok}`, rok));
  }

  async function nacist(odZacatku: boolean) {
    if (nacita && !odZacatku) return;
    const moje = ++poradi;
    nacita = true;
    tlacitko.hidden = true;
    stav.textContent = 'Načítám…';
    const data = new FormData(formular);
    const dotaz = new URLSearchParams();
    for (const jmeno of ['hledat', 'typ', 'obdobi']) {
      const hodnota = String(data.get(jmeno) ?? '').trim();
      if (hodnota) dotaz.set(jmeno, hodnota);
    }
    if (!data.has('tlampac')) dotaz.set('tlampac', '0');
    if (!odZacatku && dalsi) dotaz.set('pred', dalsi);
    try {
      const odpoved = await fetch(`/api/kukatko?${dotaz}`);
      if (!odpoved.ok) throw new Error(String(odpoved.status));
      const davka = await odpoved.json() as Davka;
      if (moje !== poradi) return;
      naplnitNabidky(davka);
      if (odZacatku) {
        dny.replaceChildren();
        panel.scrollTop = 0;
      }
      dny.append(...davka.dny.map(den));
      dalsi = davka.dalsi;
      stav.textContent = davka.celkem ? '' : 'Nic neodpovídá.';
      tlacitko.hidden = !dalsi;
      tlacitko.textContent = 'Načíst další';
      nacita = false;
      // Když dávka nezaplnila obrazovku, sledovač se sám znovu neozve.
      sledovacKonce.unobserve(tlacitko);
      sledovacKonce.observe(tlacitko);
    } catch {
      if (moje !== poradi) return;
      nacita = false;
      stav.textContent = 'Novinky se nepodařilo načíst.';
      tlacitko.textContent = 'Zkusit znovu';
      tlacitko.hidden = false;
    }
  }

  const sledovacKonce = new IntersectionObserver((zaznamy) => {
    if (zaznamy.some((z) => z.isIntersecting) && dalsi && !stav.textContent) void nacist(false);
  }, { root: panel, rootMargin: '0px 0px 400px 0px' });

  let cekani = 0;
  formular.addEventListener('input', () => {
    window.clearTimeout(cekani);
    cekani = window.setTimeout(() => void nacist(true), 250);
  });
  formular.addEventListener('submit', (udalost) => udalost.preventDefault());
  tlacitko.addEventListener('click', () => void nacist(!dalsi));

  new IntersectionObserver((zaznamy, sledovac) => {
    if (spusteno || !zaznamy.some((z) => z.intersectionRatio > 0.1)) return;
    spusteno = true;
    sledovac.disconnect();
    void nacist(true);
  }, { threshold: 0.2 }).observe(panel);
}
