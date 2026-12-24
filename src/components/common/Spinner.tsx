import { Loader2 } from "lucide-react";

export function Spinner({ size = 12 }: { size?: number }) {
  return <Loader2 size={size} className="shrink-0 animate-spin" aria-hidden />;
}
