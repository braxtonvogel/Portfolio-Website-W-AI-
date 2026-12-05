import type { Section } from "@/components/dive/sections";

/**
 * The gauge readings for the floors past the water (World.tsx shows them
 * bottom-left, where the depth readout sits on the city floors).
 *
 * A floor listed here shows a fixed figure. Every other floor past the water
 * shows the live distance to the black hole's centre (holeGauge below).
 */
export const STAGE_GAUGE: Partial<Record<Section, { label: string; value: string }>> = {
  certifications: { label: "Altitude", value: "+100 km" },
};

/**
 * The live gauge on the black hole floors: the camera's distance from the
 * hole's centre in horizon radii (Rs). The event horizon is at 1 Rs; inside it
 * the label changes.
 */
export function holeGauge(radius: number): { label: string; value: string } {
  const figure =
    radius >= 100
      ? String(Math.round(radius / 10) * 10).replace(/\B(?=(\d{3})+$)/g, ",")
      : radius >= 10
        ? String(Math.round(radius))
        : radius >= 1
          ? radius.toFixed(1)
          : radius.toFixed(2);
  return { label: radius < 1 ? "Inside the horizon" : "Distance from the centre", value: `${figure} Rs` };
}
