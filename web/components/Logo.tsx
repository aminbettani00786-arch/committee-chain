import React from "react";

interface LogoProps {
  className?: string;
  showText?: boolean;
  size?: "sm" | "md" | "lg";
}

export function LogoIcon({ className = "w-7 h-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="CommitteeChain Logo"
    >
      <defs>
        {/* Gradients for fintech depth */}
        <linearGradient id="tealGrad" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#146A67" />
          <stop offset="100%" stopColor="#0B4846" />
        </linearGradient>
        <linearGradient id="goldGrad" x1="16" y1="8" x2="28" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5A623" />
          <stop offset="100%" stopColor="#D98E04" />
        </linearGradient>
        <filter id="subtleShadow" x="0" y="0" width="36" height="36" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodColor="#0F5C5A" floodOpacity="0.18" />
        </filter>
      </defs>

      {/* Modern squircle badge background */}
      <rect width="36" height="36" rx="9" fill="url(#tealGrad)" />

      {/* Inner subtle alignment ring */}
      <circle
        cx="18"
        cy="18"
        r="10.5"
        stroke="#FFFFFF"
        strokeWidth="1.25"
        strokeDasharray="2 3"
        opacity="0.3"
      />

      {/* Rotating Interlocked Chain Links (Representing Rotating Savings Circle) */}
      <g filter="url(#subtleShadow)">
        {/* Link 1: Upper-left arc */}
        <path
          d="M13.5 11.5C14.8 10.2 16.3 9.5 18 9.5C21.8 9.5 24.8 12.2 25.5 15.8"
          stroke="#FAF7F2"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {/* Link 2: Bottom arc connecting members */}
        <path
          d="M25.5 19.8C24.5 23.2 21.5 25.8 18 25.8C14.2 25.8 11.2 23 10.5 19.4"
          stroke="#FAF7F2"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {/* Link 3: Golden returning sweep representing the pot payout */}
        <path
          d="M10.8 15.5C11.5 13.8 12.6 12.4 14 11.4"
          stroke="url(#goldGrad)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />

        {/* Member Node 1 (Standard Member - Pure White) */}
        <circle cx="11" cy="18" r="2.8" fill="#FAF7F2" stroke="#0B4846" strokeWidth="1" />

        {/* Member Node 2 (Standard Member - Pure White) */}
        <circle cx="25" cy="18" r="2.8" fill="#FAF7F2" stroke="#0B4846" strokeWidth="1" />

        {/* Member Node 3 (The Round Winner Node - Radiant Gold Pot) */}
        <circle cx="18" cy="9.5" r="3.2" fill="url(#goldGrad)" stroke="#FAF7F2" strokeWidth="1.2" />

        {/* Core Security Lock Dot in center */}
        <circle cx="18" cy="18" r="1.6" fill="#FAF7F2" opacity="0.9" />
      </g>
    </svg>
  );
}

export function Logo({
  className = "",
  showText = true,
  size = "md",
}: LogoProps) {
  const iconSize =
    size === "sm" ? "w-6 h-6" : size === "lg" ? "w-9 h-9" : "w-7 h-7";
  const textSize =
    size === "sm"
      ? "text-lg"
      : size === "lg"
      ? "text-2xl"
      : "text-xl";

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <LogoIcon className={`${iconSize} shrink-0 transition-transform duration-200 group-hover:scale-105`} />
      {showText && (
        <span className={`font-heading ${textSize} text-[#1C1B19] tracking-tight group-hover:text-[#0F5C5A] transition-colors duration-150 whitespace-nowrap`}>
          CommitteeChain
        </span>
      )}
    </div>
  );
}

export default Logo;
