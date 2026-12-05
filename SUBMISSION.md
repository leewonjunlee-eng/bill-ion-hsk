# Bill:ION — HSK Chain Horizon Hackathon · Seoul (Track 2: Agent Payments & A2A Settlement)

**Deals change. Agents bring the evidence. People sign the evidence.**

A paid for the group. B left at 20:00, forty minutes before the extra snacks arrived. The receipt is genuine. What changed is who should pay for the last line. Bill:ION lets the group revise the split, lets B delegate consent for a smaller share, and gives C the decision about their increase.

[Watch the 66-second captioned demo](video/bill-ion-demo.mp4) · [Public walletless demo](https://bill-ion-hsk.vercel.app/demo/hsp.html) · [Test results](https://bill-ion-hsk.vercel.app/demo/evidence.html) · [Verify the published evidence](scripts/verify-public-demo-evidence.mjs)

## Try the revised receipt

For the walkthrough in this checkout, run `npm start` and open [the local demo](http://localhost:4500/demo/hsp.html). Start with B's decrease rule off to try manual review, or enable it on the draft to follow this example.

| Shared receipt, $90 total | A, who prepaid | B | C |
| --- | ---: | ---: | ---: |
| Original draft | $30 | $30 | $30 |
| Revised after B's dispute | $35 | $20 | $35 |

1. Review B's dispute. The mediator checks the order time, B's map timeline and B's food setting (sample data in this demo), proposes who shares each line, and the app computes the amounts. A reviews and sends the exact proposed revision, which records A's acceptance.
2. B's prior opt-in permits the decrease within the same receipt, payee and currency, with no new line charged to B. The demo records B's consent against the new revision. C sees the evidence beside the $5 increase and must explicitly approve both. The approval is tied to a hash that covers the evidence.
3. Try the previous request. It returns `409 STALE_SNAPSHOT`. Try the current request while C is deciding. It returns `409 APPROVALS_MISSING`.
4. Approve as C and prepare B's order. The walletless demo reserves one B → A order. C → A stays unpaid.

The example needs **one additional confirmation after A sends the proposal**. The real HSP QA path independently requires three fresh wallet signatures over the exported revision and a separate payer authorization. The verified payment below was made with that signed QA path. It demonstrates settlement of the same allocation at 1/1000 scale: B's $20 share was paid as 0.02 test USDC. No walletless interaction can spend funds.

The claim and reply are synthetic. The walletless demo asks Gemini through a server function (`api/mediate.mjs`) with this fixed sample and reuses the answer. If Gemini is unavailable, it mediates with rules. The screen names which one was used. The separate base app provides the original room and mediation experience.

## How the payment boundary works (HSP QA path)

| Gate | Enforced by |
| --- | --- |
| All three wallets sign the same revision, amount, parties, token, chain and expiry | `src/payments/hsp-qa-approval.mjs` |
| One order per room; a stale or unpublished revision cannot reserve | `src/payments/hsp-qa-order.mjs` (SQLite transaction and unique index) |
| The EIP-712 / x402 request must match the approved terms before signing. HSP can quote a total slightly above the approved amount; then the payer confirms and signs that exact total. The 12 payments ranged from 0.020000 to 0.020104 test USDC | `src/payments/hsp-signing-policy.mjs`, `hsp-qa-prepare.mjs` |
| A lost reply never triggers a second submission | `src/payments/hsp-qa-submit.mjs` |
| `VERIFIED` needs the HSP status and both order IDs, plus the ERC-20 `Transfer` and EIP-3009 `AuthorizationUsed(payer, nonce)` logs in one receipt | `src/payments/hsp-qa-query.mjs`, `chain-receipt.mjs` |
| One transaction cannot prove two orders | `src/payments/hsp-evidence-store.mjs` |
| On-chain evidence is append-only with a fixed writer | `contracts/SettlementEvidenceRegistry.sol` |

These gates cover payment authority issued *through Bill:ION*. They do not claim that the HSP Gateway itself enforces settlement revisions. A registry record proves that the writer published a commitment. It does not by itself validate a transfer on another chain.

## Status

| Item | State |
| --- | --- |
| Hosted walkthrough | [Public walletless demo](https://bill-ion-hsk.vercel.app/demo/hsp.html) (Gemini mediation with a rule fallback) and [test results](https://bill-ion-hsk.vercel.app/demo/evidence.html): 38 of 38 payment-rule checks pass |
| Revision, approval and reservation flow (mock adapter) | Working, covered by tests |
| QA order, signing check, submission, reconciliation | A signed QA run reached verified settlement. Regression tests also exercise rejected terms and ambiguous gateway replies. |
| Live HSP QA payments | **12 payments, all `VERIFIED`**: one on 2026-11-30 KST and eleven on 2026-12-04 KST, each 0.02 test USDC on Sepolia (HSP quoted 0.020000 to 0.020104). Each needs the HSP status, both order IDs and the `Transfer` plus `AuthorizationUsed` logs in one receipt. On the first payment the immediate submit reply was not recognised (`SUBMISSION_UNRESOLVED`); the result was established by the verification query, without resubmitting. Every transaction is linked on the [evidence page](https://bill-ion-hsk.vercel.app/demo/evidence.html) |
| Evidence registry | The registry binds a revision and evidence commitment to the source transaction on HSK mainnet and testnet. The public verifier checks the Sepolia receipt, both HSK record events and registry mappings. |
| HSK testnet (133) registry rehearsal | Contract `0x843213faa21652fcd8f2eebfb57ba95d91c40b00`; deploy tx `0x8aa122c518e0f22d670afc657fea82ab2f5e986633bf84534d1492a2857a1d0e`; [record tx for the QA payment](https://testnet-explorer.hskchain.net/tx/0x801db0aa7f4cf454f16c66adae230286f11f0a8c9fc506903503935ed8948dc4), read back from the contract |
| **HSK mainnet (177) registry** | Contract [`0x843213FAA21652fcd8F2eEBFb57ba95D91C40b00`](https://hsk.blockscout.com/address/0x843213FAA21652fcd8F2eEBFb57ba95D91C40b00); [deploy tx](https://hsk.blockscout.com/tx/0x182891a3874be4d480a60a8b1e3ed2a31b5dc22e7f0f2c36ddba97c958696c06); **12 of 12 payments recorded** (first: [0x62d046f0…](https://hsk.blockscout.com/tx/0x62d046f0a6666a0c0f6d5a760e3f760bd183615e92961d0a51881b9c336b74d7); all on the evidence page), read back from the contract. The payment itself settled on Sepolia; HSK holds its evidence record. The address matches testnet because the same writer deployed first on both chains |
| QA payment transaction | [`0x9aa8df91…8ef22f1`](https://sepolia.etherscan.io/tx/0x9aa8df915ac46f67dbd0d4120bae3e9d21ea754a2497722babf8963478ef22f1), HSP flow ID `8b41a3b8-f008-4ba0-8c34-fd8b85954a83` |

## Existing work and new work

**Existing (not new for this hackathon):** the base web app is an earlier team project, reused with the teammates' consent. It provides the room, receipt, line-by-line allocation, mediation UI and Toss-link settlement, which `README.md` describes.

**New for this hackathon:**

- `src/payments/hsp-*.mjs` and `chain-receipt.mjs`, wired through `src/api.mjs` and `server.mjs`
- `contracts/SettlementEvidenceRegistry.sol`
- The HSP, HSK and evidence CLIs in `scripts/`; the static demo generator addition in `scripts/demo-pages.mjs`
- `public/hsp-*`, `public/registry-send.*`, `public/demo/hsp*`
- The matching `test/hsp-*`, `chain-receipt` and `evidence-registry` tests
- `ethers`, `ganache` and `solc` as development dependencies

The HSP demo room is separate from the original app's rooms. It reuses the original mediation agent on a fixed synthetic receipt and dispute; it is not connected to real user rooms. All demo data is fictional.

## Run it

Use Node 22.13 or newer with development dependencies installed.

```sh
npm ci
npm test
node scripts/verify-public-demo-evidence.mjs
npm start
```

The public evidence check uses read-only RPC calls and requires no wallet. For a separate signed QA run or an HSK mainnet registry deployment, follow the [PowerShell runbook](docs/hsk-runbook.md).
