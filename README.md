# Committee-Chain

> A trustless, decentralized adaptation of the traditional Pakistani "committee" (ROSCA / rotating savings group) built on Avalanche Fuji testnet.

---

## 🚀 Demo

- **Live app**: TBD
- **Contract address (Fuji)**: TBD
- **Snowtrace link**: TBD
- **Built for**: Avalanche Team1 x GDGoC GIKI Basecamp 2026 hackathon

---

## 📌 Problem

In traditional informal rotating savings and credit associations (popularly known as "kameti" or "committee" / "BC" in Pakistan):
- **Organizer Risk**: Organizers hold the entire pool of funds and can disappear or misappropriate the money.
- **Default Risk**: Members who collect the pot in early rounds may disappear or default on future payments.
- **Lack of Transparent Records**: Transactions are recorded on loose paper or trust, leading to disputes, lost ledgers, and zero accountability.

---

## 💡 Solution

**Committee-Chain** replaces informal social trust with verifiable blockchain mechanics:
- **No Custodian / Admin**: A smart contract holds and disburses the pool autonomously. No central organizer can touch member funds.
- **Collateral / Slash Mechanism**: Members commit a security deposit upfront that is slashed if a member defaults on a round contribution.
- **Restricted AI Agent**: An AI agent serves strictly as an educational assistant and a helper that can call the permissionless closeRound function when the round has ended, triggered on demand from the dashboard, having zero custody or privileged admin permissions.

---

## 🌐 Network Information

- **Network**: Avalanche Fuji Testnet
- **Chain ID**: `43113`
- **Native Currency**: AVAX

---

## 📁 Folder Structure

```text
committee-chain/
├── contracts/        # Foundry project (Solidity ^0.8.24, OpenZeppelin v5)
│   ├── src/          # Smart contract source files
│   ├── test/         # Foundry test suites
│   ├── script/       # Deployment and automation scripts
│   └── remappings.txt
└── web/              # Next.js frontend (App Router, TypeScript, Tailwind CSS)
    ├── app/          # App Router pages and routes
    ├── components/   # UI components
    └── public/       # Static assets
```

---

## 🚀 Setup

### 1. Smart Contracts (Foundry)

Ensure you have [Foundry](https://book.getfoundry.sh/) installed:

```bash
cd contracts
forge install OpenZeppelin/openzeppelin-contracts foundry-rs/forge-std
forge build
```

### 2. Frontend (Next.js)

Ensure you have [Node.js](https://nodejs.org/) (v18+) installed:

```bash
cd web
npm install
npm run dev
```

---

## ⚠️ Limitations

- **Testnet Only**: Designed and tested strictly for Avalanche Fuji testnet (Chain ID 43113); not suitable for mainnet production funds.
- **Payout order**: currently the order members joined. A shuffled order using demo-grade randomness (block.prevrandao, which validators can influence) may be added; production should use Chainlink VRF.
- **Unaudited**: The smart contracts are built for a hackathon demo and have not undergone a formal security audit.
