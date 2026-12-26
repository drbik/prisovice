// Místa na mapě, na která odkazují příspěvky Tlampače (pole `project`). Geometrie je z karet webu Nezávislých.
import type { ProjectMap } from './mapa';

export interface Misto { id: string; slug: string; kind: string; map: ProjectMap }

const projekty: Record<string, Misto> = {
  'kanalizace-zahumeni': {
    id: 'kanalizace-zahumeni',
    slug: 'kanalizace-zahumeni',
    kind: 'future',
    map: {
      type: 'polyline',
      focusWidth: 7,
      points: [[73.87, 9.17], [71.36, 9.03], [67.19, 10.25], [64.1, 11.72], [61.55, 12.17], [59.05, 12.02], [56.16, 12.02], [51.84, 12.8]],
    },
  },
};

export default projekty;
