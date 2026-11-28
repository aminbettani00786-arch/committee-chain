"use client";

import { useEffect, useState, useCallback, use, useSyncExternalStore } from "react";
import Link from "next/link";
import { formatEther, parseAbiItem } from "viem";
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
  truncateAddress,
  formatRpcErrorMessage,
} from "@/lib/client";
import { committeeAbi } from "@/lib/abi";

interface CommitteeData {
  creator: string;
  contributionAmount: bigint;
  depositAmount: bigint;
  maxMembers: bigint;
  roundDuration: bigint;
  currentRound: bigint;
  roundStart: bigint;
  status: number; // 0: Open, 1: Active, 2: Completed
  members: string[];
}

interface MemberStatus {
  address: string;
  hasPaid: boolean;
  deposit: bigint;
}

interface HistoryEvent {
  type: "Contributed" | "Defaulted" | "RoundClosed" | "MemberJoined";
  round?: number;
  member?: string;
  winner?: string;
  amount?: string;
  txHash: string;
  blockNumber: bigint;
}

function subscribeTimer(callback: () => void) {
  const timer = setInterval(callback, 1000);
  return () => clearInterval(timer);
}

function getTimerSnapshot() {
  return Math.floor(Date.now() / 1000);
}

function getTimerServerSnapshot() {
  return 0;
}

export default function CommitteeDashboard({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const isValidNumericId = /^\d+$/.test(resolvedParams.id || "");
  const committeeId = isValidNumericId ? BigInt(resolvedParams.id) : null;

  const {
    address,
    isFuji,
    isConnected,
    isConnecting,
    connect,
    switchNetwork,
  } = useWallet();

  const [committee, setCommittee] = useState<CommitteeData | null>(null);
  const [memberStatuses, setMemberStatuses] = useState<MemberStatus[]>([]);
  const [pendingWithdrawal, setPendingWithdrawal] = useState<bigint>(0n);
  const [events, setEvents] = useState<HistoryEvent[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionTxHash, setActionTxHash] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [isActionPending, setIsActionPending] = useState(false);

  const currentTime = useSyncExternalStore(
    subscribeTimer,
    getTimerSnapshot,
    getTimerServerSnapshot
  );

  const fetchCommitteeData = useCallback(async () => {
    if (committeeId === null) {
      setIsLoading(false);
      setErrorMessage("Invalid committee id.");
      return;
    }
    try {
      setErrorMessage(null);
      const publicClient = getPublicClient();

      const data = (await publicClient.readContract({
        address: COMMITTEE_ADDRESS,
        abi: committeeAbi,
        functionName: "getCommittee",
        args: [committeeId],
      })) as {
        creator: string;
        contributionAmount: bigint;
        depositAmount: bigint;
        maxMembers: bigint;
        roundDuration: bigint;
        currentRound: bigint;
        roundStart: bigint;
        status: number | bigint;
        members: readonly string[];
      };

      const commData: CommitteeData = {
        creator: data.creator,
        contributionAmount: data.contributionAmount,
        depositAmount: data.depositAmount,
        maxMembers: data.maxMembers,
        roundDuration: data.roundDuration,
        currentRound: data.currentRound,
        roundStart: data.roundStart,
        status: Number(data.status),
        members: [...data.members],
      };
      setCommittee(commData);

      if (commData.members.length > 0) {
        const statuses = await Promise.all(
          commData.members.map(async (m) => {
            const [paid, deposit] = await Promise.all([
              publicClient.readContract({
                address: COMMITTEE_ADDRESS,
                abi: committeeAbi,
                functionName: "hasPaid",
                args: [committeeId, commData.currentRound, m as `0x${string}`],
              }) as Promise<boolean>,
              publicClient.readContract({
                address: COMMITTEE_ADDRESS,
                abi: committeeAbi,
                functionName: "getDeposit",
                args: [committeeId, m as `0x${string}`],
              }) as Promise<bigint>,
            ]);
            return {
              address: m,
              hasPaid: paid,
              deposit,
            };
          })
        );
        setMemberStatuses(statuses);
      } else {
        setMemberStatuses([]);
      }

      if (address) {
        const pending = (await publicClient.readContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "pendingWithdrawals",
          args: [address as `0x${string}`],
        })) as bigint;
        setPendingWithdrawal(pending);
      }
    } catch (err: unknown) {
      console.error("Fetch committee error:", err);
      setErrorMessage(
        formatRpcErrorMessage(err, "Failed to load committee.")
      );
    } finally {
      setIsLoading(false);
    }
  }, [committeeId, address]);

  const fetchHistory = useCallback(async () => {
    if (committeeId === null) return;
    try {
      const publicClient = getPublicClient();

      const storageKey = `committee_creation_block_${committeeId.toString()}`;
      let startBlock: bigint | null = null;
      if (typeof window !== "undefined") {
        const stored = localStorage.getItem(storageKey);
        if (stored) {
          try {
            const parsed = BigInt(stored);
            if (parsed > 0n) startBlock = parsed;
          } catch {
            // invalid stored value
          }
        }
      }

      const currentBlock = await publicClient.getBlockNumber();

      if (startBlock === null) {
        // Fallback: look back at most 4000 blocks (~2 chunks) from current block, never block 0
        startBlock = currentBlock > 4000n ? currentBlock - 4000n : 1n;
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(storageKey, startBlock.toString());
          } catch {
            // ignore storage errors
          }
        }
      }

      const fromBlock = startBlock <= 0n ? 1n : startBlock;
      const toBlock = currentBlock >= fromBlock ? currentBlock : fromBlock;

      const CHUNK_SIZE = 2000n;
      const chunks: { from: bigint; to: bigint }[] = [];
      for (let b = fromBlock; b <= toBlock; b += CHUNK_SIZE) {
        const chunkTo = b + CHUNK_SIZE - 1n > toBlock ? toBlock : b + CHUNK_SIZE - 1n;
        chunks.push({ from: b, to: chunkTo });
      }

      const historyList: HistoryEvent[] = [];

      for (const chunk of chunks) {
        const [contributed, defaulted, roundClosed, memberJoined] =
          await Promise.all([
            publicClient.getLogs({
              address: COMMITTEE_ADDRESS,
              event: parseAbiItem(
                "event Contributed(uint256 indexed id, uint256 indexed round, address indexed member, uint256 amount)"
              ),
              args: { id: committeeId },
              fromBlock: chunk.from,
              toBlock: chunk.to,
            }),
            publicClient.getLogs({
              address: COMMITTEE_ADDRESS,
              event: parseAbiItem(
                "event Defaulted(uint256 indexed id, uint256 indexed round, address indexed member, uint256 amount)"
              ),
              args: { id: committeeId },
              fromBlock: chunk.from,
              toBlock: chunk.to,
            }),
            publicClient.getLogs({
              address: COMMITTEE_ADDRESS,
              event: parseAbiItem(
                "event RoundClosed(uint256 indexed id, uint256 indexed round, address indexed winner, uint256 amount)"
              ),
              args: { id: committeeId },
              fromBlock: chunk.from,
              toBlock: chunk.to,
            }),
            publicClient.getLogs({
              address: COMMITTEE_ADDRESS,
              event: parseAbiItem(
                "event MemberJoined(uint256 indexed id, address indexed member)"
              ),
              args: { id: committeeId },
              fromBlock: chunk.from,
              toBlock: chunk.to,
            }),
          ]);

        for (const log of contributed) {
          historyList.push({
            type: "Contributed",
            round: Number(log.args.round),
            member: log.args.member,
            amount: formatEther(log.args.amount || 0n),
            txHash: log.transactionHash,
            blockNumber: log.blockNumber || 0n,
          });
        }

        for (const log of defaulted) {
          historyList.push({
            type: "Defaulted",
            round: Number(log.args.round),
            member: log.args.member,
            amount: formatEther(log.args.amount || 0n),
            txHash: log.transactionHash,
            blockNumber: log.blockNumber || 0n,
          });
        }

        for (const log of roundClosed) {
          historyList.push({
            type: "RoundClosed",
            round: Number(log.args.round),
            winner: log.args.winner,
            amount: formatEther(log.args.amount || 0n),
            txHash: log.transactionHash,
            blockNumber: log.blockNumber || 0n,
          });
        }

        for (const log of memberJoined) {
          historyList.push({
            type: "MemberJoined",
            member: log.args.member,
            txHash: log.transactionHash,
            blockNumber: log.blockNumber || 0n,
          });
        }
      }

      historyList.sort((a, b) => (b.blockNumber > a.blockNumber ? 1 : -1));
      setEvents(historyList);
    } catch (err: unknown) {
      console.error("Fetch history error:", err);
    }
  }, [committeeId]);

  useEffect(() => {
    let isCancelled = false;

    const loadAll = async () => {
      await fetchCommitteeData();
      if (!isCancelled) {
        await fetchHistory();
      }
    };

    void loadAll();

    // Poll every 15 seconds, paused when tab is hidden
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) {
        return;
      }
      void loadAll();
    }, 15_000);

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        void loadAll();
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      isCancelled = true;
      clearInterval(interval);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [fetchCommitteeData, fetchHistory]);

  const handleAction = async (
    fnName: "joinCommittee" | "contribute" | "closeRound" | "withdraw" | "reclaimDeposit" | "leaveCommittee",
    value?: bigint
  ) => {
    setErrorMessage(null);
    setActionStatus(null);
    setActionTxHash(null);

    if (!isConnected || !address) {
      await connect();
      return;
    }
    if (!isFuji) {
      await switchNetwork();
      return;
    }
    if (committeeId === null) return;

    setErrorMessage(null);
    setActionTxHash(null);
    setIsActionPending(true);
    setActionStatus("Please confirm the transaction in MetaMask...");

    try {
      const walletClient = getWalletClient();
      if (!walletClient) throw new Error("Wallet not found");

      let hash: `0x${string}`;

      if (fnName === "withdraw") {
        hash = await walletClient.writeContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "withdraw",
          chain: avalancheFuji,
          account: address as `0x${string}`,
        });
      } else if (fnName === "joinCommittee") {
        hash = await walletClient.writeContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "joinCommittee",
          args: [committeeId],
          value: value || 0n,
          chain: avalancheFuji,
          account: address as `0x${string}`,
        });
      } else if (fnName === "leaveCommittee") {
        hash = await walletClient.writeContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "leaveCommittee",
          args: [committeeId],
          chain: avalancheFuji,
          account: address as `0x${string}`,
        });
      } else if (fnName === "contribute") {
        hash = await walletClient.writeContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "contribute",
          args: [committeeId],
          value: value || 0n,
          chain: avalancheFuji,
          account: address as `0x${string}`,
        });
      } else if (fnName === "closeRound") {
        hash = await walletClient.writeContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "closeRound",
          args: [committeeId],
          chain: avalancheFuji,
          account: address as `0x${string}`,
        });
      } else if (fnName === "reclaimDeposit") {
        hash = await walletClient.writeContract({
          address: COMMITTEE_ADDRESS,
          abi: committeeAbi,
          functionName: "reclaimDeposit",
          args: [committeeId],
          chain: avalancheFuji,
          account: address as `0x${string}`,
        });
      } else {
        throw new Error(`Unsupported action ${fnName}`);
      }

      setActionTxHash(hash);
      setActionStatus("Transaction broadcast. Waiting for block confirmation on Fuji...");

      const publicClient = getPublicClient();
      await publicClient.waitForTransactionReceipt({ hash });

      setActionStatus("Transaction confirmed!");
      await fetchCommitteeData();
      await fetchHistory();
    } catch (err: unknown) {
      console.error(`Action ${fnName} error:`, err);
      setActionStatus(null);
      setErrorMessage(
        formatRpcErrorMessage(err, `Failed to execute ${fnName}`)
      );
    } finally {
      setIsActionPending(false);
    }
  };

  const statusLabel =
    committee?.status === 0
      ? "Open"
      : committee?.status === 1
      ? "Active"
      : committee?.status === 2
      ? "Completed"
      : "Unknown";

  const isMember = address
    ? committee?.members.some(
        (m) => m.toLowerCase() === address.toLowerCase()
      )
    : false;

  const currentRoundIndex = Number(committee?.currentRound || 0);
  const currentWinner =
    committee?.members && committee.members.length > currentRoundIndex
      ? committee.members[currentRoundIndex]
      : null;

  const isCurrentUserWinner =
    currentWinner && address
      ? currentWinner.toLowerCase() === address.toLowerCase()
      : false;

  const currentUserPaid = address
    ? memberStatuses.find(
        (m) => m.address.toLowerCase() === address.toLowerCase()
      )?.hasPaid
    : false;

  const currentUserDeposit = address
    ? memberStatuses.find(
        (m) => m.address.toLowerCase() === address.toLowerCase()
      )?.deposit || 0n
    : 0n;

  // Countdown timer calculation
  const roundStartSec = Number(committee?.roundStart || 0);
  const roundDurationSec = Number(committee?.roundDuration || 0);
  const roundEndSec = roundStartSec + roundDurationSec;
  const timeLeftSec = Math.max(0, roundEndSec - currentTime);

  const roundMinutes = Math.floor(timeLeftSec / 60);
  const roundSeconds = timeLeftSec % 60;
  const timerFormatted = `${String(roundMinutes).padStart(2, "0")}:${String(
    roundSeconds
  ).padStart(2, "0")}`;

  const isRoundTimeEnded = committee?.status === 1 && timeLeftSec === 0;
  const allMembersPaid =
    memberStatuses.length > 0 &&
    memberStatuses.every((m) => m.hasPaid) &&
    committee?.status === 1;

  const canCloseRound =
    committee?.status === 1 && (isRoundTimeEnded || allMembersPaid);

  const paidMembersCount = memberStatuses.filter((m) => m.hasPaid).length;
  const collectedPotAvax = committee
    ? formatEther(committee.contributionAmount * BigInt(paidMembersCount))
    : "0";
  const fullPotAvax = committee
    ? formatEther(committee.contributionAmount * committee.maxMembers)
    : "0";

  // Step tracker steps
  const steps = [
    { id: 0, title: "Open", desc: "Joining & deposits" },
    { id: 1, title: "Active", desc: "Rounds in progress" },
    { id: 2, title: "Completed", desc: "Reclaim collateral" },
  ];

  if (committeeId === null) {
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
        <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-12 flex flex-col items-center justify-center text-center">
          <div className="p-8 rounded-md bg-white border border-warm max-w-md w-full">
            <h1 className="font-heading text-2xl text-ink mb-2">Invalid Committee ID</h1>
            <p className="text-xs text-muted-ink mb-6">
              &quot;{resolvedParams.id}&quot; is not a valid committee number. Please enter a valid positive number.
            </p>
            <Link
              href="/"
              className="inline-block px-4 py-2 rounded-md bg-teal text-white btn-lift hover:bg-teal-hover text-xs font-medium transition duration-150"
            >
              Back to Overview
            </Link>
          </div>
        </main>
      </div>
    );
  }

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

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-12">
        {/* Navigation Breadcrumb */}
        <Link
          href="/"
          className="text-xs font-medium text-muted-ink hover:text-teal hover:underline inline-flex items-center gap-1 mb-6 transition-colors duration-150"
        >
          &larr; Back to overview
        </Link>

        {/* Page Title & Status */}
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl sm:text-4xl text-ink">
              Committee #{resolvedParams.id}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {/* Status badge colours: Open = amber, Active = teal, Completed = grey */}
            <span
              className={`px-3 py-1 rounded-md text-xs font-medium border ${
                committee?.status === 0
                  ? "bg-[#FEF6E7] text-amber-accent border-amber-accent/30"
                  : committee?.status === 1
                  ? "bg-[#EBF4F3] text-teal border-teal/30"
                  : "bg-warm-subtle text-muted-ink border-warm"
              }`}
            >
              Status: {statusLabel}
            </span>

            <button
              onClick={() => {
                fetchCommitteeData();
                fetchHistory();
              }}
              disabled={isLoading}
              className="px-3 py-1 text-xs rounded-md bg-white border border-warm text-muted-ink hover:text-teal hover:border-teal btn-lift transition duration-150 cursor-pointer"
            >
              {isLoading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Step tracker: Open -> Active -> Completed */}
        {committee && (
          <div className="border border-warm bg-white p-4 sm:p-5 rounded-md mb-6">
            <div className="flex items-center justify-between">
              {steps.map((st, i) => {
                const isCurrent = committee.status === st.id;
                const isFinished = committee.status > st.id;

                return (
                  <div key={st.id} className="flex-1 flex items-center">
                    <div className="flex items-center gap-2 sm:gap-3">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium transition-colors duration-150 ${
                          isCurrent
                            ? "bg-teal text-white font-semibold"
                            : isFinished
                            ? "bg-[#EBF4F3] text-teal border border-teal/40 font-semibold"
                            : "bg-warm-subtle text-muted-ink border border-warm"
                        }`}
                      >
                        {isFinished ? "✓" : st.id + 1}
                      </div>
                      <div className="hidden sm:block text-left">
                        <div
                          className={`text-xs font-medium ${
                            isCurrent
                              ? "text-teal font-semibold"
                              : isFinished
                              ? "text-ink"
                              : "text-muted-ink"
                          }`}
                        >
                          {st.title}
                        </div>
                        <div className="text-[10px] text-muted-ink/80">{st.desc}</div>
                      </div>
                    </div>

                    {i < steps.length - 1 && (
                      <div
                        className={`flex-1 h-0.5 mx-3 sm:mx-6 transition-colors duration-150 ${
                          committee.status > st.id ? "bg-teal" : "bg-warm"
                        }`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* What happens next line */}
        {committee && (
          <div className="p-4 rounded-md bg-white border border-warm text-sm text-ink mb-8 leading-relaxed card-hover transition-colors duration-150">
            <span className="font-semibold text-teal mr-1.5">What happens next:</span>
            {committee.status === 0 && (
              <span>
                Share this committee number (#{resolvedParams.id}) with your friends. Once all {committee.maxMembers.toString()} members join and put down their deposit, Round 1 starts automatically.
              </span>
            )}
            {committee.status === 1 && (
              <span>
                {isCurrentUserWinner
                  ? `You are scheduled to receive the pot this round! When every member has contributed (or time expires), anyone can click Close Round to credit the pot to your balance.`
                  : `Round ${currentRoundIndex + 1} pot goes to ${truncateAddress(currentWinner || "")}. Each member must contribute ${formatEther(committee.contributionAmount)} AVAX before the timer runs out.`}
              </span>
            )}
            {committee.status === 2 && (
              <span>
                All rounds have completed. Members who kept up with their contributions can now click Reclaim Deposit below to withdraw their security deposit in full.
              </span>
            )}
          </div>
        )}

        {/* Error Notification */}
        {!actionStatus && errorMessage && (
          <div className="mb-6 p-4 rounded-md bg-[#FDF2F2] border border-[#F5C2C2] text-xs text-[#9B2C2C]">
            {errorMessage}
          </div>
        )}

        {/* Action Status Notification */}
        {actionStatus && (
          <div className="mb-6 p-4 rounded-md bg-[#EBF4F3] border border-teal/30 text-xs text-teal">
            <p className="font-medium">{actionStatus}</p>
            {actionTxHash && (
              <p className="mt-1">
                <a
                  href={getTxUrl(actionTxHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-mono hover:text-teal-hover"
                >
                  View on Snowtrace: {actionTxHash.slice(0, 10)}...{actionTxHash.slice(-8)}
                </a>
              </p>
            )}
          </div>
        )}

        {/* Loading state */}
        {isLoading && !committee && (
          <div className="py-20 text-center text-sm text-muted-ink">
            <p>Loading committee data from Avalanche Fuji...</p>
          </div>
        )}

        {/* Committee Not Found Empty State */}
        {!isLoading && !committee && errorMessage && (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="p-8 rounded-md bg-white border border-warm max-w-md w-full">
              <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-warm-subtle flex items-center justify-center text-muted-ink text-xl">
                #
              </div>
              <h2 className="font-heading text-xl text-ink mb-2">Committee Not Found</h2>
              <p className="text-xs text-muted-ink mb-6">
                Committee #{resolvedParams.id} could not be found on Avalanche Fuji.
              </p>
              <div className="flex items-center justify-center gap-3">
                <Link
                  href="/create"
                  className="px-4 py-2 rounded-md bg-teal text-white btn-lift hover:bg-teal-hover text-xs font-medium transition duration-150"
                >
                  Start a committee
                </Link>
                <Link
                  href="/"
                  className="px-4 py-2 rounded-md bg-white border border-warm text-muted-ink hover:text-teal text-xs font-medium transition duration-150"
                >
                  Back to Overview
                </Link>
              </div>
            </div>
          </div>
        )}

        {committee && (
          <div className="space-y-8">
            {/* Key Information Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-md bg-white border border-warm card-hover transition-colors duration-150">
                <div className="text-xs text-muted-ink mb-1">Current Round</div>
                <div className="font-heading text-xl text-ink">
                  {committee.status === 0
                    ? "Pending start"
                    : `Round ${currentRoundIndex + 1} of ${committee.maxMembers.toString()}`}
                </div>
                <div className="text-xs text-muted-ink mt-1">
                  {committee.status === 0
                    ? `${committee.members.length} of ${committee.maxMembers.toString()} joined`
                    : committee.status === 2
                    ? "All rounds finished"
                    : "In progress"}
                </div>
              </div>

              <div className="p-4 rounded-md bg-white border border-warm card-hover transition-colors duration-150">
                <div className="text-xs text-muted-ink mb-1">Round Timer</div>
                <div className="font-heading text-xl text-ink">
                  {committee.status === 1 ? (
                    allMembersPaid ? (
                      <span className="text-teal text-base font-sans font-medium">All paid</span>
                    ) : isRoundTimeEnded ? (
                      <span className="text-amber-accent text-base font-sans font-medium">Time up</span>
                    ) : (
                      <span className="font-mono">{timerFormatted}</span>
                    )
                  ) : (
                    "--:--"
                  )}
                </div>
                <div className="text-xs text-muted-ink mt-1">
                  {committee.status === 1
                    ? isRoundTimeEnded
                      ? "Ready to close"
                      : allMembersPaid
                      ? "Can close early"
                      : "Time remaining"
                    : "Not active"}
                </div>
              </div>

              <div className="p-4 rounded-md bg-white border border-warm card-hover transition-colors duration-150">
                <div className="text-xs text-muted-ink mb-1">Round Pot</div>
                <div className="font-heading text-xl text-ink">
                  {collectedPotAvax} <span className="text-xs font-sans text-muted-ink">AVAX</span>
                </div>
                <div className="text-xs text-muted-ink mt-1">
                  Full pot: {fullPotAvax} AVAX ({paidMembersCount}/{committee.maxMembers.toString()} paid)
                </div>
              </div>

              <div className="p-4 rounded-md bg-white border border-warm card-hover transition-colors duration-150">
                <div className="text-xs text-muted-ink mb-1">Round Winner</div>
                <div className="font-mono text-sm text-ink truncate mt-0.5">
                  {currentWinner ? (
                    <a
                      href={getAddressUrl(currentWinner)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline text-teal"
                    >
                      {truncateAddress(currentWinner)}
                    </a>
                  ) : (
                    "TBD"
                  )}
                </div>
                <div className="text-xs text-muted-ink mt-1">
                  {isCurrentUserWinner ? (
                    <span className="text-teal font-medium">Your turn to receive the pot</span>
                  ) : (
                    "Member turn"
                  )}
                </div>
              </div>
            </div>

            {/* Actions Section */}
            <div className="p-6 rounded-md bg-white border border-warm card-hover transition-colors duration-150">
              <h2 className="font-heading text-lg text-ink mb-3">Actions</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* Join */}
                <button
                  onClick={() => handleAction("joinCommittee", committee.depositAmount)}
                  disabled={
                    committee.status !== 0 ||
                    isMember ||
                    isActionPending ||
                    committee.members.length >= Number(committee.maxMembers)
                  }
                  className="p-3 rounded-md bg-teal text-white btn-lift hover:bg-teal-hover disabled:bg-warm-subtle disabled:text-muted-ink/50 text-left transition duration-150 cursor-pointer disabled:cursor-not-allowed"
                >
                  <div className="font-medium text-xs">Join committee</div>
                  <div className="text-[11px] font-mono opacity-80 mt-0.5">
                    Deposit: {formatEther(committee.depositAmount)} AVAX
                  </div>
                </button>

                {/* Contribute */}
                <button
                  onClick={() => handleAction("contribute", committee.contributionAmount)}
                  disabled={
                    committee.status !== 1 ||
                    !isMember ||
                    currentUserPaid ||
                    isRoundTimeEnded ||
                    isActionPending
                  }
                  className="p-3 rounded-md bg-teal text-white btn-lift hover:bg-teal-hover disabled:bg-warm-subtle disabled:text-muted-ink/50 text-left transition duration-150 cursor-pointer disabled:cursor-not-allowed"
                >
                  <div className="font-medium text-xs">
                    {currentUserPaid ? "Contributed ✓" : "Contribute"}
                  </div>
                  <div className="text-[11px] font-mono opacity-80 mt-0.5">
                    {formatEther(committee.contributionAmount)} AVAX
                  </div>
                </button>

                {/* Close Round */}
                <button
                  onClick={() => handleAction("closeRound")}
                  disabled={!canCloseRound || isActionPending}
                  className="p-3 rounded-md bg-ink text-white btn-lift hover:bg-black disabled:bg-warm-subtle disabled:text-muted-ink/50 text-left transition duration-150 cursor-pointer disabled:cursor-not-allowed"
                >
                  <div className="font-medium text-xs">Close round</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    {canCloseRound ? "Anyone can click" : "Waiting for timer / payments"}
                  </div>
                </button>

                {/* Withdraw */}
                <button
                  onClick={() => handleAction("withdraw")}
                  disabled={pendingWithdrawal <= 0n || isActionPending}
                  className="p-3 rounded-md bg-amber-accent text-white btn-lift hover:bg-amber-accent/90 disabled:bg-warm-subtle disabled:text-muted-ink/50 text-left transition duration-150 cursor-pointer disabled:cursor-not-allowed"
                >
                  <div className="font-medium text-xs">Withdraw pot</div>
                  <div className="text-[11px] font-mono opacity-80 mt-0.5">
                    Balance: {formatEther(pendingWithdrawal)} AVAX
                  </div>
                </button>
              </div>

              {/* Leave Committee Button for Open status */}
              {committee.status === 0 && isMember && (
                <div className="mt-5 pt-4 border-t border-warm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <span className="text-muted-ink">
                    Need to exit before the committee starts? Your security deposit of{" "}
                    <span className="font-mono text-ink font-semibold">
                      {formatEther(currentUserDeposit || committee.depositAmount)} AVAX
                    </span>{" "}
                    will be refunded to your wallet immediately.
                  </span>
                  <button
                    onClick={() => handleAction("leaveCommittee")}
                    disabled={isActionPending}
                    className="px-4 py-2 rounded-md bg-white border border-[#9B2C2C] text-[#9B2C2C] btn-lift hover:bg-[#FDF2F2] font-medium transition duration-150 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Leave committee
                  </button>
                </div>
              )}

              {/* Reclaim Deposit Button for Completed status */}
              {committee.status === 2 && isMember && currentUserDeposit > 0n && (
                <div className="mt-5 pt-4 border-t border-warm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <span className="text-muted-ink">
                    You have <span className="font-mono text-ink font-semibold">{formatEther(currentUserDeposit)} AVAX</span> remaining security deposit.
                  </span>
                  <button
                    onClick={() => handleAction("reclaimDeposit")}
                    disabled={isActionPending}
                    className="px-4 py-2 rounded-md bg-teal text-white btn-lift hover:bg-teal-hover font-medium transition duration-150 cursor-pointer disabled:opacity-50"
                  >
                    Reclaim deposit
                  </button>
                </div>
              )}
            </div>

            {/* Members List */}
            <div className="p-6 rounded-md bg-white border border-warm card-hover transition-colors duration-150">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-heading text-lg text-ink">
                  Members ({committee.members.length} of {committee.maxMembers.toString()})
                </h2>
                <span className="text-xs text-muted-ink">Order = Turn to win</span>
              </div>

              {memberStatuses.length === 0 ? (
                <p className="text-xs text-muted-ink py-4">No members have joined yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-warm text-muted-ink font-medium">
                        <th className="py-2.5 px-3">#</th>
                        <th className="py-2.5 px-3">Member</th>
                        <th className="py-2.5 px-3">Turn to win</th>
                        <th className="py-2.5 px-3">Round {currentRoundIndex + 1} status</th>
                        <th className="py-2.5 px-3 text-right">Deposit held</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-warm">
                      {memberStatuses.map((m, idx) => {
                        const isCurrentWinnerRow = idx === currentRoundIndex && committee.status === 1;
                        const isYou = address && m.address.toLowerCase() === address.toLowerCase();

                        return (
                          <tr
                            key={m.address}
                            className={`row-hover transition-colors duration-150 ${
                              isYou
                                ? "bg-[#FEFBF3] border-l-2 border-l-amber-accent"
                                : isCurrentWinnerRow
                                ? "bg-warm-subtle/70"
                                : ""
                            }`}
                          >
                            <td className="py-3 px-3 text-muted-ink">{idx + 1}</td>
                            <td className="py-3 px-3 font-mono">
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={getAddressUrl(m.address)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-teal hover:underline"
                                >
                                  {truncateAddress(m.address)}
                                </a>
                                {isYou && (
                                  <span className="inline-block px-1.5 py-0.5 rounded text-[10px] bg-[#FEF6E7] text-amber-accent border border-amber-accent/30 font-semibold font-sans">
                                    You
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-muted-ink">
                              Round {idx + 1}
                              {isCurrentWinnerRow && (
                                <span className="ml-2 inline-block px-1.5 py-0.2 rounded text-[10px] bg-[#EBF4F3] text-teal border border-teal/20 font-semibold">
                                  Current
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              {committee.status === 0 ? (
                                <span className="text-muted-ink">Waiting</span>
                              ) : m.hasPaid ? (
                                <span className="inline-block px-2 py-0.5 rounded text-[11px] font-medium bg-[#EBF4F3] text-teal border border-teal/20">
                                  Paid
                                </span>
                              ) : (
                                <span className="inline-block px-2 py-0.5 rounded text-[11px] font-medium bg-[#FEF6E7] text-amber-accent border border-amber-accent/30">
                                  Not paid
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-mono">
                              {formatEther(m.deposit)} AVAX
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* History Section */}
            <div className="p-6 rounded-md bg-white border border-warm card-hover transition-colors duration-150">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-heading text-lg text-ink">History</h2>
                <span className="text-xs text-muted-ink">On-chain transaction logs</span>
              </div>

              {events.length === 0 ? (
                <p className="text-xs text-muted-ink py-4">No events recorded yet for this committee.</p>
              ) : (
                <div className="divide-y divide-warm">
                  {events.map((ev, i) => (
                    <div
                      key={`${ev.txHash}-${i}`}
                      className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                            ev.type === "Contributed"
                              ? "bg-[#EBF4F3] text-teal border-teal/20"
                              : ev.type === "Defaulted"
                              ? "bg-[#FDF2F2] text-[#9B2C2C] border-[#F5C2C2]"
                              : ev.type === "RoundClosed"
                              ? "bg-warm-subtle text-ink border-warm"
                              : "bg-white text-muted-ink border-warm"
                          }`}
                        >
                          {ev.type}
                        </span>

                        <span className="text-ink">
                          {ev.type === "Contributed" && (
                            <>
                              Round {ev.round! + 1} payment of{" "}
                              <span className="font-mono font-medium">{ev.amount} AVAX</span> from{" "}
                              <span className="font-mono text-muted-ink">
                                {truncateAddress(ev.member || "")}
                              </span>
                            </>
                          )}
                          {ev.type === "Defaulted" && (
                            <>
                              Round {ev.round! + 1} default:{" "}
                              <span className="font-mono text-[#9B2C2C] font-medium">
                                {ev.amount} AVAX
                              </span>{" "}
                              taken from deposit of{" "}
                              <span className="font-mono text-muted-ink">
                                {truncateAddress(ev.member || "")}
                              </span>
                            </>
                          )}
                          {ev.type === "RoundClosed" && (
                            <>
                              Round {ev.round! + 1} closed. Winner{" "}
                              <span className="font-mono text-teal font-medium">
                                {truncateAddress(ev.winner || "")}
                              </span>{" "}
                              credited <span className="font-mono font-medium">{ev.amount} AVAX</span>
                            </>
                          )}
                          {ev.type === "MemberJoined" && (
                            <>
                              Member joined:{" "}
                              <span className="font-mono text-muted-ink">
                                {truncateAddress(ev.member || "")}
                              </span>
                            </>
                          )}
                        </span>
                      </div>

                      <a
                        href={getTxUrl(ev.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs text-teal hover:underline"
                      >
                        Tx: {ev.txHash.slice(0, 6)}...{ev.txHash.slice(-4)}
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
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
