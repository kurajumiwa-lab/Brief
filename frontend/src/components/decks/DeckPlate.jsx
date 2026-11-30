import { useEffect, useState } from "react";
import { BookOpen, Megaphone, Ruler } from "lucide-react";
import Media from "@/components/ui/Media";
import { TOPICS } from "@/lib/marketingDecks";

const PLATES = {
  article: [BookOpen, "bg-emerald-950 text-amber-50"],
  spec: [Ruler, "bg-stone-200 text-teal-950"],
  feature: [Megaphone, "bg-purple-950 text-orange-100"],
};

/** Bundled editions use static URLs. A member's file never leaves the browser. */
export function useAssetUrl(asset) {
  const [entry, setEntry] = useState(null);
  useEffect(() => {
    if (!(asset instanceof Blob)) return;
    const url = URL.createObjectURL(asset);
    setEntry({ asset, url });
    return () => URL.revokeObjectURL(url);
  }, [asset]);
  return typeof asset === "string" ? asset : entry && entry.asset === asset ? entry.url : null;
}

export default function DeckPlate({ category, image, title, reader = false }) {
  const url = useAssetUrl(image);
  const [Icon, colors] = PLATES[category];
  return (
    <div className="aspect-video w-full overflow-hidden bg-surface-2">
      <Media src={url} alt={reader ? `Slide preview: ${title}` : ""} loading={reader ? "eager" : "lazy"}
        draggable={false} className="h-full w-full object-contain"
        fallback={
          <div aria-hidden="true" className={`flex h-full flex-col justify-between p-4 sm:p-5 ${colors}`}>
            <span className="flex items-center justify-between border-b border-current/30 pb-1 font-mono text-micro uppercase tracking-wider">
              {reader ? "Text preview" : "Presentation"}<Icon size={15} />
            </span>
            <span className={`line-clamp-2 break-words font-serif leading-tight ${reader ? "text-2xl sm:text-3xl" : "text-xl"}`}>{title}</span>
            <span className="font-mono text-micro uppercase tracking-wider">{TOPICS[category].label}</span>
          </div>
        }
      />
    </div>
  );
}
