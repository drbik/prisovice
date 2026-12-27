// Zvolený světlý vzhled nastaví ještě před vykreslením, aby stránka neproblikla tmavě. Přepíná ho src/skripty/vzhled.ts.
try {
  if (localStorage.getItem('vzhled') === 'svetly') {
    document.documentElement.dataset.vzhled = 'svetly';
    document.querySelector('meta[name="theme-color"]').content = '#ffffff';
  }
} catch { /* úložiště je zakázané, zůstává tmavý vzhled */ }
