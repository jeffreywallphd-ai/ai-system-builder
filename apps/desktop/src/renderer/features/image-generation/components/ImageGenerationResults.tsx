import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { ModalDialog } from "../../../../../../../modules/ui/shared/components/ModalDialog";

import { LoadingSpinner } from "../../../components/ui/LoadingSpinner";
import type {
  ImageGenerationFinalizedAssetReference,
  ImageGenerationOutputReference,
  ImageGenerationSessionGeneration,
  ImageGenerationUiStatus,
} from "../hooks/useImageGenerationFeature";

function GeneratedPreview({
  src,
  label,
  style,
}: {
  src: string;
  label: string;
  style: CSSProperties;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const restoreTrigger = useRef(false);
  const [failed, setFailed] = useState<{ ownedFocus: boolean }>();
  const [maximized, setMaximized] = useState<string>();
  const [zoomFailed, setZoomFailed] = useState(false);

  // Keep the trigger mounted so the shared dialog can return focus on replacement.
  // Only the exact current image owns its decode state and expanded view.
  useLayoutEffect(() => {
    const previous = notice.current;
    restoreTrigger.current = !!previous && previous.ownerDocument.activeElement === previous;
    setFailed(undefined);
    setZoomFailed(false);
    setMaximized(undefined);
  }, [src]);

  // Wait for the shared dialog's focus cleanup. A different selection or modal wins.
  useEffect(() => {
    const restore = failed?.ownedFocus ?? restoreTrigger.current;
    restoreTrigger.current = false;
    const target = failed ? notice.current : trigger.current;
    if (restore && target && !target.closest("[inert]") &&
        target.ownerDocument.activeElement === target.ownerDocument.body) {
      target.focus();
    }
  }, [failed]);

  if (failed) {
    return <p ref={notice} role="alert" tabIndex={-1}>Image preview could not be loaded.</p>;
  }
  return (
    <>
      <button
        ref={trigger}
        className="image-generation-result-card__preview"
        type="button"
        onClick={() => setMaximized(src)}
      >
        <img
          key={src}
          src={src}
          alt={label}
          style={style}
          onError={event => setFailed({
            ownedFocus: maximized === src || event.currentTarget.ownerDocument.activeElement === trigger.current,
          })}
        />
      </button>
      {maximized === src ? (
        <ModalDialog
          open
          title="Generated image preview"
          closeLabel="Close preview"
          closeOnBackdrop
          onClose={() => setMaximized(undefined)}
          dialogClassName="image-generation-maximized__content"
          bodyClassName="image-generation-maximized__body"
        >
          {zoomFailed ? (
            <p role="alert">Image preview could not be loaded.</p>
          ) : (
            <img
              src={src}
              alt="Maximized generated result"
              onError={() => setZoomFailed(true)}
            />
          )}
        </ModalDialog>
      ) : null}
    </>
  );
}

export function ImageGenerationResults({
  outputs,
  finalizedAssets,
  sessionGallery = [],
  status,
  error,
  previewWidth,
  previewHeight,
  embedded = false,
}: {
  outputs: ImageGenerationOutputReference[];
  finalizedAssets: ImageGenerationFinalizedAssetReference[];
  sessionGallery?: ImageGenerationSessionGeneration[];
  status: ImageGenerationUiStatus;
  error?: string;
  previewWidth?: number;
  previewHeight?: number;
  embedded?: boolean;
}) {
  const isBusy =
    status === "starting" ||
    status === "queued" ||
    status === "running" ||
    status === "finalizing";
  const previewStyle =
    previewWidth && previewHeight
      ? {
          width: `${previewWidth}px`,
          height: `${previewHeight}px`,
          maxWidth: "100%",
          objectFit: "contain" as const,
        }
      : { maxWidth: "100%" };
  const renderAssetFigure = (
    asset: ImageGenerationFinalizedAssetReference,
    label: string,
  ) => (
    <figure
      key={`${asset.assetId}-${asset.artifactId}`}
      className="image-generation-result-card ui-stack ui-stack--xs"
    >
      {asset.previewUrl ? (
        <GeneratedPreview src={asset.previewUrl} label={label} style={previewStyle} />
      ) : (
        <p>
          {asset.previewStatus === "loading" ? (
            <>
              <LoadingSpinner label="Loading preview" /> Loading preview...
            </>
          ) : (
            `Preview unavailable${asset.previewError ? `: ${asset.previewError}` : ""}`
          )}
        </p>
      )}
      <figcaption>{label}</figcaption>
      <details>
        <summary>Developer details</summary>
        <p>Asset ID: {asset.assetId}</p>
        <p>Artifact ID: {asset.artifactId}</p>
        {asset.storageKey ? <p>Storage key: {asset.storageKey}</p> : null}
      </details>
    </figure>
  );

  const content = (
    <>
      {isBusy ? (
        <p role="status">
          <LoadingSpinner label="Generating image" />{" "}
          {status === "finalizing"
            ? "Finalizing generated images..."
            : "Generating image..."}
        </p>
      ) : null}
      {status === "failed" && error ? (
        <p className="ui-feedback ui-feedback--error">{error}</p>
      ) : null}
      {finalizedAssets.length > 0 ? (
        <div className="image-generation-current-result ui-stack ui-stack--sm">
          {finalizedAssets.map((asset) =>
            renderAssetFigure(asset, "Generated image"),
          )}
        </div>
      ) : (
        <p>No finalized generated images yet.</p>
      )}
      <section className="ui-stack ui-stack--sm" aria-label="Session gallery">
        <h3>Session Gallery</h3>
        {sessionGallery.length > 0 ? (
          <div className="image-generation-session-gallery" tabIndex={0}>
            {sessionGallery.map((generation) => (
              <article
                key={generation.id}
                className="image-generation-session-gallery__item ui-stack ui-stack--xs"
              >
                {generation.assets.map((asset) =>
                  renderAssetFigure(asset, "Previous generated image"),
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="ui-text-muted">
            Previous generations from this session will appear here.
          </p>
        )}
      </section>
      <details>
        <summary>ComfyUI diagnostics</summary>
        <ul>
          {outputs.map((o, i) => (
            <li key={i}>
              {o.fileName ?? "(file unknown)"} |{" "}
              {o.subfolder ?? "(subfolder unknown)"} |{" "}
              {o.engine ?? "(engine unknown)"} |{" "}
              {o.promptId ?? "(prompt id n/a)"}
            </li>
          ))}
        </ul>
      </details>
    </>
  );

  if (embedded) {
    return <div className="ui-stack ui-stack--sm">{content}</div>;
  }

  return (
    <section className="ui-panel ui-stack ui-stack--sm">
      <h2>Results</h2>
      {content}
    </section>
  );
}
