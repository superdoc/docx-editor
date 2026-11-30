import type { GradientFill, GradientStop, SolidFillWithAlpha } from '@superdoc/contracts';

export function validateHexColor(color: string): string | undefined {
  if (typeof color !== 'string') return undefined;

  const trimmed = color.trim();
  if (!trimmed) return undefined;

  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;

  const hexPattern = /^[0-9A-Fa-f]{3}$|^[0-9A-Fa-f]{6}$/;
  if (!hexPattern.test(withoutHash)) {
    return undefined;
  }

  return `#${withoutHash}`;
}

function addValidatedGradientStops(
  gradient: SVGLinearGradientElement | SVGRadialGradientElement,
  stops: GradientStop[],
): void {
  stops.forEach((stop: GradientStop) => {
    const position =
      typeof stop.position === 'number' && Number.isFinite(stop.position) ? Math.max(0, Math.min(1, stop.position)) : 0;

    const validatedColor = validateHexColor(stop.color);
    if (!validatedColor) {
      return;
    }

    const alpha =
      typeof stop.alpha === 'number' && Number.isFinite(stop.alpha) ? Math.max(0, Math.min(1, stop.alpha)) : 1;

    const stopElement = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
    stopElement.setAttribute('offset', `${position * 100}%`);
    stopElement.setAttribute('stop-color', validatedColor);
    if (alpha < 1) {
      stopElement.setAttribute('stop-opacity', alpha.toString());
    }
    gradient.appendChild(stopElement);
  });
}

export function createGradient(
  gradientData: GradientFill,
  gradientId: string,
): SVGLinearGradientElement | SVGRadialGradientElement | null {
  const { gradientType, stops, angle } = gradientData;

  if (!stops || stops.length === 0) {
    return null;
  }

  let gradient: SVGLinearGradientElement | SVGRadialGradientElement;

  if (gradientType === 'linear') {
    gradient = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
    gradient.setAttribute('id', gradientId);

    const radians = (angle * Math.PI) / 180;
    const x1 = 50 - 50 * Math.cos(radians);
    const y1 = 50 - 50 * Math.sin(radians);
    const x2 = 50 + 50 * Math.cos(radians);
    const y2 = 50 + 50 * Math.sin(radians);

    gradient.setAttribute('x1', `${x1}%`);
    gradient.setAttribute('y1', `${y1}%`);
    gradient.setAttribute('x2', `${x2}%`);
    gradient.setAttribute('y2', `${y2}%`);
  } else {
    gradient = document.createElementNS('http://www.w3.org/2000/svg', 'radialGradient');
    gradient.setAttribute('id', gradientId);
    gradient.setAttribute('cx', '50%');
    gradient.setAttribute('cy', '50%');
    gradient.setAttribute('r', '50%');
  }

  addValidatedGradientStops(gradient, stops);

  return gradient;
}

export function applyGradientToSVG(svg: SVGElement, gradientData: GradientFill): void {
  try {
    const gradientId = generateGradientId('gradient');

    const gradient = createGradient(gradientData, gradientId);
    if (!gradient) {
      return;
    }

    let defs = svg.querySelector('defs');
    if (!defs) {
      defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      svg.insertBefore(defs, svg.firstChild);
    }

    defs.appendChild(gradient);

    const filledElements = svg.querySelectorAll('[fill]:not([fill="none"])');
    filledElements.forEach((el) => {
      el.setAttribute('fill', `url(#${gradientId})`);
    });
  } catch (error) {
    console.error('Failed to apply gradient to SVG:', error);
  }
}

export function applyAlphaToSVG(svg: SVGElement, alphaData: SolidFillWithAlpha): void {
  try {
    const { color, alpha } = alphaData;

    const validatedColor = validateHexColor(color);
    if (!validatedColor) {
      return;
    }

    const clampedAlpha = typeof alpha === 'number' && Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;

    const filledElements = svg.querySelectorAll('[fill]:not([fill="none"])');
    filledElements.forEach((el) => {
      el.setAttribute('fill', validatedColor);
      el.setAttribute('fill-opacity', clampedAlpha.toString());
    });
  } catch (error) {
    console.error('Failed to apply alpha to SVG:', error);
  }
}

let gradientIdCounter = 0;

export function generateGradientId(prefix: string = 'gradient'): string {
  return `${prefix}-${Date.now()}-${gradientIdCounter++}-${Math.random().toString(36).substring(2, 11)}`;
}
