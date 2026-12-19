import { useId } from "react";
import { GlossaryHint } from "../../../../../../modules/ui/shared/glossary/GlossaryHint";
import type { AssetLibraryBuiltInFilter } from "../../../../../../modules/ui/shared/asset-library";
import type {
  AssetLibraryFilterValue,
  AssetLibraryFiltersState,
} from "../hooks/useAssetLibraryFeature";

interface AssetLibraryFiltersProps {
  readonly filters: AssetLibraryFiltersState;
  readonly onSearchTextChange: (value: string) => void;
  readonly onAssetTypeChange: (value: AssetLibraryFilterValue) => void;
  readonly onAssetFamilyChange: (value: AssetLibraryFilterValue) => void;
  readonly onLifecycleStatusChange: (value: AssetLibraryFilterValue) => void;
  readonly onBuiltInChange: (value: AssetLibraryBuiltInFilter) => void;
  readonly onPackIdChange: (value: AssetLibraryFilterValue) => void;
  readonly onSourceLayerChange: (value: AssetLibraryFilterValue) => void;
  readonly onCategoryIdChange: (value: AssetLibraryFilterValue) => void;
  readonly onRefresh: () => void;
  readonly isRefreshing: boolean;
}

const ASSET_TYPE_OPTIONS = [
  "adapter-binding",
  "data-source",
  "dataset",
  "document",
  "feature",
  "image",
  "model",
  "page",
  "policy",
  "prompt-template",
  "schema",
  "subsystem",
  "system",
  "test",
  "tool",
  "ui-component",
  "workflow",
  "workflow-step",
] as const;

const ASSET_FAMILY_OPTIONS = [
  "behavioral",
  "composition",
  "context",
  "resource-backed",
  "structural",
] as const;

const LIFECYCLE_STATUS_OPTIONS = [
  "archived",
  "deprecated",
  "draft",
  "failed-validation",
  "published",
  "validated",
] as const;

const SOURCE_LAYER_OPTIONS = [
  "system-default",
  "installed-pack",
  "imported-pack",
  "workspace-pack",
  "organization-override",
  "user-override",
  "custom",
] as const;

const CATEGORY_OPTIONS = [
  ["ui-structure", "UI Structure"],
  ["forms-fields", "Forms and Fields"],
  ["data-display", "Data Display"],
  ["state-messages", "State Messages"],
  ["page-feature-shells", "Page and Feature Shells"],
  ["workflow-system-shells", "Workflow and System Shells"],
] as const;

function formatLabel(value: string): string {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function AssetLibraryFilters({
  filters,
  onSearchTextChange,
  onAssetTypeChange,
  onAssetFamilyChange,
  onLifecycleStatusChange,
  onBuiltInChange,
  onPackIdChange,
  onSourceLayerChange,
  onCategoryIdChange,
  onRefresh,
  isRefreshing,
}: AssetLibraryFiltersProps) {
  const searchId = useId();
  const filtersId = useId();
  return (
    <form
      className="asset-library-toolbar"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={searchId}>Search assets</label>
          <GlossaryHint termId="assetSearchFilter" />
        </span>
        <input
          id={searchId}
          className="ui-input asset-library-toolbar__search"
          type="search"
          aria-label="Search assets"
          value={filters.searchText}
          placeholder="Search by name or summary"
          onInput={(event) => onSearchTextChange(event.currentTarget.value)}
        />
      </div>

      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={`${filtersId}-type`}>Type</label>
          <GlossaryHint termId="assetTypeFilter" />
        </span>
        <select
          id={`${filtersId}-type`}
          className="ui-input"
          value={filters.assetType}
          onChange={(event) => onAssetTypeChange(event.currentTarget.value)}
        >
          <option value="all">All types</option>
          {ASSET_TYPE_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {formatLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={`${filtersId}-family`}>Family</label>
          <GlossaryHint termId="assetFamilyFilter" />
        </span>
        <select
          id={`${filtersId}-family`}
          className="ui-input"
          value={filters.assetFamily}
          onChange={(event) => onAssetFamilyChange(event.currentTarget.value)}
        >
          <option value="all">All families</option>
          {ASSET_FAMILY_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {formatLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={`${filtersId}-status`}>Status</label>
          <GlossaryHint termId="assetStatusFilter" />
        </span>
        <select
          id={`${filtersId}-status`}
          className="ui-input"
          value={filters.lifecycleStatus}
          onChange={(event) =>
            onLifecycleStatusChange(event.currentTarget.value)
          }
        >
          <option value="all">All statuses</option>
          {LIFECYCLE_STATUS_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {formatLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={`${filtersId}-source`}>Source</label>
          <GlossaryHint termId="assetSourceFilter" />
        </span>
        <select
          id={`${filtersId}-source`}
          className="ui-input"
          value={filters.builtIn}
          onChange={(event) =>
            onBuiltInChange(
              event.currentTarget.value as AssetLibraryBuiltInFilter,
            )
          }
        >
          <option value="all">Built-in and custom</option>
          <option value="built-in">Built-in</option>
          <option value="custom">Custom</option>
        </select>
      </div>

      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={`${filtersId}-pack`}>Pack</label>
          <GlossaryHint termId="assetPackFilter" />
        </span>
        <select
          id={`${filtersId}-pack`}
          className="ui-input"
          value={filters.packId}
          onChange={(event) => onPackIdChange(event.currentTarget.value)}
        >
          <option value="all">All packs</option>
          <option value="system.foundation">System Foundation</option>
          <option value="custom">Custom assets</option>
        </select>
      </div>

      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={`${filtersId}-layer`}>Layer</label>
          <GlossaryHint termId="assetLayerFilter" />
        </span>
        <select
          id={`${filtersId}-layer`}
          className="ui-input"
          value={filters.sourceLayer}
          onChange={(event) => onSourceLayerChange(event.currentTarget.value)}
        >
          <option value="all">All layers</option>
          {SOURCE_LAYER_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option === "custom" ? "Custom" : formatLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="ui-stack ui-stack--sm">
        <span className="ui-label ui-glossary-term">
          <label htmlFor={`${filtersId}-category`}>Category</label>
          <GlossaryHint termId="assetCategoryFilter" />
        </span>
        <select
          id={`${filtersId}-category`}
          className="ui-input"
          value={filters.categoryId}
          onChange={(event) => onCategoryIdChange(event.currentTarget.value)}
        >
          <option value="all">All categories</option>
          {CATEGORY_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <button
        className="ui-button asset-library-toolbar__refresh"
        type="button"
        onClick={onRefresh}
        disabled={isRefreshing}
      >
        Refresh
      </button>
    </form>
  );
}
