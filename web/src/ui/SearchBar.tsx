import { useEffect } from "react";
import type { AutocompleteHit } from "../services/mapboxGeocode";

export type SearchSuggestion = AutocompleteHit;

type Props = {
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
  onSearch: () => void;
  suggestions?: SearchSuggestion[];
  onPickSuggestion?: (hit: SearchSuggestion) => void;
  suggestionsLoading?: boolean;
  /** When false, the suggestion list is never shown (e.g. after map-pick destination). */
  enableSuggestions?: boolean;
  /** When true, allow showing the suggestions list even when input is empty. */
  showSuggestionsWhenEmpty?: boolean;
  /** Focus / tap on the field (e.g. mobile): parent can clear value & suggestions for a fresh query. */
  onBeginEditing?: () => void;
  /** Blur: parent can hide suggestions (prevents “stuck” lists on load). */
  onEndEditing?: () => void;
  /** Escape: full dismiss (use when blur path intentionally keeps the list open). */
  onCancelSuggestions?: () => void;
  /** Collapse search to resting state (compact destination chip when a trip is loaded). */
  onDismiss?: () => void;
};

export function SearchBar({
  value,
  placeholder = "Where to?",
  onChange,
  onSearch,
  suggestions = [],
  onPickSuggestion,
  suggestionsLoading,
  enableSuggestions = true,
  showSuggestionsWhenEmpty = false,
  onBeginEditing,
  onEndEditing,
  onCancelSuggestions,
  onDismiss,
}: Props) {
  const t = value.trim();
  const hasListRows = suggestions.length > 0 || Boolean(suggestionsLoading && t.length >= 2);
  /** Keep list open for 0–1 chars on phone (recents) so the panel does not flash off between keystrokes. */
  const showList = Boolean(
    enableSuggestions &&
      onPickSuggestion &&
      hasListRows &&
      (t.length >= 2 || (showSuggestionsWhenEmpty && t.length <= 1))
  );

  useEffect(() => {
    if (!showList) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (onCancelSuggestions) onCancelSuggestions();
        else onEndEditing?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showList, onEndEditing, onCancelSuggestions]);

  return (
    <div className={`nav-search-wrap${showList ? " nav-search-wrap--list-open" : ""}`}>
      <form
        className="nav-search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch();
        }}
      >
        <span className="nav-search-icon" aria-hidden>
          ⌕
        </span>
        <input
          type="search"
          className="nav-search-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => {
            onBeginEditing?.();
            /* Keep the field where it is — iOS otherwise scrolls the focused input to the top. */
            const input = e.currentTarget;
            window.setTimeout(() => {
              input.scrollIntoView({ block: "nearest", inline: "nearest" });
            }, 0);
          }}
          onBlur={() => {
            // Allow taps on suggestion buttons without the input blur immediately
            // clearing the list (mobile browsers often blur before firing click).
            window.setTimeout(() => onEndEditing?.(), 220);
          }}
          placeholder={placeholder}
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Search destination"
          aria-expanded={showList}
          aria-controls="nav-search-suggestions"
        />
        {onDismiss ? (
          <button
            type="button"
            className="nav-search-dismiss"
            aria-label="Close search"
            title="Close"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDismiss();
            }}
          >
            <span aria-hidden>×</span>
          </button>
        ) : null}
      </form>
      {showList && (
        <ul id="nav-search-suggestions" className="nav-search-suggestions" role="listbox">
          {suggestionsLoading && t.length >= 2 && (
            <li className="nav-search-suggestion muted" role="option">
              Searching…
            </li>
          )}
          {suggestions.map((h) => (
            <li key={h.id} role="none">
              <button
                type="button"
                role="option"
                className={`nav-search-suggestion${h.featureType === "poi" ? " nav-search-suggestion--poi" : ""}`}
                onPointerDown={(e) => {
                  // Keep focus on input so the suggestion list doesn't disappear mid-tap.
                  e.preventDefault();
                }}
                onClick={() => onPickSuggestion?.(h)}
                disabled={suggestionsLoading && t.length >= 2}
              >
                <span className="nav-search-suggestion__primary">{h.placeName}</span>
                {h.secondary && (
                  <span className="nav-search-suggestion__secondary">{h.secondary}</span>
                )}
              </button>
            </li>
          ))}
          {!suggestionsLoading && suggestions.length === 0 && t.length >= 2 && (
            <li className="nav-search-suggestion muted" role="option">
              No matches
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
