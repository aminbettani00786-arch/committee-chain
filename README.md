# CommitteeChain

A trustless rotating savings group (ROSCA) on Avalanche. Friends pool money
every round, and one member takes the whole pot, until everyone has had a
turn. A smart contract replaces the organizer, and security deposits stop
anyone from running away with the money.

Rotating savings groups are used all over the world: "committee" or "BC" in
Pakistan and India, "tanda" in Mexico, "susu" in West Africa, "paluwagan" in
the Philippines, "sou-sou" in the Caribbean. They run on trust, and the
biggest risk is the organizer or a member disappearing with the pot.
CommitteeChain removes that risk with code.

**Status:** testnet demo on Avalanche Fuji. No real money is involved.

## Links
- Live demo: TODO
- Contract address (Avalanche Fuji): `0xCC1C3906dC7417945ABFcC46eB6f05798D0c5372`
- Snowtrace: https://testnet.snowtrace.io/address/0xCC1C3906dC7417945ABFcC46eB6f05798D0c5372

## How it works
1. A member creates a committee: group size, contribution per round and
   round duration.
2. Each member joins by putting in a refundable security deposit
   (deposit = contribution x (group size - 1)).
3. Every round, each member contributes the fixed amount.
4. When everyone has paid, or the round timer ends, the round is closed and
   one member receives the whole pot. The order of winners is the order in
   which members joined.
5. If someone stops paying, their deposit covers their share, so the others
   still receive the full pot.
6. When all rounds are finished, members can reclaim the remaining deposit.

## Try it (2 minutes)
1. Install MetaMask and add the Avalanche Fuji testnet (chain ID 43113).
2. Get free test AVAX from the Core faucet.
3. Open the live demo, click "Start a committee" and use: 2 members,
   0.01 AVAX, 2 minutes.
4. Join with account 1, switch to a second account and join again.
5. Contribute from both accounts, close the round, and withdraw the pot.

## Tech stack
Solidity, Foundry, Next.js, viem, Avalanche Fuji (C-Chain).

## Run locally
```bash
cd contracts && forge build && forge test
cd ../web && npm install && npm run dev
```
Create `web/.env.local` with your own contract address and RPC URL. Never
commit `.env` files or private keys.

## Current limits (honest notes)
- This is a testnet demo on Avalanche Fuji. No real money is involved.
- Payments are in AVAX, whose price changes over time. This is fine for a demo
  but not ideal for a real committee that runs for months.
- Users need a crypto wallet (MetaMask) and test AVAX.

## Future plans
1. Stablecoin payments (for example USDC) so the value of the pot stays
   stable across rounds.
2. Easier onboarding: a way to buy crypto with local payment methods and a
   simpler wallet setup for people who are new to crypto.
3. Mobile-friendly experience and Urdu language support.
4. Automatic round closing, so nobody has to press "Close round" manually.
5. Independent security audit before any mainnet launch.
6. Reputation: members who always pay on time can join with a lower deposit.
