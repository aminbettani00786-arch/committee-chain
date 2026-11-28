"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseEther, parseEventLogs } from "viem";
import { avalancheFuji } from "viem/chains";
import { Navbar } from "@/components/Navbar";
import { Logo } from "@/components/Logo";
import { useWallet } from "@/lib/useWallet";
import {
  COMMITTEE_ADDRESS,
  getPublicClient,
  getWalletClient,
  getTxUrl,
  getAddressUrl,
  formatRpcErrorMessage,
} from "@/lib/client";
import { committeeAbi } from "@/lib/abi";

export default function CreateCommitteePage() {
  const router = useRouter();
  const {
    address,
    isFuji,
    isConnected,
    isConnecting,
    connect,
    switchNetwork,
    error: walletError,
  } = useWallet();

  const [maxMembers, setMaxMembers] = useState("3");
  const [contributionAmount, setContributionAmount] = useState("0.1");
  const [roundDurationMinutes, setRoundDurationMinutes] = useState("5");
  const [activeField, setActiveField] = useState<"members" | "contribution" | "duration" | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const numMembers = parseInt(maxMembers, 10) || 0;
  const numContribution = parseFloat(contributionAmount) || 0;
  const numDuration = parseFloat(roundDurationMinutes) || 0;

  const depositValue =
    numMembers >= 2 && numContribution > 0
      ? (numContribution * (numMembers - 1)).toFixed(4)
      : "0";

  const friendCount = Math.max(0, numMembers - 1);
  const summarySentence =
    numMembers >= 2 && numContribution > 0 && numDuration > 0
      ? `You and ${friendCount} ${friendCount === 1 ? "friend" : "friends"}, ${contributionAmount} AVAX each round, ${roundDurationMinutes} ${
          numDuration === 1 ? "minute" : "minutes"
        } per round. Each member must deposit ${depositValue} AVAX to join.`
      : "Fill in the details above to see the summary.";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setTxHash(null);
    setStatusMessage(null);

    if (!isConnected || !address) {
      await connect();
      return;
    }

    if (!isFuji) {
      await switchNetwork();
      return;
    }

    if (numMembers < 2) {
      setFormError("Minimum 2 members required.");
      return;
    }

    if (numContribution <= 0) {
      setFormError("Contribution amount must be greater than 0.");
      return;
    }

    if (numDuration <= 0) {
      setFormError("Round duration must be greater than 0 minutes.");
      return;
    }

    const durationSeconds = BigInt(Math.floor(numDuration * 60));
    const contributionWei = parseEther(contributionAmount);

    try {
      setIsSubmitting(true);
      setStatusMessage("Preparing transaction...");

      const walletClient = getWalletClient();
      if (!walletClient) {
        throw new Error("Wallet not found. Please check MetaMask.");
      }

      setStatusMessage("Please confirm transaction in your wallet...");
      const hash = await walletClient.writeContract({
        address: COMMITTEE_ADDRESS,
        abi: committeeAbi,
        functionName: "createCommittee",
        args: [BigInt(numMembers), contributionWei, durationSeconds],
        chain: avalancheFuji,
        account: address as `0x${string}`,
      });

      setTxHash(hash);
      setStatusMessage("Transaction broadcast! Waiting for confirmation on Avalanche Fuji...");

      const publicClient = getPublicClient();
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      setStatusMessage("Confirmed! Looking up your committee number...");

      const logs = parseEventLogs({
        abi: committeeAbi,
        eventName: "CommitteeCreated",
        logs: receipt.logs,
      });

      let newId: bigint | null = null;
      if (logs && logs.length > 0) {
        newId = logs[0].args.id;
      } else {
        const total = (await publicClient.readContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "committeeCount",
        })) as bigint;
        if (total > 0n) {
          newId = total - 1n;
        }
      }

      const committeeIdToSave = newId !== null ? newId.toString() : "0";
      if (typeof window !== "undefined" && receipt?.blockNumber) {
        try {
          localStorage.setItem(
            `committee_creation_block_${committeeIdToSave}`,
            receipt.blockNumber.toString()
          );
        } catch (storageErr) {
          console.error("Failed to store creation block in localStorage", storageErr);
        }
      }

      if (newId !== null) {
        setStatusMessage(`Committee #${newId.toString()} created! Opening dashboard...`);
        router.push(`/committee/${newId.toString()}`);
      } else {
        setStatusMessage("Committee created! Opening dashboard...");
        router.push("/committee/0");
      }
    } catch (err: unknown) {
      console.error("Create error:", err);
      setStatusMessage(null);
      setFormError(formatRpcErrorMessage(err, "Failed to create committee."));
    } finally {
      setIsSubmitting(false);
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
      />

      <main className="flex-1 max-w-xl w-full mx-auto px-6 py-12">
        <Link
          href="/"
          className="text-xs font-medium text-muted-ink hover:text-teal hover:underline inline-flex items-center gap-1 mb-6 transition-colors duration-150"
        >
          &larr; Back to overview
        </Link>

        <div className="mb-8">
          <h1 className="font-heading text-3xl sm:text-4xl text-ink mb-2">
            Start a committee
          </h1>
          <p className="text-sm text-muted-ink">
            Set the rules for your group. Once created, you and your friends will each deposit collateral and begin round 1.
          </p>
        </div>

        {!statusMessage && (walletError || formError) && (
          <div className="mb-6 p-4 rounded-md bg-[#FDF2F2] border border-[#F5C2C2] text-xs text-[#9B2C2C]">
            {walletError || formError}
          </div>
        )}

        {statusMessage && (
          <div className="mb-6 p-4 rounded-md bg-[#EBF4F3] border border-teal/30 text-xs text-teal">
            <p className="font-medium">{statusMessage}</p>
            {txHash && (
              <p className="mt-1">
                <a
                  href={getTxUrl(txHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-mono hover:text-teal-hover"
                >
                  View on Snowtrace: {txHash.slice(0, 10)}...{txHash.slice(-8)}
                </a>
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleCreate} className="border border-warm bg-white p-6 sm:p-8 rounded-md space-y-6">
          {/* Field 1: Members */}
          <div
            className={`transition-all duration-150 pl-3 -ml-3 rounded-l-sm ${
              activeField === "members" ? "border-l-4 border-l-teal" : "border-l-4 border-l-transparent"
            }`}
          >
            <label
              className={`block text-sm font-medium mb-1 transition-colors duration-150 ${
                activeField === "members" ? "text-teal font-semibold" : "text-ink"
              }`}
            >
              Group size (including you)
            </label>
            <input
              type="number"
              min="2"
              max="50"
              required
              value={maxMembers}
              onFocus={() => setActiveField("members")}
              onBlur={() => setActiveField(null)}
              onChange={(e) => setMaxMembers(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-md border bg-white text-ink text-sm transition-colors duration-150 focus:outline-none ${
                activeField === "members" ? "border-teal" : "border-warm hover:border-teal/70"
              }`}
            />
            <p className="mt-1 text-xs text-muted-ink">
              The total number of people in this committee, including you. Must be at least 2.
            </p>
          </div>

          {/* Field 2: Contribution */}
          <div
            className={`transition-all duration-150 pl-3 -ml-3 rounded-l-sm ${
              activeField === "contribution" ? "border-l-4 border-l-teal" : "border-l-4 border-l-transparent"
            }`}
          >
            <label
              className={`block text-sm font-medium mb-1 transition-colors duration-150 ${
                activeField === "contribution" ? "text-teal font-semibold" : "text-ink"
              }`}
            >
              Contribution per round (in AVAX)
            </label>
            <input
              type="text"
              pattern="^[0-9]*\.?[0-9]+$"
              required
              value={contributionAmount}
              onFocus={() => setActiveField("contribution")}
              onBlur={() => setActiveField(null)}
              onChange={(e) => setContributionAmount(e.target.value)}
              placeholder="0.1"
              className={`w-full px-3.5 py-2.5 rounded-md border bg-white text-ink text-sm font-mono transition-colors duration-150 focus:outline-none ${
                activeField === "contribution" ? "border-teal" : "border-warm hover:border-teal/70"
              }`}
            />
            <p className="mt-1 text-xs text-muted-ink">
              How much each person contributes in each round. The round winner collects this multiplied by the number of members.
            </p>
          </div>

          {/* Field 3: Duration */}
          <div
            className={`transition-all duration-150 pl-3 -ml-3 rounded-l-sm ${
              activeField === "duration" ? "border-l-4 border-l-teal" : "border-l-4 border-l-transparent"
            }`}
          >
            <label
              className={`block text-sm font-medium mb-1 transition-colors duration-150 ${
                activeField === "duration" ? "text-teal font-semibold" : "text-ink"
              }`}
            >
              Round duration (in minutes)
            </label>
            <input
              type="number"
              min="1"
              step="1"
              required
              value={roundDurationMinutes}
              onFocus={() => setActiveField("duration")}
              onBlur={() => setActiveField(null)}
              onChange={(e) => setRoundDurationMinutes(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-md border bg-white text-ink text-sm transition-colors duration-150 focus:outline-none ${
                activeField === "duration" ? "border-teal" : "border-warm hover:border-teal/70"
              }`}
            />
            <p className="mt-1 text-xs text-muted-ink">
              How long each round stays open for contributions before it can be closed.
            </p>
          </div>

          {/* Short summary sentence above button */}
          <div className="p-4 rounded-md bg-warm-subtle border border-warm text-xs text-ink leading-relaxed">
            <span className="font-semibold block text-muted-ink uppercase text-[10px] tracking-wider mb-1">
              Summary
            </span>
            <p className="font-medium text-ink">{summarySentence}</p>
          </div>

          {!isConnected ? (
            <button
              type="button"
              onClick={connect}
              disabled={isConnecting}
              className="w-full py-3 px-4 rounded-md bg-teal text-white font-medium text-sm btn-lift hover:bg-teal-hover transition duration-150 cursor-pointer disabled:opacity-50"
            >
              {isConnecting ? "Connecting wallet..." : "Connect wallet to create"}
            </button>
          ) : !isFuji ? (
            <button
              type="button"
              onClick={switchNetwork}
              className="w-full py-3 px-4 rounded-md bg-amber-accent text-white font-medium text-sm btn-lift hover:bg-amber-accent/90 transition duration-150 cursor-pointer"
            >
              Switch MetaMask to Avalanche Fuji
            </button>
          ) : (
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-md bg-teal text-white font-medium text-sm btn-lift hover:bg-teal-hover transition duration-150 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  Creating committee...
                </>
              ) : (
                "Create committee"
              )}
            </button>
          )}
        </form>
      </main>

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
