import { useRef, useState } from "react";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import Button from "@/components/ui/Button";
import Media from "@/components/ui/Media";
import { toast } from "@/components/ui/Toast";
import { apiError, fileAPI } from "@/lib/api";

/**
 * THE PHOTOGRAPHS — a cover and a gallery.
 *
 * The directory is looked at before it is read, so these two are the first
 * thing an owner fills in. Both save the moment a file is chosen: a
 * photograph that needs a second, forgotten press of a save button is a
 * photograph that never appears.
 *
 * `onChange(patch)` is the editor's immediate save for this page.
 */
export default function PageMediaEditor({ page, onChange }) {
  const coverInput = useRef(null);
  const galleryInput = useRef(null);
  const [busy, setBusy] = useState("");
  const gallery = Array.isArray(page.gallery_items) ? page.gallery_items : [];

  const uploadCover = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy("cover");
    try {
      const { data } = await fileAPI.upload(file);
      const url = data?.url || data?.file_url || "";
      if (!url) throw new Error("Upload did not return an image URL.");
      await onChange({ cover_url: url });
      toast.success("Cover photograph updated.");
    } catch (error) {
      toast.error(apiError(error, "Could not upload that cover."));
    } finally {
      setBusy("");
      if (coverInput.current) coverInput.current.value = "";
    }
  };

  const removeCover = async () => {
    setBusy("cover");
    try {
      await onChange({ cover_url: null });
      toast.success("Cover removed.");
    } catch (error) {
      toast.error(apiError(error, "Could not remove the cover."));
    } finally {
      setBusy("");
    }
  };

  const uploadGallery = async (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;
    setBusy("gallery");
    try {
      const { data } = await fileAPI.uploadMany(files);
      const added = (data?.files || []).filter((file) => file?.url).map((file) => ({ image_url: file.url }));
      const rejected = data?.rejected || [];
      if (added.length > 0) {
        await onChange({ gallery_items: [...gallery, ...added].slice(0, 30) });
        toast.success(`${added.length} photograph${added.length === 1 ? "" : "s"} added.`);
      }
      if (rejected.length > 0) {
        toast.error(`${rejected.length} file${rejected.length === 1 ? "" : "s"} could not be stored.`);
      }
    } catch (error) {
      toast.error(apiError(error, "Could not upload those photographs."));
    } finally {
      setBusy("");
      if (galleryInput.current) galleryInput.current.value = "";
    }
  };

  const removePhoto = async (index) => {
    setBusy(`remove-${index}`);
    try {
      await onChange({ gallery_items: gallery.filter((_, position) => position !== index) });
    } catch (error) {
      toast.error(apiError(error, "Could not remove that photograph."));
    } finally {
      setBusy("");
    }
  };

  const captionPhoto = async (index, caption) => {
    const current = gallery[index]?.caption || "";
    if (caption.trim() === current) return;
    setBusy(`caption-${index}`);
    try {
      await onChange({
        gallery_items: gallery.map((item, position) => (position === index ? { ...item, caption } : item)),
      });
    } catch (error) {
      toast.error(apiError(error, "Could not save that caption."));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-5">
      {/* ── the cover ── */}
      <div className="space-y-2">
        <h3 className="text-xs font-bold text-ink-1">Cover photograph</h3>
        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-edge-1 bg-surface-2">
          <Media
            src={page.cover_url}
            alt={`${page.name || "Business"} cover`}
            className="h-full w-full object-cover"
            fallback={
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-ink-4">
                <ImagePlus size={28} aria-hidden="true" />
                <span className="text-2xs">A wide photograph of the business, its work or its front</span>
              </div>
            }
          />
        </div>
        <input
          ref={coverInput}
          type="file"
          accept="image/*"
          onChange={uploadCover}
          className="hidden"
          aria-label="Upload cover photograph"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            icon={Camera}
            loading={busy === "cover"}
            onClick={() => coverInput.current?.click()}
          >
            {page.cover_url ? "Change cover" : "Upload cover"}
          </Button>
          {page.cover_url && (
            <Button type="button" size="sm" variant="ghost" icon={Trash2} disabled={busy === "cover"} onClick={removeCover}>
              Remove
            </Button>
          )}
        </div>
      </div>

      {/* ── the gallery ── */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-bold text-ink-1">Gallery</h3>
          <span className="text-2xs text-ink-4">{gallery.length} of 30</span>
        </div>
        {gallery.length > 0 && (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="page-gallery">
            {gallery.map((item, index) => (
              <li key={`${item.image_url}-${index}`} className="overflow-hidden rounded-xl border border-edge-1 bg-surface-0">
                <Media
                  src={item.image_url}
                  alt={item.caption || `Gallery photograph ${index + 1}`}
                  className="aspect-[4/3] w-full object-cover"
                  fallback={<div className="aspect-[4/3] bg-surface-2" />}
                />
                <div className="space-y-1 p-2">
                  <input
                    type="text"
                    defaultValue={item.caption || ""}
                    placeholder="Caption (optional)"
                    aria-label={`Caption for photograph ${index + 1}`}
                    onBlur={(event) => captionPhoto(index, event.target.value)}
                    className="w-full rounded-lg border border-edge-1 bg-surface-1 px-2 py-1 text-2xs text-ink-1"
                  />
                  <button
                    type="button"
                    onClick={() => removePhoto(index)}
                    disabled={busy === `remove-${index}`}
                    aria-label={`Remove photograph ${index + 1}`}
                    className="text-2xs font-bold text-red-700 disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={galleryInput}
          type="file"
          accept="image/*"
          multiple
          onChange={uploadGallery}
          className="hidden"
          aria-label="Upload gallery photographs"
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          icon={ImagePlus}
          loading={busy === "gallery"}
          disabled={gallery.length >= 30}
          onClick={() => galleryInput.current?.click()}
        >
          Add photographs
        </Button>
        <p className="text-2xs text-ink-4">
          Up to twelve at a time. These are the photographs customers see on the page and in the directory.
        </p>
      </div>
    </div>
  );
}
