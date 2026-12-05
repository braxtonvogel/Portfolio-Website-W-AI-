import type { CSSProperties } from "react";
import type { Certification } from "@/lib/certifications";
import styles from "./CertParts.module.css";

type Part = {
  title: string;
  /** The family of courses the part belongs to, when its title opens with that family's name. */
  series?: string;
  /** The title without the family's name in front: "at Scale" for "GitOps at Scale". */
  name: string;
  /** Its place among the parts of its own family, counted from 1, and how many there are. */
  level: number;
  levels: number;
};

function partsOf(cert: Certification): Part[] {
  return cert.segments.map((segment) => {
    const family = segment.series;
    const peers = family ? cert.segments.filter((other) => other.series === family) : [segment];
    const named = family !== undefined && segment.title.startsWith(`${family} `);
    return {
      title: segment.title,
      series: named ? family : undefined,
      name: named ? segment.title.slice(family.length + 1) : segment.title,
      level: peers.indexOf(segment) + 1,
      levels: peers.length,
    };
  });
}

/** A part's mark: rising bars, lit up to the part's place in its family, or one solid diamond for a part that
 * stands alone. Decoration only: the order of the list says the same thing. */
function Mark({ level, levels }: { level: number; levels: number }) {
  if (levels < 2) return <span className={styles.solo} aria-hidden="true" />;
  return (
    <span className={styles.meter} aria-hidden="true">
      {Array.from({ length: levels }, (_, i) => (
        <span key={i} className={i < level ? styles.barOn : styles.bar} style={{ "--n": i } as CSSProperties} />
      ))}
    </span>
  );
}

/**
 * A certification shown as its parts: one outline with a chamber for each part, so it reads as a single entry made
 * of several.
 *
 * - "capsule" is the entry among the pills on the dive's Certifications floor: the title on top, the parts under it.
 * - "panel" fills the picture area of a card or of the detail page's opening, for a certification that has no
 *   certificate picture to put there. Its parent must be positioned; the panel covers it. It is laid out for up to
 *   four parts: more would not fit that area and need a denser layout first.
 */
export default function CertParts({ cert, variant }: { cert: Certification; variant: "capsule" | "panel" }) {
  const parts = partsOf(cert);
  return (
    <div className={`${styles.root} ${variant === "capsule" ? styles.capsule : styles.panel}`}>
      {variant === "capsule" && (
        <p className={styles.head}>
          <span>{cert.title}</span>
          <span className={styles.count}>{parts.length} parts</span>
        </p>
      )}
      <ol className={styles.cells} aria-label={`${cert.title}: ${parts.length} parts`}>
        {parts.map((part, i) => (
          <li key={part.title} className={styles.cell} style={{ "--i": i } as CSSProperties}>
            <span className={styles.top}>
              <Mark level={part.level} levels={part.levels} />
              <span className={styles.index} aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
            </span>
            <span className={styles.name}>
              {part.series ? (
                <>
                  <span className={styles.series}>{part.series}</span> {part.name}
                </>
              ) : (
                part.name
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
