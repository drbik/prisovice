import os from 'node:os';
import path from 'node:path';

// Stažený obsah nepatří do repozitáře. Výchozí složka je v profilu uživatele, jde změnit proměnnou UCHO_DATA.
export const SLOZKA_DAT = process.env.UCHO_DATA ?? path.join(os.homedir(), '.prisovicke-ucho', 'index');
