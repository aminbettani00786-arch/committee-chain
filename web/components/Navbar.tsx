"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { truncateAddress, getAddressUrl } from "@/lib/client";
import { Logo } from "@/components/Logo";

interface NavbarProps {
  address: string | null;
  isFuji: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  connect: () => void;
  switchNetwork: () => void;
  activeSection?: string;
  onSectionClick?: (sectionId: string) => void;
}

const NAV_ITEMS = [
  { id: "overview", label: "Overview" },
  { id: "how-it-works", label: "How it works" },
  { id: "example", label: "Example" },
  { id: "why-deposit", label: "Why deposit" },
  { id: "faq", label: "FAQ" },
];

export function Navbar({
  address,
  isFuji,
  isConnected,
  isConnecting,
  connect,
  switchNetwork,
  activeSection = "overview",
  onSectionClick,
}: NavbarProps) {
  const pathname = usePathname() || "/";

  const isHome = pathname === "/";
  const isCreate = pathname === "/create";
  const isCommittee = pathname.startsWith("/committee/");
  const committeeIdMatch = pathname.match(/\/committee\/([^\/]+)/);
  const currentCommitteeId = committeeIdMatch ? committeeIdMatch[1] : null;

  const handleNavClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string
  ) => {
    e.preventDefault();
    if (onSectionClick) {
      onSectionClick(sectionId);
    } else {
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const behavior = prefersReducedMotion ? "auto" : "smooth";

      if (sectionId === "overview") {
        window.scrollTo({ top: 0, behavior });
      } else {
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior });
        }
      }
    }
  };

  return (
    <header className="border-b border-[#E5DFD5] bg-[#FAF7F2] sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Brand */}
        <div className="flex items-center gap-8 shrink-0">
          <Link
            href="/"
            className="group inline-flex items-center transition-colors duration-150 whitespace-nowrap"
            title="CommitteeChain Home"
          >
            <Logo size="md" />
          </Link>

          {/* Navigation Links */}
          <nav className="hidden lg:flex items-center gap-6 text-sm h-16">
            {isHome ? (
              NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(e) => handleNavClick(e, item.id)}
                    className={`relative h-16 flex items-center px-1 text-sm whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                      isActive
                        ? "text-[#0F5C5A] font-semibold"
                        : "text-[#6B6862] font-normal hover:text-[#0F5C5A]"
                    }`}
                  >
                    {item.label}
                    {isActive && (
                      <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#0F5C5A] transition-all duration-150" />
                    )}
                  </a>
                );
              })
            ) : (
              <>
                <Link
                  href="/"
                  className="relative h-16 flex items-center px-1 text-sm whitespace-nowrap text-[#6B6862] font-normal hover:text-[#0F5C5A] transition-colors duration-150"
                >
                  Overview
                </Link>
                {isCreate && (
                  <span className="relative h-16 flex items-center px-1 text-sm whitespace-nowrap text-[#0F5C5A] font-semibold">
                    Create Committee
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#0F5C5A] transition-all duration-150" />
                  </span>
                )}
                {isCommittee && currentCommitteeId && (
                  <span className="relative h-16 flex items-center px-1 text-sm whitespace-nowrap text-[#0F5C5A] font-semibold">
                    Committee #{currentCommitteeId}
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#0F5C5A] transition-all duration-150" />
                  </span>
                )}
              </>
            )}
          </nav>
        </div>

        {/* Action Controls on the Right */}
        <div className="flex items-center gap-3 shrink-0">
          {!isCreate && (
            <Link
              href="/create"
              className="hidden sm:inline-flex px-3.5 py-1.5 text-xs font-medium rounded-md bg-white border border-[#0F5C5A] text-[#0F5C5A] hover:bg-[#0F5C5A] hover:text-white transition duration-150 whitespace-nowrap btn-lift shadow-sm"
            >
              Start a committee
            </Link>
          )}

          {isConnected && (
            <div className="flex items-center shrink-0">
              {isFuji ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#EBF4F3] text-[#0F5C5A] border border-[#0F5C5A]/20 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0F5C5A]" />
                  Fuji
                </span>
              ) : (
                <button
                  onClick={switchNetwork}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#FEF6E7] text-[#D98E04] border border-[#D98E04]/30 btn-lift hover:bg-[#FCEFD8] transition cursor-pointer whitespace-nowrap"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D98E04]" />
                  Switch to Fuji
                </button>
              )}
            </div>
          )}

          {!isConnected ? (
            <button
              onClick={connect}
              disabled={isConnecting}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#0F5C5A] text-white btn-lift hover:bg-[#0C4947] transition duration-150 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-sm"
            >
              {isConnecting ? "Connecting..." : "Connect Wallet"}
            </button>
          ) : (
            <a
              href={getAddressUrl(address || "")}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 text-xs font-mono rounded-md bg-white border border-[#E5DFD5] text-[#1C1B19] btn-lift hover:border-[#0F5C5A] hover:text-[#0F5C5A] hover:underline transition duration-150 whitespace-nowrap shadow-sm"
              title="View on Snowtrace"
            >
              {truncateAddress(address || "")}
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
