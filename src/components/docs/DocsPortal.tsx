"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SMUDGE_SPLAT_PATH } from "@/components/splat-path";
import { DocsContent } from "./DocsContent";
import { DOC_PAGES, type DocPageId } from "./docs-data";

function isValidPageId(value: string): value is DocPageId {
  return DOC_PAGES.some((p) => p.id === value);
}

export function DocsPortal() {
  const [activeId, setActiveId] = useState<DocPageId>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  // Sync active section from URL hash on initial mount / back-forward navigation
  useEffect(() => {
    const applyHash = () => {
      const raw = window.location.hash.replace(/^#/, "");
      if (isValidPageId(raw)) {
        setActiveId(raw);
      }
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);

  // Keyboard shortcut Cmd/Ctrl+K for quick GitBook search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const selectPage = (id: DocPageId) => {
    setActiveId(id);
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setQuery("");
    window.history.replaceState(null, "", `#${id}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const activeIndex = DOC_PAGES.findIndex((p) => p.id === activeId);
  const activePage = DOC_PAGES[activeIndex] ?? DOC_PAGES[0];
  const prevPage = activeIndex > 0 ? DOC_PAGES[activeIndex - 1] : null;
  const nextPage = activeIndex < DOC_PAGES.length - 1 ? DOC_PAGES[activeIndex + 1] : null;

  const filteredPages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DOC_PAGES;
    return DOC_PAGES.filter(
      (page) =>
        page.title.toLowerCase().includes(q) ||
        page.subtitle.toLowerCase().includes(q) ||
        page.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [query]);

  return (
    <div className="min-h-screen w-full bg-black text-white">
      {/* Sticky GitBook Top Header */}
      <header className="sticky top-0 z-40 h-14 w-full border-b border-white/[0.08] bg-black/85 backdrop-blur-md">
        <div className="relative mx-auto flex h-full max-w-[1380px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Toggle documentation menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/10 text-[#9DA5C4] transition-colors hover:border-white/25 hover:text-white lg:hidden"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M3 5h14v1.5H3V5zm0 4.25h14v1.5H3v-1.5zm0 4.25h14V15H3v-1.5z"
                />
              </svg>
            </button>

            <Link
              href="/"
              className="flex cursor-pointer items-center gap-2.5 text-white transition-opacity hover:opacity-85"
            >
              <svg viewBox="0 0 256 230" className="h-auto w-[21px] text-white" aria-hidden="true">
                <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
              </svg>
              <span className="font-sans text-[16px] font-semibold tracking-[-0.02em]">
                Smudge
              </span>
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex w-full max-w-[190px] cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/[0.09] bg-[#07080D] px-3 py-1.5 font-sans text-[12.5px] text-[#848CA8] transition-colors hover:border-white/20 hover:text-[#CBD2EA] sm:absolute sm:left-1/2 sm:w-[320px] sm:max-w-none sm:-translate-x-1/2"
          >
            <span className="truncate">Search docs...</span>
            <kbd className="hidden rounded border border-white/10 px-1.5 py-0.5 font-mono text-[10px] text-[#6D7592] sm:inline-block">
              Ctrl K
            </kbd>
          </button>

          <div className="hidden w-[92px] sm:block" aria-hidden="true" />
        </div>
      </header>

      {/* Main 3-column GitBook Grid */}
      <div className="mx-auto grid max-w-[1380px] grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)_220px]">
        {/* Left Sidebar (Desktop) */}
        <aside className="hidden border-r border-white/[0.07] px-4 py-8 lg:sticky lg:top-14 lg:block lg:h-[calc(100vh-3.5rem)] lg:overflow-y-auto">
          <div className="mb-3 px-2.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[#666F8D]">
            Documentation
          </div>
          <nav aria-label="Documentation sidebar" className="space-y-1">
            {DOC_PAGES.map((page) => {
              const isActive = page.id === activeId;
              return (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => selectPage(page.id)}
                  className={`flex w-full cursor-pointer items-center rounded-lg px-2.5 py-2 text-left font-sans text-[13.5px] transition-colors ${
                    isActive
                      ? "bg-[#152046]/80 font-medium text-white"
                      : "text-[#8E96B4] hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  {page.sidebarTitle}
                </button>
              );
            })}
          </nav>

          <div className="mt-8 border-t border-white/[0.07] pt-5 px-2.5">
            <div className="mb-1 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#666F8D]">
              Endpoint
            </div>
            <div className="break-all font-mono text-[11.5px] text-[#9EB2F5]">
              https://smudge-chi.vercel.app/mcp
            </div>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              className="h-full w-[280px] border-r border-white/[0.09] bg-[#05060A] p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-5 flex items-center justify-between">
                <span className="font-mono text-[11.5px] uppercase tracking-[0.08em] text-[#7D86A4]">
                  Smudge Docs
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="cursor-pointer rounded-md border border-white/10 px-2 py-0.5 font-mono text-[11px] text-[#8E96B4]"
                >
                  Close
                </button>
              </div>
              <nav className="space-y-1">
                {DOC_PAGES.map((page) => {
                  const isActive = page.id === activeId;
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => selectPage(page.id)}
                      className={`flex w-full cursor-pointer items-center rounded-lg px-3 py-2 text-left font-sans text-[14px] transition-colors ${
                        isActive
                          ? "bg-[#152046]/80 font-medium text-white"
                          : "text-[#929AB8] hover:bg-white/[0.04] hover:text-white"
                      }`}
                    >
                      {page.sidebarTitle}
                    </button>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        {/* Center Article Column */}
        <main className="min-w-0 px-5 py-8 sm:px-10 sm:py-12">
          <div className="mx-auto max-w-[740px]">
            <div className="mb-3 flex items-center gap-2 font-mono text-[11.5px] text-[#737C9B]">
              <span>Smudge MCP</span>
              <span aria-hidden="true">/</span>
              <span className="text-[#AEB8DC]">{activePage.sidebarTitle}</span>
            </div>

            <h1 className="font-sans text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] text-white sm:text-[34px]">
              {activePage.title}
            </h1>
            <p className="mt-3 font-sans text-[15px] leading-[1.6] text-[#8E96B2] sm:text-[16px]">
              {activePage.subtitle}
            </p>

            <div className="mt-6 border-t border-white/[0.08] pt-2">
              <DocsContent pageId={activePage.id} />
            </div>

            {/* GitBook Footer Next / Previous Pagination */}
            <div className="mt-14 grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-6 sm:grid-cols-2">
              {prevPage ? (
                <button
                  type="button"
                  onClick={() => selectPage(prevPage.id)}
                  className="flex cursor-pointer flex-col items-start rounded-xl border border-white/[0.08] bg-[#06070B] p-4 text-left transition-colors hover:border-white/20"
                >
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6D7694]">
                    Previous
                  </span>
                  <span className="mt-1 font-sans text-[14.5px] font-medium text-white">
                    &larr; {prevPage.sidebarTitle}
                  </span>
                </button>
              ) : (
                <div />
              )}

              {nextPage ? (
                <button
                  type="button"
                  onClick={() => selectPage(nextPage.id)}
                  className="flex cursor-pointer flex-col items-end rounded-xl border border-white/[0.08] bg-[#06070B] p-4 text-right transition-colors hover:border-white/20"
                >
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6D7694]">
                    Next
                  </span>
                  <span className="mt-1 font-sans text-[14.5px] font-medium text-white">
                    {nextPage.sidebarTitle} &rarr;
                  </span>
                </button>
              ) : (
                <div />
              )}
            </div>
          </div>
        </main>

        {/* Right "On this page" TOC (Desktop XL) */}
        <aside className="hidden px-4 py-12 xl:sticky xl:top-14 xl:block xl:h-[calc(100vh-3.5rem)] xl:overflow-y-auto">
          <div className="mb-3 font-mono text-[11px] uppercase tracking-[0.08em] text-[#666F8D]">
            On this page
          </div>
          <ul className="space-y-2 border-l border-white/[0.08] pl-3">
            {activePage.headings.map((h) => (
              <li key={h.id}>
                <a
                  href={`#${h.id}`}
                  className="block font-sans text-[12.5px] leading-snug text-[#858EAD] transition-colors hover:text-white"
                >
                  {h.label}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {/* Quick Search Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-20 backdrop-blur-sm"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/[0.12] bg-[#090B12] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-white/[0.08] px-4 py-3">
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search sections, tools, or endpoints..."
                className="w-full bg-transparent font-sans text-[14px] text-white placeholder-[#68708E] focus:outline-none"
              />
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {filteredPages.length > 0 ? (
                filteredPages.map((page) => (
                  <button
                    key={page.id}
                    type="button"
                    onClick={() => selectPage(page.id)}
                    className="flex w-full cursor-pointer flex-col rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-white/[0.05]"
                  >
                    <span className="font-sans text-[13.5px] font-medium text-white">
                      {page.title}
                    </span>
                    <span className="mt-0.5 line-clamp-1 font-sans text-[12px] text-[#7D86A4]">
                      {page.subtitle}
                    </span>
                  </button>
                ))
              ) : (
                <div className="px-3 py-6 text-center font-mono text-[12px] text-[#68708E]">
                  No matching documentation pages.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
