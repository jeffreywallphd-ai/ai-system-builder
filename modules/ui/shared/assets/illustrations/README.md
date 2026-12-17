> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Shared interface illustrations

## Redesigned Home

The six `home-*.webp` files package the text-free ImageGen illustrations
identified by the matching labels and original SHA-256 values in the
[approved visual guidance](../../../../../docs/operations/ui-redesign-plan.json).
The images use the original aspect ratio, a 1024-pixel long edge and WebP
quality 88. Together they occupy about 570 KiB. The dashboard layout test
pins the distributed files. Keep them in local shared CSS backgrounds on the
six real destination cards only. The controls and their accessible names
remain independent of visual art. Keep Managed Security a separate action.
Forced colors use the existing text controls and omit the backgrounds.

## Original artwork

These text-free SVG and PNG assets are retained illustration sources. The
desktop and thin-client page headers and Home workspace card no longer mount
them; those areas use current mini-dashboard data instead.

Do not restore route-level page-header art or a Home workspace hero without an
explicit replacement decision. If an illustration is reused elsewhere, keep it
presentation-only, responsive, text-free, and hidden from assistive technology.

The PNG artwork uses an alpha feather so its original canvas blends into host backgrounds. After replacing any PNG source, rerun `dev-tools/scripts/ui/feather_page_header_images.py`; the script removes the sampled navy canvas and softens every outer edge without regenerating or changing the illustration content.
