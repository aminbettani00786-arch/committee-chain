"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Navbar } from "@/components/Navbar";
import { useWallet } from "@/lib/useWallet";
import { COMMITTEE_ADDRESS, getAddressUrl } from "@/lib/client";
import { Logo } from "@/components/Logo";

interface FaqItem {
  question: string;
  answer: string;
}

const FAQS: FaqItem[] = [
  {
    question: "What is a committee?",
    answer:
      "It is a traditional rotating savings group known worldwide as a chit fund, tandas, pardna, or sou-sou. Friends take turns pooling money so each person receives a lump sum on their designated turn.",
  },
  {
    question: "What happens if someone doesn't pay?",
    answer:
      "When a round ends, anyone can click Close Round. If a member hasn't paid, the smart contract takes their share directly from their locked security deposit and credits it to the winner's pot automatically.",
  },
  {
    question: "Do I get my deposit back?",
    answer:
      "Yes. Once all rounds are finished and the committee status is Completed, every member who contributed in all their rounds can withdraw their security deposit in full with a single click.",
  },
  {
    question: "Which network does this use?",
    answer:
      "This version runs on the Avalanche Fuji testnet (Chain ID 43113) using testnet AVAX. You can get free testnet AVAX from any Avalanche Fuji faucet.",
  },
  {
    question: "Do I need a wallet?",
    answer:
      "Yes, you need a Web3 browser wallet like MetaMask configured for Avalanche Fuji testnet to sign transactions and hold your AVAX.",
  },
];

export default function LandingPage() {
  const router = useRouter();
  const { address, isFuji, isConnected, isConnecting, connect, switchNetwork } = useWallet();
  const [committeeNumber, setCommitteeNumber] = useState("");
  const [activeSection, setActiveSection] = useState<string>("overview");
  const [openFaqs, setOpenFaqs] = useState<Set<number>>(new Set([0]));

  const isClickScrollingRef = useRef(false);
  const clickTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const toggleFaq = (index: number) => {
    setOpenFaqs((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  // IntersectionObserver scroll-spy with exact rootMargin "-35% 0px -55% 0px"
  useEffect(() => {
    const sectionIds = ["overview", "how-it-works", "example", "why-deposit", "faq"];

    const observerCallback: IntersectionObserverCallback = (entries) => {
      if (isClickScrollingRef.current) return;

      for (const entry of entries) {
        if (entry.isIntersecting) {
          setActiveSection(entry.target.id);
        }
      }
    };

    const observer = new IntersectionObserver(observerCallback, {
      root: null,
      rootMargin: "-35% 0px -55% 0px",
      threshold: 0,
    });

    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    // Boundary checks: Top = overview, Bottom = faq
    const handleScrollBoundary = () => {
      if (isClickScrollingRef.current) return;

      const scrollY = window.scrollY;
      if (scrollY < 80) {
        setActiveSection("overview");
        return;
      }

      const isBottom =
        window.innerHeight + scrollY >= document.documentElement.scrollHeight - 60;
      if (isBottom) {
        setActiveSection("faq");
      }
    };

    window.addEventListener("scroll", handleScrollBoundary, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", handleScrollBoundary);
      if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
    };
  }, []);

  const handleSectionClick = (sectionId: string) => {
    // 1. Immediately set active state (no waiting for observer)
    setActiveSection(sectionId);

    // 2. Prevent observer from flickering during smooth scroll
    isClickScrollingRef.current = true;
    if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
    clickTimeoutRef.current = setTimeout(() => {
      isClickScrollingRef.current = false;
    }, 800);

    // 3. Disable smooth scroll when prefers-reduced-motion is set
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = prefersReducedMotion ? "auto" : "smooth";

    // 4. Smooth scroll to target section
    if (sectionId === "overview") {
      window.scrollTo({ top: 0, behavior });
    } else {
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior });
      }
    }
  };

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (committeeNumber.trim() !== "") {
      router.push(`/committee/${committeeNumber.trim()}`);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-cream text-ink">
      <Navbar
        address={address}
        isFuji={isFuji}
        isConnected={isConnected}
        isConnecting={isConnecting}
        connect={connect}
        switchNetwork={switchNetwork}
        activeSection={activeSection}
        onSectionClick={handleSectionClick}
      />

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-16 sm:py-20">
        {/* Section A: Hero (id="overview", scroll-mt-16) */}
        <section id="overview" className="mb-24 max-w-2xl scroll-mt-16">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal mb-4">
            Traditional rotating savings, enforced by smart contracts
          </p>
          <h1 className="font-heading text-4xl sm:text-5xl lg:text-6xl text-ink leading-[1.1] mb-6">
            Your committee, without the risk of someone running away with the money.
          </h1>
          <p className="text-lg text-muted-ink leading-relaxed mb-8">
            Pool money with friends in rotating rounds. One person collects the whole pot each round,
            and smart-contract deposits guarantee that nobody walks away early without paying their fair share.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-2">
            <Link
              href="/create"
              className="inline-flex justify-center items-center px-5 py-3 rounded-md bg-teal text-white font-medium text-sm btn-lift hover:bg-teal-hover transition duration-150 shadow-sm whitespace-nowrap"
            >
              Start a committee
            </Link>

            <form onSubmit={handleLookup} className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                placeholder="Committee number"
                value={committeeNumber}
                onChange={(e) => setCommitteeNumber(e.target.value)}
                className="w-44 px-3.5 py-2.5 rounded-md border border-warm bg-white text-ink text-sm placeholder:text-muted-ink/60 hover:border-teal transition-colors duration-150 focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-md border border-warm bg-white btn-lift hover:bg-warm-subtle hover:border-teal text-ink font-medium text-sm transition duration-150 cursor-pointer whitespace-nowrap"
              >
                View
              </button>
            </form>
          </div>
        </section>

        {/* Section B: How it works (id="how-it-works", scroll-mt-16) */}
        <section id="how-it-works" className="mb-24 pt-8 border-t border-warm scroll-mt-16">
          <div className="mb-10">
            <h2 className="font-heading text-2xl sm:text-3xl text-ink mb-2">How it works</h2>
            <p className="text-sm text-muted-ink">
              Three simple rules keep everyone honest and on track.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="border border-warm bg-white p-6 rounded-md card-hover transition-colors duration-150">
              <div className="w-8 h-8 rounded-full border border-warm flex items-center justify-center font-heading text-sm text-teal mb-4 bg-warm-subtle">
                1
              </div>
              <h3 className="font-heading text-lg text-ink mb-2">Join and deposit</h3>
              <p className="text-sm text-muted-ink leading-relaxed">
                Friends join the group and put down a refundable security deposit upfront.
              </p>
            </div>

            <div className="border border-warm bg-white p-6 rounded-md card-hover transition-colors duration-150">
              <div className="w-8 h-8 rounded-full border border-warm flex items-center justify-center font-heading text-sm text-teal mb-4 bg-warm-subtle">
                2
              </div>
              <h3 className="font-heading text-lg text-ink mb-2">Contribute every round</h3>
              <p className="text-sm text-muted-ink leading-relaxed">
                Everyone pays a fixed amount into the group pot each round before the timer expires.
              </p>
            </div>

            <div className="border border-warm bg-white p-6 rounded-md card-hover transition-colors duration-150">
              <div className="w-8 h-8 rounded-full border border-warm flex items-center justify-center font-heading text-sm text-teal mb-4 bg-warm-subtle">
                3
              </div>
              <h3 className="font-heading text-lg text-ink mb-2">Take turns winning</h3>
              <p className="text-sm text-muted-ink leading-relaxed">
                One member receives the full pot each round, until every member has had their turn.
              </p>
            </div>
          </div>
        </section>

        {/* Section C: Worked example (id="example", scroll-mt-16) */}
        <section id="example" className="mb-24 pt-8 border-t border-warm scroll-mt-16">
          <div className="mb-8">
            <h2 className="font-heading text-2xl sm:text-3xl text-ink mb-2">A quick example</h2>
            <p className="text-base text-muted-ink">
              4 friends, 0.1 AVAX each = 0.4 AVAX pot per round.
            </p>
          </div>

          <div className="border border-warm bg-white rounded-md overflow-hidden card-hover transition-colors duration-150">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-warm bg-warm-subtle text-xs text-muted-ink uppercase tracking-wider font-medium">
                    <th className="py-3 px-5">Round</th>
                    <th className="py-3 px-5">Each member pays</th>
                    <th className="py-3 px-5">Round winner</th>
                    <th className="py-3 px-5 text-right">Pot collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm text-ink">
                  <tr className="row-hover transition-colors duration-150">
                    <td className="py-3.5 px-5 font-medium">Round 1</td>
                    <td className="py-3.5 px-5 text-muted-ink">Alice, Bob, Charlie, Dave pay 0.1 AVAX</td>
                    <td className="py-3.5 px-5 text-teal font-medium">Alice</td>
                    <td className="py-3.5 px-5 text-right font-mono font-medium">0.4 AVAX</td>
                  </tr>
                  <tr className="row-hover transition-colors duration-150">
                    <td className="py-3.5 px-5 font-medium">Round 2</td>
                    <td className="py-3.5 px-5 text-muted-ink">Alice, Bob, Charlie, Dave pay 0.1 AVAX</td>
                    <td className="py-3.5 px-5 text-teal font-medium">Bob</td>
                    <td className="py-3.5 px-5 text-right font-mono font-medium">0.4 AVAX</td>
                  </tr>
                  <tr className="row-hover transition-colors duration-150">
                    <td className="py-3.5 px-5 font-medium">Round 3</td>
                    <td className="py-3.5 px-5 text-muted-ink">Alice, Bob, Charlie, Dave pay 0.1 AVAX</td>
                    <td className="py-3.5 px-5 text-teal font-medium">Charlie</td>
                    <td className="py-3.5 px-5 text-right font-mono font-medium">0.4 AVAX</td>
                  </tr>
                  <tr className="row-hover transition-colors duration-150">
                    <td className="py-3.5 px-5 font-medium">Round 4</td>
                    <td className="py-3.5 px-5 text-muted-ink">Alice, Bob, Charlie, Dave pay 0.1 AVAX</td>
                    <td className="py-3.5 px-5 text-teal font-medium">Dave</td>
                    <td className="py-3.5 px-5 text-right font-mono font-medium">0.4 AVAX</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="p-4 bg-warm-subtle/60 border-t border-warm text-xs text-muted-ink">
              When Round 4 concludes, all 4 friends reclaim their initial security deposit in full.
            </div>
          </div>
        </section>

        {/* Section D: Why the deposit? (id="why-deposit", scroll-mt-16) */}
        <section id="why-deposit" className="mb-24 pt-8 border-t border-warm scroll-mt-16">
          <div className="max-w-2xl">
            <h2 className="font-heading text-2xl sm:text-3xl text-ink mb-4">Why the deposit?</h2>
            <div className="border border-warm bg-white p-6 rounded-md space-y-3 text-sm leading-relaxed text-muted-ink card-hover transition-colors duration-150">
              <p className="text-ink font-medium">
                In traditional informal savings groups, the biggest risk is that whoever wins round 1 stops showing up for later rounds.
              </p>
              <p>
                To solve this, each member puts down a security deposit equal to the remaining rounds they still owe
                (contribution &times; remaining members).
              </p>
              <p>
                If someone defaults after winning, the smart contract automatically takes their missing share straight
                from their deposit so later winners still get the full pot. If you pay every round, you get every cent
                of your deposit back the moment the committee finishes.
              </p>
            </div>
          </div>
        </section>

        {/* Section E: FAQ (id="faq", scroll-mt-16) */}
        <section id="faq" className="mb-20 pt-8 border-t border-warm scroll-mt-16">
          <div className="mb-8">
            <h2 className="font-heading text-2xl sm:text-3xl text-ink mb-2">Frequently asked questions</h2>
            <p className="text-sm text-muted-ink">Straightforward answers about how the contract works.</p>
          </div>

          <div className="space-y-3 max-w-2xl">
            {FAQS.map((faq, index) => {
              const isOpen = openFaqs.has(index);
              return (
                <div
                  key={index}
                  className="border border-warm bg-white rounded-md card-hover transition-colors duration-150 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleFaq(index)}
                    className="w-full p-5 text-left flex items-center justify-between gap-4 cursor-pointer focus:outline-none"
                    aria-expanded={isOpen}
                  >
                    <span className="font-heading text-base text-ink font-medium">
                      {faq.question}
                    </span>
                    <span
                      className={`text-lg font-mono font-semibold px-2 py-0.5 rounded transition-transform duration-150 ${
                        isOpen ? "text-teal" : "text-muted-ink"
                      }`}
                    >
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-1 text-sm text-muted-ink leading-relaxed border-t border-warm/40">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Call to action banner */}
        <section className="mb-16 p-8 border border-warm bg-white rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-6 card-hover transition-colors duration-150">
          <div>
            <h3 className="font-heading text-xl text-ink mb-1">Ready to create a group?</h3>
            <p className="text-sm text-muted-ink">Takes less than a minute to set group size, round amount and time.</p>
          </div>
          <Link
            href="/create"
            className="px-5 py-2.5 rounded-md bg-teal text-white font-medium text-sm btn-lift hover:bg-teal-hover transition duration-150 inline-flex justify-center whitespace-nowrap shadow-sm"
          >
            Start a committee
          </Link>
        </section>
      </main>

      {/* Section F: Minimal Footer */}
      <footer className="border-t border-warm py-8 text-center text-xs text-muted-ink">
        <Logo size="sm" className="justify-center mb-3" />
        <p className="mb-1">Built on Avalanche Fuji testnet. Demo only.</p>
        <p>
          Contract address:{" "}
          <a
            href={getAddressUrl(COMMITTEE_ADDRESS)}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-ink hover:text-teal hover:underline transition-colors duration-150"
          >
            {COMMITTEE_ADDRESS}
          </a>
        </p>
      </footer>
    </div>
  );
}
