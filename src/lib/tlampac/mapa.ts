type MapPoint = [number, number];
export type ProjectMap = { type: 'point' | 'multipoint' | 'polyline' | 'polygon' | 'none'; points: MapPoint[]; focusWidth?: number };

export const mapHeight = 62.5;
const clampPercent = (value: number) => Math.max(0, Math.min(100, value));
const cssPoint = ([x, y]: MapPoint): MapPoint => [x, (y / mapHeight) * 100];

export function focusShape(map: ProjectMap, slug: string) {
  if (map.type === 'none' || map.points.length === 0) return '';
  const normalized = map.points.map(cssPoint);
  const width = map.focusWidth || 7;
  if (map.type === 'multipoint') return `url(#focus-${slug})`;
  if (map.type === 'point' || normalized.length === 1) {
    const [x, y] = normalized[0];
    return `circle(${width / 2}% at ${x}% ${y}%)`;
  }
  if (map.type === 'polygon') {
    return `polygon(${normalized.map(([x, y]) => `${x}% ${y}%`).join(',')})`;
  }

  const halfWidth = width / 2;
  const left: MapPoint[] = [];
  const right: MapPoint[] = [];
  normalized.forEach(([x, y], index) => {
    const previous = normalized[Math.max(0, index - 1)];
    const next = normalized[Math.min(normalized.length - 1, index + 1)];
    const dx = next[0] - previous[0];
    const dy = next[1] - previous[1];
    const length = Math.hypot(dx, dy) || 1;
    const offsetX = (-dy / length) * halfWidth;
    const offsetY = (dx / length) * halfWidth;
    left.push([clampPercent(x + offsetX), clampPercent(y + offsetY)]);
    right.push([clampPercent(x - offsetX), clampPercent(y - offsetY)]);
  });
  return `polygon(${[...left, ...right.reverse()].map(([x, y]) => `${x}% ${y}%`).join(',')})`;
}

export function createMapFocus(stage: HTMLElement | null) {
  const image = stage?.querySelector<HTMLElement>('.map-image--focus');
  const markers = stage?.querySelectorAll<SVGElement>('[data-marker]');

  return (id: string, shape = '') => {
    markers?.forEach((marker) => marker.classList.toggle('is-active', marker.dataset.marker === id));
    stage?.setAttribute('data-active', id);
    if (image) {
      image.style.clipPath = shape || 'circle(0 at 50% 50%)';
      image.classList.toggle('has-focus', Boolean(shape));
    }
  };
}

export function updateMapViewport(container: HTMLElement | null) {
  const viewport = window.visualViewport;
  // Pinch zoom shrinks the visual viewport while sticky elements keep their layout size.
  container?.toggleAttribute('data-viewport-zoomed', Boolean(viewport && viewport.scale > 1.05));
  if (container && viewport) {
    container.style.setProperty('--zoomed-map-height', `${Math.round(viewport.height * 0.34)}px`);
  }
}
