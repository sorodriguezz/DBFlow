import { useId, useMemo } from "react";
import { Cpu, SquareTerminal } from "lucide-react";
import { BRAND_LOGOS, type Brand, type BrandLogo as Logo } from "../../lib/brandLogos";

/** The mark of who answers; without one, what kind of thing it is. */
export function BrandLogo({ brand, terminal = false, size = 16 }: { brand: Brand | null; terminal?: boolean; size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const logo: Logo | null = brand && BRAND_LOGOS[brand];
  // The ids of its gradients are the document's: two of one mark on screen would share them.
  const body = useMemo(() => logo?.body.replace(/\bid="|url\(#|href="#/g, (start) => `${start}${uid}-`) ?? "", [logo, uid]);
  if (!logo) {
    const Icon = terminal ? SquareTerminal : Cpu;
    return <Icon size={size} aria-hidden className="shrink-0" />;
  }
  return <svg width={size} height={size} viewBox={`0 0 ${logo.width} ${logo.height}`} fill="currentColor" aria-hidden className="shrink-0" dangerouslySetInnerHTML={{ __html: body }} />;
}
