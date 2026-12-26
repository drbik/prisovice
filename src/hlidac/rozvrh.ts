// Hlídá se každé dvě hodiny od 6 do 22 hodin pražského času (rozhodnutí 26. 12. 2026). Cron umí jen UTC, proto budík
// zvoní každou hodinu a o běhu rozhodne místní hodina. Letní čas tak rozvrh neposune.
export function jeCasBehu(cas: number) {
  const hodina = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', hourCycle: 'h23' }).format(cas));
  return hodina >= 6 && hodina <= 22 && hodina % 2 === 0;
}
