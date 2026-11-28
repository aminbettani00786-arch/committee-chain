"use client";

import { useEffect, useState } from "react";
import { FUJI_CHAIN_ID, switchToFuji } from "./client";

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

export function useWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const initConnection = async () => {
      if (typeof window === "undefined" || !window.ethereum) return;
      try {
        const accounts = (await window.ethereum.request({
          method: "eth_accounts",
        })) as string[];

        if (!isMounted) return;
        if (accounts && accounts.length > 0) {
          setAddress(accounts[0]);
        } else {
          setAddress(null);
        }

        const chainIdHex = (await window.ethereum.request({
          method: "eth_chainId",
        })) as string;

        if (!isMounted) return;
        if (chainIdHex) {
          setChainId(parseInt(chainIdHex, 16));
        }
      } catch (err: unknown) {
        console.error("Failed to check wallet connection:", err);
      }
    };

    void initConnection();

    if (typeof window !== "undefined" && window.ethereum) {
      const handleAccountsChanged = (...args: unknown[]) => {
        const accounts = args[0] as string[];
        if (accounts && accounts.length > 0) {
          setAddress(accounts[0]);
        } else {
          setAddress(null);
        }
      };

      const handleChainChanged = (...args: unknown[]) => {
        const hexChain = args[0] as string;
        setChainId(parseInt(hexChain, 16));
      };

      window.ethereum.on?.("accountsChanged", handleAccountsChanged);
      window.ethereum.on?.("chainChanged", handleChainChanged);

      return () => {
        isMounted = false;
        window.ethereum?.removeListener?.("accountsChanged", handleAccountsChanged);
        window.ethereum?.removeListener?.("chainChanged", handleChainChanged);
      };
    }

    return () => {
      isMounted = false;
    };
  }, []);

  const connect = async () => {
    if (typeof window === "undefined" || !window.ethereum) {
      setError("Please install MetaMask to use this application.");
      return;
    }
    setIsConnecting(true);
    setError(null);
    try {
      const accounts = (await window.ethereum.request({
        method: "eth_requestAccounts",
      })) as string[];
      if (accounts && accounts.length > 0) {
        setAddress(accounts[0]);
      }
      const chainIdHex = (await window.ethereum.request({
        method: "eth_chainId",
      })) as string;
      const currentChainId = parseInt(chainIdHex, 16);
      setChainId(currentChainId);

      if (currentChainId !== FUJI_CHAIN_ID) {
        await switchToFuji();
        const updatedChainHex = (await window.ethereum.request({
          method: "eth_chainId",
        })) as string;
        setChainId(parseInt(updatedChainHex, 16));
      }
    } catch (err: unknown) {
      console.error("Connect error:", err);
      const errObj = err as { message?: string };
      setError(errObj?.message || "Failed to connect wallet");
    } finally {
      setIsConnecting(false);
    }
  };

  const switchNetwork = async () => {
    setError(null);
    try {
      await switchToFuji();
      if (typeof window !== "undefined" && window.ethereum) {
        const chainIdHex = (await window.ethereum.request({
          method: "eth_chainId",
        })) as string;
        setChainId(parseInt(chainIdHex, 16));
      }
    } catch (err: unknown) {
      console.error("Switch network error:", err);
      const errObj = err as { message?: string };
      setError(errObj?.message || "Failed to switch network");
    }
  };

  const isFuji = chainId === FUJI_CHAIN_ID;

  return {
    address,
    chainId,
    isFuji,
    isConnected: !!address,
    isConnecting,
    error,
    connect,
    switchNetwork,
  };
}
