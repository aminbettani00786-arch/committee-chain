import {
  createPublicClient,
  createWalletClient,
  custom,
  fallback,
  http,
  type PublicClient,
  type WalletClient,
} from "viem";
import { avalancheFuji } from "viem/chains";

export const FUJI_CHAIN_ID = 43113;
export const FUJI_HEX_CHAIN_ID = "0xa869";

export const COMMITTEE_ADDRESS = (process.env.NEXT_PUBLIC_COMMITTEE_ADDRESS ||
  "0xCC1C3906dC7417945ABFcC46eB6f05798D0c5372") as `0x${string}`;

export const DEFAULT_FUJI_RPC_URL = "https://api.avax-test.network/ext/bc/C/rpc";
export const FUJI_RPC_URL =
  process.env.NEXT_PUBLIC_FUJI_RPC_URL || DEFAULT_FUJI_RPC_URL;

const FALLBACK_RPC_ENDPOINTS = [
  FUJI_RPC_URL,
  DEFAULT_FUJI_RPC_URL,
  "https://avalanche-fuji-c-chain-rpc.publicnode.com",
  "https://rpc.ankr.com/avalanche_fuji",
];

const UNIQUE_RPC_URLS = Array.from(new Set(FALLBACK_RPC_ENDPOINTS));

export const SNOWTRACE_BASE_URL = "https://testnet.snowtrace.io";

export function getTxUrl(hash: string): string {
  return `${SNOWTRACE_BASE_URL}/tx/${hash}`;
}

export function getAddressUrl(address: string): string {
  return `${SNOWTRACE_BASE_URL}/address/${address}`;
}

export function truncateAddress(address: string): string {
  if (!address) return "";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatRpcErrorMessage(
  err: unknown,
  fallbackMessage = "Transaction failed"
): string {
  const errObj = err as {
    code?: number | string;
    shortMessage?: string;
    message?: string;
    details?: string;
    cause?: {
      code?: number | string;
      message?: string;
      details?: string;
      shortMessage?: string;
    };
  };
  const fullMsg = `${errObj?.shortMessage || ""} ${errObj?.message || ""} ${
    errObj?.details || ""
  } ${errObj?.cause?.shortMessage || ""} ${errObj?.cause?.message || ""} ${
    errObj?.cause?.details || ""
  } ${String(err || "")}`;

  if (
    errObj?.code === -32005 ||
    errObj?.code === "-32005" ||
    errObj?.cause?.code === -32005 ||
    errObj?.cause?.code === "-32005" ||
    /exceeds defined limit/i.test(fullMsg) ||
    /rate limit/i.test(fullMsg) ||
    /too many requests/i.test(fullMsg) ||
    /-32005/.test(fullMsg)
  ) {
    return "The network is busy. Please try again in a moment.";
  }

  return errObj?.shortMessage || errObj?.message || fallbackMessage;
}

let publicClientInstance: PublicClient | null = null;

export function getPublicClient(): PublicClient {
  if (!publicClientInstance) {
    const transports = UNIQUE_RPC_URLS.map((url) =>
      http(url, {
        retryCount: 3,
        retryDelay: 200, // base delay for exponential backoff (200ms * 2^count)
        timeout: 10_000,
      })
    );

    publicClientInstance = createPublicClient({
      chain: avalancheFuji,
      transport: fallback(transports, {
        retryCount: 3,
        retryDelay: 200,
      }),
    });
  }
  return publicClientInstance;
}

export function getWalletClient(): WalletClient | null {
  if (typeof window === "undefined" || !window.ethereum) {
    return null;
  }
  return createWalletClient({
    chain: avalancheFuji,
    transport: custom(window.ethereum),
  });
}

export async function switchToFuji(): Promise<boolean> {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("MetaMask or Web3 wallet not detected");
  }

  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: FUJI_HEX_CHAIN_ID }],
    });
    return true;
  } catch (switchError: unknown) {
    const err = switchError as {
      code?: number;
      data?: { originalError?: { code?: number } };
    };
    // 4902 indicates that the chain has not been added to MetaMask
    if (err.code === 4902 || err.data?.originalError?.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: FUJI_HEX_CHAIN_ID,
            chainName: "Avalanche Fuji Testnet",
            nativeCurrency: {
              name: "Avalanche",
              symbol: "AVAX",
              decimals: 18,
            },
            rpcUrls: UNIQUE_RPC_URLS,
            blockExplorerUrls: [SNOWTRACE_BASE_URL],
          },
        ],
      });
      return true;
    }
    throw switchError;
  }
}
