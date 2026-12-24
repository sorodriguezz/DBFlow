import { useId, useMemo } from "react";
import type { BrandLogo } from "../../lib/icons/brandLogos";
import { scopeIds } from "../../lib/icons/scopeIds";

/**
 * A brand's mark. `fill="currentColor"` is for the parts that bring no colour of their own; the rest
 * set theirs and override it. The gradient ids inside are document-global, so each instance gets its
 * own: two on screen sharing one would lose their paint when the first unmounts.
 */
export function BrandGlyph({ logo, size = 14 }: { logo: BrandLogo; size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const body = useMemo(() => scopeIds(logo.body, uid), [logo, uid]);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${logo.width} ${logo.height}`}
      fill="currentColor"
      className="shrink-0"
      aria-hidden
      // The markup is the bundled logo set's (`lib/db/logos.ts`), never anything typed or fetched.
      dangerouslySetInnerHTML={{ __html: body }}
    />
  );
}
