"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import styles from "./dive.module.css";
import type { BackdropController } from "./backdropRenderer";

export type BackdropHandle = {
  /** 0 at the overview, 1 at the deepest floor - drives the city's rise, the water darkening and,
   * past the second floor, everything in space. `snap` skips the backdrop's own lag. */
  setDescent(t: number, snap?: boolean): void;
};

/**
 * The Three.js sunken city that materializes behind the dive world.
 *
 * Sits between the star field and the CSS 3D stage, purely decorative
 * (`pointer-events: none`), and never blocks the rest of the page: the WebGL
 * module (three.js included) is pulled in with a dynamic import after mount,
 * and if the browser has no WebGL the component simply renders an empty
 * canvas and the existing CSS scene carries on unchanged.
 *
 * `start` kicks off the build-in (it plays once, after the loading screen
 * hands over - same moment the grid floor begins to grow). `setDescent` (via
 * ref) is fed every frame by the descent, and everything else follows from
 * that depth.
 */
const Backdrop = forwardRef<BackdropHandle, { start: boolean; reducedMotion: boolean }>(function Backdrop({ start, reducedMotion }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrl = useRef<BackdropController | null>(null);
  // the renderer is mounted asynchronously - remember the latest values so it
  // starts in the right state whenever it does land
  const startRef = useRef(start);
  const descentRef = useRef(0);

  useImperativeHandle(
    ref,
    () => ({
      setDescent(t: number, snap?: boolean) {
        descentRef.current = t;
        ctrl.current?.setDescent(t, snap);
      },
    }),
    []
  );

  useEffect(() => {
    startRef.current = start;
    ctrl.current?.setStart(start);
  }, [start]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    import("./backdropRenderer")
      .then(({ mountBackdrop }) => {
        if (cancelled) return;
        ctrl.current = mountBackdrop(canvas, {
          reducedMotion,
          start: startRef.current,
          descent: descentRef.current,
        });
      })
      .catch(() => {
        // chunk failed to load (offline, blocked) - nothing to do, the CSS
        // scene is complete without us
      });

    return () => {
      cancelled = true;
      ctrl.current?.dispose();
      ctrl.current = null;
    };
  }, [reducedMotion]);

  return <canvas ref={canvasRef} className={styles.backdrop} aria-hidden="true" />;
});

export default Backdrop;
