import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SearchBar, type SearchSuggestion } from "../SearchBar";

const hit: SearchSuggestion = {
  id: "place-1",
  lngLat: [-89.5, 39.7],
  placeName: "Decatur, Illinois",
};

function renderSearchBar(patch: Partial<Parameters<typeof SearchBar>[0]> = {}) {
  return renderToStaticMarkup(createElement(SearchBar, {
    value: "",
    onChange: () => {},
    onSearch: () => {},
    suggestions: [],
    onPickSuggestion: () => {},
    showSuggestionsWhenEmpty: true,
    ...patch,
  }));
}

describe("SearchBar suggestion visibility", () => {
  it("does not leave an invisible empty suggestion list open", () => {
    const html = renderSearchBar();
    expect(html).not.toContain('class="nav-search-suggestions"');
    expect(html).toContain('aria-expanded="false"');
  });

  it("keeps the empty-query phone list open when recent rows exist", () => {
    const html = renderSearchBar({ suggestions: [hit] });
    expect(html).toContain('class="nav-search-suggestions"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Decatur, Illinois");
  });

  it("keeps the list open while a typed query is loading", () => {
    const html = renderSearchBar({ value: "sp", suggestionsLoading: true });
    expect(html).toContain("nav-search-suggestions");
    expect(html).toContain("Searching…");
  });

  it("collapses the list for a typed query with no rows after loading", () => {
    const html = renderSearchBar({ value: "sp", suggestionsLoading: false });
    expect(html).not.toContain('class="nav-search-suggestions"');
    expect(html).toContain('aria-expanded="false"');
  });
});
