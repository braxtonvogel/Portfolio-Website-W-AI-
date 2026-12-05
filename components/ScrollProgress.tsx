"use client";

import { useEffect, useState } from "react";

/**
 * The reading-progress bar under the nav on a project page: a track, and a fill as wide as the page is scrolled.
 *
 * It keeps the scroll position as its own state. Each project page used to keep it in the page component, which
 * re-rendered the whole page on every scroll event to change this one width. The two elements, their classes and
 * the update that sets the width are what each page had. The classes come in from the page because the pages
 * differ (SammyOS has a thinner bar with a gradient).
 */
export default function ScrollProgress({ trackClassName, barClassName }: { trackClassName: string; barClassName: string }) {
  const [scrollPercent, setScrollPercent] = useState(0);

  useEffect(() => {
    const handleScroll = () => {
      const scrollTop = window.scrollY;
      const docHeight =
        document.documentElement.scrollHeight - window.innerHeight;

      const percent = (scrollTop / docHeight) * 100;
      setScrollPercent(percent);
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <div className={trackClassName}>
      <div
        className={barClassName}
        style={{ width: `${scrollPercent}%` }}
      />
    </div>
  );
}
