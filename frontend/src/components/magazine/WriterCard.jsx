import { Link } from "react-router-dom";
import Media from "@/components/ui/Media";

/** A real contributor profile with facts from the creator API. */
export default function WriterCard({ creator, onFollow, busy = false, signedIn = false }) {
  const handle = creator.handle;
  return (
    <article className="flex h-full flex-col rounded-3xl border border-magazine-forest/15 bg-magazine-paper/75 p-4" data-testid="writer-card">
      <Link to={`/magazine/creators/${encodeURIComponent(handle)}`} className="flex items-center gap-3">
        <Media src={creator.avatar_url} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" fallback={<span className="grid h-14 w-14 place-items-center rounded-full bg-magazine-forest font-display text-2xl text-white">{(creator.name || "W")[0]}</span>} />
        <span className="min-w-0"><span className="block truncate font-display text-xl font-semibold">{creator.name || handle}</span><span className="block truncate text-2xs text-magazine-ink/80">@{handle} · {creator.contributor_category || "contributor"}</span></span>
      </Link>
      {creator.biography && <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-magazine-ink/80">{creator.biography}</p>}
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-2xs text-magazine-ink/80"><span>{creator.publications || 0} publication{(creator.publications || 0) === 1 ? "" : "s"}</span><span>{creator.followers || 0} follower{(creator.followers || 0) === 1 ? "" : "s"}</span></div>
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <Link to={`/magazine/creators/${encodeURIComponent(handle)}`} className="ds-cta-secondary min-h-11 !border-magazine-forest/25 !text-magazine-forest">View profile</Link>
        {signedIn ? <button type="button" onClick={() => onFollow(handle)} disabled={busy} aria-pressed={creator.following} className="min-h-11 rounded-full border border-magazine-forest/25 px-3 text-2xs font-bold text-magazine-forest disabled:opacity-50">{busy ? "Saving…" : creator.following ? "Following" : "Follow"}</button> : <Link to="/auth" state={{ from: "/magazine/writers" }} className="min-h-11 rounded-full border border-magazine-forest/25 px-3 py-2 text-2xs font-bold text-magazine-forest">Sign in to follow</Link>}
      </div>
    </article>
  );
}
