// Přepínač světlého a tmavého vzhledu (Tomáš 26. 12. 2026). Výchozí je tmavý, volba zůstává jen v prohlížeči.
// Při načtení stránky ji obnoví public/vzhled.js.
const koren = document.documentElement;
const tlacitko = document.querySelector<HTMLButtonElement>('[data-vzhled-prepnout]')!;
const popis = tlacitko.querySelector<HTMLElement>('[data-vzhled-popis]')!;
const lista = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!;

function popsat(): void {
  const svetly = koren.dataset.vzhled === 'svetly';
  popis.textContent = svetly ? 'Tmavý vzhled' : 'Světlý vzhled';
  tlacitko.title = popis.textContent;
  lista.content = svetly ? '#ffffff' : '#08080b';
}

tlacitko.addEventListener('click', () => {
  const svetly = koren.dataset.vzhled !== 'svetly';
  if (svetly) koren.dataset.vzhled = 'svetly';
  else delete koren.dataset.vzhled;
  try {
    localStorage.setItem('vzhled', svetly ? 'svetly' : 'tmavy');
  } catch { /* bez úložiště platí volba jen do zavření stránky */ }
  popsat();
});

popsat();
tlacitko.hidden = false;

export {};
